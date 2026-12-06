import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRepoHandoffExportRequest } from "./downloadRepoHandoff.js";
import { mapCompiledResponse } from "./specEngineMigrationApi.js";

describe("buildRepoHandoffExportRequest — exportación aislada por edición", () => {
  it("sin edición conserva el nombre original y query de perfil", () => {
    const req = buildRepoHandoffExportRequest("Mi App", "minimal-executable");
    assert.equal(req.queryString, "?profile=minimal-executable");
    assert.equal(req.zipName, "Mi-App-repo-handoff.zip");
  });

  it("con edición cumulative incluye ?edition= y nombra el ZIP con la edición", () => {
    const req = buildRepoHandoffExportRequest("ForgeCloud", "minimal-executable", {
      edition: "oss-core",
      mode: "cumulative",
    });
    assert.equal(req.queryString, "?profile=minimal-executable&edition=oss-core");
    assert.equal(req.zipName, "ForgeCloud-oss-core-repo-handoff.zip");
  });

  it("con edición delta incluye ?mode=delta y sufijo -delta en el ZIP", () => {
    const req = buildRepoHandoffExportRequest("ForgeCloud", "minimal-executable", {
      edition: "commercial",
      mode: "delta",
    });
    assert.equal(req.queryString, "?profile=minimal-executable&edition=commercial&mode=delta");
    assert.equal(req.zipName, "ForgeCloud-commercial-delta-repo-handoff.zip");
  });
});

describe("mapCompiledResponse — metadatos de distribución", () => {
  it("normaliza metadatos de distribución cuando están presentes y omite si faltan", () => {
    const plain = mapCompiledResponse({ hash: "abc", openapi: "openapi: 3.1.0" });
    assert.equal(plain.distribution, undefined);

    const multi = mapCompiledResponse({
      hash: "def",
      openapi: "openapi: 3.1.0",
      distribution: {
        enabled: true,
        defaultEdition: "oss-core",
        availableEditions: [{ id: "oss-core", name: "Core", license: "Apache-2.0", extends: [] }],
        activeEdition: "oss-core",
        activeMode: "cumulative",
      },
    });
    assert.equal(multi.distribution?.enabled, true);
    assert.equal(multi.distribution?.activeEdition, "oss-core");
    assert.equal(multi.distribution?.availableEditions.length, 1);
  });
});
