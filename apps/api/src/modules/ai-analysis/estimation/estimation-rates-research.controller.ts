/**
 * @fileoverview Endpoint REST super_admin para disparar investigación real con IA
 * (Tavily + LLM) y obtener una propuesta HITL de tarifas de estimación.
 */
import { Body, Controller, Post } from "@nestjs/common";
import type { EstimationRatesResearchRequest } from "@theforge/shared-types";
import { requireSuperAdmin } from "../../../common/guards/role.helpers.js";
import { getRequestUserId } from "../../../common/request-user.store.js";
import { EstimationRatesResearchService } from "./estimation-rates-research.service.js";

@Controller("admin/system-config/estimation-rates")
export class EstimationRatesResearchController {
  constructor(private readonly research: EstimationRatesResearchService) {}

  @Post("research")
  researchRates(@Body() body: EstimationRatesResearchRequest) {
    requireSuperAdmin();
    const userId = getRequestUserId();
    return this.research.researchAndPropose(userId, body);
  }
}
