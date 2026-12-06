import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  systemSpecGraphSchema,
  type SystemSpecGraph,
} from "../system-spec/system-spec-graph.schema.js";
import {
  computeSystemSpecQuality,
  evaluateSystemSpecSemaphore,
} from "./evaluate-system-spec.js";
import { mddSemaphoreVerdictSchema } from "./verdict.schema.js";

function buildCompleteSystemSpec(): SystemSpecGraph {
  return systemSpecGraphSchema.parse({
    projectName: "LedgerCore",
    summary: "Plataforma de conciliación de facturas B2B.",
    scope: {
      inScope: ["Gestión de clientes", "Emisión de facturas", "Conciliación de pagos"],
      outOfScope: ["Facturación electrónica SAT CFDI 4.0", "App móvil nativa"],
      actors: [
        { name: "admin", description: "Administrador de finanzas" },
        { name: "analyst", description: "Analista contable" },
      ],
    },
    stack: {
      runtime: "Node.js 22",
      backendFramework: "NestJS 11",
      frontendFramework: "React 19",
      database: "PostgreSQL 16",
      orm: "Prisma",
      packageManager: "pnpm",
      packages: [{ name: "@nestjs/common", version: "11.0.0", purpose: "API HTTP" }],
    },
    technicalMetadata: ["high_security", "cicd_pipeline"],
    entities: [
      {
        name: "Customer",
        tableName: "customers",
        primaryKey: "id",
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [] },
          { name: "taxId", type: "String", required: true, constraints: [{ type: "unique" }] },
        ],
      },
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
            constraints: [
              {
                type: "foreign_key",
                reference: { entity: "Customer", field: "id", onDelete: "CASCADE" },
              },
            ],
          },
          { name: "amountCents", type: "Int", required: true, constraints: [] },
        ],
      },
    ],
    endpoints: [
      {
        path: "/api/invoices",
        method: "POST",
        description: "Crear factura",
        authRequired: true,
        rolesAllowed: ["admin"],
        targetEntity: "Invoice",
      },
    ],
    screens: [
      {
        id: "SCR-INV-LIST",
        name: "Facturas",
        route: "/invoices",
        authRequired: true,
        entities: ["Invoice", "Customer"],
      },
    ],
    invariants: [
      {
        id: "INV-01",
        title: "Monto positivo",
        rule: "amountCents debe ser estrictamente mayor que 0",
        entities: ["Invoice"],
      },
    ],
    security: {
      authStrategy: "JWT Bearer + RBAC",
      rbacMatrix: [
        { role: "admin", resource: "invoices", actions: ["create", "read", "update", "delete"] },
        { role: "analyst", resource: "invoices", actions: ["read"] },
      ],
    },
    infra: {
      envVars: [
        {
          name: "DATABASE_URL",
          required: true,
          example: "postgresql://user:pass@localhost:5432/app",
        },
      ],
      services: [{ name: "postgres", image: "postgres:16-alpine", ports: ["5432:5432"] }],
      healthCheckPath: "/health",
    },
    adrs: [
      {
        id: "ADR-001",
        title: "Montos en centavos enteros",
        decision: "Almacenar amountCents como Int",
        rationale: "Evitar errores de redondeo de punto flotante.",
      },
    ],
  });
}

describe("evaluateSystemSpecSemaphore", () => {
  it("grafo completo y consistente → status green y deliverablesGate.allowed true", () => {
    const spec = buildCompleteSystemSpec();
    const verdict = evaluateSystemSpecSemaphore(spec);

    assert.doesNotThrow(() => mddSemaphoreVerdictSchema.parse(verdict));
    assert.equal(verdict.version, 1);
    assert.equal(verdict.status, "green");
    assert.ok(verdict.headline >= 90);
    assert.equal(verdict.components.mddQuality, 100);
    assert.equal(verdict.deliverablesGate.allowed, true);
    assert.deepEqual(verdict.reasons, []);
  });

  it("grafo con FK rota → status red con reasons claros y gate bloqueado", () => {
    const base = buildCompleteSystemSpec();
    const brokenFk = systemSpecGraphSchema.parse({
      ...base,
      entities: [
        base.entities[0]!,
        {
          name: "Invoice",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [] },
            {
              name: "customerId",
              type: "UUID",
              required: true,
              constraints: [
                {
                  type: "foreign_key",
                  reference: { entity: "MissingCustomer", field: "id" },
                },
              ],
            },
          ],
        },
      ],
    });

    const verdict = evaluateSystemSpecSemaphore(brokenFk);
    assert.equal(verdict.status, "red");
    assert.equal(verdict.deliverablesGate.allowed, false);
    assert.ok(verdict.reasons.some((r) => r.includes("MissingCustomer")));
  });

  it("grafo con rol no declarado en rbacMatrix → status red con reasons claros", () => {
    const base = buildCompleteSystemSpec();
    const brokenRole = systemSpecGraphSchema.parse({
      ...base,
      endpoints: [
        {
          ...base.endpoints[0]!,
          rolesAllowed: ["undeclared_auditor"],
        },
      ],
    });

    const verdict = evaluateSystemSpecSemaphore(brokenRole);
    assert.equal(verdict.status, "red");
    assert.equal(verdict.deliverablesGate.allowed, false);
    assert.ok(verdict.reasons.some((r) => r.includes("undeclared_auditor")));
  });

  it("grafo mínimo sin invariantes/seguridad/infra → puntaje degradado (red o yellow, nunca green)", () => {
    const minimal = systemSpecGraphSchema.parse({
      projectName: "MinimalApp",
      scope: {
        inScope: ["Gestión básica de ítems"],
        outOfScope: ["Reportes avanzados"],
      },
      entities: [
        {
          name: "Item",
          fields: [{ name: "id", type: "UUID", required: true, constraints: [] }],
        },
      ],
      endpoints: [
        {
          path: "/api/items",
          method: "GET",
          authRequired: false,
          targetEntity: "Item",
        },
      ],
      invariants: [],
      security: {
        authStrategy: "",
        rbacMatrix: [],
      },
      infra: {
        envVars: [],
        services: [],
      },
    });

    const quality = computeSystemSpecQuality(minimal);
    assert.ok(quality < 90, `quality esperado < 90, recibido ${quality}`);

    const verdict = evaluateSystemSpecSemaphore(minimal);
    assert.notEqual(verdict.status, "green");
    assert.ok(verdict.status === "red" || verdict.status === "yellow");
    assert.ok(verdict.headline < 90);
    assert.equal(verdict.deliverablesGate.allowed, false);
  });

  it("respeta opts (profile, source, requireGreenForDeliverables, hasTasks)", () => {
    const base = buildCompleteSystemSpec();
    const degraded = systemSpecGraphSchema.parse({
      ...base,
      invariants: [],
      infra: { envVars: [] },
    });

    const verdict = evaluateSystemSpecSemaphore(degraded, {
      profile: "MEDIUM",
      source: "draft",
      requireGreenForDeliverables: false,
      hasTasks: true,
    });

    assert.equal(verdict.source, "draft");
    assert.equal(verdict.deliverablesGate.rule, "low_medium");
    assert.equal(verdict.deliverablesGate.allowed, true);
    assert.notEqual(verdict.status, "green");
  });

  it("bloquea el semáforo cuando distribution.enabled=true tiene una violación de estratificación", () => {
    const base = buildCompleteSystemSpec();
    const broken = systemSpecGraphSchema.parse({
      ...base,
      distribution: {
        enabled: true,
        defaultEdition: "oss-core",
        editions: [
          { id: "oss-core", name: "Core", license: "Apache-2.0", extends: [] },
          { id: "commercial", name: "Commercial", license: "Proprietary", extends: ["oss-core"] },
        ],
        extensionPoints: [],
      },
      entities: [
        {
          name: "Customer",
          primaryKey: "id",
          edition: "oss-core",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [{ type: "unique" }] },
            {
              name: "plan_id",
              type: "UUID",
              required: false,
              edition: "oss-core",
              constraints: [{ type: "foreign_key", reference: { entity: "CommercialPlan", field: "id" } }],
            },
          ],
        },
        {
          name: "CommercialPlan",
          primaryKey: "id",
          edition: "commercial",
          fields: [{ name: "id", type: "UUID", required: true, edition: "commercial", constraints: [{ type: "unique" }] }],
        },
      ],
      endpoints: [
        { path: "/api/customers", method: "GET", authRequired: false, targetEntity: "Customer", edition: "oss-core" },
      ],
      screens: [],
      invariants: [],
      security: { authStrategy: "JWT Bearer", rbacMatrix: [] },
    });

    const verdict = evaluateSystemSpecSemaphore(broken);
    assert.equal(verdict.deliverablesGate.allowed, false);
    assert.notEqual(verdict.status, "green");
  });
});
