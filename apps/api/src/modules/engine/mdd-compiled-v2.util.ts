/**
 * `true` si el MDD fue compilado determinísticamente desde `SystemSpecGraph` (motor v2). Esos documentos ya traen
 * §3/§4 completos desde el grafo: las reparaciones por inventario de dominio de V1 (stubs de tablas, endpoints
 * «journey core», UAT, coherencia §4) los contaminan (p. ej. tablas `python`/`react`/`vite` y `GET /api/v1/python`).
 */
export function isCompiledSystemSpecMdd(markdown: string | null | undefined): boolean {
  // La frase de cabecera se pierde cuando se reescribe el preámbulo (gobernanza, chat, regeneración de sección);
  // los contratos compilados (Prisma/SQL) conservan su marca dentro de los fences, así que cualquiera vale.
  return /compilad[oa]\s+determin[ií]sticamente\s+desde\s+SystemSpecGraph|Generado\s+determin[ií]sticamente\s+desde\s+SystemSpecGraph/i.test(
    markdown ?? "",
  );
}
