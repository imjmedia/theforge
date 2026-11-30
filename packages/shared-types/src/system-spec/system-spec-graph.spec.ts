import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  systemSpecGraphSchema,
  systemSpecGraphToPag,
  validateSystemSpecGraph,
} from "./system-spec-graph.schema.js";

function buildSampleSystemSpec() {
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
      packages: [
        { name: "@nestjs/common", version: "11.0.0", purpose: "API HTTP" },
        { name: "zod", version: "3.23.8", purpose: "Validación" },
      ],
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
        requestSchema: {
          type: "object",
          required: ["customerId", "amountCents"],
          properties: {
            customerId: { type: "string", format: "uuid" },
            amountCents: { type: "integer" },
          },
        },
        responseSchema: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string", format: "uuid" } },
        },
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
        gherkin: "Given amountCents <= 0 When POST /api/invoices Then 400",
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
        { name: "DATABASE_URL", required: true, example: "postgresql://user:pass@localhost:5432/app" },
      ],
      services: [
        { name: "postgres", image: "postgres:16-alpine", ports: ["5432:5432"] },
      ],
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

describe("systemSpecGraphSchema + validateSystemSpecGraph", () => {
  it("valida un SystemSpecGraph completo y proyecta lossless a PAG", () => {
    const spec = buildSampleSystemSpec();
    const res = validateSystemSpecGraph(spec);
    assert.equal(res.ok, true);
    assert.deepEqual(res.errors, []);
    assert.deepEqual(res.warnings, []);

    const pag = systemSpecGraphToPag(spec);
    assert.equal(pag.version, "1.0.0");
    assert.equal(pag.projectName, "LedgerCore");
    assert.equal(pag.entities.length, 2);
    assert.equal(pag.endpoints.length, 1);
    assert.equal(pag.stack.orm, "Prisma");
  });

  it("detecta entidades inexistentes en invariantes/pantallas y roles fuera de rbacMatrix", () => {
    const base = buildSampleSystemSpec();
    const broken = systemSpecGraphSchema.parse({
      ...base,
      invariants: [{ id: "INV-X", title: "Rota", rule: "Algo", entities: ["GhostEntity"] }],
      screens: [{ id: "SCR-X", name: "Rota", route: "/x", entities: ["GhostScreenEntity"] }],
      endpoints: [
        {
          ...base.endpoints[0],
          rolesAllowed: ["super_ghost"],
        },
      ],
      scope: { ...base.scope, outOfScope: [] },
    });

    const res = validateSystemSpecGraph(broken);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes("GhostEntity")));
    assert.ok(res.errors.some((e) => e.includes("GhostScreenEntity")));
    assert.ok(res.errors.some((e) => e.includes("super_ghost")));
    assert.ok(res.warnings.some((w) => w.includes("outOfScope")));
  });
});
