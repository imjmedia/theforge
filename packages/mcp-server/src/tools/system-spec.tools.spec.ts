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
  test("get_task_context primera pendiente incluye verificationCommands", async () => {
    const r = JSON.parse(await h.get_task_context({ projectId: "p" }));
    assert.equal(r.task.id, "T2");
    assert.equal(r.contracts.entities.length, 1);
    assert.equal(r.contracts.endpoints.length, 1);
    assert.ok(Array.isArray(r.verificationCommands));
    assert.ok(r.verificationCommands.length >= 2);
    assert.ok(r.verificationCommands.some((c: { kind: string }) => c.kind === "endpoint"));
  });
  test("propose_spec_delta registra delta estructurado en cola HITL documentation-gaps", async () => {
    const posts: Array<{ path: string; body: unknown }> = [];
    const h2 = createSystemSpecHandlers({
      ...(api as object),
      post: async (path: string, body: unknown) => {
        posts.push({ path, body });
        return { id: "gap-1", pendingApproval: true };
      },
    } as never);
    const r = JSON.parse(
      await h2.propose_spec_delta({
        projectId: "p",
        targetSection: "entities",
        operation: "update",
        targetName: "User",
        reason: "User necesita campo phoneVerifiedAt para cumplir flujo OTP en producción.",
        proposedPatch: { addField: { name: "phoneVerifiedAt", type: "datetime" } },
        evidence: { taskId: "T2", codePaths: ["apps/api/src/users/users.service.ts"] },
      }),
    );
    assert.equal(r.ok, true);
    assert.equal(r.gapId, "gap-1");
    assert.equal(r.pendingApproval, true);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].path, "/projects/p/stages/s1/documentation-gaps");
  });
  test("propose_spec_delta rechaza update sobre entidad inexistente", async () => {
    const r = JSON.parse(
      await h.propose_spec_delta({
        projectId: "p",
        targetSection: "entities",
        operation: "update",
        targetName: "NonExistent",
        reason: "Intento de actualizar entidad que no existe en SystemSpecGraph.",
      }),
    );
    assert.match(r.error, /no existe/);
    assert.deepEqual(r.availableEntities, ["User", "Order"]);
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

  test("CL-20: get_entity_contract y get_endpoint_contract con edition=oss-core ocultan entidades, campos y endpoints comerciales", async () => {
    const multiProject = {
      id: "p-oc",
      stages: [
        {
          id: "s-oc",
          ordinal: 1,
          workflowStatus: "ACTIVE",
          systemSpecGraph: {
            version: "2.0.0",
            projectName: "ForgeOpenCore",
            distribution: {
              enabled: true,
              defaultEdition: "oss-core",
              editions: [
                { id: "oss-core", name: "OSS Core", license: "Apache-2.0", extends: [] },
                { id: "commercial", name: "Commercial", license: "Proprietary", extends: ["oss-core"] },
              ],
              extensionPoints: [],
            },
            entities: [
              {
                name: "User",
                edition: "oss-core",
                fields: [
                  { name: "id", type: "UUID", required: true, constraints: [] },
                  { name: "stripe_customer_id", type: "String", required: false, edition: "commercial", constraints: [] },
                ],
              },
              {
                name: "BillingSubscription",
                edition: "commercial",
                fields: [{ name: "id", type: "UUID", required: true, edition: "commercial", constraints: [] }],
              },
            ],
            endpoints: [
              { method: "GET", path: "/api/users", authRequired: false, targetEntity: "User", edition: "oss-core" },
              { method: "POST", path: "/api/billing/checkout", authRequired: true, targetEntity: "BillingSubscription", edition: "commercial" },
            ],
          },
        },
      ],
    };
    const hOc = createSystemSpecHandlers({
      get: async () => multiProject,
      post: async () => ({}),
    } as never);

    const blocked = JSON.parse(
      await hOc.get_entity_contract({ projectId: "p-oc", entityName: "BillingSubscription", edition: "oss-core" }),
    );
    assert.match(blocked.error, /no disponible en la edición 'oss-core'/);
    assert.deepEqual(blocked.availableEntities, ["User"]);

    const userOss = JSON.parse(
      await hOc.get_entity_contract({ projectId: "p-oc", entityName: "User", edition: "oss-core" }),
    );
    assert.equal(userOss.edition, "oss-core");
    assert.deepEqual(
      userOss.entity.fields.map((f: { name: string }) => f.name),
      ["id"],
    );

    const epBlocked = JSON.parse(
      await hOc.get_endpoint_contract({ projectId: "p-oc", path: "/api/billing/checkout", edition: "oss-core" }),
    );
    assert.match(epBlocked.error, /no disponible en la edición 'oss-core'/);
    assert.deepEqual(epBlocked.availableEndpoints, ["GET /api/users"]);

    const badEd = JSON.parse(
      await hOc.get_entity_contract({ projectId: "p-oc", entityName: "User", edition: "unknown" }),
    );
    assert.equal(badEd.code, "INVALID_EDITION");
  });
});
