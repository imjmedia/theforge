import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { systemSpecGraphSchema } from "@theforge/shared-types";
import {
  ARCHITECT_FIRST_ATTEMPT_BUDGET_RATIO,
  buildArchitectRepairMessages,
  REPAIR_TRUNCATION_MARKER,
  buildSystemSpecSchemaPrompt,
  createMddGraphV2,
  detectMultiEditionIntent,
  ensureHighSecurityAuditFieldsInSpec,
  SYSTEM_SPEC_MINIMAL_EXAMPLE,
} from "./mdd-graph-v2.js";
import { streamMddV2Progress } from "./mdd-graph-v2-progress.js";
import { createMddV2NodeLlms, MDD_V2_NODE_MAX_TOKENS, MDD_V2_TEMPERATURE } from "../llm/create-dbga-llm.js";
import type { UserLLMRuntime } from "../../ai/providers/llm-runtime.types.js";
import type { InvokableLlm } from "../utils/mdd-llm-retry.util.js";

const validSpec = {
  projectName: "Demo",
  summary: "Sistema demo",
  scope: { inScope: ["a"], outOfScope: ["b"], actors: [{ name: "admin", description: "" }] },
  entities: [
    {
      name: "Customer",
      tableName: "customers",
      primaryKey: "id",
      fields: [{ name: "id", type: "UUID", required: true, constraints: [] }],
    },
  ],
};
const danglingSpec = {
  ...validSpec,
  entities: [
    {
      name: "Invoice",
      tableName: "invoices",
      primaryKey: "id",
      fields: [
        { name: "id", type: "UUID", required: true, constraints: [] },
        {
          name: "customerId",
          type: "UUID",
          required: true,
          constraints: [{ type: "foreign_key", reference: { entity: "Ghost", field: "id", onDelete: "CASCADE" } }],
        },
      ],
    },
  ],
};

function fakeLlm(responder: (system: string, n: number) => unknown) {
  const calls: string[] = [];
  const llm = {
    invoke: async (messages: Array<{ content: unknown }>) => {
      const sys = String(messages[0]?.content ?? "");
      calls.push(sys.slice(0, 30));
      return new AIMessage(JSON.stringify(responder(sys, calls.length)));
    },
  } as unknown as InvokableLlm;
  return { llm, calls };
}

const route = (sys: string, spec: unknown) =>
  sys.includes("Clarificador")
    ? { needsInput: false, questions: [], clarifiedScope: "scope" }
    : sys.includes("Auditor de Dominio")
      ? { summary: "ok", gaps: [] }
      : spec;

describe("createMddGraphV2", () => {
  it("compila el spec de forma determinista y ejecuta el auditor", async () => {
    const { llm } = fakeLlm((sys) => route(sys, validSpec));
    const out = await createMddGraphV2({ llm }).invoke({ dbgaContent: "brief" });
    assert.ok(out.systemSpecGraph);
    assert.ok(out.architectureGraph);
    assert.ok((out.mddDraft ?? "").length > 0);
    assert.ok((out.specContent ?? "").length > 0);
    assert.equal(typeof out.auditorScore, "number");
    assert.equal(out.auditorRan, true);
  });

  it("skipAuditor omite el auditor", async () => {
    const { llm, calls } = fakeLlm((sys) => route(sys, validSpec));
    const out = await createMddGraphV2({ llm }).invoke({ dbgaContent: "brief", skipAuditor: true });
    assert.equal(out.auditorRan, undefined);
    assert.equal(calls.some((c) => c.includes("Auditor de Dominio")), false);
  });

  it("reintenta una vez con errores si falla la integridad referencial", async () => {
    let architectCalls = 0;
    const { llm } = fakeLlm((sys) => {
      if (sys.includes("Arquitecto")) {
        architectCalls += 1;
        return architectCalls === 1 ? danglingSpec : validSpec;
      }
      return route(sys, validSpec);
    });
    const out = await createMddGraphV2({ llm }).invoke({ dbgaContent: "brief", skipAuditor: true });
    assert.equal(architectCalls, 2);
    assert.ok(out.systemSpecGraph);
    assert.equal(out.lastStepFailed, undefined);
  });

  it("si el reintento sigue inválido, marca lastStepFailed y no compila", async () => {
    const { llm } = fakeLlm((sys) => route(sys, danglingSpec));
    const out = await createMddGraphV2({ llm }).invoke({ dbgaContent: "brief" });
    assert.equal(out.lastStepFailed?.node, "architect_structured");
    assert.equal(out.specContent, undefined);
  });

  it("clarifier no autónomo con preguntas detiene el grafo", async () => {
    const { llm } = fakeLlm(() => ({ needsInput: true, questions: ["¿precio?"], clarifiedScope: "" }));
    const out = await createMddGraphV2({ llm }).invoke({ dbgaContent: "brief" });
    assert.deepEqual(out.managerQuestions, ["¿precio?"]);
    assert.equal(out.systemSpecGraph, undefined);
  });
});

/** LLM falso que registra el contenido completo de cada invocación. */
function recordingLlm(responder: (system: string, n: number) => unknown) {
  const prompts: string[] = [];
  const llm = {
    invoke: async (messages: Array<{ content: unknown }>) => {
      prompts.push(messages.map((m) => String(m.content)).join("\n---\n"));
      return new AIMessage(JSON.stringify(responder(String(messages[0]?.content ?? ""), prompts.length)));
    },
  } as unknown as InvokableLlm;
  return { llm, prompts };
}

describe("createMddGraphV2 — esquema inyectado al arquitecto", () => {
  it("el ejemplo mínimo cumple el esquema real", () => {
    assert.equal(systemSpecGraphSchema.safeParse(SYSTEM_SPEC_MINIMAL_EXAMPLE).success, true);
  });

  it("el bloque de esquema lista campos requeridos y enums", () => {
    const block = buildSystemSpecSchemaPrompt();
    for (const token of ['"rbacMatrix"', '"entities"', '"projectName"', '"manage"', "outOfScope"]) {
      assert.ok(block.includes(token), `falta ${token}`);
    }
  });

  it("el mensaje del arquitecto contiene el esquema, también en el reintento de integridad referencial", async () => {
    let architectCalls = 0;
    const { llm, prompts } = recordingLlm((sys) => {
      if (sys.includes("Arquitecto")) {
        architectCalls += 1;
        return architectCalls === 1 ? danglingSpec : validSpec;
      }
      return route(sys, validSpec);
    });
    await createMddGraphV2({ llm }).invoke({ dbgaContent: "brief", skipAuditor: true });
    const architectPrompts = prompts.filter((p) => p.includes("Arquitecto"));
    assert.equal(architectPrompts.length, 2);
    for (const p of architectPrompts) {
      assert.ok(p.includes('"rbacMatrix"') && p.includes('"entities"'), "el prompt del arquitecto no incluye el esquema");
    }
    assert.ok(architectPrompts[1].includes("integridad referencial"));
  });

  it("el mensaje de reparación por JSON inválido conserva el esquema", async () => {
    let n = 0;
    const { llm, prompts } = recordingLlm((sys) => {
      if (sys.includes("Arquitecto")) {
        n += 1;
        return n === 1 ? { projectName: "" } : validSpec;
      }
      return route(sys, validSpec);
    });
    const out = await createMddGraphV2({ llm }).invoke({ dbgaContent: "brief", skipAuditor: true });
    assert.ok(out.systemSpecGraph);
    const architectPrompts = prompts.filter((p) => p.includes("Arquitecto"));
    assert.equal(architectPrompts.length, 2);
    assert.ok(architectPrompts[1].includes('"rbacMatrix"'));
  });
});

describe("createMddGraphV2 — normalización previa a zod", () => {
  it("acepta la salida desviada del modelo (sin projectName, constraints string, stack objeto) en un solo intento", async () => {
    const drifted = {
      summary: "s",
      scope: { inScope: ["a"], outOfScope: ["b"], actors: [{ name: "admin" }] },
      stack: { database: { name: "PostgreSQL", version: "16" }, queue: { name: "BullMQ" } },
      entities: [
        { name: "Customer", tableName: "customers", fields: [{ name: "id", type: "UUID", constraints: ["PK"] }] },
      ],
    };
    let architectCalls = 0;
    const { llm } = fakeLlm((sys) => {
      if (sys.includes("Arquitecto")) {
        architectCalls += 1;
        return drifted;
      }
      return route(sys, validSpec);
    });
    const out = await createMddGraphV2({ llm }).invoke({
      dbgaContent: "brief",
      projectName: "Proyecto Real",
      skipAuditor: true,
    });
    assert.equal(architectCalls, 1);
    assert.equal(out.lastStepFailed, undefined);
    assert.equal(out.systemSpecGraph?.projectName, "Proyecto Real");
    assert.equal(out.systemSpecGraph?.stack.database, "PostgreSQL 16");
  });
});

describe("reparación del arquitecto — contexto y presupuesto", () => {
  it("la reparación referencial recibe el JSON íntegro (sin pre-truncar) cuando cabe", async () => {
    const big = {
      ...danglingSpec,
      scope: { ...validSpec.scope, inScope: ["x".repeat(60_000)] },
    };
    const humanMessages: string[] = [];
    let architectCalls = 0;
    const llm = {
      invoke: async (messages: Array<{ content: unknown }>) => {
        const sys = String(messages[0]?.content ?? "");
        if (sys.includes("Arquitecto")) {
          architectCalls += 1;
          humanMessages.push(String(messages[1]?.content ?? ""));
          return new AIMessage(JSON.stringify(architectCalls === 1 ? big : validSpec));
        }
        return new AIMessage(JSON.stringify(route(sys, validSpec)));
      },
    } as unknown as InvokableLlm;
    await createMddGraphV2({ llm }).invoke({ dbgaContent: "brief", skipAuditor: true });
    assert.equal(architectCalls, 2);
    assert.ok(humanMessages[1]!.includes("x".repeat(60_000)), "el grafo previo debe ir completo");
    assert.ok(!humanMessages[1]!.includes(REPAIR_TRUNCATION_MARKER));
  });

  it("si el JSON previo no cabe, el recorte queda marcado de forma explícita", () => {
    const [, human] = buildArchitectRepairMessages("y".repeat(200_000), ["- e"]);
    assert.ok(String(human.content).includes(REPAIR_TRUNCATION_MARKER));
  });

  it("el primer intento reserva presupuesto para la reparación referencial (≤ 50%)", () => {
    assert.ok(ARCHITECT_FIRST_ATTEMPT_BUDGET_RATIO <= 0.5);
  });
});

describe("createMddGraphV2 — presupuesto por nodo", () => {
  const fast = { minAttemptBudgetMs: 1, backoffMs: [0], disableStreaming: true, maxAttempts: 1, timeoutMs: 300 } as const;

  it("un arquitecto que nunca responde agota el presupuesto y devuelve lastStepFailed rápido", async () => {
    const llm = {
      invoke: async (messages: Array<{ content: unknown }>) => {
        const sys = String(messages[0]?.content ?? "");
        if (sys.includes("Arquitecto")) return new Promise(() => {}); // nunca resuelve
        return new AIMessage(JSON.stringify(route(sys, validSpec)));
      },
    } as unknown as InvokableLlm;
    const t0 = Date.now();
    const out = await createMddGraphV2({
      llm,
      budgets: { architectMs: 120 },
      invokeOverrides: fast,
    }).invoke({ dbgaContent: "brief" });
    assert.ok(Date.now() - t0 < 3_000, "no debe colgarse");
    assert.equal(out.lastStepFailed?.node, "architect_structured");
    assert.match(out.lastStepFailed?.error ?? "", /presupuesto/);
    assert.equal(out.systemSpecGraph, undefined);
    assert.equal(out.specContent, undefined);
  });

  it("un clarifier que nunca responde falla rápido sin llamar al arquitecto", async () => {
    let architectCalled = false;
    const llm = {
      invoke: async (messages: Array<{ content: unknown }>) => {
        const sys = String(messages[0]?.content ?? "");
        if (sys.includes("Arquitecto")) architectCalled = true;
        return new Promise(() => {});
      },
    } as unknown as InvokableLlm;
    const out = await createMddGraphV2({
      llm,
      budgets: { clarifierMs: 100 },
      invokeOverrides: fast,
    }).invoke({ dbgaContent: "brief" });
    assert.equal(out.lastStepFailed?.node, "clarifier");
    assert.match(out.lastStepFailed?.error ?? "", /presupuesto/);
    assert.equal(architectCalled, false);
  });

  it("un auditor que nunca responde no invalida el MDD ya compilado", async () => {
    const llm = {
      invoke: async (messages: Array<{ content: unknown }>) => {
        const sys = String(messages[0]?.content ?? "");
        if (sys.includes("Auditor de Dominio")) return new Promise(() => {});
        return new AIMessage(JSON.stringify(route(sys, validSpec)));
      },
    } as unknown as InvokableLlm;
    const out = await createMddGraphV2({
      llm,
      budgets: { auditorMs: 100 },
      invokeOverrides: fast,
    }).invoke({ dbgaContent: "brief" });
    assert.equal(out.lastStepFailed, undefined);
    assert.ok((out.mddDraft ?? "").length > 0);
    assert.equal(out.auditorRan, true);
  });

  it("usa un LLM distinto por nodo (clarifierLlm / architectLlm / auditorLlm)", async () => {
    const seen: string[] = [];
    const make = (name: string) =>
      ({
        invoke: async (messages: Array<{ content: unknown }>) => {
          seen.push(name);
          return new AIMessage(JSON.stringify(route(String(messages[0]?.content ?? ""), validSpec)));
        },
      }) as unknown as InvokableLlm;
    await createMddGraphV2({
      llm: make("base"),
      clarifierLlm: make("clarifier"),
      architectLlm: make("architect"),
      auditorLlm: make("auditor"),
    }).invoke({ dbgaContent: "brief" });
    assert.deepEqual(seen, ["clarifier", "architect", "auditor"]);
  });
});

describe("streamMddV2Progress", () => {
  async function* fakeStream(chunks: unknown[]) {
    for (const c of chunks) yield c;
  }

  it("emite progress activo al iniciar y antes de done de cada nodo", async () => {
    const chunks = [
      ["values", { dbgaContent: "b" }],
      ["updates", { clarifier: { clarifiedScope: "s" } }],
      ["values", { dbgaContent: "b", clarifiedScope: "s" }],
      ["updates", { architect_structured: {} }],
      ["updates", { deterministic_compiler: {} }],
      ["updates", { domain_auditor: { auditorRan: true } }],
      ["values", { dbgaContent: "b", auditorRan: true }],
    ];
    const events: Array<{ agent: string; phase: string }> = [];
    const gen = streamMddV2Progress(fakeStream(chunks), () => null, { dbgaContent: "b" } as never);
    let step = await gen.next();
    while (!step.done) {
      events.push({ agent: step.value.agent, phase: step.value.phase });
      step = await gen.next();
    }
    assert.equal(events[0].phase, "active", "el primer evento es el inicio del clarifier");
    // cada nodo: su "active" aparece antes que su "done"
    const phases = events.map((e) => e.phase);
    assert.deepEqual(phases, ["active", "done", "active", "done", "active", "done", "active", "done"]);
    assert.equal(step.value.auditorRan, true);
  });

  it("usa el nodo pendiente del tracker cuando existe", async () => {
    const chunks = [["updates", { clarifier: {} }]];
    const events: Array<{ phase: string }> = [];
    const gen = streamMddV2Progress(fakeStream(chunks), () => "architect_structured", {} as never);
    let step = await gen.next();
    while (!step.done) {
      events.push({ phase: step.value.phase });
      step = await gen.next();
    }
    assert.deepEqual(events.map((e) => e.phase), ["active", "done", "active"]);
  });
});

describe("createMddV2NodeLlms — tope de tokens por nodo", () => {
  it("aplica maxTokensOverride y temperatura estructural a cada nodo", () => {
    const calls: Array<{ opts: Record<string, unknown> | undefined }> = [];
    const build = ((_: unknown, opts?: Record<string, unknown>) => {
      calls.push({ opts });
      return { id: calls.length } as never;
    }) as never;
    const rt = {} as UserLLMRuntime;
    const llms = createMddV2NodeLlms(rt, rt, build);
    assert.equal(calls.length, 3);
    assert.equal(calls[0].opts?.maxTokensOverride, MDD_V2_NODE_MAX_TOKENS.clarifier);
    assert.equal(calls[1].opts?.maxTokensOverride, MDD_V2_NODE_MAX_TOKENS.architect);
    assert.equal(calls[2].opts?.maxTokensOverride, MDD_V2_NODE_MAX_TOKENS.auditor);
    assert.equal(calls[2].opts?.outputTokenPurpose, "auditor");
    for (const c of calls) assert.equal(c.opts?.temperature, MDD_V2_TEMPERATURE);
    assert.ok(MDD_V2_NODE_MAX_TOKENS.clarifier < MDD_V2_NODE_MAX_TOKENS.auditor);
    assert.ok(MDD_V2_NODE_MAX_TOKENS.auditor < MDD_V2_NODE_MAX_TOKENS.architect);
    assert.ok(llms.clarifierLlm && llms.architectLlm && llms.auditorLlm);
  });
});

describe("createMddGraphV2 — patrones SSOT y red de seguridad Outbox", () => {
  it("inyecta entidad OutboxEvent (outbox_events) y ADR-OUTBOX cuando outbox-pattern está activo y el arquitecto lo omitió", async () => {
    const { llm } = fakeLlm((sys) => route(sys, validSpec));
    const out = await createMddGraphV2({ llm }).invoke({
      dbgaContent: "brief",
      governancePatternsBlock: "- **Outbox Pattern**",
      activePatternIds: ["outbox-pattern", "circuit-breaker"],
    });
    assert.ok(out.systemSpecGraph);
    assert.ok(
      out.systemSpecGraph.entities.some((e) => e.tableName === "outbox_events"),
      "debe incluir outbox_events en entities",
    );
    assert.ok(
      out.systemSpecGraph.adrs.some((a) => a.id === "ADR-OUTBOX"),
      "debe incluir ADR-OUTBOX en adrs",
    );
    assert.match(out.mddDraft ?? "", /model OutboxEvent/);
    assert.match(out.mddDraft ?? "", /@@map\("outbox_events"\)/);
    assert.ok(
      (out.auditorGaps ?? []).some((g) => g.refs.includes("circuit-breaker")),
      "el auditor debe reportar circuit-breaker sin ADR",
    );
  });

  it("ensureHighSecurityAuditFieldsInSpec inyecta ip_address y user_agent en AuditLog cuando aplica high_security", () => {
    const spec = systemSpecGraphSchema.parse({
      projectName: "SecureSaaS",
      summary: "Plataforma segura",
      technicalMetadata: ["high_security"],
      entities: [
        {
          name: "AuditLog",
          tableName: "audit_logs",
          primaryKey: "id",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [] },
            { name: "action", type: "String", required: true, constraints: [] },
          ],
        },
      ],
    });
    const out = ensureHighSecurityAuditFieldsInSpec(spec);
    const audit = out.entities.find((e) => e.name === "AuditLog")!;
    assert.ok(audit.fields.some((f) => f.name === "ip_address"));
    assert.ok(audit.fields.some((f) => f.name === "user_agent"));
  });

  it("CL-01 / Paso 6: omite distribution/edition del schema en briefs de edición única y los inyecta en briefs Open Core", () => {
    assert.equal(detectMultiEditionIntent("SaaS comercial B2B de facturación"), false);
    assert.equal(detectMultiEditionIntent("Producto Open Core con edición gratuita y edición comercial"), true);

    const singlePrompt = buildSystemSpecSchemaPrompt({ includeDistribution: false });
    assert.equal(singlePrompt.includes('"distribution"'), false);
    assert.equal(singlePrompt.includes('"edition"'), false);

    const multiPrompt = buildSystemSpecSchemaPrompt({ includeDistribution: true });
    assert.equal(multiPrompt.includes('"distribution"'), true);
    assert.equal(multiPrompt.includes('"edition"'), true);
    assert.match(multiPrompt, /Reglas de Distribución Multi-Edición/);
  });

  it("propaga userInstruction y existingSystemSpecGraph al arquitecto y omite llamada LLM del clarificador", async () => {
    const architectHumanPrompts: string[] = [];
    let clarifierCalled = false;
    const llm = {
      invoke: async (messages: Array<{ content: unknown }>) => {
        const sys = String(messages[0]?.content ?? "");
        const human = String(messages[1]?.content ?? "");
        if (sys.includes("Clarificador")) {
          clarifierCalled = true;
          return new AIMessage(JSON.stringify({ needsInput: false, questions: [], clarifiedScope: "ok" }));
        }
        if (sys.includes("Auditor de Dominio")) {
          return new AIMessage(JSON.stringify({ summary: "ok", gaps: [] }));
        }
        architectHumanPrompts.push(human);
        return new AIMessage(JSON.stringify(validSpec));
      },
    } as unknown as InvokableLlm;

    const existing = systemSpecGraphSchema.parse(validSpec);
    const out = await createMddGraphV2({ llm }).invoke({
      dbgaContent: "brief original",
      userInstruction: "En Membership usa @@unique([tenant_id, user_id]) en vez de @@index",
      existingSystemSpecGraph: existing,
      autonomous: true,
    });

    assert.equal(clarifierCalled, false, "no debe invocar el LLM del clarificador al refinar un grafo existente");
    assert.equal(architectHumanPrompts.length, 1);
    assert.match(architectHumanPrompts[0]!, /Instrucción directa del usuario/);
    assert.match(architectHumanPrompts[0]!, /@@unique\(\[tenant_id, user_id\]\)/);
    assert.match(architectHumanPrompts[0]!, /SystemSpecGraph actual \(base a modificar\)/);
    assert.ok(out.systemSpecGraph);
  });

  it("conserva x-calculado al refinar aunque el arquitecto lo omita", async () => {
    const withEndpoint = (mark: Record<string, unknown>) => ({
      ...validSpec,
      endpoints: [
        { path: "/vista", method: "GET", responseSchema: { type: "object", properties: { truncado: { type: "boolean", ...mark } } } },
      ],
    });
    const llm = {
      invoke: async (messages: Array<{ content: unknown }>) =>
        new AIMessage(
          JSON.stringify(
            String(messages[0]?.content ?? "").includes("Auditor de Dominio") ? { summary: "ok", gaps: [] } : withEndpoint({}),
          ),
        ),
    } as unknown as InvokableLlm;
    const out = await createMddGraphV2({ llm }).invoke({
      dbgaContent: "brief",
      userInstruction: "Ajusta el resumen",
      existingSystemSpecGraph: systemSpecGraphSchema.parse(withEndpoint({ "x-calculado": true })),
      autonomous: true,
    });
    assert.equal(out.systemSpecGraph?.endpoints[0]?.responseSchema?.properties?.truncado?.["x-calculado"], true);
  });
});
