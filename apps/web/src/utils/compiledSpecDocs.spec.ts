import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCompiledDocSections,
  compiledEmptyMessage,
  describeCompiledError,
  isV2CompiledReadonlyPanel,
  usesV2CompiledPanels,
} from "./compiledSpecDocs.js";
import { mapCompiledResponse, mapStartResponse, extractApiErrorMessage } from "./specEngineMigrationApi.js";

const compiled = mapCompiledResponse({
  engine: "V2",
  hash: "abc",
  openapi: "openapi: 3.1.0",
  dataContract: { fileName: "schema.prisma", content: "model A {}" },
  agentsMd: "# AGENTS",
  infra: { envExample: "A=1", dockerCompose: "services: {}" },
  specMd: "",
  mddMd: null,
});

describe("compiledSpecDocs", () => {
  it("api-contracts: openapi + contrato de datos", () => {
    const s = buildCompiledDocSections("api-contracts", compiled);
    assert.deepEqual(s.map((x) => x.fileName), ["openapi.yaml", "schema.prisma"]);
  });

  it("infra: .env.example y docker-compose.yml", () => {
    const s = buildCompiledDocSections("infra", compiled);
    assert.deepEqual(s.map((x) => x.fileName), [".env.example", "docker-compose.yml"]);
  });

  it("agent-governance: AGENTS.md en markdown", () => {
    const s = buildCompiledDocSections("agent-governance", compiled);
    assert.equal(s.length, 1);
    assert.equal(s[0]!.kind, "markdown");
  });

  it("omite secciones vacías y tolera null", () => {
    const partial = mapCompiledResponse({ hash: "h", openapi: "  ", infra: { envExample: "A=1" } });
    assert.deepEqual(buildCompiledDocSections("api-contracts", partial), []);
    assert.deepEqual(buildCompiledDocSections("infra", partial).map((x) => x.id), ["env-example"]);
    assert.deepEqual(buildCompiledDocSections("infra", null), []);
  });

  it("detecta paneles y motor", () => {
    assert.equal(isV2CompiledReadonlyPanel("infra"), true);
    assert.equal(isV2CompiledReadonlyPanel("mdd"), false);
    assert.equal(usesV2CompiledPanels({ specEngineVersion: "V2", projectType: "NEW" }), true);
    assert.equal(usesV2CompiledPanels({ specEngineVersion: "V2", projectType: "LEGACY" }), false);
    assert.equal(usesV2CompiledPanels({ specEngineVersion: "V1", projectType: "NEW" }), false);
  });

  it("textos de vacío y de error", () => {
    assert.equal(compiledEmptyMessage("api-contracts"), "Genera la especificación para ver los contratos");
    assert.equal(describeCompiledError(422, "NO_SYSTEM_SPEC_GRAPH", "x").empty, true);
    assert.equal(describeCompiledError(404, undefined, "x").empty, true);
    assert.equal(describeCompiledError(422, "NOT_V2", "x").empty, false);
    assert.equal(describeCompiledError(500, undefined, "falló").message, "falló");
  });
});

describe("specEngineMigrationApi / mapeo", () => {
  it("mapStartResponse normaliza 202 y 409", () => {
    const ok = mapStartResponse({ migrationId: "m1", jobId: "j1" }, "p1", false);
    assert.deepEqual(ok, { migrationId: "m1", jobId: "j1", projectId: "p1", alreadyActive: false });
    const clone = mapStartResponse({ migrationId: "m2", jobId: null, projectId: "p2" }, "p1", true);
    assert.equal(clone.projectId, "p2");
    assert.equal(clone.jobId, null);
    assert.equal(clone.alreadyActive, true);
    assert.throws(() => mapStartResponse({}, "p1", false));
  });

  it("extractApiErrorMessage admite string y lista", () => {
    assert.equal(extractApiErrorMessage({ message: "hola" }, "f"), "hola");
    assert.equal(extractApiErrorMessage({ message: ["a", "b"] }, "f"), "a; b");
    assert.equal(extractApiErrorMessage(null, "f"), "f");
  });

  it("mapCompiledResponse pone null en lo ausente", () => {
    const c = mapCompiledResponse({});
    assert.equal(c.openapi, null);
    assert.equal(c.dataContract, null);
    assert.deepEqual(c.infra, { envExample: null, dockerCompose: null });
  });
});
