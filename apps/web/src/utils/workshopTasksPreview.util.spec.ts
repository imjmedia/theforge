import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveWorkshopTasksPreviewContent } from "./workshopTasksPreview.util.js";

const TASKS_JSON = {
  version: "2.0",
  tasks: [{ id: "T-001", title: "API", section: "Backend", status: "pending" }],
};

describe("resolveWorkshopTasksPreviewContent", () => {
  it("sin origen Ariadne no dice que las tasks vienen de un pack", () => {
    const md = resolveWorkshopTasksPreviewContent({ tasksContent: "# doc", tasksJson: TASKS_JSON });
    assert.ok(md);
    assert.doesNotMatch(md, /Ariadne/);
    assert.match(md, /T-001: API/);
  });

  it("con tasksSource de Ariadne conserva la etiqueta de pack", () => {
    const md = resolveWorkshopTasksPreviewContent({
      tasksContent: "# doc",
      tasksJson: TASKS_JSON,
      tasksSource: "ariadne_tasks_json_seed",
    });
    assert.match(md ?? "", /pack Ariadne/);
  });

  it("sin tasksJson cae al documento markdown", () => {
    assert.equal(resolveWorkshopTasksPreviewContent({ tasksContent: "  # doc  " }), "# doc");
    assert.equal(resolveWorkshopTasksPreviewContent({}), null);
  });
});
