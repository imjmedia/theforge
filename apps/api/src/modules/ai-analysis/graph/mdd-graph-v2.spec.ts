import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { createMddGraphV2 } from "./mdd-graph-v2.js";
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
