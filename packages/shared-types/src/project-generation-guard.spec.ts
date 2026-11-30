import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDeliverableReadiness,
  deliverableKindsRequiredBefore,
  evaluateGenerationGate,
  MIN_GENERATION_CONTENT_LEN,
} from "./project-generation-guard.js";

const READY = "x".repeat(MIN_GENERATION_CONTENT_LEN);

describe("deliverableKindsRequiredBefore", () => {
  it("HIGH spec requires mdd only (wave 0)", () => {
    const required = deliverableKindsRequiredBefore("spec", "HIGH");
    assert.deepEqual(required, ["mdd_canonical"]);
  });

  it("HIGH blueprint requires W0 and W1", () => {
    const required = deliverableKindsRequiredBefore("blueprint", "HIGH");
    assert.ok(required.includes("mdd_canonical"));
    assert.ok(required.includes("spec"));
    assert.ok(required.includes("architecture"));
  });

  it("HIGH tasks requires prior waves", () => {
    const required = deliverableKindsRequiredBefore("tasks", "HIGH");
    assert.ok(required.includes("blueprint"));
    assert.ok(!required.includes("tasks"));
  });

  it("V2: tasks solo exige mdd_canonical en HIGH y nada en LOW/MEDIUM", () => {
    assert.deepEqual(deliverableKindsRequiredBefore("tasks", "HIGH", "V2"), ["mdd_canonical"]);
    assert.deepEqual(deliverableKindsRequiredBefore("tasks", "MEDIUM", "V2"), []);
    assert.deepEqual(deliverableKindsRequiredBefore("tasks", "LOW", "V2"), []);
  });

  it("V2: un destino fuera de las oleadas V2 no hereda prerrequisitos de V1", () => {
    assert.deepEqual(deliverableKindsRequiredBefore("blueprint", "HIGH", "V2"), []);
    assert.deepEqual(deliverableKindsRequiredBefore("spec", "HIGH", "V2"), []);
  });

  it("V1 explícito se comporta igual que sin motor", () => {
    assert.deepEqual(
      deliverableKindsRequiredBefore("tasks", "HIGH", "V1"),
      deliverableKindsRequiredBefore("tasks", "HIGH"),
    );
  });
});

describe("evaluateGenerationGate", () => {
  const baseReady = buildDeliverableReadiness({
    mddContent: READY,
    specContent: READY,
    architectureContent: READY,
    blueprintContent: READY,
    apiContractsContent: READY,
    logicFlowsContent: READY,
    userStoriesContent: READY,
    useCasesContent: READY,
    uxUiGuideContent: READY,
    tasksContent: READY,
    infraContent: READY,
    agentGovernanceContent: READY,
  });

  it("V2: permite generar tasks con solo el MDD listo; V1 lo bloquea por upstream faltante", () => {
    const onlyMdd = buildDeliverableReadiness({ mddContent: READY });
    const v2 = evaluateGenerationGate({
      complexity: "HIGH",
      contentReady: onlyMdd,
      mddStreamActive: false,
      activeJobs: [],
      requestedType: "tasks",
      specEngineVersion: "V2",
    });
    assert.equal(v2.allowed, true);
    const v1 = evaluateGenerationGate({
      complexity: "HIGH",
      contentReady: onlyMdd,
      mddStreamActive: false,
      activeJobs: [],
      requestedType: "tasks",
    });
    assert.equal(v1.allowed, false);
    assert.equal(v1.blockReason, "missing_upstream");
  });

  it("blocks spec when mdd job is queued", () => {
    const gate = evaluateGenerationGate({
      complexity: "HIGH",
      contentReady: { ...baseReady, mdd_canonical: false },
      mddStreamActive: false,
      activeJobs: [{ jobId: "1", type: "cascade", status: "queued" }],
      requestedType: "spec",
    });
    assert.equal(gate.allowed, false);
    assert.equal(gate.blockReason, "project_busy");
  });

  it("blocks spec when mdd stream active", () => {
    const gate = evaluateGenerationGate({
      complexity: "HIGH",
      contentReady: baseReady,
      mddStreamActive: true,
      activeJobs: [],
      requestedType: "spec",
    });
    assert.equal(gate.allowed, false);
    assert.equal(gate.blockReason, "mdd_stream");
  });

  it("blocks tasks when spec job active even if spec content exists", () => {
    const gate = evaluateGenerationGate({
      complexity: "HIGH",
      contentReady: baseReady,
      mddStreamActive: false,
      activeJobs: [{ jobId: "2", type: "spec", status: "active" }],
      requestedType: "tasks",
    });
    assert.equal(gate.allowed, false);
    assert.ok(gate.reason?.includes("Spec"));
  });

  it("allows architecture when spec job active is same-type only", () => {
    const gate = evaluateGenerationGate({
      complexity: "HIGH",
      contentReady: baseReady,
      mddStreamActive: false,
      activeJobs: [{ jobId: "3", type: "architecture", status: "active" }],
      requestedType: "architecture",
    });
    assert.equal(gate.allowed, true);
  });

  describe("jobs exclusivos de migración de motor", () => {
    const base = { complexity: "HIGH" as const, contentReady: baseReady };

    it("spec-engine-migrate se permite con el proyecto libre", () => {
      const gate = evaluateGenerationGate({
        ...base,
        mddStreamActive: false,
        activeJobs: [],
        requestedType: "spec-engine-migrate",
      });
      assert.equal(gate.allowed, true);
    });

    it("spec-engine-migrate se bloquea con cualquier otro job activo", () => {
      const gate = evaluateGenerationGate({
        ...base,
        mddStreamActive: false,
        activeJobs: [{ jobId: "4", type: "infra", status: "queued" }],
        requestedType: "spec-engine-migrate",
      });
      assert.equal(gate.allowed, false);
      assert.equal(gate.blockReason, "project_busy");
    });

    it("spec-engine-rollback se bloquea con stream MDD activo", () => {
      const gate = evaluateGenerationGate({
        ...base,
        mddStreamActive: true,
        activeJobs: [],
        requestedType: "spec-engine-rollback",
      });
      assert.equal(gate.allowed, false);
      assert.equal(gate.blockReason, "mdd_stream");
    });

    it("cualquier otro tipo se bloquea mientras corre una migración, incluso el mismo tipo", () => {
      for (const requestedType of ["spec", "tasks", "cascade", "doc-reconcile-partial", "spec-engine-migrate"] as const) {
        const gate = evaluateGenerationGate({
          ...base,
          mddStreamActive: false,
          activeJobs: [{ jobId: "5", type: "spec-engine-migrate", status: "active" }],
          requestedType,
        });
        assert.equal(gate.allowed, false, requestedType);
        assert.equal(gate.blockReason, "project_busy", requestedType);
      }
    });

    it("un rollback activo bloquea doc-reconcile-partial (que sin él se permitiría)", () => {
      const gate = evaluateGenerationGate({
        ...base,
        mddStreamActive: false,
        activeJobs: [{ jobId: "6", type: "spec-engine-rollback", status: "active" }],
        requestedType: "doc-reconcile-partial",
      });
      assert.equal(gate.allowed, false);
    });
  });
});
