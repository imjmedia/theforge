import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildTasksCoverageChecklist,
  endpointCoveredInTasks,
  formatTasksCoverageChecklistGaps,
  pantallaRouteCoveredInTasks,
  stripApiPrefix,
} from "./tasks-coverage-checklist.util.js";

describe("tasks-coverage-checklist", () => {
  it("detecta endpoints sin task Backend", () => {
    const api = [
      "| GET | `/api/v1/tenants` | list | JWT |",
      "| POST | `/api/v1/tenants` | create | JWT |",
    ].join("\n");
    const tasks = [
      "# Tasks",
      "## Backend tasks",
      "---",
      "id: T-001",
      "section: Backend",
      "title: List tenants",
      "target_files: [a.ts]",
      "change_type: create",
      "---",
      "- [ ] GET /api/v1/tenants",
      "## Infra tasks",
      "---",
      "id: T-002",
      "section: Infra",
      "title: Docker",
      "target_files: [docker-compose.yml]",
      "change_type: configure",
      "---",
      "- [ ] infra",
    ].join("\n");

    const checklist = buildTasksCoverageChecklist({
      tasksMarkdown: tasks,
      apiContractsMarkdown: api,
      mddMarkdown: "## 1. Contexto\nApp",
    });
    assert.ok(checklist.missingEndpoints.includes("POST /api/v1/tenants"));
    assert.equal(endpointCoveredInTasks(tasks, "GET", "/api/v1/tenants"), true);
    const gaps = formatTasksCoverageChecklistGaps(checklist);
    assert.ok(gaps.some((g) => /POST \/api\/v1\/tenants/.test(g)));
  });

  it("detecta rutas de pantallas sin task Frontend", () => {
    const ui = "| /dashboard | Dash | US-1 | Table | GET /api/v1/tenants | ok |";
    const tasks = [
      "# Tasks",
      "## Backend tasks",
      "---",
      "id: T-001",
      "section: Backend",
      "title: API",
      "target_files: [a.ts]",
      "change_type: create",
      "---",
      "- [ ] task",
      "## Infra tasks",
      "---",
      "id: T-002",
      "section: Infra",
      "title: Docker",
      "target_files: [docker-compose.yml]",
      "change_type: configure",
      "---",
      "- [ ] infra",
    ].join("\n");

    assert.equal(pantallaRouteCoveredInTasks(tasks, "/dashboard"), false);
    const checklist = buildTasksCoverageChecklist({
      tasksMarkdown: tasks,
      uiScreensMarkdown: ui,
      mddMarkdown: "## 1. Contexto\nApp",
    });
    assert.deepEqual(checklist.missingRoutes, ["/dashboard"]);
  });

  const MDD_CON_INFRA = "## 1. Contexto\n" + "App con infraestructura. ".repeat(12) + "\n## 7. Infra\nDocker.";

  it("la sección ## QA tasks cuenta como Testing y las tareas Infra de Dockerfile como Deploy", () => {
    const tasks = [
      "# Tasks",
      "## Backend tasks",
      "---",
      "id: T-001",
      "section: Backend",
      "title: API",
      "target_files: [a.ts]",
      "change_type: create",
      "---",
      "## Infraestructura tasks",
      "---",
      "id: T-002",
      "section: Infra",
      "title: Crear Dockerfiles multi-stage de backend y frontend",
      "target_files: [Dockerfile]",
      "change_type: configure",
      "---",
      "## QA tasks",
      "---",
      "id: T-003",
      "section: QA",
      "title: Pruebas e2e",
      "target_files: [e2e/a.spec.ts]",
      "change_type: create",
      "---",
    ].join("\n");
    const checklist = buildTasksCoverageChecklist({ tasksMarkdown: tasks, mddMarkdown: MDD_CON_INFRA });
    assert.equal(checklist.hasTestingSection, true);
    assert.equal(checklist.testingTaskCount, 1);
    assert.equal(checklist.hasDeploySection, true);
    assert.equal(checklist.deployTaskCount, 1);
    const gaps = formatTasksCoverageChecklistGaps(checklist);
    assert.ok(!gaps.some((g) => /pruebas|despliegue/i.test(g)), gaps.join("\n"));
  });

  it("sin QA ni tareas de despliegue sigue reportando las dos brechas", () => {
    const tasks = [
      "# Tasks",
      "## Backend tasks",
      "---",
      "id: T-001",
      "section: Backend",
      "title: API",
      "target_files: [a.ts]",
      "change_type: create",
      "---",
    ].join("\n");
    const gaps = formatTasksCoverageChecklistGaps(
      buildTasksCoverageChecklist({ tasksMarkdown: tasks, mddMarkdown: MDD_CON_INFRA }),
    );
    assert.ok(gaps.some((g) => /pruebas/i.test(g)));
    assert.ok(gaps.some((g) => /despliegue/i.test(g)));
  });

  it("no marca ruta inventada cuando el contrato es relativo y la task usa el prefijo /api/v1", () => {
    const api = "| Método | Ruta |\n| --- | --- |\n| GET | `/documents` | lista |\n| POST | `/documents` | crea |\n| GET | `/channels` | canales |";
    const tasks = "# Tasks\n- [ ] GET /api/v1/documents lista\n- [ ] POST /api/v1/ocr_pages crea";
    const checklist = buildTasksCoverageChecklist({ tasksMarkdown: tasks, apiContractsMarkdown: api });
    assert.deepEqual(checklist.driftEndpoints, ["/api/v1/ocr_pages"]);
  });

  it("stripApiPrefix quita /api y /api/vN pero no otros segmentos", () => {
    assert.equal(stripApiPrefix("/api/v1/documents"), "/documents");
    assert.equal(stripApiPrefix("/api/documents"), "/documents");
    assert.equal(stripApiPrefix("/documents"), "/documents");
    assert.equal(stripApiPrefix("/apiary/x"), "/apiary/x");
    assert.equal(stripApiPrefix("/api/v1"), "/");
  });
});
