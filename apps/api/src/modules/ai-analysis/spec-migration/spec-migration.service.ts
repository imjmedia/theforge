/**
 * @module spec-migration.service
 * @fileoverview «Lift asistido» V1 → V2: construye un `SystemSpecGraph` válido a partir del PAG, el MDD y el BRD
 * de una etapa V1, sin escribir en BD (solo `TokenUsage` y trazas).
 *
 * Flujo (gates deterministas antes del LLM):
 * 1. Lee Project/Stage. Sin PAG válido se bloquea con `SpecMigrationBlockedError("PAG_MISSING")`: nunca se degrada
 *    a un lift 100 % LLM.
 * 2. `pagToSeedSpec` siembra entidades, endpoints, services y stack (congelados) más los ADRs de la memoria episódica.
 * 3. UNA llamada LLM estructurada pide solo scope, screens, invariants, security, infra y technicalMetadata.
 * 4. `mergeLockedSpec` descarta lo que el LLM intente cambiar de lo congelado y las referencias huérfanas.
 * 5. `validateSystemSpecGraph` y `compileSystemSpecBundle` producen el MDD §1–§7 y el SPEC.md.
 * 6. Un auditor de dominio informativo (opcional) agrega avisos; si falla o agota su presupuesto se ignora.
 *
 * Un aborto corta con `AbortError` sin reintento ni estado a medias (no hay escrituras que revertir).
 */
import { Injectable, Logger } from "@nestjs/common";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import {
  compileSystemSpecBundle,
  mergeLockedSpec,
  pagToSeedSpec,
  projectArchitectureGraphSchema,
  specLiftSchema,
  systemSpecGraphSchema,
  validateProjectArchitectureGraph,
  validateSystemSpecGraph,
  type ProjectArchitectureGraph,
  type SpecLift,
  type SystemSpecAdr,
  type SystemSpecGraph,
} from "@theforge/shared-types";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaService } from "../../../prisma/prisma.service.js";
import { AIFactory } from "../../ai/ai.factory.js";
import { resolveLlmMaxTokensForPurpose } from "../../ai/config/llm-config.js";
import { DOMAIN_AUDITOR_V2_PROMPT } from "../graph/mdd-graph-v2.js";
import { createDbgaLLMFromRuntime, MDD_V2_TEMPERATURE, resolveMddV2NodeMaxTokens } from "../llm/create-dbga-llm.js";
import { resolveMddRuntimeWithPreflight } from "../llm/mdd-llm-preflight.util.js";
import { runWithTokenUsageContext, withTokenUsageContextPatch } from "../token-usage/token-usage.context.js";
import type { InvokableLlm, InvokeWithRetryOptions } from "../utils/mdd-llm-retry.util.js";
import { extractLlmText } from "../utils/mdd-llm-retry.util.js";
import { defaultExtractJson, invokeLlmStructured, type InvokeLlmStructuredArgs } from "../utils/mdd-llm-structured.util.js";
import { createLlmAbortError } from "../utils/mdd-llm-stream-invoke.util.js";
import { resolveMddV2AuditorBudgetMs, resolveSpecMigrationLiftBudgetMs } from "../utils/mdd-llm-timeout.util.js";
import { normalizeSystemSpecDraft } from "../utils/system-spec-normalize.util.js";
import { zodToCompactJsonSchema } from "../utils/zod-json-schema.util.js";

/** Capacidad con la que se registran el uso de tokens y las trazas de este flujo. */
export const SPEC_MIGRATION_CAPABILITY = "spec-migration";
/** Tope de tokens de salida del lift (subconjunto del grafo; acotado además por el techo global del proveedor). */
export const SPEC_LIFT_MAX_TOKENS = 16_384;
/** Máximo de caracteres de MDD V1 que se envían completos; por encima se trocea por sección. */
export const SPEC_LIFT_MDD_MAX_CHARS = 60_000;
/** Máximo de caracteres del BRD enviados al lift. */
const BRD_MAX_CHARS = 20_000;
/** Máximo de caracteres del contexto de solo lectura (entidades/endpoints/services/stack). */
const READONLY_CONTEXT_MAX_CHARS = 30_000;
/** Máximo de ADRs de la memoria episódica que se siembran. */
const ADR_MAX_COUNT = 20;
/** Secciones del MDD V1 útiles para el lift (§3 y §4 ya están sembradas desde el PAG). */
const LIFT_SECTIONS = [1, 2, 5, 6, 7] as const;

/** Entrada pública de `SpecMigrationService.buildSpec`. */
export interface SpecMigrationBuildInput {
  projectId: string;
  stageId: string;
  signal?: AbortSignal;
}

/** Resultado público de `SpecMigrationService.buildSpec`. */
export interface SpecMigrationBuildResult {
  /** Spec validado con `validateSystemSpecGraph`. */
  spec: SystemSpecGraph;
  /** MDD §1–§7 compilado del spec. */
  mddContent: string;
  /** SPEC.md compilado del spec. */
  specContent: string;
  /** Descartes de la fusión (legibles), avisos de validación y hallazgos del auditor. */
  warnings: string[];
  /** Tokens consumidos por las llamadas LLM de la migración. */
  tokenUsage: { promptTokens: number; completionTokens: number };
}

/** Motivos por los que la migración no puede empezar. */
export type SpecMigrationBlockedCode = "PAG_MISSING" | "PROJECT_NOT_FOUND" | "STAGE_NOT_FOUND";

/** La migración no puede ejecutarse (precondición determinista no cumplida); no se llama al LLM. */
export class SpecMigrationBlockedError extends Error {
  constructor(
    public readonly code: SpecMigrationBlockedCode,
    detail?: string,
  ) {
    super(detail ? `Migración V2 bloqueada (${code}): ${detail}` : `Migración V2 bloqueada (${code}).`);
    this.name = "SpecMigrationBlockedError";
  }
}

/** El spec resultante no supera `validateSystemSpecGraph`. */
export class SpecMigrationInvalidError extends Error {
  constructor(public readonly errors: string[]) {
    super(`El SystemSpecGraph migrado no es válido: ${errors.slice(0, 5).join("; ")}`);
    this.name = "SpecMigrationInvalidError";
  }
}

/** La llamada LLM del lift falló (salida inválida tras la reparación, transporte o presupuesto agotado). */
export class SpecMigrationLiftError extends Error {
  constructor(
    public readonly reason: "transport" | "invalid" | "deadline",
    detail?: string,
  ) {
    super(`Lift asistido V1 → V2 fallido (${reason})${detail ? `: ${detail.slice(0, 300)}` : ""}.`);
    this.name = "SpecMigrationLiftError";
  }
}

const auditorOutputSchema = z.object({
  summary: z.string().default(""),
  gaps: z
    .array(
      z.object({
        severity: z.enum(["high", "medium", "low"]).default("medium"),
        area: z.string().default("business"),
        description: z.string(),
        refs: z.array(z.string()).default([]),
      }),
    )
    .default([]),
});
type AuditorOutput = z.infer<typeof auditorOutputSchema>;

function loadPrompt(filename: string, fallback: string): string {
  const candidates = [join(__dirname, "..", "prompts", "v2", filename)];
  for (const p of candidates) {
    if (existsSync(p)) {
      try {
        return readFileSync(p, "utf-8").trim();
      } catch {
        break;
      }
    }
  }
  return fallback;
}

/** Prompt de sistema del lift (`prompts/v2/spec-lift-v2.md`). */
export const SPEC_LIFT_V2_PROMPT = loadPrompt(
  "spec-lift-v2.md",
  "Extrae del MDD V1 solo scope, screens, invariants, security, infra y technicalMetadata. Entidades, endpoints, services y stack son de solo lectura. Solo JSON.",
);

/** Ejemplo mínimo válido del aporte del lift que se muestra al modelo junto al esquema. */
const SPEC_LIFT_EXAMPLE = {
  scope: { inScope: ["Gestión de clientes"], outOfScope: ["Facturación"], actors: [{ name: "admin", description: "Administra el sistema" }] },
  screens: [{ id: "customers-list", name: "Clientes", route: "/customers", authRequired: true, entities: ["Customer"], description: "Listado de clientes" }],
  invariants: [{ id: "inv-customer-email-unique", title: "Email único", rule: "El email del cliente es único", entities: ["Customer"] }],
  security: { rbacMatrix: [{ role: "admin", resource: "Customer", actions: ["manage"] }] },
};

/** Bloque de prompt con el JSON Schema del aporte del lift y un ejemplo. */
export function buildSpecLiftSchemaPrompt(): string {
  return [
    "## Esquema JSON requerido (solo estas claves)",
    "Tu respuesta debe ser UN objeto JSON con exactamente estas claves de primer nivel (las no requeridas pueden omitirse).",
    "```json",
    JSON.stringify(zodToCompactJsonSchema(specLiftSchema)),
    "```",
    "Ejemplo de forma (rellena con lo que declare el MDD/BRD; no copies sus valores):",
    "```json",
    JSON.stringify(SPEC_LIFT_EXAMPLE),
    "```",
  ].join("\n");
}

/** Divide un MDD en secciones `## N. Título` (el preámbulo sin número queda con número 0). */
export function splitMddSections(mdd: string): Array<{ num: number; text: string }> {
  const out: Array<{ num: number; text: string }> = [];
  let current: { num: number; lines: string[] } = { num: 0, lines: [] };
  for (const line of mdd.split(/\r?\n/)) {
    const m = /^##\s+(\d+)\./.exec(line);
    if (m) {
      out.push({ num: current.num, text: current.lines.join("\n") });
      current = { num: Number(m[1]), lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  out.push({ num: current.num, text: current.lines.join("\n") });
  return out.filter((s) => s.text.trim().length > 0);
}

/**
 * Selecciona del MDD V1 lo necesario para el lift. Si cabe en `maxChars` se envía completo; si no, se conservan
 * solo las secciones §1, §2, §5, §6 y §7 (§3 y §4 ya viajan como contexto de solo lectura del PAG), cada una
 * acotada a su parte proporcional del presupuesto.
 */
export function selectMddForLift(mdd: string, maxChars: number = SPEC_LIFT_MDD_MAX_CHARS): string {
  const text = mdd.trim();
  if (text.length <= maxChars) return text;
  const perSection = Math.floor(maxChars / LIFT_SECTIONS.length);
  const kept = splitMddSections(text)
    .filter((s) => (LIFT_SECTIONS as readonly number[]).includes(s.num))
    .map((s) => (s.text.length > perSection ? `${s.text.slice(0, perSection)}\n…[sección recortada]` : s.text));
  const joined = kept.join("\n\n");
  return joined.length > 0 ? joined : `${text.slice(0, maxChars)}\n…[MDD recortado]`;
}

/** Contexto de solo lectura compacto (entidades, endpoints, services y stack) para anclar los nombres del lift. */
export function buildReadOnlyContext(seed: SystemSpecGraph): string {
  const json = JSON.stringify({
    stack: seed.stack,
    entities: seed.entities.map((e) => ({ name: e.name, tableName: e.tableName, fields: e.fields.map((f) => f.name) })),
    endpoints: seed.endpoints.map((e) => ({
      method: e.method,
      path: e.path,
      rolesAllowed: e.rolesAllowed,
      ...(e.targetEntity ? { targetEntity: e.targetEntity } : {}),
    })),
    services: seed.services.map((s) => ({ name: s.name, layer: s.layer })),
  });
  return json.length > READONLY_CONTEXT_MAX_CHARS ? `${json.slice(0, READONLY_CONTEXT_MAX_CHARS)}…[recortado]` : json;
}

/** Convierte filas de memoria episódica (`ARCHITECTURE_DECISION`) en ADRs del grafo; descarta contenido vacío. */
export function episodicRowsToAdrs(rows: Array<{ id: string; content: string; metadata?: unknown }>): SystemSpecAdr[] {
  const adrs: SystemSpecAdr[] = [];
  for (const [index, row] of rows.entries()) {
    const content = row.content.trim();
    if (!content) continue;
    const meta = row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : {};
    const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    adrs.push({
      id: str(meta.id) ?? `adr-mem-${index + 1}`,
      title: (str(meta.title) ?? content.split(/\r?\n/)[0]!.replace(/^#+\s*/, "")).slice(0, 160),
      decision: str(meta.decision) ?? content,
      rationale: str(meta.rationale) ?? "Migrada desde la memoria arquitectónica de la etapa V1.",
    });
  }
  // Ids únicos: ante un duplicado se agrega un sufijo en vez de perder la decisión.
  const seen = new Set<string>();
  return adrs.map((a) => {
    let id = a.id;
    for (let n = 2; seen.has(id); n += 1) id = `${a.id}-${n}`;
    seen.add(id);
    return { ...a, id };
  });
}

/** Acumula tokens de las respuestas de un LLM (usa `usage_metadata`; si falta, estima chars/4). */
class TokenTally {
  promptTokens = 0;
  completionTokens = 0;

  /** Devuelve un proxy del LLM que contabiliza cada `invoke`; el resto de propiedades pasa intacto (identidad del modelo). */
  wrap(llm: InvokableLlm): InvokableLlm {
    const tally = this;
    return new Proxy(llm as object, {
      get(target, prop, receiver) {
        if (prop !== "invoke") return Reflect.get(target, prop, receiver);
        return async (messages: unknown, options?: unknown) => {
          const response = await (target as { invoke: (m: unknown, o?: unknown) => Promise<unknown> }).invoke(messages, options);
          tally.add(messages, response);
          return response;
        };
      },
    }) as InvokableLlm;
  }

  private add(messages: unknown, response: unknown): void {
    const usage = (response as { usage_metadata?: { input_tokens?: number; output_tokens?: number } } | null)?.usage_metadata;
    if (usage && (usage.input_tokens || usage.output_tokens)) {
      this.promptTokens += usage.input_tokens ?? 0;
      this.completionTokens += usage.output_tokens ?? 0;
      return;
    }
    const inChars = Array.isArray(messages)
      ? messages.reduce((n: number, m: { content?: unknown }) => n + (typeof m?.content === "string" ? m.content.length : 0), 0)
      : 0;
    this.promptTokens += Math.ceil(inChars / 4);
    this.completionTokens += Math.ceil(extractLlmText(response).length / 4);
  }
}

type RetryOverrides = Partial<
  InvokeWithRetryOptions & Pick<InvokeLlmStructuredArgs<unknown>, "minAttemptBudgetMs" | "now" | "setTimer" | "clearTimer">
>;

function throwIfAborted(signal: AbortSignal | undefined, tag: string): void {
  if (signal?.aborted) throw createLlmAbortError(tag);
}

/**
 * Servicio del lift asistido V1 → V2. No persiste nada: el llamador decide qué hacer con el `SpecMigrationBuildResult`.
 */
@Injectable()
export class SpecMigrationService {
  private readonly logger = new Logger(SpecMigrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiFactory: AIFactory,
  ) {}

  /**
   * Construye el spec V2 de una etapa V1.
   *
   * @throws SpecMigrationBlockedError si no hay proyecto, etapa o PAG válido (no se llama al LLM).
   * @throws SpecMigrationLiftError si el lift LLM falla (salida inválida tras 1 reparación, transporte, presupuesto).
   * @throws SpecMigrationInvalidError si el spec fusionado no supera la validación referencial.
   * @throws Error con `name === "AbortError"` si `signal` se cancela (sin reintento).
   */
  async buildSpec(input: SpecMigrationBuildInput): Promise<SpecMigrationBuildResult> {
    const { projectId, stageId, signal } = input;
    throwIfAborted(signal, "SpecMigration");

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, userId: true },
    });
    if (!project) throw new SpecMigrationBlockedError("PROJECT_NOT_FOUND", projectId);
    const stage = await this.prisma.stage.findFirst({
      where: { id: stageId, projectId },
      select: { architectureGraph: true, mddContent: true, brdContent: true },
    });
    if (!stage) throw new SpecMigrationBlockedError("STAGE_NOT_FOUND", stageId);

    // Si existe PAG válido, usamos siembra congelada (lift acotado); si falta o está dañado,
    // sintetizamos el SystemSpecGraph completo (y su PAG derivado) automáticamente desde MDD/BRD.
    const pag = this.tryParsePag(stage.architectureGraph);
    const adrRows = await this.prisma.episodicMemory.findMany({
      where: { stageId, kind: "ARCHITECTURE_DECISION" },
      orderBy: { createdAt: "desc" },
      take: ADR_MAX_COUNT,
      select: { id: true, content: true, metadata: true },
    });
    throwIfAborted(signal, "SpecMigration");

    const adrs = episodicRowsToAdrs(adrRows);
    const projectName = project.name?.trim() || pag?.projectName || "Proyecto";

    if (!pag) {
      return (await runWithTokenUsageContext(
        {
          projectId,
          stageId,
          documentField: "specContent",
          context: "initial",
          node: "spec_lift",
          capability: SPEC_MIGRATION_CAPABILITY,
        },
        () => this.runFullSpecFromMdd({ ...input, userId: project.userId, projectName, adrs, stage }),
      )) as SpecMigrationBuildResult;
    }

    const seed = pagToSeedSpec(pag, {
      projectName,
      adrs,
    });

    return (await runWithTokenUsageContext(
      {
        projectId,
        stageId,
        documentField: "specContent",
        context: "initial",
        node: "spec_lift",
        capability: SPEC_MIGRATION_CAPABILITY,
      },
      () => this.runLift({ ...input, userId: project.userId, seed, stage }),
    )) as SpecMigrationBuildResult;
  }

  /** Presupuesto (ms) de la llamada de lift. Sobrescribible en pruebas. */
  protected liftBudgetMs(): number {
    return resolveSpecMigrationLiftBudgetMs();
  }

  /** Presupuesto (ms) del auditor informativo. Sobrescribible en pruebas. */
  protected auditorBudgetMs(): number {
    return resolveMddV2AuditorBudgetMs();
  }

  /** Validación referencial del spec fusionado (`validateSystemSpecGraph`). Sobrescribible en pruebas. */
  protected validateSpec(spec: SystemSpecGraph): ReturnType<typeof validateSystemSpecGraph> {
    return validateSystemSpecGraph(spec);
  }

  /** Opciones de transporte/presupuesto reenviadas a `invokeLlmStructured`. Solo pruebas. */
  protected invokeOverrides(): RetryOverrides {
    return {};
  }

  /** LLM del lift: runtime estructural con temperatura 0.2 y tope de salida acotado. Sobrescribible en pruebas. */
  protected async createLiftLlm(userId: string, maxTokensOverride?: number): Promise<InvokableLlm> {
    const runtime = await resolveMddRuntimeWithPreflight(this.aiFactory, userId);
    return createDbgaLLMFromRuntime(runtime, {
      temperature: MDD_V2_TEMPERATURE,
      maxTokensOverride:
        maxTokensOverride ?? resolveLlmMaxTokensForPurpose("langgraph", SPEC_LIFT_MAX_TOKENS),
    });
  }

  /** LLM del auditor informativo (mismo runtime y tope que el auditor del pipeline v2). Sobrescribible en pruebas. */
  protected async createAuditorLlm(userId: string): Promise<InvokableLlm> {
    const runtime = await this.aiFactory.resolveAuditorRuntime(userId);
    return createDbgaLLMFromRuntime(runtime, {
      temperature: MDD_V2_TEMPERATURE,
      maxTokensOverride: resolveMddV2NodeMaxTokens("auditor"),
      outputTokenPurpose: "auditor",
    });
  }

  /** Valida el PAG persistido; devuelve `null` si falta o es inválido para activar generación automática. */
  private tryParsePag(raw: unknown): ProjectArchitectureGraph | null {
    if (raw == null) return null;
    const parsed = projectArchitectureGraphSchema.safeParse(raw);
    if (!parsed.success) return null;
    const validation = validateProjectArchitectureGraph(parsed.data);
    if (!validation.ok) return null;
    return parsed.data;
  }

  /**
   * Síntesis automática de `SystemSpecGraph` (y PAG derivado) cuando la etapa V1 tiene MDD pero
   * no cuenta con `architectureGraph` válido.
   */
  private async runFullSpecFromMdd(args: {
    projectId: string;
    stageId: string;
    signal?: AbortSignal;
    userId: string;
    projectName: string;
    adrs: SystemSpecAdr[];
    stage: { mddContent: string | null; brdContent: string | null };
  }): Promise<SpecMigrationBuildResult> {
    const { signal, userId, projectName, adrs, stage } = args;
    const tally = new TokenTally();
    const overrides = this.invokeOverrides();
    // Usar el presupuesto de salida del arquitecto V2 (65k tokens) en lugar del tope de lift parcial (16k).
    const architectMaxTokens = resolveMddV2NodeMaxTokens("architect");
    const liftLlm = tally.wrap(await this.createLiftLlm(userId, architectMaxTokens));
    throwIfAborted(signal, "SpecMigration");

    const liftBudgetMs = this.liftBudgetMs();
    const brd = stage.brdContent?.trim();
    const mddRaw = (stage.mddContent ?? "").trim();
    const mdd = mddRaw.length > SPEC_LIFT_MDD_MAX_CHARS ? `${mddRaw.slice(0, SPEC_LIFT_MDD_MAX_CHARS)}\n…[MDD recortado]` : mddRaw;

    const systemPrompt = [
      "Eres el arquitecto estructurado de The Forge v2.",
      "Tu tarea es migrar un proyecto V1 que tiene MDD/BRD pero no tiene grafo de arquitectura (PAG), generando un objeto JSON válido que cumpla estrictamente `systemSpecGraphSchema`.",
      "Extrae fielmente stack, scope, actors, entities (con fields y constraints), endpoints, services, screens, invariants, security (rbacMatrix), infra y adrs desde el MDD y BRD sin inventar requisitos fuera del documento.",
      "REGLA DE COMPACIDAD: responde con JSON MINIFICADO (una sola línea, sin indentación ni espacios innecesarios), descripciones breves de 1 frase máximo y omite campos opcionales vacíos para evitar truncamiento por longitud.",
      "Devuelve ÚNICAMENTE el objeto JSON válido sin texto adicional.",
    ].join("\n");

    const human = [
      `## Proyecto\n${projectName}`,
      brd ? `## BRD\n${brd.length > BRD_MAX_CHARS ? `${brd.slice(0, BRD_MAX_CHARS)}\n…[BRD recortado]` : brd}` : "",
      `## MDD V1\n${mdd || "(Sin MDD V1.)"}`,
      adrs.length > 0 ? `## ADRs existentes\n\`\`\`json\n${JSON.stringify(adrs)}\n\`\`\`` : "",
      "## Esquema JSON requerido (`SystemSpecGraph`)\n```json\n" +
        JSON.stringify(zodToCompactJsonSchema(systemSpecGraphSchema)) +
        "\n```",
    ]
      .filter(Boolean)
      .join("\n\n");

    const extractJson = (text: string): string | null => {
      const json = defaultExtractJson(text);
      if (!json) return null;
      try {
        const normalized = normalizeSystemSpecDraft(JSON.parse(json) as unknown, {
          projectName,
        });
        return JSON.stringify(normalized);
      } catch {
        return json;
      }
    };

    const res = await invokeLlmStructured<SystemSpecGraph>({
      ...overrides,
      llm: liftLlm,
      messages: [new SystemMessage(systemPrompt), new HumanMessage(human)],
      schema: systemSpecGraphSchema as unknown as z.ZodType<SystemSpecGraph>,
      extractJson,
      tag: "SpecMigrationAutoGraph",
      repairAttempts: 1,
      deadlineMs: liftBudgetMs,
      hardTimeoutMs: liftBudgetMs,
      timeoutMs: liftBudgetMs,
      disableStreaming: true,
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) {
      if (res.reason === "aborted") throw createLlmAbortError("SpecMigrationAutoGraph");
      if (res.reason === "transport" || res.reason === "invalid") {
        this.logger.warn(
          `[SpecMigrationAutoGraph] fallo monolítico (${res.reason}: ${res.lastError ?? "sin detalle"}) para projectId=${args.projectId}; activando fallback automático en 2 fases (PAG → lift).`,
        );
        return this.runTwoPhaseAutoGraph(args, tally);
      }
      throw new SpecMigrationLiftError(res.reason, res.lastError);
    }

    const spec: SystemSpecGraph = {
      ...res.value,
      projectName: res.value.projectName?.trim() || projectName,
      adrs: res.value.adrs?.length ? res.value.adrs : adrs,
    };

    const warnings: string[] = [
      "Etapa sin grafo (PAG) previo: SystemSpecGraph y PAG generados automáticamente desde el MDD/BRD.",
    ];

    const validation = this.validateSpec(spec);
    if (!validation.ok) throw new SpecMigrationInvalidError(validation.errors);
    warnings.push(...validation.warnings);

    const bundle = compileSystemSpecBundle(spec);
    warnings.push(...(await this.runAuditor(userId, spec, tally, signal, overrides)));

    return {
      spec,
      mddContent: bundle.mdd7Sections,
      specContent: bundle.specMd,
      warnings,
      tokenUsage: { promptTokens: tally.promptTokens, completionTokens: tally.completionTokens },
    };
  }

  /**
   * Fallback automático en 2 fases cuando un MDD grande trunca la síntesis monolítica por longitud:
   * 1) Extrae únicamente el núcleo `ProjectArchitectureGraph` (`stack`, `entities`, `endpoints`, `services`).
   * 2) Semilla con `pagToSeedSpec` y completa `scope`, `screens`, `invariants`, `security`, `infra` con `runLift`.
   */
  private async runTwoPhaseAutoGraph(
    args: {
      projectId: string;
      stageId: string;
      signal?: AbortSignal;
      userId: string;
      projectName: string;
      adrs: SystemSpecAdr[];
      stage: { mddContent: string | null; brdContent: string | null };
    },
    prevTally: TokenTally,
  ): Promise<SpecMigrationBuildResult> {
    const { signal, userId, projectName, adrs, stage } = args;
    const overrides = this.invokeOverrides();
    const architectMaxTokens = resolveMddV2NodeMaxTokens("architect");
    const pagLlm = prevTally.wrap(await this.createLiftLlm(userId, architectMaxTokens));
    throwIfAborted(signal, "SpecMigration");

    const liftBudgetMs = this.liftBudgetMs();
    const mddRaw = (stage.mddContent ?? "").trim();
    const mdd = mddRaw.length > SPEC_LIFT_MDD_MAX_CHARS ? `${mddRaw.slice(0, SPEC_LIFT_MDD_MAX_CHARS)}\n…[MDD recortado]` : mddRaw;

    const pagPrompt = [
      "Eres el arquitecto de datos y APIs de The Forge v2.",
      "Extrae ÚNICAMENTE el grafo núcleo `ProjectArchitectureGraph` (`projectName`, `stack`, `entities`, `endpoints`, `services`) desde el MDD V1.",
      "NO incluyas screens, invariants, security, infra ni adrs (se completan en la fase 2).",
      "REGLA DE COMPACIDAD: responde con JSON MINIFICADO en una sola línea, sin descripciones extensas.",
      "Devuelve ÚNICAMENTE el objeto JSON válido.",
    ].join("\n");

    const human = [
      `## Proyecto\n${projectName}`,
      `## MDD V1\n${mdd || "(Sin MDD V1.)"}`,
      "## Esquema JSON requerido (`ProjectArchitectureGraph`)\n```json\n" +
        JSON.stringify(zodToCompactJsonSchema(projectArchitectureGraphSchema)) +
        "\n```",
    ].join("\n\n");

    const extractPagJson = (text: string): string | null => {
      const json = defaultExtractJson(text);
      if (!json) return null;
      try {
        const normalized = normalizeSystemSpecDraft(JSON.parse(json) as unknown, { projectName });
        return JSON.stringify(normalized);
      } catch {
        return json;
      }
    };

    const pagRes = await invokeLlmStructured<ProjectArchitectureGraph>({
      ...overrides,
      llm: pagLlm,
      messages: [new SystemMessage(pagPrompt), new HumanMessage(human)],
      schema: projectArchitectureGraphSchema as unknown as z.ZodType<ProjectArchitectureGraph>,
      extractJson: extractPagJson,
      tag: "SpecMigrationAutoPag",
      repairAttempts: 1,
      deadlineMs: liftBudgetMs,
      hardTimeoutMs: liftBudgetMs,
      timeoutMs: liftBudgetMs,
      disableStreaming: true,
      ...(signal ? { signal } : {}),
    });
    if (!pagRes.ok) {
      if (pagRes.reason === "aborted") throw createLlmAbortError("SpecMigrationAutoPag");
      throw new SpecMigrationLiftError(pagRes.reason, pagRes.lastError);
    }

    const seed = pagToSeedSpec(pagRes.value, {
      projectName: pagRes.value.projectName?.trim() || projectName,
      adrs,
    });

    const lifted = await this.runLift({
      projectId: args.projectId,
      stageId: args.stageId,
      signal,
      userId,
      seed,
      stage,
    });

    return {
      ...lifted,
      warnings: [
        "Etapa sin grafo (PAG) previo: generada automáticamente en 2 fases (PAG → lift) por tamaño del MDD.",
        ...lifted.warnings,
      ],
      tokenUsage: {
        promptTokens: prevTally.promptTokens + lifted.tokenUsage.promptTokens,
        completionTokens: prevTally.completionTokens + lifted.tokenUsage.completionTokens,
      },
    };
  }

  private async runLift(args: {
    projectId: string;
    stageId: string;
    signal?: AbortSignal;
    userId: string;
    seed: SystemSpecGraph;
    stage: { mddContent: string | null; brdContent: string | null };
  }): Promise<SpecMigrationBuildResult> {
    const { signal, seed, userId, stage } = args;
    const tally = new TokenTally();
    const overrides = this.invokeOverrides();
    const liftLlm = tally.wrap(await this.createLiftLlm(userId));
    throwIfAborted(signal, "SpecMigration");

    const liftBudgetMs = this.liftBudgetMs();
    const brd = stage.brdContent?.trim();
    const mdd = selectMddForLift(stage.mddContent ?? "");
    const human = [
      `## Proyecto\n${seed.projectName}`,
      `## Contexto de solo lectura (sembrado desde el PAG; NO lo devuelvas)\n\`\`\`json\n${buildReadOnlyContext(seed)}\n\`\`\``,
      brd ? `## BRD\n${brd.length > BRD_MAX_CHARS ? `${brd.slice(0, BRD_MAX_CHARS)}\n…[BRD recortado]` : brd}` : "",
      `## MDD V1\n${mdd || "(Sin MDD V1.)"}`,
      buildSpecLiftSchemaPrompt(),
    ]
      .filter(Boolean)
      .join("\n\n");

    // Se conserva el JSON normalizado de la respuesta ANTES de que zod elimine claves ajenas: `mergeLockedSpec`
    // necesita ver lo que el LLM intentó cambiar de lo congelado para reportarlo.
    let capturedRaw: unknown;
    const extractJson = (text: string): string | null => {
      const json = defaultExtractJson(text);
      if (!json) return null;
      try {
        const normalized = normalizeSystemSpecDraft(JSON.parse(json) as unknown);
        capturedRaw = normalized;
        return JSON.stringify(normalized);
      } catch {
        return json;
      }
    };

    const res = await invokeLlmStructured<SpecLift>({
      ...overrides,
      llm: liftLlm,
      messages: [new SystemMessage(SPEC_LIFT_V2_PROMPT), new HumanMessage(human)],
      schema: specLiftSchema as unknown as z.ZodType<SpecLift>,
      extractJson,
      tag: "SpecMigrationLift",
      repairAttempts: 1,
      deadlineMs: liftBudgetMs,
      hardTimeoutMs: liftBudgetMs,
      timeoutMs: liftBudgetMs,
      // `invoke` (no streaming): permite contabilizar tokens de cada respuesta y respeta el presupuesto total.
      disableStreaming: true,
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) {
      if (res.reason === "aborted") throw createLlmAbortError("SpecMigrationLift");
      throw new SpecMigrationLiftError(res.reason, res.lastError);
    }

    const { spec, droppedRefs } = mergeLockedSpec(seed, capturedRaw ?? res.value);
    const warnings = droppedRefs.map((d) => d.message);

    const validation = this.validateSpec(spec);
    if (!validation.ok) throw new SpecMigrationInvalidError(validation.errors);
    warnings.push(...validation.warnings);

    const bundle = compileSystemSpecBundle(spec);

    warnings.push(...(await this.runAuditor(userId, spec, tally, signal, overrides)));

    return {
      spec,
      mddContent: bundle.mdd7Sections,
      specContent: bundle.specMd,
      warnings,
      tokenUsage: { promptTokens: tally.promptTokens, completionTokens: tally.completionTokens },
    };
  }

  /** Auditor informativo: devuelve avisos; si falla o agota su presupuesto devuelve un aviso y no interrumpe. */
  private async runAuditor(
    userId: string,
    spec: SystemSpecGraph,
    tally: TokenTally,
    signal: AbortSignal | undefined,
    overrides: RetryOverrides,
  ): Promise<string[]> {
    throwIfAborted(signal, "SpecMigration");
    let auditorLlm: InvokableLlm;
    try {
      auditorLlm = tally.wrap(await this.createAuditorLlm(userId));
    } catch (err) {
      this.logger.warn(`Auditor omitido (sin runtime): ${err instanceof Error ? err.message : String(err)}`);
      return ["Auditor de dominio omitido: no se pudo preparar el modelo."];
    }
    const budgetMs = this.auditorBudgetMs();
    const res = await withTokenUsageContextPatch({ node: "spec_migration_auditor" }, () =>
      invokeLlmStructured<AuditorOutput>({
        ...overrides,
        llm: auditorLlm,
        messages: [new SystemMessage(DOMAIN_AUDITOR_V2_PROMPT), new HumanMessage(JSON.stringify(spec))],
        schema: auditorOutputSchema as unknown as z.ZodType<AuditorOutput>,
        tag: "SpecMigrationAuditor",
        repairAttempts: 1,
        deadlineMs: budgetMs,
        hardTimeoutMs: budgetMs,
        timeoutMs: budgetMs,
        disableStreaming: true,
        ...(signal ? { signal } : {}),
      }),
    );
    if (!res.ok) {
      if (res.reason === "aborted") throw createLlmAbortError("SpecMigrationAuditor");
      this.logger.warn(`Auditor omitido (${res.reason}): ${res.lastError ?? "sin detalle"}`);
      return [`Auditor de dominio omitido (${res.reason}); el spec se entrega sin auditoría.`];
    }
    const out: string[] = [];
    if (res.value.summary.trim()) out.push(`Auditor: ${res.value.summary.trim()}`);
    for (const gap of res.value.gaps) {
      const refs = gap.refs.length > 0 ? ` (${gap.refs.join(", ")})` : "";
      out.push(`Auditor [${gap.severity}/${gap.area}] ${gap.description}${refs}`);
    }
    return out;
  }
}
