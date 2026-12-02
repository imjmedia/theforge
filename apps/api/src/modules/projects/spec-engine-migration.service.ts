/**
 * @module spec-engine-migration.service
 * Migración de motor V1 → V2 («lift asistido») de un proyecto existente.
 *
 * Flujo (job exclusivo `spec-engine-migrate`, un solo intento):
 * `start` crea la fila `PENDING` (índice único parcial: una activa por proyecto) y encola;
 * `runJob` toma snapshot por etapa → `buildSpec` (LLM acotado) por etapa con MDD → valida →
 * persiste TODO en una única transacción con CAS (proyecto `V1`, etapa por `updatedAt`) →
 * recalcula semáforo y estimación fuera de la transacción (best-effort, avisa si falla) y solo
 * entonces marca `SUCCEEDED`: el candado de escritura se mantiene (fase `post-process`) hasta
 * capturar el `updatedAt` final de cada etapa, así ninguna edición queda absorbida por el CAS del rollback.
 * Un latido (`heartbeatAt`) permite liberar filas RUNNING de procesos muertos (ver guard).
 * `rollback` restaura los snapshots (contenidos, grafos, semáforo, `shortTermContext`, estimación;
 * job `spec-engine-rollback`).
 *
 * Modos: `in-place` (con snapshot y rollback) y `clone` (copia el proyecto y migra la copia;
 * el original no se toca y no necesita rollback: se elimina la copia).
 */
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
  forwardRef,
} from "@nestjs/common";
import { Prisma } from "@theforge/database";
import {
  specEngineMigrationStatusSchema,
  systemSpecGraphSchema,
  systemSpecGraphToPag,
  validateSystemSpecGraph,
  type BulkSpecEngineMigrationResult,
  type RollbackSpecEngineMigrationBody,
  type SpecEngineMigrationPreview,
  type SpecEngineMigrationStatus,
  type StartBulkSpecEngineMigrationBody,
  type StartSpecEngineMigrationBody,
  type SystemSpecGraph,
} from "@theforge/shared-types";
import { getRequestUserId, getRequestUserRole } from "../../common/request-user.store.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { SpecMigrationService } from "../ai-analysis/spec-migration/spec-migration.service.js";
import { DeliverablesQueueService } from "./deliverables-queue.service.js";
import { ProjectEstimationRecalcService } from "./project-estimation-recalc.service.js";
import { ProjectLifecycleService } from "./project-lifecycle.service.js";
import { StageSemaphoreSyncService } from "./stage-semaphore-sync.service.js";
import {
  ACTIVE_SPEC_ENGINE_MIGRATION_STATUSES,
  SPEC_ENGINE_MIGRATION_POST_PROCESS_PHASE,
  discardSpecEngineMigrationSnapshots,
  failActiveSpecEngineMigrations,
  getActiveSpecEngineMigration,
  type ActiveSpecEngineMigrationSummary,
} from "./spec-engine-migration.guard.js";
import {
  buildMigrationPreview,
  evaluateMigrationBlockers,
  sanitizeMigrationError,
  stageHasMdd,
  toNullableJsonInput,
  type MigrationProjectInput,
} from "./spec-engine-migration.util.js";

/** Migraciones conservadas por proyecto (las más recientes); las anteriores se borran al terminar con éxito. */
export const SPEC_ENGINE_MIGRATION_RETENTION = 3;

/** Cada cuánto late el job (`heartbeatAt`) mientras corre; el reaper libera filas RUNNING sin latido. */
export const SPEC_ENGINE_MIGRATION_HEARTBEAT_MS = 60_000;

/** Se lanza entre fases cuando la migración fue cancelada o el job abortado. */
export class SpecEngineMigrationCancelledError extends Error {
  constructor() {
    super("Migración cancelada");
    this.name = "SpecEngineMigrationCancelledError";
  }
}

/** Resultado de `start`. */
export type StartSpecEngineMigrationResult = {
  migrationId: string;
  jobId: string;
  /** Proyecto sobre el que corre la migración (la copia en modo `clone`). */
  projectId: string;
};

/** Resultado de `rollback`. */
export type RollbackSpecEngineMigrationResult = { migrationId: string; jobId: string };

/** Callback de progreso hacia la cola de entregables. */
export type SpecEngineMigrationProgress = (p: { percent: number; phase: string }) => void;

type StageWithEstimation = Prisma.StageGetPayload<{ include: { estimation: true } }>;
type ProjectWithStages = Prisma.ProjectGetPayload<{
  include: { stages: { include: { estimation: true } } };
}>;

/** Resultado del lift de una etapa, listo para persistir. */
type StageLift = {
  stageId: string;
  spec: SystemSpecGraph;
  mddContent: string;
  specContent: string;
};

@Injectable()
export class SpecEngineMigrationService {
  private readonly logger = new Logger(SpecEngineMigrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => SpecMigrationService))
    private readonly specMigration: SpecMigrationService,
    @Inject(forwardRef(() => DeliverablesQueueService))
    private readonly queue: DeliverablesQueueService,
    private readonly semaphoreSync: StageSemaphoreSyncService,
    private readonly estimationRecalc: ProjectEstimationRecalcService,
    private readonly lifecycle: ProjectLifecycleService,
  ) {}

  // ---------------------------------------------------------------------------
  // Lectura
  // ---------------------------------------------------------------------------

  /** Vista previa de elegibilidad, avisos y estimación. No invoca ningún LLM. */
  async preview(projectId: string): Promise<SpecEngineMigrationPreview> {
    const project = await this.loadProject(projectId);
    const traceCount = await this.countIntegrationTraces(projectId);
    const preview = buildMigrationPreview(this.toPreviewInput(project), {
      integrationTraceCount: traceCount,
    });
    const active = await getActiveSpecEngineMigration(this.prisma, projectId);
    if (active) {
      return {
        ...preview,
        eligible: false,
        blockers: [...preview.blockers, "Ya hay una migración en curso."],
      };
    }
    return preview;
  }

  /** Últimas migraciones del proyecto (más reciente primero). */
  async list(projectId: string): Promise<SpecEngineMigrationStatus[]> {
    const rows = await this.prisma.specEngineMigration.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      take: SPEC_ENGINE_MIGRATION_RETENTION,
    });
    return rows.map((row) => this.toStatus(row));
  }

  /** Estado de una migración del proyecto (polling de la UI). */
  async get(projectId: string, migrationId: string): Promise<SpecEngineMigrationStatus> {
    const row = await this.prisma.specEngineMigration.findFirst({
      where: { id: migrationId, projectId },
    });
    if (!row) throw new NotFoundException("Migración no encontrada");
    return this.toStatus(row);
  }

  // ---------------------------------------------------------------------------
  // Inicio / cancelación
  // ---------------------------------------------------------------------------

  /**
   * Valida elegibilidad, crea la fila `PENDING` y encola el job exclusivo.
   * @throws ConflictException 409 si el proyecto está archivado o ya hay una migración activa
   *   (el cuerpo incluye `migrationId`/`jobId` de la activa: reintentar es idempotente).
   * @throws UnprocessableEntityException 422 si no es migrable (LEGACY, ya V2, sin MDD o sin PAG).
   */
  async start(
    projectId: string,
    body: Pick<StartSpecEngineMigrationBody, "mode">,
  ): Promise<StartSpecEngineMigrationResult> {
    const project = await this.loadProject(projectId);
    this.assertEligible(project);

    if (body.mode === "clone") {
      return this.startClone(project);
    }
    return this.startOnProject(project.id, "in-place");
  }

  /**
   * Migración automática V1 → V2 para uno, varios o todos los proyectos elegibles.
   * - `dryRun: true`: devuelve el plan (`eligible` / `skipped`) sin encolar jobs ni invocar LLM.
   * - `dryRun: false`: exige `confirm: true` y encola cada proyecto elegible de forma aislada
   *   (con su propio candado `SpecEngineMigration_project_active_key` y snapshots de rollback).
   */
  async startBulk(body: StartBulkSpecEngineMigrationBody): Promise<BulkSpecEngineMigrationResult> {
    if (!body.dryRun && body.confirm !== true) {
      throw new UnprocessableEntityException({
        code: "SPEC_ENGINE_BULK_CONFIRM_REQUIRED",
        message: "Se requiere confirm: true para ejecutar la migración en bloque (o usa dryRun: true para previsualizar).",
      });
    }

    const userId = getRequestUserId();
    const role = getRequestUserRole();
    const isAdmin = role === "admin" || role === "super_admin";

    const where: Prisma.ProjectWhereInput = {
      archivedAt: null,
      specEngineVersion: "V1",
      ...(body.projectIds?.length ? { id: { in: body.projectIds } } : {}),
      ...(!isAdmin ? { userId } : {}),
    };

    const candidates = await this.prisma.project.findMany({
      where,
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
      take: body.limit,
    });

    const result: BulkSpecEngineMigrationResult = {
      dryRun: body.dryRun,
      mode: body.mode,
      totalScanned: candidates.length,
      started: [],
      eligible: [],
      skipped: [],
      failed: [],
    };

    for (const candidate of candidates) {
      try {
        const preview = await this.preview(candidate.id);
        if (!preview.eligible) {
          result.skipped.push({
            projectId: candidate.id,
            projectName: candidate.name,
            reasons: preview.blockers,
          });
          continue;
        }
        if (body.dryRun) {
          result.eligible.push({
            projectId: candidate.id,
            projectName: candidate.name,
            estimatedTokens: preview.estimatedTokens,
            warnings: preview.warnings,
          });
          continue;
        }
        const started = await this.start(candidate.id, { mode: body.mode });
        result.started.push({
          projectId: candidate.id,
          projectName: candidate.name,
          targetProjectId: started.projectId,
          migrationId: started.migrationId,
          jobId: started.jobId,
        });
      } catch (err) {
        result.failed.push({
          projectId: candidate.id,
          projectName: candidate.name,
          error: sanitizeMigrationError(err instanceof Error ? err.message : String(err)),
        });
      }
    }

    return result;
  }

  /** Cancela una migración PENDING/RUNNING; el job la detecta entre fases. */
  async cancel(
    projectId: string,
    migrationId: string,
  ): Promise<{ id: string; status: "CANCELLED" }> {
    const row = await this.prisma.specEngineMigration.findFirst({
      where: { id: migrationId, projectId },
      select: { id: true, status: true, jobId: true },
    });
    if (!row) throw new NotFoundException("Migración no encontrada");
    // En `post-process` V2 ya está persistido: cancelar dejaría el proyecto en V2 sin rollback posible.
    const result = await this.prisma.specEngineMigration.updateMany({
      where: {
        id: migrationId,
        status: { in: [...ACTIVE_SPEC_ENGINE_MIGRATION_STATUSES] },
        phase: { not: SPEC_ENGINE_MIGRATION_POST_PROCESS_PHASE },
      },
      data: { status: "CANCELLED", phase: "cancelled", finishedAt: new Date() },
    });
    if (result.count !== 1) {
      throw new ConflictException({
        code: "SPEC_ENGINE_MIGRATION_NOT_CANCELLABLE",
        message: `La migración ya está en estado ${row.status} y está terminando; no se puede cancelar.`,
      });
    }
    await discardSpecEngineMigrationSnapshots(this.prisma, [migrationId]).catch(() => undefined);
    if (row.jobId) {
      await this.queue.cancelJob(row.jobId, projectId).catch((err: unknown) => {
        this.logger.warn(
          `cancelJob(${row.jobId}) falló: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }
    return { id: migrationId, status: "CANCELLED" };
  }

  // ---------------------------------------------------------------------------
  // Job de migración
  // ---------------------------------------------------------------------------

  /**
   * Ejecuta la migración por fases. Un solo intento: ante error marca `FAILED` y relanza.
   * Si la migración ya no está `PENDING` (cancelada o ya procesada) no hace nada.
   * @param migrationId - Fila creada por `start`.
   * @param ctx - `signal` de aborto de la cola y `onProgress` para el polling de job.
   */
  async runJob(
    migrationId: string,
    ctx: {
      signal?: AbortSignal;
      onProgress?: SpecEngineMigrationProgress;
      /** Intervalo del latido (solo pruebas). */
      heartbeatMs?: number;
    } = {},
  ): Promise<{ migrationId: string; status: string; warnings: string[] }> {
    const claimed = await this.prisma.specEngineMigration.updateMany({
      where: { id: migrationId, status: "PENDING" },
      data: {
        status: "RUNNING",
        phase: "snapshot",
        progress: 2,
        startedAt: new Date(),
        heartbeatAt: new Date(),
      },
    });
    if (claimed.count !== 1) {
      return { migrationId, status: "SKIPPED", warnings: [] };
    }

    // Latido independiente de las fases: una llamada LLM larga no debe parecer un proceso muerto.
    const heartbeat = setInterval(() => {
      void this.prisma.specEngineMigration
        .updateMany({ where: { id: migrationId, status: "RUNNING" }, data: { heartbeatAt: new Date() } })
        .catch(() => undefined);
    }, ctx.heartbeatMs ?? SPEC_ENGINE_MIGRATION_HEARTBEAT_MS);
    heartbeat.unref?.();

    const warnings: string[] = [];
    let persisted = false;
    try {
      const migration = await this.prisma.specEngineMigration.findUnique({
        where: { id: migrationId },
        select: { projectId: true },
      });
      if (!migration) throw new NotFoundException("Migración no encontrada");
      const { projectId } = migration;

      await this.checkpoint(migrationId, ctx.signal);
      const project = await this.loadProject(projectId);
      const blockers = evaluateMigrationBlockers(this.toPreviewInput(project));
      if (blockers.length > 0) {
        throw new UnprocessableEntityException({
          code: blockers[0]!.code,
          message: blockers.map((b) => b.message).join(" "),
        });
      }
      const stages = project.stages.filter(stageHasMdd).sort((a, b) => a.ordinal - b.ordinal);

      // Fase 1: snapshot (rollback sin pérdida).
      await this.takeSnapshots(migrationId, project, stages);
      await this.report(migrationId, "snapshot", 8, ctx);

      // Fase 2: lift por etapa con MDD (si no hay etapas con MDD, cambio directo a V2 sin LLM).
      const lifts: StageLift[] = [];
      if (stages.length === 0) {
        warnings.push("Cambio directo a V2 sin MDD (0 tokens): BRD/DBGA/Benchmark conservados intactos.");
        await this.saveWarnings(migrationId, warnings);
      }
      for (const [index, stage] of stages.entries()) {
        await this.checkpoint(migrationId, ctx.signal);
        const progress = 10 + Math.round((70 * index) / stages.length);
        await this.report(migrationId, `lift:${stage.ordinal}`, progress, ctx);
        const built = await this.specMigration.buildSpec({
          projectId,
          stageId: stage.id,
          signal: ctx.signal,
        });
        for (const w of built.warnings) warnings.push(`Etapa ${stage.ordinal}: ${w}`);
        this.logger.log(
          `[spec-engine-migration ${migrationId}] etapa ${stage.ordinal}: tokens prompt=${built.tokenUsage.promptTokens} completion=${built.tokenUsage.completionTokens}`,
        );
        lifts.push({
          stageId: stage.id,
          spec: built.spec,
          mddContent: built.mddContent,
          specContent: built.specContent,
        });
        await this.saveWarnings(migrationId, warnings);
      }

      // Fase 3: validación determinista previa a escribir nada.
      await this.checkpoint(migrationId, ctx.signal);
      await this.report(migrationId, "validate", 85, ctx);
      this.validateLifts(lifts, stages);

      // Fase 4: persistencia atómica.
      await this.checkpoint(migrationId, ctx.signal);
      await this.report(migrationId, "persist", 90, ctx);
      await this.persist(migrationId, projectId, lifts, warnings);
      persisted = true;

      // Fase 5 (tras commit, aún RUNNING/`post-process`): semáforo y estimación; un fallo es aviso, no fatal.
      const postWarnings = await this.recalculate(projectId, lifts);
      warnings.push(...postWarnings);
      await this.refreshStageUpdatedAtAfter(migrationId, lifts);
      await this.finalizeSucceeded(migrationId, warnings);
      await this.pruneOldMigrations(projectId);
      ctx.onProgress?.({ percent: 100, phase: "done" });
      return { migrationId, status: "SUCCEEDED", warnings };
    } catch (err) {
      if (persisted) {
        // V2 ya está persistido: nunca se marca FAILED/CANCELLED; se cierra como SUCCEEDED con aviso.
        warnings.push(`El post-proceso terminó con error: ${this.errorMessage(err)}`);
        this.logger.error(`[spec-engine-migration ${migrationId}] error en post-proceso: ${this.rawErrorMessage(err)}`);
        await this.finalizeSucceeded(migrationId, warnings).catch(() => undefined);
        return { migrationId, status: "SUCCEEDED", warnings };
      }
      if (err instanceof SpecEngineMigrationCancelledError || ctx.signal?.aborted) {
        await this.prisma.specEngineMigration.updateMany({
          where: { id: migrationId, status: { in: [...ACTIVE_SPEC_ENGINE_MIGRATION_STATUSES] } },
          data: { status: "CANCELLED", phase: "cancelled", finishedAt: new Date() },
        });
        // Nada que restaurar: el snapshot de una migración cancelada no se conserva.
        await discardSpecEngineMigrationSnapshots(this.prisma, [migrationId]).catch(() => undefined);
        return { migrationId, status: "CANCELLED", warnings };
      }
      // El detalle crudo (puede traer URLs/cabeceras del proveedor) solo va al log; la fila guarda un mensaje saneado.
      this.logger.error(`[spec-engine-migration ${migrationId}] falló: ${this.rawErrorMessage(err)}`);
      await failActiveSpecEngineMigrations(this.prisma, [migrationId], this.errorMessage(err));
      throw err;
    } finally {
      clearInterval(heartbeat);
    }
  }

  /**
   * Cierra como FAILED una migración activa cuyo job murió o se estancó en la cola (handlers
   * `failed`/`stalled`). No toca filas ya terminadas; libera el candado y borra el snapshot.
   * Si el job ya había persistido V2 (`post-process`) la cierra como SUCCEEDED.
   * @param reason - Motivo (se sanea antes de guardarlo).
   */
  async markJobFailed(migrationId: string, reason: string): Promise<void> {
    const post = await this.prisma.specEngineMigration.updateMany({
      where: {
        id: migrationId,
        status: "RUNNING",
        phase: SPEC_ENGINE_MIGRATION_POST_PROCESS_PHASE,
      },
      data: { status: "SUCCEEDED", phase: "done", progress: 100, finishedAt: new Date() },
    });
    if (post.count > 0) return;
    const message = sanitizeMigrationError(`El job de migración terminó de forma anómala: ${reason}`);
    const count = await failActiveSpecEngineMigrations(this.prisma, [migrationId], message);
    if (count > 0) {
      this.logger.warn(`[spec-engine-migration ${migrationId}] marcada FAILED por fallo/stall del job: ${reason}`);
    }
  }

  /** Marca SUCCEEDED (CAS sobre RUNNING) al terminar el post-proceso; libera el candado de escritura. */
  private async finalizeSucceeded(migrationId: string, warnings: string[]): Promise<void> {
    await this.prisma.specEngineMigration.updateMany({
      where: { id: migrationId, status: "RUNNING" },
      data: {
        status: "SUCCEEDED",
        phase: "done",
        progress: 100,
        finishedAt: new Date(),
        warnings: warnings as Prisma.InputJsonValue,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Rollback
  // ---------------------------------------------------------------------------

  /**
   * Valida y encola el job `spec-engine-rollback` de una migración `SUCCEEDED` in-place.
   * @throws ConflictException 409 si hubo ediciones posteriores (salvo `force`), si ya se revirtió
   *   o si el proyecto no está en V2.
   * @throws UnprocessableEntityException 422 si la migración fue en modo clone.
   */
  async rollback(
    projectId: string,
    body: Pick<RollbackSpecEngineMigrationBody, "migrationId" | "force">,
  ): Promise<RollbackSpecEngineMigrationResult> {
    await this.assertRollbackAllowed(projectId, body.migrationId, body.force === true);
    // Un rollback por migración: jobId determinista; si ya hay uno encolado/activo, 409 (sin Date.now()).
    const rollbackJobId = `deliv-rollback-${projectId}-${body.migrationId}`;
    const busy = await this.queue.prepareExclusiveJobSlot(rollbackJobId, {
      type: "spec-engine-rollback",
      migrationId: body.migrationId,
    });
    if (busy) {
      throw new ConflictException({
        code: "SPEC_ENGINE_ROLLBACK_IN_PROGRESS",
        message: "Ya hay un rollback de esta migración en curso.",
        jobId: busy,
      });
    }
    const jobId = await this.queue.enqueue(
      {
        type: "spec-engine-rollback",
        projectId,
        migrationId: body.migrationId,
        force: body.force === true,
      },
      // `prepareExclusiveJobSlot` ya retiró un job terminado con este id (BullMQ ignora un `add` con jobId existente).
      { jobId: rollbackJobId },
    );
    return { migrationId: body.migrationId, jobId };
  }

  /** Ejecuta el rollback (lo invoca el job). Transacción única con CAS sobre `updatedAt` posterior a migrar. */
  async runRollback(
    migrationId: string,
    options: { force?: boolean; signal?: AbortSignal } = {},
  ): Promise<{ migrationId: string; status: "ROLLED_BACK" }> {
    if (options.signal?.aborted) throw new SpecEngineMigrationCancelledError();
    const migration = await this.prisma.specEngineMigration.findUnique({
      where: { id: migrationId },
      include: { stageSnapshots: true },
    });
    if (!migration) throw new NotFoundException("Migración no encontrada");
    this.assertRollbackState(migration);
    const force = options.force === true;

    await this.prisma.$transaction(
      async (tx) => {
        const marked = await tx.specEngineMigration.updateMany({
          where: { id: migrationId, status: "SUCCEEDED" },
          data: { status: "ROLLED_BACK", phase: "rolled-back", rolledBackAt: new Date() },
        });
        if (marked.count !== 1) {
          throw new ConflictException({
            code: "SPEC_ENGINE_ROLLBACK_STATE",
            message: "La migración ya no está en estado SUCCEEDED.",
          });
        }
        const restoredEngine = await tx.project.updateMany({
          where: { id: migration.projectId, specEngineVersion: "V2" },
          data: { specEngineVersion: migration.projectSpecEngineVersionBefore ?? "V1" },
        });
        if (restoredEngine.count !== 1) {
          throw new ConflictException({
            code: "SPEC_ENGINE_ROLLBACK_STATE",
            message: "El proyecto ya no usa el motor V2; nada que revertir.",
          });
        }
        for (const snap of migration.stageSnapshots) {
          const where: Prisma.StageWhereInput = { id: snap.stageId };
          if (!force) {
            // Sin `stageUpdatedAtAfter` no hay CAS posible: `undefined` lo eliminaría; se rechaza explícitamente.
            if (!snap.stageUpdatedAtAfter) {
              throw new ConflictException({
                code: "SPEC_ENGINE_ROLLBACK_EDITED_AFTER",
                message:
                  "No se pudo verificar que la etapa no se editó después de migrar; el rollback sobrescribiría esos cambios. Usa force para forzarlo.",
                stageId: snap.stageId,
              });
            }
            where.updatedAt = snap.stageUpdatedAtAfter;
          }
          const restored = await tx.stage.updateMany({
            where,
            data: {
              mddContent: snap.mddContent,
              specContent: snap.specContent,
              systemSpecGraph: toNullableJsonInput(snap.systemSpecGraph),
              architectureGraph: toNullableJsonInput(snap.architectureGraph),
              documentAst: toNullableJsonInput(snap.documentAst),
              shortTermContext: toNullableJsonInput(snap.shortTermContext),
              status: snap.status,
              precisionScore: snap.precisionScore,
            },
          });
          if (restored.count !== 1) {
            throw new ConflictException({
              code: "SPEC_ENGINE_ROLLBACK_EDITED_AFTER",
              message:
                "Una etapa se editó después de migrar; el rollback sobrescribiría esos cambios. Usa force para forzarlo.",
              stageId: snap.stageId,
            });
          }
          const est = snap.estimation as {
            totalHours: number;
            totalMxn: number;
            teamStructure: Prisma.InputJsonValue;
          } | null;
          if (est) {
            await tx.estimation.upsert({
              where: { stageId: snap.stageId },
              create: {
                stageId: snap.stageId,
                totalHours: est.totalHours,
                totalMxn: est.totalMxn,
                teamStructure: est.teamStructure,
              },
              update: {
                totalHours: est.totalHours,
                totalMxn: est.totalMxn,
                teamStructure: est.teamStructure,
              },
            });
          } else {
            await tx.estimation.deleteMany({ where: { stageId: snap.stageId } });
          }
        }
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
    return { migrationId, status: "ROLLED_BACK" };
  }

  // ---------------------------------------------------------------------------
  // Internos: inicio
  // ---------------------------------------------------------------------------

  /** Modo clone: copia el proyecto (versión y grafo incluidos) y migra la copia; el original no se toca. */
  private async startClone(source: ProjectWithStages): Promise<StartSpecEngineMigrationResult> {
    const cloned = (await this.lifecycle.cloneProject(source.id, {
      name: `${source.name} (V2)`,
    })) as { id: string };
    try {
      return await this.startOnProject(cloned.id, "clone");
    } catch (err) {
      // La copia no sirve sin migración: se elimina para no dejar proyectos huérfanos.
      await this.prisma.project.delete({ where: { id: cloned.id } }).catch(() => undefined);
      throw err;
    }
  }

  private async startOnProject(
    projectId: string,
    mode: "in-place" | "clone",
  ): Promise<StartSpecEngineMigrationResult> {
    const active = await getActiveSpecEngineMigration(this.prisma, projectId);
    if (active) throw await this.activeConflict(active);

    let migrationId: string;
    try {
      const created = await this.prisma.specEngineMigration.create({
        data: {
          projectId,
          mode,
          fromVersion: "V1",
          toVersion: "V2",
          createdById: getRequestUserId(),
        },
        select: { id: true },
      });
      migrationId = created.id;
    } catch (err) {
      // Carrera: otra petición ganó el índice único parcial (una activa por proyecto).
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const winner = await getActiveSpecEngineMigration(this.prisma, projectId);
        if (winner) throw await this.activeConflict(winner);
      }
      throw err;
    }

    let jobId: string;
    try {
      jobId = await this.queue.enqueue(
        { type: "spec-engine-migrate", projectId, migrationId },
        { jobId: `deliv-migrate-${projectId}-${migrationId}` },
      );
    } catch (err) {
      // El gate exclusivo rechazó (cascada o stream activo): libera el índice único.
      await this.prisma.specEngineMigration.updateMany({
        where: { id: migrationId, status: "PENDING" },
        data: {
          status: "FAILED",
          phase: "failed",
          error: this.errorMessage(err),
          finishedAt: new Date(),
        },
      });
      throw err;
    }
    await this.prisma.specEngineMigration.updateMany({
      where: { id: migrationId },
      data: { jobId },
    });
    return { migrationId, jobId, projectId };
  }

  private async activeConflict(active: ActiveSpecEngineMigrationSummary): Promise<ConflictException> {
    const row = await this.prisma.specEngineMigration.findUnique({
      where: { id: active.id },
      select: { jobId: true },
    });
    return new ConflictException({
      statusCode: 409,
      code: "SPEC_ENGINE_MIGRATION_ACTIVE",
      message: "Ya hay una migración a V2 en curso para este proyecto.",
      migrationId: active.id,
      jobId: row?.jobId ?? null,
      status: active.status,
      phase: active.phase,
    });
  }

  private assertEligible(project: ProjectWithStages): void {
    const blockers = evaluateMigrationBlockers(this.toPreviewInput(project));
    const first = blockers[0];
    if (!first) return;
    const message = blockers.map((b) => b.message).join(" ");
    if (first.code === "ARCHIVED") {
      throw new ConflictException({ statusCode: 409, code: first.code, message });
    }
    throw new UnprocessableEntityException({ statusCode: 422, code: first.code, message });
  }

  // ---------------------------------------------------------------------------
  // Internos: job
  // ---------------------------------------------------------------------------

  /** Lanza `SpecEngineMigrationCancelledError` si hubo aborto o la fila pasó a CANCELLED. */
  private async checkpoint(migrationId: string, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new SpecEngineMigrationCancelledError();
    const row = await this.prisma.specEngineMigration.findUnique({
      where: { id: migrationId },
      select: { status: true },
    });
    if (!row || row.status === "CANCELLED") throw new SpecEngineMigrationCancelledError();
  }

  private async report(
    migrationId: string,
    phase: string,
    progress: number,
    ctx: { onProgress?: SpecEngineMigrationProgress },
  ): Promise<void> {
    await this.prisma.specEngineMigration.updateMany({
      where: { id: migrationId, status: "RUNNING" },
      data: { phase, progress, heartbeatAt: new Date() },
    });
    ctx.onProgress?.({ percent: progress, phase });
  }

  private async saveWarnings(migrationId: string, warnings: string[]): Promise<void> {
    await this.prisma.specEngineMigration.updateMany({
      where: { id: migrationId, status: "RUNNING" },
      data: { warnings: warnings as Prisma.InputJsonValue },
    });
  }

  /** Copia mínima de cada etapa a migrar + totales de estimación y versión previa del proyecto. */
  private async takeSnapshots(
    migrationId: string,
    project: ProjectWithStages,
    stages: StageWithEstimation[],
  ): Promise<void> {
    const sum = (pick: (s: StageWithEstimation) => number) =>
      stages.reduce((acc, s) => acc + (s.estimation ? pick(s) : 0), 0);
    await this.prisma.specEngineMigration.update({
      where: { id: migrationId },
      data: {
        projectSpecEngineVersionBefore: project.specEngineVersion,
        estimationSnapshot: {
          totalHours: sum((s) => s.estimation!.totalHours),
          totalMxn: sum((s) => Number(s.estimation!.totalMxn)),
        } as Prisma.InputJsonValue,
      },
    });
    if (stages.length === 0) return;
    await this.prisma.specEngineMigrationStageSnapshot.createMany({
      data: stages.map((stage) => ({
        migrationId,
        stageId: stage.id,
        mddContent: stage.mddContent,
        specContent: stage.specContent,
        systemSpecGraph: toNullableJsonInput(stage.systemSpecGraph),
        architectureGraph: toNullableJsonInput(stage.architectureGraph),
        documentAst: toNullableJsonInput(stage.documentAst),
        shortTermContext: toNullableJsonInput(stage.shortTermContext),
        status: stage.status,
        precisionScore: stage.precisionScore,
        estimation: stage.estimation
          ? ({
              totalHours: stage.estimation.totalHours,
              totalMxn: stage.estimation.totalMxn,
              teamStructure: stage.estimation.teamStructure,
            } as Prisma.InputJsonValue)
          : Prisma.DbNull,
        stageUpdatedAtBefore: stage.updatedAt,
      })),
    });
  }

  /** Esquema zod + integridad referencial de cada spec; cualquier error aborta antes de escribir. */
  private validateLifts(lifts: StageLift[], stages: StageWithEstimation[]): void {
    for (const lift of lifts) {
      const ordinal = stages.find((s) => s.id === lift.stageId)?.ordinal ?? "?";
      const parsed = systemSpecGraphSchema.safeParse(lift.spec);
      if (!parsed.success) {
        throw new UnprocessableEntityException({
          code: "SPEC_INVALID",
          message: `Etapa ${ordinal}: el SystemSpecGraph generado no cumple el esquema (${parsed.error.issues
            .slice(0, 3)
            .map((i) => i.message)
            .join("; ")}).`,
        });
      }
      const verdict = validateSystemSpecGraph(parsed.data);
      if (!verdict.ok) {
        throw new UnprocessableEntityException({
          code: "SPEC_INVALID",
          message: `Etapa ${ordinal}: ${verdict.errors.slice(0, 3).join("; ")}`,
        });
      }
    }
  }

  /**
   * Persistencia en UNA transacción: fase `post-process` (CAS contra cancelación; la fila sigue RUNNING
   * y el candado de escritura activo), proyecto V1→V2 (CAS) y cada etapa con CAS sobre `updatedAt`.
   * Cualquier conflicto revierte todo (sin escritura parcial). `SUCCEEDED` se marca al final del post-proceso.
   */
  private async persist(
    migrationId: string,
    projectId: string,
    lifts: StageLift[],
    warnings: string[],
  ): Promise<void> {
    const snapshots = await this.prisma.specEngineMigrationStageSnapshot.findMany({
      where: { migrationId },
    });
    await this.prisma.$transaction(
      async (tx) => {
        const done = await tx.specEngineMigration.updateMany({
          where: { id: migrationId, status: "RUNNING" },
          data: {
            phase: SPEC_ENGINE_MIGRATION_POST_PROCESS_PHASE,
            progress: 95,
            heartbeatAt: new Date(),
            warnings: warnings as Prisma.InputJsonValue,
          },
        });
        if (done.count !== 1) throw new SpecEngineMigrationCancelledError();

        const engine = await tx.project.updateMany({
          where: { id: projectId, specEngineVersion: "V1" },
          data: { specEngineVersion: "V2" },
        });
        if (engine.count !== 1) {
          throw new ConflictException({
            code: "SPEC_ENGINE_CAS_PROJECT",
            message: "El proyecto cambió de motor durante la migración; no se escribió nada.",
          });
        }

        for (const lift of lifts) {
          const snap = snapshots.find((s) => s.stageId === lift.stageId);
          if (!snap) {
            throw new ConflictException({
              code: "SPEC_ENGINE_SNAPSHOT_MISSING",
              message: `Falta el snapshot de la etapa ${lift.stageId}; no se escribió nada.`,
            });
          }
          const pag = systemSpecGraphToPag(lift.spec) as unknown as Prisma.InputJsonValue;
          const written = await tx.stage.updateMany({
            where: { id: lift.stageId, updatedAt: snap.stageUpdatedAtBefore },
            data: {
              systemSpecGraph: lift.spec as unknown as Prisma.InputJsonValue,
              architectureGraph: pag,
              documentAst: pag,
              mddContent: lift.mddContent,
              specContent: lift.specContent,
            },
          });
          if (written.count !== 1) {
            throw new ConflictException({
              code: "SPEC_ENGINE_CAS_STAGE",
              message:
                "Una etapa se editó mientras se migraba; no se escribió nada. Reintenta la migración.",
              stageId: lift.stageId,
            });
          }
          const fresh = await tx.stage.findUnique({
            where: { id: lift.stageId },
            select: { updatedAt: true },
          });
          if (fresh) {
            await tx.specEngineMigrationStageSnapshot.updateMany({
              where: { migrationId, stageId: lift.stageId },
              data: { stageUpdatedAtAfter: fresh.updatedAt },
            });
          }
        }
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  }

  /** Semáforo y estimación tras commit. Devuelve avisos (nunca lanza). */
  private async recalculate(projectId: string, lifts: StageLift[]): Promise<string[]> {
    const warnings: string[] = [];
    for (const lift of lifts) {
      try {
        await this.semaphoreSync.syncFromPersisted(projectId, lift.stageId, {
          reason: "spec-engine-migration",
        });
      } catch (err) {
        warnings.push(`No se pudo recalcular el semáforo (${lift.stageId}): ${this.errorMessage(err)}`);
      }
      try {
        const stage = await this.prisma.stage.findUnique({
          where: { id: lift.stageId },
          select: { mddContent: true, infraContent: true, status: true, systemSpecGraph: true },
        });
        if (stage) {
          await this.estimationRecalc.recalcAndUpsert(lift.stageId, {
            mddContent: stage.mddContent,
            infraContent: stage.infraContent,
            status: stage.status,
            systemSpecGraph: stage.systemSpecGraph,
          });
        }
      } catch (err) {
        warnings.push(`No se pudo recalcular la estimación (${lift.stageId}): ${this.errorMessage(err)}`);
      }
    }
    return warnings;
  }

  /**
   * El sync de semáforo reescribe la etapa (cambia `updatedAt`): se refresca `stageUpdatedAtAfter`
   * para que el CAS del rollback solo detecte ediciones posteriores a la migración completa.
   */
  private async refreshStageUpdatedAtAfter(migrationId: string, lifts: StageLift[]): Promise<void> {
    for (const lift of lifts) {
      try {
        const stage = await this.prisma.stage.findUnique({
          where: { id: lift.stageId },
          select: { updatedAt: true },
        });
        if (!stage) continue;
        await this.prisma.specEngineMigrationStageSnapshot.updateMany({
          where: { migrationId, stageId: lift.stageId },
          data: { stageUpdatedAtAfter: stage.updatedAt },
        });
      } catch (err) {
        this.logger.warn(
          `refreshStageUpdatedAtAfter(${lift.stageId}) falló: ${this.errorMessage(err)}`,
        );
      }
    }
  }

  /** Conserva las últimas `SPEC_ENGINE_MIGRATION_RETENTION` migraciones; borra las más viejas terminadas. */
  private async pruneOldMigrations(projectId: string): Promise<void> {
    try {
      const rows = await this.prisma.specEngineMigration.findMany({
        where: { projectId },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      const stale = rows.slice(SPEC_ENGINE_MIGRATION_RETENTION).map((r) => r.id);
      if (stale.length === 0) return;
      await this.prisma.specEngineMigration.deleteMany({
        where: { id: { in: stale }, status: { notIn: [...ACTIVE_SPEC_ENGINE_MIGRATION_STATUSES] } },
      });
    } catch (err) {
      this.logger.warn(`pruneOldMigrations(${projectId}) falló: ${this.errorMessage(err)}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Internos: rollback
  // ---------------------------------------------------------------------------

  private assertRollbackState(migration: {
    status: string;
    mode: string;
    projectSpecEngineVersionBefore: string | null;
  }): void {
    if (migration.mode !== "in-place") {
      throw new UnprocessableEntityException({
        code: "SPEC_ENGINE_ROLLBACK_MODE",
        message: "Solo las migraciones in-place se revierten; elimina el proyecto clonado.",
      });
    }
    if (migration.status !== "SUCCEEDED") {
      throw new ConflictException({
        code: "SPEC_ENGINE_ROLLBACK_STATE",
        message: `Solo se revierte una migración SUCCEEDED (estado actual: ${migration.status}).`,
      });
    }
  }

  private async assertRollbackAllowed(
    projectId: string,
    migrationId: string,
    force: boolean,
  ): Promise<void> {
    const migration = await this.prisma.specEngineMigration.findFirst({
      where: { id: migrationId, projectId },
      include: { stageSnapshots: true },
    });
    if (!migration) throw new NotFoundException("Migración no encontrada");
    this.assertRollbackState(migration);
    const active = await getActiveSpecEngineMigration(this.prisma, projectId);
    if (active) throw await this.activeConflict(active);
    if (force) return;
    for (const snap of migration.stageSnapshots) {
      const stage = await this.prisma.stage.findUnique({
        where: { id: snap.stageId },
        select: { updatedAt: true },
      });
      if (!stage || !snap.stageUpdatedAtAfter || stage.updatedAt.getTime() !== snap.stageUpdatedAtAfter.getTime()) {
        throw new ConflictException({
          code: "SPEC_ENGINE_ROLLBACK_EDITED_AFTER",
          message:
            "Una etapa se editó después de migrar; el rollback sobrescribiría esos cambios. Usa force para forzarlo.",
          stageId: snap.stageId,
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Internos: utilidades
  // ---------------------------------------------------------------------------

  private async loadProject(projectId: string): Promise<ProjectWithStages> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { stages: { orderBy: { ordinal: "asc" }, include: { estimation: true } } },
    });
    if (!project) throw new NotFoundException("Project not found");
    return project;
  }

  private async countIntegrationTraces(projectId: string): Promise<number> {
    return this.prisma.integrationTrace.count({
      where: { OR: [{ newProjectId: projectId }, { legacyProjectId: projectId }] },
    });
  }

  private toPreviewInput(project: ProjectWithStages): MigrationProjectInput {
    return {
      projectType: project.projectType,
      specEngineVersion: project.specEngineVersion,
      archivedAt: project.archivedAt,
      linkedNewProjectId: project.linkedNewProjectId,
      stages: project.stages.map((s) => ({
        id: s.id,
        ordinal: s.ordinal,
        mddContent: s.mddContent,
        architectureGraph: s.architectureGraph,
        documentAst: s.documentAst,
        handoffSnapshot: s.handoffSnapshot,
        linkedNewProjectId: s.linkedNewProjectId,
      })),
    };
  }

  private toStatus(row: {
    id: string;
    status: string;
    phase: string;
    progress: number;
    warnings: unknown;
    error: string | null;
    mode: string;
    createdAt: Date;
    finishedAt: Date | null;
  }): SpecEngineMigrationStatus {
    const warnings = Array.isArray(row.warnings)
      ? row.warnings.filter((w): w is string => typeof w === "string")
      : [];
    return specEngineMigrationStatusSchema.parse({
      id: row.id,
      status: row.status,
      phase: row.phase,
      progress: row.progress,
      warnings,
      ...(row.error ? { error: row.error } : {}),
      canRollback: row.mode === "in-place" && row.status === "SUCCEEDED",
      createdAt: row.createdAt.toISOString(),
      ...(row.finishedAt ? { finishedAt: row.finishedAt.toISOString() } : {}),
    });
  }

  /** Mensaje saneado (sin URLs/claves, ~300 chars) apto para persistir y mostrar. */
  private errorMessage(err: unknown): string {
    return sanitizeMigrationError(this.rawErrorMessage(err));
  }

  /** Mensaje crudo (hasta 2000 chars): solo para logs del servidor, nunca para persistir. */
  private rawErrorMessage(err: unknown): string {
    if (err instanceof Error) {
      const response = (err as { getResponse?: () => unknown }).getResponse?.();
      if (response && typeof response === "object" && "message" in response) {
        return String((response as { message: unknown }).message).slice(0, 2000);
      }
      return err.message.slice(0, 2000);
    }
    return String(err).slice(0, 2000);
  }
}
