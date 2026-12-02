import { resolvePlatformConfigNumber } from "../../system-config/platform-config.runtime.js";

/** Timeout único para SDK LangChain e `invokeLlmWithRetry` (Ajustes → Sistema o env `LANGGRAPH_LLM_TIMEOUT_MS`). */
export function resolveLlmTimeoutMs(): number {
  return resolvePlatformConfigNumber("langgraph_llm_timeout_ms");
}

/**
 * Timeout de *inactividad* para invocaciones en streaming: ms máximos sin recibir
 * un chunk antes de abortar. A diferencia de `resolveLlmTimeoutMs()` (wall-clock
 * total), no penaliza generaciones legítimamente largas — sólo proveedores colgados.
 */
export function resolveLlmIdleTimeoutMs(): number {
  return readPositiveIntEnv("LANGGRAPH_LLM_IDLE_TIMEOUT_MS", 90_000);
}

/**
 * Tope duro por invocación en streaming: red de seguridad para modelos que emiten
 * chunks eternamente (bucles de repetición) sin llegar a terminar nunca.
 */
export function resolveLlmHardTimeoutMs(): number {
  return readPositiveIntEnv("LANGGRAPH_LLM_HARD_TIMEOUT_MS", 600_000);
}

/**
 * Tope duro para nodos tail (Security, Integration) en PostCriticParallel.
 * Evita quemar ~5 min en una sola invocación cuando el proveedor emite lentamente (job 100).
 */
export function resolveMddTailNodeHardTimeoutMs(): number {
  return readPositiveIntEnv("LANGGRAPH_MDD_TAIL_HARD_TIMEOUT_MS", 180_000);
}

/** Tope duro para el borrador del Clarifier (streaming). Fail-fast + retry, sin truncar mid-stream. */
export function resolveMddClarifierHardTimeoutMs(): number {
  return readPositiveIntEnv("LANGGRAPH_MDD_CLARIFIER_HARD_TIMEOUT_MS", 150_000);
}

/** Tope duro wall-clock para el nodo Auditor (LLM + tool loops). */
export function resolveMddAuditorHardTimeoutMs(): number {
  return readPositiveIntEnv("LANGGRAPH_MDD_AUDITOR_HARD_TIMEOUT_MS", 180_000);
}

/** Tope duro por invocación LLM dentro del Auditor (cada tool-loop). */
export function resolveMddAuditorPerInvokeHardTimeoutMs(): number {
  return readPositiveIntEnv("LANGGRAPH_MDD_AUDITOR_PER_INVOKE_HARD_TIMEOUT_MS", 120_000);
}

/** Presupuesto wall-clock total del nodo Auditor (varias invocaciones + tools). */
export function resolveMddAuditorNodeBudgetMs(): number {
  return readPositiveIntEnv("LANGGRAPH_MDD_AUDITOR_NODE_BUDGET_MS", 360_000);
}

/** Presupuesto wall-clock total del Manager por turno (structured output o invoke+parse, reparación incluida). */
export function resolveMddManagerTurnBudgetMs(): number {
  return readPositiveIntEnv("LANGGRAPH_MDD_MANAGER_TURN_BUDGET_MS", 180_000);
}

/** Presupuesto wall-clock total de la llamada del Architect Critic (reparación incluida). */
export function resolveMddCriticBudgetMs(): number {
  return readPositiveIntEnv("LANGGRAPH_MDD_CRITIC_BUDGET_MS", 120_000);
}

/** Presupuesto wall-clock total de la pasada LLM de consistencia cruzada (reparación incluida). */
export function resolveMddCrossConsistencyBudgetMs(): number {
  return readPositiveIntEnv("LANGGRAPH_MDD_CROSS_CONSISTENCY_BUDGET_MS", 120_000);
}

/** Presupuesto wall-clock total del Clarifier v2 (reparación incluida). Si se agota se continúa con el brief tal cual. */
export function resolveMddV2ClarifierBudgetMs(): number {
  return resolvePlatformConfigNumber("langgraph_mdd_v2_clarifier_budget_ms");
}

/** Presupuesto wall-clock total del Arquitecto estructurado v2 (intento, reparación e integridad referencial). */
export function resolveMddV2ArchitectBudgetMs(): number {
  return resolvePlatformConfigNumber("langgraph_mdd_v2_architect_budget_ms");
}

/** Presupuesto wall-clock total del Auditor de dominio v2 (reparación incluida). Si se agota el pipeline sigue sin auditoría. */
export function resolveMddV2AuditorBudgetMs(): number {
  return resolvePlatformConfigNumber("langgraph_mdd_v2_auditor_budget_ms");
}

/** Presupuesto wall-clock total de la llamada LLM del «lift asistido» V1 → V2 (reparación incluida). */
export function resolveSpecMigrationLiftBudgetMs(): number {
  return readPositiveIntEnv("LANGGRAPH_SPEC_MIGRATION_LIFT_BUDGET_MS", 240_000);
}

/** `true` salvo que `LANGGRAPH_LLM_STREAMING` valga `0`/`false`/`off`/`no`. */
export function isLlmStreamingEnabled(): boolean {
  const raw = process.env.LANGGRAPH_LLM_STREAMING?.trim().toLowerCase();
  if (!raw) return true;
  return !["0", "false", "off", "no"].includes(raw);
}

function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
