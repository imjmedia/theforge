/**
 * `true` si el MDD fue compilado determinísticamente desde `SystemSpecGraph` (motor v2). Esos documentos ya traen
 * §3/§4 completos desde el grafo: las reparaciones por inventario de dominio de V1 (stubs de tablas, endpoints
 * «journey core», UAT, coherencia §4) los contaminan (p. ej. tablas `python`/`react`/`vite` y `GET /api/v1/python`).
 */
export function isCompiledSystemSpecMdd(markdown: string | null | undefined): boolean {
  return /Generado determinísticamente desde SystemSpecGraph/i.test(markdown ?? "");
}
