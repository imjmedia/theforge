import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTasksV2 } from "../engine/task-v2/tasks-parser-v2.js";
import { backfillTaskScopeFromPlan } from "./tasks-scope-backfill.util.js";

const plan = {
  items: [
    { id: "T-001", title: "a", layer: "Backend" as const, mddRefs: [], storyRefs: [], upstreamRefs: [], dependsOn: [], targetFilesHint: ["NEW_FILE: apps/api/src/a.ts"] },
    { id: "T-002", title: "b", layer: "Backend" as const, mddRefs: [], storyRefs: [], upstreamRefs: [], dependsOn: [], targetFilesHint: [] },
    { id: "T-003", title: "c", layer: "Infra" as const, mddRefs: [], storyRefs: [], upstreamRefs: [], dependsOn: [], targetFilesHint: ["Dockerfile"] },
  ],
};

const MD = [
  "# Tasks",
  "## Backend tasks",
  "---",
  "id: T-001",
  "section: Backend",
  "title: Crear A",
  "change_type: create",
  "---",
  "- [ ] a",
  "---",
  "id: T-002",
  "section: Backend",
  "title: Crear B",
  "change_type: create",
  "---",
  "- [ ] b",
  "## Infraestructura tasks",
  "---",
  "id: T-003",
  "section: Infra",
  "title: Dockerfile",
  "target_files: [docker/Dockerfile]",
  "change_type: configure",
  "---",
].join("\n");

describe("backfillTaskScopeFromPlan", () => {
  it("inyecta target_files desde el plan y el parser lo reconoce", () => {
    const out = backfillTaskScopeFromPlan(MD, plan);
    assert.deepEqual(out.patchedIds, ["T-001"]);
    const t1 = parseTasksV2(out.markdown).tasks.find((t) => t.id === "T-001");
    assert.deepEqual(t1?.targetFiles, ["apps/api/src/a.ts"]);
  });

  it("no inventa rutas: sin pista en el plan no toca la tarea", () => {
    const out = backfillTaskScopeFromPlan(MD, plan);
    const t2 = parseTasksV2(out.markdown).tasks.find((t) => t.id === "T-002");
    assert.deepEqual(t2?.targetFiles ?? [], []);
  });

  it("respeta el target_files que ya declara la tarea", () => {
    const out = backfillTaskScopeFromPlan(MD, plan);
    const t3 = parseTasksV2(out.markdown).tasks.find((t) => t.id === "T-003");
    assert.deepEqual(t3?.targetFiles, ["docker/Dockerfile"]);
  });

  it("es idempotente y devuelve el mismo texto sin plan", () => {
    const once = backfillTaskScopeFromPlan(MD, plan);
    assert.deepEqual(backfillTaskScopeFromPlan(once.markdown, plan).patchedIds, []);
    assert.equal(backfillTaskScopeFromPlan(MD, null).markdown, MD);
  });
});
