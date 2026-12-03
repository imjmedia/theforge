import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { auditTasks } from "./task-auditor.js";
import { parseTasksV2 } from "./tasks-parser-v2.js";

const MD = [
  "# Tasks",
  "## Backend tasks",
  "---",
  "id: T-001",
  "section: Backend",
  "title: Crear módulo",
  "target_files: [apps/api/src/a.ts]",
  "change_type: create",
  "depends_on: [T-099]",
  "---",
  "- [ ] a",
].join("\n");

describe("auditTasks: dependencias ausentes", () => {
  it("por defecto una dependencia inexistente es crítica y bloquea", () => {
    const r = auditTasks(parseTasksV2(MD));
    const dep = r.errors.find((e) => /Dependencia inexistente: T-099/.test(e.message));
    assert.equal(dep?.severity, "critical");
    assert.equal(r.passed, false);
  });

  it("con lenientDependencies baja a error y ya no bloquea por sí sola", () => {
    const r = auditTasks(parseTasksV2(MD), undefined, { lenientDependencies: true });
    const dep = r.errors.find((e) => /Dependencia inexistente: T-099/.test(e.message));
    assert.equal(dep?.severity, "error");
    assert.ok(!r.errors.some((e) => e.severity === "critical" && /Dependencia/.test(e.message)));
  });
});
