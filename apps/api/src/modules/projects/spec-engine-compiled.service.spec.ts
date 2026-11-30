import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NotFoundException, UnprocessableEntityException } from "@nestjs/common";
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
});
