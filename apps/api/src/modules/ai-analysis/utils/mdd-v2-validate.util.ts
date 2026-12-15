import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import {
  collectImplementationReadinessGaps,
  evaluateSystemSpecSemaphore,
  validateSystemSpecGraph,
  type MddValidationFinding,
  type MddValidationFindingCategory,
  type MddValidationResponse,
  type SystemSpecGraph,
} from "@theforge/shared-types";
import type { InvokableLlm } from "./mdd-llm-retry.util.js";
import { invokeLlmStructured } from "./mdd-llm-structured.util.js";
import { resolveMddV2AuditorBudgetMs } from "./mdd-llm-timeout.util.js";

const SEVERITY_ORDER: Record<MddValidationFinding["severity"], number> = {
  high: 0,
  medium: 1,
  low: 2,
};

const aiValidationOutputSchema = z.object({
  summary: z.string().default(""),
  findings: z
    .array(
      z.object({
        category: z.enum(["missing", "out_of_scope", "security_data", "improvement"]).default("improvement"),
        severity: z.enum(["high", "medium", "low"]).default("medium"),
        title: z.string().min(1),
        description: z.string().min(1),
        suggestion: z.string().min(1),
        refs: z.array(z.string()).default([]),
      }),
    )
    .default([]),
});

type AiValidationOutput = z.infer<typeof aiValidationOutputSchema>;

const MDD_V2_VALIDATOR_SYSTEM_PROMPT = `Eres un Arquitecto Principal y Auditor de Calidad para un SystemSpecGraph V2.
Tu objetivo es ayudar al usuario ANTES de generar todos los documentos derivados (OpenAPI, Prisma/SQL, Tasks, Infra, Pantallas) detectando olvidos, excesos de alcance y riesgos de datos/seguridad.

Analiza el SystemSpecGraph frente al BRD y el Benchmark/Paso 0 (si existen) y devuelve ÚNICAMENTE un JSON válido con esta forma exacta:
{
  "summary": "Resumen ejecutivo en 1-2 frases del estado actual del MDD.",
  "findings": [
    {
      "category": "missing | out_of_scope | security_data | improvement",
      "severity": "high | medium | low",
      "title": "Título corto y accionable (máx. 80 chars)",
      "description": "Qué falta, qué sobra o qué riesgo existe en el grafo actual.",
      "suggestion": "Cambio concreto a aplicar en el SystemSpecGraph si el usuario marca esta casilla.",
      "refs": ["NombreEntidad", "/api/ruta", "ENV_VAR"]
    }
  ]
}

Categorías obligatorias:
- "missing": elementos pedidos en el BRD/Brief que faltan en el grafo (entidades, campos, endpoints, invariantes, variables de entorno, índices/@@unique compuestos).
- "out_of_scope": entidades, módulos, endpoints o integraciones presentes en el grafo que NO están respaldados por el BRD/Brief y podrían ser sobre-alcance (formula la sugerencia como recorte opcional).
- "security_data": integridad de datos y seguridad (@@unique vs @@index en tablas pivote/multi-tenant, roles de BD como DATABASE_URL vs DB_SERVICE_ROLE, RBAC faltante, aislamiento tenant_id, cifrado, auditoría forense).
- "improvement": mejoras técnicas concretas (idempotencia, transacciones, webhooks, observabilidad).

Reglas:
- Sé concreto y evita generalidades vacías: cita nombres reales de entidades, campos, endpoints o envVars del grafo.
- Devuelve entre 0 y 10 hallazgos de alto valor (prioriza calidad sobre cantidad). Si el grafo está sólido, devuelve pocos o cero hallazgos.
- Responde SOLO con el objeto JSON, sin markdown ni texto adicional.`;

function inferReadinessCategory(area: string): MddValidationFindingCategory {
  if (/security|rbac|auth|data|tenant|license/i.test(area)) return "security_data";
  if (/missing|scope|endpoint|entity|env/i.test(area)) return "missing";
  return "improvement";
}

/**
 * Capa 1 (0 ms, 0 tokens): validación estructural + readiness determinista sobre SystemSpecGraph.
 */
export function collectDeterministicMddV2Findings(
  spec: SystemSpecGraph,
  complexity: "LOW" | "MEDIUM" | "HIGH" = "HIGH",
): { ok: boolean; score: number; findings: MddValidationFinding[] } {
  const validation = validateSystemSpecGraph(spec);
  const readinessGaps = collectImplementationReadinessGaps(spec);
  const verdict = evaluateSystemSpecSemaphore(spec, {
    profile: complexity,
    source: "persisted",
  });

  const findings: MddValidationFinding[] = [];

  validation.errors.forEach((err, i) => {
    findings.push({
      id: `det-err-${i + 1}`,
      source: "deterministic",
      category: /edici[oó]n|estratif|rbac|auth/i.test(err) ? "security_data" : "missing",
      severity: "high",
      title: "Error estructural del SystemSpecGraph",
      description: err,
      suggestion: `Corrige esta inconsistencia estructural en el SystemSpecGraph: ${err}`,
      key: `error:${err}`,
      refs: [],
    });
  });

  (validation.warnings ?? []).forEach((warn, i) => {
    findings.push({
      id: `det-warn-${i + 1}`,
      source: "deterministic",
      category: "improvement",
      severity: "medium",
      title: "Advertencia de consistencia del grafo",
      description: warn,
      suggestion: `Resuelve la advertencia detectada: ${warn}`,
      key: `advertencia:${warn}`,
      refs: [],
    });
  });

  readinessGaps.forEach((gap, i) => {
    findings.push({
      id: `det-ready-${i + 1}`,
      source: "deterministic",
      category: inferReadinessCategory(gap.area),
      severity: gap.severity,
      title: `Readiness (${gap.area})`,
      description: gap.description,
      suggestion: gap.suggestion ?? `Completa en el SystemSpecGraph: ${gap.description}`,
      key: `readiness:${gap.key}`,
      refs: gap.refs ?? [],
    });
  });

  return {
    ok: validation.ok && findings.every((f) => f.severity !== "high"),
    score: verdict.components.mddQuality,
    findings,
  };
}

/**
 * Capa 2 (1 sola llamada LLM bajo demanda): revisa faltantes, fuera de alcance,
 * seguridad/datos y mejoras accionables comparando el grafo contra BRD/Benchmark.
 */
export async function runAiMddV2Validation(args: {
  llm: InvokableLlm;
  spec: SystemSpecGraph;
  brdContent?: string | null;
  dbgaContent?: string | null;
  deadlineMs?: number;
}): Promise<{ summary: string; findings: MddValidationFinding[] }> {
  const budgetMs = args.deadlineMs ?? resolveMddV2AuditorBudgetMs();
  const serializedSpec = JSON.stringify(args.spec);
  const boundedSpec =
    serializedSpec.length > 60_000
      ? `${serializedSpec.slice(0, 60_000)}\n…[truncado por tamaño]`
      : serializedSpec;

  const sections: string[] = [];
  if (args.brdContent?.trim()) {
    sections.push(`## BRD\n${args.brdContent.trim().slice(0, 18_000)}`);
  }
  if (args.dbgaContent?.trim()) {
    sections.push(`## Paso 0 / Benchmark (DBGA)\n${args.dbgaContent.trim().slice(0, 12_000)}`);
  }
  sections.push(`## SystemSpecGraph actual (JSON)\n\`\`\`json\n${boundedSpec}\n\`\`\``);

  const res = await invokeLlmStructured<AiValidationOutput>({
    llm: args.llm,
    messages: [
      new SystemMessage(MDD_V2_VALIDATOR_SYSTEM_PROMPT),
      new HumanMessage(sections.join("\n\n")),
    ],
    schema: aiValidationOutputSchema as unknown as z.ZodType<AiValidationOutput>,
    tag: "MddV2Validator",
    repairAttempts: 1,
    deadlineMs: budgetMs,
    hardTimeoutMs: budgetMs,
  });

  if (!res.ok) {
    throw new Error(
      `El análisis IA del MDD no devolvió una respuesta válida (${res.reason}${res.lastError ? `: ${res.lastError.slice(0, 160)}` : ""}).`,
    );
  }

  const findings: MddValidationFinding[] = res.value.findings.map((item, idx) => ({
    id: `ai-${idx + 1}`,
    source: "ai",
    category: item.category,
    severity: item.severity,
    title: item.title.trim(),
    description: item.description.trim(),
    suggestion: item.suggestion.trim(),
    refs: item.refs ?? [],
  }));

  return {
    summary: res.value.summary.trim(),
    findings,
  };
}

/** Fusiona Capa 1 (determinista) + Capa 2 (IA opcional) ordenados por severidad. */
export function buildMddV2ValidationResponse(params: {
  deterministic: { ok: boolean; score: number; findings: MddValidationFinding[] };
  ai?: { summary: string; findings: MddValidationFinding[] } | null;
}): MddValidationResponse {
  const all = [...params.deterministic.findings, ...(params.ai?.findings ?? [])].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );
  const aiCount = params.ai?.findings.length ?? 0;
  const detCount = params.deterministic.findings.length;
  const fallbackSummary =
    all.length === 0
      ? "El SystemSpecGraph supera todas las validaciones estructurales y de readiness sin hallazgos."
      : `Se detectaron ${all.length} hallazgo(s) (${detCount} estructurales/readiness${params.ai ? `, ${aiCount} por IA` : ""}). Marca los que quieras aplicar al MDD.`;

  return {
    ok: params.deterministic.ok && all.every((f) => f.severity !== "high"),
    score: params.deterministic.score,
    summary: params.ai?.summary || fallbackSummary,
    usedLlm: Boolean(params.ai),
    deterministicCount: detCount,
    aiCount,
    findings: all,
  };
}
