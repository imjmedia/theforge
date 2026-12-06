import { compileSystemSpecBundle, effectiveNodeEdition, systemSpecGraphSchema } from "@theforge/shared-types";
import { buildV2ApiContractsMarkdown } from "../ui-mcp/v2-api-contracts-markdown.util.js";

/**
 * Contrato de API de un proyecto V2 para alimentar Tasks: el OpenAPI que se compila de forma
 * determinista desde el `SystemSpecGraph` de la etapa. V2 no persiste `apiContractsContent` (la prosa
 * de V1), así que sin esto Tasks no recibiría contrato de API y el preflight lo bloquearía.
 *
 * Antepone la tabla `| Método | Ruta |` de endpoints: el checklist de cobertura (endpoint sin task,
 * ruta inventada) solo entiende tablas/líneas `GET /ruta`, no el YAML OpenAPI.
 * Cuando `distribution.enabled === true`, anota la edición `[<edition>]` por endpoint en la tabla.
 *
 * @returns Tabla de endpoints + YAML OpenAPI, o `null` si no hay grafo válido o no genera contenido.
 */
export function compileV2ApiContractsForTasks(systemSpecGraph: unknown): string | null {
  if (!systemSpecGraph) return null;
  const parsed = systemSpecGraphSchema.safeParse(systemSpecGraph);
  if (!parsed.success) return null;
  const spec = parsed.data;
  const yaml = compileSystemSpecBundle(spec).openApiYaml;
  if (!yaml?.trim()) return null;
  let table = buildV2ApiContractsMarkdown(systemSpecGraph);
  if (table && spec.distribution?.enabled) {
    const dist = spec.distribution;
    const editionByEndpoint = new Map(
      spec.endpoints.map((ep) => [
        `${ep.method.toUpperCase()} ${ep.path.trim().toLowerCase()}`,
        effectiveNodeEdition(ep, dist),
      ]),
    );
    table = table
      .split("\n")
      .map((line) => {
        const m = /^\|\s*(GET|POST|PUT|PATCH|DELETE)\s*\|\s*`?([^`|]+)`?\s*\|/i.exec(line);
        if (!m) return line;
        const ed = editionByEndpoint.get(`${m[1]!.toUpperCase()} ${m[2]!.trim().toLowerCase()}`);
        return ed ? `${line} <!-- edition:${ed} --> [${ed}]` : line;
      })
      .join("\n");
  }
  return table ? `${table}\n\n${yaml}` : yaml;
}
