import type { DataContractOrm } from "../../minimal-handoff.util.js";
import type { SpecKitBundleFile } from "../../spec-kit-bundle.js";
import type { CompilationMode } from "../distribution.schema.js";
import {
  projectSystemSpecForEdition,
  type SystemSpecProjectionMeta,
} from "../distribution.js";
import type { SystemSpecGraph } from "../system-spec-graph.schema.js";
import { compileSystemSpecToAgentsMd } from "./compile-agents-md.js";
import { compileDataContract } from "./compile-data-contract.js";
import {
  compileSystemSpecToDockerCompose,
  compileSystemSpecToEnvExample,
} from "./compile-infra-files.js";
import { compileSystemSpecToMermaidEr } from "./compile-mermaid-er.js";
import { compileSystemSpecToOpenApi } from "./compile-openapi.js";
import {
  compileSystemSpecToMdd7Sections,
  compileSystemSpecToSpecMd,
} from "./compile-spec-markdown.js";

export interface CompileSystemSpecBundleOptions {
  extraFiles?: SpecKitBundleFile[];
  /** Si se indica, proyecta determinísticamente el grafo a esta edición antes de compilar. */
  edition?: string;
  /** Modo de proyección cuando `edition` está presente (default `"cumulative"`). */
  mode?: CompilationMode;
}

export interface CompiledSystemSpecBundle {
  files: SpecKitBundleFile[];
  dataContract: {
    orm: DataContractOrm;
    path: string;
    content: string;
  };
  openApiSpec: Record<string, unknown>;
  openApiYaml: string;
  specMd: string;
  mdd7Sections: string;
  agentsMd: string;
  mermaidEr: string;
  /** Presente únicamente cuando se compiló una edición proyectada. */
  projection?: SystemSpecProjectionMeta;
}

function compileScreensMarkdown(spec: SystemSpecGraph): string {
  const lines: string[] = [
    `# Pantallas UI — ${spec.projectName}`,
    "",
    "| ID | Nombre | Ruta | Auth | Entidades | Descripción |",
    "|:---|:-------|:-----|:-----|:----------|:------------|",
  ];
  for (const scr of spec.screens) {
    const clean = (s: string) => s.replace(/\|/g, "-").replace(/\r?\n+/g, " ").trim();
    lines.push(
      `| \`${clean(scr.id)}\` | ${clean(scr.name)} | \`${clean(scr.route)}\` | ${scr.authRequired ? "Sí" : "Pública"} | ${clean(scr.entities.join(", ") || "—")} | ${clean(scr.description || "—")} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Compila determinísticamente un `SystemSpecGraph` completo (o una edición proyectada) en todos sus artefactos
 * ejecutables y de documentación (`AGENTS.md`, `SPEC.md`, contrato de datos, OpenAPI,
 * `erDiagram`, MDD 7 secciones, `.env.example`, `docker-compose.yml`).
 */
export function compileSystemSpecBundle(
  spec: SystemSpecGraph,
  opts?: CompileSystemSpecBundleOptions,
): CompiledSystemSpecBundle {
  let effectiveSpec = spec;
  let projection: SystemSpecProjectionMeta | undefined;

  if (opts?.edition) {
    const projected = projectSystemSpecForEdition(spec, opts.edition, {
      mode: opts.mode ?? "cumulative",
    });
    effectiveSpec = projected.spec;
    projection = projected.projection;
  }

  const dataContract = compileDataContract(effectiveSpec);
  const { specObject: openApiSpec, yaml: openApiYaml } = compileSystemSpecToOpenApi(effectiveSpec);
  const mermaidEr = compileSystemSpecToMermaidEr(effectiveSpec);
  const specMd = compileSystemSpecToSpecMd(effectiveSpec, { projection });
  const mdd7Sections = compileSystemSpecToMdd7Sections(effectiveSpec, { projection });
  const envExample = compileSystemSpecToEnvExample(effectiveSpec);
  const dockerCompose = compileSystemSpecToDockerCompose(effectiveSpec);

  const files: SpecKitBundleFile[] = [{ path: "SPEC.md", content: specMd }];

  if (dataContract.content.trim().length > 0) {
    files.push({ path: dataContract.path, content: dataContract.content });
  }

  files.push({ path: "contracts/openapi.yaml", content: openApiYaml });

  if (effectiveSpec.screens.length > 0) {
    files.push({ path: "design/pantallas.md", content: compileScreensMarkdown(effectiveSpec) });
  }

  if (envExample !== null) {
    files.push({ path: ".env.example", content: envExample });
  }

  if (dockerCompose !== null) {
    files.push({ path: "docker-compose.yml", content: dockerCompose });
  }

  const seen = new Set(files.map((f) => f.path));
  for (const extra of opts?.extraFiles ?? []) {
    if (!extra.path || seen.has(extra.path)) continue;
    seen.add(extra.path);
    files.push(extra);
  }

  const artifactPaths = files.map((f) => f.path).filter((p) => p !== ".theforge-project.json");
  const agentsMd = compileSystemSpecToAgentsMd(effectiveSpec, artifactPaths, { projection });
  files.unshift({ path: "AGENTS.md", content: agentsMd });

  return {
    files,
    dataContract,
    openApiSpec,
    openApiYaml,
    specMd,
    mdd7Sections,
    agentsMd,
    mermaidEr,
    ...(projection ? { projection } : {}),
  };
}
