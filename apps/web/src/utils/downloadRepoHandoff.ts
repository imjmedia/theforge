import {
  buildSpecKitBundleFiles,
  type AgentGovernanceScaffold,
  type CompilationMode,
  type HandoffProfile,
  type SpecKitBundleFile,
  type SpecKitBundleInput,
} from "@theforge/shared-types";
import { apiFetch, API_BASE } from "./apiClient.js";
import { loadJsZip } from "./loadJsZip.js";
import { readApiErrorMessage } from "./readApiErrorMessage.js";
import { triggerBrowserBlobDownload } from "./triggerBrowserBlobDownload.js";
import { downloadAgentGovernanceZip } from "./downloadAgentGovernanceZip.js";
import { downloadDocumentsZip, type DocumentsForZip } from "./downloadDocumentsZip.js";
import { addSpecKitBundleToZip } from "./downloadSpecKitBundle.js";
import {
  addAgentGovernanceEntriesToZip,
  buildAgentGovernanceZipEntries,
  buildUnifiedHandoffManifest,
  AGENT_GOVERNANCE_ZIP_ROOT,
  normalizeAgentGovernanceZipPath,
} from "./downloadAgentGovernanceZip.js";

export type WorkshopProjectZipKind = "repo-handoff" | "governance-fallback" | "documents" | "none";

export interface DownloadWorkshopProjectZipResult {
  ok: boolean;
  kind: WorkshopProjectZipKind;
  error?: string;
}

export interface DownloadWorkshopProjectZipOptions {
  projectId: string | null | undefined;
  projectName: string;
  hasAgentGovernance: boolean;
  /** Motor de spec del proyecto. En V2 el handoff compilado no depende de la gobernanza. */
  specEngineVersion?: string | null;
  documents: DocumentsForZip;
  governanceScaffold?: AgentGovernanceScaffold | null;
  specKitInput?: SpecKitBundleInput | null;
  fetchGovernanceExport?: (projectId: string) => Promise<AgentGovernanceScaffold | null>;
}

export interface RepoHandoffApiResponse {
  featureDir: string;
  projectName: string;
  handoffProfile?: HandoffProfile;
  edition?: string;
  license?: string;
  compilationMode?: CompilationMode;
  specKitFiles: SpecKitBundleFile[];
  agentGovernance: {
    present: boolean;
    files: Array<{ path: string; content: string }>;
    manifest?: Record<string, unknown>;
  };
}

/** Construye la query y el nombre de archivo ZIP para `repo-handoff` (con edición opcional). */
export function buildRepoHandoffExportRequest(
  projectName: string,
  profile?: HandoffProfile,
  opts?: { edition?: string | null; mode?: CompilationMode },
): { queryString: string; zipName: string } {
  const params = new URLSearchParams();
  if (profile) params.set("profile", profile);
  const edition = opts?.edition?.trim();
  if (edition) {
    params.set("edition", edition);
    if (opts?.mode && opts.mode !== "cumulative") {
      params.set("mode", opts.mode);
    }
  }
  const queryString = params.toString() ? `?${params.toString()}` : "";
  const safeName = (projectName || "workshop").replace(/[^\w\u00C0-\u024F\-]/gi, "-").slice(0, 80);
  const safeEdition = edition ? edition.replace(/[^a-z0-9-]/gi, "-").slice(0, 40) : "";
  const modeSuffix = edition && opts?.mode === "delta" ? "-delta" : "";
  const zipName = safeEdition
    ? `${safeName}-${safeEdition}${modeSuffix}-repo-handoff.zip`
    : `${safeName}-repo-handoff.zip`;
  return { queryString, zipName };
}

/** Descarga ZIP handoff completo (spec-kit + gobernanza aplanada en raíz del ZIP). */
export async function downloadRepoHandoffFromApi(
  projectId: string,
  projectName: string,
  profile?: HandoffProfile,
  opts?: { edition?: string | null; mode?: CompilationMode },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { queryString, zipName } = buildRepoHandoffExportRequest(projectName, profile, opts);
  const r = await apiFetch(
    `${API_BASE}/projects/${projectId.trim()}/export/repo-handoff${queryString}`,
  );
  if (!r.ok) {
    return {
      ok: false,
      error: await readApiErrorMessage(r, "No se pudo exportar el ZIP handoff desde el servidor."),
    };
  }
  let data: RepoHandoffApiResponse;
  try {
    data = (await r.json()) as RepoHandoffApiResponse;
  } catch {
    return { ok: false, error: "Respuesta inválida del servidor al exportar handoff." };
  }
  if (!data.specKitFiles?.length) {
    return { ok: false, error: "El servidor no devolvió archivos spec-kit para el handoff." };
  }

  const JSZip = await loadJsZip();
  const zip = new JSZip();
  addSpecKitBundleToZip(zip, data.specKitFiles);

  if (data.agentGovernance.present && data.agentGovernance.files.length > 0) {
    const manifestFiles = data.agentGovernance.files
      .map((f) => normalizeAgentGovernanceZipPath(f.path))
      .filter((p) => p && p !== "MANIFEST.json");
    const scaffold: AgentGovernanceScaffold = {
      manifest: {
        templateVersion: "2.0.0",
        files: manifestFiles,
        ...(data.agentGovernance.manifest ?? {}),
      },
      files: data.agentGovernance.files.map((f) => ({
        path: f.path,
        content: f.content,
      })),
    };
    const build = buildAgentGovernanceZipEntries(scaffold);
    if (build) {
      const handoffBuild = {
        ...build,
        manifest: {
          ...build.manifest,
          files: buildUnifiedHandoffManifest(build.manifest.files, data.specKitFiles),
        },
      };
      addAgentGovernanceEntriesToZip(zip, handoffBuild, { flattenToZipRoot: true });
    }
  }

  const blob = await zip.generateAsync({ type: "blob" });
  triggerBrowserBlobDownload(blob, zipName);
  return { ok: true };
}

export type WorkshopZipStrategy = "v2-handoff" | "governance-handoff" | "documents";

/** Decide qué ZIP baja el header. En V2 el handoff compilado no depende de la gobernanza. */
export function resolveWorkshopZipStrategy(input: {
  projectId: string | null | undefined;
  hasAgentGovernance: boolean;
  specEngineVersion?: string | null;
}): WorkshopZipStrategy {
  if (!input.projectId?.trim()) return "documents";
  if (input.specEngineVersion === "V2") return "v2-handoff";
  return input.hasAgentGovernance ? "governance-handoff" : "documents";
}

/**
 * Descarga del header Workshop: en V2 siempre el handoff compilado `minimal-executable`;
 * en otros motores, handoff completo (spec-kit + gobernanza + docs/sdd) cuando hay gobernanza; si falla el API, fallback client-side; sin gobernanza, solo documentos planos.
 */
export async function downloadWorkshopProjectZip(
  options: DownloadWorkshopProjectZipOptions,
): Promise<DownloadWorkshopProjectZipResult> {
  const pid = options.projectId?.trim();
  const name = options.projectName || "Workshop";

  // V2: el handoff `minimal-executable` se compila desde el grafo (schema.sql, openapi,
  // AGENTS.md, .env.example, tasks) y no necesita gobernanza generada. Antes, sin ella, el
  // botón caía al ZIP plano de .md sin contratos. Si falla, se informa en vez de degradar.
  const strategy = resolveWorkshopZipStrategy({
    projectId: pid,
    hasAgentGovernance: options.hasAgentGovernance,
    specEngineVersion: options.specEngineVersion,
  });

  if (pid && strategy === "v2-handoff") {
    const apiResult = await downloadRepoHandoffFromApi(pid, name, "minimal-executable");
    if (apiResult.ok) return { ok: true, kind: "repo-handoff" };
    return { ok: false, kind: "none", error: apiResult.error };
  }

  if (pid && strategy === "governance-handoff") {
    const apiResult = await downloadRepoHandoffFromApi(pid, name);
    if (apiResult.ok) {
      return { ok: true, kind: "repo-handoff" };
    }

    if (options.specKitInput) {
      let scaffold = options.governanceScaffold ?? null;
      if (options.fetchGovernanceExport) {
        scaffold = (await options.fetchGovernanceExport(pid)) ?? scaffold;
      }
      if (scaffold) {
        const consumptionGuideContent =
          scaffold.files.find((f) => f.path.endsWith("THEFORGE-DOC-CONSUMPTION-GUIDE.md"))
            ?.content ?? null;
        const zipOk = await downloadAgentGovernanceZip(
          scaffold,
          name,
          buildSpecKitBundleFiles({
            ...options.specKitInput,
            consumptionGuideContent:
              options.specKitInput.consumptionGuideContent ?? consumptionGuideContent,
          }),
        );
        if (zipOk) return { ok: true, kind: "governance-fallback" };
      }
    }

    return { ok: false, kind: "none", error: apiResult.error };
  }

  const docsOk = await downloadDocumentsZip(options.documents, name, {
    specEngineVersion: options.specEngineVersion,
  });
  return {
    ok: docsOk,
    kind: docsOk ? "documents" : "none",
    error: docsOk ? undefined : "No hay documentos con contenido para descargar.",
  };
}

export { AGENT_GOVERNANCE_ZIP_ROOT };
