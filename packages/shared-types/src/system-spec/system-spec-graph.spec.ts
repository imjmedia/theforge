import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectImplementationReadinessGaps } from "./implementation-readiness.js";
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
      {
        path: "/api/invoices",
        method: "GET",
        description: "Listar facturas",
        authRequired: true,
        rolesAllowed: ["admin", "analyst"],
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
    assert.equal(pag.endpoints.length, 2);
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
  it("acepta distribution y edition? en nodos y campos, y rechaza slugs inválidos", () => {
    const valid = systemSpecGraphSchema.safeParse({
      projectName: "MultiEd",
      distribution: {
        enabled: true,
        defaultEdition: "oss-core",
        editions: [
          { id: "oss-core", name: "Core", license: "Apache-2.0", extends: [] },
          { id: "commercial", name: "Commercial", license: "Proprietary", extends: ["oss-core"] },
        ],
      },
      entities: [
        {
          name: "User",
          edition: "oss-core",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [] },
            { name: "sso_id", type: "String", required: false, edition: "commercial", constraints: [] },
          ],
        },
      ],
    });
    assert.equal(valid.success, true);

    const badSlug = systemSpecGraphSchema.safeParse({
      projectName: "MultiEd",
      distribution: {
        enabled: true,
        defaultEdition: "OSS Core",
        editions: [{ id: "OSS Core", name: "Core", license: "Apache-2.0", extends: [] }],
      },
    });
    assert.equal(badSlug.success, false);
  });
});

describe("collectImplementationReadinessGaps", () => {
  it("un grafo con versiones, rol y eventos declarados no genera huecos", () => {
    assert.deepEqual(collectImplementationReadinessGaps(buildSampleSystemSpec()), []);
  });

  it("detecta versiones por fijar y base de datos por definir", () => {
    const spec = buildSampleSystemSpec();
    spec.stack.runtime = "Python 3 (versión por fijar)";
    spec.stack.database = "motor por definir";
    spec.stack.packages = [{ name: "presidio-analyzer", version: "por fijar" }];
    const gaps = collectImplementationReadinessGaps(spec);
    assert.equal(gaps.length, 1);
    assert.match(gaps[0]!.description, /sin versión fijada/);
    assert.ok(gaps[0]!.refs.includes("presidio-analyzer"));
  });

  it("exige nombrar el rol de BD cuando hay append-only, y se resuelve con una envVar", () => {
    const spec = buildSampleSystemSpec();
    spec.invariants.push({ id: "inv-append", title: "Registro append-only", rule: "Solo INSERT y SELECT", entities: [] });
    const gaps = collectImplementationReadinessGaps(spec);
    assert.ok(gaps.some((g) => g.area === "security" && g.refs.includes("inv-append")));
    spec.infra.envVars.push({ name: "DB_SERVICE_ROLE", required: true, example: "app_rw", description: "" });
    assert.equal(collectImplementationReadinessGaps(spec).some((g) => g.area === "security"), false);
  });

  it("avisa de EDA sin eventos y lo resuelve con un ADR evento-*", () => {
    const spec = buildSampleSystemSpec();
    spec.adrs.push({ id: "adr-eda", title: "Event-Driven", decision: "Arquitectura event-driven con outbox", rationale: "x" });
    assert.ok(collectImplementationReadinessGaps(spec).some((g) => /eventos/.test(g.description)));
    spec.adrs.push({ id: "evento-documento-expirado", title: "Documento expirado", decision: "d", rationale: "r" });
    assert.equal(collectImplementationReadinessGaps(spec).some((g) => /eventos/.test(g.description)), false);
  });

  it("detecta Outbox activo sin entidad outbox_events, patrones GoF sin ADR, campo monetario String, placeholders y puertos desalineados", () => {
    const spec = buildSampleSystemSpec();
    spec.entities[1]!.fields.push({ name: "estimated_cost_usd", type: "String", required: true, constraints: [] });
    spec.scope.inScope.push("Cuota de X tokens IA/mes por plan");
    spec.infra.services.push({ name: "api", image: "node:22-alpine", ports: ["3001:3001"] });
    spec.infra.envVars.push({ name: "PORT", required: true, example: "4000", description: "Puerto API" });

    const gaps = collectImplementationReadinessGaps(spec, {
      activePatternIds: ["outbox-pattern", "circuit-breaker", "facade-fachada"],
    });
    assert.ok(gaps.some((g) => g.refs.includes("outbox_events")), "debe exigir entidad outbox_events");
    assert.ok(gaps.some((g) => g.refs.includes("circuit-breaker") && g.refs.includes("facade-fachada")), "debe señalar patrones GoF/resiliencia sin ADR");
    assert.ok(gaps.some((g) => g.refs.includes("Invoice.estimated_cost_usd")), "debe señalar campo monetario como String");
    assert.ok(gaps.some((g) => /placeholders numéricos/i.test(g.description)), "debe señalar X tokens IA/mes");
    assert.ok(gaps.some((g) => g.refs.includes("api") && g.refs.includes("PORT")), "debe señalar desalineación de puertos");
  });
});
