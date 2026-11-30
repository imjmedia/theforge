import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  projectArchitectureGraphSchema,
  type ProjectArchitectureGraph,
} from "../project-architecture-graph.js";
import { mergeLockedSpec } from "./merge-locked-spec.js";
import { pagToSeedSpec } from "./pag-to-seed-spec.js";
import { systemSpecGraphToPag, validateSystemSpecGraph } from "./system-spec-graph.schema.js";

function buildPag(): ProjectArchitectureGraph {
  return projectArchitectureGraphSchema.parse({
    projectName: "LedgerCore",
    description: "Conciliación de facturas B2B.",
    stack: {
      runtime: "Node.js 22",
      backendFramework: "NestJS 11",
      frontendFramework: "React 19",
      database: "PostgreSQL 16",
      orm: "Prisma",
      cache: "Redis",
    },
    entities: [
      {
        name: "Customer",
        fields: [
          { name: "id", type: "UUID" },
          { name: "taxId", type: "String", constraints: [{ type: "unique" }] },
        ],
      },
      {
        name: "Invoice",
        fields: [
          { name: "id", type: "UUID" },
          {
            name: "customerId",
            type: "UUID",
            constraints: [
              { type: "foreign_key", reference: { entity: "Customer", field: "id", onDelete: "CASCADE" } },
            ],
          },
        ],
      },
    ],
    endpoints: [
      { path: "/api/invoices", method: "POST", rolesAllowed: ["admin"], targetEntity: "Invoice" },
      { path: "/api/invoices", method: "GET", rolesAllowed: ["admin", "analyst"], targetEntity: "Invoice" },
    ],
    services: [
      { name: "InvoicesModule", layer: "backend_module", handledEndpoints: ["/api/invoices"], dependencies: [] },
    ],
  });
}

describe("pagToSeedSpec", () => {
  it("round-trip pag → seed → pag es equivalente", () => {
    const pag = buildPag();
    const seed = pagToSeedSpec(pag, { projectName: pag.projectName });
    assert.deepEqual(systemSpecGraphToPag(seed), pag);
  });

  it("no muta el PAG y usa projectName de opciones", () => {
    const pag = buildPag();
    const before = JSON.stringify(pag);
    const seed = pagToSeedSpec(pag, { projectName: "Otro" });
    seed.entities[0].name = "Mutada";
    assert.equal(JSON.stringify(pag), before);
    assert.equal(seed.projectName, "Otro");
    assert.equal(seed.summary, "Conciliación de facturas B2B.");
  });

  it("deja vacío lo que debe aportar el LLM y conserva ADRs", () => {
    const seed = pagToSeedSpec(buildPag(), {
      projectName: "LedgerCore",
      adrs: [{ id: "ADR-1", title: "Prisma", decision: "Usar Prisma", rationale: "Tipado" }],
    });
    assert.deepEqual(seed.screens, []);
    assert.deepEqual(seed.invariants, []);
    assert.deepEqual(seed.scope.inScope, []);
    assert.equal(seed.adrs.length, 1);
  });
});

describe("mergeLockedSpec", () => {
  const seed = pagToSeedSpec(buildPag(), { projectName: "LedgerCore" });
  const goodLift = {
    scope: {
      inScope: ["Facturación"],
      outOfScope: ["App móvil"],
      actors: [{ name: "admin", description: "Admin" }],
    },
    screens: [{ id: "S1", name: "Facturas", route: "/invoices", entities: ["Invoice", "Customer"] }],
    invariants: [{ id: "INV-1", title: "Monto positivo", rule: "amount > 0", entities: ["Invoice"] }],
    security: {
      rbacMatrix: [
        { role: "admin", resource: "Invoice", actions: ["manage"] },
        { role: "analyst", resource: "Invoice", actions: ["read"] },
      ],
    },
    infra: { healthCheckPath: "/health" },
    technicalMetadata: ["multi_tenant"],
  };

  it("fusión limpia pasa validateSystemSpecGraph sin avisos de descarte", () => {
    const { spec, droppedRefs } = mergeLockedSpec(seed, goodLift);
    assert.deepEqual(droppedRefs, []);
    const v = validateSystemSpecGraph(spec);
    assert.deepEqual(v.errors, []);
    assert.equal(v.ok, true);
    assert.deepEqual(spec.technicalMetadata, ["multi_tenant"]);
  });

  it("ignora entidades, endpoints, services y stack del lift y lo reporta", () => {
    const lift = {
      ...goodLift,
      entities: [{ name: "Ghost", fields: [{ name: "id", type: "UUID" }] }],
      endpoints: [{ path: "/api/ghost", method: "GET" }],
      services: [],
      stack: { runtime: "Deno" },
    };
    const { spec, droppedRefs } = mergeLockedSpec(seed, lift);
    assert.deepEqual(spec.entities, seed.entities);
    assert.deepEqual(spec.endpoints, seed.endpoints);
    assert.deepEqual(spec.services, seed.services);
    assert.deepEqual(spec.stack, seed.stack);
    const ignored = droppedRefs.filter((d) => d.kind === "locked_field_ignored").map((d) => d.owner);
    assert.deepEqual(ignored.sort(), ["endpoints", "entities", "services", "stack"]);
  });

  it("no reporta un campo congelado idéntico a la semilla", () => {
    const { droppedRefs } = mergeLockedSpec(seed, { ...goodLift, entities: seed.entities });
    assert.deepEqual(droppedRefs, []);
  });

  it("no marca como cambio un campo congelado que solo difiere por defaults de zod omitidos", () => {
    const stripped = JSON.parse(JSON.stringify(seed.entities)) as Array<{
      fields: Array<Record<string, unknown>>;
    }>;
    for (const e of stripped) {
      for (const f of e.fields) {
        if (Array.isArray(f.constraints) && f.constraints.length === 0) delete f.constraints;
      }
    }
    const { droppedRefs } = mergeLockedSpec(seed, { ...goodLift, entities: stripped });
    assert.deepEqual(droppedRefs.filter((d) => d.kind === "locked_field_ignored"), []);
  });

  it("descarta referencias huérfanas de pantallas, invariantes y RBAC y las reporta", () => {
    const lift = {
      ...goodLift,
      screens: [{ id: "S1", name: "Facturas", route: "/invoices", entities: ["Invoice", "Phantom"] }],
      invariants: [{ id: "INV-1", title: "X", rule: "y", entities: ["Nope"] }],
      security: {
        rbacMatrix: [
          { role: "admin", resource: "Invoice", actions: ["manage"] },
          { role: "analyst", resource: "Invoice", actions: ["read"] },
          { role: "admin", resource: "Unicorn", actions: ["read"] },
        ],
      },
    };
    const { spec, droppedRefs } = mergeLockedSpec(seed, lift);
    assert.deepEqual(spec.screens[0].entities, ["Invoice"]);
    assert.deepEqual(spec.invariants[0].entities, []);
    assert.equal(spec.security.rbacMatrix.length, 2);
    const kinds = droppedRefs.map((d) => `${d.kind}:${d.ref}`).sort();
    assert.deepEqual(kinds, ["invariant.entity:Nope", "rbac.resource:Unicorn", "screen.entity:Phantom"]);
    assert.equal(validateSystemSpecGraph(spec).ok, true);
  });

  it("deriva una regla RBAC mínima si un endpoint exige un rol ausente de la matriz", () => {
    const lift = {
      ...goodLift,
      security: { rbacMatrix: [{ role: "admin", resource: "Invoice", actions: ["manage"] }] },
    };
    const { spec, droppedRefs } = mergeLockedSpec(seed, lift);
    assert.ok(spec.security.rbacMatrix.some((r) => r.role === "analyst" && r.actions[0] === "read"));
    assert.ok(droppedRefs.some((d) => d.kind === "rbac.role_derived" && d.owner === "analyst"));
    assert.equal(validateSystemSpecGraph(spec).ok, true);
  });

  it("lift vacío o inválido conserva la semilla y no muta entradas", () => {
    const before = JSON.stringify(seed);
    const { spec } = mergeLockedSpec(seed, undefined);
    assert.deepEqual(spec, seed);
    mergeLockedSpec(seed, goodLift);
    assert.equal(JSON.stringify(seed), before);
  });
});
