/**
 * @module specEngineMigrationApi
 * Cliente HTTP de la migración de motor V1 → V2 y de los documentos compilados V2.
 * Funciones puras de red (sin React) sobre `apiFetch`; los hooks viven en `hooks/`.
 * Los tipos y esquemas vienen de `@theforge/shared-types` (`spec-engine-migration`).
 */
import {
  bulkSpecEngineMigrationResultSchema,
  specEngineMigrationPreviewSchema,
  specEngineMigrationStatusSchema,
  type BulkSpecEngineMigrationResult,
  type CompilationMode,
  type DistributionNodesSummary,
  type DistributionPreset,
  type NodeEditionPatch,
  type SpecEngineMigrationMode,
  type SpecEngineMigrationPreview,
  type SpecEngineMigrationStatus,
  type StartBulkSpecEngineMigrationBody,
  type SystemSpecDistribution,
} from "@theforge/shared-types";
import { API_BASE, apiFetch } from "./apiClient";
import { isMigrationTerminalStatus } from "./specEngineMigration";
import { createSharedPoller } from "./sharedPoller";

/** Intervalo de polling del estado de migración (las fases duran segundos o minutos). */
const POLL_INTERVAL_MS = 2_000;
/** Tope de intentos consecutivos fallidos de red antes de abandonar el polling. */
const MAX_CONSECUTIVE_POLL_ERRORS = 10;
/** Tope total del polling (≈ 30 min con intervalo de 2 s). */
const POLL_MAX_ATTEMPTS = 900;

/** Error HTTP del API de migración con código de negocio y cuerpo (p. ej. 409 con la migración activa). */
export class SpecEngineApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly body?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "SpecEngineApiError";
  }
}

/** Resultado de encolar una migración. */
export interface StartMigrationResult {
  migrationId: string;
  jobId: string | null;
  /** Proyecto sobre el que corre la migración (la copia en modo `clone`). */
  projectId: string;
  /** `true` si ya había una migración activa y se reutiliza (409 idempotente). */
  alreadyActive: boolean;
}

export interface CompiledDistributionEditionInfo {
  id: string;
  name: string;
  license: string;
  extends: string[];
  repoHint?: string;
}

export interface CompiledDistributionMetadata {
  enabled: boolean;
  defaultEdition: string | null;
  availableEditions: CompiledDistributionEditionInfo[];
  activeEdition: string | null;
  activeMode: CompilationMode;
}

/** Documentos compilados del motor V2 (`GET /projects/:id/spec-engine/compiled`). */
export interface CompiledSpecResponse {
  engine: "V2";
  hash: string;
  openapi: string | null;
  dataContract: { fileName: string; content: string } | null;
  agentsMd: string | null;
  infra: { envExample: string | null; dockerCompose: string | null };
  specMd: string | null;
  mddMd: string | null;
  distribution?: CompiledDistributionMetadata;
}

/** Respuesta de `GET/PATCH /projects/:id/spec-engine/distribution`. */
export interface SpecDistributionResponse {
  /** `true` si la etapa ya tiene `SystemSpecGraph`; `false` en borrador pre-MDD (Paso 0). */
  hasGraph?: boolean;
  enabled: boolean;
  distribution: SystemSpecDistribution | null;
  nodesSummary: DistributionNodesSummary;
  validation: {
    ok: boolean;
    errors: string[];
    warnings: string[];
  };
  stageId: string;
  stageUpdatedAt: string;
  hash?: string;
}

/** Respuesta de `POST /projects/:id/spec-engine/distribution/suggest` (HITL, no persiste). */
export interface SuggestSpecDistributionResponse {
  suggested: SystemSpecDistribution;
  rationale: string;
}

/** Extrae un mensaje legible del cuerpo de error de Nest (`message` string o lista). */
export function extractApiErrorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === "object") {
    const msg = (body as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return msg;
    if (Array.isArray(msg) && msg.length > 0) return msg.map(String).join("; ");
  }
  return fallback;
}

async function readJson(r: Response): Promise<Record<string, unknown>> {
  const raw = await r.text();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function request(path: string, init: RequestInit | undefined, fallback: string): Promise<Record<string, unknown>> {
  const r = await apiFetch(`${API_BASE}${path}`, init);
  const body = await readJson(r);
  if (!r.ok) {
    const code = typeof body.code === "string" ? body.code : undefined;
    throw new SpecEngineApiError(extractApiErrorMessage(body, fallback), r.status, code, body);
  }
  return body;
}

function postJson(body: unknown, signal?: AbortSignal): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  };
}

/** Vista previa de elegibilidad, avisos y coste estimado (sin LLM). */
export async function fetchMigrationPreview(
  projectId: string,
  signal?: AbortSignal,
): Promise<SpecEngineMigrationPreview> {
  const body = await request(
    `/projects/${projectId}/spec-engine/migration-preview`,
    { signal },
    "No se pudo obtener la vista previa de la migración",
  );
  const parsed = specEngineMigrationPreviewSchema.safeParse(body);
  if (!parsed.success) throw new SpecEngineApiError("Respuesta inesperada de la vista previa", 502);
  return parsed.data;
}

/** Encola la migración (202). Con 409 `SPEC_ENGINE_MIGRATION_ACTIVE` reutiliza la migración en curso. */
export async function startMigration(
  projectId: string,
  mode: SpecEngineMigrationMode,
  signal?: AbortSignal,
): Promise<StartMigrationResult> {
  try {
    const body = await request(
      `/projects/${projectId}/spec-engine/migrate`,
      postJson({ confirm: true, mode }, signal),
      "No se pudo iniciar la migración",
    );
    return mapStartResponse(body, projectId, false);
  } catch (e) {
    if (e instanceof SpecEngineApiError && e.status === 409 && e.code === "SPEC_ENGINE_MIGRATION_ACTIVE" && e.body) {
      return mapStartResponse(e.body, projectId, true);
    }
    throw e;
  }
}

/** Normaliza la respuesta de `migrate` (202) o del 409 con la migración activa. */
export function mapStartResponse(
  body: Record<string, unknown>,
  fallbackProjectId: string,
  alreadyActive: boolean,
): StartMigrationResult {
  const migrationId = typeof body.migrationId === "string" ? body.migrationId : "";
  if (!migrationId) throw new SpecEngineApiError("Respuesta inesperada al iniciar la migración", 502);
  return {
    migrationId,
    jobId: typeof body.jobId === "string" ? body.jobId : null,
    projectId: typeof body.projectId === "string" && body.projectId ? body.projectId : fallbackProjectId,
    alreadyActive,
  };
}

/** Estado de una migración (fase, progreso, avisos, error, `canRollback`). */
export async function fetchMigrationStatus(
  projectId: string,
  migrationId: string,
  signal?: AbortSignal,
): Promise<SpecEngineMigrationStatus> {
  const body = await request(
    `/projects/${projectId}/spec-engine/migrations/${migrationId}`,
    { signal },
    "No se pudo leer el estado de la migración",
  );
  const parsed = specEngineMigrationStatusSchema.safeParse(body);
  if (!parsed.success) throw new SpecEngineApiError("Respuesta inesperada del estado de migración", 502);
  return parsed.data;
}

/** Cancela una migración PENDING/RUNNING (el job la detecta entre fases). */
export async function cancelMigration(projectId: string, migrationId: string): Promise<void> {
  await request(
    `/projects/${projectId}/spec-engine/migrations/${migrationId}/cancel`,
    { method: "POST" },
    "No se pudo cancelar la migración",
  );
}

/**
 * Vista previa (`dryRun: true`) o ejecución (`dryRun: false, confirm: true`) de migración
 * automática V1 → V2 para uno, varios o todos los proyectos elegibles.
 */
export async function runBulkMigration(
  params: Partial<StartBulkSpecEngineMigrationBody>,
  signal?: AbortSignal,
): Promise<BulkSpecEngineMigrationResult> {
  const body = await request(
    "/projects/spec-engine/migrate-bulk",
    postJson(params, signal),
    "No se pudo ejecutar la migración en bloque V1 → V2",
  );
  const parsed = bulkSpecEngineMigrationResultSchema.safeParse(body);
  if (!parsed.success) {
    throw new SpecEngineApiError("Respuesta inesperada de la migración en bloque", 502);
  }
  return parsed.data;
}

/** Encola el rollback a V1 (202). 409 si hubo ediciones posteriores salvo `force`. */
export async function rollbackMigration(
  projectId: string,
  migrationId: string,
  force = false,
): Promise<void> {
  await request(
    `/projects/${projectId}/spec-engine/rollback`,
    postJson({ migrationId, confirm: true, ...(force ? { force: true } : {}) }),
    "No se pudo volver a V1",
  );
}

export interface PollMigrationOptions {
  /** Se invoca con cada estado leído (progreso, fase, avisos). */
  onUpdate?: (status: SpecEngineMigrationStatus) => void;
  signal?: AbortSignal;
  pollIntervalMs?: number;
  /** Condición de fin (default: estado terminal). Útil en rollback (solo `ROLLED_BACK`). */
  until?: (status: SpecEngineMigrationStatus) => boolean;
  /** Tope de lecturas (default ≈ 30 min). El rollback usa uno corto: si falla el job, el estado no cambia. */
  maxAttempts?: number;
}

/**
 * Consulta periódicamente el estado hasta que `until` (o un estado terminal) se cumple.
 * Patrón de `pollMddJob`: tolera fallos de red aislados y falla tras varios consecutivos.
 */
export async function pollMigrationStatus(
  projectId: string,
  migrationId: string,
  options: PollMigrationOptions = {},
): Promise<SpecEngineMigrationStatus> {
  const interval = options.pollIntervalMs ?? POLL_INTERVAL_MS;
  const done = options.until ?? ((s: SpecEngineMigrationStatus) => isMigrationTerminalStatus(s.status));
  let consecutiveErrors = 0;
  const maxAttempts = options.maxAttempts ?? POLL_MAX_ATTEMPTS;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (options.signal?.aborted) throw new Error("Cancelado por el usuario");
    try {
      const status = await fetchMigrationStatus(projectId, migrationId, options.signal);
      consecutiveErrors = 0;
      options.onUpdate?.(status);
      if (done(status)) return status;
    } catch (e) {
      if (options.signal?.aborted) throw new Error("Cancelado por el usuario");
      if (e instanceof SpecEngineApiError && e.status === 404) throw e;
      consecutiveErrors += 1;
      if (consecutiveErrors >= MAX_CONSECUTIVE_POLL_ERRORS) {
        throw new Error(
          "Error de conexión con el servidor. La migración puede seguir en curso; recarga el proyecto en unos minutos.",
        );
      }
    }
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error("Tiempo de espera agotado. Recarga el proyecto; la migración puede haber terminado.");
}

const sharedMigrationPoller = createSharedPoller<SpecEngineMigrationStatus>();

/**
 * Sigue una migración hasta un estado terminal COMPARTIENDO el polling: si el diálogo y el
 * vigilante del taller siguen la misma migración, solo se consulta el estado una vez por ciclo.
 * Para polling con `until`/`maxAttempts` propios (rollback) usa `pollMigrationStatus`.
 */
export function followMigrationStatus(
  projectId: string,
  migrationId: string,
  options: Pick<PollMigrationOptions, "onUpdate" | "signal"> = {},
): Promise<SpecEngineMigrationStatus> {
  return sharedMigrationPoller.subscribe(
    `${projectId}:${migrationId}`,
    (signal, emit) => pollMigrationStatus(projectId, migrationId, { signal, onUpdate: emit }),
    { onUpdate: options.onUpdate, signal: options.signal },
  );
}

/** Documentos compilados V2. 404 / 422 (`NOT_V2`, `NO_SYSTEM_SPEC_GRAPH`) → `SpecEngineApiError`. */
export async function fetchCompiledSpec(
  projectId: string,
  signal?: AbortSignal,
  opts?: { edition?: string | null; mode?: CompilationMode },
): Promise<CompiledSpecResponse> {
  const params = new URLSearchParams();
  if (opts?.edition?.trim()) params.set("edition", opts.edition.trim());
  if (opts?.mode && opts?.edition?.trim()) params.set("mode", opts.mode);
  const qs = params.toString() ? `?${params.toString()}` : "";
  const body = await request(
    `/projects/${projectId}/spec-engine/compiled${qs}`,
    { signal },
    "No se pudieron cargar los documentos compilados",
  );
  return mapCompiledResponse(body);
}

/** Lee configuración de distribución multi-edición y resumen de nodos del grafo V2. */
export async function fetchSpecDistribution(
  projectId: string,
  signal?: AbortSignal,
): Promise<SpecDistributionResponse> {
  const body = await request(
    `/projects/${projectId}/spec-engine/distribution`,
    { signal },
    "No se pudo cargar la configuración de ediciones",
  );
  return body as unknown as SpecDistributionResponse;
}

/** Actualiza configuración de distribución y/o etiquetas `edition` de nodos (CAS + recompilación 0 LLM). */
export async function patchSpecDistribution(
  projectId: string,
  payload: {
    expectedUpdatedAt?: string;
    distribution?: SystemSpecDistribution | null;
    nodeEditions?: NodeEditionPatch;
  },
  signal?: AbortSignal,
): Promise<SpecDistributionResponse> {
  const body = await request(
    `/projects/${projectId}/spec-engine/distribution`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    },
    "No se pudo guardar la configuración de ediciones",
  );
  return body as unknown as SpecDistributionResponse;
}

/** Sugiere con IA la separación de ediciones (`scopeCriteria` + `extensionPoints`) desde Paso 0 / BRD. */
export async function suggestSpecDistribution(
  projectId: string,
  payload: { preset?: DistributionPreset; instructions?: string } = {},
  signal?: AbortSignal,
): Promise<SuggestSpecDistributionResponse> {
  const body = await request(
    `/projects/${projectId}/spec-engine/distribution/suggest`,
    postJson(payload, signal),
    "No se pudo generar la sugerencia de ediciones con IA",
  );
  return body as unknown as SuggestSpecDistributionResponse;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** Normaliza la respuesta compilada: campos ausentes o vacíos pasan a `null`. */
export function mapCompiledResponse(body: Record<string, unknown>): CompiledSpecResponse {
  const dc = body.dataContract as { fileName?: unknown; content?: unknown } | null | undefined;
  const infra = (body.infra ?? {}) as { envExample?: unknown; dockerCompose?: unknown };
  const rawDist = body.distribution as Record<string, unknown> | undefined;
  const dataContent = str(dc?.content);
  const distribution: CompiledDistributionMetadata | undefined =
    rawDist && typeof rawDist === "object"
      ? {
          enabled: rawDist.enabled === true,
          defaultEdition: str(rawDist.defaultEdition),
          availableEditions: Array.isArray(rawDist.availableEditions)
            ? (rawDist.availableEditions as CompiledDistributionEditionInfo[])
            : [],
          activeEdition: str(rawDist.activeEdition),
          activeMode: rawDist.activeMode === "delta" ? "delta" : "cumulative",
        }
      : undefined;
  return {
    engine: "V2",
    hash: typeof body.hash === "string" ? body.hash : "",
    openapi: str(body.openapi),
    dataContract:
      dataContent !== null
        ? { fileName: str(dc?.fileName) ?? "schema.prisma", content: dataContent }
        : null,
    agentsMd: str(body.agentsMd),
    infra: { envExample: str(infra.envExample), dockerCompose: str(infra.dockerCompose) },
    specMd: str(body.specMd),
    mddMd: str(body.mddMd),
    ...(distribution ? { distribution } : {}),
  };
}
