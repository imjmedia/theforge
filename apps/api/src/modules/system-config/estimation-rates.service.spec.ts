import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_AGENCY_RATES_MXN_PER_ROLE,
  DEFAULT_PAYROLL_RATES_MXN_PER_ROLE,
} from "@theforge/business-rules";
import { EstimationRatesService } from "./estimation-rates.service.js";
import type { PrismaService } from "../../prisma/prisma.service.js";

function createFakePrisma(initial?: string) {
  const store = new Map<string, string>();
  if (initial !== undefined) store.set("estimation_rates_v1", initial);
  return {
    appConfig: {
      findUnique: async ({ where }: { where: { key: string } }) => {
        const value = store.get(where.key);
        return value !== undefined ? { key: where.key, value } : null;
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { key: string };
        create: { key: string; value: string };
        update: { value: string };
      }) => {
        const val = store.has(where.key) ? update.value : create.value;
        store.set(where.key, val);
        return { key: where.key, value: val };
      },
      delete: async ({ where }: { where: { key: string } }) => {
        store.delete(where.key);
        return { key: where.key };
      },
    },
  } as unknown as PrismaService;
}

describe("EstimationRatesService", () => {
  it("usa defaults 2026 cuando AppConfig está vacío", async () => {
    const svc = new EstimationRatesService(createFakePrisma());
    const snap = await svc.getSnapshot();
    assert.equal(snap.current.origin, "default");
    assert.equal(snap.current.payrollRates.back, DEFAULT_PAYROLL_RATES_MXN_PER_ROLE.back);
    assert.equal(snap.current.agencyRates.architect, DEFAULT_AGENCY_RATES_MXN_PER_ROLE.architect);
  });

  it("persiste ajuste manual y actualiza caché síncrona", async () => {
    const svc = new EstimationRatesService(createFakePrisma());
    const updated = await svc.saveRates({
      payrollRates: { ...DEFAULT_PAYROLL_RATES_MXN_PER_ROLE, back: 350 },
      agencyRates: { ...DEFAULT_AGENCY_RATES_MXN_PER_ROLE, back: 700 },
      origin: "manual",
    });
    assert.equal(updated.current.origin, "manual");
    assert.equal(svc.getCachedRates().payrollRates.back, 350);
    assert.equal(svc.getCachedRates().agencyRates.back, 700);
  });

  it("resetToDefaults restaura defaults 2026 y limpia caché", async () => {
    const svc = new EstimationRatesService(createFakePrisma());
    await svc.saveRates({
      payrollRates: { ...DEFAULT_PAYROLL_RATES_MXN_PER_ROLE, qa: 300 },
      agencyRates: { ...DEFAULT_AGENCY_RATES_MXN_PER_ROLE, qa: 600 },
    });
    const reset = await svc.resetToDefaults();
    assert.equal(reset.current.origin, "default");
    assert.equal(svc.getCachedRates().payrollRates.qa, DEFAULT_PAYROLL_RATES_MXN_PER_ROLE.qa);
  });
});
