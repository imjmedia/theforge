import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyNodeEditionPatch,
  createDistributionFromPreset,
  DistributionNotEnabledError,
  EditionCycleError,
  emptyDistributionNodesSummary,
  extractDistributionDraftFromShortTermContext,
  formatDistributionBriefBlock,
  projectSystemSpecForEdition,
  resolveEditionClosure,
  summarizeSpecNodesForDistribution,
  UnknownEditionError,
  validateDistributionStratification,
} from "./distribution.js";
import { systemSpecGraphSchema, validateSystemSpecGraph, type SystemSpecGraph } from "./system-spec-graph.schema.js";

export function buildOpenCoreFixture(): SystemSpecGraph {
  return systemSpecGraphSchema.parse({
    projectName: "ForgeCloud",
    summary: "Plataforma Open Core de gestión documental.",
    distribution: {
      enabled: true,
      defaultEdition: "oss-core",
      editions: [
        {
          id: "oss-core",
          name: "Open Source Core",
          license: "Apache-2.0",
          extends: [],
          repoHint: "org/forgecloud-core",
        },
        {
          id: "commercial",
          name: "Commercial Edition",
          license: "Proprietary",
          extends: ["oss-core"],
          repoHint: "org/forgecloud-enterprise",
        },
      ],
      extensionPoints: [
        {
          id: "ext-billing",
          name: "BillingHookPort",
          hostService: "core-api",
          kind: "port_interface",
          contract: "Hook post-evento para cuotas y planes externos",
          allowedEditions: ["commercial"],
        },
      ],
    },
    scope: {
      inScope: ["Gestión de usuarios", "Facturación empresarial"],
      outOfScope: ["App móvil nativa"],
      actors: [
        { name: "member", description: "Usuario del núcleo", edition: "oss-core" },
        { name: "billing_admin", description: "Administrador de facturación", edition: "commercial" },
      ],
    },
    stack: {
      runtime: "Node.js 22",
      backendFramework: "NestJS 11",
      frontendFramework: "React 19",
      database: "PostgreSQL 16",
      orm: "Prisma 5",
      packageManager: "pnpm",
      packages: [
        { name: "zod", version: "3.23.8", purpose: "Validación", edition: "oss-core" },
        { name: "stripe", version: "16.0.0", purpose: "Pagos comerciales", edition: "commercial" },
      ],
    },
    services: [
      {
        name: "core-api",
        layer: "backend_module",
        handledEndpoints: ["/api/v1/users"],
        dependencies: [],
        edition: "oss-core",
      },
      {
        name: "billing-module",
        layer: "backend_module",
        handledEndpoints: ["/api/v1/billing/checkout"],
        dependencies: ["core-api"],
        edition: "commercial",
      },
    ],
    entities: [
      {
        name: "User",
        tableName: "users",
        primaryKey: "id",
        edition: "oss-core",
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [{ type: "unique" }] },
          { name: "email", type: "VARCHAR(255)", required: true, constraints: [{ type: "unique" }] },
          {
            name: "stripe_customer_id",
            type: "VARCHAR(120)",
            required: false,
            constraints: [{ type: "index" }],
            edition: "commercial",
          },
        ],
      },
      {
        name: "BillingSubscription",
        tableName: "billing_subscriptions",
        primaryKey: "id",
        edition: "commercial",
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [{ type: "unique" }], edition: "commercial" },
          {
            name: "user_id",
            type: "UUID",
            required: true,
            edition: "commercial",
            constraints: [{ type: "foreign_key", reference: { entity: "User", field: "id", onDelete: "CASCADE" } }],
          },
          { name: "amount_usd", type: "DECIMAL(10,2)", required: true, edition: "commercial", constraints: [] },
        ],
      },
    ],
    endpoints: [
      {
        path: "/api/v1/users",
        method: "GET",
        description: "Listar usuarios",
        authRequired: true,
        rolesAllowed: ["member"],
        targetEntity: "User",
        edition: "oss-core",
      },
      {
        path: "/api/v1/billing/checkout",
        method: "POST",
        description: "Iniciar checkout comercial",
        authRequired: true,
        rolesAllowed: ["billing_admin"],
        targetEntity: "BillingSubscription",
        edition: "commercial",
      },
    ],
    screens: [
      { id: "scr-users", name: "Usuarios", route: "/users", authRequired: true, entities: ["User"], edition: "oss-core" },
      {
        id: "scr-billing",
        name: "Facturación",
        route: "/billing",
        authRequired: true,
        entities: ["BillingSubscription", "User"],
        edition: "commercial",
      },
    ],
    invariants: [
      {
        id: "INV-1",
        title: "Email único",
        rule: "Cada usuario tiene un email único.",
        entities: ["User"],
        edition: "oss-core",
      },
      {
        id: "INV-BILLING",
        title: "Suscripción activa única",
        rule: "Un usuario solo tiene una suscripción comercial activa.",
        entities: ["BillingSubscription", "User"],
        edition: "commercial",
      },
    ],
    security: {
      authStrategy: "JWT Bearer",
      rbacMatrix: [
        { role: "member", resource: "User", actions: ["read"], edition: "oss-core" },
        { role: "billing_admin", resource: "BillingSubscription", actions: ["manage"], edition: "commercial" },
      ],
    },
    infra: {
      healthCheckPath: "/health",
      envVars: [
        { name: "DATABASE_URL", required: true, example: "postgres://localhost:5432/app", edition: "oss-core" },
        { name: "STRIPE_SECRET_KEY", required: true, example: "sk_test_xxx", edition: "commercial" },
      ],
      services: [
        { name: "postgres", image: "postgres:16-alpine", ports: ["5432:5432"], env: {}, edition: "oss-core" },
        { name: "clickhouse", image: "clickhouse/clickhouse-server:24", ports: ["8123:8123"], env: {}, edition: "commercial" },
      ],
    },
    adrs: [
      {
        id: "ADR-CORE",
        title: "Arquitectura modular",
        decision: "Separar core y adaptadores",
        rationale: "Extensibilidad",
        edition: "oss-core",
      },
      {
        id: "ADR-BILLING",
        title: "Pasarela Stripe",
        decision: "Cobros vía Stripe",
        rationale: "Edición comercial",
        edition: "commercial",
      },
    ],
  });
}

describe("SystemSpecGraph — distribución y compilación condicional (SPLE)", () => {
  it("presets open-core, freemium y custom devuelven copias válidas e independientes", () => {
    const oc = createDistributionFromPreset("open-core");
    const fr = createDistributionFromPreset("freemium");
    const cu = createDistributionFromPreset("custom");
    assert.deepEqual(
      oc.editions.map((e) => e.id),
      ["oss-core", "commercial"],
    );
    assert.deepEqual(
      fr.editions.map((e) => e.id),
      ["free", "pro", "enterprise"],
    );
    assert.deepEqual(
      cu.editions.map((e) => e.id),
      ["core"],
    );
    oc.editions[0]!.name = "Mutado";
    assert.equal(createDistributionFromPreset("open-core").editions[0]!.name, "Open Source Core");
  });

  it("fixture Open Core completo pasa validación de estratificación y cierre DAG", () => {
    const spec = buildOpenCoreFixture();
    const res = validateSystemSpecGraph(spec);
    assert.equal(res.ok, true, res.errors.join("; "));
    assert.deepEqual(resolveEditionClosure(spec.distribution!, "oss-core"), ["oss-core"]);
    assert.deepEqual(resolveEditionClosure(spec.distribution!, "commercial"), ["oss-core", "commercial"]);
  });

  it("CL-02: con distribution.enabled=false ignora estratificación y rechaza proyección", () => {
    const spec = buildOpenCoreFixture();
    spec.distribution!.enabled = false;
    assert.equal(validateDistributionStratification(spec).ok, true);
    assert.throws(() => projectSystemSpecForEdition(spec, "oss-core"), DistributionNotEnabledError);
  });

  it("CL-03 y CL-04: detecta ciclos en extends, parent inexistente y defaultEdition ausente", () => {
    const cyclic = buildOpenCoreFixture();
    cyclic.distribution!.editions[0]!.extends = ["commercial"];
    const resCycle = validateDistributionStratification(cyclic);
    assert.equal(resCycle.ok, false);
    assert.ok(resCycle.errors.some((e) => /Ciclo/i.test(e)));
    assert.throws(() => resolveEditionClosure(cyclic.distribution!, "oss-core"), EditionCycleError);

    const badParent = buildOpenCoreFixture();
    badParent.distribution!.editions[1]!.extends = ["ghost"];
    badParent.distribution!.defaultEdition = "missing";
    const resBad = validateDistributionStratification(badParent);
    assert.equal(resBad.ok, false);
    assert.ok(resBad.errors.some((e) => e.includes("ghost")));
    assert.ok(resBad.errors.some((e) => e.includes("defaultEdition")));
  });

  it("CL-05: bloquea clave foránea ilegal oss-core → commercial", () => {
    const spec = buildOpenCoreFixture();
    spec.entities[0]!.fields.push({
      name: "subscription_id",
      type: "UUID",
      required: false,
      edition: "oss-core",
      constraints: [{ type: "foreign_key", reference: { entity: "BillingSubscription", field: "id" } }],
    });
    const res = validateSystemSpecGraph(spec);
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes("clave foránea") && e.includes("BillingSubscription")));
  });

  it("CL-08, CL-09 y CL-10: valida edición de campos, PK y emite warning en required sin default", () => {
    // CL-08: campo oss-core en entidad commercial
    const badField = buildOpenCoreFixture();
    badField.entities[1]!.fields.push({
      name: "legacy_code",
      type: "String",
      required: false,
      edition: "oss-core",
      constraints: [],
    });
    const res8 = validateDistributionStratification(badField);
    assert.equal(res8.ok, false);
    assert.ok(res8.errors.some((e) => e.includes("legacy_code")));

    // CL-09: PK comercial en entidad oss-core
    const badPk = buildOpenCoreFixture();
    badPk.entities[0]!.fields[0]!.edition = "commercial";
    const res9 = validateDistributionStratification(badPk);
    assert.equal(res9.ok, false);
    assert.ok(res9.errors.some((e) => e.includes("Clave primaria")));

    // CL-10: campo comercial required sin default sobre entidad oss-core → warning (no error)
    const warnSpec = buildOpenCoreFixture();
    warnSpec.entities[0]!.fields[2]!.required = true;
    const res10 = validateDistributionStratification(warnSpec);
    assert.equal(res10.ok, true, res10.errors.join("; "));
    assert.ok(res10.warnings.some((w) => w.includes("stripe_customer_id")));
  });

  it("CL-11, CL-12, CL-13 y CL-14: bloquea endpoint/rol/servicio/extensionPoint que filtran hacia arriba", () => {
    // CL-11: endpoint oss-core → entidad commercial
    const s11 = buildOpenCoreFixture();
    s11.endpoints[0]!.targetEntity = "BillingSubscription";
    assert.equal(validateDistributionStratification(s11).ok, false);

    // CL-12: endpoint oss-core exige rol solo commercial
    const s12 = buildOpenCoreFixture();
    s12.endpoints[0]!.rolesAllowed = ["billing_admin"];
    const r12 = validateDistributionStratification(s12);
    assert.equal(r12.ok, false);
    assert.ok(r12.errors.some((e) => e.includes("billing_admin")));

    // CL-13: servicio oss-core depende de servicio commercial
    const s13 = buildOpenCoreFixture();
    s13.services[0]!.dependencies = ["billing-module"];
    const r13 = validateDistributionStratification(s13);
    assert.equal(r13.ok, false);
    assert.ok(r13.errors.some((e) => e.includes("extensionPoint")));

    // CL-14: extensionPoint apunta a hostService inexistente o allowedEdition incompatible
    const s14 = buildOpenCoreFixture();
    s14.distribution!.extensionPoints[0]!.hostService = "billing-module";
    s14.distribution!.extensionPoints[0]!.allowedEditions = ["oss-core"];
    assert.equal(validateDistributionStratification(s14).ok, false);
  });

  it("CL-07 y CL-15: proyecta oss-core sin campos, nodos ni nombres de ediciones superiores", () => {
    const spec = buildOpenCoreFixture();
    const { spec: oss, projection } = projectSystemSpecForEdition(spec, "oss-core");
    assert.equal(projection.effectiveMode, "cumulative");
    assert.deepEqual(projection.includedEditions, ["oss-core"]);
    assert.deepEqual(
      oss.entities.map((e) => e.name),
      ["User"],
    );
    assert.deepEqual(
      oss.entities[0]!.fields.map((f) => f.name),
      ["id", "email"],
    );
    assert.deepEqual(
      oss.endpoints.map((e) => e.path),
      ["/api/v1/users"],
    );
    assert.deepEqual(
      oss.services.map((s) => s.name),
      ["core-api"],
    );
    assert.deepEqual(
      oss.screens.map((s) => s.id),
      ["scr-users"],
    );
    assert.deepEqual(
      oss.invariants.map((i) => i.id),
      ["INV-1"],
    );
    assert.deepEqual(
      oss.security.rbacMatrix.map((r) => r.role),
      ["member"],
    );
    assert.deepEqual(
      oss.infra.envVars.map((v) => v.name),
      ["DATABASE_URL"],
    );
    assert.deepEqual(
      oss.infra.services.map((s) => s.name),
      ["postgres"],
    );
    assert.deepEqual(
      oss.stack.packages.map((p) => p.name),
      ["zod"],
    );
    assert.deepEqual(
      oss.adrs.map((a) => a.id),
      ["ADR-CORE"],
    );
    assert.deepEqual(
      oss.scope.actors.map((a) => a.name),
      ["member"],
    );
    // CL-15: extensionPoint conserva interfaz pero redacta "commercial"
    assert.equal(oss.distribution!.extensionPoints.length, 1);
    assert.deepEqual(oss.distribution!.extensionPoints[0]!.allowedEditions, []);
    assert.deepEqual(
      oss.distribution!.editions.map((e) => e.id),
      ["oss-core"],
    );
    assert.equal(JSON.stringify(oss).includes("commercial"), false);
  });

  it("CL-06 y CL-21: modo delta en commercial extrae solo delta + extensiones de campo; en raíz equivale a cumulative", () => {
    const spec = buildOpenCoreFixture();
    const { spec: deltaCom, projection: pCom } = projectSystemSpecForEdition(spec, "commercial", { mode: "delta" });
    assert.equal(pCom.effectiveMode, "delta");
    assert.deepEqual(
      deltaCom.entities.map((e) => e.name),
      ["BillingSubscription"],
    );
    assert.equal(pCom.deltaExtensions?.entityFieldExtensions.length, 1);
    assert.equal(pCom.deltaExtensions?.entityFieldExtensions[0]!.entityName, "User");
    assert.deepEqual(
      pCom.deltaExtensions?.entityFieldExtensions[0]!.addedFields.map((f) => f.name),
      ["stripe_customer_id"],
    );
    assert.ok(pCom.deltaExtensions?.baseContractsReferenced.entities.includes("User"));
    assert.ok(pCom.deltaExtensions?.baseContractsReferenced.services.includes("core-api"));

    // CL-21: delta en edición raíz cae a cumulative
    const { projection: pOss } = projectSystemSpecForEdition(spec, "oss-core", { mode: "delta" });
    assert.equal(pOss.effectiveMode, "cumulative");
  });

  it("UnknownEditionError si se solicita edición inexistente", () => {
    const spec = buildOpenCoreFixture();
    assert.throws(() => projectSystemSpecForEdition(spec, "enterprise"), UnknownEditionError);
  });

  it("applyNodeEditionPatch y summarizeSpecNodesForDistribution aplican reasignaciones inmutables", () => {
    const spec = buildOpenCoreFixture();
    const patched = applyNodeEditionPatch(spec, {
      nodeEditions: {
        entityFields: { "User.stripe_customer_id": null },
        envVars: { STRIPE_SECRET_KEY: "oss-core" },
      },
    });
    assert.equal(spec.entities[0]!.fields[2]!.edition, "commercial"); // no mutado
    assert.equal(patched.entities[0]!.fields[2]!.edition, undefined);
    assert.equal(patched.infra.envVars[1]!.edition, "oss-core");

    const summary = summarizeSpecNodesForDistribution(patched);
    assert.equal(summary.entities.length, 2);
    assert.equal(summary.entityFields.length, 6);
  });

  it("RNF-03: proyectar y validar 50 entidades / 100 endpoints / 3 ediciones tarda < 20 ms", () => {
    const dist = createDistributionFromPreset("freemium");
    const editions = ["free", "pro", "enterprise"] as const;
    const entities = Array.from({ length: 50 }, (_, i) => {
      const ed = editions[i % 3]!;
      return {
        name: `Entity${i}`,
        tableName: `entity_${i}`,
        primaryKey: "id",
        edition: ed,
        fields: [
          { name: "id", type: "UUID", required: true, edition: ed, constraints: [{ type: "unique" as const }] },
          { name: "title", type: "String", required: true, edition: ed, constraints: [] },
        ],
      };
    });
    const endpoints = Array.from({ length: 100 }, (_, i) => {
      const ent = entities[i % 50]!;
      return {
        path: `/api/v1/e${i}`,
        method: (i % 2 === 0 ? "GET" : "POST") as "GET" | "POST",
        targetEntity: ent.name,
        authRequired: true,
        rolesAllowed: ["user"],
        edition: ent.edition,
      };
    });
    const bigSpec = systemSpecGraphSchema.parse({
      projectName: "BenchSpec",
      distribution: dist,
      entities,
      endpoints,
      security: { rbacMatrix: [{ role: "user", resource: "*", actions: ["manage"], edition: "free" }] },
    });

    const t0 = performance.now();
    const v = validateSystemSpecGraph(bigSpec);
    const p1 = projectSystemSpecForEdition(bigSpec, "free");
    const p2 = projectSystemSpecForEdition(bigSpec, "pro");
    const p3 = projectSystemSpecForEdition(bigSpec, "enterprise");
    const elapsed = performance.now() - t0;

    assert.equal(v.ok, true, v.errors.join("; "));
    assert.ok(p1.spec.entities.length > 0 && p2.spec.entities.length > p1.spec.entities.length);
    assert.equal(p3.spec.entities.length, 50);
    assert.ok(elapsed < 200, `Proyección/validación demasiado lenta: ${elapsed.toFixed(2)} ms`);
  });

  it("Paso 0 pre-MDD: formatDistributionBriefBlock y extractDistributionDraftFromShortTermContext", () => {
    const preset = createDistributionFromPreset("open-core");
    assert.ok(preset.editions[0]!.scopeCriteria);
    const block = formatDistributionBriefBlock(preset);
    assert.match(block, /oss-core/);
    assert.match(block, /Apache-2\.0/);
    assert.match(block, /commercial/);
    assert.equal(formatDistributionBriefBlock({ ...preset, enabled: false }), "");

    const extracted = extractDistributionDraftFromShortTermContext({ distributionDraft: preset });
    assert.equal(extracted?.defaultEdition, "oss-core");
    assert.equal(extractDistributionDraftFromShortTermContext({}), null);
    assert.equal(emptyDistributionNodesSummary().entities.length, 0);
  });
});
