import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeCostEstimation,
  DEFAULT_AGENCY_RATES_MXN_PER_ROLE,
  DEFAULT_PAYROLL_RATES_MXN_PER_ROLE,
  DELIVERY_ROLE_KEYS,
} from "./index.js";

describe("cost-estimation (2026 dual table)", () => {
  it("tarifa agencia default supera nómina interna default en todos los 9 roles", () => {
    for (const role of DELIVERY_ROLE_KEYS) {
      assert.ok(
        DEFAULT_AGENCY_RATES_MXN_PER_ROLE[role] > DEFAULT_PAYROLL_RATES_MXN_PER_ROLE[role],
        `Rol ${role}: agencia debe ser > nómina`,
      );
    }
  });

  it("computeCostEstimation usa nómina para totalMxn y agencia ponderada para referenceSaleMxn", () => {
    const res = computeCostEstimation({
      entityCount: 4,
      screenCount: 3,
      extraEndpointCount: 2,
      metadataTags: [],
      infraFixedHours: 0,
      status: "VERDE",
    });
    assert.ok(res.totalHours > 0);
    assert.ok(res.totalMxn > 0);
    assert.ok(res.referenceSaleMxn > res.totalMxn, "agencia ponderada debe superar nómina interna");
  });

  it("computeCostEstimation respeta overrides de nómina y tarifa agencia", () => {
    const base = computeCostEstimation({
      entityCount: 3,
      screenCount: 2,
      extraEndpointCount: 0,
      metadataTags: [],
      infraFixedHours: 0,
      status: "VERDE",
    });

    const doubled = computeCostEstimation({
      entityCount: 3,
      screenCount: 2,
      extraEndpointCount: 0,
      metadataTags: [],
      infraFixedHours: 0,
      status: "VERDE",
      payrollRates: Object.fromEntries(
        DELIVERY_ROLE_KEYS.map((k) => [k, DEFAULT_PAYROLL_RATES_MXN_PER_ROLE[k] * 2]),
      ),
      agencyRates: Object.fromEntries(
        DELIVERY_ROLE_KEYS.map((k) => [k, DEFAULT_AGENCY_RATES_MXN_PER_ROLE[k] * 2]),
      ),
    });

    assert.equal(doubled.totalHours, base.totalHours);
    assert.ok(Math.abs(doubled.totalMxn - base.totalMxn * 2) < 1);
    assert.ok(Math.abs(doubled.referenceSaleMxn - base.referenceSaleMxn * 2) < 1);
  });
});
