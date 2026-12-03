import { scoreDocumentContent, type PlanningDocuments, type SystemSpecGraph } from "@theforge/shared-types";
import { PlanningDocumentFields, DocumentCompleteness, DOC_COMPLETE_MIN_LENGTH, DOC_PARTIAL_MIN_LENGTH } from "./estimation.types.js";
/** Peso del MDD en la completitud: es el documento central de la etapa (antes 0 → un MDD perfecto no sumaba). */
export const MDD_COMPLETENESS_WEIGHT = 0.3;

/** Pesos relativos previos del resto de documentos (suman 1.0); se reescalan a (1 − MDD_COMPLETENESS_WEIGHT). */
const OTHER_DOC_BASE_WEIGHTS: Record<Exclude<keyof PlanningDocumentFields, "mddContent">, number> = {
  brdContent: 0.22,
  specContent: 0.14,
  architectureContent: 0.14,
  blueprintContent: 0.12,
  useCasesContent: 0.10,
  userStoriesContent: 0.05,
  apiContractsContent: 0.08,
  logicFlowsContent: 0.05,
  infraContent: 0.05,
  tasksContent: 0.05,
};

function buildDocWeights(): Record<keyof PlanningDocumentFields, number> {
  const baseSum = Object.values(OTHER_DOC_BASE_WEIGHTS).reduce((a, b) => a + b, 0);
  const scale = (1 - MDD_COMPLETENESS_WEIGHT) / baseSum;
  const out = { mddContent: MDD_COMPLETENESS_WEIGHT } as Record<keyof PlanningDocumentFields, number>;
  for (const [k, w] of Object.entries(OTHER_DOC_BASE_WEIGHTS)) {
    out[k as keyof PlanningDocumentFields] = w * scale;
  }
  return out;
}

/** Pesos efectivos de completitud por documento; suman 1. Exportado para tests. */
export const DOC_WEIGHTS: Record<keyof PlanningDocumentFields, number> = buildDocWeights();

const THIN_USE_CASES_RE =
  /#\s*Casos de uso\s*\(\s*thin\s*[—–-]\s*ProcessInventory\s*\)|thin\s*[—–-]\s*ProcessInventory/i;
const THIN_UC_EMPTY_RE = /_Sin procesos en inventario/i;
const THIN_UC_PROCESS_HEADING_RE = /^##\s+CU-[^\n]+/m;
const THIN_UC_SUBSTANCE_RE = /-\s*\*\*(?:Pasos|Trigger):\*\*|^\s+\d+\.\s+/m;

/** UC thin ProcessInventory (HIGH cascade) — entregable válido sin prosa literaria. */
export function isThinProcessInventoryUseCases(content: string): boolean {
  return THIN_USE_CASES_RE.test(content);
}

/** Al menos un CU de inventario con trigger o pasos (no stub vacío). */
export function hasSubstantiveThinUseCaseProcesses(content: string): boolean {
  if (THIN_UC_EMPTY_RE.test(content)) return false;
  if (!THIN_UC_PROCESS_HEADING_RE.test(content)) return false;
  return THIN_UC_SUBSTANCE_RE.test(content);
}

/**
 * Calcula la completitud de cada documento del proyecto.
 * 100 = completo (≥300 chars), 50 = parcial (≥80 chars), 10 = mínimo (algún contenido), 0 = vacío.
 * Use Cases thin stub se capan a 50; thin con ProcessInventory sustantivo cuenta como 100.
 * El `overall` es el promedio ponderado por `DOC_WEIGHTS`.
 */
export function computeDocumentCompleteness(docs: PlanningDocumentFields): DocumentCompleteness {
  let weightedSum = 0;
  const result: Record<string, number> = { overall: 0 };

  for (const [key, weight] of Object.entries(DOC_WEIGHTS)) {
    const content = (docs as Record<string, unknown>)[key] ?? "";
    const trimmed = String(content).trim();
    let score: number;
    if (trimmed.length >= DOC_COMPLETE_MIN_LENGTH) {
      score = 100;
    } else if (trimmed.length >= DOC_PARTIAL_MIN_LENGTH) {
      score = 50;
    } else if (trimmed.length > 0) {
      score = 10;
    } else {
      score = 0;
    }
    if (key === "useCasesContent" && trimmed.length > 0 && isThinProcessInventoryUseCases(trimmed)) {
      if (hasSubstantiveThinUseCaseProcesses(trimmed)) {
        score = 100;
      } else {
        score = Math.min(score, 50);
      }
    }
    result[key] = score;
    weightedSum += (score / 100) * weight;
  }

  result.overall = Math.round(weightedSum * 100);
  return result as DocumentCompleteness;
}

/**
 * Construye `DocumentCompleteness` para proyectos V2 gobernados por `SystemSpecGraph`.
 * Usa el `overall` ya evaluado por el semáforo V2 (`verdict.components.completeness`)
 * y puntúa solo los artefactos activos en V2 (MDD, BRD, SPEC, Contratos/Infra compilados y Tasks).
 */
export function computeV2DocumentCompleteness(params: {
  overall: number;
  spec: SystemSpecGraph;
  projectedDocuments: PlanningDocuments;
  tasksContent?: string | null;
}): DocumentCompleteness {
  const { overall, spec, projectedDocuments, tasksContent } = params;
  const hasContracts = spec.endpoints.length > 0 || spec.entities.length > 0;
  const hasInfra = spec.infra.envVars.length > 0 || spec.infra.services.length > 0;
  return {
    overall,
    mddContent: scoreDocumentContent(projectedDocuments.mddContent),
    brdContent: scoreDocumentContent(projectedDocuments.brdContent),
    specContent: scoreDocumentContent(projectedDocuments.specContent),
    apiContractsContent: hasContracts ? 100 : 0,
    infraContent: hasInfra ? 100 : 0,
    tasksContent: scoreDocumentContent(projectedDocuments.tasksContent ?? tasksContent),
  } as DocumentCompleteness;
}
