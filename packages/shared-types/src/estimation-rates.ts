/**
 * @fileoverview Contratos compartidos para las tablas de tarifas de estimación
 * (nómina interna y tarifa agencia por rol) y su recalibración asistida por IA.
 */
import { z } from "zod";

export const ESTIMATION_ROLE_KEYS = [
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

export type EstimationRoleKey = (typeof ESTIMATION_ROLE_KEYS)[number];

export const estimationRoleRateMapSchema = z.object({
  architect: z.number().positive().max(100_000),
  techLead: z.number().positive().max(100_000),
  pm: z.number().positive().max(100_000),
  security: z.number().positive().max(100_000),
  back: z.number().positive().max(100_000),
  front: z.number().positive().max(100_000),
  ux: z.number().positive().max(100_000),
  qa: z.number().positive().max(100_000),
  devops: z.number().positive().max(100_000),
});

export type EstimationRoleRateMap = z.infer<typeof estimationRoleRateMapSchema>;

export const estimationRateSourceSchema = z.object({
  title: z.string().min(1).max(240),
  url: z.string().url().max(1000),
  snippet: z.string().max(500).optional(),
});

export type EstimationRateSource = z.infer<typeof estimationRateSourceSchema>;

export const estimationRatesOriginSchema = z.enum(["default", "manual", "ai_calibrated"]);
export type EstimationRatesOrigin = z.infer<typeof estimationRatesOriginSchema>;

export const estimationRatesConfigSchema = z.object({
  payrollRates: estimationRoleRateMapSchema,
  agencyRates: estimationRoleRateMapSchema,
  currency: z.string().min(3).max(8).default("MXN"),
  region: z.string().min(2).max(120).default("México"),
  year: z.number().int().min(2020).max(2100).default(2026),
  hoursPerMonth: z.number().int().min(80).max(240).default(160),
  origin: estimationRatesOriginSchema.default("default"),
  updatedAt: z.string().optional(),
  notes: z.string().max(2000).optional(),
  sources: z.array(estimationRateSourceSchema).max(20).optional(),
});

export type EstimationRatesConfig = z.infer<typeof estimationRatesConfigSchema>;

export const estimationRatesSnapshotSchema = z.object({
  current: estimationRatesConfigSchema,
  defaults: estimationRatesConfigSchema,
});

export type EstimationRatesSnapshot = z.infer<typeof estimationRatesSnapshotSchema>;

export const saveEstimationRatesInputSchema = z.object({
  payrollRates: estimationRoleRateMapSchema,
  agencyRates: estimationRoleRateMapSchema,
  currency: z.string().min(3).max(8).optional(),
  region: z.string().min(2).max(120).optional(),
  year: z.number().int().min(2020).max(2100).optional(),
  hoursPerMonth: z.number().int().min(80).max(240).optional(),
  origin: estimationRatesOriginSchema.optional(),
  notes: z.string().max(2000).optional(),
  sources: z.array(estimationRateSourceSchema).max(20).optional(),
});

export type SaveEstimationRatesInput = z.infer<typeof saveEstimationRatesInputSchema>;

export const estimationRatesResearchRequestSchema = z.object({
  region: z.string().min(2).max(120).optional(),
  year: z.number().int().min(2020).max(2100).optional(),
  currency: z.string().min(3).max(8).optional(),
  hoursPerMonth: z.number().int().min(80).max(240).optional(),
  contextNotes: z.string().max(1000).optional(),
});

export type EstimationRatesResearchRequest = z.infer<typeof estimationRatesResearchRequestSchema>;

export const estimationRatesResearchProposalSchema = z.object({
  payrollRates: estimationRoleRateMapSchema,
  agencyRates: estimationRoleRateMapSchema,
  roleRationales: z.record(z.string(), z.string()),
  sources: z.array(estimationRateSourceSchema),
  usedWebSearch: z.boolean(),
  summary: z.string(),
  region: z.string(),
  year: z.number().int(),
  currency: z.string(),
  hoursPerMonth: z.number().int(),
  researchedAt: z.string(),
});

export type EstimationRatesResearchProposal = z.infer<typeof estimationRatesResearchProposalSchema>;
