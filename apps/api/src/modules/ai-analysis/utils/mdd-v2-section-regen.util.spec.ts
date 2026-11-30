import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compileSystemSpecToMdd7Sections, systemSpecGraphSchema } from "@theforge/shared-types";

import { regenerateMddSectionFromGraph } from "./mdd-v2-section-regen.util.js";
import {
  extractArquitecturaSectionBody,
  extractContextSectionBody,
  extractSection3Body,
  extractSection4Body,
  extractSection5Body,
  extractSection6Body,
  extractSection7Body,
  validateMddStructure,
} from "./mdd-sanitize/section-merge.js";

const f = (name: string, type: string, extra: Record<string, unknown> = {}) => ({ name, type, required: true, constraints: [], ...extra });

function graph() {
  return systemSpecGraphSchema.parse({
    projectName: "Anonimizador",
    summary: "Plataforma web interna que anonimiza documentos.",
    scope: { inScope: ["Acceso OIDC"], outOfScope: ["OCR"], actors: [{ name: "admin", description: "Administra" }] },
    stack: { runtime: "Python 3.12", backendFramework: "FastAPI", frontendFramework: "React", database: "PostgreSQL 16", orm: "SQLAlchemy 2.0", packageManager: "pnpm", packages: [] },
    entities: [
      { name: "Documento", tableName: "documento", primaryKey: "id", fields: [f("id", "UUID"), f("dekEnvuelta", "Bytes", { required: false })] },
      { name: "RegistroUso", tableName: "registro_uso", primaryKey: "id", fields: [f("id", "BigInt"), f("accion", "String")] },
    ],
    invariants: [{ id: "inv_a", title: "Titulo A", rule: "Regla A.", entities: ["Documento"] }],
  });
}

const EXTRACT: Record<number, (d: string) => string | null> = {
  1: extractContextSectionBody, 2: extractArquitecturaSectionBody, 3: extractSection3Body, 4: extractSection4Body,
  5: extractSection5Body, 6: extractSection6Body, 7: extractSection7Body,
};

describe("regenerateMddSectionFromGraph (V2)", () => {
  const g = graph();
  const compiled = compileSystemSpecToMdd7Sections(g);

  it("§3 corrupta se reemplaza por la del grafo y el resto del MDD se conserva", () => {
    // MDD actual: §3 con tablas espurias de V1 y §5 con una edición manual.
    const current = compiled
      .replace(/## 3\. Modelo de Datos[\s\S]*?(?=\n## 4\.)/, "## 3. Modelo de Datos\n\n```sql\nCREATE TABLE python (id UUID PRIMARY KEY);\n```\n")
      .replace("Regla A.", "Regla A. EDICIÓN MANUAL.");
    const res = regenerateMddSectionFromGraph(current, g, 3);
    assert.ok(res.ok);
    if (!res.ok) return;
    assert.equal(res.changed, true);
    assert.doesNotMatch(res.markdown, /CREATE TABLE python/);
    assert.match(res.markdown, /CREATE TABLE IF NOT EXISTS documento/);
    assert.match(res.markdown, /dek_envuelta/);
    assert.match(res.markdown, /EDICIÓN MANUAL/, "no debe tocar otras secciones");
    assert.deepEqual(validateMddStructure(res.markdown).missingSections, []);
  });

  for (let n = 1; n <= 7; n++) {
    it(`§${n} sobre un MDD ya conforme al grafo no cambia nada`, () => {
      const res = regenerateMddSectionFromGraph(compiled, g, n);
      assert.ok(res.ok, JSON.stringify(res));
      if (!res.ok) return;
      assert.equal(EXTRACT[n]!(res.markdown)?.trim(), EXTRACT[n]!(compiled)?.trim());
      assert.deepEqual(validateMddStructure(res.markdown).missingSections, []);
    });
  }

  it("rechaza una sección fuera de 1–7", () => {
    assert.equal(regenerateMddSectionFromGraph(compiled, g, 9).ok, false);
  });
});
