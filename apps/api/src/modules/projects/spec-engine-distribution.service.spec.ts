import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConflictException, UnprocessableEntityException } from "@nestjs/common";
import { createDistributionFromPreset, systemSpecGraphSchema } from "@theforge/shared-types";
import { SpecEngineDistributionService } from "./spec-engine-distribution.service.js";

function makeBaseSpec() {
  return systemSpecGraphSchema.parse({
    projectName: "OpenForge",
    entities: [
      {
        name: "User",
        tableName: "users",
        primaryKey: "id",
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [{ type: "unique" }] },
          { name: "email", type: "String", required: true, constraints: [{ type: "unique" }] },
          { name: "stripe_id", type: "String", required: false, constraints: [] },
        ],
      },
      {
        name: "Subscription",
        tableName: "subscriptions",
        primaryKey: "id",
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [{ type: "unique" }] },
          {
            name: "user_id",
            type: "UUID",
            required: true,
            constraints: [{ type: "foreign_key", reference: { entity: "User", field: "id" } }],
          },
        ],
      },
    ],
    endpoints: [
      { path: "/api/v1/users", method: "GET", authRequired: false, targetEntity: "User" },
      { path: "/api/v1/billing", method: "POST", authRequired: false, targetEntity: "Subscription" },
    ],
    services: [
      { name: "core-api", layer: "backend_module", handledEndpoints: ["/api/v1/users"], dependencies: [] },
      { name: "billing-api", layer: "backend_module", handledEndpoints: ["/api/v1/billing"], dependencies: ["core-api"] },
    ],
  });
}

function makeHarness(initialSpec = makeBaseSpec(), specEngineVersion = "V2") {
  let stageRow = {
    id: "stage-1",
    ordinal: 1,
    workflowStatus: "ACTIVE",
    systemSpecGraph: initialSpec as unknown,
    architectureGraph: null as unknown,
    mddContent: null as string | null,
    specContent: null as string | null,
    updatedAt: new Date("2026-12-05T10:00:00.000Z"),
  };
  const syncCalls: Array<{ projectId: string; stageId: string; reason?: string }> = [];

  const prisma = {
    project: {
      findUnique: async () => ({
        id: "proj-1",
        specEngineVersion,
        stages: [stageRow],
      }),
    },
    stage: {
      updateMany: async (args: { where: { id: string; updatedAt: Date }; data: Record<string, unknown> }) => {
        if (args.where.id !== stageRow.id || args.where.updatedAt.getTime() !== stageRow.updatedAt.getTime()) {
          return { count: 0 };
        }
        stageRow = {
          ...stageRow,
          ...args.data,
          updatedAt: new Date(stageRow.updatedAt.getTime() + 1000),
        };
        return { count: 1 };
      },
      findUnique: async () => ({ id: stageRow.id, updatedAt: stageRow.updatedAt }),
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma),
  };

  const semaphoreSync = {
    syncFromPersisted: async (projectId: string, stageId: string, opts?: { reason?: string }) => {
      syncCalls.push({ projectId, stageId, reason: opts?.reason });
      return { status: "green", precisionScore: 95, changed: true };
    },
  };

  return {
    service: new SpecEngineDistributionService(prisma as never, semaphoreSync as never),
    getStage: () => stageRow,
    syncCalls,
  };
}

describe("SpecEngineDistributionService", () => {
  it("GET devuelve estado inicial desactivado y resumen de nodos", async () => {
    const { service } = makeHarness();
    const res = await service.getDistribution("proj-1");
    assert.equal(res.enabled, false);
    assert.equal(res.distribution, null);
    assert.equal(res.nodesSummary.entities.length, 2);
    assert.equal(res.nodesSummary.entityFields.length, 5);
    assert.equal(res.validation.ok, true);
  });

  it("PATCH aplica preset Open Core + nodeEditions, recompila MDD/SPEC/PAG y sincroniza semáforo vía single-writer", async () => {
    const { service, getStage, syncCalls } = makeHarness();
    const dist = createDistributionFromPreset("open-core");
    const out = await service.updateDistribution("proj-1", {
      expectedUpdatedAt: "2026-12-05T10:00:00.000Z",
      distribution: dist,
      nodeEditions: {
        entities: { Subscription: "commercial" },
        entityFields: {
          "User.stripe_id": "commercial",
          "Subscription.id": "commercial",
          "Subscription.user_id": "commercial",
        },
        endpoints: { "POST /api/v1/billing": "commercial" },
        services: { "billing-api": "commercial" },
      },
    });
    assert.equal(out.enabled, true);
    assert.equal(out.validation.ok, true);
    assert.match(out.hash ?? "", /^[0-9a-f]{64}$/);
    assert.equal(syncCalls.length, 1);
    assert.equal(syncCalls[0]!.reason, "spec-engine-distribution");
    assert.match(getStage().mddContent ?? "", /Frontera de Distribución y Puntos de Extensión/);
    assert.ok(getStage().architectureGraph);
  });

  it("CL-19: PATCH rechaza con 409 STAGE_CONFLICT si expectedUpdatedAt no coincide", async () => {
    const { service } = makeHarness();
    await assert.rejects(
      service.updateDistribution("proj-1", {
        expectedUpdatedAt: "2026-12-05T09:00:00.000Z",
        distribution: createDistributionFromPreset("open-core"),
      }),
      ConflictException,
    );
  });

  it("CL-04 / estratificación: PATCH rechaza con 422 si queda un nodo base apuntando a commercial", async () => {
    const { service, syncCalls } = makeHarness();
    await assert.rejects(
      service.updateDistribution("proj-1", {
        distribution: createDistributionFromPreset("open-core"),
        nodeEditions: {
          // Subscription pasa a commercial pero el endpoint POST /api/v1/billing sigue en oss-core
          entities: { Subscription: "commercial" },
          entityFields: {
            "Subscription.id": "commercial",
            "Subscription.user_id": "commercial",
          },
        },
      }),
      (e: unknown) =>
        e instanceof UnprocessableEntityException &&
        (e.getResponse() as { code: string }).code === "DISTRIBUTION_STRATIFICATION_INVALID",
    );
    assert.equal(syncCalls.length, 0);
  });

  it("Paso 0 pre-MDD (sin systemSpecGraph): GET/PATCH guarda distributionDraft en shortTermContext sin tocar MDD ni semáforo", async () => {
    let stageRow = {
      id: "stage-p0",
      ordinal: 1,
      workflowStatus: "ACTIVE",
      systemSpecGraph: null as unknown,
      shortTermContext: { foo: "bar" } as Record<string, unknown>,
      brdContent: null as string | null,
      updatedAt: new Date("2026-12-05T10:00:00.000Z"),
    };
    const prisma = {
      project: {
        findUnique: async () => ({
          id: "proj-p0",
          name: "ForgeStart",
          specEngineVersion: "V2",
          dbgaContent: "Plataforma Open Core con core de autenticación y módulo comercial de SSO y billing.",
          phase0SummaryContent: null,
          stages: [stageRow],
        }),
      },
      stage: {
        updateMany: async (args: { where: { id: string; updatedAt: Date }; data: Record<string, unknown> }) => {
          if (args.where.updatedAt.getTime() !== stageRow.updatedAt.getTime()) return { count: 0 };
          stageRow = {
            ...stageRow,
            shortTermContext: args.data.shortTermContext as Record<string, unknown>,
            updatedAt: new Date(stageRow.updatedAt.getTime() + 1000),
          };
          return { count: 1 };
        },
        findUnique: async () => ({ id: stageRow.id, updatedAt: stageRow.updatedAt }),
      },
    };
    const aiMock = {
      generateResponse: async () =>
        JSON.stringify({
          rationale: "Separación Open Core sugerida.",
          distribution: {
            enabled: true,
            defaultEdition: "oss-core",
            editions: [
              {
                id: "oss-core",
                name: "Open Source Core",
                license: "Apache-2.0",
                extends: [],
                scopeCriteria: "Autenticación básica y API core.",
              },
              {
                id: "commercial",
                name: "Commercial",
                license: "Proprietary",
                extends: ["oss-core"],
                scopeCriteria: "SSO empresarial y billing Stripe.",
              },
            ],
            extensionPoints: [
              {
                id: "ext-auth",
                name: "AuthProviderPort",
                hostService: "core-api",
                kind: "port_interface",
                contract: "Proveedor de identidad externo",
                allowedEditions: ["commercial"],
              },
            ],
          },
        }),
    };
    const svc = new SpecEngineDistributionService(prisma as never, {} as never, aiMock as never);

    const initial = await svc.getDistribution("proj-p0");
    assert.equal(initial.hasGraph, false);
    assert.equal(initial.enabled, false);

    const suggested = await svc.suggestDistribution("proj-p0", { preset: "open-core" });
    assert.equal(suggested.suggested.defaultEdition, "oss-core");
    assert.match(suggested.suggested.editions[1]!.scopeCriteria ?? "", /SSO/);

    const saved = await svc.updateDistribution("proj-p0", {
      expectedUpdatedAt: initial.stageUpdatedAt,
      distribution: suggested.suggested,
    });
    assert.equal(saved.hasGraph, false);
    assert.equal(saved.enabled, true);
    assert.equal((stageRow.shortTermContext as { foo?: string }).foo, "bar");
    assert.ok((stageRow.shortTermContext as { distributionDraft?: unknown }).distributionDraft);
  });
});
