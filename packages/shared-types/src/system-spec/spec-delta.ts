import { z } from "zod";

export const specDeltaTargetSectionSchema = z.enum([
  "entities",
  "endpoints",
  "invariants",
  "services",
  "screens",
  "security",
  "infra",
  "adrs",
]);

export type SpecDeltaTargetSection = z.infer<typeof specDeltaTargetSectionSchema>;

export const specDeltaOperationSchema = z.enum([
  "add",
  "update",
  "remove",
  "flag_inconsistency",
]);

export type SpecDeltaOperation = z.infer<typeof specDeltaOperationSchema>;

export const specDeltaProposalSchema = z.object({
  projectId: z.string().min(1),
  stageId: z.string().min(1).optional(),
  targetSection: specDeltaTargetSectionSchema,
  operation: specDeltaOperationSchema,
  targetName: z.string().min(1, "Se requiere targetName (ej. entidad, endpoint o ID de invariante)"),
  reason: z.string().min(20, "Explica el bloqueo o inconsistencia con al menos 20 caracteres"),
  proposedPatch: z.record(z.unknown()).optional(),
  evidence: z
    .object({
      codePaths: z.array(z.string().min(1)).optional(),
      taskId: z.string().min(1).optional(),
      errorSnippet: z.string().max(4000).optional(),
    })
    .optional(),
});

export type SpecDeltaProposal = z.infer<typeof specDeltaProposalSchema>;

const SECTION_TO_ARTIFACTS: Record<SpecDeltaTargetSection, string[]> = {
  entities: ["spec", "mdd", "architecture"],
  endpoints: ["spec", "apiContracts"],
  invariants: ["spec", "mdd"],
  services: ["spec", "architecture"],
  screens: ["spec", "uxUiGuide"],
  security: ["spec", "apiContracts"],
  infra: ["spec", "infra"],
  adrs: ["spec", "architecture"],
};

/**
 * Convierte una propuesta tipada de delta sobre `SystemSpecGraph` en un payload
 * compatible con la cola HITL de `DocumentationGap` (`POST .../documentation-gaps`).
 */
export function buildDocumentationGapPayloadFromSpecDelta(proposal: SpecDeltaProposal): {
  description: string;
  evidence: {
    reference: string;
    codePaths?: string[];
    snippet: string;
  };
  affectedArtifacts: string[];
} {
  const reference = `SystemSpecGraph:${proposal.targetSection}:${proposal.targetName}`;
  const header = `[SpecDelta v2 | ${proposal.operation} ${proposal.targetSection}/${proposal.targetName}]`;
  const taskSuffix = proposal.evidence?.taskId ? ` (Task: ${proposal.evidence.taskId})` : "";
  const description = `${header}${taskSuffix} ${proposal.reason.trim()}`;

  const structuredPayload = {
    kind: "system_spec_delta_v2",
    targetSection: proposal.targetSection,
    operation: proposal.operation,
    targetName: proposal.targetName,
    proposedPatch: proposal.proposedPatch ?? null,
    taskId: proposal.evidence?.taskId ?? null,
    errorSnippet: proposal.evidence?.errorSnippet ?? null,
  };

  return {
    description: description.length >= 40 ? description : `${description} — Propuesto vía MCP propose_spec_delta.`,
    evidence: {
      reference,
      ...(proposal.evidence?.codePaths?.length ? { codePaths: proposal.evidence.codePaths } : {}),
      snippet: JSON.stringify(structuredPayload, null, 2),
    },
    affectedArtifacts: SECTION_TO_ARTIFACTS[proposal.targetSection],
  };
}
