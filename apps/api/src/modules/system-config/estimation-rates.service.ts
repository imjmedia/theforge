/**
 * @fileoverview Servicio de tarifas de estimación (nómina interna + tarifa agencia por rol).
 * Persiste en `AppConfig` bajo la clave `estimation_rates_v1` y mantiene caché en memoria
 * para lectura síncrona desde `CostCalculatorService` y `EstimationService`.
 */
import { BadRequestException, Injectable, Logger, OnModuleInit } from "@nestjs/common";
import {
  DEFAULT_AGENCY_RATES_MXN_PER_ROLE,
  DEFAULT_PAYROLL_RATES_MXN_PER_ROLE,
  STANDARD_HOURS_PER_MONTH,
} from "@theforge/business-rules";
import {
  estimationRatesConfigSchema,
  saveEstimationRatesInputSchema,
  type EstimationRatesConfig,
  type EstimationRatesSnapshot,
  type SaveEstimationRatesInput,
} from "@theforge/shared-types";
import { PrismaService } from "../../prisma/prisma.service.js";

const ESTIMATION_RATES_CONFIG_KEY = "estimation_rates_v1";

export function buildDefaultEstimationRatesConfig(): EstimationRatesConfig {
  return {
    payrollRates: { ...DEFAULT_PAYROLL_RATES_MXN_PER_ROLE },
    agencyRates: { ...DEFAULT_AGENCY_RATES_MXN_PER_ROLE },
    currency: "MXN",
    region: "México",
    year: 2026,
    hoursPerMonth: STANDARD_HOURS_PER_MONTH,
    origin: "default",
    notes: "Referencia salarial y tarifas de agencia México 2026 (base 160 h/mes).",
    sources: [],
  };
}

@Injectable()
export class EstimationRatesService implements OnModuleInit {
  private readonly logger = new Logger(EstimationRatesService.name);
  private cached: EstimationRatesConfig = buildDefaultEstimationRatesConfig();

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    await this.reloadFromDb();
  }

  /** Lectura síncrona desde caché en memoria para cálculo de estimación / semáforo. */
  getCachedRates(): EstimationRatesConfig {
    return this.cached;
  }

  /** Recarga desde `AppConfig` (fallback seguro a defaults 2026). */
  async reloadFromDb(): Promise<EstimationRatesConfig> {
    const defaults = buildDefaultEstimationRatesConfig();
    try {
      const row = await this.prisma.appConfig.findUnique({
        where: { key: ESTIMATION_RATES_CONFIG_KEY },
      });
      if (!row?.value?.trim()) {
        this.cached = defaults;
        return this.cached;
      }
      const parsedJson = JSON.parse(row.value) as unknown;
      const parsed = estimationRatesConfigSchema.safeParse(parsedJson);
      if (parsed.success) {
        this.cached = parsed.data;
        return this.cached;
      }
      this.logger.warn(
        `AppConfig.${ESTIMATION_RATES_CONFIG_KEY} inválido (${parsed.error.issues[0]?.message ?? "schema"}); usando defaults 2026.`,
      );
    } catch (err) {
      this.logger.warn(
        `No se pudo leer AppConfig.${ESTIMATION_RATES_CONFIG_KEY} (${(err as Error).message}); usando defaults 2026.`,
      );
    }
    this.cached = defaults;
    return this.cached;
  }

  async getSnapshot(): Promise<EstimationRatesSnapshot> {
    const current = await this.reloadFromDb();
    return {
      current,
      defaults: buildDefaultEstimationRatesConfig(),
    };
  }

  async saveRates(rawInput: SaveEstimationRatesInput): Promise<EstimationRatesSnapshot> {
    const parsed = saveEstimationRatesInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw new BadRequestException(
        `Tarifas inválidas: ${first ? `${first.path.join(".")}: ${first.message}` : "formato incorrecto"}`,
      );
    }

    const prev = await this.reloadFromDb();
    const data = parsed.data;
    const next: EstimationRatesConfig = {
      payrollRates: roundRoleMap(data.payrollRates),
      agencyRates: roundRoleMap(data.agencyRates),
      currency: (data.currency ?? prev.currency ?? "MXN").trim().toUpperCase(),
      region: (data.region ?? prev.region ?? "México").trim(),
      year: data.year ?? prev.year ?? 2026,
      hoursPerMonth: data.hoursPerMonth ?? prev.hoursPerMonth ?? STANDARD_HOURS_PER_MONTH,
      origin: data.origin ?? "manual",
      updatedAt: new Date().toISOString(),
      ...(data.notes !== undefined ? { notes: data.notes.trim() || undefined } : prev.notes ? { notes: prev.notes } : {}),
      ...(data.sources !== undefined ? { sources: data.sources } : prev.sources ? { sources: prev.sources } : {}),
    };

    await this.prisma.appConfig.upsert({
      where: { key: ESTIMATION_RATES_CONFIG_KEY },
      create: { key: ESTIMATION_RATES_CONFIG_KEY, value: JSON.stringify(next) },
      update: { value: JSON.stringify(next) },
    });

    this.cached = next;
    return {
      current: next,
      defaults: buildDefaultEstimationRatesConfig(),
    };
  }

  async resetToDefaults(): Promise<EstimationRatesSnapshot> {
    await this.prisma.appConfig
      .delete({ where: { key: ESTIMATION_RATES_CONFIG_KEY } })
      .catch(() => {});
    const defaults = buildDefaultEstimationRatesConfig();
    this.cached = defaults;
    return {
      current: defaults,
      defaults,
    };
  }
}

function roundRoleMap<T extends Record<string, number>>(map: T): T {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(map)) {
    out[k] = Math.round(v * 100) / 100;
  }
  return out as T;
}
