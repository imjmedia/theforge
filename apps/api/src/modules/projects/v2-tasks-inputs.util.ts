import { compileSystemSpecBundle, systemSpecGraphSchema } from "@theforge/shared-types";

/**
 * Contrato de API de un proyecto V2 para alimentar Tasks: el OpenAPI que se compila de forma
 * determinista desde el `SystemSpecGraph` de la etapa. V2 no persiste `apiContractsContent` (la prosa
 * de V1), así que sin esto Tasks no recibiría contrato de API y el preflight lo bloquearía.
 *
 * @returns El YAML OpenAPI o `null` si no hay grafo válido o no genera contenido.
 */
export function compileV2ApiContractsForTasks(systemSpecGraph: unknown): string | null {
  if (!systemSpecGraph) return null;
  const parsed = systemSpecGraphSchema.safeParse(systemSpecGraph);
  if (!parsed.success) return null;
  const yaml = compileSystemSpecBundle(parsed.data).openApiYaml;
  return yaml?.trim() ? yaml : null;
}
