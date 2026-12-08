import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { documentationGapStatusSchema, systemSpecGraphSchema } from "@theforge/shared-types";
import { DocumentationGapService, isDocGapAutoApplyEnabled } from "./documentation-gap.service.js";

describe("isDocGapAutoApplyEnabled", () => {
  const original = process.env.DOC_GAP_AUTO_APPLY;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.DOC_GAP_AUTO_APPLY;
    } else {
      process.env.DOC_GAP_AUTO_APPLY = original;
    }
  });

  it("devuelve false por defecto (HITL activo)", () => {
    delete process.env.DOC_GAP_AUTO_APPLY;
    assert.equal(isDocGapAutoApplyEnabled(), false);
  });

  it("devuelve true solo con DOC_GAP_AUTO_APPLY=1", () => {
    process.env.DOC_GAP_AUTO_APPLY = "1";
    assert.equal(isDocGapAutoApplyEnabled(), true);
    process.env.DOC_GAP_AUTO_APPLY = "true";
    assert.equal(isDocGapAutoApplyEnabled(), false);
  });
});

describe("documentationGapStatusSchema", () => {
  it("incluye PENDING_APPROVAL", () => {
    const parsed = documentationGapStatusSchema.safeParse("PENDING_APPROVAL");
    assert.equal(parsed.success, true);
  });
});

describe("DocumentationGapService.listGaps — gate V2 determinista", () => {
  it("en V2 evalúa systemSpecGraph e ignora snapshot V1 obsoleto bloqueado en shortTermContext", async () => {
    const validSpec = systemSpecGraphSchema.parse({
      projectName: "DemoV2",
      summary: "Backend multi-tenant",
      entities: [
        {
          name: "Tenant",
          tableName: "tenants",
          primaryKey: "id",
          fields: [{ name: "id", type: "UUID", required: true, constraints: [{ type: "unique" }] }],
        },
      ],
    });

    const prismaStub = {
      stage: {
        findFirst: async () => ({ id: "st-1", projectId: "pr-1", project: { userId: null } }),
        findUnique: async () => ({
          shortTermContext: {
            deliveryGate: {
              ok: false,
              score: 92,
              blockers: ["Secciones obligatorias faltantes: 4. Contratos de API, 5. Lógica y Edge Cases, 6. Seguridad, 7. Infraestructura"],
              warnings: [],
            },
          },
          mddContent: "## 1. Contexto\n\nIncompleto",
          systemSpecGraph: validSpec,
        }),
      },
      project: {
        findUnique: async () => ({ specEngineVersion: "V2", complexity: "HIGH" }),
      },
      documentationGap: {
        findMany: async () => [],
      },
    };

    const service = new DocumentationGapService(
      prismaStub as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const res = await service.listGaps("pr-1", "st-1", "pending");
    assert.equal(res.gaps.length, 0);
    assert.equal(res.mddDeliveryGate?.ok, true);
    assert.deepEqual(res.mddDeliveryGate?.blockers, []);
  });
});
