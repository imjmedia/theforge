import { buildMinimalAgentsMd } from "../../minimal-handoff.util.js";
import type { SystemSpecGraph } from "../system-spec-graph.schema.js";
import { resolveOrmAdapter } from "./compile-data-contract.js";

function buildPackageManagerCommands(pm: "pnpm" | "npm" | "yarn") {
  return {
    install: `${pm} install`,
    dev: pm === "npm" ? "npm run dev" : `${pm} dev`,
    test: pm === "npm" ? "npm test" : `${pm} test`,
    typecheck: pm === "npm" ? "npm run typecheck" : `${pm} typecheck`,
  };
}

/**
 * Compila `AGENTS.md` determinista (≤ 60 líneas, 0 LLM) reutilizando `buildMinimalAgentsMd`.
 */
export function compileSystemSpecToAgentsMd(spec: SystemSpecGraph, artifactPaths: string[]): string {
  const adapter = resolveOrmAdapter(spec.stack?.orm);
  const stackSummary = [
    spec.stack.runtime,
    spec.stack.backendFramework,
    spec.stack.frontendFramework,
    spec.stack.database,
    spec.stack.orm,
  ]
    .filter(Boolean)
    .join(" · ");

  return buildMinimalAgentsMd({
    projectName: spec.projectName,
    stackSummary: stackSummary || `Stack ${adapter.orm}`,
    orm: adapter.orm,
    commands: buildPackageManagerCommands(spec.stack.packageManager ?? "pnpm"),
    artifactPaths,
  });
}
