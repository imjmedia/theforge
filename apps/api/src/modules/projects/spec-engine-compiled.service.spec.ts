import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BadRequestException, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { systemSpecGraphSchema } from "@theforge/shared-types";
import { SpecEngineCompiledService } from "./spec-engine-compiled.service.js";

const graph = systemSpecGraphSchema.parse({ projectName: "Demo" });

function makeService(project: Record<string, unknown> | null) {
  const prisma = { project: { findUnique: async () => project } };
  return new SpecEngineCompiledService(prisma as never);
}
const stage = (systemSpecGraph: unknown) => ({ id: "s1", ordinal: 1, workflowStatus: "ACTIVE", systemSpecGraph });

describe("SpecEngineCompiledService", () => {
  it("con grafo devuelve los compilados V2", async () => {
    const r = await makeService({ specEngineVersion: "V2", stages: [stage(graph)] }).getCompiled("p");
    assert.equal(r.engine, "V2");
    assert.match(r.hash, /^[0-9a-f]{64}$/);
    assert.ok(r.openapi && r.openapi.length > 0);
    assert.ok(r.agentsMd);
    assert.ok(r.specMd);
    assert.ok(r.mddMd);
  });

  it("el hash es determinista y cambia con el grafo", async () => {
    const a = await makeService({ specEngineVersion: "V2", stages: [stage(graph)] }).getCompiled("p");
    const b = await makeService({ specEngineVersion: "V2", stages: [stage(graph)] }).getCompiled("p");
    const c = await makeService({
      specEngineVersion: "V2",
      stages: [stage(systemSpecGraphSchema.parse({ projectName: "Otro" }))],
    }).getCompiled("p");
    assert.equal(a.hash, b.hash);
    assert.notEqual(a.hash, c.hash);
  });

  it("sin grafo responde 422 NO_SYSTEM_SPEC_GRAPH", async () => {
    await assert.rejects(
      makeService({ specEngineVersion: "V2", stages: [stage(null)] }).getCompiled("p"),
      (e: unknown) =>
        e instanceof UnprocessableEntityException &&
        (e.getResponse() as { code: string }).code === "NO_SYSTEM_SPEC_GRAPH",
    );
  });

  it("proyecto V1 responde 422 NOT_V2", async () => {
    await assert.rejects(
      makeService({ specEngineVersion: "V1", stages: [stage(graph)] }).getCompiled("p"),
      (e: unknown) =>
        e instanceof UnprocessableEntityException && (e.getResponse() as { code: string }).code === "NOT_V2",
    );
  });

  it("404 si el proyecto o la etapa no existen", async () => {
    await assert.rejects(makeService(null).getCompiled("p"), NotFoundException);
    await assert.rejects(makeService({ specEngineVersion: "V2", stages: [] }).getCompiled("p"), NotFoundException);
  });

  it("CL-16 y CL-17: filtra por edición, cambia hash entre ediciones y falla cerrado con 400/422", async () => {
    // CL-17: pedir edition en grafo sin distribution → 422 DISTRIBUTION_NOT_ENABLED
    await assert.rejects(
      makeService({ specEngineVersion: "V2", stages: [stage(graph)] }).getCompiled("p", { edition: "oss-core" }),
      (e: unknown) =>
        e instanceof UnprocessableEntityException &&
        (e.getResponse() as { code: string }).code === "DISTRIBUTION_NOT_ENABLED",
    );

    const multi = systemSpecGraphSchema.parse({
      projectName: "Multi",
      distribution: {
        enabled: true,
        defaultEdition: "oss-core",
        editions: [
          { id: "oss-core", name: "Core", license: "Apache-2.0", extends: [] },
          { id: "commercial", name: "Commercial", license: "Proprietary", extends: ["oss-core"] },
        ],
        extensionPoints: [],
      },
      entities: [
        { name: "User", edition: "oss-core", fields: [{ name: "id", type: "UUID" }] },
        { name: "Invoice", edition: "commercial", fields: [{ name: "id", type: "UUID", edition: "commercial" }] },
      ],
      endpoints: [
        { path: "/api/users", method: "GET", authRequired: false, targetEntity: "User", edition: "oss-core" },
        { path: "/api/invoices", method: "POST", authRequired: false, targetEntity: "Invoice", edition: "commercial" },
      ],
    });

    const svc = makeService({ specEngineVersion: "V2", stages: [stage(multi)] });
    const oss = await svc.getCompiled("p", { edition: "oss-core" });
    const com = await svc.getCompiled("p", { edition: "commercial" });
    assert.equal(oss.distribution.enabled, true);
    assert.equal(oss.distribution.activeEdition, "oss-core");
    assert.equal(com.distribution.activeEdition, "commercial");
    assert.notEqual(oss.hash, com.hash);
    assert.equal((oss.openapi ?? "").includes("/api/invoices"), false);
    assert.equal((com.openapi ?? "").includes("/api/invoices"), true);

    // CL-16: edición inexistente → 400 INVALID_EDITION
    await assert.rejects(
      svc.getCompiled("p", { edition: "enterprise" }),
      (e: unknown) =>
        e instanceof BadRequestException &&
        (e.getResponse() as { code: string }).code === "INVALID_EDITION",
    );
  });
});
