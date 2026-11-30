import { describe, it } from "node:test";
import assert from "node:assert";
import { StageStatus, Status } from "@theforge/database";
import { toApiProjectListItem } from "./project-list-item.util.js";

describe("toApiProjectListItem", () => {
  it("devuelve metadatos y semáforo sin documentos", () => {
    const item = toApiProjectListItem(
      {
        id: "p1",
        userId: "u1",
        name: "Demo",
        visibility: "PRIVATE",
        complexity: "HIGH",
        complexityPending: null,
        projectType: "NEW",
        theforgeProjectId: null,
        hasUxTeam: false,
        linkedLegacyProjectId: null,
        linkedNewProjectId: null,
        groupId: "00000000-0000-4000-8000-000000000001",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        stages: [
          {
            id: "s1",
            ordinal: 1,
            key: "main",
            name: "Etapa principal",
            workflowStatus: StageStatus.ACTIVE,
            status: Status.VERDE,
            precisionScore: 88,
            isLegacy: false,
            estimation: null,
          },
        ],
      },
      true,
    );

    assert.equal(item.name, "Demo");
    assert.equal(item.status, Status.VERDE);
    assert.equal(item.precisionScore, 88);
    assert.equal(item.isFavorite, true);
    assert.equal(item.mddContent, null);
    assert.equal(item.specContent, null);
    assert.equal(item.activeStageId, "s1");
    assert.equal(item.groupId, "00000000-0000-4000-8000-000000000001");
    assert.equal(item.stages?.length, 1);
    assert.equal(item.stages?.[0]?.status, Status.VERDE);
  });

  const baseRow = {
    id: "p2",
    userId: "u1",
    name: "Motor",
    visibility: "PRIVATE" as const,
    complexity: "HIGH" as const,
    complexityPending: null,
    projectType: "NEW" as const,
    theforgeProjectId: null,
    hasUxTeam: false,
    linkedLegacyProjectId: null,
    linkedNewProjectId: null,
    groupId: "00000000-0000-4000-8000-000000000001",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    stages: [],
  };

  it("emite specEngineVersion V1", () => {
    const item = toApiProjectListItem({ ...baseRow, specEngineVersion: "V1" }, false);
    assert.equal(item.specEngineVersion, "V1");
  });

  it("emite specEngineVersion V2", () => {
    const item = toApiProjectListItem({ ...baseRow, specEngineVersion: "V2" }, false);
    assert.equal(item.specEngineVersion, "V2");
  });

  it("usa V1 si la fila no trae specEngineVersion", () => {
    const item = toApiProjectListItem(baseRow, false);
    assert.equal(item.specEngineVersion, "V1");
  });
});
