/**
 * @fileoverview Pruebas de `SpecMigrationService` con LLM y Prisma falsos (sin red ni BD).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { validateSystemSpecGraph } from "@theforge/shared-types";
import type { PrismaService } from "../../../prisma/prisma.service.js";
import type { AIFactory } from "../../ai/ai.factory.js";
import type { InvokableLlm } from "../utils/mdd-llm-retry.util.js";
import {
  episodicRowsToAdrs,
  selectMddForLift,
  SpecMigrationBlockedError,
  SpecMigrationInvalidError,
  SpecMigrationLiftError,
  SpecMigrationService,
} from "./spec-migration.service.js";

const pag = {
  version: "1.0.0",
  projectName: "Tienda",
  description: "Tienda en línea",
  stack: { runtime: "Node.js 20", backendFramework: "NestJS", frontendFramework: "React", database: "PostgreSQL", orm: "Prisma" },
  entities: [
    {
      name: "Customer",
      tableName: "customers",
      primaryKey: "id",
      fields: [
        { name: "id", type: "UUID", required: true, constraints: [] },
        { name: "email", type: "VARCHAR(255)", required: true, constraints: [{ type: "unique" }] },
      ],
    },
  ],
  endpoints: [
    { path: "/customers", method: "GET", authRequired: true, rolesAllowed: ["admin"], targetEntity: "Customer", errorCodes: [401] },
    { path: "/customers", method: "POST", authRequired: true, rolesAllowed: ["admin"], targetEntity: "Customer", errorCodes: [400] },
  ],
  services: [{ name: "CustomersModule", layer: "backend_module", handledEndpoints: ["/customers"], dependencies: [] }],
};

const mddV1 = [
  "## 1. Contexto",
  "Tienda en línea. Actores: admin.",
  "## 2. Arquitectura y Stack",
  "NestJS + React.",
  "## 3. Modelo de Datos",
  "CREATE TABLE customers (...);",
  "## 4. Contratos de API",
  "GET /customers",
  "## 5. Lógica y Edge Cases",
  "El email es único.",
  "## 6. Seguridad",
  "Rol admin gestiona clientes.",
  "## 7. Infraestructura",
  "Docker.",
].join("\n");

const goodLift = {
  scope: { inScope: ["Gestión de clientes"], outOfScope: ["Facturación"], actors: [{ name: "admin", description: "Administra" }] },
  screens: [
    { id: "customers-list", name: "Clientes", route: "/customers", authRequired: true, entities: ["Customer", "Ghost"], description: "Listado" },
  ],
  invariants: [{ id: "inv-email", title: "Email único", rule: "El email es único", entities: ["Customer"] }],
  security: { rbacMatrix: [{ role: "admin", resource: "Customer", actions: ["manage"] }] },
  infra: { healthCheckPath: "/health" },
  technicalMetadata: ["high_security"],
};

function fakePrisma(opts: { architectureGraph?: unknown; stage?: boolean; project?: boolean } = {}) {
  const writes: string[] = [];
  const prisma = {
    project: {
      findUnique: async () => (opts.project === false ? null : { name: "Tienda", userId: "u1" }),
      update: async () => writes.push("project.update"),
    },
    stage: {
      findFirst: async () =>
        opts.stage === false
          ? null
          : { architectureGraph: "architectureGraph" in opts ? opts.architectureGraph : pag, mddContent: mddV1, brdContent: "BRD: vender en línea." },
      update: async () => writes.push("stage.update"),
    },
    episodicMemory: {
      findMany: async () => [
        { id: "m1", content: "Usar PostgreSQL\nPor consistencia transaccional.", metadata: null },
      ],
    },
  };
  return { prisma: prisma as unknown as PrismaService, writes };
}

type Responder = (system: string, n: number) => unknown;

/** Servicio con LLM falso; `responder` decide la salida según el prompt de sistema (lift vs auditor). */
function makeService(prisma: PrismaService, responder: Responder, tune: { budget?: number } = {}) {
  const calls: Array<{ kind: "lift" | "auditor"; messages: number }> = [];
  const llm = (kind: "lift" | "auditor"): InvokableLlm =>
    ({
      invoke: async (messages: Array<{ content: unknown }>) => {
        calls.push({ kind, messages: messages.length });
        const out = responder(String(messages[0]?.content ?? ""), calls.length);
        if (out instanceof Promise) return out;
        const msg = new AIMessage(typeof out === "string" ? out : JSON.stringify(out));
        (msg as unknown as { usage_metadata: unknown }).usage_metadata = { input_tokens: 100, output_tokens: 50, total_tokens: 150 };
        return msg;
      },
    }) as unknown as InvokableLlm;
  class TestService extends SpecMigrationService {
    protected override async createLiftLlm() {
      return llm("lift");
    }
    protected override async createAuditorLlm() {
      return llm("auditor");
    }
    protected override liftBudgetMs() {
      return tune.budget ?? 60_000;
    }
    protected override auditorBudgetMs() {
      return tune.budget ?? 60_000;
    }
    protected override invokeOverrides() {
      return { minAttemptBudgetMs: 0, backoffMs: [0, 0, 0], maxAttempts: 1 };
    }
  }
  return { service: new TestService(prisma, {} as AIFactory), calls };
}

const route = (lift: unknown): Responder => (sys) =>
  sys.includes("Auditor de Dominio") ? { summary: "Revisado", gaps: [{ severity: "high", area: "rbac", description: "Falta rol viewer", refs: ["Customer"] }] } : lift;

describe("SpecMigrationService.buildSpec", () => {
  it("golden: PAG + MDD V1 → spec válido, compilados, avisos y tokens", async () => {
    const { prisma, writes } = fakePrisma();
    const { service, calls } = makeService(prisma, route(goodLift));
    const res = await service.buildSpec({ projectId: "p1", stageId: "s1" });
    assert.equal(validateSystemSpecGraph(res.spec).ok, true);
    assert.equal(res.spec.projectName, "Tienda");
    assert.deepEqual(res.spec.entities.map((e) => e.name), ["Customer"]);
    assert.equal(res.spec.endpoints.length, 2);
    assert.equal(res.spec.adrs.length, 1);
    assert.equal(res.spec.adrs[0]!.title, "Usar PostgreSQL");
    assert.equal(res.spec.screens[0]!.id, "customers-list");
    assert.deepEqual(res.spec.screens[0]!.entities, ["Customer"], "la entidad huérfana «Ghost» se descarta");
    assert.ok(res.warnings.some((w) => w.includes("Ghost")), "droppedRefs legible en warnings");
    assert.ok(res.warnings.some((w) => w.startsWith("Auditor [high/rbac]")));
    assert.ok(res.mddContent.includes("Customer"));
    assert.ok(res.specContent.length > 0);
    assert.deepEqual(res.tokenUsage, { promptTokens: 200, completionTokens: 100 });
    assert.deepEqual(calls.map((c) => c.kind), ["lift", "auditor"]);
    assert.deepEqual(writes, [], "no escribe en BD");
  });

  it("PAG faltante o inválido → sintetiza automáticamente el SystemSpecGraph completo desde MDD/BRD", async () => {
    const fullSpec = {
      projectName: "Tienda",
      stack: { language: "TypeScript", framework: "NestJS", database: "PostgreSQL", orm: "prisma", packageManager: "pnpm", packages: [] },
      scope: { inScope: ["Pedidos"], outOfScope: [], actors: [{ name: "Cliente", description: "Comprador final" }] },
      entities: [
        {
          name: "Order",
          tableName: "orders",
          fields: [{ name: "id", type: "uuid", required: true, constraints: { primaryKey: true, unique: true, required: true } }],
        },
      ],
      endpoints: [
        { method: "GET", path: "/api/orders", targetEntity: "Order", authRequired: true, rolesAllowed: ["USER"], summary: "Listar pedidos" },
      ],
      services: [{ name: "OrderService", layer: "backend_module", dependencies: [] }],
      screens: [],
      invariants: [],
      security: { rbacMatrix: [] },
      infra: { envVars: [], services: [] },
      adrs: [],
    };
    const { prisma } = fakePrisma({ architectureGraph: null });
    const { service, calls } = makeService(prisma, route(fullSpec));
    const res = await service.buildSpec({ projectId: "p1", stageId: "s1" });
    assert.equal(res.spec.projectName, "Tienda");
    assert.equal(res.spec.entities.length, 1);
    assert.ok(res.warnings.some((w) => /generados automáticamente/i.test(w)));
    assert.deepEqual(calls.map((c) => c.kind), ["lift", "auditor"]);
  });

  it("SpecMigrationAutoGraph truncado por length → fallback automático en 2 fases (PAG → lift)", async () => {
    const { prisma } = fakePrisma({ architectureGraph: null });
    let phase = 0;
    const { service } = makeService(prisma, (sys) => {
      if (/auditor/i.test(sys)) return { gaps: [] };
      phase += 1;
      if (phase === 1) {
        // Simula respuesta truncada (finish_reason=length) en el intento monolítico
        const err = new Error("[SpecMigrationAutoGraph] salida LLM truncada (length).");
        throw err;
      }
      if (phase === 2) {
        // Fase A: SpecMigrationAutoPag
        return pag;
      }
      // Fase B: runLift
      return goodLift;
    });
    const res = await service.buildSpec({ projectId: "p1", stageId: "s1" });
    assert.equal(res.spec.projectName, "Tienda");
    assert.ok(res.warnings.some((w) => /en 2 fases/i.test(w)));
  });

  it("etapa o proyecto inexistentes → bloqueado", async () => {
    const a = makeService(fakePrisma({ stage: false }).prisma, route(goodLift));
    await assert.rejects(() => a.service.buildSpec({ projectId: "p1", stageId: "s1" }), (e: unknown) => e instanceof SpecMigrationBlockedError && e.code === "STAGE_NOT_FOUND");
    const b = makeService(fakePrisma({ project: false }).prisma, route(goodLift));
    await assert.rejects(() => b.service.buildSpec({ projectId: "p1", stageId: "s1" }), (e: unknown) => e instanceof SpecMigrationBlockedError && e.code === "PROJECT_NOT_FOUND");
  });

  it("el LLM intenta cambiar entidades/endpoints/stack → se ignoran (congelados) y se avisa", async () => {
    const tampered = {
      ...goodLift,
      entities: [{ name: "Hacked", primaryKey: "id", fields: [{ name: "id", type: "UUID", required: true, constraints: [] }] }],
      endpoints: [{ path: "/hack", method: "GET", rolesAllowed: [] }],
      stack: { database: "MongoDB" },
    };
    const { service } = makeService(fakePrisma().prisma, route(tampered));
    const res = await service.buildSpec({ projectId: "p1", stageId: "s1" });
    assert.deepEqual(res.spec.entities.map((e) => e.name), ["Customer"]);
    assert.deepEqual(res.spec.endpoints.map((e) => e.path), ["/customers", "/customers"]);
    assert.equal(res.spec.stack.database, "PostgreSQL");
    for (const key of ["entities", "endpoints", "stack"]) {
      assert.ok(res.warnings.some((w) => w.includes(`«${key}»`)), `aviso de ${key} congelado`);
    }
  });

  it("salida inválida → 1 reparación y luego SpecMigrationLiftError(invalid)", async () => {
    const { service, calls } = makeService(fakePrisma().prisma, (sys) =>
      sys.includes("Auditor de Dominio") ? { summary: "", gaps: [] } : { scope: "no-es-objeto" },
    );
    await assert.rejects(
      () => service.buildSpec({ projectId: "p1", stageId: "s1" }),
      (e: unknown) => e instanceof SpecMigrationLiftError && e.reason === "invalid",
    );
    assert.equal(calls.filter((c) => c.kind === "lift").length, 2, "intento inicial + 1 reparación");
  });

  it("salida inválida y luego válida → la reparación la rescata", async () => {
    let lifts = 0;
    const { service } = makeService(fakePrisma().prisma, (sys) => {
      if (sys.includes("Auditor de Dominio")) return { summary: "", gaps: [] };
      lifts += 1;
      return lifts === 1 ? "no es json" : goodLift;
    });
    const res = await service.buildSpec({ projectId: "p1", stageId: "s1" });
    assert.equal(validateSystemSpecGraph(res.spec).ok, true);
    assert.equal(lifts, 2);
  });

  it("aborto previo al lift → AbortError sin llamar al LLM ni escribir", async () => {
    const { prisma, writes } = fakePrisma();
    const { service, calls } = makeService(prisma, route(goodLift));
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(
      () => service.buildSpec({ projectId: "p1", stageId: "s1", signal: ac.signal }),
      (e: unknown) => e instanceof Error && e.name === "AbortError",
    );
    assert.equal(calls.length, 0);
    assert.deepEqual(writes, []);
  });

  it("aborto durante el lift → AbortError sin reintento ni escrituras", async () => {
    const { prisma, writes } = fakePrisma();
    const ac = new AbortController();
    const { service, calls } = makeService(prisma, (sys) => {
      if (sys.includes("Auditor de Dominio")) return { summary: "", gaps: [] };
      ac.abort();
      return goodLift;
    });
    await assert.rejects(
      () => service.buildSpec({ projectId: "p1", stageId: "s1", signal: ac.signal }),
      (e: unknown) => e instanceof Error && e.name === "AbortError",
    );
    assert.equal(calls.filter((c) => c.kind === "lift").length, 1);
    assert.equal(calls.filter((c) => c.kind === "auditor").length, 0);
    assert.deepEqual(writes, []);
  });

  it("LLM que no responde → presupuesto agotado (SpecMigrationLiftError deadline)", async () => {
    const { service } = makeService(
      fakePrisma().prisma,
      () => new Promise(() => undefined),
      { budget: 80 },
    );
    await assert.rejects(
      () => service.buildSpec({ projectId: "p1", stageId: "s1" }),
      (e: unknown) => e instanceof SpecMigrationLiftError && e.reason === "deadline",
    );
  });

  it("auditor que falla se ignora con aviso", async () => {
    const { service } = makeService(fakePrisma().prisma, (sys) =>
      sys.includes("Auditor de Dominio") ? "texto sin json" : goodLift,
    );
    const res = await service.buildSpec({ projectId: "p1", stageId: "s1" });
    assert.ok(res.warnings.some((w) => w.startsWith("Auditor de dominio omitido")));
    assert.equal(validateSystemSpecGraph(res.spec).ok, true);
  });

  it("spec fusionado inválido → SpecMigrationInvalidError con los mensajes", async () => {
    class InvalidService extends SpecMigrationService {
      protected override async createLiftLlm() {
        return { invoke: async () => new AIMessage(JSON.stringify(goodLift)) } as unknown as InvokableLlm;
      }
      protected override invokeOverrides() {
        return { minAttemptBudgetMs: 0, maxAttempts: 1 };
      }
      protected override validateSpec() {
        return { ok: false, errors: ["Endpoint [GET /x] exige rol \"zzz\" no declarado"], warnings: [] };
      }
    }
    const service = new InvalidService(fakePrisma().prisma, {} as AIFactory);
    await assert.rejects(
      () => service.buildSpec({ projectId: "p1", stageId: "s1" }),
      (e: unknown) => e instanceof SpecMigrationInvalidError && e.errors[0]!.includes("zzz"),
    );
  });
});

describe("helpers del lift", () => {
  it("selectMddForLift: MDD pequeño pasa completo; MDD grande conserva §1,2,5,6,7 y omite §3/§4", () => {
    assert.equal(selectMddForLift(mddV1), mddV1);
    const big = [
      "## 1. Contexto\nA",
      `## 3. Modelo de Datos\n${"x".repeat(5_000)}`,
      `## 4. Contratos de API\n${"y".repeat(5_000)}`,
      "## 5. Lógica\nB",
      "## 6. Seguridad\nC",
    ].join("\n");
    const out = selectMddForLift(big, 1_000);
    assert.ok(out.includes("## 1. Contexto") && out.includes("## 5. Lógica") && out.includes("## 6. Seguridad"));
    assert.ok(!out.includes("xxxx") && !out.includes("yyyy"));
  });

  it("episodicRowsToAdrs: título de la primera línea, ids únicos y filas vacías descartadas", () => {
    const adrs = episodicRowsToAdrs([
      { id: "a", content: "# Usar Redis\nPara colas." },
      { id: "b", content: "   " },
      { id: "c", content: "Otro", metadata: { id: "adr-1", rationale: "Porque sí" } },
    ]);
    assert.equal(adrs.length, 2);
    assert.equal(adrs[0]!.title, "Usar Redis");
    assert.equal(adrs[1]!.rationale, "Porque sí");
    assert.notEqual(adrs[0]!.id, adrs[1]!.id);
  });
});
