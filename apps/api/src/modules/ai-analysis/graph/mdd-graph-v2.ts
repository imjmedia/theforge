/**
 * @fileoverview Pipeline MDD v2 (4 nodos): clarifier → architect_structured → deterministic_compiler → domain_auditor.
 * Se enruta por `project.specEngineVersion === "V2"` (sin variables de entorno).
 */
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import {
  compileSystemSpecBundle,
  evaluateSystemSpecSemaphore,
  systemSpecGraphSchema,
  systemSpecGraphToPag,
  validateSystemSpecGraph,
  type SystemSpecGraph,
} from "@theforge/shared-types";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { InvokableLlm } from "../utils/mdd-llm-retry.util.js";
import { invokeLlmStructured } from "../utils/mdd-llm-structured.util.js";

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

export const MddV2StateAnnotation = Annotation.Root({
  dbgaContent: Annotation<string>(),
  brdContent: Annotation<string | undefined>(),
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

export type MddGraphV2Options = {
  llm: InvokableLlm;
  /** LLM del auditor; por defecto `llm`. */
  auditorLlm?: InvokableLlm;
  onNodeStart?: (nodeName: string) => void;
};

function briefOf(state: MddV2State): string {
  const brd = state.brdContent?.trim();
  return `${brd ? `## BRD\n${brd}\n\n` : ""}## Brief\n${state.dbgaContent ?? ""}`;
}

export function createMddGraphV2(options: MddGraphV2Options) {
  const { llm, onNodeStart } = options;
  const auditorLlm = options.auditorLlm ?? llm;
  const start = (name: string) => onNodeStart?.(name);

  const clarifier = async (state: MddV2State): Promise<Partial<MddV2State>> => {
    start("clarifier");
    const res = await invokeLlmStructured<ClarifierOutput>({
      llm,
      messages: [new SystemMessage(CLARIFIER_V2_PROMPT), new HumanMessage(briefOf(state))],
      schema: clarifierOutputSchema as unknown as z.ZodType<ClarifierOutput>,
      tag: "ClarifierV2",
      repairAttempts: 1,
    });
    if (!res.ok) {
      // Fallo no fatal: se continúa con el brief tal cual.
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
    const baseMessages = [
      new SystemMessage(ARCHITECT_STRUCTURED_V2_PROMPT),
      new HumanMessage(`${briefOf(state)}\n\n## Alcance clarificado\n${state.clarifiedScope ?? ""}`),
    ];
    const first = await invokeLlmStructured<SystemSpecGraph>({
      llm,
      messages: baseMessages,
      schema: specSchema,
      tag: "ArchitectStructuredV2",
      repairAttempts: 1,
    });
    if (!first.ok) {
      return { lastStepFailed: { node: "architect_structured", error: `LLM ${first.reason}` } };
    }
    let spec = first.value;
    let validation = validateSystemSpecGraph(spec);
    if (!validation.ok) {
      const retry = await invokeLlmStructured<SystemSpecGraph>({
        llm,
        messages: [
          ...baseMessages,
          new HumanMessage(
            `El grafo falló la validación de integridad referencial. Corrige exactamente estos errores y devuelve el grafo completo:\n${validation.errors
              .map((e) => `- ${e}`)
              .join("\n")}\n\nGrafo previo:\n${JSON.stringify(spec).slice(0, 12_000)}`,
          ),
        ],
        schema: specSchema,
        tag: "ArchitectStructuredV2Retry",
        repairAttempts: 1,
      });
      if (retry.ok) {
        spec = retry.value;
        validation = validateSystemSpecGraph(spec);
      }
      if (!validation.ok) {
        return {
          lastStepFailed: {
            node: "architect_structured",
            error: `Integridad referencial: ${validation.errors.slice(0, 5).join("; ")}`,
          },
        };
      }
    }
    return { systemSpecGraph: spec, lastStepFailed: undefined };
  };

  const deterministicCompiler = async (state: MddV2State): Promise<Partial<MddV2State>> => {
    start("deterministic_compiler");
    const spec = state.systemSpecGraph;
    if (!spec) return {};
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
    const res = await invokeLlmStructured<AuditorOutput>({
      llm: auditorLlm,
      messages: [new SystemMessage(DOMAIN_AUDITOR_V2_PROMPT), new HumanMessage(JSON.stringify(spec))],
      schema: auditorOutputSchema as unknown as z.ZodType<AuditorOutput>,
      tag: "DomainAuditorV2",
      repairAttempts: 1,
    });
    if (!res.ok) return { auditorRan: true };
    return {
      auditorRan: true,
      auditorFeedback: res.value.summary,
      auditorGaps: res.value.gaps,
    };
  };

  const graph = new StateGraph(MddV2StateAnnotation)
    .addNode("clarifier", clarifier)
    .addNode("architect_structured", architectStructured)
    .addNode("deterministic_compiler", deterministicCompiler)
    .addNode("domain_auditor", domainAuditor)
    .addEdge(START, "clarifier")
    .addConditionalEdges("clarifier", (s: MddV2State) =>
      s.managerQuestions && s.managerQuestions.length > 0 ? END : "architect_structured",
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
