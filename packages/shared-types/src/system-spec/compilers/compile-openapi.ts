import { exportPagToOpenApiSpec, exportPagToOpenApiYaml } from "../../document-compiler.js";
import { systemSpecGraphToPag, type SystemSpecGraph } from "../system-spec-graph.schema.js";

/**
 * Compila `SystemSpecGraph` a OpenAPI 3.1.0 (objeto JS, YAML y JSON) proyectando a PAG.
 */
export function compileSystemSpecToOpenApi(spec: SystemSpecGraph): {
  specObject: Record<string, unknown>;
  yaml: string;
  json: string;
} {
  const pag = systemSpecGraphToPag(spec);
  const specObject = exportPagToOpenApiSpec(pag) as Record<string, unknown>;
  const yaml = `${exportPagToOpenApiYaml(pag).trimEnd()}\n`;
  const json = `${JSON.stringify(specObject, null, 2)}\n`;
  return { specObject, yaml, json };
}
