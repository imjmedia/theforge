/**
 * Unified SDD analyze report (spec-kit `/speckit.analyze` equivalent).
 */

export interface ConformanceResult {
  ok: boolean;
  gaps: string[];
}

export interface ApiConformanceResult {
  ok: boolean;
  missingInApi: string[];
  extraInApi: string[];
}

export interface SddArtifactPresence {
  present: boolean;
  wordCount: number;
  /** V2: el entregable no existe en el motor (p. ej. Blueprint, Flujos); no cuenta como faltante. */
  notApplicable?: boolean;
  /** V2: vista bajo demanda (CU, HU, UX); su ausencia no es un hallazgo. */
  optional?: boolean;
}

export interface SddSpecAnalyzeSlice {
  present: boolean;
  wordCount: number;
  clarificationMarkerCount: number;
  hasPendingClarificationSection: boolean;
}

export interface SddTasksAnalyzeSlice {
  present: boolean;
  totalTasks: number;
  openTasks: number;
  doneTasks: number;
  parallelizableOpen: number;
  checkpoints: string[];
}

export interface SddAgentGovernanceAnalyzeSlice {
  present: boolean;
  fileCount: number;
  missingRequiredPaths: string[];
  hasInstallGuide: boolean;
  /** True when all expected docs/sdd mirrors for present deliverables exist. */
  pathAlignmentOk: boolean;
  missingMirrorPaths?: string[];
  mddConformanceOk?: boolean;
  mddConformanceGaps?: string[];
  /** V2: `AGENTS.md` se compila del `SystemSpecGraph`; no hay espejos `docs/sdd/` que verificar. */
  compiledFromGraph?: boolean;
}

export interface SddAnalyzeConformance {
  blueprint: ConformanceResult;
  blueprintDataModel: ConformanceResult;
  api: ApiConformanceResult;
  logicFlows: ConformanceResult;
  infra: ConformanceResult;
}

export type SddAnalyzeStatus = "ok" | "warnings" | "blocked";

/** Cascade doc/tasks accuracy (PLAN-CASCADE-90-ACCURACY). */
export interface SddAccuracyAnalyzeSlice {
  docScore: number;
  taskScore: number;
  docOk: boolean;
  taskOk: boolean;
  codegenReady: boolean;
  hardGateEnabled: boolean;
  hardGateBlocked: boolean;
  topGaps: string[];
}

export interface SddAnalyzeReport {
  generatedAt: string;
  projectId: string;
  projectName: string;
  featureDir: string;
  semaphore: "ROJO" | "AMARILLO" | "VERDE" | null;
  /** Motor con el que se analizó. Ausente en reportes previos (= V1). */
  specEngine?: "V1" | "V2";
  /** V2: resultado de `validateSystemSpecGraph` sobre el grafo persistido. */
  systemSpec?: {
    present: boolean;
    valid: boolean;
    errorCount: number;
    warningCount: number;
    entityCount: number;
    endpointCount: number;
    screenCount: number;
    /** Calidad del grafo (0–100) según el semáforo V2. */
    quality: number | null;
  };
  /** Exactitud documental / tasks vs BRD (umbral 90). */
  accuracy?: SddAccuracyAnalyzeSlice;
  artifacts: {
    mdd: SddArtifactPresence;
    spec: SddSpecAnalyzeSlice;
    blueprint: SddArtifactPresence;
    tasks: SddTasksAnalyzeSlice;
    apiContracts: SddArtifactPresence;
    logicFlows: SddArtifactPresence;
    infra: SddArtifactPresence;
    useCases: SddArtifactPresence;
    userStories: SddArtifactPresence;
    uxUiGuide: SddArtifactPresence;
    agentGovernance: SddAgentGovernanceAnalyzeSlice;
  };
  conformance: SddAnalyzeConformance;
  crossArtifactGaps: string[];
  /** Optional BRD ↔ MDD objective alignment (legacy F2). */
  brdHealth?: { ok: boolean; warnings: string[] };
  /** Phase0 → BRD → Spec traceability (greenfield). */
  phase0Bridge?: { ok: boolean; phase0Present: boolean; gapCount: number };
  summary: {
    status: SddAnalyzeStatus;
    score: number;
    headline: string;
  };
}
