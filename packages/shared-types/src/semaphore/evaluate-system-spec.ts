import {
  validateSystemSpecGraph,
  type SystemSpecGraph,
} from "../system-spec/system-spec-graph.schema.js";
import type {
  DerivativesInput,
  PlanningDocuments,
  SemaphoreProfile,
} from "./completeness-phase.js";
import { evaluateMddSemaphore } from "./evaluate.js";
import type { MddSemaphoreVerdict, SemaphoreSource } from "./verdict.schema.js";

export interface EvaluateSystemSpecSemaphoreOptions {
  profile?: SemaphoreProfile;
  source?: SemaphoreSource;
  requireGreenForDeliverables?: boolean;
  hasTasks?: boolean;
}

const PENALTY_MISSING_ENTITIES = 25;
const PENALTY_MISSING_ENDPOINTS = 20;
const PENALTY_MISSING_IN_SCOPE = 15;
const PENALTY_MISSING_INVARIANTS = 12;
const PENALTY_MISSING_OUT_OF_SCOPE = 10;
const PENALTY_MISSING_AUTH_STRATEGY = 10;
const PENALTY_MISSING_RBAC_MATRIX = 10;
const PENALTY_MISSING_ENV_VARS = 10;

function hasAuthOrRolesDeclared(spec: SystemSpecGraph): boolean {
  if ((spec.security?.authStrategy ?? "").trim().length > 0) return true;
  if ((spec.scope?.actors?.length ?? 0) > 0) return true;
  if ((spec.endpoints ?? []).some((ep) => ep.authRequired || (ep.rolesAllowed?.length ?? 0) > 0)) {
    return true;
  }
  if ((spec.screens ?? []).some((scr) => scr.authRequired)) return true;
  return false;
}

/**
 * Calcula `mddQuality` (0..100) determinísticamente sobre el grafo tipado `SystemSpecGraph`.
 */
export function computeSystemSpecQuality(spec: SystemSpecGraph): number {
  let score = 100;

  if ((spec.scope?.inScope?.length ?? 0) === 0) score -= PENALTY_MISSING_IN_SCOPE;
  if ((spec.scope?.outOfScope?.length ?? 0) === 0) score -= PENALTY_MISSING_OUT_OF_SCOPE;
  if ((spec.entities?.length ?? 0) === 0) score -= PENALTY_MISSING_ENTITIES;
  if ((spec.endpoints?.length ?? 0) === 0) score -= PENALTY_MISSING_ENDPOINTS;
  if ((spec.invariants?.length ?? 0) === 0) score -= PENALTY_MISSING_INVARIANTS;

  const authStrategy = (spec.security?.authStrategy ?? "").trim();
  if (authStrategy.length === 0) score -= PENALTY_MISSING_AUTH_STRATEGY;

  if (hasAuthOrRolesDeclared(spec) && (spec.security?.rbacMatrix?.length ?? 0) === 0) {
    score -= PENALTY_MISSING_RBAC_MATRIX;
  }

  if ((spec.infra?.envVars?.length ?? 0) === 0) score -= PENALTY_MISSING_ENV_VARS;

  return Math.max(0, Math.min(100, score));
}

/**
 * Proyecta secciones tipadas de `SystemSpecGraph` a `PlanningDocuments` sin parsear Markdown.
 */
export function buildPlanningDocumentsFromSystemSpec(
  spec: SystemSpecGraph,
  opts?: { hasTasks?: boolean },
): PlanningDocuments {
  const mddPayload: Record<string, unknown> = {
    version: spec.version,
    projectName: spec.projectName,
  };
  if (spec.summary.trim().length > 0) mddPayload.summary = spec.summary;
  if (
    spec.scope.inScope.length > 0 ||
    spec.scope.outOfScope.length > 0 ||
    spec.scope.actors.length > 0
  ) {
    mddPayload.scope = spec.scope;
  }
  if (spec.entities.length > 0) mddPayload.entities = spec.entities;
  if (spec.endpoints.length > 0) mddPayload.endpoints = spec.endpoints;
  if (spec.services.length > 0) mddPayload.services = spec.services;
  if (spec.screens.length > 0) mddPayload.screens = spec.screens;
  if (spec.invariants.length > 0) mddPayload.invariants = spec.invariants;
  if (spec.security.authStrategy.trim().length > 0 || spec.security.rbacMatrix.length > 0) {
    mddPayload.security = spec.security;
  }
  if (spec.infra.envVars.length > 0 || spec.infra.services.length > 0) {
    mddPayload.infra = spec.infra;
  }
  if (spec.adrs.length > 0) mddPayload.adrs = spec.adrs;

  const hasBrdSections =
    spec.summary.trim().length > 0 ||
    spec.scope.inScope.length > 0 ||
    spec.scope.outOfScope.length > 0 ||
    spec.scope.actors.length > 0 ||
    spec.invariants.length > 0 ||
    spec.adrs.length > 0;

  const brdContent = hasBrdSections
    ? JSON.stringify(
        {
          version: spec.version,
          projectName: spec.projectName,
          summary: spec.summary,
          scope: spec.scope,
          invariants: spec.invariants,
          adrs: spec.adrs,
        },
        null,
        2,
      )
    : "";

  const hasSpecSections =
    spec.entities.length > 0 ||
    spec.endpoints.length > 0 ||
    spec.screens.length > 0 ||
    spec.services.length > 0;

  const specContent = hasSpecSections
    ? JSON.stringify(
        {
          version: spec.version,
          projectName: spec.projectName,
          stack: spec.stack,
          entities: spec.entities,
          endpoints: spec.endpoints,
          screens: spec.screens,
          services: spec.services,
          security: spec.security,
          infra: spec.infra,
        },
        null,
        2,
      )
    : "";

  const tasksContent = opts?.hasTasks
    ? JSON.stringify(
        {
          projectName: spec.projectName,
          hasTasks: true,
          entities: spec.entities.map((e) => e.name),
          endpoints: spec.endpoints.map((ep) => `${ep.method} ${ep.path}`),
        },
        null,
        2,
      )
    : undefined;

  return {
    mddContent: JSON.stringify(mddPayload, null, 2),
    brdContent,
    specContent,
    ...(tasksContent !== undefined ? { tasksContent } : {}),
  };
}

/**
 * Evalúa el semáforo estándar (`MddSemaphoreVerdict` v1) directamente sobre un `SystemSpecGraph` tipado.
 */
export function evaluateSystemSpecSemaphore(
  spec: SystemSpecGraph,
  opts?: EvaluateSystemSpecSemaphoreOptions,
): MddSemaphoreVerdict {
  const profile: SemaphoreProfile = opts?.profile ?? "HIGH";
  const source: SemaphoreSource = opts?.source ?? "persisted";
  const requireGreenForDeliverables = opts?.requireGreenForDeliverables ?? true;

  const validation = validateSystemSpecGraph(spec);
  const deliveryGateBlockers = validation.ok ? [] : validation.errors;

  const mddQuality = computeSystemSpecQuality(spec);
  const documents = buildPlanningDocumentsFromSystemSpec(spec, { hasTasks: opts?.hasTasks });
  const derivatives: DerivativesInput = opts?.hasTasks
    ? { tasksContent: documents.tasksContent }
    : {};

  const hasSpec =
    spec.entities.length > 0 || spec.endpoints.length > 0 || spec.scope.inScope.length > 0;
  const specPassesGate = validation.ok && (!requireGreenForDeliverables || mddQuality >= 90);

  return evaluateMddSemaphore({
    profile,
    source,
    documents,
    mddQuality,
    consistencyScore: null,
    derivatives,
    deliveryGateBlockers,
    deliverablesGate: {
      hasSpec,
      hasBootstrap: !requireGreenForDeliverables && hasSpec,
      legacyHasDoc: hasSpec && specPassesGate,
      designFirstGateOk: specPassesGate,
    },
  });
}
