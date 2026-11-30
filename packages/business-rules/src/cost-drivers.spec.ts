import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { countCostDrivers, countCostDriversFromSystemSpec } from "./cost-drivers.js";
import { computeCostEstimation, HOURS_PER_ENDPOINT, HOURS_PER_ENTITY, HOURS_PER_SCREEN } from "./cost-estimation.js";

describe("countCostDrivers", () => {
  it("CL-09: PostgreSQL no cuenta como endpoint POST", () => {
    const md = `## 3. Modelo de datos
Usamos PostgreSQL 16 como motor principal.
\`\`\`sql
CREATE TABLE users (id uuid PRIMARY KEY);
\`\`\`
## 4. Contratos de API
Sin rutas aún.
`;
    const c = countCostDrivers(md);
    assert.equal(c.extraEndpointCount, 0);
    assert.equal(c.entityCount, 1);
  });

  it("CREATE TABLE cuenta entidades", () => {
    const md = `## 3. Modelo
\`\`\`sql
CREATE TABLE orders (id int);
CREATE TABLE IF NOT EXISTS \`items\` (id int);
\`\`\`
`;
    const c = countCostDrivers(md);
    assert.equal(c.entityCount, 2);
  });

  it("GET/POST fuera de §4 no cuentan como endpoints", () => {
    const md = `## 2. Contexto
POST /webhook externo no es contrato.
## 4. Contratos de API
- GET /api/v1/products
- POST /api/v1/cart
`;
    const c = countCostDrivers(md);
    assert.equal(c.extraEndpointCount, 2);
  });

  it("líneas con verbo HTTP fuera de §4 ignoradas", () => {
    const md = `## 2. Alcance
DELETE /legacy/hook en integración legacy.
## 3. Datos
CREATE TABLE foo (id int);
`;
    const c = countCostDrivers(md);
    assert.equal(c.extraEndpointCount, 0);
    assert.equal(c.entityCount, 1);
  });
});

describe("countCostDriversFromSystemSpec", () => {
  it("retorna ceros cuando spec es null o undefined", () => {
    assert.deepEqual(countCostDriversFromSystemSpec(null), {
      entityCount: 0,
      screenCount: 0,
      extraEndpointCount: 0,
    });
    assert.deepEqual(countCostDriversFromSystemSpec(undefined), {
      entityCount: 0,
      screenCount: 0,
      extraEndpointCount: 0,
    });
  });

  it("usa screens explícitas cuando están definidas", () => {
    const counts = countCostDriversFromSystemSpec({
      entities: [{ name: "Customer" }, { name: "Invoice" }],
      endpoints: [{ path: "/invoices", method: "GET" }, { path: "/invoices", method: "POST" }],
      screens: [{ id: "S1" }, { id: "S2" }, { id: "S3" }],
    });
    assert.deepEqual(counts, {
      entityCount: 2,
      screenCount: 3,
      extraEndpointCount: 2,
    });
  });

  it("infiere screenCount con inferScreenCount cuando screens está vacío u omitido", () => {
    const fromEndpoints = countCostDriversFromSystemSpec({
      entities: [{ name: "User" }],
      endpoints: Array.from({ length: 10 }, (_, i) => ({ path: `/r/${i}`, method: "GET" })),
      screens: [],
    });
    assert.equal(fromEndpoints.entityCount, 1);
    assert.equal(fromEndpoints.extraEndpointCount, 10);
    assert.equal(fromEndpoints.screenCount, Math.min(28, Math.max(4, Math.ceil(10 * 0.55))));

    const fromEntities = countCostDriversFromSystemSpec({
      entities: [{ name: "A" }, { name: "B" }, { name: "C" }],
      endpoints: [],
    });
    assert.equal(fromEntities.entityCount, 3);
    assert.equal(fromEntities.extraEndpointCount, 0);
    assert.equal(fromEntities.screenCount, 6);
  });

  it("integra correctamente con computeCostEstimation", () => {
    const counts = countCostDriversFromSystemSpec({
      entities: [{ name: "Customer" }, { name: "Invoice" }],
      endpoints: [{ path: "/api/invoices", method: "POST" }],
      screens: [{ id: "SCR-1" }, { id: "SCR-2" }],
    });
    const estimation = computeCostEstimation({
      ...counts,
      metadataTags: ["high_security"],
      infraFixedHours: 4,
      status: "VERDE",
    });
    const expectedBaseHours =
      2 * HOURS_PER_ENTITY + 2 * HOURS_PER_SCREEN + 1 * HOURS_PER_ENDPOINT;
    const expectedTotalHours = Math.round((expectedBaseHours * 1.25 + 4) * 100) / 100;
    assert.equal(estimation.totalHours, expectedTotalHours);
    assert.ok(estimation.totalMxn > 0);
    assert.ok(estimation.referenceSaleMxn > 0);
  });
});
