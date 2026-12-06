import { Injectable } from "@nestjs/common";
import type { TeamStructure } from "@theforge/shared-types";
import {
  computeCostEstimation,
  getDefaultTeamStructure as getDefaultTeamStructureCore,
  type CostEstimationInput,
} from "@theforge/business-rules";
import { EstimationRatesService } from "../system-config/estimation-rates.service.js";

export { parseInfraFixedHours } from "@theforge/business-rules";

export type EstimationInput = CostEstimationInput;

export interface EstimationResult {
  totalHours: number;
  totalMxn: number;
  referenceSaleMxn: number;
  teamStructure: TeamStructure;
  rolesHours: Record<string, number>;
}

@Injectable()
export class CostCalculatorService {
  constructor(
    private readonly estimationRates?: EstimationRatesService,
  ) {}

  /**
   * Estimación final (reglas en `@theforge/business-rules`).
   * Base = Entidades×12 + Pantallas×16 + Endpoints extra×4;
   * multiplicadores TechnicalMetadata; buffer si semáforo ≠ VERDE;
   * `totalMxn` = nómina interna ponderada (horas por rol × tarifa nómina rol);
   * `referenceSaleMxn` = tarifa agencia ponderada por rol.
   */
  calculate(input: EstimationInput): EstimationResult {
    const cached = this.estimationRates?.getCachedRates();
    return computeCostEstimation({
      ...input,
      payrollRates: input.payrollRates ?? cached?.payrollRates,
      agencyRates: input.agencyRates ?? cached?.agencyRates,
    });
  }

  getDefaultTeamStructure(
    entityCount: number,
    screenCount: number,
    extraEndpointCount = 0,
    metadataTags: readonly string[] = [],
  ): TeamStructure {
    return getDefaultTeamStructureCore(entityCount, screenCount, extraEndpointCount, metadataTags);
  }
}
