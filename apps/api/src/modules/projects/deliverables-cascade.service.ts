import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  forwardRef,
} from "@nestjs/common";
import { ComplexityLevel } from "@theforge/database";
import { Prisma } from "@theforge/database";
import {
  TASKS_PREFLIGHT_DOC_ACCURACY_BLOCK_THRESHOLD,
  DELIVERABLE_DESIGN_SCREENS_RENDER_STEP,
  flattenDeliverableWaves,
  resolveDeliverableWaves,
  type DeliverableKind,
  type DeliverableWaveStep,
} from "@theforge/shared-types";
import {
  buildInfraConformanceGapFeedback,
  checkApiVsMdd,
  checkInfraVsMdd,
  checkLogicFlowsVsMdd,
  checkBlueprintVsMdd,
} from "../engine/conformance.service.js";
import { buildApiRetryFeedback } from "../engine/api-conformance-repair.util.js";
import { buildDeterministicDeliverableConformancePatches } from "../engine/deliverable-conformance-enforce.util.js";
import { isLogicFlowsInsufficientContent } from "../ai/utils/legacy-as-is-logic-flows-ariadne.util.js";
import { computeCascadeAccuracy } from "../engine/cascade-accuracy.util.js";
import {
  buildCrossArtifactTraceReport,
  formatCrossArtifactTraceGaps,
} from "../engine/cross-artifact-trace.util.js";
import {
  checkModelCardinalityAlignment,
  formatModelCardinalityGaps,
} from "../engine/model-cardinality.util.js";
import {
  collectDomainInventoryConformanceGaps,
  formatDomainInventoryConformanceGaps,
} from "../engine/domain-inventory-conformance.util.js";
import { buildEntityApiTraceReport, formatEntityApiTraceGaps } from "../engine/entity-api-trace.util.js";
import { collectExternalIntegrationContractGaps } from "../engine/sdd-external-contracts.util.js";
import { checkBrdDecisionLogClosure } from "../engine/brd-decision-log.util.js";
import {
  collectSddPrecisionGaps,
  formatPrecisionGapsFeedback,
  precisionGapsForPostPassRetry,
} from "../engine/sdd-precision-checks.util.js";
import {
  CASCADE_W4_PRECISION_MAX_ATTEMPTS,
  filterSchedulerResearchPrecisionGaps,
  shouldRunAnotherCascadeW4Pass,
} from "./cascade-w4-post-pass.util.js";
import { UiScreensService } from "../ui-mcp/ui-screens.service.js";
import { ConformanceService } from "../engine/conformance.service.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { loadAccessibleProjectWithStages } from "./project-access.util.js";
import { buildConstitutionMarkdown } from "./constitution-markdown.util.js";
import { buildExistingConformanceGapsMap } from "./deliverables-cascade-gaps.util.js";
import {
  collectConformanceGaps,
} from "./conformance-gaps.util.js";
import { collectLowMediumReadinessGaps } from "../engine/low-medium-readiness.util.js";
import { applyDeterministicMddRepairs } from "./mdd-deterministic-repair.util.js";
import {
  buildConvergenceFeedbackForDeliverable,
  buildConvergenceRetryPlan,
  classifyGap,
  orderConvergenceDeliverables,
} from "@theforge/shared-types";
import { storeMddMarkdownForPersist } from "../ai-analysis/utils/mdd-sanitize.js";
import { syncDomainInventoryForStage } from "./sync-domain-inventory-stage.util.js";
import { persistStageDeliverableSnapshotFromProject } from "./stage-deliverable-snapshot.util.js";
import {
  persistDeliverableBundleAtomic,
  pickDeliverableBundleFields,
} from "./deliverable-bundle-persist.util.js";
import { pickPrimaryStage } from "./stage-helpers.js";
import { ProjectsService } from "./projects.service.js";
import { StageSemaphoreSyncService } from "./stage-semaphore-sync.service.js";
import { resolveDomainInventory } from "../engine/domain-inventory-persist.util.js";
import { computeCrossDocumentConsistency } from "../ai-analysis/estimation/consistency.util.js";
import type { DomainInventory } from "@theforge/shared-types";

export type DeliverablesCascadeProgress = {
  step: string;
  completedSteps: string[];
  /** Pasos que no se generaron (p. ej. bloqueados por el preflight); no cuentan como completados. */
  skippedSteps?: string[];
  index: number;
  total: number;
};

/** Presupuesto global de reintentos LLM por ejecución de cascada (circuit breaker anti-retry storms). */
export const MAX_GLOBAL_CASCADE_RETRIES = Math.max(
  1,
  parseInt(process.env.CASCADE_MAX_PROJECT_RETRIES_TOTAL ?? "3", 10) || 3,
);

/** Presupuesto de reintentos LLM en reparación manual bajo demanda (`POST /repair-sdd-gaps`). */
export const REPAIR_SDD_GAPS_MAX_RETRIES = Math.max(
  MAX_GLOBAL_CASCADE_RETRIES,
  parseInt(process.env.REPAIR_SDD_GAPS_MAX_RETRIES ?? "6", 10) || 6,
);

export class CascadeCircuitBreaker {
  retriesUsed = 0;
  constructor(readonly maxRetries = MAX_GLOBAL_CASCADE_RETRIES) {}

  canRetry(): boolean {
    return this.retriesUsed < this.maxRetries;
  }

  consumeRetry(count = 1): boolean {
    if (this.retriesUsed + count <= this.maxRetries) {
      this.retriesUsed += count;
      return true;
    }
    this.retriesUsed = this.maxRetries;
    return false;
  }
}

/** Error no fatal al regenerar un entregable durante la convergencia. */
export type ConvergenceLoopError = { step: string; message: string };

/** Motivo por el que terminó el bucle de convergencia. */
export type ConvergenceStoppedReason =
  | "converged"
  | "human_only"
  | "max_iterations"
  | "budget"
  | "no_mdd";

/** Resultado del bucle de convergencia (`initialGaps` = medición de la primera iteración). */
export type ConvergenceLoopResult = {
  initialGaps: string[];
  regenSteps: string[];
  errors: ConvergenceLoopError[];
  stoppedReason: ConvergenceStoppedReason;
};

/** Resumen de «Corregir auto/LLM» expuesto en `result.repair` del job repair-sdd-gaps. */
export type RepairReadinessSummary = {
  fixed: string[];
  remaining: { auto: number; llm: number; human: number };
  errors: ConvergenceLoopError[];
  stoppedReason: ConvergenceStoppedReason;
};

/**
 * Clave estable de un gap para comparar antes/después de reparar. Los gaps agregados
 * (`[Integración x] … falta en: …`, `[BRD decision log] … N ítem(s)`) varían su mensaje al corregirse
 * solo una parte; se identifican por su prefijo. El resto se compara por mensaje exacto.
 */
function stableGapKey(message: string): string {
  const m = /^\[(Integraci[oó]n [^\]]+|BRD decision log)\]/i.exec(message);
  return m ? m[0].toLowerCase() : message;
}

@Injectable()
export class DeliverablesCascadeService {
  private readonly logger = new Logger(DeliverablesCascadeService.name);


  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => ProjectsService))
    private readonly projects: ProjectsService,
    private readonly uiScreens: UiScreensService,
    private readonly conformance: ConformanceService,
    private readonly stageSemaphoreSync: StageSemaphoreSyncService,
  ) {}

  /** CL-15: sincroniza semáforo solo al cerrar la cascada (no durante convergencia). */
  private async syncSemaphoreAfterCascade(projectId: string): Promise<void> {
    const project = await loadAccessibleProjectWithStages(this.prisma, projectId);
    const stage = pickPrimaryStage(project.stages ?? []);
    if (!stage?.id) return;
    await this.stageSemaphoreSync
      .syncFromPersisted(projectId, stage.id, { reason: "cascade-end" })
      .catch((err) =>
        this.logger.warn(
          `[Cascade] sync semaphore: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
  }

  /** Sync pantallas tras W2; MCP opcional (fallback heurístico). No falla la cascada. */
  async syncUiScreens(projectId: string): Promise<void> {
    try {
      await this.uiScreens.syncUiScreens(projectId);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.logger.warn(`[Cascade] ui_screens_sync saltado: ${message}`);
    }
  }

  /** Cascada parcial: solo entregables afectados por el último delta MDD (shortTermContext.pendingCascadeDelta). */
  async generateDeliverablesDelta(
    projectId: string,
    onProgress?: (p: DeliverablesCascadeProgress) => void,
    options?: { acknowledgeGaps?: boolean; signal?: AbortSignal },
  ) {
    const project = await loadAccessibleProjectWithStages(this.prisma, projectId);
    const stage = pickPrimaryStage(project.stages ?? []);
    const ctx = stage?.shortTermContext;
    const rawDelta =
      ctx &&
      typeof ctx === "object" &&
      !Array.isArray(ctx) &&
      (ctx as { pendingCascadeDelta?: { affectedDeliverables?: DeliverableWaveStep[] } | null })
        .pendingCascadeDelta;
    const delta =
      rawDelta && typeof rawDelta === "object" ? rawDelta : null;

    const steps = delta?.affectedDeliverables?.length
      ? delta.affectedDeliverables
      : null;

    if (!steps || steps.length === 0) {
      throw new BadRequestException(
        "No hay delta de cascada pendiente. Edita el MDD o ejecuta cascada completa.",
      );
    }

    await this.projects.assertDeliverablesAllowed(projectId, options);
    const throwIfAbortedDelta = () => {
      if (options?.signal?.aborted) throw new Error("Cancelado por el usuario");
    };
    const mddContent = buildConstitutionMarkdown(project);
    const gapsMap = buildExistingConformanceGapsMap(
      project,
      mddContent,
      steps,
      project.complexity ?? ComplexityLevel.HIGH,
    );
    const completedSteps: string[] = [];
    let index = 0;
    const total = steps.length + 1;

    for (const step of steps) {
      if (options?.signal?.aborted) throw new Error("Cancelado por el usuario");
      const stepGaps = gapsMap.get(step);
      await this.runDeliverableWaveStep(
        step,
        projectId,
        stepGaps,
        options?.acknowledgeGaps === true,
        options?.signal,
      ).catch((e) =>
        this.logger.warn(`[CascadeDelta] ${step}: ${e instanceof Error ? e.message : e}`),
      );
      completedSteps.push(step);
      onProgress?.({ step, completedSteps: [...completedSteps], index, total });
      index++;
    }

    const circuitBreaker = new CascadeCircuitBreaker();
    if (project.specEngineVersion !== "V2") await this.runCascadePostPassRetry(projectId, circuitBreaker, options?.signal).catch((err) => {
      if (err instanceof Error && err.message.includes("Cancelado por el usuario")) throw err;
    });
    throwIfAbortedDelta();
    await this.runCascadeDeterministicConformancePass(projectId);
    await this.runCascadeConformanceRetry(projectId, circuitBreaker, options?.signal).catch((err) => {
      if (err instanceof Error && err.message.includes("Cancelado por el usuario")) throw err;
    });
    throwIfAbortedDelta();
    await this.runCascadeConvergenceLoop(projectId, circuitBreaker, {
      signal: options?.signal,
      acknowledgeGaps: options?.acknowledgeGaps,
    }).catch((err) => {
      if (err instanceof Error && err.message.includes("Cancelado por el usuario")) throw err;
    });
    throwIfAbortedDelta();
    await this.runCascadeDeterministicConformancePass(projectId);
    await this.syncSemaphoreAfterCascade(projectId);

    if (stage?.id) {
      // Relee el contexto: `syncSemaphoreAfterCascade` acaba de refrescar `semaphoreSync.inputsHash`
      // y escribir con el snapshot inicial lo pisaría.
      const fresh = await this.prisma.stage.findUnique({
        where: { id: stage.id },
        select: { shortTermContext: true },
      });
      const freshCtx = fresh?.shortTermContext;
      const prev =
        freshCtx && typeof freshCtx === "object" && !Array.isArray(freshCtx)
          ? (freshCtx as Record<string, unknown>)
          : {};
      await this.prisma.stage.update({
        where: { id: stage.id },
        data: {
          shortTermContext: { ...prev, pendingCascadeDelta: null } as Prisma.InputJsonValue,
        },
      });
    }

    onProgress?.({ step: "done", completedSteps, index: total - 1, total });
    return this.projects.findOne(projectId);
  }

  /**
   * Enrutamiento dinámico: solo ejecuta generadores listados en `DELIVERABLES_BY_COMPLEXITY`.
   * @param onProgress — opcional (p. ej. BullMQ `job.updateProgress`).
   */
  async generateDeliverablesCascade(
    projectId: string,
    onProgress?: (p: DeliverablesCascadeProgress) => void,
    options?: { acknowledgeGaps?: boolean; signal?: AbortSignal },
  ) {
    await this.projects.assertDeliverablesAllowed(projectId, options);
    const throwIfAborted = () => {
      if (options?.signal?.aborted) throw new Error("Cancelado por el usuario");
    };
    const project = await loadAccessibleProjectWithStages(this.prisma, projectId);
    await syncDomainInventoryForStage(this.prisma, project).catch((err) =>
      this.logger.warn(
        `[Cascade] syncDomainInventory: ${err instanceof Error ? err.message : String(err)}`,
      ),
    );
    if (project.projectType === "LEGACY") {
      throw new BadRequestException("Usa el flujo de entregables legacy del proyecto.");
    }
    if (project.complexityPending != null) {
      throw new BadRequestException(
        "Hay una propuesta de complejidad pendiente de confirmación. Confirma o rechaza en el chat del Workshop antes de generar entregables.",
      );
    }
    const c = project.complexity ?? ComplexityLevel.HIGH;
    const mddForWaves = buildConstitutionMarkdown(project);
    const waveOpts = {
      // V2 solo genera su núcleo ejecutable (`tasks`, y `mdd_canonical` en HIGH); sin esto la cascada
      // generaría las oleadas completas de V1 (Blueprint, Arquitectura, Flujos, API, Infra…).
      specEngineVersion: project.specEngineVersion,
      approach: project.approach,
      projectType: project.projectType,
      mddMarkdown: mddForWaves,
      blueprintMarkdown: project.blueprintContent,
    };
    const waves = resolveDeliverableWaves(c, waveOpts);
    const flatSteps = flattenDeliverableWaves(c, waveOpts);
    const total = flatSteps.length + 1;
    const errors: { step: string; error: string }[] = [];

    let completedCount = 0;
    const completedSteps: string[] = [];
    const skippedSteps: string[] = [];
    let progressChain = Promise.resolve();
    const emitProgress = (payload: DeliverablesCascadeProgress) => {
      progressChain = progressChain.then(() => {
        onProgress?.(payload);
      });
      return progressChain;
    };
    const reportStepActive = (step: DeliverableWaveStep) => {
      const progressKey =
        step === "ui_screens_sync"
          ? "ui_screens_sync"
          : step === DELIVERABLE_DESIGN_SCREENS_RENDER_STEP
            ? "design_screens_render"
            : step;
      return emitProgress({
        step: progressKey,
        completedSteps: [...completedSteps],
        skippedSteps: [...skippedSteps],
        index: completedCount,
        total,
      });
    };
    const reportProgress = (step: DeliverableWaveStep, skipped = false) => {
      const progressKey =
        step === "ui_screens_sync"
          ? "ui_screens_sync"
          : step === DELIVERABLE_DESIGN_SCREENS_RENDER_STEP
            ? "design_screens_render"
            : step;
      // Un paso saltado avanza el contador (la cascada sigue) pero no cuenta como completado.
      if (skipped) skippedSteps.push(progressKey);
      else completedSteps.push(progressKey);
      completedCount++;
      this.logger.log(
        `[Cascade] Paso ${progressKey} ${skipped ? "saltado" : "completado"} (${completedCount}/${flatSteps.length})`,
      );
      return emitProgress({
        step: progressKey,
        completedSteps: [...completedSteps],
        skippedSteps: [...skippedSteps],
        index: completedCount - 1,
        total,
      });
    };

    for (let waveIndex = 0; waveIndex < waves.length; waveIndex++) {
      throwIfAborted();
      const wave = waves[waveIndex]!;
      const projectFresh = await this.projects.findOne(projectId);
      const mddContent = buildConstitutionMarkdown(projectFresh);
      const gapsMap = buildExistingConformanceGapsMap(
        projectFresh,
        mddContent,
        wave,
        projectFresh.complexity ?? ComplexityLevel.HIGH,
      );

      await Promise.allSettled(
        wave.map(async (step: DeliverableWaveStep) => {
          let stepSkipped = false;
          try {
            throwIfAborted();
            await reportStepActive(step);
            const stepGaps =
              step !== "ui_screens_sync" && step !== DELIVERABLE_DESIGN_SCREENS_RENDER_STEP
                ? gapsMap.get(step)
                : undefined;
            await this.runDeliverableWaveStep(
              step,
              projectId,
              stepGaps ?? undefined,
              options?.acknowledgeGaps === true,
              options?.signal,
            );
          } catch (e) {
            if (e instanceof Error && e.message.includes("Cancelado por el usuario")) return;
            if (step === DELIVERABLE_DESIGN_SCREENS_RENDER_STEP) throw e;
            const message = e instanceof Error ? e.message : "Error desconocido";
            this.logger.warn(`[Cascade] Paso ${step} saltado: ${message}.`);
            errors.push({ step, error: message });
            stepSkipped = true;
          }
          await reportProgress(step, stepSkipped);
        }),
      );
      await progressChain;
      throwIfAborted();
    }

    const projectAfterWaves = await this.projects.findOne(projectId);
    const stageAfterWaves = pickPrimaryStage(projectAfterWaves.stages ?? []);
    if (stageAfterWaves?.id) {
      await persistDeliverableBundleAtomic(
        this.prisma,
        stageAfterWaves.id,
        projectId,
        pickDeliverableBundleFields(projectAfterWaves),
      ).catch((err) =>
        this.logger.warn(
          `[Cascade] bundle atomic persist: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }

    onProgress?.({
      step: "post_pass_w4",
      completedSteps: [...completedSteps],
      skippedSteps: [...skippedSteps],
      index: completedCount,
      total,
    });

    const circuitBreaker = new CascadeCircuitBreaker();

    throwIfAborted();
    // V2 no usa Arquitectura/Flujos/API como entregables de oleada: el post-pase W4 los regeneraría
    // con LLM (y agotaría el presupuesto de reintentos antes del retry de Tasks). Igual que en delta.
    if (project.specEngineVersion !== "V2") {
      await this.runCascadePostPassRetry(projectId, circuitBreaker, options?.signal).catch((err) => {
        if (err instanceof Error && err.message.includes("Cancelado por el usuario")) throw err;
        this.logger.warn(
          `[Cascade] post-pass W4: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }

    throwIfAborted();
    await this.runCascadeDeterministicConformancePass(projectId);
    await this.runCascadeConformanceRetry(projectId, circuitBreaker, options?.signal).catch((err) => {
      if (err instanceof Error && err.message.includes("Cancelado por el usuario")) throw err;
      this.logger.warn(
        `[Cascade] conformance retry: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

    throwIfAborted();
    await this.runCascadeConvergenceLoop(projectId, circuitBreaker, {
      signal: options?.signal,
      acknowledgeGaps: options?.acknowledgeGaps,
    }).catch((err) => {
      if (err instanceof Error && err.message.includes("Cancelado por el usuario")) throw err;
      this.logger.warn(
        `[Cascade] convergence loop: ${err instanceof Error ? err.message : String(err)}`,
      );
    });

    throwIfAborted();
    await this.runCascadeDeterministicConformancePass(projectId);

    throwIfAborted();
    await this.syncSemaphoreAfterCascade(projectId);

    onProgress?.({
      step: "done",
      completedSteps: [...completedSteps],
      skippedSteps: [...skippedSteps],
      index: total - 1,
      total,
    });
    if (errors.length > 0) {
      this.logger.warn(
        `[Cascade] Completada con ${errors.length}/${total} paso(s) saltado(s): ${errors.map((e) => `${e.step}: ${e.error}`).join("; ")}`,
      );
    }
    const result = await this.projects.findOne(projectId);
    const activeStage = pickPrimaryStage(result.stages ?? []);
    if (activeStage?.id) {
      await persistStageDeliverableSnapshotFromProject(this.prisma, activeStage.id, result, {
        source: "cascade",
      }).catch((err) =>
        this.logger.warn(
          `[Cascade] deliverableSnapshot: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
      await this.projects.runPostRegenSddConflictSurfacing(result.id).catch((err) =>
        this.logger.warn(
          `[Cascade] sddConflictSurfacing: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
    return result;
  }

  private async runDeliverableWaveStep(
    step: DeliverableWaveStep,
    projectId: string,
    gapsFeedback?: string | null,
    acknowledgeGaps?: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    if (step === "ui_screens_sync") {
      await this.syncUiScreens(projectId);
      return;
    }
    if (step === DELIVERABLE_DESIGN_SCREENS_RENDER_STEP) {
      await this.projects.renderDesignScreensFromSpec(projectId);
      return;
    }
    await this.projects.generateDocument(step as DeliverableKind, projectId, {
      gapsFeedback: gapsFeedback ?? undefined,
      acknowledgeGaps,
      signal,
    });
  }

  /** W4: reintenta artefactos con gaps de precisión SDD o TaskAccuracy < 90 (hasta 1 pase por defecto, sujeto a circuit breaker). */
  private async runCascadePostPassRetry(
    projectId: string,
    circuitBreaker: CascadeCircuitBreaker,
    signal?: AbortSignal,
  ): Promise<void> {
    for (let attempt = 0; attempt < CASCADE_W4_PRECISION_MAX_ATTEMPTS; attempt++) {
      if (signal?.aborted) throw new Error("Cancelado por el usuario");
      if (!circuitBreaker.canRetry()) {
        this.logger.warn(
          `[Cascade] W4: Circuit breaker agotado (${circuitBreaker.retriesUsed}/${circuitBreaker.maxRetries}), omitiendo retries post-pass`,
        );
        return;
      }
      const didRetry = await this.executeCascadePostPassRetryRound(projectId, circuitBreaker, signal);
      if (!didRetry) return;

      const project = await this.projects.findOne(projectId);
      const mdd = buildConstitutionMarkdown(project);
      const precisionGaps = collectSddPrecisionGaps({
        mdd,
        architecture: project.architectureContent,
        blueprint: project.blueprintContent,
        tasks: project.tasksContent,
        logicFlows: project.logicFlowsContent,
        userStories: project.userStoriesContent,
        useCases: project.useCasesContent,
        apiContracts: project.apiContractsContent,
        pantallas: project.uiScreensContent,
        phase0Summary: project.phase0SummaryContent,
      });
      const schedulerResearchRemaining = filterSchedulerResearchPrecisionGaps(precisionGaps);
      if (!shouldRunAnotherCascadeW4Pass(schedulerResearchRemaining, attempt)) {
        if (schedulerResearchRemaining.length > 0) {
          this.logger.warn(
            `[Cascade] W4: ${schedulerResearchRemaining.length} gap(s) scheduler/research persisten tras ${attempt + 1} pase(s)`,
          );
        }
        return;
      }
      this.logger.warn(
        `[Cascade] W4: pase ${attempt + 2}/${CASCADE_W4_PRECISION_MAX_ATTEMPTS} — ${schedulerResearchRemaining.length} gap(s) scheduler/research`,
      );
    }
  }

  private async executeCascadePostPassRetryRound(
    projectId: string,
    circuitBreaker: CascadeCircuitBreaker,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (signal?.aborted) throw new Error("Cancelado por el usuario");
    const project = await this.projects.findOne(projectId);
    const skipDesignFirstApiLlm = project.projectType === "DESIGN_FIRST";
    const mdd = buildConstitutionMarkdown(project);
    const stage = pickPrimaryStage(project.stages ?? []);
    const precisionGaps = collectSddPrecisionGaps({
      mdd,
      architecture: project.architectureContent,
      blueprint: project.blueprintContent,
      tasks: project.tasksContent,
      logicFlows: project.logicFlowsContent,
      userStories: project.userStoriesContent,
      useCases: project.useCasesContent,
      apiContracts: project.apiContractsContent,
      pantallas: project.uiScreensContent,
      phase0Summary: project.phase0SummaryContent,
    });

    const accuracy = computeCascadeAccuracy({
      brdMarkdown: stage?.brdContent,
      dbgaMarkdown: project.dbgaContent,
      mddMarkdown: mdd,
      tasksMarkdown: project.tasksContent,
      logicFlowsMarkdown: project.logicFlowsContent,
      apiContractsMarkdown: project.apiContractsContent,
      uiScreensMarkdown: project.uiScreensContent,
      userStoriesMarkdown: project.userStoriesContent,
      useCasesMarkdown: project.useCasesContent,
      specMarkdown: project.specContent,
    });

    const taskGaps: string[] = [];
    if (!accuracy.tasks.ok) {
      const detail = [
        ...accuracy.tasks.blockers,
        ...accuracy.tasks.components.flatMap((c) => c.gaps),
      ]
        .filter(Boolean)
        .slice(0, 12);
      taskGaps.push(
        `TaskAccuracy=${accuracy.tasks.score} < 90. ${detail.join("; ") || "mejorar cobertura dominio→task / CRUD / anti auth-skew"}`,
      );
    }

    const crossTrace = buildCrossArtifactTraceReport({
      userStoriesMarkdown: project.userStoriesContent,
      uiScreensMarkdown: project.uiScreensContent,
      apiContractsMarkdown: project.apiContractsContent,
      tasksMarkdown: project.tasksContent,
    });
    const crossGaps = formatCrossArtifactTraceGaps(crossTrace, 16);

    const inventory = resolveDomainInventory({
      persisted: stage?.domainInventory as DomainInventory | null | undefined,
      brdMarkdown: stage?.brdContent,
      dbgaMarkdown: project.dbgaContent,
      mddMarkdown: mdd,
    });

    const cardinality = checkModelCardinalityAlignment({
      mddMarkdown: mdd,
      inventory,
      tasksMarkdown: project.tasksContent,
    });
    const cardinalityGaps = formatModelCardinalityGaps(cardinality);

    const invConf = collectDomainInventoryConformanceGaps({
      brdMarkdown: stage?.brdContent,
      dbgaMarkdown: project.dbgaContent,
      mddMarkdown: mdd,
      inventory,
    });
    const invConfGaps = formatDomainInventoryConformanceGaps(invConf, 10);

    const entityTraceGaps = formatEntityApiTraceGaps(
      buildEntityApiTraceReport({
        mddMarkdown: mdd,
        inventory,
        apiContractsMarkdown: project.apiContractsContent,
      }),
      10,
    );

    const externalGaps = collectExternalIntegrationContractGaps({
      dbgaMarkdown: project.dbgaContent,
      brdMarkdown: stage?.brdContent,
      mddMarkdown: mdd,
      apiContractsMarkdown: project.apiContractsContent,
      architectureMarkdown: project.architectureContent,
      infraMarkdown: project.infraContent,
    });

    const brdLogGaps = stage?.brdContent?.trim()
      ? [
          ...checkBrdDecisionLogClosure(stage.brdContent).blockers,
          ...checkBrdDecisionLogClosure(stage.brdContent).warnings,
        ]
      : [];

    const allGaps = [
      ...precisionGaps,
      ...taskGaps,
      ...crossGaps,
      ...cardinalityGaps,
      ...invConfGaps,
      ...entityTraceGaps,
      ...externalGaps,
      ...brdLogGaps,
    ];
    if (allGaps.length === 0) return false;
    if (signal?.aborted) throw new Error("Cancelado por el usuario");

    const feedback = formatPrecisionGapsFeedback(allGaps);
    const flags = precisionGapsForPostPassRetry(precisionGaps);
    if (taskGaps.length > 0 || crossGaps.length > 0 || cardinalityGaps.length > 0) {
      flags.retryTasks = true;
    }
    if (invConfGaps.length > 0 || entityTraceGaps.length > 0 || externalGaps.length > 0) {
      flags.retryApiContracts = true;
      flags.retryArchitecture = true;
    }

    this.logger.warn(
      `[Cascade] Post-pase W4: ${allGaps.length} gap(s) (precision=${precisionGaps.length}, taskAccuracy=${accuracy.tasks.score}) — retry dirigido`,
    );

    if (flags.retryLogicFlows) {
      if (circuitBreaker.consumeRetry(1)) {
        await this.projects
          .generateLogicFlows(projectId, feedback, signal)
          .catch((e) =>
            this.logger.warn(`[Cascade] W4 logic-flows retry: ${e instanceof Error ? e.message : e}`),
          );
      } else {
        this.logger.warn(`[Cascade] W4: Circuit breaker alcanzado antes de logic-flows retry`);
      }
      if (signal?.aborted) throw new Error("Cancelado por el usuario");
    }

    const upstreamRetries: Array<Promise<unknown>> = [];
    if (flags.retryArchitecture) {
      if (circuitBreaker.consumeRetry(1)) {
        upstreamRetries.push(
          this.projects.generateArchitecture(projectId, feedback, signal).catch((e) =>
            this.logger.warn(`[Cascade] W4 architecture retry: ${e instanceof Error ? e.message : e}`),
          ),
        );
      } else {
        this.logger.warn(`[Cascade] W4: Circuit breaker alcanzado antes de architecture retry`);
      }
    }
    if (flags.retryApiContracts && !skipDesignFirstApiLlm) {
      if (circuitBreaker.consumeRetry(1)) {
        upstreamRetries.push(
          this.projects.generateApiContracts(projectId, feedback, signal).catch((e) =>
            this.logger.warn(`[Cascade] W4 api-contracts retry: ${e instanceof Error ? e.message : e}`),
          ),
        );
      } else {
        this.logger.warn(`[Cascade] W4: Circuit breaker alcanzado antes de api-contracts retry`);
      }
    }

    if (upstreamRetries.length > 0) {
      await Promise.allSettled(upstreamRetries);
    }
    if (signal?.aborted) throw new Error("Cancelado por el usuario");

    if (flags.retryTasks) {
      if (circuitBreaker.consumeRetry(1)) {
        const refreshed = await this.projects.findOne(projectId);
        const refreshedStage = pickPrimaryStage(refreshed.stages ?? []);
        const docAcc = computeCascadeAccuracy({
          brdMarkdown: refreshedStage?.brdContent,
          dbgaMarkdown: refreshed.dbgaContent,
          mddMarkdown: buildConstitutionMarkdown(refreshed),
          tasksMarkdown: refreshed.tasksContent,
          logicFlowsMarkdown: refreshed.logicFlowsContent,
          apiContractsMarkdown: refreshed.apiContractsContent,
          uiScreensMarkdown: refreshed.uiScreensContent,
          userStoriesMarkdown: refreshed.userStoriesContent,
          useCasesMarkdown: refreshed.useCasesContent,
          specMarkdown: refreshed.specContent,
        }).doc;
        const relaxPreflight =
          docAcc.score < TASKS_PREFLIGHT_DOC_ACCURACY_BLOCK_THRESHOLD;
        await this.projects
          .generateTasks(projectId, feedback, { acknowledgeGaps: relaxPreflight, signal })
          .catch((e) =>
            this.logger.warn(`[Cascade] W4 tasks retry: ${e instanceof Error ? e.message : e}`),
          );
      } else {
        this.logger.warn(`[Cascade] W4: Circuit breaker alcanzado antes de tasks retry`);
      }
    }

    return true;
  }

  /** Alineación determinista API/Blueprint/Flujos al MDD (sin LLM). */
  private async runCascadeDeterministicConformancePass(projectId: string): Promise<void> {
    const project = await loadAccessibleProjectWithStages(this.prisma, projectId);
    // V2: Blueprint/API/Flujos/Infra no son entregables; parcharlos con relleno «completado
    // automáticamente» solo ensucia documentos que ni se usan ni se generan.
    if (project.specEngineVersion === "V2") return;
    const mdd = buildConstitutionMarkdown(project);
    if (!mdd.trim()) return;

    const stage = pickPrimaryStage(project.stages ?? []);
    const codebaseDoc =
      stage?.legacyChangeState != null &&
      typeof stage.legacyChangeState === "object" &&
      typeof (stage.legacyChangeState as { codebaseDoc?: unknown }).codebaseDoc === "string"
        ? ((stage.legacyChangeState as { codebaseDoc: string }).codebaseDoc ?? null)
        : null;

    const patches = buildDeterministicDeliverableConformancePatches(mdd, project, { codebaseDoc });
    if (Object.keys(patches).length === 0) return;

    this.logger.log(
      `[Cascade] Conformance determinista: ${Object.keys(patches).join(", ")}`,
    );
    await this.projects.update(projectId, patches);
  }

  /** Reintenta derivados cuando conformance heurístico falla tras la cascada (máx. 1 iteración, sujeto a circuit breaker). */
  private async runCascadeConformanceRetry(
    projectId: string,
    circuitBreaker: CascadeCircuitBreaker,
    signal?: AbortSignal,
  ): Promise<void> {
    const MAX_CONFORMANCE_ATTEMPTS = Math.max(
      1,
      parseInt(process.env.CASCADE_CONFORMANCE_MAX_ATTEMPTS ?? "1", 10) || 1,
    );
    for (let attempt = 0; attempt < MAX_CONFORMANCE_ATTEMPTS; attempt++) {
      if (signal?.aborted) throw new Error("Cancelado por el usuario");
      await this.runCascadeDeterministicConformancePass(projectId);

      const project = await this.projects.findOne(projectId);
      // V2: el contrato, la infra y el blueprint se compilan del SystemSpecGraph; los chequeos de
      // conformidad de V1 no aplican y su reintento regeneraría esos documentos con LLM.
      if (project.specEngineVersion === "V2") return;
      const skipDesignFirstApiLlm = project.projectType === "DESIGN_FIRST";
      const mdd = buildConstitutionMarkdown(project);
      if (!mdd.trim()) return;

      const apiCheck = checkApiVsMdd(mdd, project.apiContractsContent ?? null);
      const infraCheck = checkInfraVsMdd(mdd, project.infraContent ?? null);
      const bpCheck = checkBlueprintVsMdd(mdd, project.blueprintContent ?? null);
      const lfCheck = checkLogicFlowsVsMdd(mdd, project.logicFlowsContent ?? null);
      if (apiCheck.ok && infraCheck.ok && bpCheck.ok && lfCheck.ok) return;

      if (!circuitBreaker.canRetry()) {
        this.logger.warn(
          `[Cascade] Conformance retry: Circuit breaker agotado (${circuitBreaker.retriesUsed}/${circuitBreaker.maxRetries}), omitiendo retries LLM`,
        );
        return;
      }

      this.logger.warn(
        `[Cascade] Conformance retry ${attempt + 1}/${MAX_CONFORMANCE_ATTEMPTS} — API=${apiCheck.ok} BP=${bpCheck.ok} LF=${lfCheck.ok} Infra=${infraCheck.ok}`,
      );

      const retries: Promise<unknown>[] = [];
      if (
        !skipDesignFirstApiLlm &&
        !apiCheck.ok &&
        (project.apiContractsContent ?? "").trim().length >= 80
      ) {
        if (circuitBreaker.consumeRetry(1)) {
          retries.push(
            this.projects.generateApiContracts(projectId, buildApiRetryFeedback(apiCheck), signal).catch((e) =>
              this.logger.warn(`[Cascade] API conformance retry: ${e instanceof Error ? e.message : e}`),
            ),
          );
        }
      } else if (!skipDesignFirstApiLlm && !apiCheck.ok) {
        if (circuitBreaker.consumeRetry(1)) {
          retries.push(
            this.projects.generateApiContracts(projectId).catch((e) =>
              this.logger.warn(`[Cascade] API regen: ${e instanceof Error ? e.message : e}`),
            ),
          );
        }
      }
      if (!bpCheck.ok && (project.blueprintContent ?? "").trim().length >= 80) {
        if (circuitBreaker.consumeRetry(1)) {
          retries.push(
            this.projects.generateBlueprint(projectId, bpCheck.gaps.slice(0, 12).join("; ")).catch((e) =>
              this.logger.warn(`[Cascade] Blueprint conformance retry: ${e instanceof Error ? e.message : e}`),
            ),
          );
        }
      }
      const flowsContent = (project.logicFlowsContent ?? "").trim();
      const logicFlowsDeterministicBaseline =
        !isLogicFlowsInsufficientContent(flowsContent) &&
        /mapeo determinista|mapeo Ariadne business_logic/i.test(flowsContent);
      if (!lfCheck.ok && !logicFlowsDeterministicBaseline && !isLogicFlowsInsufficientContent(flowsContent)) {
        if (circuitBreaker.consumeRetry(1)) {
          retries.push(
            this.projects.generateLogicFlows(projectId, lfCheck.gaps.slice(0, 12).join("; ")).catch((e) =>
              this.logger.warn(`[Cascade] Flujos conformance retry: ${e instanceof Error ? e.message : e}`),
            ),
          );
        }
      } else if (!lfCheck.ok && isLogicFlowsInsufficientContent(flowsContent)) {
        this.logger.warn(
          "[Cascade] Flujos insuficientes (stub/changelog vacío) tras pass determinista — omitiendo retry LLM",
        );
      }
      if (!infraCheck.ok && (project.infraContent ?? "").trim().length > 80) {
        if (circuitBreaker.consumeRetry(1)) {
          const feedback = buildInfraConformanceGapFeedback(infraCheck.gaps);
          retries.push(
            this.projects.generateInfra(projectId, feedback, signal).catch((e) =>
              this.logger.warn(`[Cascade] Infra conformance retry: ${e instanceof Error ? e.message : e}`),
            ),
          );
        }
      }
      if (retries.length === 0) return;
      await Promise.allSettled(retries);
    }
  }

  /**
   * Ciclo verify → reparación/regen dirigida → verify bajo demanda (`Corregir auto/LLM`).
   * Sin tolerancia de 5 gaps (intenta cerrar todas las brechas auto/LLM y trazabilidad BRD→MDD).
   */
  async repairReadinessGaps(
    projectId: string,
    options?: { signal?: AbortSignal; acknowledgeGaps?: boolean },
  ) {
    const circuitBreaker = new CascadeCircuitBreaker(REPAIR_SDD_GAPS_MAX_RETRIES);
    const loop = await this.runCascadeConvergenceLoop(projectId, circuitBreaker, {
      signal: options?.signal,
      gapTolerance: 0,
      includeBrdTraceabilityRepair: true,
      acknowledgeGaps: options?.acknowledgeGaps,
    });
    if (options?.signal?.aborted) throw new Error("Cancelado por el usuario");
    await this.runCascadeDeterministicConformancePass(projectId);
    await this.syncSemaphoreAfterCascade(projectId);
    const project = await this.projects.findOne(projectId);
    const finalGaps = this.measureConvergenceGaps(project);
    const finalSet = new Set(finalGaps ?? []);
    // Comparación por clave estable: un gap agregado (p. ej. «falta en: A, B») que solo se corrige
    // en parte cambia de mensaje pero sigue pendiente, así que no cuenta como corregido.
    const finalKeys = new Set((finalGaps ?? []).map(stableGapKey));
    const fixed =
      finalGaps === null
        ? []
        : loop.initialGaps.filter((g) => !finalSet.has(g) && !finalKeys.has(stableGapKey(g)));
    const remaining = { auto: 0, llm: 0, human: 0 };
    for (const g of finalGaps ?? []) {
      remaining[classifyGap(g).kind]++;
    }
    const repair: RepairReadinessSummary = {
      fixed,
      remaining,
      errors: loop.errors,
      stoppedReason: loop.stoppedReason,
    };
    return { project, repair };
  }

  /**
   * Mide las brechas actuales con el mismo recolector del bucle de convergencia.
   * Devuelve `null` si no hay MDD medible (alta complejidad sin constitución).
   */
  private measureConvergenceGaps(
    project: Awaited<ReturnType<ProjectsService["findOne"]>>,
  ): string[] | null {
    const complexity = project.complexity ?? ComplexityLevel.HIGH;
    const stage = pickPrimaryStage(project.stages ?? []);
    const mdd = buildConstitutionMarkdown(project);
    const source = {
      ...project,
      brdContent: stage?.brdContent ?? null,
      dbgaContent: project.dbgaContent ?? null,
      domainInventory: stage?.domainInventory ?? null,
    };
    if (complexity === ComplexityLevel.LOW || complexity === ComplexityLevel.MEDIUM) {
      return collectLowMediumReadinessGaps(complexity, source);
    }
    if (!mdd.trim()) return null;
    return collectConformanceGaps(this.conformance, mdd, source);
  }

  private async runCascadeConvergenceLoop(
    projectId: string,
    circuitBreaker: CascadeCircuitBreaker,
    options?: {
      signal?: AbortSignal;
      gapTolerance?: number;
      includeBrdTraceabilityRepair?: boolean;
      acknowledgeGaps?: boolean;
    },
  ): Promise<ConvergenceLoopResult> {
    const errors: ConvergenceLoopError[] = [];
    let initialGaps: string[] = [];
    let regenSteps: string[] = [];
    let stoppedReason: ConvergenceStoppedReason = "max_iterations";
    const done = (): ConvergenceLoopResult => ({ initialGaps, regenSteps, errors, stoppedReason });
    const signal = options?.signal;
    const GAP_TOLERANCE = options?.gapTolerance ?? 5;
    const includeBrdTraceabilityRepair = options?.includeBrdTraceabilityRepair === true;
    const acknowledgeGaps = options?.acknowledgeGaps === true;
    const MAX_ITERATIONS = Math.max(
      1,
      parseInt(process.env.CASCADE_CONVERGENCE_MAX_ITERATIONS ?? "1", 10) || 1,
    );

    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
      if (signal?.aborted) throw new Error("Cancelado por el usuario");
      const project = await this.projects.findOne(projectId);
      const complexity = project.complexity ?? ComplexityLevel.HIGH;
      const stage = pickPrimaryStage(project.stages ?? []);
      const mdd = buildConstitutionMarkdown(project);

      const useLowMedium =
        complexity === ComplexityLevel.LOW || complexity === ComplexityLevel.MEDIUM;

      const measured = this.measureConvergenceGaps(project);
      if (measured === null) {
        stoppedReason = "no_mdd";
        return done();
      }
      const gaps: string[] = measured;
      if (iteration === 0) initialGaps = [...gaps];

      const brdTraceabilityGaps =
        !useLowMedium &&
        includeBrdTraceabilityRepair &&
        (stage?.brdContent ?? "").trim().length >= 200 &&
        mdd.trim().length > 0
          ? computeCrossDocumentConsistency({
              brdContent: stage?.brdContent ?? undefined,
              mddContent: mdd,
            }).gaps
          : [];

      if (gaps.length <= GAP_TOLERANCE && brdTraceabilityGaps.length === 0) {
        this.logger.log(
          `[Cascade] Convergence OK en iteración ${iteration + 1}/${MAX_ITERATIONS} (${gaps.length} gap(s) ≤ tolerancia ${GAP_TOLERANCE})`,
        );
        stoppedReason = "converged";
        return done();
      }

      const plan = buildConvergenceRetryPlan(gaps);
      const shouldAutoRepairMdd =
        !useLowMedium && (plan.autoRepairMdd || brdTraceabilityGaps.length > 0);
      const shouldSyncUiScreens = plan.deliverables.includes("ui_screens_sync");
      regenSteps = orderConvergenceDeliverables(
        [...new Set(plan.deliverables)].filter(
          (s) =>
            s !== "mdd_canonical" &&
            s !== "ui_screens_sync" &&
            s !== DELIVERABLE_DESIGN_SCREENS_RENDER_STEP,
        ),
      );

      if (!shouldAutoRepairMdd && !shouldSyncUiScreens && regenSteps.length === 0) {
        this.logger.debug(
          `[Cascade] Convergence detenida — ${gaps.length} gap(s) requieren HITL o sin plan`,
        );
        stoppedReason = "human_only";
        return done();
      }

      this.logger.warn(
        `[Cascade] Convergence iter ${iteration + 1}/${MAX_ITERATIONS}: ${gaps.length} gap(s), brdTrace=${brdTraceabilityGaps.length}, plan=${regenSteps.join(",") || (shouldAutoRepairMdd ? "mdd-repair" : "ui-screens")}`,
      );

      if (shouldAutoRepairMdd && stage?.id) {
        const inventory = resolveDomainInventory({
          persisted: stage?.domainInventory as DomainInventory | null | undefined,
          brdMarkdown: stage?.brdContent,
          dbgaMarkdown: project.dbgaContent,
          mddMarkdown: mdd,
        });
        const repaired = applyDeterministicMddRepairs(mdd, {
          brdMarkdown: stage.brdContent,
          dbgaMarkdown: project.dbgaContent,
          inventory,
          specMarkdown: project.specContent,
        });
        if (repaired.changed) {
          await this.prisma.stage.update({
            where: { id: stage.id },
            data: { mddContent: storeMddMarkdownForPersist(repaired.markdown) },
          });
        }
      }

      if (shouldSyncUiScreens) {
        if (signal?.aborted) throw new Error("Cancelado por el usuario");
        await this.syncUiScreens(projectId);
      }

      for (const step of regenSteps) {
        if (signal?.aborted) throw new Error("Cancelado por el usuario");
        if (!circuitBreaker.consumeRetry(1)) {
          this.logger.warn(
            `[Cascade] Convergence loop: Circuit breaker alcanzado (${circuitBreaker.retriesUsed}/${circuitBreaker.maxRetries}), omitiendo regeneración de ${step}`,
          );
          stoppedReason = "budget";
          return done();
        }
        const feedback =
          buildConvergenceFeedbackForDeliverable(gaps, step) || plan.feedback || undefined;
        await this.projects
          .generateDocument(step as DeliverableKind, projectId, {
            gapsFeedback: feedback,
            acknowledgeGaps,
            signal,
          })
          .catch((e) => {
            const message = e instanceof Error ? e.message : String(e);
            errors.push({ step, message });
            this.logger.warn(`[Cascade] Convergence regen ${step}: ${message}`);
          });
        await this.runCascadeDeterministicConformancePass(projectId);
      }
      if (signal?.aborted) throw new Error("Cancelado por el usuario");
    }
    return done();
  }
}
