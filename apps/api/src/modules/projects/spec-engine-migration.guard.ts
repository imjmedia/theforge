/**
 * @module spec-engine-migration.guard
 * Candado de escritura mientras un proyecto migra de motor V1 a V2: si existe una migración
 * `PENDING`/`RUNNING` en BD, cualquier ruta que escriba documentos responde 409.
 *
 * Consulta la BD (no un `Map` en memoria) para cubrir varias réplicas de la API y el worker.
 * Se expone también como función pura sobre Prisma para usarla desde módulos que no pueden
 * inyectar este provider sin ciclos (p. ej. `ai-analysis`).
 */
import { ConflictException, Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";

const guardLogger = new Logger("SpecEngineMigrationGuard");

/** Estados que bloquean el proyecto. */
export const ACTIVE_SPEC_ENGINE_MIGRATION_STATUSES = ["PENDING", "RUNNING"] as const;

/** Resumen mínimo de la migración activa que expone `GET /projects/:id` para que la UI se bloquee. */
export type ActiveSpecEngineMigrationSummary = {
  id: string;
  status: string;
  phase: string;
};

/** Mensaje de 409 compartido por todos los puntos de escritura. */
export const SPEC_ENGINE_MIGRATION_BLOCK_MESSAGE =
  "El proyecto está migrando al motor V2. Espera a que termine (o cancélala) antes de editar o generar.";

/** Minutos sin latido tras los que una migración RUNNING se considera abandonada (por defecto 15). */
export const SPEC_ENGINE_MIGRATION_STALE_DEFAULT_MINUTES = 15;

/** Fase en la que el job ya persistió V2 y solo recalcula semáforo/estimación. */
export const SPEC_ENGINE_MIGRATION_POST_PROCESS_PHASE = "post-process";

/**
 * Umbral (ms) sin latido para liberar una migración RUNNING. Configurable con la variable de entorno
 * `SPEC_ENGINE_MIGRATION_STALE_MINUTES`; un valor no numérico o ≤ 0 usa el valor por defecto.
 */
export function resolveSpecEngineMigrationStaleMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const minutes = Number(env.SPEC_ENGINE_MIGRATION_STALE_MINUTES);
  const effective =
    Number.isFinite(minutes) && minutes > 0 ? minutes : SPEC_ENGINE_MIGRATION_STALE_DEFAULT_MINUTES;
  return Math.round(effective * 60_000);
}

type MigrationDelegate = {
  findFirst: (args: unknown) => Promise<ActiveSpecEngineMigrationSummary | null>;
  findMany?: (args: unknown) => Promise<Array<{ id: string }>>;
  updateMany?: (args: unknown) => Promise<{ count: number }>;
};

type SnapshotDelegate = {
  deleteMany?: (args: unknown) => Promise<{ count: number }>;
};

/**
 * Pasa a FAILED las migraciones activas indicadas (libera el candado de escritura) y borra sus
 * snapshots: una migración que no escribió nada no tiene qué restaurar. La fila de estado se conserva.
 * @param prisma - Cliente Prisma (o doble parcial).
 * @param migrationIds - Migraciones a cerrar; solo se tocan las que sigan PENDING/RUNNING.
 * @param error - Mensaje ya saneado y legible para la UI.
 */
export async function failActiveSpecEngineMigrations(
  prisma: object,
  migrationIds: string[],
  error: string,
): Promise<number> {
  if (migrationIds.length === 0) return 0;
  const client = prisma as {
    specEngineMigration?: MigrationDelegate;
    specEngineMigrationStageSnapshot?: SnapshotDelegate;
  };
  const updated = await client.specEngineMigration?.updateMany?.({
    where: { id: { in: migrationIds }, status: { in: [...ACTIVE_SPEC_ENGINE_MIGRATION_STATUSES] } },
    data: { status: "FAILED", phase: "failed", error, finishedAt: new Date() },
  });
  await discardSpecEngineMigrationSnapshots(prisma, migrationIds);
  return updated?.count ?? 0;
}

/** Borra los snapshots por etapa de migraciones que terminaron sin escribir (FAILED/CANCELLED). */
export async function discardSpecEngineMigrationSnapshots(
  prisma: object,
  migrationIds: string[],
): Promise<void> {
  if (migrationIds.length === 0) return;
  const client = prisma as { specEngineMigrationStageSnapshot?: SnapshotDelegate };
  await client.specEngineMigrationStageSnapshot?.deleteMany?.({
    where: { migrationId: { in: migrationIds } },
  });
}

/**
 * Barrido (reaper): una migración RUNNING sin latido (`heartbeatAt`, o `startedAt` si nunca latió)
 * por más del umbral se considera abandonada (proceso muerto o job estancado) y libera el candado.
 * Si ya estaba en `post-process` (V2 persistido) pasa a SUCCEEDED; en otro caso, a FAILED.
 * Best-effort: nunca lanza.
 */
export async function reapStaleSpecEngineMigrations(
  prisma: object,
  projectId: string,
  now: number = Date.now(),
  staleMs: number = resolveSpecEngineMigrationStaleMs(),
): Promise<void> {
  const delegate = (prisma as { specEngineMigration?: MigrationDelegate }).specEngineMigration;
  if (!delegate?.findMany || !delegate.updateMany) return;
  try {
    const cutoff = new Date(now - staleMs);
    const staleWhere = {
      projectId,
      status: "RUNNING",
      OR: [{ heartbeatAt: { lt: cutoff } }, { heartbeatAt: null, startedAt: { lt: cutoff } }],
    };
    await delegate.updateMany({
      where: { ...staleWhere, phase: SPEC_ENGINE_MIGRATION_POST_PROCESS_PHASE },
      data: { status: "SUCCEEDED", phase: "done", progress: 100, finishedAt: new Date() },
    });
    const stale = await delegate.findMany({ where: staleWhere, select: { id: true } });
    if (stale.length === 0) return;
    const ids = stale.map((row) => row.id);
    const count = await failActiveSpecEngineMigrations(
      prisma,
      ids,
      "La migración quedó sin respuesta (proceso interrumpido o job estancado) y se liberó el bloqueo. No se escribió nada; puedes reintentar.",
    );
    if (count > 0) {
      guardLogger.warn(`Migración(es) ${ids.join(", ")} del proyecto ${projectId} sin latido: marcadas FAILED (stale)`);
    }
  } catch (err) {
    guardLogger.warn(
      `reapStaleSpecEngineMigrations(${projectId}) falló: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * Devuelve la migración activa (PENDING/RUNNING) del proyecto o `null`.
 * Antes barre las migraciones RUNNING abandonadas (sin latido) para no dejar el candado fijo.
 * Tolera dobles de Prisma parciales (sin el delegate `specEngineMigration`) devolviendo `null`.
 */
export async function getActiveSpecEngineMigration(
  prisma: object,
  projectId: string,
): Promise<ActiveSpecEngineMigrationSummary | null> {
  const delegate = (prisma as { specEngineMigration?: MigrationDelegate }).specEngineMigration;
  if (!delegate?.findFirst) return null;
  await reapStaleSpecEngineMigrations(prisma, projectId);
  const row = await delegate.findFirst({
    where: { projectId, status: { in: [...ACTIVE_SPEC_ENGINE_MIGRATION_STATUSES] } },
    select: { id: true, status: true, phase: true },
  });
  return row ?? null;
}

/**
 * Lanza 409 si el proyecto tiene una migración de motor activa.
 * @param prisma - Cliente Prisma (o doble parcial en pruebas).
 * @param projectId - Proyecto a comprobar.
 * @throws ConflictException con `migrationId` de la migración activa.
 */
export async function assertProjectNotMigrating(
  prisma: object,
  projectId: string,
): Promise<void> {
  const active = await getActiveSpecEngineMigration(prisma, projectId);
  if (!active) return;
  throw new ConflictException({
    statusCode: 409,
    code: "SPEC_ENGINE_MIGRATION_ACTIVE",
    message: SPEC_ENGINE_MIGRATION_BLOCK_MESSAGE,
    migrationId: active.id,
    status: active.status,
    phase: active.phase,
  });
}

/** Provider inyectable del candado (controllers y servicios del módulo `projects`). */
@Injectable()
export class SpecEngineMigrationGuard {
  constructor(private readonly prisma: PrismaService) {}

  /** 409 si hay una migración PENDING/RUNNING en el proyecto. */
  async assertNotMigrating(projectId: string): Promise<void> {
    await assertProjectNotMigrating(this.prisma, projectId);
  }
}
