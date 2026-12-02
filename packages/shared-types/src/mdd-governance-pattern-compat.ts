import { listGovernancePatternOptions } from "./mdd-governance-patterns.js";

/** Par incompatibles: si ambos están [X], se conserva `keepId` y se quita el otro. */
export type GovernancePatternIncompatibilityRule = {
  a: string;
  b: string;
  keepId: string;
  reason: string;
};

export type GovernancePatternCorrection = {
  removedId: string;
  removedLabel: string;
  keptId: string;
  keptLabel: string;
  reason: string;
};

/** Conflicto interactivo entre dos patrones marcados [X] para que el usuario decida por uno. */
export type GovernancePatternConflict = {
  id: string;
  aId: string;
  aLabel: string;
  bId: string;
  bLabel: string;
  recommendedKeepId: string;
  reason: string;
};

export type ResolveGovernancePatternIncompatibilitiesResult = {
  correctedIds: Set<string>;
  corrections: GovernancePatternCorrection[];
};

/**
 * Reglas deterministas de exclusión mutua entre patrones del wizard SSOT.
 * IDs = slug del label (`listGovernancePatternOptions`).
 */
export const GOVERNANCE_PATTERN_INCOMPATIBILITY_RULES: readonly GovernancePatternIncompatibilityRule[] = [
  {
    a: "microservicios",
    b: "monolito-modular",
    keepId: "monolito-modular",
    reason: "No se despliegan a la vez un monolito modular y microservicios independientes como arquitectura global.",
  },
  {
    a: "microservicios",
    b: "serverless-architecture",
    keepId: "microservicios",
    reason: "Serverless (FaaS/BaaS) y microservicios contenedorizados implican modelos operativos distintos.",
  },
  {
    a: "monolito-modular",
    b: "serverless-architecture",
    keepId: "monolito-modular",
    reason: "Un monolito modular es una unidad de despliegue; la arquitectura serverless fragmenta la ejecución en funciones/servicios gestionados.",
  },
  {
    a: "microservicios",
    b: "soa-service-oriented-architecture",
    keepId: "microservicios",
    reason: "SOA con ESB y microservicios autónomos suelen contradecirse; conserva uno como estilo de integración principal.",
  },
  {
    a: "clean-architecture-onion-architecture",
    b: "active-record",
    keepId: "clean-architecture-onion-architecture",
    reason: "Active Record acopla dominio y persistencia; Clean/Onion exige independencia del dominio.",
  },
  {
    a: "event-sourcing",
    b: "active-record",
    keepId: "event-sourcing",
    reason: "Event Sourcing persiste eventos inmutables; Active Record modela filas mutables.",
  },
  {
    a: "cqrs-command-query-responsibility-segregation",
    b: "active-record",
    keepId: "cqrs-command-query-responsibility-segregation",
    reason: "CQRS separa modelos de lectura y escritura; Active Record unifica ambos en el mismo objeto.",
  },
  {
    a: "data-mapper",
    b: "active-record",
    keepId: "data-mapper",
    reason: "Data Mapper y Active Record son estrategias de persistencia excluyentes.",
  },
  {
    a: "repository",
    b: "active-record",
    keepId: "repository",
    reason: "Repository abstrae colecciones de dominio; Active Record mezcla fila SQL y lógica en la misma clase.",
  },
  {
    a: "arquitectura-hexagonal-ports-adapters",
    b: "clean-architecture-onion-architecture",
    keepId: "arquitectura-hexagonal-ports-adapters",
    reason: "Hexagonal (Ports & Adapters) y Clean/Onion imponen estructuras de capas distintas; elige uno como guía principal para evitar ambigüedad en módulos y carpetas.",
  },
  {
    a: "arquitectura-hexagonal-ports-adapters",
    b: "active-record",
    keepId: "arquitectura-hexagonal-ports-adapters",
    reason: "Active Record acopla dominio y persistencia; Arquitectura Hexagonal aísla el dominio mediante puertos y adaptadores.",
  },
  {
    a: "monolito-modular",
    b: "saga-transacciones-distribuidas",
    keepId: "monolito-modular",
    reason: "Saga orquesta transacciones distribuidas entre microservicios; en un monolito modular bastan transacciones ACID locales (o Outbox para eventos asíncronos).",
  },
  {
    a: "monolito-modular",
    b: "soa-service-oriented-architecture",
    keepId: "monolito-modular",
    reason: "SOA con ESB y un monolito modular de despliegue único responden a topologías contradictorias; conserva uno.",
  },
] as const;

const labelById = (): Map<string, string> => {
  const map = new Map<string, string>();
  for (const o of listGovernancePatternOptions()) map.set(o.id, o.label);
  return map;
};

function labelFor(id: string, labels: Map<string, string>): string {
  return labels.get(id) ?? id;
}

/** Quita patrones incompatibles hasta estabilizar la selección. */
export function resolveGovernancePatternIncompatibilities(
  selectedIds: ReadonlySet<string>,
): ResolveGovernancePatternIncompatibilitiesResult {
  const correctedIds = new Set(selectedIds);
  const corrections: GovernancePatternCorrection[] = [];
  const labels = labelById();
  let changed = true;

  while (changed) {
    changed = false;
    for (const rule of GOVERNANCE_PATTERN_INCOMPATIBILITY_RULES) {
      if (!correctedIds.has(rule.a) || !correctedIds.has(rule.b)) continue;
      const removeId = rule.keepId === rule.a ? rule.b : rule.a;
      const keepId = rule.keepId;
      if (!correctedIds.has(removeId)) continue;
      correctedIds.delete(removeId);
      corrections.push({
        removedId: removeId,
        removedLabel: labelFor(removeId, labels),
        keptId: keepId,
        keptLabel: labelFor(keepId, labels),
        reason: rule.reason,
      });
      changed = true;
    }
  }

  return { correctedIds, corrections };
}

/**
 * Detecta todos los pares de patrones [X] que se contradicen entre sí para mostrarlos
 * al usuario antes de generar el MDD y permitirle decidir cuál conservar.
 */
export function detectGovernancePatternConflicts(
  selectedIds: ReadonlySet<string>,
): GovernancePatternConflict[] {
  const labels = labelById();
  const conflicts: GovernancePatternConflict[] = [];
  for (const rule of GOVERNANCE_PATTERN_INCOMPATIBILITY_RULES) {
    if (!selectedIds.has(rule.a) || !selectedIds.has(rule.b)) continue;
    conflicts.push({
      id: `${rule.a}__vs__${rule.b}`,
      aId: rule.a,
      aLabel: labelFor(rule.a, labels),
      bId: rule.b,
      bLabel: labelFor(rule.b, labels),
      recommendedKeepId: rule.keepId,
      reason: rule.reason,
    });
  }
  return conflicts;
}

/**
 * Aplica las decisiones del usuario (`choices[conflict.id] = aId | bId`) sobre `selectedIds`
 * y elimina los patrones descartados. Cualquier conflicto restante sin elección explícita
 * aplica su `recommendedKeepId`.
 */
export function applyGovernancePatternChoices(
  selectedIds: ReadonlySet<string>,
  choices: Readonly<Record<string, string>>,
): Set<string> {
  const next = new Set(selectedIds);
  for (const rule of GOVERNANCE_PATTERN_INCOMPATIBILITY_RULES) {
    if (!next.has(rule.a) || !next.has(rule.b)) continue;
    const conflictId = `${rule.a}__vs__${rule.b}`;
    const chosen = choices[conflictId];
    const keepId = chosen === rule.a || chosen === rule.b ? chosen : rule.keepId;
    const removeId = keepId === rule.a ? rule.b : rule.a;
    next.delete(removeId);
  }
  return next;
}

export function formatGovernancePatternCorrectionsList(
  corrections: readonly GovernancePatternCorrection[],
): string {
  return corrections
    .map(
      (c) =>
        `• Se desmarcó **${c.removedLabel}** (se mantiene **${c.keptLabel}**): ${c.reason}`,
    )
    .join("\n");
}

export function formatGovernancePatternCorrectionsNotice(
  corrections: readonly GovernancePatternCorrection[],
): string {
  if (corrections.length === 0) return "";
  return (
    "Patrones incompatibles corregidos automáticamente antes de generar el MDD:\n" +
    formatGovernancePatternCorrectionsList(corrections)
  );
}
