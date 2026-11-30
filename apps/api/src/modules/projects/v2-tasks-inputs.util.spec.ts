import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { systemSpecGraphSchema } from "@theforge/shared-types";
import { compileV2ApiContractsForTasks } from "./v2-tasks-inputs.util.js";

describe("compileV2ApiContractsForTasks", () => {
  it("devuelve el OpenAPI compilado de un grafo válido", () => {
    const yaml = compileV2ApiContractsForTasks(systemSpecGraphSchema.parse({ projectName: "Demo" }));
    assert.ok(yaml && /openapi/i.test(yaml));
  });

  it("devuelve null sin grafo o con un grafo inválido", () => {
    assert.equal(compileV2ApiContractsForTasks(null), null);
    assert.equal(compileV2ApiContractsForTasks(undefined), null);
    assert.equal(compileV2ApiContractsForTasks({ summary: "sin projectName" }), null);
    assert.equal(compileV2ApiContractsForTasks("texto"), null);
  });
});
