import type { PrismaService } from "../../../prisma/prisma.service.js";
import {
  appendArchitectureDecisionToScaffold,
  buildArchitectureDecisionFromGap,
  listArchitectureDecisionFiles,
} from "../../documentation-gap/architecture-decision.util.js";

export type SimpleProjectAdr = {
  title: string;
  context: string;
  consequence: string;
  status?: "Accepted" | "Proposed" | "Superseeded";
};

/** Persiste ADRs en agentGovernanceContent (sin FalkorDB). */
export async function persistProjectAdrsToGovernance(
  prisma: PrismaService,
  projectId: string,
  adrs: SimpleProjectAdr[],
): Promise<void> {
  if (!adrs.length) return;
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { agentGovernanceContent: true },
  });
  if (!project) return;

  let content = project.agentGovernanceContent;
  for (const adr of adrs) {
    const existingFiles = listArchitectureDecisionFiles(content);
    const record = buildArchitectureDecisionFromGap(
      {
        description: adr.title.trim(),
        affectedArtifacts: [],
        evidence: {
          reference: "docs/sdd/mdd.md",
          snippet: [adr.context.trim(), adr.consequence.trim()].filter(Boolean).join("\n\n"),
        },
      },
      "auto-deterministic",
      { existingFiles },
    );
    const { serialized, appended } = appendArchitectureDecisionToScaffold(content, record);
    if (appended) content = serialized;
  }

  if (content !== project.agentGovernanceContent) {
    await prisma.project.update({
      where: { id: projectId },
      data: { agentGovernanceContent: content },
    });
  }
}

/** ADRs persistidos en agentGovernanceContent (sin FalkorDB). */
export function listProjectAdrsFromGovernance(
  agentGovernanceContent: string | null | undefined,
): Array<{ title: string; context: string; consequence: string; status: string }> {
  return listArchitectureDecisionFiles(agentGovernanceContent).map((file) => {
    const content = file.content ?? "";
    const titleMatch = content.match(/^#\s+(.+)$/m);
    const title = titleMatch?.[1]?.trim() ?? file.path.split("/").pop() ?? "ADR";
    const contextMatch = content.match(/##\s+Contexto\s*\n+([\s\S]*?)(?=\n##\s|$)/i);
    const consequenceMatch = content.match(/##\s+Consecuencias?\s*\n+([\s\S]*?)(?=\n##\s|$)/i);
    const statusMatch = content.match(/Estado:\s*(\w+)/i);
    return {
      title,
      context: (contextMatch?.[1] ?? "").trim().slice(0, 2000),
      consequence: (consequenceMatch?.[1] ?? content).trim().slice(0, 2000),
      status: statusMatch?.[1] ?? "Accepted",
    };
  });
}

export type ProjectAdrListItem = { title: string; context: string; consequence: string; status: string };

/**
 * ADRs del `SystemSpecGraph` (motor V2) con la forma que consume el panel de ADRs.
 * `rationale` → contexto y `decision` → consecuencia. Devuelve [] si el grafo es nulo, no es un objeto
 * o `adrs` no es un arreglo; ignora entradas sin título.
 */
export function listProjectAdrsFromSystemSpec(systemSpecGraph: unknown): ProjectAdrListItem[] {
  if (!systemSpecGraph || typeof systemSpecGraph !== "object") return [];
  const adrs = (systemSpecGraph as { adrs?: unknown }).adrs;
  if (!Array.isArray(adrs)) return [];
  const out: ProjectAdrListItem[] = [];
  for (const raw of adrs) {
    if (!raw || typeof raw !== "object") continue;
    const adr = raw as { title?: unknown; decision?: unknown; rationale?: unknown };
    const title = typeof adr.title === "string" ? adr.title.trim() : "";
    if (!title) continue;
    out.push({
      title,
      context: (typeof adr.rationale === "string" ? adr.rationale : "").trim().slice(0, 2000),
      consequence: (typeof adr.decision === "string" ? adr.decision : "").trim().slice(0, 2000),
      status: "Accepted",
    });
  }
  return out;
}

/**
 * Une los ADRs de gobernanza (p. ej. patrones SSOT del wizard) con los del grafo V2, sin duplicar por
 * título (sin distinguir mayúsculas). Los de gobernanza van primero.
 */
export function mergeProjectAdrs(
  fromGovernance: ProjectAdrListItem[],
  fromSystemSpec: ProjectAdrListItem[],
): ProjectAdrListItem[] {
  const seen = new Set(fromGovernance.map((a) => a.title.trim().toLowerCase()));
  const merged = [...fromGovernance];
  for (const adr of fromSystemSpec) {
    const key = adr.title.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(adr);
  }
  return merged;
}
