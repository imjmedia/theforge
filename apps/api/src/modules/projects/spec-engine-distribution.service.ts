/**
 * @module spec-engine-distribution.service
 * Gestión determinista (0 LLM) de la configuración de distribución multi-edición y asignación
 * de etiquetas `edition` sobre `Stage.systemSpecGraph`.
 *
 * Invariantes:
 * - Valida Zod + estratificación (`validateSystemSpecGraph`) antes de persistir (422 fail-closed).
 * - Control optimista CAS por `Stage.updatedAt` (409 `STAGE_CONFLICT` ante escritura concurrente).
 * - Recompila MDD (§1–§7), SPEC.md y PAG determinísticamente en una transacción.
 * - Nunca escribe `Stage.status`/`precisionScore` directo: delega en `StageSemaphoreSyncService`.
 */
import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Prisma } from "@theforge/database";
import {
  applyNodeEditionPatch,
  compileSystemSpecBundle,
  summarizeSpecNodesForDistribution,
  systemSpecGraphSchema,
  systemSpecGraphToPag,
  updateSpecDistributionBodySchema,
  validateSystemSpecGraph,
  type DistributionNodesSummary,
  type SystemSpecDistribution,
} from "@theforge/shared-types";
import { PrismaService } from "../../prisma/prisma.service.js";
import { pickPrimaryStage } from "./stage-helpers.js";
import { StageSemaphoreSyncService } from "./stage-semaphore-sync.service.js";

export interface SpecEngineDistributionResponse {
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

@Injectable()
export class SpecEngineDistributionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly semaphoreSync: StageSemaphoreSyncService,
  ) {}

  private async loadV2Stage(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { stages: { orderBy: { ordinal: "asc" } } },
    });
    if (!project) throw new NotFoundException("Project not found");
    const stage = pickPrimaryStage(project.stages);
    if (!stage) throw new NotFoundException("Stage not found");
    if (project.specEngineVersion !== "V2") {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NOT_V2",
        message: "La compilación por ediciones requiere un proyecto con motor V2.",
      });
    }
    const parsed = stage.systemSpecGraph ? systemSpecGraphSchema.safeParse(stage.systemSpecGraph) : null;
    if (!parsed?.success) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NO_SYSTEM_SPEC_GRAPH",
        message: "La etapa activa no tiene un systemSpecGraph válido.",
      });
    }
    return { project, stage, spec: parsed.data };
  }

  /** Devuelve configuración de distribución, resumen de nodos y diagnóstico de estratificación. */
  async getDistribution(projectId: string): Promise<SpecEngineDistributionResponse> {
    const { stage, spec } = await this.loadV2Stage(projectId);
    const validation = validateSystemSpecGraph(spec);
    return {
      enabled: spec.distribution?.enabled === true,
      distribution: spec.distribution ?? null,
      nodesSummary: summarizeSpecNodesForDistribution(spec),
      validation,
      stageId: stage.id,
      stageUpdatedAt: stage.updatedAt.toISOString(),
    };
  }

  /**
   * Actualiza `distribution` y/o `nodeEditions` de forma determinista con CAS y recompilación inmediata.
   */
  async updateDistribution(
    projectId: string,
    rawBody: unknown,
  ): Promise<SpecEngineDistributionResponse> {
    const parsedBody = updateSpecDistributionBodySchema.safeParse(rawBody ?? {});
    if (!parsedBody.success) {
      throw new BadRequestException({
        statusCode: 400,
        code: "INVALID_DISTRIBUTION_PAYLOAD",
        message: "Payload de distribución inválido.",
        issues: parsedBody.error.issues,
      });
    }
    const body = parsedBody.data;
    const { stage, spec } = await this.loadV2Stage(projectId);

    if (body.expectedUpdatedAt) {
      const expected = new Date(body.expectedUpdatedAt).getTime();
      const actual = stage.updatedAt.getTime();
      if (Number.isNaN(expected) || expected !== actual) {
        throw new ConflictException({
          statusCode: 409,
          code: "STAGE_CONFLICT",
          message: "La etapa fue modificada por otra operación. Recarga antes de guardar.",
          currentUpdatedAt: stage.updatedAt.toISOString(),
        });
      }
    }

    const patchedRaw = applyNodeEditionPatch(spec, {
      distribution: body.distribution,
      nodeEditions: body.nodeEditions,
    });
    const parsedNext = systemSpecGraphSchema.safeParse(patchedRaw);
    if (!parsedNext.success) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "INVALID_SYSTEM_SPEC_GRAPH",
        message: "El grafo resultante no cumple el esquema SystemSpecGraph.",
        issues: parsedNext.error.issues,
      });
    }

    const nextSpec = parsedNext.data;
    const validation = validateSystemSpecGraph(nextSpec);
    if (!validation.ok) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "DISTRIBUTION_STRATIFICATION_INVALID",
        message: `No se pudo guardar: ${validation.errors[0]}`,
        errors: validation.errors,
        warnings: validation.warnings,
      });
    }

    const bundle = compileSystemSpecBundle(nextSpec);
    const pag = systemSpecGraphToPag(nextSpec);
    const hash = createHash("sha256")
      .update(
        JSON.stringify({
          edition: null,
          mode: null,
          files: bundle.files.map((f) => [f.path, f.content]),
        }),
      )
      .digest("hex");

    const updatedStage = await this.prisma.$transaction(async (tx) => {
      const cas = await tx.stage.updateMany({
        where: { id: stage.id, updatedAt: stage.updatedAt },
        data: {
          systemSpecGraph: nextSpec as unknown as Prisma.InputJsonValue,
          architectureGraph: pag as unknown as Prisma.InputJsonValue,
          mddContent: bundle.mdd7Sections,
          specContent: bundle.specMd,
        },
      });
      if (cas.count === 0) {
        throw new ConflictException({
          statusCode: 409,
          code: "STAGE_CONFLICT",
          message: "La etapa cambió durante el guardado. Reintenta.",
        });
      }
      return tx.stage.findUnique({
        where: { id: stage.id },
        select: { id: true, updatedAt: true },
      });
    });

    await this.semaphoreSync.syncFromPersisted(projectId, stage.id, {
      reason: "spec-engine-distribution",
      content: bundle.mdd7Sections,
    });

    const refreshed = await this.prisma.stage.findUnique({
      where: { id: stage.id },
      select: { updatedAt: true },
    });

    return {
      enabled: nextSpec.distribution?.enabled === true,
      distribution: nextSpec.distribution ?? null,
      nodesSummary: summarizeSpecNodesForDistribution(nextSpec),
      validation,
      stageId: stage.id,
      stageUpdatedAt: (refreshed?.updatedAt ?? updatedStage?.updatedAt ?? new Date()).toISOString(),
      hash,
    };
  }
}
