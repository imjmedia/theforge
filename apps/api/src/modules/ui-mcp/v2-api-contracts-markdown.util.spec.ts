import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { systemSpecGraphSchema } from "@theforge/shared-types";
import { extractHttpEndpointsFromMarkdown } from "./api-contract-endpoints.util.js";
import { buildV2ApiContractsMarkdown } from "./v2-api-contracts-markdown.util.js";

const graph = systemSpecGraphSchema.parse({
  projectName: "Demo",
  endpoints: [
    { method: "GET", path: "/documentos", description: "Lista documentos" },
    { method: "POST", path: "/documentos/{id}/analisis", description: "Analiza" },
  ],
});

describe("buildV2ApiContractsMarkdown", () => {
  it("genera una tabla que extractHttpEndpointsFromMarkdown puede leer", () => {
    const md = buildV2ApiContractsMarkdown(graph);
    assert.ok(md);
    assert.deepEqual(extractHttpEndpointsFromMarkdown(md), [
      { method: "GET", path: "/documentos" },
      { method: "POST", path: "/documentos/{id}/analisis" },
    ]);
  });

  it("devuelve null sin grafo, con grafo inválido o sin endpoints", () => {
    assert.equal(buildV2ApiContractsMarkdown(null), null);
    assert.equal(buildV2ApiContractsMarkdown({ endpoints: "x" }), null);
    assert.equal(
      buildV2ApiContractsMarkdown(systemSpecGraphSchema.parse({ projectName: "Vacío" })),
      null,
    );
  });
});
