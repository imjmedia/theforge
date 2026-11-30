import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ProjectTypeEnum } from "@theforge/shared-types";
import {
  isLegacyModificationStage,
  isTabVisibleForComplexity,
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

describe("specEngineVersion V2", () => {
  const hidden = ["blueprint", "architecture", "logic-flows", "agent-governance"] as const;
  const kept = ["spec", "mdd", "api-contracts", "tasks", "adrs", "ui-screens", "brd", "use-cases", "user-stories", "ux-ui-guide", "aem", "integration", "handoff-spec"] as const;
  it("V2 oculta prosa técnica v1 y mantiene el resto", () => {
    for (const t of hidden) assert.equal(isTabVisibleForComplexity(t, "HIGH", { specEngineVersion: "V2" }), false);
    for (const t of kept) assert.equal(isTabVisibleForComplexity(t, "HIGH", { specEngineVersion: "V2" }), true);
  });
  it("V1 y undefined conservan reglas", () => {
    for (const t of hidden) {
      assert.equal(isTabVisibleForComplexity(t, "HIGH", { specEngineVersion: "V1" }), true);
      assert.equal(isTabVisibleForComplexity(t, "HIGH"), true);
    }
  });
});
