/**
 * @module spec-engine-migration
 * Contratos zod de la migración de motor de especificación V1 → V2 («lift asistido»):
 * vista previa de elegibilidad, cuerpos de inicio/rollback y estado del job.
 * Compartidos por API (validación en el borde) y web (formularios y polling).
 */
import { z } from "zod";

/** Resumen por etapa mostrado en la vista previa de migración. */
export const specEngineMigrationPreviewStageSchema = z.object({
  id: z.string().min(1),
  ordinal: z.number().int(),
  hasMdd: z.boolean(),
  hasPag: z.boolean(),
  /** true si el PAG es anterior al MDD (la siembra podría estar desactualizada). */
  pagOlderThanMdd: z.boolean(),
  entities: z.number().int().nonnegative(),
  endpoints: z.number().int().nonnegative(),
});
export type SpecEngineMigrationPreviewStage = z.infer<typeof specEngineMigrationPreviewStageSchema>;

/** Respuesta de `GET .../spec-engine-migration/preview`. */
export const specEngineMigrationPreviewSchema = z.object({
  eligible: z.boolean(),
  /** Motivos que impiden migrar (vacío si `eligible`). */
  blockers: z.array(z.string()).default([]),
  /** Avisos no bloqueantes. */
  warnings: z.array(z.string()).default([]),
  stages: z.array(specEngineMigrationPreviewStageSchema).default([]),
  /** Documentos V1 que dejarán de mostrarse en V2 (se conservan en BD). */
  hiddenDocuments: z.array(z.string()).default([]),
  /** Documentos que quedarán obsoletos respecto al nuevo SSOT y conviene regenerar. */
  staleDocuments: z.array(z.string()).default([]),
  hasIntegrationLinks: z.boolean().default(false),
  /** Estimación de tokens de la llamada LLM acotada. */
  estimatedTokens: z.number().int().nonnegative().default(0),
});
export type SpecEngineMigrationPreview = z.infer<typeof specEngineMigrationPreviewSchema>;

/** Modos de migración: sobre el mismo proyecto o sobre una copia. */
export const specEngineMigrationModeSchema = z.enum(["in-place", "clone"]);
export type SpecEngineMigrationMode = z.infer<typeof specEngineMigrationModeSchema>;

/** Cuerpo de `POST .../spec-engine-migration` (requiere confirmación explícita). */
export const startSpecEngineMigrationBodySchema = z.object({
  confirm: z.literal(true),
  mode: specEngineMigrationModeSchema,
});
export type StartSpecEngineMigrationBody = z.infer<typeof startSpecEngineMigrationBodySchema>;

/** Cuerpo de `POST .../spec-engine-migration/rollback`. */
export const rollbackSpecEngineMigrationBodySchema = z.object({
  migrationId: z.string().min(1),
  confirm: z.literal(true),
  /** Revertir aunque las etapas hayan cambiado después de migrar. */
  force: z.boolean().optional(),
});
export type RollbackSpecEngineMigrationBody = z.infer<typeof rollbackSpecEngineMigrationBodySchema>;

export const specEngineMigrationStatusValueSchema = z.enum([
  "PENDING",
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "ROLLED_BACK",
]);
export type SpecEngineMigrationStatusValue = z.infer<typeof specEngineMigrationStatusValueSchema>;

/** Estado de una migración (polling desde la UI). */
export const specEngineMigrationStatusSchema = z.object({
  id: z.string().min(1),
  status: specEngineMigrationStatusValueSchema,
  phase: z.string(),
  progress: z.number().min(0).max(100),
  warnings: z.array(z.string()).default([]),
  error: z.string().optional(),
  canRollback: z.boolean(),
  createdAt: z.string(),
  finishedAt: z.string().optional(),
});
export type SpecEngineMigrationStatus = z.infer<typeof specEngineMigrationStatusSchema>;

/** Cuerpo de `POST /projects/spec-engine/migrate-bulk` (uno a uno o en bloque). */
export const startBulkSpecEngineMigrationBodySchema = z.object({
  /** Obligatorio (`true`) cuando `dryRun` es `false`. */
  confirm: z.boolean().optional(),
  /** Modo de migración aplicado a cada proyecto elegible (default: `in-place`). */
  mode: specEngineMigrationModeSchema.default("in-place"),
  /** IDs específicos (uno o varios). Si se omite, evalúa todos los proyectos V1 accesibles. */
  projectIds: z.array(z.string().min(1)).max(200).optional(),
  /** Si es `true`, devuelve el plan sin encolar jobs ni invocar LLM. */
  dryRun: z.boolean().default(false),
  /** Tope máximo de proyectos a evaluar en esta ejecución (default: 50, máx: 200). */
  limit: z.number().int().min(1).max(200).default(50),
});
export type StartBulkSpecEngineMigrationBody = z.infer<typeof startBulkSpecEngineMigrationBodySchema>;

/** Respuesta de `POST /projects/spec-engine/migrate-bulk`. */
export const bulkSpecEngineMigrationResultSchema = z.object({
  dryRun: z.boolean(),
  mode: specEngineMigrationModeSchema,
  totalScanned: z.number().int().nonnegative(),
  started: z.array(
    z.object({
      projectId: z.string(),
      projectName: z.string(),
      targetProjectId: z.string(),
      migrationId: z.string(),
      jobId: z.string(),
    }),
  ),
  eligible: z.array(
    z.object({
      projectId: z.string(),
      projectName: z.string(),
      estimatedTokens: z.number().int().nonnegative(),
      warnings: z.array(z.string()),
    }),
  ),
  skipped: z.array(
    z.object({
      projectId: z.string(),
      projectName: z.string(),
      reasons: z.array(z.string()),
    }),
  ),
  failed: z.array(
    z.object({
      projectId: z.string(),
      projectName: z.string(),
      error: z.string(),
    }),
  ),
});
export type BulkSpecEngineMigrationResult = z.infer<typeof bulkSpecEngineMigrationResultSchema>;
