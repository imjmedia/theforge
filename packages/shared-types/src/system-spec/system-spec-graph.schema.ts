import { z } from "zod";
import {
  pagEndpointSchema,
  pagEntitySchema,
  pagServiceSchema,
  pagStackSchema,
  validateProjectArchitectureGraph,
  type ProjectArchitectureGraph,
} from "../project-architecture-graph.js";
import { editionIdSchema, systemSpecDistributionSchema } from "./distribution.schema.js";
import {
  projectSystemSpecForEdition,
  validateDistributionStratification,
} from "./distribution.js";

/**
 * ═══════════════════════════════════════════════════════════
 * SystemSpecGraph (The Forge v2) — SSOT Tipado Anti-Alucinación
 * ═══════════════════════════════════════════════════════════
 * Extiende el Project Architecture Graph (PAG) con alcance IN/OUT,
 * versiones exactas de stack, invariantes de negocio, matriz RBAC,
 * pantallas, infraestructura ejecutable y ADRs.
 */

export const technicalMetadataTagSchema = z.enum([
  "high_security",
  "external_api",
  "multi_tenant",
  "real_time",
  "cicd_pipeline",
  "advanced_monitoring",
]);
export type TechnicalMetadataTag = z.infer<typeof technicalMetadataTagSchema>;

export const systemSpecActorSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(""),
  edition: editionIdSchema.optional(),
});
export type SystemSpecActor = z.infer<typeof systemSpecActorSchema>;

export const systemSpecScopeSchema = z.object({
  inScope: z.array(z.string().min(1)).default([]),
  outOfScope: z.array(z.string().min(1)).default([]),
  actors: z.array(systemSpecActorSchema).default([]),
});
export type SystemSpecScope = z.infer<typeof systemSpecScopeSchema>;

export const systemSpecPackagePinSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  purpose: z.string().optional(),
  edition: editionIdSchema.optional(),
});
export type SystemSpecPackagePin = z.infer<typeof systemSpecPackagePinSchema>;

export const systemSpecStackSchema = pagStackSchema.extend({
  packageManager: z.enum(["pnpm", "npm", "yarn"]).default("pnpm"),
  packages: z.array(systemSpecPackagePinSchema).default([]),
});
export type SystemSpecStack = z.infer<typeof systemSpecStackSchema>;

export const systemSpecScreenSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  route: z.string().min(1),
  authRequired: z.boolean().default(true),
  entities: z.array(z.string().min(1)).default([]),
  description: z.string().optional(),
  edition: editionIdSchema.optional(),
});
export type SystemSpecScreen = z.infer<typeof systemSpecScreenSchema>;

export const systemSpecInvariantSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  rule: z.string().min(1),
  entities: z.array(z.string().min(1)).default([]),
  gherkin: z.string().optional(),
  edition: editionIdSchema.optional(),
});
export type SystemSpecInvariant = z.infer<typeof systemSpecInvariantSchema>;

export const rbacActionSchema = z.enum(["create", "read", "update", "delete", "manage"]);
export type RbacAction = z.infer<typeof rbacActionSchema>;

export const systemSpecRbacRuleSchema = z.object({
  role: z.string().min(1),
  resource: z.string().min(1),
  actions: z.array(rbacActionSchema).min(1),
  edition: editionIdSchema.optional(),
});
export type SystemSpecRbacRule = z.infer<typeof systemSpecRbacRuleSchema>;

export const systemSpecSecuritySchema = z.object({
  authStrategy: z.string().default("JWT Bearer"),
  rbacMatrix: z.array(systemSpecRbacRuleSchema).default([]),
  rateLimiting: z.string().optional(),
  sensitiveDataNotes: z.array(z.string()).default([]),
});
export type SystemSpecSecurity = z.infer<typeof systemSpecSecuritySchema>;

/** Clave de variable de entorno (.env / compose `environment`). */
export const ENV_KEY_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Nombre de servicio docker-compose. */
export const INFRA_SERVICE_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
/** Imagen de contenedor: sin espacios ni saltos de línea ni caracteres de control. */
export const INFRA_IMAGE_REGEX = /^[A-Za-z0-9_.\-/:@]+$/;

export const systemSpecEnvVarSchema = z.object({
  name: z.string().regex(ENV_KEY_REGEX, "Nombre de variable de entorno inválido (^[A-Za-z_][A-Za-z0-9_]*$)"),
  required: z.boolean().default(true),
  example: z.string().default(""),
  description: z.string().optional(),
  edition: editionIdSchema.optional(),
});
export type SystemSpecEnvVar = z.infer<typeof systemSpecEnvVarSchema>;

export const systemSpecInfraServiceSchema = z.object({
  name: z.string().regex(INFRA_SERVICE_NAME_REGEX, "Nombre de servicio inválido (^[a-zA-Z0-9][a-zA-Z0-9_.-]*$)"),
  image: z.string().regex(INFRA_IMAGE_REGEX, "Imagen inválida (sin espacios ni saltos de línea)"),
  ports: z.array(z.string()).default([]),
  env: z.record(z.string().regex(ENV_KEY_REGEX, "Clave de env inválida (^[A-Za-z_][A-Za-z0-9_]*$)"), z.string()).default({}),
  edition: editionIdSchema.optional(),
});
export type SystemSpecInfraService = z.infer<typeof systemSpecInfraServiceSchema>;

export const systemSpecInfraSchema = z.object({
  envVars: z.array(systemSpecEnvVarSchema).default([]),
  services: z.array(systemSpecInfraServiceSchema).default([]),
  deploymentTarget: z.string().optional(),
  healthCheckPath: z.string().default("/health"),
});
export type SystemSpecInfra = z.infer<typeof systemSpecInfraSchema>;

export const systemSpecAdrSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  decision: z.string().min(1),
  rationale: z.string().min(1),
  edition: editionIdSchema.optional(),
});
export type SystemSpecAdr = z.infer<typeof systemSpecAdrSchema>;

export const systemSpecGraphSchema = z.object({
  version: z.literal("2.0.0").default("2.0.0"),
  projectName: z.string().min(1),
  summary: z.string().default(""),
  scope: systemSpecScopeSchema.default({}),
  stack: systemSpecStackSchema.default({}),
  technicalMetadata: z.array(technicalMetadataTagSchema).default([]),
  entities: z.array(pagEntitySchema).default([]),
  endpoints: z.array(pagEndpointSchema).default([]),
  services: z.array(pagServiceSchema).default([]),
  screens: z.array(systemSpecScreenSchema).default([]),
  invariants: z.array(systemSpecInvariantSchema).default([]),
  security: systemSpecSecuritySchema.default({}),
  infra: systemSpecInfraSchema.default({}),
  adrs: z.array(systemSpecAdrSchema).default([]),
  distribution: systemSpecDistributionSchema.optional(),
});
export type SystemSpecGraph = z.infer<typeof systemSpecGraphSchema>;

/** Proyección lossless desde `SystemSpecGraph` hacia `ProjectArchitectureGraph` (PAG). */
export function systemSpecGraphToPag(spec: SystemSpecGraph): ProjectArchitectureGraph {
  return {
    version: "1.0.0",
    projectName: spec.projectName,
    description: spec.summary || undefined,
    stack: {
      runtime: spec.stack.runtime,
      backendFramework: spec.stack.backendFramework,
      frontendFramework: spec.stack.frontendFramework,
      database: spec.stack.database,
      orm: spec.stack.orm,
      ...(spec.stack.cache ? { cache: spec.stack.cache } : {}),
      ...(spec.stack.queue ? { queue: spec.stack.queue } : {}),
    },
    entities: spec.entities,
    endpoints: spec.endpoints,
    services: spec.services,
  };
}

/**
 * Validador determinista de integridad referencial y completitud básica de `SystemSpecGraph`.
 */
export function validateSystemSpecGraph(
  spec: SystemSpecGraph,
  opts?: { skipEditionProjectionCheck?: boolean },
): {
  ok: boolean;
  errors: string[];
  warnings: string[];
} {
  const pagValidation = validateProjectArchitectureGraph(systemSpecGraphToPag(spec));
  const errors = [...pagValidation.errors];
  const warnings: string[] = [];

  const entityNames = new Set(spec.entities.map((e) => e.name.toLowerCase()));

  for (const inv of spec.invariants) {
    for (const ent of inv.entities ?? []) {
      if (!entityNames.has(ent.toLowerCase())) {
        errors.push(
          `Invariante "${inv.id}" (${inv.title}) referencia entidad inexistente "${ent}".`,
        );
      }
    }
  }

  for (const scr of spec.screens) {
    for (const ent of scr.entities ?? []) {
      if (!entityNames.has(ent.toLowerCase())) {
        errors.push(
          `Pantalla "${scr.id}" (${scr.name}) referencia entidad inexistente "${ent}".`,
        );
      }
    }
  }

  if (spec.security.rbacMatrix.length > 0) {
    const declaredRoles = new Set(spec.security.rbacMatrix.map((r) => r.role.toLowerCase()));
    for (const ep of spec.endpoints) {
      for (const role of ep.rolesAllowed) {
        if (!declaredRoles.has(role.toLowerCase())) {
          errors.push(
            `Endpoint [${ep.method} ${ep.path}] exige rol "${role}" no declarado en security.rbacMatrix.`,
          );
        }
      }
    }
  }

  if (spec.scope.outOfScope.length === 0) {
    warnings.push("scope.outOfScope está vacío: declara explícitamente qué queda fuera del MVP.");
  }
  if (spec.invariants.length === 0) {
    warnings.push("invariants está vacío: define reglas de negocio verificables para reducir alucinaciones.");
  }

  if (spec.distribution?.enabled && !opts?.skipEditionProjectionCheck) {
    const strat = validateDistributionStratification(spec);
    errors.push(...strat.errors);
    warnings.push(...strat.warnings);

    // I5: garantizar que cada edición declarada compila con integridad referencial válida
    if (strat.ok) {
      for (const ed of spec.distribution.editions) {
        const projected = projectSystemSpecForEdition(spec, ed.id, { mode: "cumulative" });
        const sub = validateSystemSpecGraph(projected.spec, { skipEditionProjectionCheck: true });
        for (const subErr of sub.errors) {
          errors.push(`[Edición "${ed.id}"] ${subErr}`);
        }
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}
