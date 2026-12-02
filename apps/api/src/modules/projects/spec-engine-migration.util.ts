/**
 * @module spec-engine-migration.util
 * Funciones puras de la migración de motor V1 → V2: elegibilidad, vista previa (sin LLM),
 * estimación de tokens y conversión de snapshots a entradas JSON de Prisma.
 */
import { Prisma } from "@theforge/database";
import {
  projectArchitectureGraphSchema,
  type ProjectArchitectureGraph,
  type SpecEngineMigrationPreview,
} from "@theforge/shared-types";

/** Códigos de bloqueo: determinan el estado HTTP (`ARCHIVED` → 409; el resto → 422). */
export type SpecEngineMigrationBlockerCode =
  | "ARCHIVED"
  | "LEGACY"
  | "ALREADY_V2"
  | "NO_MDD"
  | "PAG_MISSING";

export type SpecEngineMigrationBlocker = {
  code: SpecEngineMigrationBlockerCode;
  message: string;
};

/** Etapa mínima necesaria para evaluar elegibilidad. */
export type MigrationStageInput = {
  id: string;
  ordinal: number;
  mddContent: string | null;
  architectureGraph: unknown;
  documentAst?: unknown;
  handoffSnapshot?: unknown;
  linkedNewProjectId?: string | null;
};

/** Proyecto mínimo necesario para evaluar elegibilidad. */
export type MigrationProjectInput = {
  projectType: string;
  specEngineVersion: string;
  archivedAt: Date | null;
  linkedNewProjectId?: string | null;
  stages: MigrationStageInput[];
};

/** Documentos V1 que el motor V2 deja de mostrar (se conservan en BD). */
export const V2_HIDDEN_DOCUMENT_LABELS: readonly string[] = [
  "Blueprint",
  "Arquitectura",
  "Flujos de lógica",
  "Historias de usuario (fusionadas en «Casos y H.U.»)",
];

/** Documentos derivados del MDD que quedan obsoletos frente al nuevo SSOT y conviene regenerar. */
export const V2_STALE_DOCUMENT_LABELS: readonly string[] = [
  "Contratos API",
  "Tasks",
  "AGENTS.md (gobernanza de agentes)",
  "Infraestructura",
];

/** Tokens de salida reservados por etapa en la estimación (SystemSpecGraph + MDD/SPEC compilados). */
const OUTPUT_TOKENS_PER_STAGE = 6_000;

/** true si la etapa tiene MDD sustancial. */
export function stageHasMdd(stage: Pick<MigrationStageInput, "mddContent">): boolean {
  return (stage.mddContent ?? "").trim().length > 0;
}

/** PAG válido de la etapa (columna dedicada o, como fallback, `documentAst`) o `null`. */
export function readStagePag(
  stage: Pick<MigrationStageInput, "architectureGraph" | "documentAst">,
): ProjectArchitectureGraph | null {
  for (const candidate of [stage.architectureGraph, stage.documentAst]) {
    if (candidate == null || typeof candidate !== "object") continue;
    const parsed = projectArchitectureGraphSchema.safeParse(candidate);
    if (parsed.success) return parsed.data;
  }
  return null;
}

/**
 * Heurística sin hash de MDD: el PAG se considera anterior al MDD cuando define entidades y
 * ninguna aparece mencionada en el MDD (señal de que el MDD se reescribió después).
 */
export function isPagOlderThanMdd(mdd: string, pag: ProjectArchitectureGraph | null): boolean {
  if (!pag || pag.entities.length === 0 || mdd.trim().length === 0) return false;
  const haystack = mdd.toLowerCase();
  return !pag.entities.some((e) => haystack.includes(e.name.toLowerCase()));
}

/** Evalúa los bloqueos duros de migración. Vacío ⇒ elegible.
 * Proyectos sin MDD (solo BRD/DBGA/Benchmark) y etapas con MDD sin PAG son elegibles:
 * los primeros hacen cambio directo a V2 (0 tokens) y los segundos generan el grafo automáticamente.
 */
export function evaluateMigrationBlockers(project: MigrationProjectInput): SpecEngineMigrationBlocker[] {
  if (project.archivedAt) {
    return [{ code: "ARCHIVED", message: "El proyecto está archivado; restáuralo antes de migrar." }];
  }
  if (project.projectType === "LEGACY") {
    return [
      {
        code: "LEGACY",
        message: "Los proyectos LEGACY no son migrables al motor V2.",
      },
    ];
  }
  if (project.specEngineVersion === "V2") {
    return [{ code: "ALREADY_V2", message: "El proyecto ya usa el motor V2." }];
  }
  return [];
}

/**
 * Construye la vista previa de migración sin invocar ningún LLM.
 * @param project - Proyecto con sus etapas.
 * @param extras - Datos de BD que no vienen en el proyecto (trazas de integración).
 */
export function buildMigrationPreview(
  project: MigrationProjectInput,
  extras: { integrationTraceCount: number },
): SpecEngineMigrationPreview {
  const blockers = evaluateMigrationBlockers(project);
  const warnings: string[] = [];
  let estimatedTokens = 0;

  const stages = [...project.stages]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((stage) => {
      const hasMdd = stageHasMdd(stage);
      const pag = readStagePag(stage);
      const pagOlderThanMdd = hasMdd && isPagOlderThanMdd(stage.mddContent ?? "", pag);
      if (pagOlderThanMdd) {
        warnings.push(
          `La etapa ${stage.ordinal}: el PAG parece anterior al MDD; la siembra podría estar desactualizada.`,
        );
      }
      if (stage.handoffSnapshot != null) {
        warnings.push(
          `La etapa ${stage.ordinal} tiene un handoff de integración congelado; no se modifica, revisa su coherencia tras migrar.`,
        );
      }
      if (hasMdd && !pag) {
        warnings.push(
          `La etapa ${stage.ordinal} tiene MDD pero no tiene grafo (PAG): se generará el SystemSpecGraph y el PAG automáticamente desde el MDD/BRD durante la migración.`,
        );
      }
      if (hasMdd) {
        const inputChars = (stage.mddContent ?? "").length + (pag ? JSON.stringify(pag).length : 0);
        const outputBudget = pag ? OUTPUT_TOKENS_PER_STAGE : OUTPUT_TOKENS_PER_STAGE * 2;
        estimatedTokens += Math.ceil(inputChars / 4) + outputBudget;
      }
      return {
        id: stage.id,
        ordinal: stage.ordinal,
        hasMdd,
        hasPag: pag != null,
        pagOlderThanMdd,
        entities: pag?.entities.length ?? 0,
        endpoints: pag?.endpoints.length ?? 0,
      };
    });

  const linkedProject =
    project.linkedNewProjectId != null || project.stages.some((s) => s.linkedNewProjectId != null);
  const hasIntegrationLinks = linkedProject || extras.integrationTraceCount > 0;
  if (linkedProject) {
    warnings.push("El proyecto está enlazado a un proyecto NEW (linkedNewProjectId); el enlace se conserva.");
  }
  if (extras.integrationTraceCount > 0) {
    warnings.push(
      `Hay ${extras.integrationTraceCount} traza(s) de integración (IntegrationTrace); no se modifican.`,
    );
  }

  const hasAnyMdd = stages.some((s) => s.hasMdd);
  if (blockers.length === 0 && !hasAnyMdd) {
    warnings.push(
      "Proyecto sin MDD todavía (solo BRD/DBGA/Benchmark o fase inicial): se aplicará cambio directo al motor V2 (0 tokens), conservando todos los documentos existentes.",
    );
  }
  const eligible = blockers.length === 0;
  return {
    eligible,
    blockers: blockers.map((b) => b.message),
    warnings,
    stages,
    hiddenDocuments: eligible ? [...V2_HIDDEN_DOCUMENT_LABELS] : [],
    staleDocuments: eligible && hasAnyMdd ? [...V2_STALE_DOCUMENT_LABELS] : [],
    hasIntegrationLinks,
    estimatedTokens: eligible ? estimatedTokens : 0,
  };
}

/** Valor JSON de Prisma para columnas `Json?`: `null` ⇒ `DbNull` (SQL NULL), como las crea el motor. */
export function toNullableJsonInput(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value == null ? Prisma.DbNull : (value as Prisma.InputJsonValue);
}

/** Longitud máxima del mensaje de error que se guarda en `SpecEngineMigration.error` (visible a cualquier lector). */
export const MIGRATION_ERROR_MAX_LENGTH = 300;

/**
 * Mensaje de error apto para persistir y mostrar: quita URLs, claves/tokens/cabeceras de
 * autorización típicos de errores de proveedores LLM, colapsa espacios y trunca. El detalle
 * completo se deja solo en los logs del servidor.
 */
export function sanitizeMigrationError(raw: string): string {
  const cleaned = raw
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redactado]")
    .replace(
      /\b(authorization|x-api-key|api[-_]?key|access[-_]?token|token|secret|password)\b\s*[:=]\s*\S+/gi,
      "$1=[redactado]",
    )
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "[redactado]")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "[redactado]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > MIGRATION_ERROR_MAX_LENGTH
    ? `${cleaned.slice(0, MIGRATION_ERROR_MAX_LENGTH - 1)}…`
    : cleaned;
}
