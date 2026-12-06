/**
 * @module system-spec/merge-locked-spec
 * Fusión «bloqueada» de la migración V1 → V2: la semilla determinista (entidades, endpoints,
 * services, stack) es inmutable; del resultado del LLM solo se aceptan scope, screens,
 * invariants, security, infra y technicalMetadata, descartando referencias huérfanas.
 */
import { z } from "zod";
import {
  systemSpecGraphSchema,
  type RbacAction,
  type SystemSpecGraph,
  type SystemSpecRbacRule,
} from "./system-spec-graph.schema.js";

/** Subconjunto del SystemSpecGraph que puede aportar la llamada LLM de migración. */
export const specLiftSchema = systemSpecGraphSchema.pick({
  scope: true,
  screens: true,
  invariants: true,
  security: true,
  infra: true,
  technicalMetadata: true,
  distribution: true,
});
export type SpecLift = z.infer<typeof specLiftSchema>;

/** Campos de la semilla que el lift nunca puede modificar. */
const LOCKED_KEYS = ["entities", "endpoints", "services", "stack"] as const;

/** Tipos de referencia descartada o ajuste aplicado por la fusión. */
export type DroppedRefKind =
  | "screen.entity"
  | "invariant.entity"
  | "rbac.resource"
  | "locked_field_ignored"
  | "rbac.role_derived";

/** Aviso de la fusión (descarte de referencia huérfana o campo congelado ignorado). */
export interface DroppedRef {
  kind: DroppedRefKind;
  /** Identificador del elemento afectado (pantalla, invariante, regla RBAC, campo). */
  owner: string;
  /** Referencia o valor concernido. */
  ref: string;
  message: string;
}

/** Resultado de `mergeLockedSpec`. */
export interface MergeLockedSpecResult {
  spec: SystemSpecGraph;
  droppedRefs: DroppedRef[];
}

/** Serialización estable (claves ordenadas) para comparar estructuras JSON. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function actionForMethod(method: string): RbacAction {
  switch (method) {
    case "POST":
      return "create";
    case "PUT":
    case "PATCH":
      return "update";
    case "DELETE":
      return "delete";
    default:
      return "read";
  }
}

/**
 * Fusiona la semilla determinista con el aporte del LLM.
 * - Entidades, endpoints, services y stack salen siempre de `seed`; si `lift` trae alguno
 *   distinto, se ignora y se reporta como `locked_field_ignored`.
 * - Referencias a entidades inexistentes en pantallas/invariantes se eliminan (el elemento
 *   se conserva) y las reglas RBAC cuyo recurso no existe se descartan; todo se reporta.
 * - Si la matriz RBAC resultante no está vacía y algún endpoint exige un rol no declarado,
 *   se deriva una regla mínima del endpoint (método → acción) para no violar la integridad.
 * No muta `seed` ni `lift`.
 */
export function mergeLockedSpec(seed: SystemSpecGraph, lift: unknown): MergeLockedSpecResult {
  const droppedRefs: DroppedRef[] = [];
  const raw = lift && typeof lift === "object" ? (lift as Record<string, unknown>) : {};

  for (const key of LOCKED_KEYS) {
    if (raw[key] === undefined) continue;
    // La semilla ya pasó por zod (con defaults); se parsea también lo propuesto para no marcar como cambio
    // lo que solo difiere por defaults omitidos. Si no cumple el esquema, es una propuesta distinta.
    const parsedRaw = systemSpecGraphSchema.shape[key].safeParse(raw[key]);
    const proposed = parsedRaw.success ? parsedRaw.data : raw[key];
    if (stableStringify(proposed) !== stableStringify(seed[key])) {
      droppedRefs.push({
        kind: "locked_field_ignored",
        owner: key,
        ref: key,
        message: `El LLM propuso cambios en «${key}», congelado por la siembra determinista; se ignoran.`,
      });
    }
  }

  const parsed = specLiftSchema.partial().parse(raw);
  const spec: SystemSpecGraph = structuredClone({
    ...seed,
    ...(parsed.scope ? { scope: parsed.scope } : {}),
    ...(parsed.screens ? { screens: parsed.screens } : {}),
    ...(parsed.invariants ? { invariants: parsed.invariants } : {}),
    ...(parsed.security ? { security: parsed.security } : {}),
    ...(parsed.infra ? { infra: parsed.infra } : {}),
    ...(parsed.technicalMetadata ? { technicalMetadata: parsed.technicalMetadata } : {}),
    ...(seed.distribution ? { distribution: seed.distribution } : parsed.distribution ? { distribution: parsed.distribution } : {}),
  });

  const entityNames = new Set(seed.entities.map((e) => e.name.toLowerCase()));
  const resourceNames = new Set<string>([
    ...entityNames,
    ...seed.entities.flatMap((e) => (e.tableName ? [e.tableName.toLowerCase()] : [])),
    ...seed.services.map((s) => s.name.toLowerCase()),
  ]);
  const endpointPaths = seed.endpoints.map((e) => e.path.toLowerCase());

  for (const scr of spec.screens) {
    scr.entities = scr.entities.filter((ent) => {
      if (entityNames.has(ent.toLowerCase())) return true;
      droppedRefs.push({
        kind: "screen.entity",
        owner: scr.id,
        ref: ent,
        message: `Pantalla «${scr.id}»: se descarta la referencia a la entidad inexistente «${ent}».`,
      });
      return false;
    });
  }

  for (const inv of spec.invariants) {
    inv.entities = inv.entities.filter((ent) => {
      if (entityNames.has(ent.toLowerCase())) return true;
      droppedRefs.push({
        kind: "invariant.entity",
        owner: inv.id,
        ref: ent,
        message: `Invariante «${inv.id}»: se descarta la referencia a la entidad inexistente «${ent}».`,
      });
      return false;
    });
  }

  const resourceExists = (resource: string): boolean => {
    const r = resource.toLowerCase();
    if (r === "*" || resourceNames.has(r)) return true;
    return r.startsWith("/") && endpointPaths.some((p) => p === r || p.startsWith(r));
  };
  const rbac: SystemSpecRbacRule[] = spec.security.rbacMatrix.filter((rule) => {
    if (resourceExists(rule.resource)) return true;
    droppedRefs.push({
      kind: "rbac.resource",
      owner: `${rule.role}:${rule.resource}`,
      ref: rule.resource,
      message: `RBAC «${rule.role}»: se descarta la regla sobre el recurso inexistente «${rule.resource}».`,
    });
    return false;
  });

  if (rbac.length > 0) {
    const declaredRoles = new Set(rbac.map((r) => r.role.toLowerCase()));
    for (const ep of seed.endpoints) {
      for (const role of ep.rolesAllowed) {
        if (declaredRoles.has(role.toLowerCase())) continue;
        declaredRoles.add(role.toLowerCase());
        const resource = ep.targetEntity ?? ep.path;
        rbac.push({ role, resource, actions: [actionForMethod(ep.method)] });
        droppedRefs.push({
          kind: "rbac.role_derived",
          owner: role,
          ref: resource,
          message: `El rol «${role}» exigido por [${ep.method} ${ep.path}] no estaba en la matriz RBAC; se derivó una regla mínima del endpoint.`,
        });
      }
    }
  }
  spec.security.rbacMatrix = rbac;

  return { spec, droppedRefs };
}
