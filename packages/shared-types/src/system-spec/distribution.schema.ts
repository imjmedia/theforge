import { z } from "zod";

/**
 * ═══════════════════════════════════════════════════════════
 * Distribución y Compilación Condicional por Ediciones (SPLE)
 * ═══════════════════════════════════════════════════════════
 * Contratos opt-in sobre `SystemSpecGraph`: cuando `distribution` no existe o
 * `enabled === false`, el grafo se compila sin cambios (0 impacto en productos
 * de edición única).
 */

/** Slug canónico de edición: kebab-case en minúsculas (p. ej. `oss-core`, `commercial`). */
export const EDITION_ID_REGEX = /^[a-z][a-z0-9-]{0,39}$/;

export const editionIdSchema = z
  .string()
  .regex(EDITION_ID_REGEX, "ID de edición inválido (kebab-case minúscula, ej. oss-core)");
export type EditionId = z.infer<typeof editionIdSchema>;

export const compilationModeSchema = z.enum(["cumulative", "delta"]);
export type CompilationMode = z.infer<typeof compilationModeSchema>;

export const distributionPresetSchema = z.enum(["open-core", "freemium", "custom"]);
export type DistributionPreset = z.infer<typeof distributionPresetSchema>;

export const systemSpecEditionSchema = z.object({
  id: editionIdSchema,
  name: z.string().min(1),
  license: z.string().min(1).default("Proprietary"),
  /** Ediciones padre cuyos nodos hereda esta edición (ej. `commercial` extiende `["oss-core"]`). */
  extends: z.array(editionIdSchema).default([]),
  description: z.string().optional(),
  /** Criterios de alcance (qué capacidades/módulos entran en esta edición) definidos desde Paso 0. */
  scopeCriteria: z.string().optional(),
  /** Sugerencia de repositorio destino (ej. `org/app-core`, `org/app-enterprise`). */
  repoHint: z.string().optional(),
});
export type SystemSpecEdition = z.infer<typeof systemSpecEditionSchema>;

export const extensionPointKindSchema = z.enum([
  "port_interface",
  "plugin_hook",
  "event_topic",
  "middleware",
  "ui_slot",
]);
export type ExtensionPointKind = z.infer<typeof extensionPointKindSchema>;

export const systemSpecExtensionPointSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Módulo/servicio base que expone el punto de extensión (debe existir en `spec.services`). */
  hostService: z.string().min(1),
  kind: extensionPointKindSchema.default("port_interface"),
  /** Contrato breve que implementan las extensiones (sin exponer detalles propietarios). */
  contract: z.string().min(1),
  /** Ediciones que implementan/consumen este punto de extensión. */
  allowedEditions: z.array(editionIdSchema).default([]),
});
export type SystemSpecExtensionPoint = z.infer<typeof systemSpecExtensionPointSchema>;

export const systemSpecDistributionSchema = z.object({
  enabled: z.boolean().default(false),
  /** Edición por defecto aplicada a nodos sin `edition` explícita (normalmente la edición base). */
  defaultEdition: editionIdSchema,
  editions: z.array(systemSpecEditionSchema).min(1),
  extensionPoints: z.array(systemSpecExtensionPointSchema).default([]),
});
export type SystemSpecDistribution = z.infer<typeof systemSpecDistributionSchema>;

const editionAssignmentMapSchema = z.record(z.string().min(1), editionIdSchema.nullable());

/**
 * Parche tipado para reasignar la edición de nodos/campos individuales en
 * `PATCH /projects/:id/spec-engine/distribution` sin enviar el grafo completo.
 * Un valor `null` elimina la etiqueta explícita (vuelve a heredar `defaultEdition`).
 */
export const nodeEditionPatchSchema = z.object({
  entities: editionAssignmentMapSchema.optional(),
  /** Clave `"EntityName.fieldName"`. */
  entityFields: editionAssignmentMapSchema.optional(),
  /** Clave `"METHOD /ruta"` (ej. `"POST /api/v1/billing/checkout"`). */
  endpoints: editionAssignmentMapSchema.optional(),
  services: editionAssignmentMapSchema.optional(),
  screens: editionAssignmentMapSchema.optional(),
  invariants: editionAssignmentMapSchema.optional(),
  /** Clave `"role:resource"`. */
  rbacRules: editionAssignmentMapSchema.optional(),
  envVars: editionAssignmentMapSchema.optional(),
  infraServices: editionAssignmentMapSchema.optional(),
  packages: editionAssignmentMapSchema.optional(),
  adrs: editionAssignmentMapSchema.optional(),
  actors: editionAssignmentMapSchema.optional(),
});
export type NodeEditionPatch = z.infer<typeof nodeEditionPatchSchema>;

export const updateSpecDistributionBodySchema = z.object({
  /** Timestamp ISO de `Stage.updatedAt` para control optimista (CAS). */
  expectedUpdatedAt: z.string().min(1).optional(),
  /** Configuración de distribución (o `null` para eliminarla por completo). */
  distribution: systemSpecDistributionSchema.nullable().optional(),
  /** Reasignaciones puntuales de `edition` por nodo/campo. */
  nodeEditions: nodeEditionPatchSchema.optional(),
});
export type UpdateSpecDistributionBody = z.infer<typeof updateSpecDistributionBodySchema>;

export const suggestSpecDistributionBodySchema = z.object({
  preset: distributionPresetSchema.optional(),
  instructions: z.string().max(2000).optional(),
});
export type SuggestSpecDistributionBody = z.infer<typeof suggestSpecDistributionBodySchema>;
