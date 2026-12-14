/**
 * Análisis cross-artifact (`/speckit.analyze`) para proyectos del motor V2.
 *
 * En V2 la fuente de verdad es el `SystemSpecGraph` de la etapa: Spec, OpenAPI, contrato de datos,
 * pantallas, infra y `AGENTS.md` se compilan de él (misma rama que el handoff `buildMinimalRepoHandoffExport`).
 * Por eso aquí no se evalúan los entregables en prosa de V1 (Blueprint, API Contracts, Flujos, Infra),
 * ni los espejos `docs/sdd/` de la gobernanza, ni CU/HU como obligatorios (son vistas bajo demanda).
 */
import { ComplexityLevel } from "@theforge/database";
import {
  compileSystemSpecBundle,
  countClarificationMarkers,
  evaluateSystemSpecSemaphore,
  extractTaskCheckpoints,
  filterOpenTasks,
  parseTasksMarkdown,
  specHasPendingClarificationSection,
  systemSpecGraphSchema,
  validateSystemSpecGraph,
  type CompiledSystemSpecBundle,
  type SddAnalyzeReport,
  type SddAnalyzeStatus,
  type SystemSpecGraph,
} from "@theforge/shared-types";
import { checkBrdDecisionLogClosure } from "../engine/brd-decision-log.util.js";
import { computeCascadeAccuracy } from "../engine/cascade-accuracy.util.js";
import {
  checkPhase0BrdSpecBridge,
  formatPhase0BridgeGaps,
} from "../engine/phase0-brd-spec-bridge.util.js";

/** Mínimo de caracteres para considerar Tasks generado (paridad con `collectConformanceGaps` V2). */
const MIN_TASKS_LENGTH = 48;
/** Avisos del grafo que se listan uno a uno antes de resumir el resto. */
const MAX_LISTED_GRAPH_WARNINGS = 3;

export interface SddAnalyzeV2Input {
  project: {
    id: string;
    name: string;
    complexity?: ComplexityLevel | null;
    dbgaContent?: string | null;
    phase0SummaryContent?: string | null;
  };
  stage: {
    status?: string | null;
    mddContent?: string | null;
    brdContent?: string | null;
    systemSpecGraph?: unknown;
  } | null;
  featureDir: string;
  /** Markdown de Tasks ya resuelto por SSOT (`tasksJson` → markdown o `tasksContent`). */
  tasksMarkdown: string | null;
  useCasesMarkdown?: string | null;
  userStoriesMarkdown?: string | null;
  uxUiGuideMarkdown?: string | null;
  /** Forzar el hard gate de exactitud (por defecto lo decide `REQUIRE_DOC_ACCURACY_90`). */
  hardGateEnabled?: boolean;
}

const wordCount = (s: string | null | undefined): number => {
  const t = (s ?? "").trim();
  return t ? t.split(/\s+/).length : 0;
};

function parseGraph(raw: unknown): { graph: SystemSpecGraph | null; parseError: string | null } {
  if (raw == null) return { graph: null, parseError: null };
  const parsed = systemSpecGraphSchema.safeParse(raw);
  if (parsed.success) return { graph: parsed.data, parseError: null };
  const first = parsed.error.issues[0];
  return {
    graph: null,
    parseError: first ? `${first.path.join(".") || "(raíz)"}: ${first.message}` : "esquema inválido",
  };
}

function screensMarkdownFrom(bundle: CompiledSystemSpecBundle | null): string {
  return bundle?.files.find((f) => f.path === "design/pantallas.md")?.content ?? "";
}

function infraMarkdownFrom(bundle: CompiledSystemSpecBundle | null): string {
  if (!bundle) return "";
  return bundle.files
    .filter((f) => f.path === "docker-compose.yml" || f.path === ".env.example")
    .map((f) => f.content)
    .join("\n");
}

/** Construye el reporte de análisis SDD para un proyecto V2 a partir de su `SystemSpecGraph`. */
export function buildSddAnalyzeReportV2(input: SddAnalyzeV2Input): SddAnalyzeReport {
  const { project, stage } = input;
  const complexity = project.complexity ?? ComplexityLevel.HIGH;
  const { graph, parseError } = parseGraph(stage?.systemSpecGraph);
  const tasksMd = (input.tasksMarkdown ?? "").trim();
  const hasTasks = tasksMd.length >= MIN_TASKS_LENGTH;

  const validation = graph ? validateSystemSpecGraph(graph) : null;
  const bundle = graph ? compileSystemSpecBundle(graph) : null;
  const verdict = graph
    ? evaluateSystemSpecSemaphore(graph, {
        profile: complexity,
        source: "persisted",
        requireGreenForDeliverables: false,
        hasTasks,
      })
    : null;

  const mdd = ((stage?.mddContent ?? "").trim() || bundle?.mdd7Sections || "").trim();
  const spec = bundle?.specMd ?? "";
  const openApi = graph && graph.endpoints.length > 0 ? (bundle?.openApiYaml ?? "") : "";
  const screens = screensMarkdownFrom(bundle);
  const infra = infraMarkdownFrom(bundle);
  const useCasesMd = input.useCasesMarkdown ?? "";
  const userStoriesMd = input.userStoriesMarkdown ?? "";
  const uxUiMd = input.uxUiGuideMarkdown ?? "";

  const blockers: string[] = [];
  const gaps: string[] = [];

  if (!graph) {
    blockers.push(
      parseError
        ? `[Grafo V2] SystemSpecGraph inválido (${parseError}): regenera el MDD V2.`
        : "[Grafo V2] Sin SystemSpecGraph en la etapa: genera el MDD V2 antes de analizar.",
    );
  } else if (validation) {
    blockers.push(...validation.errors.map((e) => `[Grafo V2] ${e}`));
    const warnings = validation.warnings ?? [];
    gaps.push(...warnings.slice(0, MAX_LISTED_GRAPH_WARNINGS).map((w) => `[Grafo V2 aviso] ${w}`));
    if (warnings.length > MAX_LISTED_GRAPH_WARNINGS) {
      gaps.push(`[Grafo V2 aviso] ${warnings.length - MAX_LISTED_GRAPH_WARNINGS} aviso(s) más del grafo`);
    }
  }

  if (!hasTasks) {
    blockers.push("[Tasks] Falta Tasks: es entregable núcleo de V2 y aún no se ha generado.");
  }

  const clarificationCount = countClarificationMarkers(spec);
  if (clarificationCount > 0) {
    gaps.push(`${clarificationCount} marcador(es) [NEEDS CLARIFICATION] en Spec`);
  }

  if (stage?.brdContent?.trim()) {
    const brdLog = checkBrdDecisionLogClosure(stage.brdContent);
    gaps.push(...brdLog.blockers.map((g) => `[BRD decision log] ${g}`));
    gaps.push(...brdLog.warnings.map((g) => `[BRD decision log] ${g}`));
  }

  const phase0Bridge = checkPhase0BrdSpecBridge({
    dbgaContent: project.dbgaContent,
    phase0SummaryContent: project.phase0SummaryContent,
    brdContent: stage?.brdContent,
    specContent: spec,
  });
  if (!phase0Bridge.ok) gaps.push(...formatPhase0BridgeGaps(phase0Bridge.gaps));

  // Exactitud cascada sobre los artefactos compilados del grafo (los mismos que viajan en el handoff V2).
  const accuracyReport = computeCascadeAccuracy({
    brdMarkdown: stage?.brdContent,
    dbgaMarkdown: project.dbgaContent,
    mddMarkdown: bundle?.mdd7Sections || mdd,
    specMarkdown: spec,
    apiContractsMarkdown: openApi,
    uiScreensMarkdown: screens,
    uiScreensRequired: (graph?.screens.length ?? 0) > 0,
    tasksMarkdown: tasksMd,
    skipCommercialViews: true,
    ...(input.hardGateEnabled !== undefined ? { hardGateEnabled: input.hardGateEnabled } : {}),
  });
  const accuracyTopGaps = [
    ...accuracyReport.doc.components.flatMap((c) => c.gaps),
    ...accuracyReport.tasks.components.flatMap((c) => c.gaps),
  ].slice(0, 16);
  if (!accuracyReport.doc.ok) {
    gaps.push(
      `[Exactitud docs ${accuracyReport.doc.score}%] por debajo de 90 — ${accuracyTopGaps[0] ?? "revisar BRD↔grafo"}`,
    );
  }
  if (!accuracyReport.tasks.ok) {
    gaps.push(`[Exactitud tasks ${accuracyReport.tasks.score}%] por debajo de 90 — cobertura de dominio incompleta`);
  }
  if (accuracyReport.hardGateBlocked) {
    blockers.push("[Hard gate] REQUIRE_DOC_ACCURACY_90: docs y tasks deben ≥90 antes de codegen/export");
  }

  const crossArtifactGaps = [...blockers, ...gaps];
  const status: SddAnalyzeStatus =
    blockers.length > 0 ? "blocked" : crossArtifactGaps.length > 0 ? "warnings" : "ok";
  const score = Math.max(0, Math.min(100, 100 - blockers.length * 15 - gaps.length * 5));

  const parsedTasks = parseTasksMarkdown(tasksMd);
  const openTasks = filterOpenTasks(parsedTasks);
  const ok = { ok: true, gaps: [] as string[] };

  return {
    generatedAt: new Date().toISOString(),
    projectId: project.id,
    projectName: project.name,
    featureDir: input.featureDir,
    semaphore: (stage?.status as SddAnalyzeReport["semaphore"]) ?? null,
    specEngine: "V2",
    systemSpec: {
      present: graph != null,
      valid: validation?.ok ?? false,
      errorCount: graph ? (validation?.errors.length ?? 0) : 1,
      warningCount: validation?.warnings?.length ?? 0,
      entityCount: graph?.entities.length ?? 0,
      endpointCount: graph?.endpoints.length ?? 0,
      screenCount: graph?.screens.length ?? 0,
      quality: verdict?.components.mddQuality ?? null,
    },
    accuracy: {
      docScore: accuracyReport.doc.score,
      taskScore: accuracyReport.tasks.score,
      docOk: accuracyReport.doc.ok,
      taskOk: accuracyReport.tasks.ok,
      codegenReady: accuracyReport.codegenReady,
      hardGateEnabled: accuracyReport.hardGateEnabled,
      hardGateBlocked: accuracyReport.hardGateBlocked,
      topGaps: accuracyTopGaps,
    },
    artifacts: {
      mdd: { present: mdd.length > 0, wordCount: wordCount(mdd) },
      spec: {
        present: spec.trim().length > 0,
        wordCount: wordCount(spec),
        clarificationMarkerCount: clarificationCount,
        hasPendingClarificationSection: specHasPendingClarificationSection(spec),
      },
      blueprint: { present: false, wordCount: 0, notApplicable: true },
      tasks: {
        present: hasTasks,
        totalTasks: parsedTasks.length,
        openTasks: openTasks.length,
        doneTasks: parsedTasks.length - openTasks.length,
        parallelizableOpen: openTasks.filter((t) => t.parallel).length,
        checkpoints: extractTaskCheckpoints(tasksMd),
      },
      apiContracts: { present: openApi.trim().length > 0, wordCount: wordCount(openApi) },
      logicFlows: { present: false, wordCount: 0, notApplicable: true },
      infra: { present: infra.trim().length > 0, wordCount: wordCount(infra) },
      useCases: { present: !!useCasesMd.trim(), wordCount: wordCount(useCasesMd), optional: true },
      userStories: { present: !!userStoriesMd.trim(), wordCount: wordCount(userStoriesMd), optional: true },
      uxUiGuide: { present: !!uxUiMd.trim(), wordCount: wordCount(uxUiMd), optional: true },
      agentGovernance: {
        present: !!bundle?.agentsMd.trim(),
        fileCount: bundle?.agentsMd.trim() ? 1 : 0,
        missingRequiredPaths: [],
        hasInstallGuide: false,
        pathAlignmentOk: true,
        compiledFromGraph: true,
      },
    },
    // V2: la conformidad MDD↔Blueprint/API/Flujos/Infra de V1 no aplica (paridad con `buildConformanceSummary`).
    conformance: {
      blueprint: ok,
      blueprintDataModel: ok,
      api: { ok: true, missingInApi: [], extraInApi: [] },
      logicFlows: ok,
      infra: ok,
    },
    crossArtifactGaps,
    phase0Bridge: {
      ok: phase0Bridge.ok,
      phase0Present: phase0Bridge.phase0Present,
      gapCount: phase0Bridge.gaps.length,
    },
    summary: {
      status,
      score,
      headline:
        status === "ok"
          ? "Grafo V2 y Tasks alineados — listo para implementación"
          : status === "warnings"
            ? `${crossArtifactGaps.length} hallazgo(s) de consistencia`
            : "Bloqueos críticos — resolver antes de implementar",
    },
  };
}
