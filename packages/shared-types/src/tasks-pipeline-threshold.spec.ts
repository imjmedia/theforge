import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TASKS_LLM_AUDITOR_PASS_THRESHOLD,
  TASKS_LLM_AUDITOR_PASS_THRESHOLD_V2,
  resolveTasksLlmAuditorThreshold,
} from "./tasks-pipeline.js";

describe("resolveTasksLlmAuditorThreshold", () => {
  it("V2 usa un umbral alcanzable y menor que el de V1", () => {
    assert.equal(resolveTasksLlmAuditorThreshold("V2"), TASKS_LLM_AUDITOR_PASS_THRESHOLD_V2);
    assert.ok(TASKS_LLM_AUDITOR_PASS_THRESHOLD_V2 < TASKS_LLM_AUDITOR_PASS_THRESHOLD);
  });

  it("V1 y sin motor conservan el umbral estricto", () => {
    assert.equal(resolveTasksLlmAuditorThreshold("V1"), TASKS_LLM_AUDITOR_PASS_THRESHOLD);
    assert.equal(resolveTasksLlmAuditorThreshold(undefined), TASKS_LLM_AUDITOR_PASS_THRESHOLD);
    assert.equal(resolveTasksLlmAuditorThreshold(null), TASKS_LLM_AUDITOR_PASS_THRESHOLD);
  });
});
