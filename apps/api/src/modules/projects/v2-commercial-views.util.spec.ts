import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { systemSpecGraphSchema } from "@theforge/shared-types";
import { compileUnifiedUseCasesAndStoriesMarkdown } from "./v2-commercial-views.util.js";

describe("compileUnifiedUseCasesAndStoriesMarkdown", () => {
  it("fallback sin spec", () => {
    const md = compileUnifiedUseCasesAndStoriesMarkdown(null, { fallbackUseCases: "UC legacy" });
    assert.match(md, /UC legacy/);
    assert.match(compileUnifiedUseCasesAndStoriesMarkdown(null), /Sin SystemSpecGraph/);
  });
  it("compila desde spec de forma determinista", () => {
    const spec = systemSpecGraphSchema.parse({
      projectName: "X",
      scope: { actors: [{ name: "Admin" }] },
      entities: [{ name: "Item", fields: [{ name: "id", type: "string" }] }],
      endpoints: [{ path: "/items", method: "GET", description: "Listar items" }],
      screens: [{ id: "s1", name: "Lista", route: "/items" }],
      invariants: [{ id: "INV-1", title: "T", rule: "R" }],
    });
    const md = compileUnifiedUseCasesAndStoriesMarkdown(spec);
    assert.match(md, /CU-01: Listar items/);
    assert.match(md, /HU-01: Lista/);
    assert.match(md, /INV-1/);
    assert.equal(md, compileUnifiedUseCasesAndStoriesMarkdown(spec));
  });

  it("normaliza actores, asigna rol correcto a las HU y agrega casos de sistema", () => {
    const spec = systemSpecGraphSchema.parse({
      projectName: "GhostDoc",
      scope: {
        actors: [
          { name: "Usuario", description: "Colaborador" },
          { name: "Administrador", description: "Seguridad" },
          { name: "Sin grupo reconocido", description: "Sin grupo" },
        ],
      },
      entities: [{ name: "Documento", fields: [{ name: "id", type: "string" }] }],
      endpoints: [
        { path: "/health/live", method: "GET", description: "Liveness", authRequired: false, rolesAllowed: ["anonimo"] },
        { path: "/documentos", method: "POST", description: "Sube", rolesAllowed: ["Usuario", "Administrador"], targetEntity: "Documento", errorCodes: [401, 429] },
        { path: "/admin/registros", method: "GET", description: "Registros", rolesAllowed: ["Administrador"], targetEntity: "RegistroUso" },
        { path: "/auth/logout", method: "POST", description: "Logout", rolesAllowed: ["Usuario"], targetEntity: "SesionOIDCLocal" },
      ],
      services: [{ name: "modulo-retencion", layer: "worker_queue", dependencies: ["modulo-auditoria"] }],
      screens: [
        { id: "a", name: "Acceso", route: "/acceso", authRequired: false, description: "Inicia OIDC Login" },
        { id: "d", name: "Acceso denegado", route: "/acceso-denegado", authRequired: false },
        { id: "m", name: "Mis documentos", route: "/documentos", entities: ["Documento"] },
        { id: "r", name: "Registros de uso", route: "/admin/registros", entities: ["RegistroUso"] },
      ],
      adrs: [
        { id: "adr-ret", title: "Retención", decision: "Job de retención cada 5 minutos", rationale: "x" },
        { id: "evento-rot", title: "Evento rotada", decision: "Productor: x tras la re-envoltura.", rationale: "y" },
      ],
    });
    const md = compileUnifiedUseCasesAndStoriesMarkdown(spec);
    assert.match(md, /- \*\*Anónimo\*\*: Visitante/);
    assert.match(md, /- \*\*Sistema\*\*/);
    assert.doesNotMatch(md, /\*\*Actores:\*\* anonimo/);
    assert.match(md, /Actores:\*\* Anónimo/);
    assert.match(md, /Errores HTTP:\*\* 401, 429/);
    assert.match(md, /Como \*\*Anónimo\*\*, quiero acceder a \*\*Acceso\*\*/);
    assert.match(md, /Como \*\*Sin grupo reconocido\*\*, quiero acceder a \*\*Acceso denegado\*\*/);
    assert.match(md, /Como \*\*Usuario\*\*, quiero acceder a \*\*Mis documentos\*\*/);
    assert.match(md, /Como \*\*Administrador\*\*, quiero acceder a \*\*Registros de uso\*\*/);
    assert.doesNotMatch(md, /para Inicia/);
    assert.match(md, /- \*\*Descripción:\*\* Inicia OIDC Login/);
    assert.match(md, /CU-S01: Ejecución automática de modulo-retencion/);
    assert.match(md, /\*\*adr-ret\*\* — Retención/);
    assert.doesNotMatch(md, /evento-rot/);
    assert.match(md, /## Trazabilidad[\s\S]*CU-04: `POST \/auth\/logout`/);
    assert.doesNotMatch(md, /CU-02: Sube[\s\S]{0,20}## Trazabilidad/);
  });
});
