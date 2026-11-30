import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ProjectTypeEnum } from "@theforge/shared-types";
import {
  getVisibleWorkshopTabs,
  isLegacyModificationStage,
  isTabVisibleForComplexity,
  resolveFallbackPanel,
  type WorkshopDocTab,
} from "./complexityTabs.js";

describe("complexityTabs / projectType helpers", () => {
  it("isLegacyModificationStage solo LEGACY etapa ≥ 2", () => {
    assert.equal(isLegacyModificationStage(ProjectTypeEnum.enum.NEW, 2), false);
    assert.equal(isLegacyModificationStage(ProjectTypeEnum.enum.LEGACY, 1), false);
    assert.equal(isLegacyModificationStage(ProjectTypeEnum.enum.LEGACY, 2), true);
  });

  it("MEDIUM + NEW oculta mdd; MEDIUM + LEGACY lo muestra", () => {
    const mdd: WorkshopDocTab = "mdd";
    assert.equal(
      isTabVisibleForComplexity(mdd, "MEDIUM", { projectType: ProjectTypeEnum.enum.NEW }),
      false,
    );
    assert.equal(
      isTabVisibleForComplexity(mdd, "MEDIUM", {
        projectType: ProjectTypeEnum.enum.LEGACY,
        legacyStageOrdinal: 1,
      }),
      true,
    );
  });

  it("DESIGN_FIRST muestra pestañas de diseño y oculta benchmark", () => {
    const df = ProjectTypeEnum.enum.DESIGN_FIRST;
    assert.equal(isTabVisibleForComplexity("design-screens", "HIGH", { projectType: df }), true);
    assert.equal(isTabVisibleForComplexity("design-data-needs", "HIGH", { projectType: df }), true);
    assert.equal(isTabVisibleForComplexity("design-contract", "HIGH", { projectType: df }), true);
    assert.equal(isTabVisibleForComplexity("benchmark", "HIGH", { projectType: df }), false);
    assert.equal(isTabVisibleForComplexity("design-screens", "HIGH", { projectType: ProjectTypeEnum.enum.NEW }), false);
  });
});

const NEW = ProjectTypeEnum.enum.NEW;
const DF = ProjectTypeEnum.enum.DESIGN_FIRST;
const LEG = ProjectTypeEnum.enum.LEGACY;
const COMPLEXITIES = ["LOW", "MEDIUM", "HIGH"] as const;

const SUPPLEMENTARY: WorkshopDocTab[] = ["integration", "aem", "handoff-spec"];

/** Matriz V2 esperada (sin las pestañas suplementarias, siempre visibles). */
const V2_EXPECTED: Record<string, Record<(typeof COMPLEXITIES)[number], WorkshopDocTab[]>> = {
  NEW: {
    LOW: ["benchmark", "brd", "spec", "ux-ui-guide", "ui-screens", "api-contracts", "agent-governance", "tasks", "adrs"],
    MEDIUM: ["benchmark", "brd", "spec", "ux-ui-guide", "ui-screens", "api-contracts", "agent-governance", "tasks", "adrs"],
    HIGH: ["benchmark", "brd", "mdd", "spec", "use-cases", "ux-ui-guide", "ui-screens", "api-contracts", "agent-governance", "tasks", "infra", "adrs"],
  },
  DESIGN_FIRST: {
    LOW: ["brd", "spec", "ux-ui-guide", "api-contracts", "agent-governance", "tasks", "adrs", "design-screens", "design-data-needs", "design-contract"],
    MEDIUM: ["brd", "spec", "ux-ui-guide", "api-contracts", "agent-governance", "tasks", "adrs", "design-screens", "design-data-needs", "design-contract"],
    HIGH: ["brd", "spec", "use-cases", "ux-ui-guide", "api-contracts", "agent-governance", "tasks", "infra", "adrs", "design-screens", "design-data-needs", "design-contract"],
  },
};

function sorted(tabs: WorkshopDocTab[]): WorkshopDocTab[] {
  return [...tabs].sort();
}

describe("matriz de pestañas motor V2 × tipo × complejidad", () => {
  for (const [label, pt] of [["NEW", NEW], ["DESIGN_FIRST", DF]] as const) {
    for (const c of COMPLEXITIES) {
      it(`V2 ${label} ${c}`, () => {
        const got = getVisibleWorkshopTabs(c, { projectType: pt, specEngineVersion: "V2" });
        assert.deepEqual(sorted(got), sorted([...V2_EXPECTED[label]![c], ...SUPPLEMENTARY]));
      });
    }
  }

  it("V2 oculta Arq., Flujos, Blueprint y H.U. y muestra AGENTS.md y Contratos incluso en LOW", () => {
    for (const t of ["architecture", "logic-flows", "blueprint", "user-stories"] as const) {
      for (const c of COMPLEXITIES) {
        assert.equal(isTabVisibleForComplexity(t, c, { projectType: NEW, specEngineVersion: "V2" }), false, `${t} ${c}`);
      }
    }
    assert.equal(isTabVisibleForComplexity("agent-governance", "LOW", { projectType: NEW, specEngineVersion: "V2" }), true);
    assert.equal(isTabVisibleForComplexity("api-contracts", "LOW", { projectType: NEW, specEngineVersion: "V2" }), true);
  });

  it("V1 y motor ausente producen la misma matriz", () => {
    for (const pt of [NEW, DF, LEG]) {
      for (const c of COMPLEXITIES) {
        assert.deepEqual(
          getVisibleWorkshopTabs(c, { projectType: pt }),
          getVisibleWorkshopTabs(c, { projectType: pt, specEngineVersion: "V1" }),
        );
      }
    }
  });

  it("V1 conserva su comportamiento (HIGH NEW muestra Blueprint y Gobernanza)", () => {
    for (const t of ["blueprint", "architecture", "logic-flows", "agent-governance", "user-stories"] as const) {
      assert.equal(isTabVisibleForComplexity(t, "HIGH", { projectType: NEW, specEngineVersion: "V1" }), true);
    }
  });

  it("LEGACY no cambia entre V1 y V2", () => {
    for (const c of COMPLEXITIES) {
      for (const ordinal of [1, 2]) {
        assert.deepEqual(
          getVisibleWorkshopTabs(c, { projectType: LEG, legacyStageOrdinal: ordinal, specEngineVersion: "V2" }),
          getVisibleWorkshopTabs(c, { projectType: LEG, legacyStageOrdinal: ordinal, specEngineVersion: "V1" }),
        );
      }
    }
  });

  it("AEM, Integración y Handoff Spec siempre visibles", () => {
    for (const pt of [NEW, DF, LEG]) {
      for (const c of COMPLEXITIES) {
        for (const v of ["V1", "V2"] as const) {
          for (const t of SUPPLEMENTARY) {
            assert.equal(isTabVisibleForComplexity(t, c, { projectType: pt, specEngineVersion: v }), true);
          }
        }
      }
    }
  });
});

describe("resolveFallbackPanel", () => {
  it("null si el panel es visible o no es pestaña de documento", () => {
    assert.equal(resolveFallbackPanel("spec", "LOW", { projectType: NEW }), null);
    assert.equal(resolveFallbackPanel("plugin:x/y", "LOW", { projectType: NEW }), null);
    assert.equal(resolveFallbackPanel("agent-session-log", "MEDIUM", { projectType: NEW }), null);
  });

  it("LOW oculta MDD/Blueprint/API en V1 y redirige a spec", () => {
    for (const t of ["mdd", "blueprint", "api-contracts"]) {
      assert.equal(resolveFallbackPanel(t, "LOW", { projectType: NEW }), "spec");
    }
  });

  it("MEDIUM: NEW → spec, LEGACY → mdd", () => {
    assert.equal(resolveFallbackPanel("infra", "MEDIUM", { projectType: NEW }), "spec");
    assert.equal(resolveFallbackPanel("infra", "MEDIUM", { projectType: LEG, legacyStageOrdinal: 1 }), "mdd");
  });

  it("V2: panel oculto tras migrar redirige a spec (también en HIGH)", () => {
    assert.equal(resolveFallbackPanel("blueprint", "HIGH", { projectType: NEW, specEngineVersion: "V1" }), null);
    assert.equal(resolveFallbackPanel("blueprint", "HIGH", { projectType: NEW, specEngineVersion: "V2" }), "spec");
    assert.equal(resolveFallbackPanel("user-stories", "HIGH", { projectType: DF, specEngineVersion: "V2" }), "design-screens");
    assert.equal(resolveFallbackPanel("mdd", "MEDIUM", { projectType: NEW, specEngineVersion: "V2" }), "spec");
  });

  it("DESIGN_FIRST: V1 conserva el comportamiento previo (spec); solo V2 redirige a design-screens", () => {
    assert.equal(resolveFallbackPanel("benchmark", "HIGH", { projectType: DF }), "spec");
    assert.equal(resolveFallbackPanel("benchmark", "HIGH", { projectType: DF, specEngineVersion: "V1" }), "spec");
    assert.equal(resolveFallbackPanel("benchmark", "HIGH", { projectType: DF, specEngineVersion: "V2" }), "design-screens");
  });
});
