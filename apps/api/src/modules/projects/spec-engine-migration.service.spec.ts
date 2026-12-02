import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictException, UnprocessableEntityException } from "@nestjs/common";
import { Prisma } from "@theforge/database";
import { requestUserStore, runWithRequestUser } from "../../common/request-user.store.js";
import { systemSpecGraphSchema, type SystemSpecGraph } from "@theforge/shared-types";
import {
  SpecEngineMigrationService,
  SPEC_ENGINE_MIGRATION_RETENTION,
} from "./spec-engine-migration.service.js";
import {
  assertProjectNotMigrating,
  getActiveSpecEngineMigration,
  resolveSpecEngineMigrationStaleMs,
} from "./spec-engine-migration.guard.js";
import { sanitizeMigrationError } from "./spec-engine-migration.util.js";
import { ProjectGenerationGuardService } from "./project-generation-guard.service.js";

// ---------------------------------------------------------------------------
// Prisma en memoria (solo lo que usa el servicio). `$transaction` revierte el estado si el callback lanza.
// ---------------------------------------------------------------------------

type Row = Record<string, any>;

/** Prisma persiste `DbNull` como SQL NULL: el doble lo normaliza a `null`. */
const norm = (v: unknown) => (v === Prisma.DbNull || v === Prisma.JsonNull ? null : v);

function eq(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a == null && b == null) return true;
  return a === b;
}

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, cond]) => {
    if (key === "OR") return (cond as Row[]).some((w) => matches(row, w));
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      if ("in" in cond) return (cond.in as unknown[]).includes(row[key]);
      if ("notIn" in cond) return !(cond.notIn as unknown[]).includes(row[key]);
      if ("not" in cond) return !eq(row[key], cond.not);
      if ("lt" in cond) return row[key] instanceof Date && row[key].getTime() < (cond.lt as Date).getTime();
    }
    return eq(row[key], cond);
  });
}

function makeFake(seed: { projects: Row[]; stages: Row[]; estimations?: Row[] }) {
  let clock = 1_000;
  let seq = 0;
  const tick = () => new Date(++clock);
  const db = {
    projects: seed.projects.map((p) => ({ ...p })),
    stages: seed.stages.map((s) => ({ updatedAt: tick(), ...s })),
    estimations: (seed.estimations ?? []).map((e) => ({ ...e })),
    migrations: [] as Row[],
    snapshots: [] as Row[],
  };
  const events: string[] = [];
  let createError: unknown = null;

  const stageWithEst = (s: Row) => ({
    ...s,
    estimation: db.estimations.find((e) => e.stageId === s.id) ?? null,
  });
  const apply = (row: Row, data: Row) => {
    for (const [k, v] of Object.entries(data)) row[k] = norm(v);
  };

  const prisma: any = {
    project: {
      findUnique: async ({ where }: Row) => {
        const p = db.projects.find((x) => x.id === where.id);
        if (!p) return null;
        return {
          ...p,
          stages: db.stages
            .filter((s) => s.projectId === p.id)
            .sort((a, b) => a.ordinal - b.ordinal)
            .map(stageWithEst),
        };
      },
      updateMany: async ({ where, data }: Row) => {
        const rows = db.projects.filter((p) => matches(p, where));
        rows.forEach((r) => apply(r, data));
        events.push(`project.updateMany:${rows.length}`);
        return { count: rows.length };
      },
      delete: async ({ where }: Row) => {
        db.projects = db.projects.filter((p) => p.id !== where.id);
        return {};
      },
    },
    stage: {
      findUnique: async ({ where }: Row) => {
        const s = db.stages.find((x) => x.id === where.id);
        return s ? { ...s } : null;
      },
      updateMany: async ({ where, data }: Row) => {
        const rows = db.stages.filter((s) => matches(s, where));
        rows.forEach((r) => {
          apply(r, data);
          r.updatedAt = tick();
        });
        events.push(`stage.updateMany:${rows.length}`);
        return { count: rows.length };
      },
    },
    estimation: {
      upsert: async ({ where, create, update }: Row) => {
        const found = db.estimations.find((e) => e.stageId === where.stageId);
        if (found) apply(found, update);
        else db.estimations.push({ ...create });
        return {};
      },
      deleteMany: async ({ where }: Row) => {
        db.estimations = db.estimations.filter((e) => !matches(e, where));
        return {};
      },
    },
    integrationTrace: { count: async () => 0 },
    specEngineMigration: {
      create: async ({ data }: Row) => {
        if (createError) throw createError;
        const row = {
          id: `mig-${++seq}`,
          status: "PENDING",
          phase: "pending",
          progress: 0,
          jobId: null,
          warnings: [],
          error: null,
          createdAt: tick(),
          finishedAt: null,
          startedAt: null,
          heartbeatAt: null,
          rolledBackAt: null,
          projectSpecEngineVersionBefore: null,
          estimationSnapshot: null,
          ...data,
        };
        db.migrations.push(row);
        return { id: row.id };
      },
      findFirst: async ({ where }: Row) => {
        const row = db.migrations.find((m) => matches(m, where));
        if (!row) return null;
        return { ...row, stageSnapshots: db.snapshots.filter((s) => s.migrationId === row.id) };
      },
      findUnique: async ({ where }: Row) => {
        const row = db.migrations.find((m) => m.id === where.id);
        if (!row) return null;
        return { ...row, stageSnapshots: db.snapshots.filter((s) => s.migrationId === row.id) };
      },
      findMany: async ({ where }: Row) =>
        db.migrations
          .filter((m) => matches(m, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((m) => ({ ...m })),
      update: async ({ where, data }: Row) => {
        const row = db.migrations.find((m) => m.id === where.id)!;
        apply(row, data);
        return row;
      },
      updateMany: async ({ where, data }: Row) => {
        const rows = db.migrations.filter((m) => matches(m, where));
        rows.forEach((r) => apply(r, data));
        return { count: rows.length };
      },
      deleteMany: async ({ where }: Row) => {
        const before = db.migrations.length;
        db.migrations = db.migrations.filter((m) => !matches(m, where));
        return { count: before - db.migrations.length };
      },
    },
    specEngineMigrationStageSnapshot: {
      createMany: async ({ data }: Row) => {
        for (const d of data as Row[]) {
          const row: Row = { stageUpdatedAtAfter: null };
          apply(row, d);
          db.snapshots.push(row);
        }
        return { count: data.length };
      },
      deleteMany: async ({ where }: Row) => {
        const before = db.snapshots.length;
        db.snapshots = db.snapshots.filter((s) => !matches(s, where));
        return { count: before - db.snapshots.length };
      },
      findMany: async ({ where }: Row) => db.snapshots.filter((s) => matches(s, where)).map((s) => ({ ...s })),
      updateMany: async ({ where, data }: Row) => {
        const rows = db.snapshots.filter((s) => matches(s, where));
        rows.forEach((r) => apply(r, data));
        return { count: rows.length };
      },
    },
    $transaction: async (fn: (tx: any) => Promise<unknown>) => {
      const backup = structuredClone(db);
      try {
        return await fn(prisma);
      } catch (err) {
        Object.assign(db, backup);
        throw err;
      }
    },
  };

  return {
    prisma,
    db,
    events,
    failNextCreate(err: unknown) {
      createError = err;
    },
  };
}

// ---------------------------------------------------------------------------
// Fábrica del servicio con colaboradores mockeados
// ---------------------------------------------------------------------------

const PAG = {
  version: "1.0.0",
  projectName: "Demo",
  stack: {},
  entities: [{ name: "Customer", fields: [{ name: "id", type: "UUID", required: true, constraints: [] }], primaryKey: "id", indexes: [] }],
  endpoints: [],
  services: [],
};

function projectRow(overrides: Row = {}): Row {
  return {
    id: "p1",
    name: "Demo",
    projectType: "NEW",
    specEngineVersion: "V1",
    archivedAt: null,
    linkedNewProjectId: null,
    ...overrides,
  };
}

function stageRow(overrides: Row = {}): Row {
  return {
    id: "s1",
    projectId: "p1",
    ordinal: 1,
    mddContent: "# MDD original\nCustomer",
    specContent: "SPEC original",
    systemSpecGraph: null,
    architectureGraph: PAG,
    documentAst: PAG,
    handoffSnapshot: null,
    linkedNewProjectId: null,
    status: "AMARILLO",
    precisionScore: 55,
    infraContent: null,
    ...overrides,
  };
}

type Hooks = {
  /** Se invoca al inicio de cada buildSpec (permite simular ediciones/cancelaciones en vuelo). */
  onBuild?: (stageId: string, calls: number) => void | Promise<void>;
  buildError?: Error;
  syncError?: Error;
  /** Estado de la migración en el momento del sync (el candado debe seguir activo). */
  onSync?: (status: string | undefined) => void;
};

function setup(seed: { projects?: Row[]; stages?: Row[]; estimations?: Row[] } = {}, hooks: Hooks = {}) {
  // `start` lee el usuario de la petición (createdById).
  requestUserStore.enterWith({ userId: "u1", role: "developer" });
  const fake = makeFake({
    projects: seed.projects ?? [projectRow()],
    stages: seed.stages ?? [stageRow()],
    estimations: seed.estimations,
  });
  const enqueued: Array<{ data: Row; opts?: Row }> = [];
  let busyRollbackJob = false;
  const calls = { build: 0, sync: 0, recalc: 0, cancelJob: 0, clone: 0 };
  const spec: SystemSpecGraph = systemSpecGraphSchema.parse({ projectName: "Demo" });
  const specMigration = {
    buildSpec: async ({ stageId }: { stageId: string }) => {
      calls.build += 1;
      await hooks.onBuild?.(stageId, calls.build);
      if (hooks.buildError) throw hooks.buildError;
      return {
        spec,
        mddContent: "# MDD compilado V2",
        specContent: "SPEC compilado V2",
        warnings: ["referencia huérfana descartada"],
        tokenUsage: { promptTokens: 10, completionTokens: 5 },
      };
    },
  };
  const queue = {
    enqueue: async (data: Row, opts?: Row) => {
      enqueued.push({ data, opts });
      return `job-${enqueued.length}`;
    },
    prepareExclusiveJobSlot: async () => (busyRollbackJob ? "job-busy" : null),
    cancelJob: async () => {
      calls.cancelJob += 1;
      return { cancelled: true, status: "cancelled" };
    },
  };
  const semaphoreSync = {
    syncFromPersisted: async () => {
      calls.sync += 1;
      fake.events.push("sync");
      hooks.onSync?.(fake.db.migrations[0]?.status);
      if (hooks.syncError) throw hooks.syncError;
      // Como el sync real: reescribe la etapa (cambia updatedAt) después del commit.
      await fake.prisma.stage.updateMany({ where: { id: "s1" }, data: { precisionScore: 90 } });
      return null;
    },
  };
  const estimationRecalc = {
    recalcAndUpsert: async () => {
      calls.recalc += 1;
      fake.events.push("recalc");
    },
  };
  const lifecycle = {
    cloneProject: async () => {
      calls.clone += 1;
      const id = `clone-${calls.clone}`;
      fake.db.projects.push(projectRow({ id, name: "Demo (V2)" }));
      fake.db.stages.push({ ...stageRow({ id: `${id}-s1`, projectId: id }), updatedAt: new Date(5) });
      return { id };
    },
  };
  const svc = new SpecEngineMigrationService(
    fake.prisma,
    specMigration as never,
    queue as never,
    semaphoreSync as never,
    estimationRecalc as never,
    lifecycle as never,
  );
  return {
    svc,
    ...fake,
    enqueued,
    calls,
    setRollbackBusy(v: boolean) {
      busyRollbackJob = v;
    },
  };
}

async function rejects<T extends Error>(p: Promise<unknown>, ctor: new (...a: any[]) => T): Promise<T> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof ctor, `se esperaba ${ctor.name}, llegó ${(e as Error)?.constructor?.name}: ${(e as Error)?.message}`);
    return e as T;
  }
  assert.fail(`se esperaba ${ctor.name} pero no lanzó`);
}

function bodyOf(e: ConflictException | UnprocessableEntityException): Row {
  return e.getResponse() as Row;
}

// ---------------------------------------------------------------------------

describe("SpecEngineMigrationService.preview", () => {
  it("proyecto elegible: etapas, documentos ocultos/obsoletos y estimación sin LLM", async () => {
    const { svc, calls } = setup();
    const p = await svc.preview("p1");
    assert.equal(p.eligible, true);
    assert.deepEqual(p.blockers, []);
    assert.equal(p.stages[0]?.hasPag, true);
    assert.equal(p.stages[0]?.entities, 1);
    assert.ok(p.hiddenDocuments.length > 0 && p.staleDocuments.length > 0);
    assert.ok(p.estimatedTokens > 0);
    assert.equal(calls.build, 0);
  });

  it("bloquea LEGACY, ya V2 y archivado", async () => {
    const cases: Array<[Row, Row | undefined, RegExp]> = [
      [projectRow({ projectType: "LEGACY" }), undefined, /LEGACY/],
      [projectRow({ specEngineVersion: "V2" }), undefined, /ya usa el motor V2/],
      [projectRow({ archivedAt: new Date() }), undefined, /archivado/],
    ];
    for (const [project, stage, re] of cases) {
      const { svc } = setup({ projects: [project], stages: [stage ?? stageRow()] });
      const p = await svc.preview("p1");
      assert.equal(p.eligible, false);
      assert.match(p.blockers.join(" "), re);
    }
  });

  it("permite proyecto sin MDD (solo BRD/DBGA/Benchmark) como cambio directo 0 tokens y MDD sin PAG como auto-grafo", async () => {
    const noMdd = setup({ projects: [projectRow()], stages: [stageRow({ mddContent: "", architectureGraph: null })] });
    const p1 = await noMdd.svc.preview("p1");
    assert.equal(p1.eligible, true);
    assert.equal(p1.estimatedTokens, 0);
    assert.ok(p1.warnings.some((w) => /cambio directo/i.test(w)));

    // runJob sobre proyecto sin MDD hace cambio directo a V2 sin invocar buildSpec (0 LLM)
    const started = await noMdd.svc.start("p1", { mode: "in-place" });
    const jobRes = await noMdd.svc.runJob(started.migrationId);
    assert.equal(jobRes.status, "SUCCEEDED");
    assert.equal(noMdd.db.projects[0]?.specEngineVersion, "V2");

    const noPag = setup({ projects: [projectRow()], stages: [stageRow({ architectureGraph: null, documentAst: null })] });
    const p2 = await noPag.svc.preview("p1");
    assert.equal(p2.eligible, true);
    assert.ok(p2.estimatedTokens > 0);
    assert.ok(p2.warnings.some((w) => /generará el SystemSpecGraph/i.test(w)));
  });

  it("avisa de handoff congelado y enlaces de integración", async () => {
    const { svc } = setup({
      projects: [projectRow({ linkedNewProjectId: "new-1" })],
      stages: [stageRow({ handoffSnapshot: { items: [] } })],
    });
    const p = await svc.preview("p1");
    assert.equal(p.hasIntegrationLinks, true);
    assert.ok(p.warnings.some((w) => /handoff/.test(w)));
  });
});

describe("SpecEngineMigrationService.start", () => {
  it("LEGACY y ya V2 responden 422; archivado responde 409", async () => {
    const legacy = setup({ projects: [projectRow({ projectType: "LEGACY" })] });
    assert.equal(bodyOf(await rejects(legacy.svc.start("p1", { mode: "in-place" }), UnprocessableEntityException)).code, "LEGACY");
    const v2 = setup({ projects: [projectRow({ specEngineVersion: "V2" })] });
    assert.equal(bodyOf(await rejects(v2.svc.start("p1", { mode: "in-place" }), UnprocessableEntityException)).code, "ALREADY_V2");
    const archived = setup({ projects: [projectRow({ archivedAt: new Date() })] });
    await rejects(archived.svc.start("p1", { mode: "in-place" }), ConflictException);
    assert.equal(archived.db.migrations.length, 0);
  });

  it("crea fila PENDING, encola job exclusivo y guarda jobId", async () => {
    const { svc, db, enqueued } = setup();
    const r = await svc.start("p1", { mode: "in-place" });
    assert.equal(db.migrations[0]?.status, "PENDING");
    assert.equal(db.migrations[0]?.jobId, r.jobId);
    assert.equal(enqueued[0]?.data.type, "spec-engine-migrate");
    assert.equal(enqueued[0]?.data.migrationId, r.migrationId);
    assert.match(String(enqueued[0]?.opts?.jobId), /^deliv-migrate-p1-/);
  });

  it("idempotencia: dos start devuelven el mismo migrationId (la segunda como 409 con la activa)", async () => {
    const { svc, db, enqueued } = setup();
    const first = await svc.start("p1", { mode: "in-place" });
    const err = await rejects(svc.start("p1", { mode: "in-place" }), ConflictException);
    assert.equal(bodyOf(err).migrationId, first.migrationId);
    assert.equal(bodyOf(err).jobId, first.jobId);
    assert.equal(db.migrations.length, 1);
    assert.equal(enqueued.length, 1);
  });

  it("carrera en el índice único (P2002) también responde 409 con la migración ganadora", async () => {
    const { svc, db, failNextCreate } = setup();
    // La ganadora aparece justo después del pre-chequeo: se simula insertándola al fallar el create.
    const { Prisma } = await import("@theforge/database");
    failNextCreate(
      Object.assign(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }), {}),
    );
    db.migrations.push({ id: "winner", projectId: "p1", status: "RUNNING", phase: "lift:1", jobId: "j", createdAt: new Date(1) });
    // El pre-chequeo ya la vería; fuerza el camino del catch ocultándola hasta el create.
    const hidden = db.migrations.splice(0, 1)[0]!;
    const origCreate = svc["prisma"].specEngineMigration.create;
    svc["prisma"].specEngineMigration.create = async (args: Row) => {
      db.migrations.push(hidden);
      return origCreate(args);
    };
    const err = await rejects(svc.start("p1", { mode: "in-place" }), ConflictException);
    assert.equal(bodyOf(err).migrationId, "winner");
  });

  it("si el gate exclusivo rechaza el encolado, la fila queda FAILED y libera el índice", async () => {
    const { svc, db } = setup();
    svc["queue"].enqueue = async () => {
      throw new ConflictException("cascada en curso");
    };
    await rejects(svc.start("p1", { mode: "in-place" }), ConflictException);
    assert.equal(db.migrations[0]?.status, "FAILED");
    // Ya no hay activa: se puede iniciar de nuevo.
    svc["queue"].enqueue = async () => "job-x";
    await svc.start("p1", { mode: "in-place" });
  });

  it("modo clone: clona, migra la copia y no toca el original", async () => {
    const { svc, db, calls, enqueued } = setup();
    const r = await svc.start("p1", { mode: "clone" });
    assert.equal(calls.clone, 1);
    assert.equal(r.projectId, "clone-1");
    assert.equal(enqueued[0]?.data.projectId, "clone-1");
    assert.equal(db.migrations[0]?.mode, "clone");
    assert.equal(db.projects.find((p) => p.id === "p1")?.specEngineVersion, "V1");
  });
});

describe("SpecEngineMigrationService.runJob", () => {
  async function started(s: ReturnType<typeof setup>) {
    return (await s.svc.start("p1", { mode: "in-place" })).migrationId;
  }

  it("máquina de estados: PENDING → RUNNING → SUCCEEDED, persiste V2 y recalcula después del commit", async () => {
    const statusDuringSync: Array<string | undefined> = [];
    const s = setup(
      { estimations: [{ stageId: "s1", totalHours: 10, totalMxn: 100, teamStructure: {} }] },
      { onSync: (st) => statusDuringSync.push(st) },
    );
    const id = await started(s);
    const before = s.db.stages[0]!.updatedAt;
    const phases: string[] = [];
    const res = await s.svc.runJob(id, { onProgress: (p) => phases.push(p.phase) });
    assert.equal(res.status, "SUCCEEDED");
    const row = s.db.migrations[0]!;
    assert.equal(row.status, "SUCCEEDED");
    assert.equal(row.progress, 100);
    assert.equal(row.projectSpecEngineVersionBefore, "V1");
    assert.deepEqual(row.estimationSnapshot, { totalHours: 10, totalMxn: 100 });
    assert.equal(s.db.projects[0]?.specEngineVersion, "V2");
    const stage = s.db.stages[0]!;
    assert.equal(stage.mddContent, "# MDD compilado V2");
    assert.equal(stage.specContent, "SPEC compilado V2");
    assert.ok(stage.systemSpecGraph);
    assert.deepEqual(stage.architectureGraph, stage.documentAst);
    assert.ok(stage.updatedAt.getTime() > before.getTime());
    assert.deepEqual(phases.slice(0, 5), ["snapshot", "lift:1", "validate", "persist", "done"].slice(0, 5));
    // Orden: la escritura de la etapa ocurre antes del sync/recalc.
    assert.ok(s.events.indexOf("stage.updateMany:1") < s.events.indexOf("sync"));
    assert.equal(s.calls.sync, 1);
    assert.equal(s.calls.recalc, 1);
    // stageUpdatedAtAfter refleja el updatedAt FINAL (tras el sync).
    assert.equal(s.db.snapshots[0]?.stageUpdatedAtAfter.getTime(), stage.updatedAt.getTime());
    assert.deepEqual(row.warnings, ["Etapa 1: referencia huérfana descartada"]);
    // R4: el candado (RUNNING) sigue activo durante el post-proceso; SUCCEEDED solo al final.
    assert.deepEqual(statusDuringSync, ["RUNNING"]);
    assert.ok(row.finishedAt instanceof Date);
  });

  it("R4: durante el post-proceso (fase post-process) no se puede cancelar y el candado sigue activo", async () => {
    let cancelErr: unknown = null;
    let activeDuringSync: unknown = null;
    const s = setup();
    const id = await started(s);
    const origSync = s.svc["semaphoreSync"].syncFromPersisted;
    s.svc["semaphoreSync"].syncFromPersisted = async (...args: any[]) => {
      activeDuringSync = await getActiveSpecEngineMigration(s.prisma, "p1");
      try {
        await s.svc.cancel("p1", id);
      } catch (e) {
        cancelErr = e;
      }
      return (origSync as any)(...args);
    };
    await s.svc.runJob(id);
    assert.ok(cancelErr instanceof ConflictException);
    assert.equal(bodyOf(cancelErr as ConflictException).code, "SPEC_ENGINE_MIGRATION_NOT_CANCELLABLE");
    assert.equal((activeDuringSync as Row).phase, "post-process");
    assert.equal(s.db.migrations[0]?.status, "SUCCEEDED");
    assert.equal(s.db.projects[0]?.specEngineVersion, "V2");
  });

  it("ID-003: FAILED y CANCELLED borran el snapshot de la migración (conservan la fila)", async () => {
    const failed = setup({}, { buildError: new Error("boom") });
    const idF = await started(failed);
    await rejects(failed.svc.runJob(idF), Error);
    assert.equal(failed.db.migrations[0]?.status, "FAILED");
    assert.equal(failed.db.snapshots.length, 0);

    const cancelled = setup({}, { onBuild: () => void (cancelled.db.migrations[0]!.status = "CANCELLED") });
    const idC = await started(cancelled);
    assert.equal((await cancelled.svc.runJob(idC)).status, "CANCELLED");
    assert.equal(cancelled.db.snapshots.length, 0);
    assert.equal(cancelled.db.migrations.length, 1);
  });

  it("ID-002: la fila guarda un error saneado (sin URL/claves, ≤300) y el detalle solo va al log", async () => {
    const raw = `401 https://api.openai.com/v1/chat Authorization: Bearer sk-abcdefghijklmnop api_key=SECRETVALUE ${"x ".repeat(400)}`;
    const s = setup({}, { buildError: new Error(raw) });
    const id = await started(s);
    await rejects(s.svc.runJob(id), Error);
    const err = String(s.db.migrations[0]?.error);
    assert.ok(err.length <= 300);
    assert.doesNotMatch(err, /https?:\/\//);
    assert.doesNotMatch(err, /sk-abcdefghijklmnop|SECRETVALUE/);
    assert.match(err, /401/);
  });

  it("latido: runJob actualiza heartbeatAt mientras corre", async () => {
    const s = setup({}, { onBuild: () => new Promise((r) => setTimeout(r, 40)) });
    const id = await started(s);
    const beats: number[] = [];
    const orig = s.prisma.specEngineMigration.updateMany;
    s.prisma.specEngineMigration.updateMany = async (args: Row) => {
      if (args.data?.heartbeatAt && !args.data.phase) beats.push(1);
      return orig(args);
    };
    await s.svc.runJob(id, { heartbeatMs: 10 });
    assert.ok(beats.length >= 1, "debe haber latidos del temporizador");
    assert.ok(s.db.migrations[0]?.heartbeatAt instanceof Date);
  });

  it("un fallo del semáforo es aviso, no fatal", async () => {
    const s = setup({}, { syncError: new Error("boom") });
    const id = await started(s);
    const res = await s.svc.runJob(id);
    assert.equal(res.status, "SUCCEEDED");
    assert.equal(s.db.migrations[0]?.status, "SUCCEEDED");
    assert.ok(s.db.migrations[0]?.warnings.some((w: string) => /semáforo/.test(w)));
  });

  it("CAS en conflicto: etapa editada durante el lift → FAILED y NINGUNA escritura parcial", async () => {
    const s = setup(
      { stages: [stageRow(), stageRow({ id: "s2", ordinal: 2, mddContent: "# MDD 2 Customer" })] },
      {
        // Edita la etapa 2 mientras se hace el lift de la 1.
        onBuild: async (_stageId, n) => {
          if (n === 1) await s.prisma.stage.updateMany({ where: { id: "s2" }, data: { name: "editada" } });
        },
      },
    );
    const id = await started(s);
    const snapshotBefore = structuredClone(s.db.stages.map((x) => ({ id: x.id, mddContent: x.mddContent })));
    await rejects(s.svc.runJob(id), ConflictException);
    assert.equal(s.db.migrations[0]?.status, "FAILED");
    assert.match(s.db.migrations[0]?.error ?? "", /editó mientras se migraba/);
    assert.equal(s.db.projects[0]?.specEngineVersion, "V1");
    assert.deepEqual(
      s.db.stages.map((x) => ({ id: x.id, mddContent: x.mddContent })),
      snapshotBefore,
    );
    assert.ok(s.db.stages.every((x) => x.systemSpecGraph == null));
    assert.equal(s.calls.sync, 0);
  });

  it("CAS en conflicto: el proyecto ya no es V1 → FAILED sin escribir etapas", async () => {
    const s = setup({}, { onBuild: () => void (s.db.projects[0]!.specEngineVersion = "V2") });
    const id = await started(s);
    await rejects(s.svc.runJob(id), ConflictException);
    assert.equal(s.db.migrations[0]?.status, "FAILED");
    assert.equal(s.db.stages[0]?.mddContent, "# MDD original\nCustomer");
  });

  it("el error del generador deja FAILED con el mensaje y sin cambios", async () => {
    const s = setup({}, { buildError: new Error("PAG_MISSING") });
    const id = await started(s);
    await rejects(s.svc.runJob(id), Error);
    assert.equal(s.db.migrations[0]?.status, "FAILED");
    assert.equal(s.db.migrations[0]?.error, "PAG_MISSING");
    assert.equal(s.db.projects[0]?.specEngineVersion, "V1");
  });

  it("cancelación antes de arrancar: el job no hace nada", async () => {
    const s = setup();
    const id = await started(s);
    await s.svc.cancel("p1", id);
    const res = await s.svc.runJob(id);
    assert.equal(res.status, "SKIPPED");
    assert.equal(s.calls.build, 0);
    assert.equal(s.db.migrations[0]?.status, "CANCELLED");
  });

  it("cancelación en cada fase: durante el lift, antes de validar y antes de persistir", async () => {
    // 1) Durante el lift (tras empezar buildSpec): se detecta antes de validar.
    const a = setup({}, { onBuild: () => void (a.db.migrations[0]!.status = "CANCELLED") });
    const idA = await started(a);
    assert.equal((await a.svc.runJob(idA)).status, "CANCELLED");
    assert.equal(a.db.projects[0]?.specEngineVersion, "V1");
    assert.equal(a.db.stages[0]?.mddContent, "# MDD original\nCustomer");

    // 2) Aborto de la cola (signal) antes de la fase de persistencia.
    const ac = new AbortController();
    const b = setup({}, { onBuild: () => ac.abort() });
    const idB = await started(b);
    assert.equal((await b.svc.runJob(idB, { signal: ac.signal })).status, "CANCELLED");
    assert.equal(b.db.migrations[0]?.status, "CANCELLED");
    assert.equal(b.db.projects[0]?.specEngineVersion, "V1");

    // 3) Cancelación entre el último checkpoint y el commit: el CAS de la transacción lo detecta y revierte.
    const c = setup();
    const idC = await started(c);
    const origTx = c.prisma.$transaction;
    c.prisma.$transaction = async (fn: any) => {
      c.db.migrations[0]!.status = "CANCELLED";
      return origTx(fn);
    };
    assert.equal((await c.svc.runJob(idC)).status, "CANCELLED");
    assert.equal(c.db.projects[0]?.specEngineVersion, "V1");
    assert.equal(c.db.stages[0]?.mddContent, "# MDD original\nCustomer");
    assert.equal(c.calls.sync, 0);
  });

  it("cancel(): PENDING/RUNNING → CANCELLED y pide cancelar el job; ya terminada → 409", async () => {
    const s = setup();
    const id = await started(s);
    const r = await s.svc.cancel("p1", id);
    assert.equal(r.status, "CANCELLED");
    assert.equal(s.calls.cancelJob, 1);
    await rejects(s.svc.cancel("p1", id), ConflictException);
  });

  it("retención: conserva solo las últimas migraciones al terminar con éxito", async () => {
    const s = setup();
    for (let i = 0; i < 5; i += 1) {
      s.db.migrations.push({ id: `old-${i}`, projectId: "p1", status: "ROLLED_BACK", createdAt: new Date(i + 1), mode: "in-place" });
    }
    const id = await started(s);
    await s.svc.runJob(id);
    const ids = s.db.migrations.map((m) => m.id);
    assert.equal(ids.length, SPEC_ENGINE_MIGRATION_RETENTION);
    assert.ok(ids.includes(id));
  });
});

describe("SpecEngineMigrationService.rollback", () => {
  const original = () => ({
    mddContent: "# MDD original\nCustomer",
    specContent: "SPEC original",
    systemSpecGraph: null,
    architectureGraph: PAG,
    documentAst: PAG,
    status: "AMARILLO",
    precisionScore: 55,
  });

  async function migrated(estimation = true) {
    const s = setup({ estimations: estimation ? [{ stageId: "s1", totalHours: 10, totalMxn: 100, teamStructure: { a: 1 } }] : [] });
    const id = (await s.svc.start("p1", { mode: "in-place" })).migrationId;
    await s.svc.runJob(id);
    // La migración recalculó la estimación: simula un valor distinto al original.
    const est = s.db.estimations.find((e) => e.stageId === "s1");
    if (est) est.totalHours = 999;
    return { ...s, id };
  }

  it("restaura byte a byte (contenidos, JSON, semáforo, estimación) y vuelve a V1", async () => {
    const s = await migrated();
    await s.svc.rollback("p1", { migrationId: s.id });
    assert.equal(s.enqueued.at(-1)?.data.type, "spec-engine-rollback");
    const res = await s.svc.runRollback(s.id);
    assert.equal(res.status, "ROLLED_BACK");
    const stage = s.db.stages[0]!;
    assert.deepEqual(
      {
        mddContent: stage.mddContent,
        specContent: stage.specContent,
        systemSpecGraph: stage.systemSpecGraph,
        architectureGraph: stage.architectureGraph,
        documentAst: stage.documentAst,
        status: stage.status,
        precisionScore: stage.precisionScore,
      },
      original(),
    );
    assert.equal(s.db.projects[0]?.specEngineVersion, "V1");
    assert.equal(s.db.migrations[0]?.status, "ROLLED_BACK");
    assert.deepEqual(s.db.estimations[0], { stageId: "s1", totalHours: 10, totalMxn: 100, teamStructure: { a: 1 } });
  });

  it("sin estimación original, el rollback la elimina", async () => {
    const s = await migrated(false);
    s.db.estimations.push({ stageId: "s1", totalHours: 5, totalMxn: 5, teamStructure: {} });
    await s.svc.runRollback(s.id);
    assert.equal(s.db.estimations.length, 0);
  });

  it("409 si hubo ediciones posteriores; force las pisa", async () => {
    const s = await migrated();
    await s.prisma.stage.updateMany({ where: { id: "s1" }, data: { mddContent: "editado a mano" } });
    const err = await rejects(s.svc.rollback("p1", { migrationId: s.id }), ConflictException);
    assert.equal(bodyOf(err).code, "SPEC_ENGINE_ROLLBACK_EDITED_AFTER");
    // El job directo también respeta el CAS y no escribe nada.
    await rejects(s.svc.runRollback(s.id), ConflictException);
    assert.equal(s.db.stages[0]?.mddContent, "editado a mano");
    assert.equal(s.db.projects[0]?.specEngineVersion, "V2");
    assert.equal(s.db.migrations[0]?.status, "SUCCEEDED");
    // force
    await s.svc.rollback("p1", { migrationId: s.id, force: true });
    await s.svc.runRollback(s.id, { force: true });
    assert.equal(s.db.stages[0]?.mddContent, original().mddContent);
  });

  it("422 en modo clone; 409 si ya se revirtió o la migración no terminó", async () => {
    const s = await migrated();
    await s.svc.runRollback(s.id);
    await rejects(s.svc.rollback("p1", { migrationId: s.id }), ConflictException);
    const clone = setup();
    clone.db.migrations.push({ id: "m", projectId: "p1", mode: "clone", status: "SUCCEEDED", stageSnapshots: [] });
    await rejects(clone.svc.rollback("p1", { migrationId: "m" }), UnprocessableEntityException);
    const running = setup();
    running.db.migrations.push({ id: "r", projectId: "p1", mode: "in-place", status: "FAILED", createdAt: new Date() });
    await rejects(running.svc.rollback("p1", { migrationId: "r" }), ConflictException);
  });

  it("status expone canRollback solo para in-place SUCCEEDED", async () => {
    const s = await migrated();
    assert.equal((await s.svc.get("p1", s.id)).canRollback, true);
    await s.svc.runRollback(s.id);
    assert.equal((await s.svc.get("p1", s.id)).canRollback, false);
  });
});

describe("Candado migración ↔ generación", () => {
  it("assertProjectNotMigrating: 409 con la migración activa; libre si terminó", async () => {
    const s = setup();
    const id = (await s.svc.start("p1", { mode: "in-place" })).migrationId;
    const err = await rejects(assertProjectNotMigrating(s.prisma, "p1"), ConflictException);
    assert.equal(bodyOf(err).migrationId, id);
    await s.svc.runJob(id);
    await assertProjectNotMigrating(s.prisma, "p1");
  });

  it("tolera dobles de Prisma sin el modelo de migración", async () => {
    await assertProjectNotMigrating({}, "p1");
  });

  function makeGuardService(prisma: unknown) {
    return new ProjectGenerationGuardService({} as never, {} as never, {} as never, {} as never, {} as never, prisma as never);
  }

  it("migración activa en BD bloquea el encolado de cualquier job de generación", async () => {
    const s = setup();
    await s.svc.start("p1", { mode: "in-place" });
    const guard = makeGuardService(s.prisma);
    await rejects(guard.assertCanEnqueue("p1", "cascade"), ConflictException);
    await rejects(guard.assertCanEnqueue("p1", "spec"), ConflictException);
  });

  it("cascada activa bloquea encolar la migración (exclusividad en el otro sentido)", async () => {
    const s = setup();
    const guard = makeGuardService(s.prisma);
    (guard as any).getStatus = async () => ({
      complexity: "HIGH",
      contentReady: {},
      mddStreamActive: false,
      queuedJobs: [],
      activeJob: { jobId: "j1", type: "cascade", status: "active" },
    });
    const err = await rejects(guard.assertCanEnqueue("p1", "spec-engine-migrate"), ConflictException);
    assert.match(err.message, /migración requiere el proyecto libre|Ya hay generación/);
  });

  it("migración encolada no es bloqueada por su propia fila PENDING", async () => {
    const s = setup();
    await s.svc.start("p1", { mode: "in-place" });
    const guard = makeGuardService(s.prisma);
    (guard as any).getStatus = async () => ({
      complexity: "HIGH",
      contentReady: {},
      mddStreamActive: false,
      queuedJobs: [],
      activeJob: null,
    });
    await guard.assertCanEnqueue("p1", "spec-engine-migrate");
  });
});

describe("Reaper y fallo de job (R1)", () => {
  const MIN = 60_000;

  function runningRow(over: Row = {}): Row {
    return {
      id: "stuck",
      projectId: "p1",
      mode: "in-place",
      status: "RUNNING",
      phase: "lift:1",
      createdAt: new Date(1),
      startedAt: new Date(Date.now() - 60 * MIN),
      heartbeatAt: new Date(Date.now() - 30 * MIN),
      ...over,
    };
  }

  it("RUNNING sin latido > umbral → FAILED (stale), libera el candado y borra el snapshot", async () => {
    const s = setup();
    s.db.migrations.push(runningRow());
    s.db.snapshots.push({ migrationId: "stuck", stageId: "s1" });
    assert.equal(await getActiveSpecEngineMigration(s.prisma, "p1"), null);
    assert.equal(s.db.migrations[0]?.status, "FAILED");
    assert.match(String(s.db.migrations[0]?.error), /sin respuesta/);
    assert.equal(s.db.snapshots.length, 0);
    await assertProjectNotMigrating(s.prisma, "p1");
  });

  it("sin heartbeatAt usa startedAt; con latido reciente sigue activa", async () => {
    const a = setup();
    a.db.migrations.push(runningRow({ heartbeatAt: null }));
    assert.equal(await getActiveSpecEngineMigration(a.prisma, "p1"), null);

    const b = setup();
    b.db.migrations.push(runningRow({ heartbeatAt: new Date(Date.now() - 2 * MIN) }));
    const active = await getActiveSpecEngineMigration(b.prisma, "p1");
    assert.equal(active?.id, "stuck");
    assert.equal(b.db.migrations[0]?.status, "RUNNING");
  });

  it("post-process sin latido → SUCCEEDED (V2 ya persistido), no FAILED", async () => {
    const s = setup();
    s.db.migrations.push(runningRow({ phase: "post-process" }));
    assert.equal(await getActiveSpecEngineMigration(s.prisma, "p1"), null);
    assert.equal(s.db.migrations[0]?.status, "SUCCEEDED");
  });

  it("el umbral es configurable por SPEC_ENGINE_MIGRATION_STALE_MINUTES (default 15)", () => {
    assert.equal(resolveSpecEngineMigrationStaleMs({}), 15 * MIN);
    assert.equal(resolveSpecEngineMigrationStaleMs({ SPEC_ENGINE_MIGRATION_STALE_MINUTES: "5" }), 5 * MIN);
    assert.equal(resolveSpecEngineMigrationStaleMs({ SPEC_ENGINE_MIGRATION_STALE_MINUTES: "x" }), 15 * MIN);
  });

  it("markJobFailed (job failed/stalled) pasa la activa a FAILED con mensaje legible y saneado", async () => {
    const s = setup();
    const id = (await s.svc.start("p1", { mode: "in-place" })).migrationId;
    await s.svc.runJob(id, {}).catch(() => undefined);
    // Nueva migración activa simulando proceso muerto en RUNNING.
    s.db.migrations.push(runningRow({ id: "dead", heartbeatAt: new Date() }));
    s.db.snapshots.push({ migrationId: "dead", stageId: "s1" });
    await s.svc.markJobFailed("dead", "job stalled more than allowable limit https://redis.internal/x");
    const row = s.db.migrations.find((m) => m.id === "dead")!;
    assert.equal(row.status, "FAILED");
    assert.doesNotMatch(String(row.error), /https?:/);
    assert.equal(s.db.snapshots.filter((x) => x.migrationId === "dead").length, 0);
    // Idempotente / no toca filas terminadas.
    await s.svc.markJobFailed(id, "x");
    assert.equal(s.db.migrations.find((m) => m.id === id)?.status, "SUCCEEDED");
  });
});

describe("Rollback: R9, R10 y R15", () => {
  async function migrated(stageOver: Row = {}) {
    const s = setup({ stages: [stageRow(stageOver)] });
    const id = (await s.svc.start("p1", { mode: "in-place" })).migrationId;
    await s.svc.runJob(id);
    return { ...s, id };
  }

  it("R9: sin stageUpdatedAtAfter y sin force → 409 dentro de la transacción (no CAS vacío)", async () => {
    const s = await migrated();
    s.db.snapshots[0]!.stageUpdatedAtAfter = null;
    const err = await rejects(s.svc.runRollback(s.id), ConflictException);
    assert.equal(bodyOf(err).code, "SPEC_ENGINE_ROLLBACK_EDITED_AFTER");
    assert.equal(s.db.migrations[0]?.status, "SUCCEEDED");
    assert.equal(s.db.projects[0]?.specEngineVersion, "V2");
    // force sí revierte.
    await s.svc.runRollback(s.id, { force: true });
    assert.equal(s.db.migrations[0]?.status, "ROLLED_BACK");
  });

  it("R10: jobId determinista y 409 si ya hay un rollback encolado/activo", async () => {
    const s = await migrated();
    await s.svc.rollback("p1", { migrationId: s.id });
    assert.equal(s.enqueued.at(-1)?.opts?.jobId, `deliv-rollback-p1-${s.id}`);
    s.setRollbackBusy(true);
    const before = s.enqueued.length;
    const err = await rejects(s.svc.rollback("p1", { migrationId: s.id }), ConflictException);
    assert.equal(bodyOf(err).code, "SPEC_ENGINE_ROLLBACK_IN_PROGRESS");
    assert.equal(s.enqueued.length, before);
  });

  it("R15: el snapshot incluye shortTermContext y el rollback lo restaura", async () => {
    const original = { semaphoreSync: { version: 1, inputsHash: "orig" }, nota: "x" };
    const s = await migrated({ shortTermContext: original });
    assert.deepEqual(s.db.snapshots[0]?.shortTermContext, original);
    // Tras migrar, el sync lo reescribe.
    s.db.stages[0]!.shortTermContext = { semaphoreSync: { version: 1, inputsHash: "nuevo" } };
    s.db.snapshots[0]!.stageUpdatedAtAfter = s.db.stages[0]!.updatedAt;
    await s.svc.runRollback(s.id);
    assert.deepEqual(s.db.stages[0]?.shortTermContext, original);
  });
});

describe("sanitizeMigrationError", () => {
  it("quita URLs, Bearer, claves y tokens largos; trunca a 300", () => {
    const out = sanitizeMigrationError(
      "fallo https://x.io/a?b=1 Bearer abc.def x-api-key: k123 sk-1234567890abcdef " + "A".repeat(60),
    );
    assert.doesNotMatch(out, /https?:|abc\.def|k123|sk-1234|AAAAAAAAAA/);
    assert.ok(sanitizeMigrationError("z ".repeat(500)).length <= 300);
    assert.equal(sanitizeMigrationError("PAG_MISSING"), "PAG_MISSING");
  });
});

describe("SpecEngineMigrationService.startBulk (migración automática uno a uno o en bloque)", () => {
  const makeBulkService = (
    candidates: Array<{ id: string; name: string }>,
    previews: Record<string, { eligible: boolean; blockers: string[]; warnings: string[]; estimatedTokens: number }>,
    starts: Record<string, { projectId: string; migrationId: string; jobId: string } | Error> = {},
  ) => {
    const prisma = {
      project: {
        findMany: async () => candidates,
      },
    } as never;
    const svc = new SpecEngineMigrationService(
      prisma,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    svc.preview = async (id: string) => ({
      stages: [],
      hiddenDocuments: [],
      staleDocuments: [],
      hasIntegrationLinks: false,
      ...(previews[id] ?? { eligible: false, blockers: ["unknown"], warnings: [], estimatedTokens: 0 }),
    });
    svc.start = async (id: string) => {
      const res = starts[id];
      if (res instanceof Error) throw res;
      if (!res) throw new Error(`unexpected start(${id})`);
      return res;
    };
    return svc;
  };

  it("rechaza dryRun=false sin confirm=true (422)", async () => {
    const svc = makeBulkService([], {});
    await rejects(
      svc.startBulk({ dryRun: false, mode: "in-place", limit: 10 }),
      UnprocessableEntityException,
    );
  });

  it("dryRun=true clasifica elegibles y omitidos sin invocar start()", async () => {
    const svc = makeBulkService(
      [
        { id: "p1", name: "Billing" },
        { id: "p2", name: "LegacyERP" },
      ],
      {
        p1: { eligible: true, blockers: [], warnings: ["w1"], estimatedTokens: 4200 },
        p2: { eligible: false, blockers: ["LEGACY no migrable"], warnings: [], estimatedTokens: 0 },
      },
    );
    const out = await runWithRequestUser("u1", () =>
      svc.startBulk({ dryRun: true, mode: "in-place", limit: 50 }),
    );
    assert.equal(out.dryRun, true);
    assert.equal(out.totalScanned, 2);
    assert.equal(out.eligible.length, 1);
    assert.equal(out.eligible[0]?.projectId, "p1");
    assert.equal(out.skipped.length, 1);
    assert.equal(out.skipped[0]?.projectId, "p2");
    assert.equal(out.started.length, 0);
  });

  it("dryRun=false con confirm=true encola elegibles y aísla fallos por proyecto", async () => {
    const svc = makeBulkService(
      [
        { id: "p1", name: "Billing" },
        { id: "p2", name: "Broken" },
        { id: "p3", name: "LegacyERP" },
      ],
      {
        p1: { eligible: true, blockers: [], warnings: [], estimatedTokens: 3000 },
        p2: { eligible: true, blockers: [], warnings: [], estimatedTokens: 3000 },
        p3: { eligible: false, blockers: ["PAG_MISSING"], warnings: [], estimatedTokens: 0 },
      },
      {
        p1: { projectId: "p1", migrationId: "mig-1", jobId: "job-1" },
        p2: new Error("queue down"),
      },
    );
    const out = await runWithRequestUser("u1", () =>
      svc.startBulk({ dryRun: false, confirm: true, mode: "in-place", limit: 50 }),
    );
    assert.equal(out.started.length, 1);
    assert.equal(out.started[0]?.migrationId, "mig-1");
    assert.equal(out.failed.length, 1);
    assert.equal(out.failed[0]?.projectId, "p2");
    assert.equal(out.skipped.length, 1);
    assert.equal(out.skipped[0]?.projectId, "p3");
  });
});
