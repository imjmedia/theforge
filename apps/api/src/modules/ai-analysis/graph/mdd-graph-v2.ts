/**
 * @fileoverview Pipeline MDD v2 (4 nodos): clarifier → architect_structured → deterministic_compiler → domain_auditor.
 * Se enruta por `project.specEngineVersion === "V2"` (sin variables de entorno).
 */
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import {
  collectImplementationReadinessGaps,
  preserveCalculatedResponseMarks,
  compileSystemSpecBundle,
  evaluateSystemSpecSemaphore,
  formatDistributionBriefBlock,
  systemSpecGraphSchema,
  systemSpecGraphToPag,
  validateSystemSpecGraph,
  type SystemSpecDistribution,
  type SystemSpecGraph,
} from "@theforge/shared-types";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { InvokableLlm, InvokeWithRetryOptions } from "../utils/mdd-llm-retry.util.js";
import { defaultExtractJson, invokeLlmStructured, type InvokeLlmStructuredArgs } from "../utils/mdd-llm-structured.util.js";
import { createLlmAbortError } from "../utils/mdd-llm-stream-invoke.util.js";
import {
  resolveMddV2ArchitectBudgetMs,
  resolveMddV2AuditorBudgetMs,
  resolveMddV2ClarifierBudgetMs,
} from "../utils/mdd-llm-timeout.util.js";
import { normalizeSystemSpecDraft } from "../utils/system-spec-normalize.util.js";
import { zodToCompactJsonSchema, type CompactJsonSchema } from "../utils/zod-json-schema.util.js";

function loadV2Prompt(filename: string, fallback: string): string {
  const candidates = [
    join(__dirname, "..", "prompts", "v2", filename),
    join(__dirname, "..", "..", "..", "..", "..", "..", "..", "..", "modules", "ai-analysis", "prompts", "v2", filename),
  ];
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

export const CLARIFIER_V2_PROMPT = loadV2Prompt(
  "clarifier-v2.md",
  'Decide si faltan reglas de negocio privadas o alcance OUT críticos. Responde solo JSON {"needsInput":boolean,"questions":string[],"clarifiedScope":string}.',
);
export const ARCHITECT_STRUCTURED_V2_PROMPT = loadV2Prompt(
  "architect-structured-v2.md",
  "Produce un SystemSpecGraph JSON con integridad referencial estricta. Solo JSON.",
);
export const DOMAIN_AUDITOR_V2_PROMPT = loadV2Prompt(
  "domain-auditor-v2.md",
  'Audita huecos de negocio, seguridad, RBAC e invariantes. Solo JSON {"summary":string,"gaps":[]}.',
);

const clarifierOutputSchema = z.object({
  needsInput: z.boolean().default(false),
  questions: z.array(z.string()).default([]),
  clarifiedScope: z.string().default(""),
});
type ClarifierOutput = z.infer<typeof clarifierOutputSchema>;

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

const specSchema = systemSpecGraphSchema as unknown as z.ZodType<SystemSpecGraph>;

/** Ejemplo mínimo válido de `SystemSpecGraph` que se muestra al arquitecto junto al esquema. */
export const SYSTEM_SPEC_MINIMAL_EXAMPLE = {
  version: "2.0.0",
  projectName: "Demo",
  summary: "Resumen en una frase.",
  stack: {
    runtime: "Node.js 20",
    backendFramework: "NestJS 10",
    frontendFramework: "React 18",
    database: "PostgreSQL 16",
    orm: "Prisma 5",
    queue: "BullMQ",
    packageManager: "pnpm",
  },
  scope: {
    inScope: ["Gestión de clientes"],
    outOfScope: ["Facturación electrónica"],
    actors: [{ name: "admin", description: "Administra el sistema" }],
  },
  entities: [
    {
      name: "Customer",
      tableName: "customers",
      primaryKey: "id",
      fields: [
        { name: "id", type: "UUID", required: true, constraints: [{ type: "unique" }] },
        { name: "email", type: "VARCHAR(255)", required: true, constraints: [{ type: "unique" }, { type: "index" }] },
      ],
    },
  ],
  security: { rbacMatrix: [{ role: "admin", resource: "Customer", actions: ["manage"] }] },
};

const MULTI_EDITION_INTENT_RE =
  /\b(open[\s-]?core|oss[\s-]?core|edici[oó]n\s+(gratuita|comercial|enterprise|community)|free\s+vs\.?\s+comercial|freemium\s+con\s+(repos?|licencias?|m[oó]dulos?\s+separad)|separar\s+(el\s+)?n[uú]cleo\s+(gratuito|open[\s-]?source)|compilaci[oó]n\s+por\s+ediciones|product\s+line\s+engineering)\b/i;

/** Detecta si el brief solicita explícitamente separación por ediciones (Open Core / multi-edición). */
export function detectMultiEditionIntent(text: string): boolean {
  return MULTI_EDITION_INTENT_RE.test(text);
}

function stripDistributionFromJsonSchema(node: CompactJsonSchema): CompactJsonSchema {
  const out: CompactJsonSchema = { ...node };
  if (out.properties) {
    const nextProps: Record<string, CompactJsonSchema> = {};
    for (const [key, val] of Object.entries(out.properties)) {
      if (key === "distribution" || key === "edition") continue;
      nextProps[key] = stripDistributionFromJsonSchema(val);
    }
    out.properties = nextProps;
  }
  if (out.required) {
    out.required = out.required.filter((k) => k !== "distribution" && k !== "edition");
    if (out.required.length === 0) delete out.required;
  }
  if (out.items) out.items = stripDistributionFromJsonSchema(out.items);
  if (out.additionalProperties) out.additionalProperties = stripDistributionFromJsonSchema(out.additionalProperties);
  if (out.anyOf) out.anyOf = out.anyOf.map(stripDistributionFromJsonSchema);
  return out;
}

const DISTRIBUTION_ARCHITECT_RULES = [
  "## Reglas de Distribución Multi-Edición (ACTIVO)",
  "- Declara `distribution` con `enabled: true`, `defaultEdition` (edición base en kebab-case, ej. `oss-core`), `editions[]` (`id`, `name`, `license`, `extends[]`) y `extensionPoints[]` (puertos en módulos base donde se conectan las ediciones superiores).",
  "- Etiqueta `edition` en los nodos/campos que NO pertenecen a `defaultEdition` (módulos, entidades, campos parciales, endpoints, pantallas, invariantes, reglas RBAC, paquetes, envVars, servicios infra, ADRs, actores).",
  "- Estratificación estricta: ningún nodo de una edición base puede depender (FK, targetEntity, rolesAllowed, service.dependencies, screen/invariant entities) de un nodo exclusivo de una edición superior. Invierte esas dependencias declarando un `extensionPoint`.",
].join("\n");

/**
 * Bloque de prompt con el JSON Schema de `systemSpecGraphSchema` (campos requeridos y enums) y un ejemplo mínimo.
 * Cuando `includeDistribution` es `false` (default), se omiten `distribution` y `edition` del esquema
 * para mantener 0 tokens extra en proyectos de edición única.
 */
export function buildSystemSpecSchemaPrompt(opts?: { includeDistribution?: boolean }): string {
  const rawSchema = zodToCompactJsonSchema(systemSpecGraphSchema);
  const compactSchema = opts?.includeDistribution ? rawSchema : stripDistributionFromJsonSchema(rawSchema);
  const schema = JSON.stringify(compactSchema);
  return [
    "## Esquema JSON requerido (SystemSpecGraph)",
    "Tu respuesta debe ser UN objeto JSON que cumpla este JSON Schema. Los campos que no están en `required` pueden omitirse.",
    "Reglas de forma: `constraints` es un array de OBJETOS `{type: required|unique|index|default|foreign_key, value?, reference?}` (nunca strings como \"PK\"; la clave primaria va en `entity.primaryKey`); todos los campos de `stack` son STRINGS (p. ej. \"PostgreSQL 16\", nunca objetos).",
    ...(opts?.includeDistribution ? ["", DISTRIBUTION_ARCHITECT_RULES] : []),
    "```json",
    schema,
    "```",
    "Ejemplo mínimo válido (amplíalo con todo lo que pida el alcance):",
    "```json",
    JSON.stringify(SYSTEM_SPEC_MINIMAL_EXAMPLE),
    "```",
  ].join("\n");
}

export const MddV2StateAnnotation = Annotation.Root({
  dbgaContent: Annotation<string>(),
  brdContent: Annotation<string | undefined>(),
  /** Bloque formateado de patrones SSOT marcados con [X] para inyectar a clarifier/architect/auditor. */
  governancePatternsBlock: Annotation<string | undefined>(),
  /** Configuración de distribución multi-edición predefinida en Paso 0 (o ya activa en el grafo). */
  distributionHint: Annotation<SystemSpecDistribution | undefined>(),
  /** IDs de patrones SSOT marcados con [X] (p. ej. `outbox-pattern`, `circuit-breaker`). */
  activePatternIds: Annotation<string[] | undefined>(),
  /** Nombre del proyecto: se inyecta de forma determinista en `SystemSpecGraph.projectName` (no lo decide el LLM). */
  projectName: Annotation<string | undefined>(),
  /** Instrucción directa enviada por el usuario en el chat MDD para ajustar/corregir el grafo. */
  userInstruction: Annotation<string | undefined>(),
  /** Grafo V2 ya persistido en la etapa: base a modificar cuando el usuario pide ajustes por chat. */
  existingSystemSpecGraph: Annotation<SystemSpecGraph | undefined>(),
  autonomous: Annotation<boolean | undefined>(),
  skipAuditor: Annotation<boolean | undefined>(),
  clarifiedScope: Annotation<string | undefined>(),
  managerQuestions: Annotation<string[] | undefined>(),
  systemSpecGraph: Annotation<SystemSpecGraph | undefined>(),
  architectureGraph: Annotation<unknown>(),
  mddDraft: Annotation<string | undefined>(),
  specContent: Annotation<string | undefined>(),
  auditorScore: Annotation<number | undefined>(),
  semaphoreVerdict: Annotation<unknown>(),
  auditorFeedback: Annotation<string | undefined>(),
  auditorGaps: Annotation<AuditorOutput["gaps"] | undefined>(),
  auditorRan: Annotation<boolean | undefined>(),
  lastStepFailed: Annotation<{ node: string; error: string } | undefined>(),
});
export type MddV2State = typeof MddV2StateAnnotation.State;

/** Presupuesto wall-clock total (ms) por nodo LLM; por defecto lo fijan `resolveMddV2*BudgetMs()`. */
export type MddV2NodeBudgets = {
  clarifierMs?: number;
  architectMs?: number;
  auditorMs?: number;
};

export type MddGraphV2Options = {
  llm: InvokableLlm;
  /** LLM del clarifier (tope de tokens propio); por defecto `llm`. */
  clarifierLlm?: InvokableLlm;
  /** LLM del arquitecto (tope de tokens propio); por defecto `llm`. */
  architectLlm?: InvokableLlm;
  /** LLM del auditor; por defecto `llm`. */
  auditorLlm?: InvokableLlm;
  onNodeStart?: (nodeName: string) => void;
  /** Presupuestos por nodo; cada nodo falla de forma explícita al agotarlo (nunca queda colgado). */
  budgets?: MddV2NodeBudgets;
  /** Solo pruebas: opciones de transporte/presupuesto reenviadas a `invokeLlmStructured` (`backoffMs`, `minAttemptBudgetMs`, `now`…). */
  invokeOverrides?: Partial<
    InvokeWithRetryOptions &
      Pick<InvokeLlmStructuredArgs<unknown>, "minAttemptBudgetMs" | "now" | "setTimer" | "clearTimer">
  >;
};

type LlmFailure = {
  reason: "transport" | "invalid" | "aborted" | "deadline";
  attempts: number;
  lastError?: string;
};

/** Mensaje legible (en español) del fallo de un nodo LLM, apto para mostrarse al usuario. */
function describeLlmFailure(label: string, budgetMs: number, res: LlmFailure): string {
  const detail = res.lastError ? ` (${res.lastError.slice(0, 200)})` : "";
  switch (res.reason) {
    case "deadline":
      return `${label}: el modelo no respondió dentro del presupuesto de ${Math.round(budgetMs / 1000)} s${detail}. Reintenta la generación.`;
    case "transport":
      return `${label}: fallo de comunicación con el modelo${detail}.`;
    case "invalid":
      return `${label}: el modelo devolvió una salida que no cumple el esquema tras ${res.attempts} intento(s)${detail}.`;
    default:
      return `${label}: ejecución cancelada.`;
  }
}

function briefOf(state: MddV2State): string {
  const parts: string[] = [];
  const userInst = state.userInstruction?.trim();
  if (userInst) {
    parts.push(
      `## Instrucción directa del usuario (PRIORIDAD MÁXIMA)\nAplica exactamente estos cambios y correcciones sobre el grafo de especificación, preservando todo lo demás que no contradiga esta instrucción:\n${userInst}`,
    );
  }
  const distBlock = formatDistributionBriefBlock(state.distributionHint);
  if (distBlock) parts.push(distBlock);
  const gov = state.governancePatternsBlock?.trim();
  if (gov) parts.push(`## Patrones SSOT activos\n${gov}`);
  const brd = state.brdContent?.trim();
  if (brd) parts.push(`## BRD\n${brd}`);
  parts.push(`## Brief\n${state.dbgaContent ?? ""}`);
  return parts.join("\n\n");
}

/**
 * Red de seguridad determinista: si `outbox-pattern` está activo ([X]) y el arquitecto omitió
 * la entidad `OutboxEvent` (`outbox_events`), la inyecta junto con un ADR canónico antes de compilar
 * `schema.prisma`, `erDiagram` y MDD §3.
 */
export function ensureOutboxInSpecIfActive(
  spec: SystemSpecGraph,
  activePatternIds?: readonly string[],
): SystemSpecGraph {
  if (!activePatternIds?.includes("outbox-pattern")) return spec;
  const hasOutboxEntity = spec.entities.some(
    (e) => /outbox/i.test(e.name) || /outbox/i.test(e.tableName ?? ""),
  );
  const hasOutboxAdr = spec.adrs.some((a) => /outbox/i.test(`${a.id} ${a.title} ${a.decision}`));
  if (hasOutboxEntity && hasOutboxAdr) return spec;

  const queueHint = spec.stack.queue?.trim() || "cola de mensajes / BullMQ";
  const nextEntities = hasOutboxEntity
    ? spec.entities
    : [
        ...spec.entities,
        {
          name: "OutboxEvent",
          tableName: "outbox_events",
          primaryKey: "id",
          indexes: ["status, next_retry_at", "aggregate_type, aggregate_id"],
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [{ type: "unique" as const }] },
            { name: "aggregate_type", type: "VARCHAR(100)", required: true, constraints: [{ type: "required" as const }] },
            { name: "aggregate_id", type: "UUID", required: true, constraints: [{ type: "required" as const }] },
            { name: "event_type", type: "VARCHAR(120)", required: true, constraints: [{ type: "required" as const }] },
            { name: "payload", type: "JSONB", required: true, constraints: [{ type: "required" as const }] },
            {
              name: "status",
              type: "VARCHAR(20)",
              required: true,
              constraints: [{ type: "default" as const, value: "pending" }, { type: "index" as const }],
            },
            {
              name: "attempts",
              type: "Int",
              required: true,
              constraints: [{ type: "default" as const, value: "0" }],
            },
            { name: "next_retry_at", type: "DateTime", required: false, constraints: [] },
            { name: "last_error", type: "String", required: false, constraints: [] },
            {
              name: "created_at",
              type: "DateTime",
              required: true,
              constraints: [{ type: "default" as const, value: "now()" }],
            },
            { name: "published_at", type: "DateTime", required: false, constraints: [] },
          ],
        },
      ];

  const nextAdrs = hasOutboxAdr
    ? spec.adrs
    : [
        ...spec.adrs,
        {
          id: "ADR-OUTBOX",
          title: "Patrón Transactional Outbox para publicación asíncrona",
          decision: `Toda mutación de dominio que emita eventos asíncronos (invitaciones, registros, cambios de estado) persiste el registro de dominio y el evento en \`outbox_events\` dentro de la misma transacción ACID de base de datos. Un worker/relay dedicado hace polling con bloqueo optimista (\`FOR UPDATE SKIP LOCKED\`) sobre registros \`pending\`, publica a ${queueHint} con clave de idempotencia \`outbox_events.id\`, aplica backoff exponencial en \`attempts\`/\`next_retry_at\` y marca \`published_at\` al confirmar.`,
          rationale: "Desacopla las escrituras de dominio de la disponibilidad del broker y evita eventos perdidos o publicados sin commit (dual-write).",
        },
      ];

  return {
    ...spec,
    entities: nextEntities,
    adrs: nextAdrs,
  };
}

const HIGH_SECURITY_SIGNAL_RE = /\b(argon2|jwt|mfa|totp|oauth|aes-256|rls|cifr|high_security)\b/i;

/**
 * Red de seguridad determinista: si el grafo tiene perfil `high_security` (etiqueta explícita o señales
 * de auth/cifrado) y existe una entidad de auditoría sin columnas forenses (`ip_address`, `user_agent`),
 * las inyecta antes de compilar `schema.prisma`, `erDiagram` y MDD §3.
 */
export function ensureHighSecurityAuditFieldsInSpec(spec: SystemSpecGraph): SystemSpecGraph {
  const isHighSecurity =
    spec.technicalMetadata.includes("high_security") ||
    HIGH_SECURITY_SIGNAL_RE.test(
      `${spec.security.authStrategy} ${spec.security.sensitiveDataNotes.join(" ")}`,
    );
  if (!isHighSecurity) return spec;

  const hasForensicCols = spec.entities.some((e) =>
    e.fields.some((f) => /^(ip_address|user_agent)$/i.test(f.name)),
  );
  if (hasForensicCols) return spec;

  const auditIdx = spec.entities.findIndex(
    (e) => /audit|security_event/i.test(e.name) || /audit|security_event/i.test(e.tableName ?? ""),
  );
  if (auditIdx === -1) return spec;

  const target = spec.entities[auditIdx]!;
  const existingNames = new Set(target.fields.map((f) => f.name.toLowerCase()));
  const extraFields = [
    ...(!existingNames.has("ip_address")
      ? [{ name: "ip_address", type: "VARCHAR(45)", required: false, constraints: [] }]
      : []),
    ...(!existingNames.has("user_agent")
      ? [{ name: "user_agent", type: "String", required: false, constraints: [] }]
      : []),
  ];
  if (extraFields.length === 0) return spec;

  const nextEntities = spec.entities.map((e, i) =>
    i === auditIdx ? { ...e, fields: [...e.fields, ...extraFields] } : e,
  );
  return { ...spec, entities: nextEntities };
}

/** Tope de caracteres del JSON previo que se re-envía en una reparación. */
const REPAIR_PREVIOUS_JSON_MAX_CHARS = 120_000;
/** Fracción del presupuesto del nodo arquitecto para el primer intento (incluida su reparación de esquema); el resto queda para la reparación referencial. */
export const ARCHITECT_FIRST_ATTEMPT_BUDGET_RATIO = 0.5;
/** Marcador explícito cuando el JSON previo no cabe: el modelo debe regenerar completo, no continuar el truncado. */
export const REPAIR_TRUNCATION_MARKER =
  "…\n[JSON RECORTADO POR TAMAÑO: lo anterior NO es el grafo completo; regenera el grafo COMPLETO corrigiendo los errores]";

/**
 * Extractor de JSON del arquitecto: extrae el JSON, lo normaliza (`normalizeSystemSpecDraft`) e inyecta el
 * `projectName` del proyecto ANTES de la validación zod. Si el texto no es JSON parseable lo devuelve intacto
 * para que zod/`parseStructured` reporten el error habitual.
 */
export function createArchitectExtractJson(projectName?: string): (text: string) => string | null {
  return (text) => {
    const json = defaultExtractJson(text);
    if (!json) return null;
    try {
      return JSON.stringify(
        normalizeSystemSpecDraft(JSON.parse(json) as unknown, {
          projectName,
          onDiscard: (d) =>
            console.warn(`[ArchitectStructuredV2] normalización: ${d.entity}.${d.field} «${d.raw}» — ${d.reason}`),
        }),
      );
    } catch {
      return json;
    }
  };
}

/**
 * Mensajes de reparación del arquitecto: SOLO el prompt de sistema, el esquema, los errores y el JSON previo
 * (sin reenviar el brief completo, que ya quedó plasmado en el JSON previo).
 */
export function buildArchitectRepairMessages(
  previous: string,
  errors: string[],
  includeDistribution = false,
): [SystemMessage, HumanMessage] {
  const prev =
    previous.length > REPAIR_PREVIOUS_JSON_MAX_CHARS
      ? `${previous.slice(0, REPAIR_PREVIOUS_JSON_MAX_CHARS)}${REPAIR_TRUNCATION_MARKER}`
      : previous;
  return [
    new SystemMessage(ARCHITECT_STRUCTURED_V2_PROMPT),
    new HumanMessage(
      `${buildSystemSpecSchemaPrompt({ includeDistribution })}\n\n## Errores a corregir\nTu respuesta anterior no cumple el esquema. Corrige exactamente estos errores y devuelve el grafo COMPLETO, solo JSON:\n${errors.join("\n")}\n\n## JSON previo\n${prev}`,
    ),
  ];
}

export function createMddGraphV2(options: MddGraphV2Options) {
  const { llm, onNodeStart, invokeOverrides } = options;
  const clarifierLlm = options.clarifierLlm ?? llm;
  const architectLlm = options.architectLlm ?? llm;
  const auditorLlm = options.auditorLlm ?? llm;
  const clarifierBudgetMs = options.budgets?.clarifierMs ?? resolveMddV2ClarifierBudgetMs();
  const architectBudgetMs = options.budgets?.architectMs ?? resolveMddV2ArchitectBudgetMs();
  const auditorBudgetMs = options.budgets?.auditorMs ?? resolveMddV2AuditorBudgetMs();
  const clock = invokeOverrides?.now ?? Date.now;
  const start = (name: string) => onNodeStart?.(name);

  const clarifier = async (state: MddV2State): Promise<Partial<MddV2State>> => {
    start("clarifier");
    // Cuando el usuario envía una instrucción directa sobre un grafo V2 ya existente,
    // no re-resumimos el brief completo en el clarificador para evitar perder detalles técnicos
    // (índices, constraints, envVars, roles) ni gastar presupuesto antes del arquitecto.
    if (state.userInstruction?.trim() && state.existingSystemSpecGraph) {
      return { clarifiedScope: state.userInstruction.trim() };
    }
    const res = await invokeLlmStructured<ClarifierOutput>({
      ...invokeOverrides,
      llm: clarifierLlm,
      messages: [new SystemMessage(CLARIFIER_V2_PROMPT), new HumanMessage(briefOf(state))],
      schema: clarifierOutputSchema as unknown as z.ZodType<ClarifierOutput>,
      tag: "ClarifierV2",
      repairAttempts: 1,
      deadlineMs: clarifierBudgetMs,
      hardTimeoutMs: clarifierBudgetMs,
    });
    if (!res.ok) {
      if (res.reason === "aborted") throw createLlmAbortError("ClarifierV2");
      console.warn(`[MddV2] clarifier falló (${res.reason}): ${res.lastError ?? "sin detalle"}`);
      // Un proveedor que no responde en todo el presupuesto tampoco responderá al arquitecto: falla rápido.
      if (res.reason === "deadline") {
        return {
          lastStepFailed: { node: "clarifier", error: describeLlmFailure("Clarificador", clarifierBudgetMs, res) },
        };
      }
      // Salida inválida o transporte: no fatal, se continúa con el brief tal cual.
      return { clarifiedScope: state.dbgaContent };
    }
    const out = res.value;
    const blocked = out.needsInput && out.questions.length > 0 && state.autonomous !== true;
    return {
      clarifiedScope: out.clarifiedScope.trim() || state.dbgaContent,
      managerQuestions: blocked ? out.questions : undefined,
    };
  };

  const architectStructured = async (state: MddV2State): Promise<Partial<MddV2State>> => {
    start("architect_structured");
    const startedAt = clock();
    const briefText = briefOf(state);
    const includeDistribution =
      state.distributionHint?.enabled === true ||
      state.existingSystemSpecGraph?.distribution?.enabled === true ||
      state.systemSpecGraph?.distribution?.enabled === true ||
      detectMultiEditionIntent(`${briefText}\n${state.clarifiedScope ?? ""}`);
    let existingGraphBlock = "";
    if (state.userInstruction?.trim() && state.existingSystemSpecGraph) {
      const serialized = JSON.stringify(state.existingSystemSpecGraph);
      const bounded =
        serialized.length > REPAIR_PREVIOUS_JSON_MAX_CHARS
          ? `${serialized.slice(0, REPAIR_PREVIOUS_JSON_MAX_CHARS)}${REPAIR_TRUNCATION_MARKER}`
          : serialized;
      existingGraphBlock =
        `\n\n## SystemSpecGraph actual (base a modificar)\n` +
        `Modifica este grafo aplicando exactamente la «Instrucción directa del usuario». ` +
        `Conserva todas las entidades, campos, restricciones, endpoints, invariantes, reglas RBAC, variables de entorno, servicios, pantallas, ADRs y distribución que no contradigan la instrucción. Devuelve el grafo COMPLETO en JSON:\n` +
        `\`\`\`json\n${bounded}\n\`\`\``;
    }
    const baseMessages = [
      new SystemMessage(ARCHITECT_STRUCTURED_V2_PROMPT),
      new HumanMessage(
        `${briefText}\n\n## Alcance clarificado\n${state.clarifiedScope ?? ""}${existingGraphBlock}\n\n${buildSystemSpecSchemaPrompt({ includeDistribution })}`,
      ),
    ];
    // El primer intento (con su reparación de esquema) no puede consumir todo el nodo: reserva la mitad para la
    // reparación referencial, que regenera el grafo completo (hasta 65K tokens) y necesita presupuesto propio.
    const firstAttemptMs = Math.floor(architectBudgetMs * ARCHITECT_FIRST_ATTEMPT_BUDGET_RATIO);
    const extractJson = createArchitectExtractJson(state.projectName);
    const first = await invokeLlmStructured<SystemSpecGraph>({
      ...invokeOverrides,
      llm: architectLlm,
      messages: baseMessages,
      extractJson,
      buildRepairMessages: ({ previousText, issues }) =>
        buildArchitectRepairMessages(previousText, issues, includeDistribution),
      schema: specSchema,
      tag: "ArchitectStructuredV2",
      repairAttempts: 1,
      deadlineMs: firstAttemptMs,
      hardTimeoutMs: firstAttemptMs,
    });
    if (!first.ok) {
      if (first.reason === "aborted") throw createLlmAbortError("ArchitectStructuredV2");
      const error = describeLlmFailure("Arquitecto", firstAttemptMs, first);
      console.warn(`[ArchitectStructuredV2] nodo fallido (${first.reason}): ${error}`);
      return { lastStepFailed: { node: "architect_structured", error } };
    }
    let spec = first.value;
    let validation = validateSystemSpecGraph(spec);
    if (!validation.ok) {
      // El presupuesto del nodo es compartido: la reparación referencial solo dispone de lo que queda.
      const remainingMs = architectBudgetMs - (clock() - startedAt);
      const retry = await invokeLlmStructured<SystemSpecGraph>({
        ...invokeOverrides,
        llm: architectLlm,
        messages: buildArchitectRepairMessages(
          // JSON íntegro: si no cabe, `buildArchitectRepairMessages` lo recorta con marcador explícito (no pre-truncar aquí).
          JSON.stringify(spec),
          [
            "El grafo falló la validación de integridad referencial:",
            ...validation.errors.map((e) => `- ${e}`),
          ],
          includeDistribution,
        ),
        extractJson,
        buildRepairMessages: ({ previousText, issues }) =>
          buildArchitectRepairMessages(previousText, issues, includeDistribution),
        schema: specSchema,
        tag: "ArchitectStructuredV2Retry",
        repairAttempts: 1,
        deadlineMs: Math.max(0, remainingMs),
        hardTimeoutMs: Math.max(0, remainingMs),
      });
      let retryNote = "";
      if (retry.ok) {
        spec = retry.value;
        validation = validateSystemSpecGraph(spec);
      } else {
        if (retry.reason === "aborted") throw createLlmAbortError("ArchitectStructuredV2Retry");
        retryNote = ` (la reparación falló: ${retry.reason})`;
      }
      if (!validation.ok) {
        return {
          lastStepFailed: {
            node: "architect_structured",
            error: `Arquitecto: integridad referencial del grafo${retryNote}: ${validation.errors.slice(0, 5).join("; ")}`,
          },
        };
      }
    }
    return { systemSpecGraph: spec, lastStepFailed: undefined };
  };

  const deterministicCompiler = async (state: MddV2State): Promise<Partial<MddV2State>> => {
    start("deterministic_compiler");
    if (!state.systemSpecGraph) return {};
    const rawSpec = preserveCalculatedResponseMarks(state.systemSpecGraph, state.existingSystemSpecGraph);
    let spec = ensureHighSecurityAuditFieldsInSpec(
      ensureOutboxInSpecIfActive(rawSpec, state.activePatternIds),
    );
    // Preservar `scopeCriteria` definidos por el usuario en Paso 0 si el arquitecto omitió el texto.
    if (state.distributionHint?.enabled && spec.distribution?.enabled) {
      const hintById = new Map(state.distributionHint.editions.map((e) => [e.id, e]));
      spec = {
        ...spec,
        distribution: {
          ...spec.distribution,
          editions: spec.distribution.editions.map((ed) => {
            const hint = hintById.get(ed.id);
            if (!hint) return ed;
            return {
              ...ed,
              ...(ed.scopeCriteria?.trim() ? {} : hint.scopeCriteria ? { scopeCriteria: hint.scopeCriteria } : {}),
              ...(ed.repoHint?.trim() ? {} : hint.repoHint ? { repoHint: hint.repoHint } : {}),
            };
          }),
        },
      };
    }
    const bundle = compileSystemSpecBundle(spec);
    const verdict = evaluateSystemSpecSemaphore(spec);
    return {
      systemSpecGraph: spec,
      architectureGraph: systemSpecGraphToPag(spec),
      mddDraft: bundle.mdd7Sections,
      specContent: bundle.specMd,
      auditorScore: verdict.headline,
      semaphoreVerdict: verdict,
    };
  };

  const domainAuditor = async (state: MddV2State): Promise<Partial<MddV2State>> => {
    start("domain_auditor");
    const spec = state.systemSpecGraph;
    if (!spec) return {};
    // Huecos deterministas (versiones sin fijar, rol de BD, eventos, patrones SSOT sin ADR, Decimal, puertos):
    // se reportan siempre, aunque el auditor LLM falle, porque un agente implementador los tendría que inventar.
    const readinessGaps = collectImplementationReadinessGaps(spec, {
      activePatternIds: state.activePatternIds,
    });
    const auditorPayload = state.governancePatternsBlock?.trim()
      ? `## Patrones SSOT activos\n${state.governancePatternsBlock.trim()}\n\n## SystemSpecGraph\n${JSON.stringify(spec)}`
      : JSON.stringify(spec);
    const res = await invokeLlmStructured<AuditorOutput>({
      ...invokeOverrides,
      llm: auditorLlm,
      messages: [new SystemMessage(DOMAIN_AUDITOR_V2_PROMPT), new HumanMessage(auditorPayload)],
      schema: auditorOutputSchema as unknown as z.ZodType<AuditorOutput>,
      tag: "DomainAuditorV2",
      repairAttempts: 1,
      deadlineMs: auditorBudgetMs,
      hardTimeoutMs: auditorBudgetMs,
    });
    if (!res.ok) {
      if (res.reason === "aborted") throw createLlmAbortError("DomainAuditorV2");
      // El MDD ya está compilado: el auditor es opcional y su fallo no invalida el resultado.
      console.warn(`[MddV2] auditor omitido (${res.reason}): ${describeLlmFailure("Auditor", auditorBudgetMs, res)}`);
      return { auditorRan: true, ...(readinessGaps.length > 0 ? { auditorGaps: readinessGaps } : {}) };
    }
    return {
      auditorRan: true,
      auditorFeedback: res.value.summary,
      auditorGaps: [...res.value.gaps, ...readinessGaps],
    };
  };

  const graph = new StateGraph(MddV2StateAnnotation)
    .addNode("clarifier", clarifier)
    .addNode("architect_structured", architectStructured)
    .addNode("deterministic_compiler", deterministicCompiler)
    .addNode("domain_auditor", domainAuditor)
    .addEdge(START, "clarifier")
    .addConditionalEdges("clarifier", (s: MddV2State) =>
      s.lastStepFailed || (s.managerQuestions && s.managerQuestions.length > 0) ? END : "architect_structured",
    )
    .addConditionalEdges("architect_structured", (s: MddV2State) =>
      s.lastStepFailed || !s.systemSpecGraph ? END : "deterministic_compiler",
    )
    .addConditionalEdges("deterministic_compiler", (s: MddV2State) =>
      s.skipAuditor === true ? END : "domain_auditor",
    )
    .addEdge("domain_auditor", END);

  return graph.compile();
}
