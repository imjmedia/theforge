/**
 * @fileoverview Contrato de API de un proyecto V2 en markdown para Pantallas.
 *
 * V2 no persiste `apiContractsContent` (la prosa de V1): el contrato se compila desde el
 * `SystemSpecGraph`. Sin esto, el plan de pantallas no ve ningún endpoint y la columna
 * "API principal" sale vacía. Devuelve una tabla `| Método | Ruta |` que
 * `extractHttpEndpointsFromMarkdown` sabe leer.
 *
 * @copyright 2026 Jorge Correa
 * @license Apache-2.0
 */
import { systemSpecGraphSchema } from "@theforge/shared-types";

/** @returns Tabla markdown de endpoints o `null` si no hay grafo válido ni endpoints. */
export function buildV2ApiContractsMarkdown(systemSpecGraph: unknown): string | null {
  if (!systemSpecGraph) return null;
  const parsed = systemSpecGraphSchema.safeParse(systemSpecGraph);
  if (!parsed.success) return null;
  const rows = parsed.data.endpoints
    .filter((e) => e.path.startsWith("/"))
    .map((e) => `| ${e.method.toUpperCase()} | \`${e.path}\` |`);
  if (rows.length === 0) return null;
  return ["| Método | Ruta |", "| --- | --- |", ...rows].join("\n");
}
