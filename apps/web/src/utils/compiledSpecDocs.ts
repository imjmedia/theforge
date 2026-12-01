/**
 * @module compiledSpecDocs
 * Mapeo puro de la respuesta compilada V2 a las secciones de solo lectura de los paneles
 * «Contratos», «Infra (compilada)» y «AGENTS.md», más textos de estado vacío/error.
 */
import type { CompiledSpecResponse } from "./specEngineMigrationApi";

/** Paneles del taller cuyo contenido, en V2, es un documento compilado de solo lectura. */
export const V2_COMPILED_READONLY_PANELS = ["api-contracts", "infra", "agent-governance"] as const;
export type V2CompiledReadonlyPanel = (typeof V2_COMPILED_READONLY_PANELS)[number];

/** `true` si el panel es uno de los compilados de solo lectura. */
export function isV2CompiledReadonlyPanel(panel: string): panel is V2CompiledReadonlyPanel {
  return (V2_COMPILED_READONLY_PANELS as readonly string[]).includes(panel);
}

/** `true` si el proyecto usa los paneles compilados V2 (motor V2 y no LEGACY). */
export function usesV2CompiledPanels(input: {
  specEngineVersion?: string | null;
  projectType?: string | null;
}): boolean {
  return input.specEngineVersion === "V2" && input.projectType !== "LEGACY";
}

/** Sección de un documento compilado (una pestaña interna del panel). */
export interface CompiledDocSection {
  id: string;
  /** Rótulo de la pestaña (nombre del archivo). */
  label: string;
  fileName: string;
  content: string;
  /** `markdown` se renderiza con el visor; `code` se muestra como texto monoespaciado. */
  kind: "markdown" | "code";
  mimeType: string;
}

/** Construye las secciones con contenido del panel indicado; omite las vacías. */
export function buildCompiledDocSections(
  panel: V2CompiledReadonlyPanel,
  compiled: CompiledSpecResponse | null,
): CompiledDocSection[] {
  if (!compiled) return [];
  const out: CompiledDocSection[] = [];
  const push = (
    id: string,
    fileName: string,
    content: string | null,
    kind: CompiledDocSection["kind"],
    mimeType: string,
  ) => {
    if (content && content.trim()) out.push({ id, label: fileName, fileName, content, kind, mimeType });
  };
  if (panel === "api-contracts") {
    push("openapi", "openapi.yaml", compiled.openapi, "code", "application/yaml");
    if (compiled.dataContract) {
      const { fileName, content } = compiled.dataContract;
      push("data-contract", fileName, content, "code", "text/plain");
    }
  } else if (panel === "infra") {
    push("env-example", ".env.example", compiled.infra.envExample, "code", "text/plain");
    push("docker-compose", "docker-compose.yml", compiled.infra.dockerCompose, "code", "application/yaml");
  } else {
    push("agents-md", "AGENTS.md", compiled.agentsMd, "markdown", "text/markdown");
  }
  return out;
}

/** Texto del estado vacío por panel. */
export function compiledEmptyMessage(panel: V2CompiledReadonlyPanel): string {
  switch (panel) {
    case "api-contracts":
      return "Genera la especificación para ver los contratos";
    case "infra":
      return "Genera la especificación para ver la infraestructura compilada";
    default:
      return "Genera la especificación para ver el AGENTS.md compilado";
  }
}

/** Aviso fijo que acompaña a todo documento compilado. */
export const COMPILED_READONLY_NOTICE = "Documento compilado, solo lectura";

/** Indica cómo llevar los compilados al repo (en V2 estos paneles no tienen botón de generar). */
export const COMPILED_HANDOFF_HINT =
  "Se genera solo desde el grafo del sistema. Para llevar estos archivos al repo usa «Llevar al repo» o el botón de descarga del encabezado.";

/** Traduce el error de la ruta compilada a un mensaje de UI; indica si equivale a «vacío». */
export function describeCompiledError(
  status: number | undefined,
  code: string | undefined,
  fallback: string,
): { message: string; empty: boolean } {
  if (code === "NO_SYSTEM_SPEC_GRAPH" || status === 404) {
    return { message: "Aún no hay especificación compilada para este proyecto.", empty: true };
  }
  if (code === "NOT_V2") {
    return { message: "Este proyecto no usa el motor V2.", empty: false };
  }
  return { message: fallback, empty: false };
}
