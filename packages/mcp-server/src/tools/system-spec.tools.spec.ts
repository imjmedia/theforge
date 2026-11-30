import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { SYSTEM_SPEC_TOOLS, createSystemSpecHandlers } from "./system-spec.tools.js";

const project = {
  stages: [
    {
      id: "s1", ordinal: 1, workflowStatus: "ACTIVE",
      systemSpecGraph: {
        entities: [{ name: "User", fields: [{ name: "id" }] }, { name: "Order", fields: [] }],
        invariants: [{ id: "I1", rule: "User email unique" }, { id: "I2", rule: "Order total >= 0" }],
        endpoints: [
          { method: "GET", path: "/users", targetEntity: "User", roles: ["ADMIN"], errorCodes: [403] },
          { method: "GET", path: "/orders", targetEntity: "Order" },
        ],
      },
      tasksJson: { tasks: [{ id: "T1", title: "Implement User model", status: "done" }, { id: "T2", title: "Add User API", targetFiles: ["users.controller.ts"] }] },
    },
  ],
};
const api = {
  get: async () => project, post: async () => ({}), patch: async () => ({}), delete: async () => ({}),
  fetchAllowStatuses: async () => ({ status: 200, data: {} }),
} as never;
const h = createSystemSpecHandlers(api);

describe("system-spec JIT tools", () => {
  test("handlers para cada tool", () => {
    for (const t of SYSTEM_SPEC_TOOLS) assert.equal(typeof h[t.name], "function");
  });
  test("get_entity_contract filtra", async () => {
    const r = JSON.parse(await h.get_entity_contract({ projectId: "p", entityName: "user" }));
    assert.equal(r.invariants.length, 1);
    assert.equal(r.endpoints.length, 1);
  });
  test("get_entity_contract inexistente lista disponibles", async () => {
    const r = JSON.parse(await h.get_entity_contract({ projectId: "p", entityName: "X" }));
    assert.deepEqual(r.availableEntities, ["User", "Order"]);
  });
  test("get_endpoint_contract", async () => {
    const r = JSON.parse(await h.get_endpoint_contract({ projectId: "p", path: "/users", method: "get" }));
    assert.equal(r.endpoints[0].roles[0], "ADMIN");
  });
  test("get_task_context primera pendiente", async () => {
    const r = JSON.parse(await h.get_task_context({ projectId: "p" }));
    assert.equal(r.task.id, "T2");
    assert.equal(r.contracts.entities.length, 1);
    assert.equal(r.contracts.endpoints.length, 1);
  });
  test("get_spec_engine_migration_preview llama a la API y devuelve el JSON", async () => {
    const calls: string[] = [];
    const h2 = createSystemSpecHandlers({
      ...(api as object),
      get: async (path: string) => {
        calls.push(path);
        return { eligible: true };
      },
    } as never);
    const r = JSON.parse(await h2.get_spec_engine_migration_preview({ projectId: "p 1" }));
    assert.deepEqual(r, { eligible: true });
    assert.deepEqual(calls, ["/projects/p%201/spec-engine/migration-preview"]);
  });
  test("get_spec_engine_migration_preview valida projectId y no expone escrituras", async () => {
    const r = JSON.parse(await h.get_spec_engine_migration_preview({}));
    assert.match(r.error, /Argumentos inválidos/);
    assert.equal(h.migrate_spec_engine, undefined);
  });
});
