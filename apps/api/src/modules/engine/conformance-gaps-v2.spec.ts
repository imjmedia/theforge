/**
 * En proyectos V2 los derivados se compilan del mismo SystemSpecGraph que el MDD: la conformidad de prosa de V1
 * (Blueprint/API/Flujos/Infra) no debe producir brechas, aunque queden restos de V1 persistidos.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ConformanceService } from "./conformance.service.js";
import {
  buildConformanceSummary,
  collectConformanceGaps,
  isSpecEngineV2Source,
  type ProjectDeliverableSource,
} from "./conformance-gaps.util.js";
import { buildSemaphoreInputsFromLoaded } from "../ai-analysis/estimation/semaphore-inputs.factory.js";

const MDD = [
  "# Master Design Document",
  "## 3. Modelo de Datos",
  "```sql",
  "CREATE TABLE configuracion_pii (id UUID PRIMARY KEY);",
  "CREATE TABLE limite_uso (id UUID PRIMARY KEY);",
  "```",
  "## 4. Contratos de API",
  "| Método | Ruta | Descripción | Auth | Entidad |",
  "| :--- | :--- | :--- | :--- | :--- |",
  "| GET | `/admin/configuracion/pii` | Consulta | JWT | ConfiguracionPII |",
  "| PUT | `/admin/configuracion/limites` | Actualiza | JWT | LimiteUso |",
].join("\n");

// Restos de V1 que no coinciden con el MDD.
const staleV1 = {
  blueprintContent: "# Blueprint\n" + "Entidad Cliente y Pedido. ".repeat(20),
  apiContractsContent: "# API\n| GET | `/api/v1/clientes` | x |\n".repeat(10),
  logicFlowsContent: "# Flujos\n" + "Flujo de pedidos. ".repeat(20),
  infraContent: "# Infra\n" + "Servicio redis. ".repeat(20),
};

describe("conformidad con motor v2", () => {
  const conformance = new ConformanceService();

  it("isSpecEngineV2Source solo es true para V2", () => {
    assert.equal(isSpecEngineV2Source({ specEngineVersion: "V2" }), true);
    assert.equal(isSpecEngineV2Source({ specEngineVersion: "V1" }), false);
    assert.equal(isSpecEngineV2Source({}), false);
  });

  it("collectConformanceGaps: V1 detecta brechas con derivados viejos y V2 no", () => {
    const v1: ProjectDeliverableSource = { ...staleV1, specEngineVersion: "V1" };
    const v2: ProjectDeliverableSource = { ...staleV1, specEngineVersion: "V2" };
    assert.ok(collectConformanceGaps(conformance, MDD, v1).length > 0, "control: V1 sí debe tener brechas");
    // V2 con restos de V1 y con Tasks generado: sin brechas.
    assert.deepEqual(
      collectConformanceGaps(conformance, MDD, { ...v2, tasksContent: "t".repeat(100) }),
      [],
    );
  });

  it("collectConformanceGaps: V2 sin Tasks reporta [Tasks] (su entregable núcleo)", () => {
    const v2 = collectConformanceGaps(conformance, MDD, { ...staleV1, specEngineVersion: "V2" });
    assert.equal(v2.length, 1);
    assert.match(v2[0]!, /^\[Tasks\] Falta Tasks/);
  });

  it("buildConformanceSummary: V2 es siempre conforme", () => {
    const summary = buildConformanceSummary(conformance, MDD, { ...staleV1, specEngineVersion: "V2" });
    assert.equal(summary.ok, true);
    assert.equal(summary.api.missingCount, 0);
    assert.equal(summary.blueprint.ok, true);
  });

  it("semáforo: sin 'brechas cruzadas' ni 'endpoints faltantes' en V2 con restos de V1", () => {
    const build = (specEngineVersion: "V1" | "V2") =>
      buildSemaphoreInputsFromLoaded(conformance, {
        projectId: "p-v2",
        content: MDD.padEnd(400, " "),
        source: "persisted",
        complexity: "HIGH",
        project: { specEngineVersion } as never,
        documents: { mddContent: MDD, ...staleV1, tasksContent: "t".repeat(100), specContent: "s".repeat(100) },
      });
    const v1 = build("V1");
    assert.ok(
      v1.verdict.reasons.some((r) => /brechas cruzadas|endpoints faltantes|Conformidad MDD/.test(r)),
      `control: V1 debe reportar conformidad (${v1.verdict.reasons.join(" | ")})`,
    );
    const v2 = build("V2");
    assert.ok(!v2.verdict.reasons.some((r) => /brechas cruzadas|endpoints faltantes|Conformidad MDD/.test(r)), v2.verdict.reasons.join(" | "));
  });
});
