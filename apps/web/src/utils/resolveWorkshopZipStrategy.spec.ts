import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveWorkshopZipStrategy } from "./downloadRepoHandoff.js";

describe("resolveWorkshopZipStrategy", () => {
  it("V2 sin gobernanza descarga documentos (el handoff ejecutable va por Llevar al repo)", () => {
    assert.equal(
      resolveWorkshopZipStrategy({ projectId: "p1", hasAgentGovernance: false, specEngineVersion: "V2" }),
      "documents",
    );
  });

  it("V2 con gobernanza también descarga documentos (sin duplicar handoff ni saltarse ediciones)", () => {
    assert.equal(
      resolveWorkshopZipStrategy({ projectId: "p1", hasAgentGovernance: true, specEngineVersion: "V2" }),
      "documents",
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
