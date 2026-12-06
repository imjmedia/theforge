import type { PagField } from "../project-architecture-graph.js";
import {
  systemSpecDistributionSchema,
  type CompilationMode,
  type DistributionPreset,
  type NodeEditionPatch,
  type SystemSpecDistribution,
  type SystemSpecEdition,
} from "./distribution.schema.js";
import type { SystemSpecGraph } from "./system-spec-graph.schema.js";

/**
 * ═══════════════════════════════════════════════════════════
 * Núcleo SPLE puro — Proyección por Ediciones y Estratificación
 * ═══════════════════════════════════════════════════════════
 * Funciones 100 % deterministas (0 I/O, 0 LLM):
 * - Cierre transitivo acíclico de `extends`
 * - Validador de estratificación estricta (prohíbe fugas `base → superior`)
 * - Proyector `cumulative` y `delta` sin mutar el grafo maestro
 * - Aplicación inmutable de `NodeEditionPatch`
 */

export class DistributionNotEnabledError extends Error {
  readonly code = "DISTRIBUTION_NOT_ENABLED" as const;
  constructor(message = "La compilación por ediciones no está habilitada en este SystemSpecGraph.") {
    super(message);
    this.name = "DistributionNotEnabledError";
  }
}

export class UnknownEditionError extends Error {
  readonly code = "INVALID_EDITION" as const;
  readonly editionId: string;
  readonly availableEditions: string[];
  constructor(editionId: string, availableEditions: string[]) {
    super(
      `Edición desconocida "${editionId}". Ediciones disponibles: ${availableEditions.join(", ") || "(ninguna)"}.`,
    );
    this.name = "UnknownEditionError";
    this.editionId = editionId;
    this.availableEditions = availableEditions;
  }
}

export class EditionCycleError extends Error {
  readonly code = "EDITION_CYCLE" as const;
  readonly cycle: string[];
  constructor(cycle: string[]) {
    super(`Ciclo detectado en la jerarquía de ediciones (extends): ${cycle.join(" -> ")}.`);
    this.name = "EditionCycleError";
    this.cycle = cycle;
  }
}

export const DISTRIBUTION_PRESETS: Record<DistributionPreset, SystemSpecDistribution> = {
  "open-core": {
    enabled: true,
    defaultEdition: "oss-core",
    editions: [
      {
        id: "oss-core",
        name: "Open Source Core",
        license: "Apache-2.0",
        extends: [],
        description: "Núcleo abierto funcional y autocontenido.",
        scopeCriteria: "Autenticación base, entidades y flujos principales del dominio, API REST/CLI y despliegue self-hosted.",
      },
      {
        id: "commercial",
        name: "Commercial Edition",
        license: "Proprietary",
        extends: ["oss-core"],
        description: "Capacidades avanzadas y operación empresarial sobre el núcleo abierto.",
        scopeCriteria: "SSO/SAML, multi-tenant avanzado, RBAC granular, auditoría forense, facturación/billing, analítica y conectores enterprise.",
      },
    ],
    extensionPoints: [],
  },
  freemium: {
    enabled: true,
    defaultEdition: "free",
    editions: [
      {
        id: "free",
        name: "Free",
        license: "Proprietary",
        extends: [],
        description: "Plan base gratuito.",
      },
      {
        id: "pro",
        name: "Pro",
        license: "Proprietary",
        extends: ["free"],
        description: "Capacidades profesionales.",
      },
      {
        id: "enterprise",
        name: "Enterprise",
        license: "Proprietary",
        extends: ["pro"],
        description: "Operación empresarial, SSO, auditoría avanzada y SLA.",
      },
    ],
    extensionPoints: [],
  },
  custom: {
    enabled: true,
    defaultEdition: "core",
    editions: [
      {
        id: "core",
        name: "Core",
        license: "Proprietary",
        extends: [],
        description: "Edición base.",
      },
    ],
    extensionPoints: [],
  },
};

/** Devuelve una copia profunda de un preset de distribución listo para editar. */
export function createDistributionFromPreset(preset: DistributionPreset): SystemSpecDistribution {
  return structuredClone(DISTRIBUTION_PRESETS[preset]);
}

/** Devuelve la edición efectiva de un nodo (si no declara `edition`, hereda `defaultEdition`). */
export function effectiveNodeEdition(
  node: { edition?: string },
  distribution: SystemSpecDistribution,
): string {
  return node.edition ?? distribution.defaultEdition;
}

/**
 * Resuelve el cierre transitivo ordenado de una edición (`extends` de base hacia derivada).
 * Falla cerrado si `editionId` no existe o hay un ciclo en `extends`.
 */
export function resolveEditionClosure(
  distribution: SystemSpecDistribution,
  editionId: string,
): string[] {
  const byId = new Map<string, SystemSpecEdition>();
  for (const ed of distribution.editions) {
    byId.set(ed.id, ed);
  }
  if (!byId.has(editionId)) {
    throw new UnknownEditionError(
      editionId,
      distribution.editions.map((e) => e.id),
    );
  }

  const ordered: string[] = [];
  const visited = new Set<string>();
  const stack: string[] = [];
  const stackSet = new Set<string>();

  const visit = (id: string) => {
    if (visited.has(id)) return;
    if (stackSet.has(id)) {
      const cycleStart = stack.indexOf(id);
      throw new EditionCycleError([...stack.slice(cycleStart), id]);
    }
    const ed = byId.get(id);
    if (!ed) {
      throw new UnknownEditionError(
        id,
        distribution.editions.map((e) => e.id),
      );
    }
    stack.push(id);
    stackSet.add(id);
    for (const parentId of ed.extends) {
      visit(parentId);
    }
    stack.pop();
    stackSet.delete(id);
    visited.add(id);
    ordered.push(id);
  };

  visit(editionId);
  return ordered;
}

export interface DistributionStratificationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Valida determinísticamente la jerarquía de ediciones (DAG) y la estratificación estricta
 * de dependencias (prohíbe cualquier dependencia `base → superior` y valida campos parciales).
 */
export function validateDistributionStratification(
  spec: SystemSpecGraph,
): DistributionStratificationResult {
  const dist = spec.distribution;
  if (!dist || !dist.enabled) {
    return { ok: true, errors: [], warnings: [] };
  }

  const errors: string[] = [];
  const warnings: string[] = [];

  const editionById = new Map<string, SystemSpecEdition>();
  for (const ed of dist.editions) {
    if (editionById.has(ed.id)) {
      errors.push(`Distribución: ID de edición duplicado "${ed.id}".`);
    } else {
      editionById.set(ed.id, ed);
    }
  }

  if (!editionById.has(dist.defaultEdition)) {
    errors.push(
      `Distribución: defaultEdition "${dist.defaultEdition}" no existe en distribution.editions.`,
    );
  }

  const extPointIds = new Set<string>();
  for (const xp of dist.extensionPoints) {
    if (extPointIds.has(xp.id)) {
      errors.push(`Distribución: ID de extensionPoint duplicado "${xp.id}".`);
    }
    extPointIds.add(xp.id);
  }

  // Verificar referencias de `extends` y detectar ciclos
  const closures = new Map<string, Set<string>>();
  for (const ed of dist.editions) {
    for (const parent of ed.extends) {
      if (!editionById.has(parent)) {
        errors.push(`Edición "${ed.id}" extiende edición inexistente "${parent}".`);
      }
    }
  }

  if (errors.length === 0) {
    for (const ed of dist.editions) {
      try {
        closures.set(ed.id, new Set(resolveEditionClosure(dist, ed.id)));
      } catch (err) {
        if (err instanceof EditionCycleError) {
          errors.push(err.message);
        } else {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }
  }

  // Si la jerarquía está rota, no continuamos con comprobaciones de cierre para evitar ruido
  if (errors.length > 0) {
    return { ok: false, errors, warnings };
  }

  const checkDeclared = (edition: string | undefined, label: string): boolean => {
    if (edition === undefined) return true;
    if (!editionById.has(edition)) {
      errors.push(`${label} declara edición desconocida "${edition}".`);
      return false;
    }
    return true;
  };

  const canAccess = (consumerEdition: string, targetEdition: string): boolean =>
    closures.get(consumerEdition)?.has(targetEdition) ?? false;

  // 1. Validar que todas las etiquetas declaradas existan y construir índices de edición efectiva
  const entityEdition = new Map<string, string>();
  const entityTableToEdition = new Map<string, string>();
  for (const ent of spec.entities) {
    checkDeclared(ent.edition, `Entidad "${ent.name}"`);
    const effEnt = effectiveNodeEdition(ent, dist);
    entityEdition.set(ent.name.toLowerCase(), effEnt);
    if (ent.tableName) {
      entityTableToEdition.set(ent.tableName.toLowerCase(), effEnt);
    }
    for (const field of ent.fields) {
      checkDeclared(field.edition, `Campo "${ent.name}.${field.name}"`);
      const effField = effectiveNodeEdition(field, dist);
      // Un campo no puede ser "más abierto" que su entidad padre (entityEdition debe estar en closure(fieldEdition))
      if (editionById.has(effEnt) && editionById.has(effField)) {
        if (!canAccess(effField, effEnt)) {
          errors.push(
            `Campo "${ent.name}.${field.name}" (edición "${effField}") no puede pertenecer a una edición inferior o disjunta de su entidad padre "${ent.name}" (edición "${effEnt}").`,
          );
        }
        if (field.name === ent.primaryKey && effField !== effEnt) {
          errors.push(
            `Clave primaria "${ent.name}.${field.name}" (edición "${effField}") debe pertenecer a la misma edición que la entidad "${ent.name}" ("${effEnt}").`,
          );
        }
        if (effField !== effEnt && field.required) {
          const hasDefault = field.constraints.some((c) => c.type === "default");
          if (!hasDefault) {
            warnings.push(
              `Campo "${ent.name}.${field.name}" (edición "${effField}") extiende la entidad base "${ent.name}" ("${effEnt}") como required sin constraint "default"; considera hacerlo opcional o añadir un default.`,
            );
          }
        }
      }
    }
  }

  // 2. Validar FKs de campos (sin dependencias base → superior)
  for (const ent of spec.entities) {
    for (const field of ent.fields) {
      const effField = effectiveNodeEdition(field, dist);
      if (!editionById.has(effField)) continue;
      for (const c of field.constraints) {
        if (c.type === "foreign_key" && c.reference) {
          const targetEff = entityEdition.get(c.reference.entity.toLowerCase());
          if (targetEff && !canAccess(effField, targetEff)) {
            errors.push(
              `Violación de estratificación: "${ent.name}.${field.name}" (edición "${effField}") tiene clave foránea hacia "${c.reference.entity}" (edición "${targetEff}"), que no está disponible en "${effField}".`,
            );
          }
        }
      }
    }
  }

  // 3. Servicios
  const serviceEdition = new Map<string, string>();
  for (const svc of spec.services) {
    checkDeclared(svc.edition, `Servicio "${svc.name}"`);
    serviceEdition.set(svc.name.toLowerCase(), effectiveNodeEdition(svc, dist));
  }

  // 4. Endpoints y mapa de endpoints por ruta
  const endpointsByPath = new Map<string, string[]>();
  for (const ep of spec.endpoints) {
    checkDeclared(ep.edition, `Endpoint [${ep.method} ${ep.path}]`);
    const effEp = effectiveNodeEdition(ep, dist);
    const pathKey = ep.path.trim().toLowerCase();
    const list = endpointsByPath.get(pathKey) ?? [];
    list.push(effEp);
    endpointsByPath.set(pathKey, list);

    if (ep.targetEntity && editionById.has(effEp)) {
      const targetEff = entityEdition.get(ep.targetEntity.toLowerCase());
      if (targetEff && !canAccess(effEp, targetEff)) {
        errors.push(
          `Violación de estratificación: Endpoint [${ep.method} ${ep.path}] (edición "${effEp}") apunta a entidad "${ep.targetEntity}" (edición "${targetEff}").`,
        );
      }
    }
  }

  // 5. Dependencias entre servicios y handledEndpoints
  for (const svc of spec.services) {
    const effSvc = effectiveNodeEdition(svc, dist);
    if (!editionById.has(effSvc)) continue;
    for (const dep of svc.dependencies) {
      const depEff = serviceEdition.get(dep.toLowerCase());
      if (depEff && !canAccess(effSvc, depEff)) {
        errors.push(
          `Violación de estratificación: Servicio "${svc.name}" (edición "${effSvc}") depende del servicio "${dep}" (edición "${depEff}"). Invierte la dependencia declarando un extensionPoint.`,
        );
      }
    }
    for (const hp of svc.handledEndpoints) {
      const epEditions = endpointsByPath.get(hp.trim().toLowerCase());
      if (epEditions && epEditions.length > 0) {
        const anyAccessible = epEditions.some((e) => canAccess(effSvc, e));
        if (!anyAccessible) {
          errors.push(
            `Violación de estratificación: Servicio "${svc.name}" (edición "${effSvc}") declara handledEndpoint "${hp}" que solo existe en ediciones superiores (${epEditions.join(", ")}).`,
          );
        }
      }
    }
  }

  // 6. RBAC y rolesAllowed de endpoints
  const rbacRoleEditions = new Map<string, Set<string>>();
  for (const rule of spec.security.rbacMatrix) {
    checkDeclared(rule.edition, `Regla RBAC "${rule.role}:${rule.resource}"`);
    const effRule = effectiveNodeEdition(rule, dist);
    const roleKey = rule.role.toLowerCase();
    const set = rbacRoleEditions.get(roleKey) ?? new Set<string>();
    set.add(effRule);
    rbacRoleEditions.set(roleKey, set);

    if (editionById.has(effRule)) {
      const resLower = rule.resource.toLowerCase();
      const targetEff =
        entityEdition.get(resLower) ??
        entityTableToEdition.get(resLower) ??
        serviceEdition.get(resLower);
      if (targetEff && !canAccess(effRule, targetEff)) {
        errors.push(
          `Violación de estratificación: Regla RBAC "${rule.role}" sobre "${rule.resource}" (edición "${effRule}") referencia recurso de edición "${targetEff}".`,
        );
      }
    }
  }

  if (spec.security.rbacMatrix.length > 0) {
    for (const ep of spec.endpoints) {
      const effEp = effectiveNodeEdition(ep, dist);
      if (!editionById.has(effEp)) continue;
      for (const role of ep.rolesAllowed) {
        const editionsForRole = rbacRoleEditions.get(role.toLowerCase());
        if (editionsForRole && editionsForRole.size > 0) {
          const accessible = Array.from(editionsForRole).some((re) => canAccess(effEp, re));
          if (!accessible) {
            errors.push(
              `Violación de estratificación: Endpoint [${ep.method} ${ep.path}] (edición "${effEp}") exige rol "${role}", pero ese rol solo está declarado en RBAC de ediciones superiores (${Array.from(editionsForRole).join(", ")}).`,
            );
          }
        }
      }
    }
  }

  // 7. Pantallas
  for (const scr of spec.screens) {
    checkDeclared(scr.edition, `Pantalla "${scr.id}"`);
    const effScr = effectiveNodeEdition(scr, dist);
    if (!editionById.has(effScr)) continue;
    for (const entName of scr.entities) {
      const targetEff = entityEdition.get(entName.toLowerCase());
      if (targetEff && !canAccess(effScr, targetEff)) {
        errors.push(
          `Violación de estratificación: Pantalla "${scr.id}" (edición "${effScr}") referencia entidad "${entName}" (edición "${targetEff}").`,
        );
      }
    }
  }

  // 8. Invariantes
  for (const inv of spec.invariants) {
    checkDeclared(inv.edition, `Invariante "${inv.id}"`);
    const effInv = effectiveNodeEdition(inv, dist);
    if (!editionById.has(effInv)) continue;
    for (const entName of inv.entities) {
      const targetEff = entityEdition.get(entName.toLowerCase());
      if (targetEff && !canAccess(effInv, targetEff)) {
        errors.push(
          `Violación de estratificación: Invariante "${inv.id}" (edición "${effInv}") referencia entidad "${entName}" (edición "${targetEff}").`,
        );
      }
    }
  }

  // 9. Resto de nodos (envVars, infra.services, stack.packages, adrs, actors)
  for (const ev of spec.infra.envVars) checkDeclared(ev.edition, `Variable de entorno "${ev.name}"`);
  for (const isvc of spec.infra.services) checkDeclared(isvc.edition, `Servicio infra "${isvc.name}"`);
  for (const pkg of spec.stack.packages) checkDeclared(pkg.edition, `Paquete "${pkg.name}"`);
  for (const adr of spec.adrs) checkDeclared(adr.edition, `ADR "${adr.id}"`);
  for (const actor of spec.scope.actors) checkDeclared(actor.edition, `Actor "${actor.name}"`);

  // 10. Extension points
  for (const xp of dist.extensionPoints) {
    const hostEff = serviceEdition.get(xp.hostService.toLowerCase());
    if (!hostEff) {
      errors.push(
        `ExtensionPoint "${xp.id}" (${xp.name}) referencia hostService inexistente "${xp.hostService}".`,
      );
      continue;
    }
    for (const allowedEd of xp.allowedEditions) {
      if (!editionById.has(allowedEd)) {
        errors.push(
          `ExtensionPoint "${xp.id}" declara allowedEdition desconocida "${allowedEd}".`,
        );
      } else if (!canAccess(allowedEd, hostEff)) {
        errors.push(
          `ExtensionPoint "${xp.id}": la edición permitida "${allowedEd}" no extiende la edición "${hostEff}" del servicio anfitrión "${xp.hostService}".`,
        );
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

export interface DeltaEntityFieldExtension {
  entityName: string;
  tableName?: string;
  baseEdition: string;
  addedFields: PagField[];
}

export interface BaseContractsReferenced {
  entities: string[];
  services: string[];
  extensionPoints: string[];
}

export interface SystemSpecProjectionMeta {
  edition: SystemSpecEdition;
  requestedMode: CompilationMode;
  effectiveMode: CompilationMode;
  includedEditions: string[];
  omittedEditions: string[];
  omittedCounts: {
    entities: number;
    entityFields: number;
    endpoints: number;
    services: number;
    screens: number;
    invariants: number;
    rbacRules: number;
    envVars: number;
    infraServices: number;
    packages: number;
    adrs: number;
    actors: number;
  };
  deltaExtensions?: {
    entityFieldExtensions: DeltaEntityFieldExtension[];
    baseContractsReferenced: BaseContractsReferenced;
  };
}

export interface ProjectSystemSpecResult {
  spec: SystemSpecGraph;
  projection: SystemSpecProjectionMeta;
}

export interface ProjectSystemSpecOptions {
  mode?: CompilationMode;
  /**
   * Cuando es `true` (default), al proyectar una edición base se ocultan los nombres de
   * ediciones superiores en `extensionPoints[].allowedEditions` y `distribution.editions`.
   */
  redactHigherEditions?: boolean;
}

/**
 * Proyecta determinísticamente un `SystemSpecGraph` (modelo 150 %) hacia una edición
 * específica en modo `cumulative` (autocontenido) o `delta` (solo nodos propios + referencias).
 * Nunca muta el grafo de entrada.
 */
export function projectSystemSpecForEdition(
  spec: SystemSpecGraph,
  editionId: string,
  opts?: ProjectSystemSpecOptions,
): ProjectSystemSpecResult {
  const dist = spec.distribution;
  if (!dist || !dist.enabled) {
    throw new DistributionNotEnabledError();
  }

  const closure = resolveEditionClosure(dist, editionId);
  const closureSet = new Set(closure);
  const targetEdition = dist.editions.find((e) => e.id === editionId)!;
  const requestedMode: CompilationMode = opts?.mode ?? "cumulative";
  const effectiveMode: CompilationMode =
    requestedMode === "delta" && targetEdition.extends.length === 0 ? "cumulative" : requestedMode;
  const redactHigherEditions = opts?.redactHigherEditions ?? true;

  const activeSet = effectiveMode === "delta" ? new Set([editionId]) : closureSet;
  const baseClosureSet = new Set(closure.filter((id) => id !== editionId));
  const includeNode = (node: { edition?: string }) =>
    activeSet.has(effectiveNodeEdition(node, dist));

  const cloned = structuredClone(spec);

  let omittedFields = 0;
  const entityFieldExtensions: DeltaEntityFieldExtension[] = [];

  const projectedEntities = cloned.entities.flatMap((ent) => {
    const entEff = effectiveNodeEdition(ent, dist);
    if (effectiveMode === "delta" && baseClosureSet.has(entEff)) {
      const ownFields = ent.fields.filter((f) => effectiveNodeEdition(f, dist) === editionId);
      if (ownFields.length > 0) {
        entityFieldExtensions.push({
          entityName: ent.name,
          tableName: ent.tableName,
          baseEdition: entEff,
          addedFields: ownFields,
        });
      }
      return [];
    }
    if (!activeSet.has(entEff)) return [];
    const keptFields = ent.fields.filter((f) => {
      const fEff = effectiveNodeEdition(f, dist);
      // En modo delta sobre una entidad propia, conservamos todos los campos propios
      const keep = activeSet.has(fEff);
      if (!keep) omittedFields += 1;
      return keep;
    });
    return [{ ...ent, fields: keptFields.length > 0 ? keptFields : ent.fields.slice(0, 1) }];
  });

  const projectedEndpoints = cloned.endpoints.filter(includeNode);
  const projectedEndpointPaths = new Set(projectedEndpoints.map((e) => e.path.trim().toLowerCase()));

  const allDeclaredServiceNames = new Set(cloned.services.map((s) => s.name.toLowerCase()));
  const projectedServicesRaw = cloned.services.filter(includeNode);
  const projectedServiceNames = new Set(projectedServicesRaw.map((s) => s.name.toLowerCase()));

  const projectedServices = projectedServicesRaw.map((svc) => ({
    ...svc,
    handledEndpoints: svc.handledEndpoints.filter((p) => {
      const lp = p.trim().toLowerCase();
      return projectedEndpointPaths.has(lp) || !cloned.endpoints.some((e) => e.path.trim().toLowerCase() === lp);
    }),
    dependencies: svc.dependencies.filter((d) => {
      const ld = d.toLowerCase();
      // Conserva dependencias externas (no declaradas en services) o servicios presentes en la proyección
      if (!allDeclaredServiceNames.has(ld)) return true;
      return projectedServiceNames.has(ld);
    }),
  }));

  const projectedScreens = cloned.screens.filter(includeNode);
  const projectedInvariants = cloned.invariants.filter(includeNode);
  const projectedRbac = cloned.security.rbacMatrix.filter(includeNode);
  const projectedEnvVars = cloned.infra.envVars.filter(includeNode);
  const projectedInfraServices = cloned.infra.services.filter(includeNode);
  const projectedPackages = cloned.stack.packages.filter(includeNode);
  const projectedAdrs = cloned.adrs.filter(includeNode);
  const projectedActors = cloned.scope.actors.filter(includeNode);

  // Recorte de distribution en el grafo proyectado (sin filtrar nombres comerciales a oss-core)
  const visibleEditions = redactHigherEditions
    ? cloned.distribution!.editions.filter((e) => closureSet.has(e.id))
    : cloned.distribution!.editions;

  const visibleExtensionPoints = cloned.distribution!.extensionPoints
    .filter((xp) => {
      if (effectiveMode === "delta") {
        return xp.allowedEditions.includes(editionId) || projectedServiceNames.has(xp.hostService.toLowerCase());
      }
      return projectedServiceNames.has(xp.hostService.toLowerCase());
    })
    .map((xp) => ({
      ...xp,
      allowedEditions: redactHigherEditions
        ? xp.allowedEditions.filter((e) => closureSet.has(e))
        : xp.allowedEditions,
    }));

  // Referencias base usadas por el delta
  let deltaExtensions: SystemSpecProjectionMeta["deltaExtensions"];
  if (effectiveMode === "delta") {
    const baseEntityNames = new Set(
      cloned.entities
        .filter((e) => baseClosureSet.has(effectiveNodeEdition(e, dist)))
        .map((e) => e.name.toLowerCase()),
    );
    const baseServiceNames = new Set(
      cloned.services
        .filter((s) => baseClosureSet.has(effectiveNodeEdition(s, dist)))
        .map((s) => s.name.toLowerCase()),
    );
    const refEntities = new Set<string>();
    const refServices = new Set<string>();
    const refExtensionPoints = new Set<string>();

    for (const ext of entityFieldExtensions) refEntities.add(ext.entityName);
    for (const ent of projectedEntities) {
      for (const f of ent.fields) {
        for (const c of f.constraints) {
          if (c.type === "foreign_key" && c.reference && baseEntityNames.has(c.reference.entity.toLowerCase())) {
            refEntities.add(c.reference.entity);
          }
        }
      }
    }
    for (const ep of projectedEndpoints) {
      if (ep.targetEntity && baseEntityNames.has(ep.targetEntity.toLowerCase())) {
        refEntities.add(ep.targetEntity);
      }
    }
    for (const scr of projectedScreens) {
      for (const e of scr.entities) {
        if (baseEntityNames.has(e.toLowerCase())) refEntities.add(e);
      }
    }
    for (const inv of projectedInvariants) {
      for (const e of inv.entities) {
        if (baseEntityNames.has(e.toLowerCase())) refEntities.add(e);
      }
    }
    for (const svc of projectedServicesRaw) {
      for (const dep of svc.dependencies) {
        if (baseServiceNames.has(dep.toLowerCase())) refServices.add(dep);
      }
    }
    for (const xp of visibleExtensionPoints) {
      if (xp.allowedEditions.includes(editionId)) {
        refExtensionPoints.add(`${xp.id} (${xp.name})`);
      }
    }

    deltaExtensions = {
      entityFieldExtensions,
      baseContractsReferenced: {
        entities: Array.from(refEntities).sort(),
        services: Array.from(refServices).sort(),
        extensionPoints: Array.from(refExtensionPoints).sort(),
      },
    };
  }

  const projectedSpec: SystemSpecGraph = {
    ...cloned,
    distribution: {
      ...cloned.distribution!,
      editions: visibleEditions,
      extensionPoints: visibleExtensionPoints,
    },
    scope: {
      ...cloned.scope,
      actors: projectedActors,
    },
    stack: {
      ...cloned.stack,
      packages: projectedPackages,
    },
    entities: projectedEntities,
    endpoints: projectedEndpoints,
    services: projectedServices,
    screens: projectedScreens,
    invariants: projectedInvariants,
    security: {
      ...cloned.security,
      rbacMatrix: projectedRbac,
    },
    infra: {
      ...cloned.infra,
      envVars: projectedEnvVars,
      services: projectedInfraServices,
    },
    adrs: projectedAdrs,
  };

  const omittedEditions = dist.editions
    .map((e) => e.id)
    .filter((id) => !closureSet.has(id));

  return {
    spec: projectedSpec,
    projection: {
      edition: structuredClone(targetEdition),
      requestedMode,
      effectiveMode,
      includedEditions: closure,
      omittedEditions,
      omittedCounts: {
        entities: spec.entities.length - projectedEntities.length,
        entityFields: omittedFields,
        endpoints: spec.endpoints.length - projectedEndpoints.length,
        services: spec.services.length - projectedServices.length,
        screens: spec.screens.length - projectedScreens.length,
        invariants: spec.invariants.length - projectedInvariants.length,
        rbacRules: spec.security.rbacMatrix.length - projectedRbac.length,
        envVars: spec.infra.envVars.length - projectedEnvVars.length,
        infraServices: spec.infra.services.length - projectedInfraServices.length,
        packages: spec.stack.packages.length - projectedPackages.length,
        adrs: spec.adrs.length - projectedAdrs.length,
        actors: spec.scope.actors.length - projectedActors.length,
      },
      ...(deltaExtensions ? { deltaExtensions } : {}),
    },
  };
}

function applyEditionValue<T extends { edition?: string }>(
  item: T,
  key: string,
  map: Record<string, string | null> | undefined,
): void {
  if (!map || !(key in map)) return;
  const val = map[key];
  if (val === null) {
    delete item.edition;
  } else {
    item.edition = val;
  }
}

/**
 * Aplica de forma inmutable cambios en `distribution` y/o reasignaciones puntuales
 * (`nodeEditions`) sobre un `SystemSpecGraph`.
 */
export function applyNodeEditionPatch(
  spec: SystemSpecGraph,
  patch: {
    distribution?: SystemSpecDistribution | null;
    nodeEditions?: NodeEditionPatch;
  },
): SystemSpecGraph {
  const next = structuredClone(spec);

  if (patch.distribution === null) {
    delete next.distribution;
  } else if (patch.distribution !== undefined) {
    next.distribution = structuredClone(patch.distribution);
  }

  const ne = patch.nodeEditions;
  if (!ne) return next;

  for (const ent of next.entities) {
    applyEditionValue(ent, ent.name, ne.entities);
    for (const f of ent.fields) {
      applyEditionValue(f, `${ent.name}.${f.name}`, ne.entityFields);
    }
  }
  for (const ep of next.endpoints) {
    applyEditionValue(ep, `${ep.method} ${ep.path}`, ne.endpoints);
  }
  for (const svc of next.services) {
    applyEditionValue(svc, svc.name, ne.services);
  }
  for (const scr of next.screens) {
    applyEditionValue(scr, scr.id, ne.screens);
  }
  for (const inv of next.invariants) {
    applyEditionValue(inv, inv.id, ne.invariants);
  }
  for (const rule of next.security.rbacMatrix) {
    applyEditionValue(rule, `${rule.role}:${rule.resource}`, ne.rbacRules);
  }
  for (const ev of next.infra.envVars) {
    applyEditionValue(ev, ev.name, ne.envVars);
  }
  for (const isvc of next.infra.services) {
    applyEditionValue(isvc, isvc.name, ne.infraServices);
  }
  for (const pkg of next.stack.packages) {
    applyEditionValue(pkg, pkg.name, ne.packages);
  }
  for (const adr of next.adrs) {
    applyEditionValue(adr, adr.id, ne.adrs);
  }
  for (const actor of next.scope.actors) {
    applyEditionValue(actor, actor.name, ne.actors);
  }

  return next;
}

export interface DistributionNodeSummaryItem {
  key: string;
  label: string;
  detail?: string;
  edition: string | null;
}

export interface DistributionNodesSummary {
  services: DistributionNodeSummaryItem[];
  entities: DistributionNodeSummaryItem[];
  entityFields: DistributionNodeSummaryItem[];
  endpoints: DistributionNodeSummaryItem[];
  screens: DistributionNodeSummaryItem[];
  invariants: DistributionNodeSummaryItem[];
  rbacRules: DistributionNodeSummaryItem[];
  envVars: DistributionNodeSummaryItem[];
  infraServices: DistributionNodeSummaryItem[];
  packages: DistributionNodeSummaryItem[];
  adrs: DistributionNodeSummaryItem[];
  actors: DistributionNodeSummaryItem[];
}

/** Construye un resumen estructurado de los nodos del grafo y su `edition` explícita para la UI. */
export function summarizeSpecNodesForDistribution(spec: SystemSpecGraph): DistributionNodesSummary {
  return {
    services: spec.services.map((s) => ({
      key: s.name,
      label: s.name,
      detail: s.layer,
      edition: s.edition ?? null,
    })),
    entities: spec.entities.map((e) => ({
      key: e.name,
      label: e.name,
      detail: e.tableName || `${e.fields.length} campos`,
      edition: e.edition ?? null,
    })),
    entityFields: spec.entities.flatMap((e) =>
      e.fields.map((f) => ({
        key: `${e.name}.${f.name}`,
        label: `${e.name}.${f.name}`,
        detail: `${f.type}${f.name === e.primaryKey ? " · PK" : ""}`,
        edition: f.edition ?? null,
      })),
    ),
    endpoints: spec.endpoints.map((ep) => ({
      key: `${ep.method} ${ep.path}`,
      label: `${ep.method} ${ep.path}`,
      detail: ep.targetEntity || ep.description,
      edition: ep.edition ?? null,
    })),
    screens: spec.screens.map((s) => ({
      key: s.id,
      label: `${s.id} · ${s.name}`,
      detail: s.route,
      edition: s.edition ?? null,
    })),
    invariants: spec.invariants.map((i) => ({
      key: i.id,
      label: `${i.id} · ${i.title}`,
      detail: i.entities.join(", ") || undefined,
      edition: i.edition ?? null,
    })),
    rbacRules: spec.security.rbacMatrix.map((r) => ({
      key: `${r.role}:${r.resource}`,
      label: `${r.role} → ${r.resource}`,
      detail: r.actions.join(", "),
      edition: r.edition ?? null,
    })),
    envVars: spec.infra.envVars.map((v) => ({
      key: v.name,
      label: v.name,
      detail: v.description,
      edition: v.edition ?? null,
    })),
    infraServices: spec.infra.services.map((s) => ({
      key: s.name,
      label: s.name,
      detail: s.image,
      edition: s.edition ?? null,
    })),
    packages: spec.stack.packages.map((p) => ({
      key: p.name,
      label: `${p.name}@${p.version}`,
      detail: p.purpose,
      edition: p.edition ?? null,
    })),
    adrs: spec.adrs.map((a) => ({
      key: a.id,
      label: `${a.id} · ${a.title}`,
      edition: a.edition ?? null,
    })),
    actors: spec.scope.actors.map((a) => ({
      key: a.name,
      label: a.name,
      detail: a.description || undefined,
      edition: a.edition ?? null,
    })),
  };
}

/** Resumen vacío para el modo pre-MDD (Paso 0 / antes de compilar `SystemSpecGraph`). */
export function emptyDistributionNodesSummary(): DistributionNodesSummary {
  return {
    services: [],
    entities: [],
    entityFields: [],
    endpoints: [],
    screens: [],
    invariants: [],
    rbacRules: [],
    envVars: [],
    infraServices: [],
    packages: [],
    adrs: [],
    actors: [],
  };
}

/**
 * Extrae `distributionDraft` validado desde `Stage.shortTermContext` (borrador pre-MDD configurado en Paso 0).
 */
export function extractDistributionDraftFromShortTermContext(
  shortTermContext: unknown,
): SystemSpecDistribution | null {
  if (!shortTermContext || typeof shortTermContext !== "object" || Array.isArray(shortTermContext)) {
    return null;
  }
  const raw = (shortTermContext as Record<string, unknown>).distributionDraft;
  if (!raw || typeof raw !== "object") return null;
  const parsed = systemSpecDistributionSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Formatea una configuración de distribución activa como bloque estructurado para inyectar
 * en los prompts de BRD, Clarificador, Arquitecto V2 y Auditor V2. Devuelve `""` si no está habilitada.
 */
export function formatDistributionBriefBlock(dist: SystemSpecDistribution | null | undefined): string {
  if (!dist || !dist.enabled || dist.editions.length === 0) return "";
  const lines: string[] = [
    "## Configuración de Distribución Multi-Edición (definida por el usuario)",
    `- **Edición base por defecto:** \`${dist.defaultEdition}\``,
    "",
    "### Ediciones y criterios de alcance",
  ];
  for (const ed of dist.editions) {
    const ext = ed.extends.length > 0 ? ` (extiende: ${ed.extends.join(", ")})` : " (edición raíz)";
    const criteria = ed.scopeCriteria?.trim() || ed.description?.trim() || "Sin criterios explícitos.";
    const repo = ed.repoHint?.trim() ? ` · Repo: \`${ed.repoHint.trim()}\`` : "";
    lines.push(`- **\`${ed.id}\` — ${ed.name}** [Licencia: \`${ed.license}\`]${ext}${repo}: ${criteria}`);
  }
  if (dist.extensionPoints.length > 0) {
    lines.push("", "### Puntos de extensión declarados");
    for (const xp of dist.extensionPoints) {
      lines.push(
        `- **\`${xp.id}\` (${xp.name})** en \`${xp.hostService}\` [\`${xp.kind}\`]: ${xp.contract}`,
      );
    }
  }
  lines.push(
    "",
    "Usa EXACTAMENTE estos IDs de edición y clasifica cada módulo, entidad, campo parcial, endpoint, pantalla, invariante, regla RBAC, paquete, variable de entorno, servicio infra y ADR conforme a los criterios anteriores, respetando estratificación estricta (sin dependencias base → superior).",
  );
  return lines.join("\n");
}
