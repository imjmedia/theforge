import {
  Inject,
  Injectable,
  BadRequestException,
  NotFoundException,
  UnprocessableEntityException,
  forwardRef,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import { getRequestUserId, getRequestUserRole } from "../../common/request-user.store.js";
import { isAdminOrAbove } from "../../common/roles.js";
import type { IOrchestratorProjectsPort } from "./projects-service.port.js";
import {
  type DeliverableKind,
  type CreateProjectDto,
  type UpdateProjectDto,
  type TasksPipelineProgress,
  exportPagToOpenApiSpec,
  exportPagToOpenApiYaml,
  DistributionNotEnabledError,
  EditionCycleError,
  projectSystemSpecForEdition,
  systemSpecGraphSchema,
  systemSpecGraphToPag,
  UnknownEditionError,
  validateDistributionStratification,
} from "@theforge/shared-types";

import { pickPrimaryStage } from "./stage-helpers.js";
import { loadAccessibleProjectWithStages } from "./project-access.util.js";
import { resolveProjectOpenApiPag } from "./stage-architecture-graph.util.js";
import { ProjectMddPersistService } from "./project-mdd-persist.service.js";
import { DeliverablesCascadeService } from "./deliverables-cascade.service.js";
import { ProjectStageService } from "./project-stage.service.js";
import { ProjectUxGuideService } from "./project-ux-guide.service.js";
import { ProjectDeliverableGeneratorsService } from "./project-deliverable-generators.service.js";
import { ProjectDeliverableGateService } from "./project-deliverable-gate.service.js";
import { StageSemaphoreSyncService } from "./stage-semaphore-sync.service.js";
import { ProjectConformanceService } from "./project-conformance.service.js";
import { ProjectBrdService } from "./project-brd.service.js";
import { ProjectUpdateService } from "./project-update.service.js";
import { ProjectComplexityService } from "./project-complexity.service.js";
import { ProjectPhase0Service } from "./project-phase0.service.js";
import { ProjectSddReconcileService } from "./project-sdd-reconcile.service.js";
import { ProjectLifecycleService } from "./project-lifecycle.service.js";
import { summarizePluginDataPresence, toApiProject } from "./project-api.util.js";
import { toApiProjectListItem } from "./project-list-item.util.js";
import { getActiveSpecEngineMigration } from "./spec-engine-migration.guard.js";

@Injectable()
export class ProjectsService implements IOrchestratorProjectsPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mddPersist: ProjectMddPersistService,
    @Inject(forwardRef(() => DeliverablesCascadeService))
    private readonly deliverablesCascade: DeliverablesCascadeService,
    private readonly projectStage: ProjectStageService,
    @Inject(forwardRef(() => ProjectUxGuideService))
    private readonly uxGuide: ProjectUxGuideService,
    @Inject(forwardRef(() => ProjectDeliverableGeneratorsService))
    private readonly deliverableGenerators: ProjectDeliverableGeneratorsService,
    private readonly deliverableGate: ProjectDeliverableGateService,
    private readonly stageSemaphoreSync: StageSemaphoreSyncService,
    private readonly projectConformance: ProjectConformanceService,
    private readonly projectBrd: ProjectBrdService,
    @Inject(forwardRef(() => ProjectUpdateService))
    private readonly projectUpdate: ProjectUpdateService,
    @Inject(forwardRef(() => ProjectComplexityService))
    private readonly projectComplexity: ProjectComplexityService,
    @Inject(forwardRef(() => ProjectPhase0Service))
    private readonly projectPhase0: ProjectPhase0Service,
    private readonly projectSddReconcile: ProjectSddReconcileService,
    private readonly projectLifecycle: ProjectLifecycleService,
  ) {}

  async listDocumentSnapshots(
    projectId: string,
    options?: { field?: string; limit?: number },
  ) {
    return this.projectUpdate.listDocumentSnapshots(projectId, options);
  }

  async restoreDocumentSnapshot(projectId: string, snapshotId: string) {
    return this.projectUpdate.restoreDocumentSnapshot(projectId, snapshotId);
  }

  async create(data: CreateProjectDto) {
    return this.projectLifecycle.create(data);
  }

  async cloneProject(sourceId: string, body: unknown) {
    return this.projectLifecycle.cloneProject(sourceId, body);
  }

  async findAll() {
    const userId = getRequestUserId();
    const rows = await this.prisma.project.findMany({
      where: {
        archivedAt: null,
        OR: [{ userId }, { visibility: "SHARED" }],
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        userId: true,
        name: true,
        visibility: true,
        approach: true,
        uxDesignSource: true,
        complexity: true,
        complexityPending: true,
        projectType: true,
        specEngineVersion: true,
        theforgeProjectId: true,
        hasUxTeam: true,
        linkedLegacyProjectId: true,
        linkedNewProjectId: true,
        groupId: true,
        group: { select: { name: true } },
        createdAt: true,
        stages: {
          orderBy: { ordinal: "asc" },
          select: {
            id: true,
            ordinal: true,
            key: true,
            name: true,
            workflowStatus: true,
            status: true,
            precisionScore: true,
            isLegacy: true,
            estimation: true,
          },
        },
      },
    });
    const favoriteProjectIds = await this.getUserFavoriteIds(userId);
    return rows.map((p) =>
      toApiProjectListItem(p as Parameters<typeof toApiProjectListItem>[0], favoriteProjectIds.has(p.id)),
    );
  }

  async getUserFavoriteIds(userId?: string): Promise<Set<string>> {
    const uid = userId ?? getRequestUserId();
    const favs = await this.prisma.favoriteProject.findMany({
      where: { userId: uid },
      select: { projectId: true },
    });
    return new Set(favs.map((f) => f.projectId));
  }

  async toggleFavorite(projectId: string) {
    const userId = getRequestUserId();
    await loadAccessibleProjectWithStages(this.prisma, projectId);
    const existing = await this.prisma.favoriteProject.findUnique({
      where: { userId_projectId: { userId, projectId } },
    });
    if (existing) {
      await this.prisma.favoriteProject.delete({ where: { id: existing.id } });
      return { favorited: false };
    }
    await this.prisma.favoriteProject.create({
      data: { userId, projectId },
    });
    return { favorited: true };
  }

  async findOne(id: string, options?: { forHttpClient?: boolean }) {
    const project = await loadAccessibleProjectWithStages(this.prisma, id);
    const userId = getRequestUserId();
    const fav = await this.prisma.favoriteProject.findUnique({
      where: { userId_projectId: { userId, projectId: id } },
    });
    const apiProject = toApiProject(project, { isOwner: project.userId === userId });
    // La UI se bloquea mientras hay una migración de motor PENDING/RUNNING.
    const activeSpecEngineMigration = await getActiveSpecEngineMigration(this.prisma, id);
    return {
      ...apiProject,
      activeSpecEngineMigration,
      ...(options?.forHttpClient
        ? { pluginData: summarizePluginDataPresence(project.pluginData) }
        : {}),
      isFavorite: fav !== null,
    };
  }

  /**
   * Actualiza un proyecto.
   * @param id - Id del proyecto.
   * @param data - Campos a actualizar.
   * @param opts - Opciones: `forceRestampDeliverables` fuerza el re-estampado (cabecera `updated`) de los
   *   entregables aunque su cuerpo no haya cambiado.
   */
  async update(id: string, data: UpdateProjectDto, opts?: { forceRestampDeliverables?: boolean }) {
    return this.projectUpdate.update(id, data, opts);
  }

  async clearMddDependentDeliverables(
    projectId: string,
    options?: { stageId?: string },
  ) {
    return this.projectUpdate.clearMddDependentDeliverables(projectId, options);
  }

  async remove(id: string) {
    const project = await loadAccessibleProjectWithStages(this.prisma, id);
    const userId = getRequestUserId();
    const isOwner = project.userId === userId;
    if (!isOwner && !isAdminOrAbove(getRequestUserRole())) {
      throw new NotFoundException("Project not found");
    }
    await this.prisma.architecturalPreference.deleteMany({ where: { projectId: id } });
    try {
      await this.prisma.project.delete({ where: { id } });
    } catch {
      throw new NotFoundException("Project not found");
    }
    return { deleted: id };
  }

  async activateStageExclusive(projectId: string, stageId: string): Promise<void> {
    return this.projectStage.activateStageExclusive(projectId, stageId);
  }

  async createStage(projectId: string, body: unknown) {
    return this.projectStage.createStage(projectId, body);
  }

  async listStages(projectId: string) {
    return this.projectStage.listStages(projectId);
  }

  async getStageDeliverables(projectId: string, stageId: string) {
    return this.projectStage.getStageDeliverables(projectId, stageId);
  }

  async patchStage(projectId: string, stageId: string, body: unknown) {
    return this.projectStage.patchStage(projectId, stageId, body);
  }

  async getStageDetail(projectId: string, stageId: string) {
    return this.projectStage.getStageDetail(projectId, stageId);
  }

  async transitionStage(projectId: string, stageId: string, body: unknown) {
    return this.projectStage.transitionStage(projectId, stageId, body);
  }

  async generateBenchmark(projectId: string, userIdea: string, urls?: string[]) {
    return this.projectComplexity.generateBenchmark(projectId, userIdea, urls);
  }

  async reassessComplexity(projectId: string, options?: { note?: string }) {
    return this.projectComplexity.reassessComplexity(projectId, options);
  }

  async confirmComplexityProposal(projectId: string) {
    return this.projectComplexity.confirmComplexityProposal(projectId);
  }

  tryConfirmComplexityFromChatMessage(projectId: string, message: string): Promise<{
    confirmed: boolean;
    rejected: boolean;
  }> {
    return this.projectComplexity.tryConfirmComplexityFromChatMessage(projectId, message);
  }

  async generateUxUiGuide(projectId: string, signal?: AbortSignal) {
    return this.uxGuide.generateUxUiGuide(projectId, signal);
  }

  async composeUxGuideFromDesignRef(projectId: string) {
    return this.uxGuide.composeUxGuideFromDesignRef(projectId);
  }

  async repairUxUiGuideYaml(projectId: string): Promise<string> {
    return this.uxGuide.repairUxUiGuideYaml(projectId);
  }

  async refreshStageSemaphoreFromProject(projectId: string, stageId?: string): Promise<void> {
    const sid =
      stageId?.trim() ||
      pickPrimaryStage(
        (await loadAccessibleProjectWithStages(this.prisma, projectId)).stages ?? [],
      )?.id;
    if (!sid) return;
    await this.stageSemaphoreSync.syncFromPersisted(projectId, sid, {
      reason: "refreshStageSemaphoreFromProject",
    });
  }

  async assertDeliverablesAllowed(
    projectId: string,
    options?: { acknowledgeGaps?: boolean },
  ): Promise<void> {
    return this.deliverableGate.assertDeliverablesAllowed(projectId, options);
  }

  async assertMddDeliveryGateForDeliverables(projectId: string): Promise<void> {
    return this.deliverableGate.assertMddDeliveryGateForDeliverables(projectId);
  }

  async auditDocuments(projectId: string, options?: { useLlm?: boolean }) {
    return this.projectConformance.auditDocuments(projectId, options);
  }

  async getConformance(projectId: string, options?: { useLlm?: boolean }) {
    return this.projectConformance.getConformance(projectId, options);
  }

  async verifyDeliverable(
    projectId: string,
    deliverable: "blueprint" | "api" | "infra" | "logicFlows",
  ): Promise<string> {
    return this.projectConformance.verifyDeliverable(projectId, deliverable);
  }

  async suggestBrdFromDbga(
    projectId: string,
    opts?: { stageId?: string | null },
  ): Promise<{ brdContent: string; stageId: string }> {
    return this.projectBrd.suggestBrdFromDbga(projectId, opts);
  }

  async generateDocument(
    kind: DeliverableKind,
    projectId: string,
    options?: { gapsFeedback?: string | null; acknowledgeGaps?: boolean; signal?: AbortSignal },
  ): Promise<void> {
    return this.deliverableGenerators.generateDocument(kind, projectId, options);
  }

  async generateAem(projectId: string, body: unknown) {
    return this.deliverableGenerators.generateAem(projectId, body);
  }

  async generateSpec(projectId: string, signal?: AbortSignal) {
    return this.deliverableGenerators.generateSpec(projectId, signal);
  }

  async clearAgentGovernanceContent(projectId: string) {
    return this.deliverableGenerators.clearAgentGovernanceContent(projectId);
  }

  async generateAgentGovernance(
    projectId: string,
    target?: string,
    options?: { forceRegenerate?: boolean; skipSddAutoReconcile?: boolean },
    signal?: AbortSignal,
  ) {
    return this.deliverableGenerators.generateAgentGovernance(projectId, target, options, signal);
  }

  async generateAgentGovernancePreview(
    projectId: string,
    target?: string,
    options?: { forceRegenerate?: boolean },
  ): Promise<{ content: string }> {
    return this.deliverableGenerators.generateAgentGovernancePreview(projectId, target, options);
  }

  async getAgentGovernanceForExport(projectId: string) {
    return this.deliverableGenerators.getAgentGovernanceForExport(projectId);
  }

  async generateTasks(
    projectId: string,
    gapsFeedback?: string | null,
    options?: {
      acknowledgeGaps?: boolean;
      onProgress?: (progress: TasksPipelineProgress) => void;
      signal?: AbortSignal;
    },
  ) {
    return this.deliverableGenerators.generateTasks(projectId, gapsFeedback, options);
  }

  async generateArchitecturePreview(projectId: string): Promise<{ content: string }> {
    return this.deliverableGenerators.generateArchitecturePreview(projectId);
  }

  async generateArchitecture(projectId: string, gapsFeedback?: string | null, signal?: AbortSignal) {
    return this.deliverableGenerators.generateArchitecture(projectId, gapsFeedback, signal);
  }

  async generateUseCasesPreview(projectId: string): Promise<{ content: string }> {
    return this.deliverableGenerators.generateUseCasesPreview(projectId);
  }

  async generateUseCases(projectId: string, signal?: AbortSignal) {
    return this.deliverableGenerators.generateUseCases(projectId, signal);
  }

  async generateUserStoriesPreview(projectId: string): Promise<{ content: string }> {
    return this.deliverableGenerators.generateUserStoriesPreview(projectId);
  }

  async generateUserStories(projectId: string, signal?: AbortSignal) {
    return this.deliverableGenerators.generateUserStories(projectId, signal);
  }

  async generateBlueprintPreview(projectId: string, gapsFeedback?: string | null): Promise<{ content: string }> {
    return this.deliverableGenerators.generateBlueprintPreview(projectId, gapsFeedback);
  }

  async generateBlueprint(projectId: string, gapsFeedback?: string | null, signal?: AbortSignal) {
    return this.deliverableGenerators.generateBlueprint(projectId, gapsFeedback, signal);
  }

  async generateApiContractsPreview(projectId: string, gapsFeedback?: string | null): Promise<{ content: string }> {
    return this.deliverableGenerators.generateApiContractsPreview(projectId, gapsFeedback);
  }

  async generateInfraPreview(projectId: string, gapsFeedback?: string | null): Promise<{ content: string }> {
    return this.deliverableGenerators.generateInfraPreview(projectId, gapsFeedback);
  }

  async generateApiContracts(projectId: string, gapsFeedback?: string | null, signal?: AbortSignal) {
    return this.deliverableGenerators.generateApiContracts(projectId, gapsFeedback, signal);
  }

  async renderDesignScreensFromSpec(projectId: string) {
    return this.deliverableGenerators.renderDesignScreensFromSpec(projectId);
  }

  async generateLogicFlows(projectId: string, gapsFeedback?: string | null, signal?: AbortSignal) {
    return this.deliverableGenerators.generateLogicFlows(projectId, gapsFeedback, signal);
  }

  async patchMddFromGapFeedback(
    projectId: string,
    stageId: string,
    gapsFeedback: string,
  ): Promise<void> {
    return this.deliverableGenerators.patchMddFromGapFeedback(projectId, stageId, gapsFeedback);
  }

  async generateInfra(projectId: string, gapsFeedback?: string | null, signal?: AbortSignal) {
    return this.deliverableGenerators.generateInfra(projectId, gapsFeedback, signal);
  }

  async generateDeliverablesCascade(
    projectId: string,
    onProgress?: (p: {
      step: string;
      completedSteps: string[];
      index: number;
      total: number;
    }) => void,
    options?: { acknowledgeGaps?: boolean; signal?: AbortSignal },
  ) {
    return this.deliverablesCascade.generateDeliverablesCascade(projectId, onProgress, options);
  }

  async generateDeliverablesDelta(
    projectId: string,
    onProgress?: (p: {
      step: string;
      completedSteps: string[];
      index: number;
      total: number;
    }) => void,
    options?: { acknowledgeGaps?: boolean; signal?: AbortSignal },
  ) {
    return this.deliverablesCascade.generateDeliverablesDelta(projectId, onProgress, options);
  }

  async repairReadinessGaps(
    projectId: string,
    options?: { signal?: AbortSignal; acknowledgeGaps?: boolean },
  ) {
    return this.deliverablesCascade.repairReadinessGaps(projectId, options);
  }

  async runPostRegenSddConflictSurfacing(projectId: string): Promise<void> {
    return this.projectSddReconcile.runPostRegenSddConflictSurfacing(projectId);
  }

  async runPostRegenSddAutoReconcile(projectId: string): Promise<void> {
    return this.projectSddReconcile.runPostRegenSddAutoReconcile(projectId);
  }

  async phase0DeepResearch(
    projectId: string,
    options: { userIdea?: string; urls?: string[]; includeBenchmark?: boolean },
  ) {
    return this.projectPhase0.phase0DeepResearch(projectId, options);
  }

  async persistMddFromBackgroundJob(
    projectId: string,
    rawMarkdown: string,
    options?: {
      stageId?: string;
      finalize?: boolean;
      lockedPatternIds?: readonly string[];
      fence?: number;
    },
  ): Promise<void> {
    return this.mddPersist.persistMddFromBackgroundJob(projectId, rawMarkdown, options);
  }

  /**
   * Reclama la etapa del hilo para el fence del lease (ADR 0004). Sin `stageId`, la etapa es la primaria (la misma que
   * elige la persistencia). Sin etapas (o proyecto inexistente) lanza `BadRequestException`. Si la etapa tiene un
   * fence mayor, lanza `MddWriteFencedError`.
   */
  async claimMddWriteFence(projectId: string, stageId: string | null, fence: number): Promise<void> {
    let targetId = stageId?.trim() || undefined;
    if (!targetId) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId.trim() },
        include: { stages: { orderBy: { ordinal: "asc" } } },
      });
      targetId = pickPrimaryStage(project?.stages ?? [])?.id;
      if (!targetId) {
        throw new BadRequestException("El proyecto no tiene etapas; no se puede reclamar el fence del MDD");
      }
    }
    await this.mddPersist.claimMddWriteFence(targetId, fence);
  }

  private resolveOpenApiPagForEdition(
    stages: Parameters<typeof resolveProjectOpenApiPag>[0],
    editionRaw?: string,
  ) {
    const edition = editionRaw?.trim();
    if (!edition) {
      return resolveProjectOpenApiPag(stages);
    }
    const primary = pickPrimaryStage(stages ?? []);
    const parsed = primary?.systemSpecGraph ? systemSpecGraphSchema.safeParse(primary.systemSpecGraph) : null;
    if (!parsed?.success) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NO_SYSTEM_SPEC_GRAPH",
        message: "La etapa activa no tiene un systemSpecGraph válido para filtrar OpenAPI por edición.",
      });
    }
    if (!parsed.data.distribution?.enabled) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "DISTRIBUTION_NOT_ENABLED",
        message: "La compilación por ediciones no está habilitada en este proyecto.",
      });
    }
    const strat = validateDistributionStratification(parsed.data);
    if (!strat.ok) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "DISTRIBUTION_STRATIFICATION_INVALID",
        message: `Errores de estratificación entre ediciones: ${strat.errors.slice(0, 3).join("; ")}`,
        errors: strat.errors,
      });
    }
    try {
      const projected = projectSystemSpecForEdition(parsed.data, edition);
      return systemSpecGraphToPag(projected.spec);
    } catch (err) {
      if (err instanceof UnknownEditionError) {
        throw new BadRequestException({
          statusCode: 400,
          code: err.code,
          message: err.message,
          availableEditions: err.availableEditions,
        });
      }
      if (err instanceof DistributionNotEnabledError || err instanceof EditionCycleError) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: err.code,
          message: err.message,
        });
      }
      throw err;
    }
  }

  async getOpenApiSpec(projectId: string, edition?: string): Promise<Record<string, any>> {
    const project = await loadAccessibleProjectWithStages(this.prisma, projectId);
    const pag = this.resolveOpenApiPagForEdition(project.stages ?? [], edition);

    if (!pag) {
      throw new NotFoundException(
        "No se encontró un Project Architecture Graph (PAG) estructurado en las etapas del proyecto. Ejecuta la generación de entregables o regenera contratos de API para generar la especificación OpenAPI 3.1.",
      );
    }

    return exportPagToOpenApiSpec(pag);
  }

  async getOpenApiYaml(projectId: string, edition?: string): Promise<string> {
    const project = await loadAccessibleProjectWithStages(this.prisma, projectId);
    const pag = this.resolveOpenApiPagForEdition(project.stages ?? [], edition);

    if (!pag) {
      throw new NotFoundException(
        "No se encontró un Project Architecture Graph (PAG) estructurado en las etapas del proyecto. Ejecuta la generación de entregables o regenera contratos de API para generar la especificación OpenAPI 3.1.",
      );
    }

    return exportPagToOpenApiYaml(pag);
  }
}

