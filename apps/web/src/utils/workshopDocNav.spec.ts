import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildWorkshopDocNavItems,
  getWorkshopDocPanelHeader,
  type WorkshopDocNavBuildContext,
} from "./workshopDocNav.js";

/** Contexto mínimo con todos los documentos vacíos. */
function ctx(over: Partial<WorkshopDocNavBuildContext>): WorkshopDocNavBuildContext {
  return {
    isLegacyProject: false,
    effectiveComplexityForTabs: "HIGH",
    activeLegacyState: null,
    activeWorkshopStage: null,
    phase0SummaryContent: null,
    dbgaContent: null,
    mddContent: null,
    specContent: null,
    architectureContent: null,
    useCasesContent: null,
    userStoriesContent: null,
    blueprintContent: null,
    uxUiGuideContent: null,
    aemContent: null,
    apiContractsContent: null,
    logicFlowsContent: null,
    tasksContent: null,
    agentGovernanceContent: null,
    infraContent: null,
    adrs: null,
    uiScreensContent: null,
    uiMcpActive: false,
    ...over,
  };
}

function snapshot(over: Partial<WorkshopDocNavBuildContext>): string[] {
  return buildWorkshopDocNavItems(ctx(over)).map((i) => `${i.id}=${i.label}`);
}

describe("buildWorkshopDocNavItems por motor", () => {
  it("V1 NEW HIGH conserva ids y rótulos históricos", () => {
    assert.deepEqual(snapshot({ projectType: "NEW", specEngineVersion: "V1" }), [
      "benchmark=Paso 0",
      "brd=BRD",
      "mdd=MDD",
      "spec=Spec",
      "architecture=Arq.",
      "use-cases=Casos",
      "user-stories=H.U.",
      "blueprint=Blueprint",
      "ux-ui-guide=Design System",
      "api-contracts=API",
      "logic-flows=Flujos",
      "agent-governance=Gobernanza IA",
      "tasks=Tasks",
      "infra=Infra",
      "integration=Integración",
      "adrs=ADRs",
      "aem=AEM",
    ]);
  });

  it("V2 NEW HIGH usa rótulos compilados y oculta pestañas fusionadas", () => {
    assert.deepEqual(snapshot({ projectType: "NEW", specEngineVersion: "V2" }), [
      "benchmark=Paso 0",
      "brd=BRD",
      "mdd=MDD (compilado)",
      "spec=SPEC.md",
      "use-cases=Casos y H.U.",
      "ux-ui-guide=Design System",
      "api-contracts=Contratos",
      "agent-governance=AGENTS.md",
      "tasks=Tasks",
      "infra=Infra (compilada)",
      "integration=Integración",
      "adrs=ADRs",
      "aem=AEM",
    ]);
  });

  it("V2 NEW LOW: Contratos y AGENTS.md visibles; sin MDD, Casos ni Infra", () => {
    assert.deepEqual(
      snapshot({ projectType: "NEW", specEngineVersion: "V2", effectiveComplexityForTabs: "LOW" }),
      [
        "benchmark=Paso 0",
        "brd=BRD",
        "spec=SPEC.md",
        "ux-ui-guide=Design System",
        "api-contracts=Contratos",
        "tasks=Tasks",
        "agent-governance=AGENTS.md",
        "integration=Integración",
        "adrs=ADRs",
        "aem=AEM",
      ],
    );
  });

  it("LEGACY con motor V2 conserva rótulos V1", () => {
    const labels = snapshot({
      isLegacyProject: true,
      projectType: "LEGACY",
      specEngineVersion: "V2",
      legacyStageOrdinal: 1,
    });
    assert.ok(labels.includes("mdd=MDD"));
    assert.ok(labels.includes("spec=Spec"));
    assert.ok(labels.includes("agent-governance=Gobernanza IA"));
  });
});

describe("getWorkshopDocPanelHeader por motor", () => {
  it("V2 rotula los entregables compilados", () => {
    for (const [panel, title] of [
      ["mdd", "Master Design Document (compilado)"],
      ["spec", "SPEC.md"],
      ["api-contracts", "Contratos"],
      ["infra", "Infraestructura (compilada)"],
      ["agent-governance", "AGENTS.md"],
      ["use-cases", "Casos de uso y historias de usuario"],
    ] as const) {
      assert.equal(getWorkshopDocPanelHeader(panel, { specEngineVersion: "V2" }).title, title);
    }
  });

  it("V1 y motor ausente conservan los títulos históricos", () => {
    assert.equal(getWorkshopDocPanelHeader("mdd").title, "Master Design Document");
    assert.equal(getWorkshopDocPanelHeader("agent-governance", { specEngineVersion: "V1" }).title, "Gobernanza de agentes IA");
    assert.equal(getWorkshopDocPanelHeader("api-contracts").title, "API Contracts");
  });

  it("paneles sin rótulo V2 no cambian", () => {
    assert.equal(getWorkshopDocPanelHeader("brd", { specEngineVersion: "V2" }).title, "Business Requirements Document");
  });
});

describe("etiqueta «opcional» en V2", () => {
  const optionalIds = (over: Partial<WorkshopDocNavBuildContext>) =>
    buildWorkshopDocNavItems(ctx(over))
      .filter((i) => i.optional)
      .map((i) => i.id)
      .sort();

  it("V2 NEW marca use-cases, ux-ui-guide y aem; BRD y MDD siguen obligatorios", () => {
    const items = buildWorkshopDocNavItems(ctx({ specEngineVersion: "V2" }));
    assert.deepEqual(optionalIds({ specEngineVersion: "V2" }), ["aem", "use-cases", "ux-ui-guide"]);
    for (const id of ["benchmark", "brd", "mdd"]) {
      const item = items.find((i) => i.id === id);
      assert.ok(item?.required, `${id} debe ser obligatorio`);
      assert.ok(!item?.optional, `${id} no debe ser opcional`);
    }
  });

  it("V1 no marca ningún documento como opcional", () => {
    assert.deepEqual(optionalIds({ specEngineVersion: "V1" }), []);
    assert.deepEqual(optionalIds({}), []);
  });

  it("LEGACY no marca opcionales aunque el motor sea V2", () => {
    assert.deepEqual(optionalIds({ isLegacyProject: true, projectType: "LEGACY", specEngineVersion: "V2" }), []);
  });
});

