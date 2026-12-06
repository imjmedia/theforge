/**
 * @module spec-engine-distribution.service
 * Gestión determinista (0 LLM) de la configuración de distribución multi-edición y asignación
 * de etiquetas `edition` sobre `Stage.systemSpecGraph`, más soporte pre-MDD (Paso 0) en
 * `Stage.shortTermContext.distributionDraft` y sugerencia asistida por IA (HITL).
 *
 * Invariantes:
 * - Pre-MDD (`hasGraph === false`): valida jerarquía DAG y persiste `distributionDraft` en `shortTermContext` con CAS.
 * - Post-MDD (`hasGraph === true`): valida Zod + estratificación (`validateSystemSpecGraph`) antes de persistir (422 fail-closed),
 *   recompila MDD (§1–§7), SPEC.md y PAG determinísticamente en una transacción y delega el semáforo en `StageSemaphoreSyncService`.
 * - `suggestDistribution`: solo propone (HITL, no escribe en BD).
 */
import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Prisma } from "@theforge/database";
import {
  applyNodeEditionPatch,
  compileSystemSpecBundle,
  createDistributionFromPreset,
  EditionCycleError,
  emptyDistributionNodesSummary,
  extractDistributionDraftFromShortTermContext,
  resolveEditionClosure,
  suggestSpecDistributionBodySchema,
  summarizeSpecNodesForDistribution,
  systemSpecDistributionSchema,
  systemSpecGraphSchema,
  systemSpecGraphToPag,
  updateSpecDistributionBodySchema,
  validateSystemSpecGraph,
  type DistributionNodesSummary,
  type SystemSpecDistribution,
} from "@theforge/shared-types";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AiService } from "../ai/ai.service.js";
import { normalizeEditionSlug } from "../ai-analysis/utils/system-spec-normalize.util.js";
import { pickPrimaryStage } from "./stage-helpers.js";
import { StageSemaphoreSyncService } from "./stage-semaphore-sync.service.js";

export interface SpecEngineDistributionResponse {
  /** `true` si la etapa ya tiene un `SystemSpecGraph` compilado; `false` en modo borrador Paso 0 (pre-MDD). */
  hasGraph: boolean;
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

export interface SuggestSpecDistributionResponse {
  suggested: SystemSpecDistribution;
  rationale: string;
}

/** Valida jerarquía DAG y ediciones de un borrador pre-MDD (sin exigir aún `spec.services`). */
function validatePreMddDistribution(dist: SystemSpecDistribution | null | undefined): {
  ok: boolean;
  errors: string[];
  warnings: string[];
} {
  if (!dist || !dist.enabled) return { ok: true, errors: [], warnings: [] };
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  for (const ed of dist.editions) {
    if (ids.has(ed.id)) errors.push(`Distribución: ID de edición duplicado "${ed.id}".`);
    ids.add(ed.id);
    if (!ed.scopeCriteria?.trim()) {
      warnings.push(
        `Edición "${ed.id}": define "Qué entra en esta edición" (scopeCriteria) para guiar al Arquitecto V2.`,
      );
    }
  }
  if (!ids.has(dist.defaultEdition)) {
    errors.push(`Distribución: defaultEdition "${dist.defaultEdition}" no existe en editions.`);
  }
  for (const ed of dist.editions) {
    for (const parent of ed.extends) {
      if (!ids.has(parent)) errors.push(`Edición "${ed.id}" extiende edición inexistente "${parent}".`);
    }
  }
  if (errors.length === 0) {
    for (const ed of dist.editions) {
      try {
        resolveEditionClosure(dist, ed.id);
      } catch (err) {
        errors.push(err instanceof EditionCycleError ? err.message : String(err));
      }
    }
  }
  const xpIds = new Set<string>();
  for (const xp of dist.extensionPoints) {
    if (xpIds.has(xp.id)) errors.push(`Distribución: ID de extensionPoint duplicado "${xp.id}".`);
    xpIds.add(xp.id);
    for (const allowed of xp.allowedEditions) {
      if (!ids.has(allowed)) {
        errors.push(`ExtensionPoint "${xp.id}" declara allowedEdition desconocida "${allowed}".`);
      }
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function sanitizeSuggestedDistribution(raw: Record<string, unknown>): SystemSpecDistribution | null {
  const candidate =
    raw.distribution && typeof raw.distribution === "object"
      ? structuredClone(raw.distribution as Record<string, unknown>)
      : structuredClone(raw);

  if (typeof candidate.defaultEdition === "string") {
    const slug = normalizeEditionSlug(candidate.defaultEdition);
    if (slug) candidate.defaultEdition = slug;
  }
  if (Array.isArray(candidate.editions)) {
    for (const ed of candidate.editions) {
      if (!ed || typeof ed !== "object") continue;
      const rec = ed as Record<string, unknown>;
      if (typeof rec.id === "string") {
        const slug = normalizeEditionSlug(rec.id);
        if (slug) rec.id = slug;
      }
      if (Array.isArray(rec.extends)) {
        rec.extends = rec.extends.map(normalizeEditionSlug).filter((s): s is string => !!s);
      }
    }
  }
  if (Array.isArray(candidate.extensionPoints)) {
    for (const xp of candidate.extensionPoints) {
      if (!xp || typeof xp !== "object") continue;
      const rec = xp as Record<string, unknown>;
      if (Array.isArray(rec.allowedEditions)) {
        rec.allowedEditions = rec.allowedEditions
          .map(normalizeEditionSlug)
          .filter((s): s is string => !!s);
      }
    }
  }
  candidate.enabled = true;
  const parsed = systemSpecDistributionSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

@Injectable()
export class SpecEngineDistributionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly semaphoreSync: StageSemaphoreSyncService,
    @Optional() private readonly ai?: AiService,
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
    return {
      project,
      stage,
      spec: parsed?.success ? parsed.data : null,
    };
  }

  /** Devuelve configuración de distribución (post-MDD o borrador Paso 0), resumen de nodos y diagnóstico. */
  async getDistribution(projectId: string): Promise<SpecEngineDistributionResponse> {
    const { stage, spec } = await this.loadV2Stage(projectId);
    if (!spec) {
      const draft = extractDistributionDraftFromShortTermContext(stage.shortTermContext);
      const validation = validatePreMddDistribution(draft);
      return {
        hasGraph: false,
        enabled: draft?.enabled === true,
        distribution: draft,
        nodesSummary: emptyDistributionNodesSummary(),
        validation,
        stageId: stage.id,
        stageUpdatedAt: stage.updatedAt.toISOString(),
      };
    }

    const validation = validateSystemSpecGraph(spec);
    return {
      hasGraph: true,
      enabled: spec.distribution?.enabled === true,
      distribution: spec.distribution ?? null,
      nodesSummary: summarizeSpecNodesForDistribution(spec),
      validation,
      stageId: stage.id,
      stageUpdatedAt: stage.updatedAt.toISOString(),
    };
  }

  /**
   * Actualiza `distribution` y/o `nodeEditions` con CAS.
   * - Pre-MDD (`hasGraph === false`): guarda `distributionDraft` en `Stage.shortTermContext`.
   * - Post-MDD (`hasGraph === true`): actualiza `Stage.systemSpecGraph`, recompila MDD/SPEC/PAG y sincroniza semáforo.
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

    // Modo pre-MDD (Paso 0 / antes de generar MDD)
    if (!spec) {
      const nextDraft =
        body.distribution === undefined
          ? extractDistributionDraftFromShortTermContext(stage.shortTermContext)
          : body.distribution;
      const validation = validatePreMddDistribution(nextDraft);
      if (!validation.ok) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: "DISTRIBUTION_STRATIFICATION_INVALID",
          message: `No se pudo guardar el borrador de ediciones: ${validation.errors[0]}`,
          errors: validation.errors,
          warnings: validation.warnings,
        });
      }

      const prevContext =
        stage.shortTermContext && typeof stage.shortTermContext === "object" && !Array.isArray(stage.shortTermContext)
          ? { ...(stage.shortTermContext as Record<string, unknown>) }
          : {};
      if (nextDraft === null) {
        delete prevContext.distributionDraft;
      } else {
        prevContext.distributionDraft = nextDraft;
      }

      const cas = await this.prisma.stage.updateMany({
        where: { id: stage.id, updatedAt: stage.updatedAt },
        data: {
          shortTermContext: prevContext as Prisma.InputJsonValue,
        },
      });
      if (cas.count === 0) {
        throw new ConflictException({
          statusCode: 409,
          code: "STAGE_CONFLICT",
          message: "La etapa cambió durante el guardado. Reintenta.",
        });
      }
      const refreshed = await this.prisma.stage.findUnique({
        where: { id: stage.id },
        select: { updatedAt: true },
      });

      return {
        hasGraph: false,
        enabled: nextDraft?.enabled === true,
        distribution: nextDraft,
        nodesSummary: emptyDistributionNodesSummary(),
        validation,
        stageId: stage.id,
        stageUpdatedAt: (refreshed?.updatedAt ?? new Date()).toISOString(),
      };
    }

    // Modo post-MDD (con SystemSpecGraph)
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
      hasGraph: true,
      enabled: nextSpec.distribution?.enabled === true,
      distribution: nextSpec.distribution ?? null,
      nodesSummary: summarizeSpecNodesForDistribution(nextSpec),
      validation,
      stageId: stage.id,
      stageUpdatedAt: (refreshed?.updatedAt ?? updatedStage?.updatedAt ?? new Date()).toISOString(),
      hash,
    };
  }

  /**
   * Propone con IA una frontera de ediciones (`scopeCriteria` + `extensionPoints`) a partir de
   * Paso 0 (DBGA / Benchmark), BRD y (si existe) los módulos del `SystemSpecGraph`.
   * Solo lectura / HITL: no persiste hasta que el usuario confirme en `PATCH :id/spec-engine/distribution`.
   */
  async suggestDistribution(
    projectId: string,
    rawBody?: unknown,
  ): Promise<SuggestSpecDistributionResponse> {
    if (!this.ai) {
      throw new UnprocessableEntityException("Servicio de IA no disponible para sugerir ediciones.");
    }
    const parsedBody = suggestSpecDistributionBodySchema.safeParse(rawBody ?? {});
    if (!parsedBody.success) {
      throw new BadRequestException({
        statusCode: 400,
        code: "INVALID_SUGGEST_DISTRIBUTION_PAYLOAD",
        message: "Parámetros inválidos para sugerir ediciones.",
        issues: parsedBody.error.issues,
      });
    }

    const { project, stage, spec } = await this.loadV2Stage(projectId);
    const dbga = String(project.dbgaContent ?? "").trim();
    const phase0 = String(project.phase0SummaryContent ?? "").trim();
    const brd = String(stage.brdContent ?? "").trim();
    const sourceText = [
      phase0 ? `## Fase 0\n${phase0.slice(0, 6000)}` : "",
      dbga ? `## Benchmark / DBGA\n${dbga.slice(0, 8000)}` : "",
      brd ? `## BRD\n${brd.slice(0, 6000)}` : "",
      spec
        ? `## Módulos y entidades actuales\nMódulos: ${spec.services.map((s) => s.name).join(", ") || "—"}\nEntidades: ${spec.entities.map((e) => e.name).join(", ") || "—"}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    if (!sourceText.trim()) {
      throw new BadRequestException(
        "Se requiere contenido en Paso 0 (Fase 0 / Benchmark) o BRD para sugerir una división de ediciones.",
      );
    }

    const preset = parsedBody.data.preset ?? "open-core";
    const template = createDistributionFromPreset(preset);
    const extraInstructions = parsedBody.data.instructions?.trim();

    const systemPrompt = [
      "Eres un arquitecto de líneas de producto (Product Line Engineering / Open Core).",
      "Analiza el documento del proyecto y propón una separación clara y realista entre el núcleo base y las ediciones superiores.",
      "Responde ÚNICAMENTE con un objeto JSON válido con la forma:",
      '{"rationale":"explicación breve en español","distribution":{"enabled":true,"defaultEdition":"oss-core","editions":[{"id":"oss-core","name":"...","license":"Apache-2.0","extends":[],"description":"...","scopeCriteria":"lista concreta de capacidades de este proyecto que van aquí","repoHint":"..."}],"extensionPoints":[{"id":"ext-...","name":"...Port","hostService":"...","kind":"port_interface|plugin_hook|event_topic|middleware|ui_slot","contract":"contrato breve","allowedEditions":["commercial"]}]}}',
      "Reglas:",
      "- Usa IDs en kebab-case minúscula (^[a-z][a-z0-9-]{0,39}$).",
      "- `scopeCriteria` debe nombrar capacidades CONCRETAS del proyecto analizado (no texto genérico).",
      "- Si el proyecto ya declara módulos en 'Módulos y entidades actuales', usa nombres de módulos existentes en `hostService`.",
      "- Respeta estratificación estricta: la edición base debe ser útil por sí sola y nunca depender de capacidades comerciales.",
    ].join("\n");

    const userPrompt = [
      `Proyecto: ${project.name}`,
      `Preset base preferido: ${preset} (${JSON.stringify(template.editions.map((e) => ({ id: e.id, license: e.license, extends: e.extends })))})`,
      extraInstructions ? `Instrucciones adicionales del usuario: ${extraInstructions}` : "",
      "",
      sourceText,
    ]
      .filter(Boolean)
      .join("\n");

    const raw = await this.ai.generateResponse(userPrompt, [], { systemPrompt });
    const extracted = extractFirstJsonObject(raw ?? "");
    const suggested = extracted ? sanitizeSuggestedDistribution(extracted) : null;
    if (!suggested) {
      throw new UnprocessableEntityException(
        "El modelo no devolvió una propuesta JSON válida de ediciones. Reintenta o usa un preset manual.",
      );
    }

    const validation = validatePreMddDistribution(suggested);
    if (!validation.ok) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "INVALID_SUGGESTED_DISTRIBUTION",
        message: `La propuesta generada tiene inconsistencias: ${validation.errors[0]}`,
        errors: validation.errors,
      });
    }

    const rationale =
      typeof extracted?.rationale === "string" && extracted.rationale.trim()
        ? extracted.rationale.trim()
        : "Propuesta generada a partir del Paso 0 / BRD del proyecto.";

    return { suggested, rationale };
  }
}
