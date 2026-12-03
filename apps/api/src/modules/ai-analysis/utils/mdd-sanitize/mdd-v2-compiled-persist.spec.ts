/**
 * Un MDD compilado desde SystemSpecGraph (motor v2) debe sobrevivir intacto al pipeline de persistencia:
 * sin aplanar §1, sin heurísticas de V1 y sin stubs de inventario/journey (tablas `python`/`react`, `GET /api/v1/python`).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compileSystemSpecToMdd7Sections, systemSpecGraphSchema } from "@theforge/shared-types";

import { applyDeterministicMddRepairs } from "../../../projects/mdd-deterministic-repair.util.js";
import { validateMddStructure } from "./section-merge.js";
import { applyPreDeliveryGateFixes, prepareMddMarkdownForPersist } from "./persist-pipeline.js";

function compiledMdd(): string {
  const spec = systemSpecGraphSchema.parse({
    projectName: "Anonimizador",
    summary: "Plataforma web interna que anonimiza documentos antes de compartirlos.",
    scope: { inScope: ["Acceso OIDC", "Roles con denegación por defecto"], outOfScope: ["OCR"], actors: [{ name: "admin", description: "Administra" }] },
    entities: [{ name: "Documento", tableName: "documentos", primaryKey: "id", fields: [{ name: "id", type: "UUID", constraints: [] }] }],
    invariants: [
      {
        id: "inv_logout_no_elimina_documentos",
        title: "El fin de sesión no elimina documentos",
        rule: "El logout revoca la sesión pero no modifica fechaExpiracion ni elimina documentos.",
        entities: ["SesionOIDCLocal", "Documento"],
      },
    ],
  });
  return compileSystemSpecToMdd7Sections(spec);
}

describe("MDD v2 compilado a través del pipeline de persistencia", () => {
  it("prepareMddMarkdownForPersist no aplana §1 ni rompe el heading de las invariantes", () => {
    const out = prepareMddMarkdownForPersist(compiledMdd());
    assert.match(out, /^## 1\. Contexto y Alcance\s*$/m, "el heading de §1 no debe llevar el cuerpo pegado");
    assert.match(out, /^### In-Scope\s*$/m);
    assert.match(out, /^- Acceso OIDC$/m);
    assert.match(out, /^#### inv_logout_no_elimina_documentos: El fin de sesión no elimina documentos/m);
    assert.deepEqual(validateMddStructure(out).missingSections, []);
  });

  it("applyPreDeliveryGateFixes conserva las listas de §1", () => {
    const out = applyPreDeliveryGateFixes(compiledMdd());
    assert.match(out, /^## 1\. Contexto y Alcance\s*$/m);
    assert.match(out, /^### In-Scope\s*$/m);
  });

  it("las reparaciones por inventario de V1 no inyectan tablas ni endpoints espurios", () => {
    const base = compiledMdd();
    const out = applyDeterministicMddRepairs(base, {
      dbgaMarkdown: "Stack: Python, React, Vite. Entidades: Documento.",
      brdMarkdown: null,
    });
    assert.doesNotMatch(out.markdown, /Domain inventory stubs/);
    assert.doesNotMatch(out.markdown, /journey core — auto/);
    assert.doesNotMatch(out.markdown, /CREATE TABLE (python|react|vite)\b/i);
  });

  it("prepareMddMarkdownForPersist preserva todos los fences JSON de §4 y gherkin de §5 en MDD v2", () => {
    const spec = systemSpecGraphSchema.parse({
      projectName: "Demo",
      summary: "Demo",
      scope: { inScope: ["a"], outOfScope: ["b"], actors: [{ name: "owner", description: "Owner" }] },
      entities: [
        {
          name: "User",
          tableName: "users",
          primaryKey: "id",
          fields: [
            { name: "id", type: "UUID", required: true, constraints: [] },
            { name: "email", type: "String", required: true, constraints: [] },
          ],
        },
      ],
      endpoints: [
        { method: "POST", path: "/api/v1/auth/register", description: "Registra", authRequired: false, rolesAllowed: [], targetEntity: "User" },
        { method: "POST", path: "/api/v1/auth/login", description: "Login", authRequired: false, rolesAllowed: [], targetEntity: "User" },
      ],
      invariants: [
        { id: "inv-1", title: "RLS", rule: "Aislamiento", entities: ["User"], gherkin: "Given A When B Then C" },
        { id: "inv-2", title: "Limit", rule: "Limite", entities: ["User"], gherkin: "Given X When Y Then Z" },
      ],
      security: { authStrategy: "JWT", rbacMatrix: [{ role: "owner", resource: "User", actions: ["manage"] }] },
      infra: { healthCheckPath: "/health", envVars: [{ name: "DATABASE_URL", required: true, example: "pg://..." }] },
    });
    const compiled = compileSystemSpecToMdd7Sections(spec);
    const out = prepareMddMarkdownForPersist(compiled);
    assert.equal((out.match(/```/g) ?? []).length, (compiled.match(/```/g) ?? []).length);
    assert.match(out, /\*\*Request body:\*\*\n+```json\n\{[\s\S]*?\}\n```\n+\*\*Response body:\*\*\n+```json\n\{[\s\S]*?\}\n```/);
    assert.match(out, /```gherkin\nGiven A When B Then C\n```/);
    assert.match(out, /```gherkin\nGiven X When Y Then Z\n```/);
  });
});
