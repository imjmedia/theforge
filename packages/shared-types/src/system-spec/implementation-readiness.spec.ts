import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectErrorCatalog,
  collectImplementationReadinessGaps,
  compileSystemSpecToMdd7Sections,
  compileSystemSpecToSpecMd,
  preserveCalculatedResponseMarks,
  systemSpecGraphSchema,
} from "./index.js";
import { compareMddValidationFindings, type MddValidationFinding } from "./validate-mdd.schema.js";

const spec = systemSpecGraphSchema.parse({
  projectName: "Ghost",
  entities: [
    {
      name: "Documento",
      fields: [
        { name: "id", type: "uuid" },
        { name: "estado_procesamiento", type: "string" },
        { name: "paginas_sin_texto", type: "jsonb" },
      ],
    },
    { name: "LimiteUso", fields: [{ name: "id", type: "int" }, { name: "subidas_por_hora", type: "int" }] },
    { name: "ClaveMaestra", fields: [{ name: "id", type: "uuid" }, { name: "version", type: "int" }] },
  ],
  endpoints: [
    {
      path: "/documentos/{id}/estado",
      method: "GET",
      targetEntity: "Documento",
      responseSchema: { type: "object", properties: { estadoProcesamiento: { type: "string" } } },
    },
    { path: "/documentos/{id}/informe-alcance", method: "GET", targetEntity: "Documento" },
    { path: "/admin/configuracion/limites", method: "GET", targetEntity: "LimiteUso" },
    { path: "/admin/claves-maestras/rotaciones", method: "POST", targetEntity: "ClaveMaestra" },
  ],
  invariants: [
    { id: "inv-a", title: "A", rule: "El callback responde 400 OIDC_STATE_INVALIDO. Usa DB_SERVICE_ROLE." },
    { id: "inv-b", title: "B", rule: "Un PDF recibe PDF_SIN_CAPA_TEXTO (422) y queda fallido." },
    { id: "inv-c", title: "C", rule: "Responde 422 CONFIGURACION_LIMITE_INVALIDA; reintento con OIDC_STATE_INVALIDO." },
  ],
  security: {
    rateLimiting: "Respuesta 429 LIMITE_DE_USO_EXCEDIDO con Retry-After.",
    rbacMatrix: [
      { role: "Administrador", resource: "documento", actions: ["read"] },
      { role: "Administrador", resource: "limite_uso", actions: ["read", "update"] },
      { role: "Administrador", resource: "clave_maestra", actions: ["read", "create"] },
    ],
  },
  infra: { envVars: [{ name: "DB_SERVICE_ROLE", required: true, example: "svc" }] },
});

describe("brechas de preparación: cobertura de respuestas y RBAC", () => {
  const gaps = collectImplementationReadinessGaps(spec);

  it("marca el informe persistido sin campo y no marca lo que sí está cubierto", () => {
    const g = gaps.filter((x) => x.refs.includes("GET /documentos/{id}/informe-alcance"));
    assert.equal(g.length, 1);
    assert.equal(g[0]!.severity, "medium");
    assert.ok(!gaps.some((x) => x.refs.includes("GET /documentos/{id}/estado")));
  });

  it("marca RBAC read sin GET y respeta recursos con GET (por entidad o por ruta)", () => {
    const rbac = gaps.filter((x) => x.area === "rbac");
    assert.equal(rbac.length, 1);
    assert.deepEqual(rbac[0]!.refs, ["clave_maestra"]);
  });
});

describe("catálogo de errores determinista", () => {
  it("extrae códigos con HTTP, sin variables de entorno ni duplicados", () => {
    const cat = collectErrorCatalog(spec);
    const by = Object.fromEntries(cat.map((e) => [e.codigo, e]));
    assert.equal(by["OIDC_STATE_INVALIDO"]!.status, 400);
    assert.deepEqual(by["OIDC_STATE_INVALIDO"]!.fuentes, ["inv-a", "inv-c"]);
    assert.equal(by["PDF_SIN_CAPA_TEXTO"]!.status, 422);
    assert.equal(by["CONFIGURACION_LIMITE_INVALIDA"]!.status, 422);
    assert.equal(by["LIMITE_DE_USO_EXCEDIDO"]!.status, 429);
    assert.ok(!by["DB_SERVICE_ROLE"]);
    assert.equal(cat.length, 4);
  });

  it("se publica en SPEC y MDD", () => {
    assert.match(compileSystemSpecToSpecMd(spec), /## Catálogo de Errores[\s\S]*`OIDC_STATE_INVALIDO` \| 400/);
    assert.match(compileSystemSpecToMdd7Sections(spec), /### Catálogo de Errores[\s\S]*`PDF_SIN_CAPA_TEXTO` \| 422/);
  });
});

describe("implementation-readiness — distribución multi-edición", () => {
  it("señala licencia por fijar y edición derivada con módulos sin extensionPoints", () => {
    const multi = systemSpecGraphSchema.parse({
      projectName: "OpenCoreDemo",
      distribution: {
        enabled: true,
        defaultEdition: "oss-core",
        editions: [
          { id: "oss-core", name: "Core", license: "por definir", extends: [] },
          { id: "commercial", name: "Comercial", license: "Proprietary", extends: ["oss-core"] },
        ],
        extensionPoints: [],
      },
      services: [
        { name: "core-api", layer: "backend_module", edition: "oss-core" },
        { name: "enterprise-sso", layer: "backend_module", edition: "commercial" },
      ],
    });
    const distGaps = collectImplementationReadinessGaps(multi);
    assert.ok(distGaps.some((g) => g.refs.includes("oss-core") && /licencia/i.test(g.description)));
    assert.ok(distGaps.some((g) => g.refs.includes("enterprise-sso") && /extensionPoint/i.test(g.description)));
  });
});

describe("brechas de preparación: datos calculados y paginación", () => {
  const build = (properties: Record<string, unknown>, root: Record<string, unknown> = {}, path = "/documentos/{id}/vista-previa") =>
    systemSpecGraphSchema.parse({
      projectName: "Demo",
      summary: "Demo",
      stack: { database: "PostgreSQL 16" },
      entities: [{ name: "Documento", fields: [{ name: "id", type: "uuid" }] }],
      endpoints: [{ path, method: "GET", targetEntity: "Documento", responseSchema: { type: "object", properties, ...root } }],
    });
  const coverage = (s: ReturnType<typeof build>) =>
    collectImplementationReadinessGaps(s).filter((g) => /^(respuesta|informe):/.test(g.key));

  it("no exige columnas para paginación en español ni inglés", () => {
    const names = ["siguienteCursor", "siguiente_cursor", "next_cursor", "nextCursor", "hasMore", "totalPages", "página", "límite"];
    assert.deepEqual(coverage(build(Object.fromEntries(names.map((n) => [n, { type: "string" }])))), []);
  });

  it("sigue marcando lo no declarado y lo cierra con x-calculado o description", () => {
    const open = coverage(build({ truncado: { type: "boolean" }, tipo: { type: "string" } }));
    assert.equal(open.length, 1);
    assert.match(open[0]!.suggestion ?? "", /x-calculado/);
    assert.deepEqual(
      coverage(build({ truncado: { type: "boolean", "x-calculado": true }, tipo: { type: "string", description: "Se calcula del MIME." } })),
      [],
    );
  });

  it("no acepta una negación ni un x-calculado en false", () => {
    assert.equal(coverage(build({ tipo: { type: "string", description: "No es calculado." } })).length, 1);
    assert.equal(coverage(build({ tipo: { type: "string", description: "Calculado", "x-calculado": false } })).length, 1);
  });

  it("la marca en la raíz cierra también los informes calculados", () => {
    const path = "/documentos/{id}/resumen";
    assert.equal(coverage(build({ promedio: { type: "number" } }, {}, path)).length, 2);
    assert.deepEqual(coverage(build({ promedio: { type: "number" } }, { "x-calculado": true }, path)), []);
  });

  it("preserveCalculatedResponseMarks restaura la marca omitida y respeta un false explícito", () => {
    const prev = build({ tipo: { type: "string", "x-calculado": true } });
    const restored = preserveCalculatedResponseMarks(build({ tipo: { type: "string" }, otro: { type: "string" } }), prev);
    assert.deepEqual(coverage(restored)[0]!.refs, ["GET /documentos/{id}/vista-previa", "otro"]);
    const explicit = preserveCalculatedResponseMarks(build({ tipo: { type: "string", "x-calculado": false } }), prev);
    assert.equal(coverage(explicit).length, 1);
  });
});

describe("compareMddValidationFindings", () => {
  const f = (id: string, key?: string): MddValidationFinding => ({
    id, key, source: key ? "deterministic" : "ai", category: "improvement", severity: "low",
    title: id, description: id, suggestion: id, refs: [],
  });

  it("separa resueltos, pendientes, nuevos y no comprobables aunque cambien los ids", () => {
    const [a, b, c, ai] = [f("1", "a"), f("2", "b"), f("3", "c"), f("ai-1")];
    const r = compareMddValidationFindings([a, b, c, ai], [a, b, ai], [f("1", "b"), f("2", "c"), f("3", "d")]);
    assert.deepEqual(r.resolved.map((x) => x.key), ["a"]);
    assert.deepEqual(r.pending.map((x) => x.key), ["b"]);
    assert.deepEqual(r.introduced.map((x) => x.key), ["d"]);
    assert.deepEqual(r.unverified.map((x) => x.id), ["ai-1"]);
  });
});
