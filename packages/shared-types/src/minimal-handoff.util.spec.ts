import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMinimalAgentsMd,
  buildMinimalExecutableHandoffFiles,
  detectCommands,
  detectDataContractOrm,
  resolveHandoffProfile,
} from "./minimal-handoff.util.js";
import type { ProjectArchitectureGraph } from "./project-architecture-graph.js";
import { resolveDefaultSpecEngineVersion } from "./project.js";
import { buildSpecKitBundleFiles } from "./spec-kit-bundle.js";

const SAMPLE_PAG: ProjectArchitectureGraph = {
  version: "1.0.0",
  projectName: "BillingCore",
  stack: {
    runtime: "Node.js 22",
    backendFramework: "NestJS",
    frontendFramework: "React",
    database: "PostgreSQL",
    orm: "Prisma",
  },
  entities: [
    {
      name: "Invoice",
      tableName: "invoices",
      primaryKey: "id",
      indexes: [],
      fields: [
        { name: "id", type: "UUID", required: true, constraints: [{ type: "required" }] },
        { name: "totalCents", type: "Int", required: true, constraints: [{ type: "required" }] },
      ],
    },
  ],
  endpoints: [
    {
      path: "/api/invoices",
      method: "POST",
      description: "Crear factura",
      authRequired: true,
      rolesAllowed: ["admin"],
      targetEntity: "Invoice",
      errorCodes: [400, 401, 403],
    },
  ],
  services: [],
};

describe("minimal-handoff.util (The Forge v2 Fase 1)", () => {
  it("resolveDefaultSpecEngineVersion asigna V2 a NEW/DESIGN_FIRST y V1 a LEGACY", () => {
    assert.equal(resolveDefaultSpecEngineVersion("NEW"), "V2");
    assert.equal(resolveDefaultSpecEngineVersion("DESIGN_FIRST"), "V2");
    assert.equal(resolveDefaultSpecEngineVersion("LEGACY"), "V1");
  });

  it("resolveHandoffProfile usa minimal-executable por defecto en V2 y respeta override explícito", () => {
    assert.equal(resolveHandoffProfile({ specEngineVersion: "V2" }), "minimal-executable");
    assert.equal(resolveHandoffProfile({ specEngineVersion: "V1" }), "legacy-full");
    assert.equal(
      resolveHandoffProfile({ specEngineVersion: "V1", requestedProfile: "minimal-executable" }),
      "minimal-executable",
    );
    assert.equal(
      resolveHandoffProfile({ specEngineVersion: "V2", requestedProfile: "legacy-full" }),
      "legacy-full",
    );
  });

  it("buildMinimalAgentsMd genera ≤ 60 líneas e incluye referencia híbrida local + MCP", () => {
    const agents = buildMinimalAgentsMd({
      projectName: "BillingCore",
      stackSummary: "Node.js 22 · NestJS · PostgreSQL · Prisma",
      orm: "prisma",
      commands: {
        install: "pnpm install",
        dev: "pnpm dev",
        test: "pnpm test",
        typecheck: "pnpm typecheck",
      },
      artifactPaths: ["SPEC.md", "contracts/schema.prisma", "contracts/openapi.yaml", "TASKS.md"],
    });
    const lineCount = agents.trimEnd().split("\n").length;
    assert.ok(lineCount <= 60, `AGENTS.md excedió 60 líneas (${lineCount})`);
    assert.match(agents, /@theforge\/mcp-server/);
    assert.match(agents, /contracts\/schema\.prisma/);
  });

  it("emite schema.prisma cuando el ORM es Prisma y schema.sql cuando el ORM es TypeORM/Drizzle", () => {
    const prismaFiles = buildMinimalExecutableHandoffFiles({
      projectName: "BillingCore",
      mddContent: "# BillingCore\n\n## 2. Arquitectura y Stack\nNestJS + Prisma + PostgreSQL",
      architectureGraph: SAMPLE_PAG,
      tasksContent: "- [ ] Crear módulo facturas",
    });
    const prismaPaths = prismaFiles.map((f) => f.path);
    assert.ok(prismaPaths.includes("AGENTS.md"));
    assert.ok(prismaPaths.includes("SPEC.md"));
    assert.ok(prismaPaths.includes("contracts/schema.prisma"));
    assert.ok(prismaPaths.includes("contracts/openapi.yaml"));
    assert.ok(prismaPaths.includes("TASKS.md"));
    assert.ok(!prismaPaths.some((p) => p.startsWith("docs/sdd/")));
    assert.ok(!prismaPaths.includes("docs/sdd/PROGRESO.md"));

    const sqlPag: ProjectArchitectureGraph = {
      ...SAMPLE_PAG,
      stack: { ...SAMPLE_PAG.stack, orm: "Drizzle" },
    };
    assert.equal(detectDataContractOrm({ orm: "Drizzle" }), "sql");
    const sqlFiles = buildMinimalExecutableHandoffFiles({
      projectName: "BillingCore",
      mddContent: "# BillingCore\n\n## 2. Arquitectura y Stack\nNestJS + Drizzle + PostgreSQL",
      architectureGraph: sqlPag,
      tasksContent: "- [ ] Crear módulo facturas",
    });
    const sqlPaths = sqlFiles.map((f) => f.path);
    assert.ok(sqlPaths.includes("contracts/schema.sql"));
    assert.ok(!sqlPaths.includes("contracts/schema.prisma"));
  });

  it("reduce drásticamente el tamaño frente a un bundle v1 con espejos y docs redundantes", () => {
    const bigSection = "Detalle de arquitectura y reglas ".repeat(40);
    const v1Files = buildSpecKitBundleFiles({
      projectName: "BillingCore",
      mddContent: `# BillingCore\n\n## 1. Contexto\n${bigSection}\n\n## 3. Modelo de Datos\n\`\`\`sql\nCREATE TABLE invoices (id UUID PRIMARY KEY);\n\`\`\`\n`,
      specContent: bigSection,
      blueprintContent: bigSection,
      architectureContent: bigSection,
      useCasesContent: bigSection,
      userStoriesContent: bigSection,
      apiContractsContent: bigSection,
      logicFlowsContent: bigSection,
      infraContent: bigSection,
      tasksContent: "- [ ] Task 1",
      consumptionGuideContent: bigSection,
    });
    // Simular espejo docs/sdd/ que v1 añadía
    const v1TotalBytes = v1Files.reduce((acc, f) => acc + f.content.length, 0) * 2;
    const v2Files = buildMinimalExecutableHandoffFiles({
      projectName: "BillingCore",
      mddContent: `# BillingCore\n\n## 1. Contexto\nAlcance MVP.\n\n## 3. Modelo de Datos\n`,
      architectureGraph: SAMPLE_PAG,
      tasksContent: "- [ ] Task 1",
    });
    const v2TotalBytes = v2Files.reduce((acc, f) => acc + f.content.length, 0);
    assert.ok(
      v2TotalBytes < v1TotalBytes * 0.4,
      `Se esperaba reducción >60% (v2=${v2TotalBytes}, v1=${v1TotalBytes})`,
    );
  });

  it("detectCommands usa comandos de Python para FastAPI y de Node solo para el frontend", () => {
    const r = detectCommands("", "Python 3 · FastAPI · React + Vite");
    assert.equal(r.commands.test, "pytest");
    assert.match(r.commands.dev, /uvicorn/);
    assert.equal(r.frontendCommands?.install, "pnpm install");
    const onlyBackend = detectCommands("", "Python 3 · FastAPI");
    assert.equal(onlyBackend.frontendCommands, undefined);
  });

  it("detectCommands conserva pnpm/npm en stacks Node", () => {
    assert.equal(detectCommands("", "Node.js 22 · NestJS").commands.install, "pnpm install");
    assert.equal(detectCommands("usa npm", "Node.js 22").commands.test, "npm test");
  });

  it("AGENTS.md de un backend FastAPI no contiene pnpm en la línea de comandos del backend", () => {
    const d = detectCommands("", "Python 3 · FastAPI · React + Vite");
    const md = buildMinimalAgentsMd({
      projectName: "GhostDoc",
      stackSummary: "Python 3 · FastAPI · React + Vite",
      orm: "sql",
      commands: d.commands,
      frontendCommands: d.frontendCommands,
      artifactPaths: ["contracts/schema.sql"],
    });
    const backendLine = md.split("\n").find((l) => l.includes("Comandos (backend)")) ?? "";
    assert.match(backendLine, /pytest/);
    assert.doesNotMatch(backendLine, /pnpm/);
  });
});
