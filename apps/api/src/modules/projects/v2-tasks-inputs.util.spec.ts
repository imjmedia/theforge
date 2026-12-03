import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { systemSpecGraphSchema } from "@theforge/shared-types";
import { extractHttpEndpointsFromMarkdown } from "../ui-mcp/api-contract-endpoints.util.js";
import { compileV2ApiContractsForTasks } from "./v2-tasks-inputs.util.js";

describe("compileV2ApiContractsForTasks", () => {
  it("devuelve el OpenAPI compilado de un grafo válido", () => {
    const yaml = compileV2ApiContractsForTasks(systemSpecGraphSchema.parse({ projectName: "Demo" }));
    assert.ok(yaml && /openapi/i.test(yaml));
  });

  it("antepone la tabla de endpoints que el checklist sabe leer", () => {
    const graph = systemSpecGraphSchema.parse({
      projectName: "Demo",
      endpoints: [{ method: "GET", path: "/orders", summary: "Lista pedidos" }],
    });
    const out = compileV2ApiContractsForTasks(graph);
    assert.ok(out);
    assert.match(out, /^\| Método \| Ruta \|/);
    assert.ok(extractHttpEndpointsFromMarkdown(out).some((e) => e.method === "GET" && e.path === "/orders"));
  });

  it("devuelve null sin grafo o con un grafo inválido", () => {
    assert.equal(compileV2ApiContractsForTasks(null), null);
    assert.equal(compileV2ApiContractsForTasks(undefined), null);
    assert.equal(compileV2ApiContractsForTasks({ summary: "sin projectName" }), null);
    assert.equal(compileV2ApiContractsForTasks("texto"), null);
  });
});
