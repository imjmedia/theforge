import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DELIVERABLES_BY_COMPLEXITY,
  DELIVERABLE_WAVES_BY_COMPLEXITY,
  flattenDeliverableWaves,
  resolveDeliverableWaves,
  planLegacyDeliverablesToGenerate,
} from "./deliverables-matrix.js";

describe("planLegacyDeliverablesToGenerate", () => {
  it("omite solo mdd_canonical cuando ya hay MDD; regenera el resto", () => {
    const planned = planLegacyDeliverablesToGenerate({
      complexity: "HIGH",
      hasMddContent: true,
    });
    assert.doesNotMatch(planned.join(","), /mdd_canonical/);
    assert.match(planned.join(","), /blueprint/);
    assert.match(planned.join(","), /spec/);
  });

  it("omite tasks cuando skipKinds incluye tasks", () => {
    const planned = planLegacyDeliverablesToGenerate({
      complexity: "LOW",
      hasMddContent: true,
      skipKinds: ["tasks"],
    });
    assert.doesNotMatch(planned.join(","), /tasks/);
    assert.match(planned.join(","), /user_stories/);
  });
});

describe("DELIVERABLES_BY_COMPLEXITY agent_governance ordering", () => {
  it("LOW ejecuta agent_governance después de tasks", () => {
    const kinds = DELIVERABLES_BY_COMPLEXITY.LOW;
    assert.ok(kinds.indexOf("tasks") < kinds.indexOf("agent_governance"));
  });

  it("MEDIUM y HIGH ejecutan agent_governance después de tasks", () => {
    for (const complexity of ["MEDIUM", "HIGH"] as const) {
      const kinds = DELIVERABLES_BY_COMPLEXITY[complexity];
      assert.ok(
        kinds.indexOf("tasks") < kinds.indexOf("agent_governance"),
        `${complexity}: tasks debe preceder agent_governance`,
      );
    }
  });

  it("HIGH ejecuta agent_governance después de blueprint y architecture", () => {
    const kinds = DELIVERABLES_BY_COMPLEXITY.HIGH;
    assert.ok(kinds.indexOf("blueprint") < kinds.indexOf("agent_governance"));
    assert.ok(kinds.indexOf("architecture") < kinds.indexOf("agent_governance"));
  });
});

describe("DELIVERABLE_WAVES_BY_COMPLEXITY", () => {
  it("HIGH runs tasks in last LLM wave after blueprint wave", () => {
    const waves = DELIVERABLE_WAVES_BY_COMPLEXITY.HIGH;
    const blueprintWaveIdx = waves.findIndex((w) => w.includes("blueprint"));
    const apiWaveIdx = waves.findIndex((w) => w.includes("api_contracts"));
    const tasksWaveIdx = waves.findIndex((w) => w.includes("tasks"));
    assert.ok(blueprintWaveIdx >= 0 && apiWaveIdx > blueprintWaveIdx, "blueprint debe completarse antes de api_contracts para evitar doble generación");
    assert.ok(tasksWaveIdx > apiWaveIdx);
  });

  it("flattenDeliverableWaves includes ui_screens_sync for HIGH", () => {
    const flat = flattenDeliverableWaves("HIGH");
    assert.ok(flat.includes("ui_screens_sync"));
    assert.ok(flat.indexOf("blueprint") < flat.indexOf("tasks"));
  });

  it("MEDIUM injects ui_screens_sync when web surface declared", () => {
    const mdd = "## 2. Stack\n\nReact 18 + Vite";
    const flat = flattenDeliverableWaves("MEDIUM", { hasWebSurfaces: true, mddMarkdown: mdd });
    assert.ok(flat.includes("ui_screens_sync"));
    assert.ok(flat.indexOf("ui_screens_sync") < flat.indexOf("tasks"));
  });

  it("UX_FIRST order places ui_screens_sync first and api_contracts before blueprint and tasks", () => {
    const highWaves = resolveDeliverableWaves("HIGH", { approach: "UX_FIRST" });
    assert.deepEqual(highWaves[0], ["ui_screens_sync"]);
    assert.deepEqual(highWaves[1], ["api_contracts"]);
    assert.deepEqual(highWaves[2], ["architecture"]);
    assert.deepEqual(highWaves[3], ["mdd_canonical", "blueprint"]);

    const flatHigh = flattenDeliverableWaves("HIGH", { approach: "UX_FIRST" });
    const screensIdx = flatHigh.indexOf("ui_screens_sync");
    const apiIdx = flatHigh.indexOf("api_contracts");
    const archIdx = flatHigh.indexOf("architecture");
    const bpIdx = flatHigh.indexOf("blueprint");
    const tasksIdx = flatHigh.indexOf("tasks");

    assert.ok(screensIdx === 0);
    assert.ok(screensIdx < apiIdx);
    assert.ok(apiIdx < archIdx);
    assert.ok(archIdx < bpIdx);
    assert.ok(bpIdx < tasksIdx);

    const flatMed = flattenDeliverableWaves("MEDIUM", { approach: "UX_FIRST" });
    assert.ok(flatMed.indexOf("ui_screens_sync") < flatMed.indexOf("api_contracts"));
    assert.ok(flatMed.indexOf("api_contracts") < flatMed.indexOf("tasks"));
  });

  it("DESIGN_FIRST HIGH incluye design_screens_render y api_contracts sin ui_screens_sync", () => {
    const waves = resolveDeliverableWaves("HIGH", { projectType: "DESIGN_FIRST" });
    const flat = flattenDeliverableWaves("HIGH", { projectType: "DESIGN_FIRST" });
    assert.deepEqual(waves[0], ["mdd_canonical"]);
    assert.deepEqual(waves[1], ["spec", "architecture"]);
    assert.ok(waves.some((w) => w.includes("design_screens_render")));
    assert.ok(flat.includes("api_contracts"));
    assert.ok(!flat.includes("ui_screens_sync"));
    assert.ok(flat.indexOf("design_screens_render") < flat.indexOf("tasks"));
  });

  it("DESIGN_FIRST MEDIUM omite mdd_canonical y architecture", () => {
    const flat = flattenDeliverableWaves("MEDIUM", { projectType: "DESIGN_FIRST" });
    assert.ok(!flat.includes("mdd_canonical"));
    assert.ok(!flat.includes("architecture"));
    assert.ok(flat.includes("design_screens_render"));
  });

  it("NEW HIGH sin projectType sigue igual (regresión RNF-03)", () => {
    const flat = flattenDeliverableWaves("HIGH");
    assert.ok(flat.includes("ui_screens_sync"));
    assert.ok(!flat.includes("design_screens_render"));
  });
});


import { describe as describeV2, it as itV2 } from "node:test";
import assertV2 from "node:assert/strict";
import { resolveDeliverableWaves as resolveV2 } from "./deliverables-matrix.js";

describeV2("waves V2", () => {
  itV2("V2 reduce a núcleo IA", () => {
    const w = resolveV2("HIGH", { specEngineVersion: "V2", hasWebSurfaces: true }).flat();
    assertV2.deepEqual(w, ["mdd_canonical", "ui_screens_sync", "tasks"]);
  });
  itV2("DESIGN_FIRST V2 inserta render", () => {
    const w = resolveV2("LOW", { specEngineVersion: "V2", projectType: "DESIGN_FIRST" }).flat();
    assertV2.deepEqual(w, ["design_screens_render", "tasks"]);
  });
  itV2("V1 intacto", () => {
    assertV2.ok(resolveV2("LOW", { specEngineVersion: "V1" }).flat().includes("user_stories"));
  });
});
