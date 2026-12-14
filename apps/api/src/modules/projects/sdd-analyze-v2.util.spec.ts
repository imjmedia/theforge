import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { systemSpecGraphSchema } from "@theforge/shared-types";
import { buildSddAnalyzeReportV2, type SddAnalyzeV2Input } from "./sdd-analyze-v2.util.js";

function sampleGraph() {
  return systemSpecGraphSchema.parse({
    projectName: "LedgerCore",
    summary: "Conciliación de facturas B2B.",
    scope: { inScope: ["Emisión de facturas"], outOfScope: [], actors: [{ name: "admin" }] },
    stack: { runtime: "Node.js 22", backendFramework: "NestJS 11", database: "PostgreSQL 16", orm: "Prisma" },
    entities: [
      {
        name: "Invoice",
        tableName: "invoices",
        primaryKey: "id",
        fields: [
          { name: "id", type: "UUID", required: true, constraints: [] },
          { name: "amountCents", type: "Int", required: true, constraints: [] },
        ],
      },
    ],
    endpoints: [
      {
        path: "/api/invoices",
        method: "GET",
        description: "Listar facturas",
        authRequired: true,
        rolesAllowed: ["admin"],
        targetEntity: "Invoice",
      },
    ],
    screens: [
      { id: "SCR-INV", name: "Facturas", route: "/invoices", authRequired: true, entities: ["Invoice"] },
    ],
    infra: {
      envVars: [{ name: "DATABASE_URL", required: true, example: "postgresql://localhost/app" }],
      services: [{ name: "postgres", image: "postgres:16-alpine", ports: ["5432:5432"] }],
    },
  });
}

const TASKS = [
  "## Fase 1",
  "- [ ] T001 [P] Crear entidad invoices en `src/invoices/invoice.entity.ts`",
  "- [x] T002 Endpoint GET /api/invoices en `src/invoices/invoices.controller.ts`",
].join("\n");

function input(overrides: Partial<SddAnalyzeV2Input> = {}): SddAnalyzeV2Input {
  return {
    project: { id: "p1", name: "LedgerCore", complexity: "HIGH" as never },
    stage: { status: "VERDE", mddContent: "", brdContent: null, systemSpecGraph: sampleGraph() },
    featureDir: "specs/001-ledgercore",
    tasksMarkdown: TASKS,
    hardGateEnabled: false,
    ...overrides,
  };
}

describe("buildSddAnalyzeReportV2", () => {
  it("marca Blueprint y Flujos como N/A y no exige espejos docs/sdd de gobernanza", () => {
    const r = buildSddAnalyzeReportV2(input());
    assert.equal(r.specEngine, "V2");
    assert.equal(r.artifacts.blueprint.notApplicable, true);
    assert.equal(r.artifacts.logicFlows.notApplicable, true);
    assert.equal(r.artifacts.useCases.optional, true);
    assert.equal(r.artifacts.agentGovernance.compiledFromGraph, true);
    assert.equal(r.artifacts.agentGovernance.present, true);
    assert.equal(r.artifacts.agentGovernance.pathAlignmentOk, true);
    assert.ok(!r.crossArtifactGaps.some((g) => /Gobernanza|Blueprint|\[Flujos\]|espejos/i.test(g)));
  });

  it("usa los compilados del grafo para Spec, API e Infra", () => {
    const r = buildSddAnalyzeReportV2(input());
    assert.equal(r.artifacts.spec.present, true);
    assert.equal(r.artifacts.apiContracts.present, true);
    assert.equal(r.artifacts.infra.present, true);
    assert.equal(r.systemSpec?.valid, true);
    assert.equal(r.systemSpec?.entityCount, 1);
    assert.equal(r.artifacts.tasks.totalTasks, 2);
    assert.equal(r.artifacts.tasks.openTasks, 1);
  });

  it("bloquea cuando la etapa no tiene SystemSpecGraph", () => {
    const r = buildSddAnalyzeReportV2(
      input({ stage: { status: "ROJO", mddContent: "# MDD", brdContent: null, systemSpecGraph: null } }),
    );
    assert.equal(r.summary.status, "blocked");
    assert.equal(r.systemSpec?.present, false);
    assert.ok(r.crossArtifactGaps.some((g) => g.startsWith("[Grafo V2] Sin SystemSpecGraph")));
  });

  it("bloquea cuando falta Tasks (entregable núcleo de V2)", () => {
    const r = buildSddAnalyzeReportV2(input({ tasksMarkdown: null }));
    assert.equal(r.summary.status, "blocked");
    assert.ok(r.crossArtifactGaps.some((g) => g.startsWith("[Tasks] Falta Tasks")));
  });
});
