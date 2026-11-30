import type { DataContractOrm } from "../../minimal-handoff.util.js";
import type { SpecKitBundleFile } from "../../spec-kit-bundle.js";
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
 * Compila determinísticamente un `SystemSpecGraph` completo en todos sus artefactos
 * ejecutables y de documentación (`AGENTS.md`, `SPEC.md`, contrato de datos, OpenAPI,
 * `erDiagram`, MDD 7 secciones, `.env.example`, `docker-compose.yml`).
 */
export function compileSystemSpecBundle(
  spec: SystemSpecGraph,
  opts?: { extraFiles?: SpecKitBundleFile[] },
): CompiledSystemSpecBundle {
  const dataContract = compileDataContract(spec);
  const { specObject: openApiSpec, yaml: openApiYaml } = compileSystemSpecToOpenApi(spec);
  const mermaidEr = compileSystemSpecToMermaidEr(spec);
  const specMd = compileSystemSpecToSpecMd(spec);
  const mdd7Sections = compileSystemSpecToMdd7Sections(spec);
  const envExample = compileSystemSpecToEnvExample(spec);
  const dockerCompose = compileSystemSpecToDockerCompose(spec);

  const files: SpecKitBundleFile[] = [{ path: "SPEC.md", content: specMd }];

  if (dataContract.content.trim().length > 0) {
    files.push({ path: dataContract.path, content: dataContract.content });
  }

  files.push({ path: "contracts/openapi.yaml", content: openApiYaml });

  if (spec.screens.length > 0) {
    files.push({ path: "design/pantallas.md", content: compileScreensMarkdown(spec) });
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
  const agentsMd = compileSystemSpecToAgentsMd(spec, artifactPaths);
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
  };
}
