import { Module, forwardRef } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module.js";
import { AiModule } from "../ai/ai.module.js";
import { ProjectsModule } from "../projects/projects.module.js";
import { TheForgeModule } from "../theforge/theforge.module.js";
import { AgentSupervisorModule } from "../agent-supervisor/agent-supervisor.module.js";
import { LegacyFlowModule } from "../legacy-flow/legacy-flow.module.js";
import { AiAnalysisController } from "./ai-analysis.controller.js";
import { AiAnalysisService } from "./ai-analysis.service.js";
import { CheckpointerService } from "./checkpoint/checkpointer.service.js";
import { NodeCacheService } from "./checkpoint/node-cache.service.js";
import { ThreadRunLockService } from "./checkpoint/thread-run-lock.service.js";
import { EstimationModule } from "./estimation/estimation.module.js";
import { EstimationRatesResearchController } from "./estimation/estimation-rates-research.controller.js";
import { EstimationRatesResearchService } from "./estimation/estimation-rates-research.service.js";
import { MddManualAuditService } from "./mdd/mdd-manual-audit.service.js";
import { MddJobEventsService } from "./mdd/mdd-job-events.service.js";
import { MddQueueService } from "./mdd/mdd-queue.service.js";
import { MddUpstreamSyncService } from "./mdd/mdd-upstream-sync.service.js";
import { MddEvalController } from "./eval/mdd-eval.controller.js";
import { MddEvalArtifactStore } from "./eval/mdd-eval-artifact-store.js";
import { MddEvalQueueService } from "./eval/mdd-eval-queue.service.js";
import { MddEvalService } from "./eval/mdd-eval.service.js";
import { TraceabilitySuggestService } from "./traceability/traceability-suggest.service.js";
import { TokenUsageService } from "./token-usage/token-usage.service.js";
import { SpecMigrationService } from "./spec-migration/spec-migration.service.js";
import { Phase0Module } from "./phase0/phase0.module.js";
import { UiMcpModule } from "../ui-mcp/ui-mcp.module.js";
import { MddCoherenceModule } from "../engine/mdd-coherence/mdd-coherence.module.js";

@Module({
  imports: [
    PrismaModule,
    AiModule,
    forwardRef(() => ProjectsModule),
    forwardRef(() => LegacyFlowModule),
    TheForgeModule,
    AgentSupervisorModule,
    MddCoherenceModule,
    Phase0Module,
    UiMcpModule,
    EstimationModule,
  ],
  controllers: [AiAnalysisController, MddEvalController, EstimationRatesResearchController],
  providers: [
    EstimationRatesResearchService,
    NodeCacheService,
    CheckpointerService,
    ThreadRunLockService,
    AiAnalysisService,
    MddManualAuditService,
    MddJobEventsService,
    MddQueueService,
    MddUpstreamSyncService,
    MddEvalArtifactStore,
    MddEvalQueueService,
    MddEvalService,
    TraceabilitySuggestService,
    TokenUsageService,
    SpecMigrationService,
  ],
  exports: [
    AiAnalysisService,
    EstimationModule,
    MddCoherenceModule,
    Phase0Module,
    MddManualAuditService,
    MddQueueService,
    MddUpstreamSyncService,
    TraceabilitySuggestService,
    TokenUsageService,
    SpecMigrationService,
  ],
})
export class AiAnalysisModule { }
