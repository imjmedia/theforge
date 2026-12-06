import type { Status, TeamStructure } from "@theforge/shared-types";
import {
  allocateDeliveryRoleHours,
  buildDeliveryTeamStructure,
  payrollMxnFromRoleHours,
} from "./team-delivery.js";

/** Horas base por entidad de dominio (MDD §3). */
export const HOURS_PER_ENTITY = 12;
/** Horas base por pantalla. */
export const HOURS_PER_SCREEN = 16;
/** Horas por endpoint fuera del conteo estándar. */
export const HOURS_PER_ENDPOINT = 4;
/** Tarifa única de respaldo (MXN/h) cuando no hay reparto de roles; referencia blended agencia 2026. */
export const RATE_MXN_PER_HOUR = 680;
/** Horas laborales estándar por mes (usado para convertir salario mensual ↔ tarifa por hora). */
export const STANDARD_HOURS_PER_MONTH = 160;
/** Buffer de incertidumbre si el semáforo no es VERDE. */
export const BUFFER_FACTOR_WHEN_NOT_VERDE = 1.25;

/** Multiplicadores por etiqueta TechnicalMetadata (producto). */
export const METADATA_MULTIPLIERS: Readonly<Record<string, number>> = {
  high_security: 1.25,
  external_api: 1.2,
  multi_tenant: 1.3,
  real_time: 1.15,
};

/** Horas fijas por etiqueta TechnicalMetadata (suma). */
export const METADATA_FIXED_HOURS: Readonly<Record<string, number>> = {
  cicd_pipeline: 8,
  advanced_monitoring: 10,
};

/** Tags reconocidos en MDD / TechnicalMetadata (para parsers de UI). */
export const KNOWN_METADATA_TAGS = [
  "high_security",
  "external_api",
  "multi_tenant",
  "real_time",
  "cicd_pipeline",
  "advanced_monitoring",
] as const;

export type KnownMetadataTag = (typeof KNOWN_METADATA_TAGS)[number];

/** Roles de entrega reconocidos por el estimador de coste y staffing. */
export const DELIVERY_ROLE_KEYS = [
  "architect",
  "techLead",
  "pm",
  "security",
  "back",
  "front",
  "ux",
  "qa",
  "devops",
] as const;

export type DeliveryRoleKey = (typeof DELIVERY_ROLE_KEYS)[number];

/**
 * Nómina interna / costo salarial bruto de mercado por hora (MXN/h, base 160h/mes, México 2026).
 * Usada para calcular `totalMxn` (nómina interna ponderada por rol).
 */
export const DEFAULT_PAYROLL_RATES_MXN_PER_ROLE: Readonly<Record<DeliveryRoleKey, number>> = {
  architect: 555,
  techLead: 453,
  pm: 344,
  security: 469,
  back: 306,
  front: 306,
  ux: 280,
  qa: 240,
  devops: 420,
};

/**
 * Tarifa de agencia / consultora por hora (MXN/h, México 2026, ~+90% vs. nómina bruta).
 * Usada para calcular `referenceSaleMxn` (precio de mercado / agencia ponderado por rol).
 */
export const DEFAULT_AGENCY_RATES_MXN_PER_ROLE: Readonly<Record<DeliveryRoleKey, number>> = {
  architect: 1055,
  techLead: 875,
  pm: 672,
  security: 906,
  back: 600,
  front: 600,
  ux: 540,
  qa: 465,
  devops: 810,
};

/**
 * Alias de compatibilidad: tarifas hora de nómina interna por rol (MXN/h).
 * Para tarifa de venta/agencia por rol ver {@link DEFAULT_AGENCY_RATES_MXN_PER_ROLE}.
 */
export const RATES_MXN_PER_ROLE: Readonly<Record<string, number>> = DEFAULT_PAYROLL_RATES_MXN_PER_ROLE;

export interface CostEstimationInput {
  entityCount: number;
  screenCount: number;
  extraEndpointCount: number;
  metadataTags: string[];
  infraFixedHours: number;
  status: Status;
  /** Override opcional de nómina interna (MXN/h por rol). */
  payrollRates?: Readonly<Record<string, number>>;
  /** Override opcional de tarifa agencia/mercado (MXN/h por rol). */
  agencyRates?: Readonly<Record<string, number>>;
}

export interface CostEstimationResult {
  totalHours: number;
  /** Nómina interna ponderada (Σ horas rol × tarifa nómina rol), post-buffer si aplica. */
  totalMxn: number;
  /** Referencia venta / agencia ponderada por rol (Σ horas rol × tarifa agencia rol). */
  referenceSaleMxn: number;
  teamStructure: TeamStructure;
  /** Horas asignadas por rol (suma ≈ totalHours). */
  rolesHours: Record<string, number>;
}

export function getDefaultTeamStructure(
  entityCount: number,
  screenCount: number,
  extraEndpointCount = 0,
  metadataTags: readonly string[] = [],
): TeamStructure {
  return buildDeliveryTeamStructure(entityCount, screenCount, extraEndpointCount, metadataTags);
}

/**
 * Estimación final (sin IA):
 * Base = Entidades×12 + Pantallas×16 + Endpoints extra×4.
 * Horas = Base × multiplicadores(TechnicalMetadata) + horas fijas(metadata) + infraFixedHours.
 * Si semáforo ≠ VERDE: Horas × buffer.
 * Nómina interna = Σ (horas_rol × tarifa_rol) con reparto {@link allocateDeliveryRoleHours}.
 * `referenceSaleMxn` = horas × {@link RATE_MXN_PER_HOUR} (referencia mercado / tarifa única).
 */
export function computeCostEstimation(input: CostEstimationInput): CostEstimationResult {
  const {
    entityCount,
    screenCount,
    extraEndpointCount,
    metadataTags,
    infraFixedHours,
    status,
    payrollRates,
    agencyRates,
  } = input;

  const baseHours =
    entityCount * HOURS_PER_ENTITY +
    screenCount * HOURS_PER_SCREEN +
    extraEndpointCount * HOURS_PER_ENDPOINT;

  let multiplier = 1;
  for (const tag of metadataTags) {
    const m = METADATA_MULTIPLIERS[tag];
    if (m != null) multiplier *= m;
  }

  let fixedHours = infraFixedHours;
  for (const tag of metadataTags) {
    const h = METADATA_FIXED_HOURS[tag];
    if (h != null) fixedHours += h;
  }

  let totalHours = baseHours * multiplier + fixedHours;
  if (status !== "VERDE") {
    totalHours *= BUFFER_FACTOR_WHEN_NOT_VERDE;
  }

  const teamStructure = getDefaultTeamStructure(
    entityCount,
    screenCount,
    extraEndpointCount,
    metadataTags,
  );
  const rolesHours = allocateDeliveryRoleHours(totalHours, teamStructure);
  const effectivePayrollRates = payrollRates
    ? { ...DEFAULT_PAYROLL_RATES_MXN_PER_ROLE, ...payrollRates }
    : DEFAULT_PAYROLL_RATES_MXN_PER_ROLE;
  const effectiveAgencyRates = agencyRates
    ? { ...DEFAULT_AGENCY_RATES_MXN_PER_ROLE, ...agencyRates }
    : DEFAULT_AGENCY_RATES_MXN_PER_ROLE;
  const payrollRaw = payrollMxnFromRoleHours(rolesHours, effectivePayrollRates);
  const agencyRaw =
    Object.keys(rolesHours).length > 0
      ? payrollMxnFromRoleHours(rolesHours, effectiveAgencyRates)
      : totalHours * RATE_MXN_PER_HOUR;
  const totalMxn = Math.round(payrollRaw * 100) / 100;
  const referenceSaleMxn = Math.round(agencyRaw * 100) / 100;

  return {
    totalHours: Math.round(totalHours * 100) / 100,
    totalMxn,
    referenceSaleMxn,
    teamStructure,
    rolesHours,
  };
}
