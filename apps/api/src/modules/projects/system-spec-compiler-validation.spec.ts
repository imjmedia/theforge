import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { countCostDriversFromSystemSpec } from "@theforge/business-rules";
import { Status } from "@theforge/database";
import {
  compileSystemSpecBundle,
  evaluateSystemSpecSemaphore,
  systemSpecGraphSchema,
  validateSystemSpecGraph,
  type SystemSpecGraph,
} from "@theforge/shared-types";
import { validateOpenApi31 } from "../design-first/openapi-validate.util.js";
import { CostCalculatorService } from "../engine/cost-calculator.service.js";
import { validateMermaidSyntax } from "../engine/mdd-pre-render.js";
import { buildMinimalRepoHandoffExport } from "./handoff-export.util.js";
import { ProjectEstimationRecalcService } from "./project-estimation-recalc.service.js";

function buildRealisticSystemSpec(overrides?: Partial<SystemSpecGraph>): SystemSpecGraph {
  const base = systemSpecGraphSchema.parse({
    projectName: "InvoiceForge",
    summary: "Sistema de facturación B2B con clientes, facturas y partidas.",
    scope: {
      inScope: [
        "Catálogo de clientes",
        "Emisión y consulta de facturas",
        "Gestión de partidas por factura",
      ],
      outOfScope: ["Timbrado fiscal externo en v1"],
      actors: [
        { name: "admin", description: "Administrador de facturación" },
        { name: "analyst", description: "Analista de solo lectura" },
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
        { name: "@nestjs/common", version: "11.0.0", purpose: "API REST" },
        { name: "zod", version: "3.23.8", purpose: "Validación de contratos" },
      ],
    },
    technicalMetadata: ["high_security", "cicd_pipeline"],
    entities: [
      {
        name: "Customer",
        tableName: "customers",
        primaryKey: "id",
        indexes: ["status"],
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [] },
          { name: "taxId", type: "String", required: true, constraints: [{ type: "unique" }] },
          { name: "legalName", type: "String", required: true, constraints: [] },
          {
            name: "status",
            type: "String",
            required: true,
            constraints: [{ type: "default", value: "active" }],
          },
        ],
      },
      {
        name: "Invoice",
        tableName: "invoices",
        primaryKey: "id",
        indexes: ["customerId, issuedAt"],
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
          {
            name: "approvedByCustomerId",
            type: "UUID",
            required: false,
            constraints: [
              {
                type: "foreign_key",
                reference: { entity: "Customer", field: "id", onDelete: "SET_NULL" },
              },
            ],
          },
          { name: "invoiceNumber", type: "String", required: true, constraints: [{ type: "unique" }] },
          { name: "totalCents", type: "Int", required: true, constraints: [{ type: "default", value: "0" }] },
          { name: "issuedAt", type: "DateTime", required: true, constraints: [{ type: "default", value: "now()" }] },
        ],
      },
      {
        name: "LineItem",
        tableName: "line_items",
        primaryKey: "id",
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [] },
          {
            name: "invoiceId",
            type: "UUID",
            required: true,
            constraints: [
              {
                type: "foreign_key",
                reference: { entity: "Invoice", field: "id", onDelete: "CASCADE" },
              },
            ],
          },
          { name: "description", type: "String", required: true, constraints: [] },
          { name: "quantity", type: "Int", required: true, constraints: [{ type: "default", value: "1" }] },
          { name: "unitPriceCents", type: "Int", required: true, constraints: [] },
        ],
      },
    ],
    endpoints: [
      {
        path: "/api/invoices",
        method: "POST",
        description: "Crear factura con partidas",
        authRequired: true,
        rolesAllowed: ["admin"],
        targetEntity: "Invoice",
        requestSchema: {
          type: "object",
          required: ["customerId", "invoiceNumber"],
          properties: {
            customerId: { type: "string", format: "uuid" },
            invoiceNumber: { type: "string" },
            totalCents: { type: "integer" },
          },
        },
        responseSchema: {
          type: "object",
          required: ["id", "invoiceNumber"],
          properties: {
            id: { type: "string", format: "uuid" },
            invoiceNumber: { type: "string" },
          },
        },
      },
      {
        path: "/api/invoices/:id",
        method: "GET",
        description: "Obtener detalle de factura",
        authRequired: true,
        rolesAllowed: ["admin", "analyst"],
        targetEntity: "Invoice",
        responseSchema: {
          type: "object",
          required: ["id", "customerId", "totalCents"],
          properties: {
            id: { type: "string", format: "uuid" },
            customerId: { type: "string", format: "uuid" },
            totalCents: { type: "integer" },
          },
        },
      },
      {
        path: "/api/customers",
        method: "GET",
        description: "Listar clientes activos",
        authRequired: true,
        rolesAllowed: ["admin", "analyst"],
        targetEntity: "Customer",
        responseSchema: {
          type: "array",
          items: {
            type: "object",
            required: ["id", "taxId"],
            properties: {
              id: { type: "string", format: "uuid" },
              taxId: { type: "string" },
            },
          },
        },
      },
    ],
    services: [
      {
        name: "InvoicesModule",
        layer: "backend_module",
        handledEndpoints: ["/api/invoices", "/api/invoices/:id"],
        dependencies: ["CustomersModule"],
      },
      {
        name: "CustomersModule",
        layer: "backend_module",
        handledEndpoints: ["/api/customers"],
        dependencies: [],
      },
    ],
    screens: [
      {
        id: "SCR-INVOICES",
        name: "Listado de Facturas",
        route: "/invoices",
        authRequired: true,
        entities: ["Invoice", "Customer", "LineItem"],
      },
    ],
    invariants: [
      {
        id: "INV-01",
        title: "Total consistente con partidas",
        rule: "totalCents debe igualar la suma de quantity * unitPriceCents de sus LineItem",
        entities: ["Invoice", "LineItem"],
        gherkin: "Given una factura con partidas\nWhen se crea vía POST /api/invoices\nThen totalCents >= 0",
      },
    ],
    security: {
      authStrategy: "JWT Bearer + RBAC",
      rbacMatrix: [
        { role: "admin", resource: "invoices", actions: ["create", "read", "update", "delete"] },
        { role: "analyst", resource: "invoices", actions: ["read"] },
        { role: "admin", resource: "customers", actions: ["create", "read", "update"] },
        { role: "analyst", resource: "customers", actions: ["read"] },
      ],
      rateLimiting: "120 req/min por token",
      sensitiveDataNotes: ["No exponer taxId en logs de auditoría"],
    },
    infra: {
      envVars: [
        {
          name: "DATABASE_URL",
          required: true,
          example: "postgresql://postgres:postgres@localhost:5432/invoiceforge",
          description: "Conexión principal PostgreSQL",
        },
        {
          name: "JWT_PUBLIC_KEY",
          required: true,
          example: "-----BEGIN PUBLIC KEY-----...",
        },
      ],
      services: [
        {
          name: "postgres",
          image: "postgres:16-alpine",
          ports: ["5432:5432"],
          env: { POSTGRES_DB: "invoiceforge" },
        },
      ],
      deploymentTarget: "Railway / Docker",
      healthCheckPath: "/health",
    },
    adrs: [
      {
        id: "ADR-001",
        title: "Montos enteros en centavos",
        decision: "Almacenar totalCents y unitPriceCents como enteros",
        rationale: "Evitar imprecisión decimal IEEE-754 en cálculos contables",
      },
    ],
  });

  return systemSpecGraphSchema.parse({ ...base, ...overrides });
}

describe("SystemSpecGraph Phase 2 mechanical compiler validation", () => {
  it("valida OpenAPI 3.1 compilado con AJV 2020-12 (validateOpenApi31)", () => {
    const spec = buildRealisticSystemSpec();
    const validation = validateSystemSpecGraph(spec);
    assert.equal(validation.ok, true, `Validation errors: ${validation.errors.join("; ")}`);
    assert.equal(evaluateSystemSpecSemaphore(spec).status, "green");

    const bundle = compileSystemSpecBundle(spec);
    const openApiResult = validateOpenApi31(bundle.openApiSpec);
    assert.equal(
      openApiResult.ok,
      true,
      openApiResult.ok ? "" : openApiResult.issues.map((i) => `${i.path}: ${i.message}`).join("; "),
    );
  });

  it("valida Mermaid ER en mdd7Sections y mermaidEr sin errores ni 'PK, FK'", () => {
    const spec = buildRealisticSystemSpec();
    const bundle = compileSystemSpecBundle(spec);

    assert.equal(/PK,\s*FK/i.test(bundle.mdd7Sections), false);
    assert.equal(/PK,\s*FK/i.test(bundle.mermaidEr), false);

    const mermaidFenceMatch = bundle.mdd7Sections.match(/```mermaid\r?\n([\s\S]*?)```/);
    assert.ok(mermaidFenceMatch?.[1], "mdd7Sections debe incluir un bloque ```mermaid");

    const mddBlockResult = validateMermaidSyntax(mermaidFenceMatch[1]);
    assert.equal(mddBlockResult.ok, true, mddBlockResult.message);

    const erResult = validateMermaidSyntax(bundle.mermaidEr);
    assert.equal(erResult.ok, true, erResult.message);
  });

  it("valida contracts/schema.prisma real con `prisma validate` (exit code 0)", () => {
    const spec = buildRealisticSystemSpec();
    const bundle = compileSystemSpecBundle(spec);
    const prismaFile = bundle.files.find((f) => f.path === "contracts/schema.prisma");
    assert.ok(prismaFile, "Debe emitir contracts/schema.prisma");
    assert.match(prismaFile.content, /onDelete: Cascade/);
    assert.match(prismaFile.content, /onDelete: SetNull/);

    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
    const prismaBin = join(repoRoot, "node_modules/.bin/prisma");
    const tempDir = mkdtempSync(join(tmpdir(), "theforge-prisma-validate-"));
    try {
      const tempSchemaPath = join(tempDir, "schema.prisma");
      writeFileSync(tempSchemaPath, prismaFile.content, "utf8");
      execFileSync(prismaBin, ["validate", "--schema", tempSchemaPath], {
        cwd: repoRoot,
        encoding: "utf8",
        stdio: "pipe",
      });
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("buildMinimalRepoHandoffExport con stage.systemSpecGraph (orm: Drizzle) emite schema.sql, openapi, SPEC, TASKS y AGENTS ≤ 60 líneas sin docs/sdd/", () => {
    const drizzleSpec = buildRealisticSystemSpec({
      stack: {
        runtime: "Node.js 22",
        backendFramework: "Fastify 5",
        frontendFramework: "React 19",
        database: "PostgreSQL 16",
        orm: "Drizzle",
        packageManager: "pnpm",
        packages: [{ name: "drizzle-orm", version: "0.36.0", purpose: "Query builder SQL" }],
      },
    });

    const project = {
      id: "proj-v2-drizzle",
      name: drizzleSpec.projectName,
      userId: "user-1",
      visibility: "PRIVATE" as const,
      complexity: "HIGH" as const,
      projectType: "NEW" as const,
      specEngineVersion: "V2" as const,
      hasUxTeam: false,
      tasksContent: "- [ ] Implementar esquema Drizzle y endpoints\n",
      agentGovernanceContent: null as string | null,
      stages: [
        {
          id: "stage-v2-1",
          projectId: "proj-v2-drizzle",
          ordinal: 1,
          status: Status.VERDE,
          workflowStatus: "ACTIVE",
          systemSpecGraph: drizzleSpec,
        },
      ],
    };

    const files = buildMinimalRepoHandoffExport(project as never, project.stages[0] as never);
    const paths = files.map((f) => f.path);

    assert.ok(paths.includes("contracts/schema.sql"));
    assert.ok(!paths.includes("contracts/schema.prisma"));
    assert.ok(paths.includes("contracts/openapi.yaml"));
    assert.ok(paths.includes("SPEC.md"));
    assert.ok(paths.includes("TASKS.md"));
    assert.ok(paths.includes(".theforge-project.json"));
    assert.equal(paths.filter((p) => p === "AGENTS.md").length, 1);
    assert.ok(!paths.some((p) => p.startsWith("docs/sdd/")));
    assert.ok(!paths.some((p) => p.endsWith("PROGRESO.md")));

    const agents = files.find((f) => f.path === "AGENTS.md")!;
    assert.ok(agents.content.trimEnd().split("\n").length <= 60);
    assert.match(agents.content, /TASKS\.md/);
    assert.match(agents.content, /contracts\/schema\.sql/);
    assert.match(agents.content, /contracts\/openapi\.yaml/);
    assert.match(agents.content, /design\/pantallas\.md/);
  });

  it("ProjectEstimationRecalcService calcula y persiste Estimation desde systemSpecGraph incluso con mddContent null", async () => {
    const spec = buildRealisticSystemSpec();
    const upsertCalls: Array<Record<string, unknown>> = [];
    const prismaMock = {
      estimation: {
        upsert: async (args: Record<string, unknown>) => {
          upsertCalls.push(args);
          return args;
        },
      },
    };
    const costCalculator = new CostCalculatorService();
    const service = new ProjectEstimationRecalcService(prismaMock as never, costCalculator);

    await service.recalcAndUpsert("stage-spec-1", {
      mddContent: null,
      infraContent: null,
      status: Status.VERDE,
      systemSpecGraph: spec,
    });

    assert.equal(upsertCalls.length, 1);
    const drivers = countCostDriversFromSystemSpec(spec);
    const expected = costCalculator.calculate({
      entityCount: drivers.entityCount,
      screenCount: drivers.screenCount,
      extraEndpointCount: drivers.extraEndpointCount,
      metadataTags: [...spec.technicalMetadata],
      infraFixedHours: 0,
      status: Status.VERDE,
    });

    assert.deepEqual(upsertCalls[0], {
      where: { stageId: "stage-spec-1" },
      create: {
        stageId: "stage-spec-1",
        totalHours: expected.totalHours,
        totalMxn: expected.totalMxn,
        teamStructure: expected.teamStructure as object,
      },
      update: {
        totalHours: expected.totalHours,
        totalMxn: expected.totalMxn,
        teamStructure: expected.teamStructure as object,
      },
    });

    // Fallback intacto: sin systemSpecGraph válido y mddContent null, no persiste
    await service.recalcAndUpsert("stage-spec-2", {
      mddContent: null,
      infraContent: null,
      status: Status.VERDE,
      systemSpecGraph: { invalid: true },
    });
    assert.equal(upsertCalls.length, 1);
  });

  it("Paso 9: buildMinimalRepoHandoffExport con edition=oss-core aísla 100% los artefactos comerciales y sella .theforge-project.json", () => {
    const multiSpec = systemSpecGraphSchema.parse({
      projectName: "ForgeOpenCore",
      summary: "Producto Open Core",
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
          tableName: "users",
          primaryKey: "id",
          edition: "oss-core",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [{ type: "unique" }] },
            { name: "stripe_customer_id", type: "String", required: false, edition: "commercial", constraints: [] },
          ],
        },
        {
          name: "BillingPlan",
          tableName: "billing_plans",
          primaryKey: "id",
          edition: "commercial",
          fields: [{ name: "id", type: "UUID", required: true, edition: "commercial", constraints: [{ type: "unique" }] }],
        },
      ],
      endpoints: [
        { path: "/api/v1/users", method: "GET", authRequired: false, targetEntity: "User", edition: "oss-core" },
        { path: "/api/v1/billing/plans", method: "GET", authRequired: false, targetEntity: "BillingPlan", edition: "commercial" },
      ],
      infra: {
        envVars: [
          { name: "DATABASE_URL", required: true, example: "postgres://db", edition: "oss-core" },
          { name: "STRIPE_SECRET_KEY", required: true, example: "sk_live", edition: "commercial" },
        ],
      },
    });

    const project = {
      id: "proj-oc",
      name: "ForgeOpenCore",
      specEngineVersion: "V2",
      stages: [{ id: "st-1", ordinal: 1, workflowStatus: "ACTIVE", systemSpecGraph: multiSpec }],
    } as never;
    const stage = (project as { stages: unknown[] }).stages[0] as never;

    const ossFiles = buildMinimalRepoHandoffExport(project, stage, { edition: "oss-core" });
    const joined = ossFiles.map((f) => f.content).join("\n");
    assert.equal(joined.includes("BillingPlan"), false);
    assert.equal(joined.includes("stripe_customer_id"), false);
    assert.equal(joined.includes("STRIPE_SECRET_KEY"), false);

    const projectJson = ossFiles.find((f) => f.path === ".theforge-project.json");
    assert.ok(projectJson);
    const parsedMeta = JSON.parse(projectJson.content) as {
      distribution?: { edition: string; license: string; mode: string };
    };
    assert.deepEqual(parsedMeta.distribution, {
      edition: "oss-core",
      license: "Apache-2.0",
      mode: "cumulative",
    });

    const agents = ossFiles.find((f) => f.path === "AGENTS.md")!;
    assert.ok(agents.content.trimEnd().split("\n").length <= 60);
    assert.match(agents.content, /oss-core/);
  });
});
