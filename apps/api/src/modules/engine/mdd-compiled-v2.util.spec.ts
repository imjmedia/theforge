import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isCompiledSystemSpecMdd } from "./mdd-compiled-v2.util.js";

describe("isCompiledSystemSpecMdd", () => {
  it("detecta la cabecera compilada", () => {
    assert.equal(isCompiledSystemSpecMdd("> Generado determinísticamente desde SystemSpecGraph (1.0)."), true);
  });
  it("detecta el contrato Prisma aunque se haya perdido la cabecera", () => {
    const md = "# Master Design Document\n\n```prisma\n// Contrato Prisma compilado determinísticamente desde SystemSpecGraph (X)\n```";
    assert.equal(isCompiledSystemSpecMdd(md), true);
  });
  it("un MDD V1 no se detecta", () => {
    assert.equal(isCompiledSystemSpecMdd("# MDD\n\n## 1. Contexto"), false);
  });
});
