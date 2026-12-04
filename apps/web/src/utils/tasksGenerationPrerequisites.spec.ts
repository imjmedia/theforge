import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateTasksGenerationPrerequisites } from "./tasksGenerationPrerequisites";

const long = "x".repeat(120);
const mddConApi = `${long}\n## 4. API\n${long}`;

describe("evaluateTasksGenerationPrerequisites", () => {
  it("V1 exige Blueprint y Contratos API", () => {
    const r = evaluateTasksGenerationPrerequisites({ mddMarkdown: mddConApi, specMarkdown: long });
    assert.equal(r.ready, false);
    assert.deepEqual(r.missing, ["Blueprint", "Contratos API"]);
  });

  it("V2 no exige Blueprint ni Contratos API en prosa", () => {
    const r = evaluateTasksGenerationPrerequisites({
      mddMarkdown: mddConApi,
      specMarkdown: long,
      specEngineVersion: "V2",
    });
    assert.equal(r.ready, true);
  });

  it("V2 sigue exigiendo MDD y Spec", () => {
    const r = evaluateTasksGenerationPrerequisites({ mddMarkdown: "", specMarkdown: "", specEngineVersion: "V2" });
    assert.deepEqual(r.missing, ["MDD", "Spec"]);
  });
});
