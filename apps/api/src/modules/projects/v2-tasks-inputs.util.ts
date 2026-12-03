import { compileSystemSpecBundle, systemSpecGraphSchema } from "@theforge/shared-types";
import { buildV2ApiContractsMarkdown } from "../ui-mcp/v2-api-contracts-markdown.util.js";

/**
 * Contrato de API de un proyecto V2 para alimentar Tasks: el OpenAPI que se compila de forma
 * determinista desde el `SystemSpecGraph` de la etapa. V2 no persiste `apiContractsContent` (la prosa
 * de V1), así que sin esto Tasks no recibiría contrato de API y el preflight lo bloquearía.
 *
 * Antepone la tabla `| Método | Ruta |` de endpoints: el checklist de cobertura (endpoint sin task,
 * ruta inventada) solo entiende tablas/líneas `GET /ruta`, no el YAML OpenAPI.
 *
 * @returns Tabla de endpoints + YAML OpenAPI, o `null` si no hay grafo válido o no genera contenido.
 */
export function compileV2ApiContractsForTasks(systemSpecGraph: unknown): string | null {
  if (!systemSpecGraph) return null;
  const parsed = systemSpecGraphSchema.safeParse(systemSpecGraph);
  if (!parsed.success) return null;
  const yaml = compileSystemSpecBundle(parsed.data).openApiYaml;
  if (!yaml?.trim()) return null;
  const table = buildV2ApiContractsMarkdown(systemSpecGraph);
  return table ? `${table}\n\n${yaml}` : yaml;
}
