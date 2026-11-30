import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { systemSpecGraphSchema } from "@theforge/shared-types";
import { compileUnifiedUseCasesAndStoriesMarkdown } from "./v2-commercial-views.util.js";

describe("compileUnifiedUseCasesAndStoriesMarkdown", () => {
  it("fallback sin spec", () => {
    const md = compileUnifiedUseCasesAndStoriesMarkdown(null, { fallbackUseCases: "UC legacy" });
    assert.match(md, /UC legacy/);
    assert.match(compileUnifiedUseCasesAndStoriesMarkdown(null), /Sin SystemSpecGraph/);
  });
  it("compila desde spec de forma determinista", () => {
    const spec = systemSpecGraphSchema.parse({
      projectName: "X",
      scope: { actors: [{ name: "Admin" }] },
      entities: [{ name: "Item", fields: [{ name: "id", type: "string" }] }],
      endpoints: [{ path: "/items", method: "GET", description: "Listar items" }],
      screens: [{ id: "s1", name: "Lista", route: "/items" }],
      invariants: [{ id: "INV-1", title: "T", rule: "R" }],
    });
    const md = compileUnifiedUseCasesAndStoriesMarkdown(spec);
    assert.match(md, /CU-01: Listar items/);
    assert.match(md, /HU-01: Lista/);
    assert.match(md, /INV-1/);
    assert.equal(md, compileUnifiedUseCasesAndStoriesMarkdown(spec));
  });
});
