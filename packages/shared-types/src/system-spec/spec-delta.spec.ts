import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDocumentationGapPayloadFromSpecDelta,
  specDeltaProposalSchema,
} from "./spec-delta.js";

describe("spec-delta", () => {
  it("valida propuesta válida y genera payload HITL para DocumentationGap", () => {
    const parsed = specDeltaProposalSchema.parse({
      projectId: "proj-1",
      targetSection: "entities",
      operation: "update",
      targetName: "Order",
      reason: "Order requiere campo currency ISO-4217 para soportar cobros multi-moneda en Stripe.",
      proposedPatch: { addField: { name: "currency", type: "string", required: true } },
      evidence: {
        codePaths: ["apps/api/src/orders/orders.service.ts"],
        taskId: "T-014",
      },
    });

    const gap = buildDocumentationGapPayloadFromSpecDelta(parsed);
    assert.ok(gap.description.length >= 40);
    assert.equal(gap.evidence.reference, "SystemSpecGraph:entities:Order");
    assert.deepEqual(gap.evidence.codePaths, ["apps/api/src/orders/orders.service.ts"]);
    assert.ok(gap.affectedArtifacts.includes("spec"));
    const snippet = JSON.parse(gap.evidence.snippet);
    assert.equal(snippet.kind, "system_spec_delta_v2");
    assert.equal(snippet.operation, "update");
    assert.equal(snippet.proposedPatch.addField.name, "currency");
  });

  it("rechaza reason demasiado corto o targetSection inválido", () => {
    const bad = specDeltaProposalSchema.safeParse({
      projectId: "proj-1",
      targetSection: "unknown_section",
      operation: "update",
      targetName: "Order",
      reason: "muy corto",
    });
    assert.equal(bad.success, false);
  });
});
