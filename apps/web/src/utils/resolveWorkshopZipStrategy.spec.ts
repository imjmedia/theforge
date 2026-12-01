import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveWorkshopZipStrategy } from "./downloadRepoHandoff.js";

describe("resolveWorkshopZipStrategy", () => {
  it("V2 sin gobernanza usa el handoff compilado, no el ZIP plano", () => {
    assert.equal(
      resolveWorkshopZipStrategy({ projectId: "p1", hasAgentGovernance: false, specEngineVersion: "V2" }),
      "v2-handoff",
    );
  });

  it("V2 con gobernanza también usa el handoff compilado", () => {
    assert.equal(
      resolveWorkshopZipStrategy({ projectId: "p1", hasAgentGovernance: true, specEngineVersion: "V2" }),
      "v2-handoff",
    );
  });

  it("V1 conserva gobernanza → handoff y sin gobernanza → documentos", () => {
    assert.equal(
      resolveWorkshopZipStrategy({ projectId: "p1", hasAgentGovernance: true, specEngineVersion: "V1" }),
      "governance-handoff",
    );
    assert.equal(
      resolveWorkshopZipStrategy({ projectId: "p1", hasAgentGovernance: false, specEngineVersion: "V1" }),
      "documents",
    );
  });

  it("sin projectId siempre cae a documentos", () => {
    assert.equal(
      resolveWorkshopZipStrategy({ projectId: " ", hasAgentGovernance: true, specEngineVersion: "V2" }),
      "documents",
    );
  });
});
