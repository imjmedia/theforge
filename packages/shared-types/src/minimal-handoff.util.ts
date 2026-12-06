import { exportPagToOpenApiYaml } from "./document-compiler.js";
import type { PagEntity, ProjectArchitectureGraph } from "./project-architecture-graph.js";
import type { HandoffProfile, SpecEngineVersion } from "./project.js";
import { extractMddSection, type SpecKitBundleFile } from "./spec-kit-bundle.js";
import { resolveTasksForConsume } from "./tasks-resolve.js";
import { enrichTasksJsonWithVerificationCommands } from "./task-verification.util.js";
import { splitPantallasAndUiProject } from "./ui-screens-export.js";

export type DataContractOrm = "prisma" | "sql";

export interface MinimalHandoffInput {
  projectName: string;
  mddContent?: string | null;
  specContent?: string | null;
  architectureContent?: string | null;
  apiContractsContent?: string | null;
  infraContent?: string | null;
  tasksContent?: string | null;
  tasksJson?: unknown;
  uiScreensContent?: string | null;
  architectureGraph?: ProjectArchitectureGraph | null;
  extraFiles?: SpecKitBundleFile[];
}

export interface MinimalAgentsMdInput {
  projectName: string;
  stackSummary: string;
  orm: DataContractOrm;
  commands: {
    install: string;
    dev: string;
    test: string;
    typecheck: string;
  };
  /** Comandos del frontend cuando el stack combina backend no-Node con React/Vite. */
  frontendCommands?: {
    install: string;
    dev: string;
    test: string;
    typecheck: string;
  };
  artifactPaths: string[];
  /** Metadatos de edición cuando el bundle fue compilado para una variante específica. */
  distributionBanner?: {
    edition: string;
    license: string;
    mode: "cumulative" | "delta";
  };
}

/**
 * Resuelve el perfil efectivo del handoff:
 * - Si el cliente pide un perfil explícito (`?profile=...`), se respeta.
 * - Si no, los proyectos `V2` usan `"minimal-executable"` y los `V1` `"legacy-full"`.
 */
export function resolveHandoffProfile(params: {
  requestedProfile?: HandoffProfile | null;
  specEngineVersion?: SpecEngineVersion | null;
}): HandoffProfile {
  if (params.requestedProfile) return params.requestedProfile;
  return params.specEngineVersion === "V2" ? "minimal-executable" : "legacy-full";
}

/**
 * Determina el formato de contrato de datos ejecutable según el ORM declarado en el stack (D2).
 */
export function detectDataContractOrm(params: {
  orm?: string | null;
  mddContent?: string | null;
  architectureContent?: string | null;
}): DataContractOrm {
  const explicitOrm = (params.orm ?? "").trim().toLowerCase();
  if (explicitOrm) {
    return explicitOrm.includes("prisma") ? "prisma" : "sql";
  }
  const section2 = extractMddSection(params.mddContent ?? "", 2);
  const corpus = [section2, params.architectureContent ?? "", params.mddContent ?? ""].join("\n");
  if (/\b(?:typeorm|drizzle|sqlalchemy|sequelize|kysely|knex)\b/i.test(corpus) && !/\bprisma\b/i.test(section2)) {
    return "sql";
  }
  if (/\bprisma\b/i.test(corpus)) return "prisma";
  return "sql";
}

function extractFencedBlocksByLang(markdown: string, langs: readonly string[]): string[] {
  const src = (markdown ?? "").trim();
  if (!src) return [];
  const langSet = new Set(langs.map((l) => l.toLowerCase()));
  const blocks: string[] = [];
  const re = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(src)) !== null) {
    const lang = (match[1] ?? "").trim().toLowerCase();
    const body = (match[2] ?? "").trim();
    if (body && langSet.has(lang)) {
      blocks.push(body);
    }
  }
  return blocks;
}

function mapPagTypeToSql(rawType: string): string {
  const t = rawType.trim().toLowerCase();
  if (t === "uuid") return "UUID";
  if (t === "int" || t === "integer") return "INTEGER";
  if (t === "bigint") return "BIGINT";
  if (t === "float" || t === "number" || t === "decimal") return "NUMERIC";
  if (t === "boolean" || t === "bool") return "BOOLEAN";
  if (t === "datetime" || t === "date" || t === "timestamp") return "TIMESTAMPTZ";
  if (t === "json" || t === "jsonb") return "JSONB";
  return "TEXT";
}

function mapPagTypeToPrisma(rawType: string): string {
  const t = rawType.trim().toLowerCase();
  if (t === "int" || t === "integer") return "Int";
  if (t === "bigint") return "BigInt";
  if (t === "float" || t === "number") return "Float";
  if (t === "decimal") return "Decimal";
  if (t === "boolean" || t === "bool") return "Boolean";
  if (t === "datetime" || t === "date" || t === "timestamp") return "DateTime";
  if (t === "json" || t === "jsonb") return "Json";
  return "String";
}

function toSnakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

/** Compila entidades PAG a SQL DDL PostgreSQL determinista. */
export function compilePagEntitiesToSqlDdl(entities: readonly PagEntity[]): string {
  if (!entities.length) return "";
  const stmts: string[] = [
    "-- Contrato de datos compilado determinísticamente desde The Forge PAG",
    "",
  ];
  for (const entity of entities) {
    const table = entity.tableName?.trim() || toSnakeCase(entity.name);
    const cols: string[] = [];
    const pk = entity.primaryKey || "id";
    for (const field of entity.fields) {
      const colName = toSnakeCase(field.name);
      const sqlType = mapPagTypeToSql(field.type);
      const parts = [`  "${colName}" ${sqlType}`];
      if (field.name === pk) {
        parts.push("PRIMARY KEY");
      } else {
        if (field.required) parts.push("NOT NULL");
        if (field.constraints.some((c) => c.type === "unique")) parts.push("UNIQUE");
      }
      const fk = field.constraints.find((c) => c.type === "foreign_key" && c.reference);
      if (fk?.reference) {
        const refTable = toSnakeCase(fk.reference.entity);
        const refCol = toSnakeCase(fk.reference.field);
        const onDelete = fk.reference.onDelete ? ` ON DELETE ${fk.reference.onDelete.replace("_", " ")}` : "";
        parts.push(`REFERENCES "${refTable}"("${refCol}")${onDelete}`);
      }
      cols.push(parts.join(" "));
    }
    stmts.push(`CREATE TABLE IF NOT EXISTS "${table}" (\n${cols.join(",\n")}\n);`, "");
  }
  return stmts.join("\n").trimEnd() + "\n";
}

/** Compila entidades PAG a schema.prisma determinista. */
export function compilePagEntitiesToPrismaSchema(entities: readonly PagEntity[]): string {
  if (!entities.length) return "";
  const lines: string[] = [
    "// Contrato de datos compilado determinísticamente desde The Forge PAG",
    "generator client {",
    '  provider = "prisma-client-js"',
    "}",
    "",
    "datasource db {",
    '  provider = "postgresql"',
    '  url      = env("DATABASE_URL")',
    "}",
    "",
  ];
  for (const entity of entities) {
    lines.push(`model ${entity.name} {`);
    const pk = entity.primaryKey || "id";
    for (const field of entity.fields) {
      const prismaType = mapPagTypeToPrisma(field.type);
      const nullable = !field.required && field.name !== pk ? "?" : "";
      const attrs: string[] = [];
      if (field.name === pk) {
        attrs.push("@id");
        if (prismaType === "String") attrs.push("@default(uuid())");
      }
      if (field.constraints.some((c) => c.type === "unique") && field.name !== pk) {
        attrs.push("@unique");
      }
      const attrStr = attrs.length ? ` ${attrs.join(" ")}` : "";
      lines.push(`  ${field.name} ${prismaType}${nullable}${attrStr}`);
    }
    if (entity.tableName?.trim()) {
      lines.push(`  @@map("${entity.tableName.trim()}")`);
    }
    lines.push("}", "");
  }
  return lines.join("\n").trimEnd() + "\n";
}

function detectNodePmCommands(corpus: string): MinimalAgentsMdInput["commands"] {
  const pm = /\byarn\b/i.test(corpus)
    ? "yarn"
    : /\bnpm\b/i.test(corpus) && !/\bpnpm\b/i.test(corpus)
      ? "npm"
      : "pnpm";
  return {
    install: `${pm} install`,
    dev: pm === "npm" ? "npm run dev" : `${pm} dev`,
    test: pm === "npm" ? "npm test" : `${pm} test`,
    typecheck: pm === "npm" ? "npm run typecheck" : `${pm} typecheck`,
  };
}

const PYTHON_BACKEND_RE = /\b(python|fastapi|django|flask)\b/i;
const NODE_FRONTEND_RE = /\b(react|vite|vue|svelte|next(?:\.js)?)\b/i;

/**
 * Comandos según el stack declarado. Antes siempre eran de Node (`pnpm …`), incluso en un
 * backend Python/FastAPI, y el agente recibía instrucciones contradictorias con el MDD.
 */
export function detectCommands(
  corpus: string,
  stackText = "",
): { commands: MinimalAgentsMdInput["commands"]; frontendCommands?: MinimalAgentsMdInput["commands"] } {
  const node = detectNodePmCommands(corpus);
  if (!PYTHON_BACKEND_RE.test(stackText)) return { commands: node };
  const dev = /\bfastapi\b/i.test(stackText)
    ? "uvicorn <paquete>.main:app --reload"
    : /\bdjango\b/i.test(stackText)
      ? "python manage.py runserver"
      : "python -m <paquete>";
  const commands = {
    install: 'python -m pip install -e ".[dev]"',
    dev,
    test: "pytest",
    typecheck: /\bmypy\b/i.test(corpus) ? "ruff check . && mypy ." : "ruff check .",
  };
  return NODE_FRONTEND_RE.test(stackText) ? { commands, frontendCommands: node } : { commands };
}

function summarizeStack(input: MinimalHandoffInput, orm: DataContractOrm): string {
  const pag = input.architectureGraph;
  if (pag?.stack) {
    const s = pag.stack;
    return [s.runtime, s.backendFramework, s.frontendFramework, s.database, s.orm].filter(Boolean).join(" · ");
  }
  const section2 = extractMddSection(input.mddContent ?? "", 2);
  const firstLine = section2
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith("#") && !l.startsWith("|") && !l.startsWith("```"));
  if (firstLine) return firstLine.slice(0, 120);
  return `Stack declarado en SPEC.md (ORM: ${orm === "prisma" ? "Prisma" : "SQL DDL"})`;
}

/**
 * Genera `AGENTS.md` determinista (0 LLM) estrictamente acotado a ≤ 60 líneas.
 * Diseñado para consumo híbrido: archivos locales autocontenidos + `@theforge/mcp-server`.
 */
export function buildMinimalAgentsMd(input: MinimalAgentsMdInput): string {
  const fileLines = input.artifactPaths.map((p) => `- \`${p}\``);
  const lines: string[] = [
    `# AGENTS.md — ${input.projectName}`,
    "",
    `> Fuente única de implementación (v2 minimal-executable). Lee primero los contratos ejecutables antes de editar.`,
    ...(input.distributionBanner
      ? [
          `> **Edición:** \`${input.distributionBanner.edition}\` · **Licencia:** \`${input.distributionBanner.license}\` · **Modo:** \`${input.distributionBanner.mode}\``,
          `> **Frontera:** implementa solo los contratos de \`${input.distributionBanner.edition}\`; pasa \`edition="${input.distributionBanner.edition}"\` en consultas MCP.`,
        ]
      : []),
    "",
    "## Stack y Comandos",
    `- **Stack:** ${input.stackSummary}`,
    `- **Persistencia:** ${input.orm === "prisma" ? "Prisma (`contracts/schema.prisma`)" : "SQL DDL (`contracts/schema.sql`)"}`,
    `- **Comandos${input.frontendCommands ? " (backend)" : ""}:** \`${input.commands.install}\` | \`${input.commands.dev}\` | \`${input.commands.test}\` | \`${input.commands.typecheck}\``,
    ...(input.frontendCommands
      ? [
          `- **Comandos (frontend):** \`${input.frontendCommands.install}\` | \`${input.frontendCommands.dev}\` | \`${input.frontendCommands.test}\` | \`${input.frontendCommands.typecheck}\``,
        ]
      : []),
    "",
    "## Contratos Locales (Autocontenidos)",
    ...fileLines,
    "",
    "## Consumo Híbrido vía MCP (`@theforge/mcp-server`)",
    "- Si el servidor MCP de The Forge está conectado (ver `.theforge-project.json` para `projectId` y `stageId`):",
    "  - Consulta contexto acotado por tarea/contrato antes de implementar y reporta ambigüedades con `report_documentation_gap`.",
    "  - Si no hay MCP activo, los archivos locales listados arriba son 100% suficientes.",
    "",
    "## Reglas Duras Anti-Alucinación",
    "1. **Contratos vinculantes:** Nunca inventes columnas, tipos, rutas HTTP ni campos DTO fuera de `contracts/`.",
    "2. **Lógica de negocio:** Implementa exactamente los invariantes, roles RBAC y límites de `SPEC.md`.",
    "3. **Alcance acotado:** Trabaja tarea por tarea desde `TASKS.md`; no modifiques módulos fuera del alcance pedido.",
    "4. **Verificación obligatoria:** Ejecuta typecheck y tests tras cada vertical slice antes de marcar la tarea completa.",
    "5. **Ante duda:** No adivines reglas privadas ni paquetes inexistentes; reporta el gap o pregunta.",
  ];
  return lines.slice(0, 60).join("\n").trimEnd() + "\n";
}

/**
 * Construye el paquete minimalista ejecutable para The Forge v2 (sin espejos `docs/sdd/` ni gobernanza LLM).
 */
export function buildMinimalExecutableHandoffFiles(input: MinimalHandoffInput): SpecKitBundleFile[] {
  const files: SpecKitBundleFile[] = [];
  const mdd = (input.mddContent ?? "").trim();
  const pag = input.architectureGraph ?? null;
  const orm = detectDataContractOrm({
    orm: pag?.stack?.orm,
    mddContent: mdd,
    architectureContent: input.architectureContent,
  });

  // 1. SPEC.md (constitución técnica o spec)
  const specBody = mdd || (input.specContent ?? "").trim();
  if (specBody) {
    files.push({ path: "SPEC.md", content: `${specBody}\n` });
  }

  // 2. Contrato de datos adaptado al ORM (D2)
  const section3 = extractMddSection(mdd, 3);
  const prismaBlocks = extractFencedBlocksByLang(section3 || mdd, ["prisma"]);
  const sqlBlocks = extractFencedBlocksByLang(section3 || mdd, ["sql", "postgresql", "postgres"]);
  if (orm === "prisma") {
    const prismaContent =
      prismaBlocks.length > 0
        ? prismaBlocks.join("\n\n") + "\n"
        : pag?.entities?.length
          ? compilePagEntitiesToPrismaSchema(pag.entities)
          : "";
    if (prismaContent) {
      files.push({ path: "contracts/schema.prisma", content: prismaContent });
    } else if (sqlBlocks.length > 0) {
      files.push({ path: "contracts/schema.sql", content: sqlBlocks.join("\n\n") + "\n" });
    }
  } else {
    const sqlContent =
      sqlBlocks.length > 0
        ? sqlBlocks.join("\n\n") + "\n"
        : pag?.entities?.length
          ? compilePagEntitiesToSqlDdl(pag.entities)
          : "";
    if (sqlContent) {
      files.push({ path: "contracts/schema.sql", content: sqlContent });
    } else if (prismaBlocks.length > 0) {
      files.push({ path: "contracts/schema.prisma", content: prismaBlocks.join("\n\n") + "\n" });
    }
  }

  // 3. Contrato API ejecutable (OpenAPI YAML si hay PAG; fallback markdown contratos)
  if (pag && pag.endpoints.length > 0) {
    files.push({ path: "contracts/openapi.yaml", content: `${exportPagToOpenApiYaml(pag).trimEnd()}\n` });
  } else if ((input.apiContractsContent ?? "").trim()) {
    files.push({ path: "contracts/api-contracts.md", content: `${input.apiContractsContent!.trim()}\n` });
  }

  // 4. Pantallas (solo si hay UI)
  const uiRaw = (input.uiScreensContent ?? "").trim();
  if (uiRaw) {
    const { pantallas, uiProjectJson } = splitPantallasAndUiProject(uiRaw);
    if ((pantallas || uiRaw).trim()) {
      files.push({ path: "design/pantallas.md", content: `${(pantallas || uiRaw).trim()}\n` });
    }
    if (uiProjectJson?.trim()) {
      files.push({ path: "design/ui-project.json", content: `${uiProjectJson.trim()}\n` });
    }
  }

  // 5. Tareas (TASKS.md + tasks.json enriquecido con verificationCommands)
  const corpus = [mdd, input.architectureContent ?? "", input.tasksContent ?? ""].join("\n");
  const stackSummary = summarizeStack(input, orm);
  const detected = detectCommands(corpus, stackSummary);
  const tasksResolved = resolveTasksForConsume({
    tasksContent: input.tasksContent,
    tasksJson: input.tasksJson,
  });
  if ((tasksResolved.markdown ?? "").trim()) {
    files.push({ path: "TASKS.md", content: `${tasksResolved.markdown!.trim()}\n` });
  }
  if (tasksResolved.hasTasksJson && tasksResolved.tasksJson) {
    const enrichedTasksJson = enrichTasksJsonWithVerificationCommands(tasksResolved.tasksJson, {
      orm,
      commands: {
        test: detected.commands.test,
        typecheck: detected.commands.typecheck,
      },
      endpoints: (pag?.endpoints ?? []).map((ep) => ({
        method: ep.method,
        path: ep.path,
        auth: ep.authRequired,
        targetEntity: ep.targetEntity,
      })),
    });
    files.push({
      path: "tasks.json",
      content: `${JSON.stringify(enrichedTasksJson, null, 2)}\n`,
    });
  }

  // 6. Infraestructura ejecutable puntual (.env.example / docker-compose.yml desde bloques reales)
  const infraSource = [(input.infraContent ?? "").trim(), extractMddSection(mdd, 7)].filter(Boolean).join("\n\n");
  const envBlocks = extractFencedBlocksByLang(infraSource, ["env", "dotenv"]);
  if (envBlocks.length > 0) {
    files.push({ path: ".env.example", content: `${envBlocks[0]}\n` });
  }
  const composeBlocks = extractFencedBlocksByLang(infraSource, ["yaml", "yml"]).filter((b) =>
    /services\s*:/i.test(b),
  );
  if (composeBlocks.length > 0) {
    files.push({ path: "docker-compose.yml", content: `${composeBlocks[0]}\n` });
  }

  // 7. Extra files (p. ej. MSW handlers, fixtures, .theforge-project.json) sin espejos docs/sdd
  const seen = new Set(files.map((f) => f.path));
  for (const extra of input.extraFiles ?? []) {
    if (!extra.path || seen.has(extra.path)) continue;
    if (extra.path.startsWith("docs/sdd/") || extra.path === "docs/sdd") continue;
    seen.add(extra.path);
    files.push(extra);
  }

  // 8. AGENTS.md determinista ≤ 60 líneas
  const artifactPaths = files.map((f) => f.path).filter((p) => p !== ".theforge-project.json");
  files.unshift({
    path: "AGENTS.md",
    content: buildMinimalAgentsMd({
      projectName: input.projectName,
      stackSummary,
      orm,
      commands: detected.commands,
      frontendCommands: detected.frontendCommands,
      artifactPaths,
    }),
  });

  return files;
}
