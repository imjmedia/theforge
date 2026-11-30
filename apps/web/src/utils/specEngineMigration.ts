/**
 * @module specEngineMigration
 * Helpers puros de la migración de motor V1 → V2 en la UI: condiciones de botones,
 * mapeo de fases/estados a texto en español, resumen de la vista previa, modo sugerido
 * y persistencia del descarte del banner. Sin red ni React (ver `specEngineMigrationApi.ts`).
 */
import type {
  SpecEngineMigrationMode,
  SpecEngineMigrationPreview,
  SpecEngineMigrationStatusValue,
  SpecEngineVersion,
} from "@theforge/shared-types";

/** Estados en los que la migración sigue en curso (el taller se bloquea). */
const ACTIVE_STATUSES: readonly string[] = ["PENDING", "RUNNING"];

/** Estados terminales de una migración (el polling se detiene). */
const TERMINAL_STATUSES: readonly SpecEngineMigrationStatusValue[] = [
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "ROLLED_BACK",
];

/** Migración activa tal como la expone `GET /projects/:id`. */
export interface ActiveSpecEngineMigrationRef {
  id: string;
  status: string;
  phase: string;
}

/** `true` si el estado indica migración en curso (PENDING/RUNNING). */
export function isMigrationActiveStatus(status: string | null | undefined): boolean {
  return !!status && ACTIVE_STATUSES.includes(status);
}

/** `true` si el estado es terminal. */
export function isMigrationTerminalStatus(status: string | null | undefined): boolean {
  return !!status && (TERMINAL_STATUSES as readonly string[]).includes(status);
}

/** `true` si el proyecto tiene una migración PENDING/RUNNING en curso. */
export function isProjectMigrating(
  project: { activeSpecEngineMigration?: ActiveSpecEngineMigrationRef | null } | null | undefined,
): boolean {
  return isMigrationActiveStatus(project?.activeSpecEngineMigration?.status);
}

/**
 * ¿Se ofrece «Migrar a V2»? Solo proyectos V1 no LEGACY y sin migración activa.
 * Un proyecto sin `specEngineVersion` conocido no se ofrece (evita falsos positivos al cargar).
 */
export function canOfferMigration(input: {
  specEngineVersion?: SpecEngineVersion | null;
  projectType?: string | null;
  activeMigration?: ActiveSpecEngineMigrationRef | null;
}): boolean {
  if (input.specEngineVersion !== "V1") return false;
  if (input.projectType === "LEGACY") return false;
  return !isMigrationActiveStatus(input.activeMigration?.status);
}

/** Modo sugerido: «Clonar como V2» si hay integración o el proyecto se comparte; si no, en sitio. */
export function suggestMigrationMode(input: {
  hasIntegrationLinks?: boolean;
  shared?: boolean;
}): SpecEngineMigrationMode {
  return input.hasIntegrationLinks || input.shared ? "clone" : "in-place";
}

/** Texto de ayuda de cada modo de migración. */
export const MIGRATION_MODE_TEXT: Readonly<
  Record<SpecEngineMigrationMode, { label: string; description: string }>
> = {
  "in-place": {
    label: "Migrar en sitio",
    description:
      "Convierte este proyecto a V2. Puedes volver a V1 mientras no edites las etapas migradas.",
  },
  clone: {
    label: "Clonar como V2",
    description:
      "Crea una copia en V2 y deja este proyecto intacto. Recomendado con integración o colaboradores.",
  },
};

/** Comparación del nombre tecleado con el del proyecto (recorta espacios; distingue mayúsculas). */
export function isProjectNameConfirmed(typed: string, projectName: string): boolean {
  const expected = projectName.trim();
  return expected.length > 0 && typed.trim() === expected;
}

/**
 * Condición del botón «Migrar»: preview elegible y nada en curso. Solo la migración en sitio
 * (que modifica el proyecto) exige escribir su nombre; «Clonar como V2» no toca el original.
 */
export function canSubmitMigration(input: {
  preview: Pick<SpecEngineMigrationPreview, "eligible"> | null;
  typedName: string;
  projectName: string;
  busy: boolean;
  mode?: SpecEngineMigrationMode;
}): boolean {
  if (input.busy || !input.preview?.eligible) return false;
  if (input.mode === "clone") return true;
  return isProjectNameConfirmed(input.typedName, input.projectName);
}

/** Etiqueta de una fase del job (`snapshot`, `lift:N`, `validate`, `persist`, `done`, …). */
export function describeMigrationPhase(phase: string | null | undefined): string {
  if (!phase) return "Preparando…";
  const lift = /^lift:(\d+)$/.exec(phase);
  if (lift) return `Elevando la etapa ${lift[1]} a SystemSpecGraph`;
  switch (phase) {
    case "snapshot":
      return "Guardando copia de seguridad de las etapas";
    case "validate":
      return "Validando la especificación";
    case "persist":
      return "Guardando los cambios";
    case "done":
      return "Terminado";
    case "failed":
      return "Falló";
    case "cancelled":
      return "Cancelada";
    case "rolled-back":
      return "Revertida a V1";
    default:
      return phase;
  }
}

/** Etiqueta en español de un estado de migración. */
export function describeMigrationStatus(status: SpecEngineMigrationStatusValue | string): string {
  switch (status) {
    case "PENDING":
      return "En cola";
    case "RUNNING":
      return "En curso";
    case "SUCCEEDED":
      return "Completada";
    case "FAILED":
      return "Fallida";
    case "CANCELLED":
      return "Cancelada";
    case "ROLLED_BACK":
      return "Revertida a V1";
    default:
      return status;
  }
}

/** Porcentaje acotado a 0–100 para barras de progreso. */
export function clampProgress(progress: number | null | undefined): number {
  if (typeof progress !== "number" || Number.isNaN(progress)) return 0;
  return Math.min(100, Math.max(0, Math.round(progress)));
}

/** Formatea tokens estimados (`12 400` → «12,4 k»). */
export function formatEstimatedTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "—";
  if (tokens < 1000) return `${Math.round(tokens)}`;
  return `${(tokens / 1000).toFixed(1).replace(".", ",")} k`;
}

/** Resumen de la vista previa agrupado por lo que el usuario necesita saber. */
export interface MigrationPreviewSummary {
  preserved: string[];
  hidden: string[];
  stale: string[];
  recalculated: string[];
  blockers: string[];
  warnings: string[];
  estimatedTokensLabel: string;
  stageCount: number;
  stagesWithPagOlderThanMdd: number[];
}

/** Convierte la vista previa del API en el resumen que pinta el diálogo. */
export function summarizeMigrationPreview(preview: SpecEngineMigrationPreview): MigrationPreviewSummary {
  const stagesWithMdd = preview.stages.filter((s) => s.hasMdd).length;
  const entities = preview.stages.reduce((acc, s) => acc + s.entities, 0);
  const endpoints = preview.stages.reduce((acc, s) => acc + s.endpoints, 0);
  const preserved = [
    `Entidades (${entities}), endpoints (${endpoints}), servicios y stack de tu arquitectura actual: se congelan y no se reinventan.`,
    "Todos los documentos V1 siguen guardados en la base de datos.",
    `${stagesWithMdd} de ${preview.stages.length} etapa(s) con MDD se migran.`,
  ];
  return {
    preserved,
    hidden: preview.hiddenDocuments,
    stale: preview.staleDocuments,
    recalculated: [
      "MDD y SPEC.md se compilan desde el SystemSpecGraph (solo lectura).",
      "Semáforo de alineación y estimación.",
    ],
    blockers: preview.blockers,
    warnings: preview.warnings,
    estimatedTokensLabel: formatEstimatedTokens(preview.estimatedTokens),
    stageCount: preview.stages.length,
    stagesWithPagOlderThanMdd: preview.stages.filter((s) => s.pagOlderThanMdd).map((s) => s.ordinal),
  };
}

/** Clave de localStorage del descarte del banner «Migrar a V2» por proyecto. */
export function migrationBannerStorageKey(projectId: string): string {
  return `theforge:v2-migration-banner-dismissed:${projectId}`;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Lee si el banner fue descartado; cualquier error de storage se trata como «no descartado». */
export function readMigrationBannerDismissed(
  projectId: string,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  try {
    return storage?.getItem(migrationBannerStorageKey(projectId)) === "1";
  } catch {
    return false;
  }
}

/** Persiste el descarte del banner; ignora errores de storage (modo privado, cuota). */
export function writeMigrationBannerDismissed(
  projectId: string,
  storage: StorageLike | null = defaultStorage(),
): void {
  try {
    storage?.setItem(migrationBannerStorageKey(projectId), "1");
  } catch {
    /* sin persistencia: el banner reaparecerá en la próxima sesión */
  }
}

/** ¿Se muestra el banner del taller? V1 no LEGACY, sin migración activa y no descartado. */
export function shouldShowMigrationBanner(input: {
  specEngineVersion?: SpecEngineVersion | null;
  projectType?: string | null;
  activeMigration?: ActiveSpecEngineMigrationRef | null;
  dismissed: boolean;
}): boolean {
  return !input.dismissed && canOfferMigration(input);
}
