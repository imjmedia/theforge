/**
 * @fileoverview Controller REST de configuración del sistema. Solo super_admin.
 * Endpoints: {@link GET /admin/system-config} (snapshot) y {@link PATCH /admin/system-config} (actualizar llaves).
 */
import { Body, Controller, Delete, Get, Param, Patch, Put } from "@nestjs/common";
import type { SaveEstimationRatesInput } from "@theforge/shared-types";
import { requireSuperAdmin } from "../../common/guards/role.helpers.js";
import {
  SystemConfigService,
  type PatchSystemConfigDto,
} from "./system-config.service.js";
import { EstimationRatesService } from "./estimation-rates.service.js";

@Controller("admin/system-config")
export class SystemConfigController {
  constructor(
    private readonly systemConfig: SystemConfigService,
    private readonly estimationRates: EstimationRatesService,
  ) {}

  @Get()
  getSnapshot() {
    requireSuperAdmin();
    return this.systemConfig.getSnapshot();
  }

  @Get("reveal/:key")
  revealSecret(@Param("key") key: string) {
    requireSuperAdmin();
    return this.systemConfig.revealSecret(decodeURIComponent(key));
  }

  @Patch()
  patch(@Body() body: PatchSystemConfigDto) {
    requireSuperAdmin();
    return this.systemConfig.patchSettings(body);
  }

  @Get("estimation-rates")
  getEstimationRates() {
    requireSuperAdmin();
    return this.estimationRates.getSnapshot();
  }

  @Put("estimation-rates")
  saveEstimationRates(@Body() body: SaveEstimationRatesInput) {
    requireSuperAdmin();
    return this.estimationRates.saveRates(body);
  }

  @Delete("estimation-rates")
  resetEstimationRates() {
    requireSuperAdmin();
    return this.estimationRates.resetToDefaults();
  }
}
