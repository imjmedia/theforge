import type { GovernancePatternConflict, GovernancePatternCorrection } from "@theforge/shared-types";
import {
  detectGovernancePatternConflicts,
  resolveGovernancePatternIncompatibilities,
} from "@theforge/shared-types/mdd-governance-pattern-compat";

export type PendingMddAfterPatternCompat =
  | { kind: "generate-benchmark" }
  | { kind: "upstream-sync"; sections: number[] }
  | { kind: "wizard-initial"; seedMarkdown: string }
  | { kind: "edit-patterns-only" };

export type GovernancePatternCompatOffer =
  | { proceed: true; correctedIds: Set<string> }
  | {
      proceed: false;
      originalSelectedIds: Set<string>;
      correctedIds: Set<string>;
      corrections: GovernancePatternCorrection[];
      conflicts: GovernancePatternConflict[];
    };

/** Si hay incompatibilidades, el caller debe mostrar confirmación interactiva para decidir por uno antes de continuar. */
export function offerGovernancePatternCompat(
  selectedIds: ReadonlySet<string>,
): GovernancePatternCompatOffer {
  const conflicts = detectGovernancePatternConflicts(selectedIds);
  const { correctedIds, corrections } = resolveGovernancePatternIncompatibilities(selectedIds);
  if (conflicts.length === 0 && corrections.length === 0) {
    return { proceed: true, correctedIds };
  }
  return {
    proceed: false,
    originalSelectedIds: new Set(selectedIds),
    correctedIds,
    corrections,
    conflicts,
  };
}
