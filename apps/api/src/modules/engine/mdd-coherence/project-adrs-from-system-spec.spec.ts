import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listProjectAdrsFromSystemSpec, mergeProjectAdrs } from "./project-adrs-from-governance.util.js";

describe("listProjectAdrsFromSystemSpec", () => {
  it("mapea los ADRs del grafo V2 al formato del panel", () => {
    const out = listProjectAdrsFromSystemSpec({
      adrs: [{ id: "ADR-1", title: "Usar PostgreSQL", decision: "PostgreSQL 16", rationale: "Consistencia transaccional" }],
    });
    assert.deepEqual(out, [
      { title: "Usar PostgreSQL", context: "Consistencia transaccional", consequence: "PostgreSQL 16", status: "Accepted" },
    ]);
  });

  it("tolera grafo nulo, sin adrs o con entradas inválidas", () => {
    assert.deepEqual(listProjectAdrsFromSystemSpec(null), []);
    assert.deepEqual(listProjectAdrsFromSystemSpec("x"), []);
    assert.deepEqual(listProjectAdrsFromSystemSpec({}), []);
    assert.deepEqual(listProjectAdrsFromSystemSpec({ adrs: "no" }), []);
    assert.deepEqual(listProjectAdrsFromSystemSpec({ adrs: [null, 3, { title: "  " }, { decision: "sin título" }] }), []);
  });
});

describe("mergeProjectAdrs", () => {
  const gov = { title: "Patrón SSOT: X", context: "c", consequence: "k", status: "Accepted" };
  it("une gobernanza y grafo sin duplicar por título (sin distinguir mayúsculas)", () => {
    const graph = [
      { title: "patrón ssot: x", context: "otro", consequence: "otro", status: "Accepted" },
      { title: "Usar Redis", context: "r", consequence: "d", status: "Accepted" },
    ];
    const merged = mergeProjectAdrs([gov], graph);
    assert.deepEqual(merged.map((a) => a.title), ["Patrón SSOT: X", "Usar Redis"]);
    assert.equal(merged[0], gov);
  });
});
