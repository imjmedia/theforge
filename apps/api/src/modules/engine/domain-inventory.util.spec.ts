import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDomainInventory, isStackTechName, suggestEntitiesFromProse } from "./domain-inventory.util.js";

describe("tecnologías del stack no son entidades", () => {
  const brd = ["## Stack", "- Python", "- React", "- Vite", "- documentos"].join("\n");

  it("isStackTechName reconoce singular y plural", () => {
    assert.equal(isStackTechName("python"), true);
    assert.equal(isStackTechName("Vites"), true);
    assert.equal(isStackTechName("documentos"), false);
  });

  it("suggestEntitiesFromProse descarta python/react/vite y conserva entidades reales", () => {
    const out = suggestEntitiesFromProse(brd);
    for (const t of ["python", "react", "vite"]) assert.ok(!out.includes(t), t);
    assert.ok(out.includes("documentos"));
  });

  it("buildDomainInventory no genera filas CRUD para tecnologías", () => {
    const names = buildDomainInventory({ brdMarkdown: brd }).crudMatrix.map((r) => r.entity);
    for (const t of ["python", "react", "vite"]) assert.ok(!names.includes(t), t);
  });
});

describe("isStackTechName (dependencias fijadas)", () => {
  it("bullmq, dokploy, jwt y stripe no son entidades", () => {
    for (const t of ["bullmq", "dokploy", "jwt", "stripe"]) assert.equal(isStackTechName(t), true);
  });
});
