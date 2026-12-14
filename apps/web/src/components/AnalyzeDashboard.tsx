import { useEffect, useState } from "react";
import { Loader2, BarChart3, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import type { SddAnalyzeReport } from "@theforge/shared-types";
import { apiFetch, API_BASE } from "@/utils/apiClient";
import { cn } from "@/lib/utils";
import {
  categorizeSddAnalyzeGap,
  SDD_GAP_CATEGORY_LABEL,
  type SddGapCategory,
} from "@/utils/sddAnalyzeGapCategory";

interface AnalyzeDashboardProps {
  projectId: string;
  className?: string;
  onReportLoaded?: (report: SddAnalyzeReport) => void;
}

const STATUS_STYLES = {
  ok: { icon: CheckCircle2, color: "text-[var(--success)]", label: "OK" },
  warnings: { icon: AlertTriangle, color: "text-[var(--warning)]", label: "Advertencias" },
  blocked: { icon: XCircle, color: "text-[var(--destructive)]", label: "Bloqueado" },
} as const;

/** Cross-artifact analyze dashboard (`/speckit.analyze` equivalent). */
export function AnalyzeDashboard({ projectId, className, onReportLoaded }: AnalyzeDashboardProps) {
  const [report, setReport] = useState<SddAnalyzeReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const r = await apiFetch(`${API_BASE}/projects/${projectId}/analyze`);
      if (!r.ok) {
        const text = await r.text().catch(() => "");
        throw new Error(text.slice(0, 200) || `HTTP ${r.status}`);
      }
      const loaded = (await r.json()) as SddAnalyzeReport;
      setReport(loaded);
      onReportLoaded?.(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchReport();
  }, [projectId]);

  if (loading && !report) {
    return (
      <div className={cn("flex items-center gap-2 p-4 text-sm", className)}>
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Analizando artefactos…
      </div>
    );
  }

  if (error) {
    return (
      <div className={cn("space-y-2 p-4 text-sm text-[var(--destructive)]", className)}>
        <p>{error}</p>
        <button
          type="button"
          onClick={() => void fetchReport()}
          className="text-xs underline"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (!report) return null;

  const accuracy = report.accuracy;

  const statusCfg = STATUS_STYLES[report.summary.status];
  const StatusIcon = statusCfg.icon;

  const gapsByCategory = report.crossArtifactGaps.reduce<Record<SddGapCategory, string[]>>(
    (acc, gap) => {
      const cat = categorizeSddAnalyzeGap(gap);
      if (!acc[cat]) acc[cat] = [];
      acc[cat].push(gap);
      return acc;
    },
    {} as Record<SddGapCategory, string[]>,
  );

  type TileState = "ok" | "missing" | "na" | "optional";
  const tileState = (
    a: { present: boolean; notApplicable?: boolean; optional?: boolean } | undefined,
  ): TileState => {
    if (a?.notApplicable) return "na";
    if (a?.present) return "ok";
    return a?.optional ? "optional" : "missing";
  };
  const isV2 = report.specEngine === "V2";

  const artifactTiles: Array<[string, TileState, number]> = [
    ["MDD", tileState(report.artifacts.mdd), report.artifacts.mdd.wordCount],
    ["Spec", tileState(report.artifacts.spec), report.artifacts.spec.wordCount],
    ["Plan", tileState(report.artifacts.blueprint), report.artifacts.blueprint.wordCount],
    ["Casos", tileState(report.artifacts.useCases), report.artifacts.useCases?.wordCount ?? 0],
    ["H.U.", tileState(report.artifacts.userStories), report.artifacts.userStories?.wordCount ?? 0],
    ["Tasks", tileState(report.artifacts.tasks), report.artifacts.tasks.totalTasks],
    ["API", tileState(report.artifacts.apiContracts), report.artifacts.apiContracts.wordCount],
    ["Flujos", tileState(report.artifacts.logicFlows), report.artifacts.logicFlows.wordCount],
    ["UX", tileState(report.artifacts.uxUiGuide), report.artifacts.uxUiGuide?.wordCount ?? 0],
    ["Infra", tileState(report.artifacts.infra), report.artifacts.infra.wordCount],
    [
      "Gov IA",
      tileState(report.artifacts.agentGovernance),
      report.artifacts.agentGovernance?.fileCount ?? 0,
    ],
  ];
  const TILE_MARK: Record<TileState, string> = { ok: "✓", missing: "—", na: "N/A", optional: "opcional" };

  return (
    <div className={cn("space-y-4 p-4 text-sm", className)}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden />
          <div>
            <p className="font-semibold">Analizar — consistencia SDD</p>
            <p className="text-xs text-[color-mix(in_oklch,var(--foreground)_85%,var(--muted-foreground))]">
              {report.featureDir}
              {isV2 ? " · motor V2" : ""} · semáforo {report.semaphore ?? "—"}
              {accuracy
                ? ` · exactitud docs ${accuracy.docScore}% / tasks ${accuracy.taskScore}%`
                : ""}
              {accuracy?.codegenReady ? " · codegen ready" : ""}
              {accuracy?.hardGateBlocked ? " · hard gate" : ""}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void fetchReport()}
          disabled={loading}
          className="text-xs text-[var(--primary)] underline disabled:opacity-50"
        >
          Actualizar
        </button>
      </div>

      <div className="flex items-center gap-2 rounded-lg bg-[color-mix(in_oklch,var(--muted)_40%,var(--card))] p-3">
        <StatusIcon className={cn("h-5 w-5 shrink-0", statusCfg.color)} aria-hidden />
        <div>
          <p className={cn("font-semibold", statusCfg.color)}>
            {statusCfg.label} — score {report.summary.score}
          </p>
          <p className="text-xs">{report.summary.headline}</p>
        </div>
      </div>

      {report.systemSpec ? (
        <div
          className={cn(
            "rounded-lg px-3 py-2 text-xs",
            report.systemSpec.valid
              ? "bg-[color-mix(in_oklch,var(--success)_10%,var(--card))]"
              : "bg-[color-mix(in_oklch,var(--destructive)_10%,var(--card))]",
          )}
        >
          <p className="font-semibold">Grafo V2 (SystemSpecGraph)</p>
          <p>
            {report.systemSpec.present
              ? `${report.systemSpec.valid ? "Válido ✓" : `${report.systemSpec.errorCount} error(es) ✗`} · ${report.systemSpec.entityCount} entidades · ${report.systemSpec.endpointCount} endpoints · ${report.systemSpec.screenCount} pantallas`
              : "Ausente — genera el MDD V2"}
            {report.systemSpec.quality != null ? ` · calidad ${report.systemSpec.quality}` : ""}
            {report.systemSpec.warningCount > 0 ? ` · ${report.systemSpec.warningCount} aviso(s)` : ""}
          </p>
        </div>
      ) : null}

      {accuracy ? (
        <div
          className={cn(
            "rounded-lg px-3 py-2 text-xs",
            accuracy.codegenReady
              ? "bg-[color-mix(in_oklch,var(--success)_10%,var(--card))]"
              : "bg-[color-mix(in_oklch,var(--warning)_12%,var(--card))]",
          )}
        >
          <p className="font-semibold">Exactitud cascada (umbral 90%)</p>
          <p>
            Docs {accuracy.docScore}% {accuracy.docOk ? "✓" : "✗"} · Tasks {accuracy.taskScore}%{" "}
            {accuracy.taskOk ? "✓" : "✗"}
            {accuracy.hardGateEnabled ? " · hard gate ON" : ""}
          </p>
          {accuracy.topGaps.length > 0 ? (
            <ul className="mt-1 list-inside list-disc opacity-90">
              {accuracy.topGaps.slice(0, 4).map((g) => (
                <li key={g.slice(0, 80)}>{g}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 lg:grid-cols-4">
        {artifactTiles.map(([label, state, meta]) => (
          <div
            key={label}
            className={cn(
              "rounded-md px-2 py-1.5",
              state === "ok" && "bg-[color-mix(in_oklch,var(--success)_12%,var(--card))]",
              state === "missing" && "bg-[color-mix(in_oklch,var(--destructive)_10%,var(--card))]",
              (state === "na" || state === "optional") &&
                "bg-[color-mix(in_oklch,var(--muted)_45%,var(--card))] text-[var(--muted-foreground)]",
            )}
            title={
              state === "na"
                ? "No aplica en el motor V2: el contrato se compila del grafo"
                : meta > 0
                  ? `${meta} ${label === "Tasks" ? "ítems" : "palabras"}`
                  : undefined
            }
          >
            <span className="font-medium">{label}</span>
            <span className="ml-1 opacity-80">{TILE_MARK[state]}</span>
          </div>
        ))}
      </div>

      {report.phase0Bridge?.phase0Present ? (
        <div
          className={cn(
            "rounded-lg px-3 py-2 text-xs",
            report.phase0Bridge.ok
              ? "bg-[color-mix(in_oklch,var(--success)_10%,var(--card))]"
              : "bg-[color-mix(in_oklch,var(--warning)_12%,var(--card))]",
          )}
        >
          <p className="font-semibold">Trazabilidad Phase0 → BRD / Spec</p>
          <p className="text-[color-mix(in_oklch,var(--foreground)_88%,var(--muted-foreground))]">
            {report.phase0Bridge.ok
              ? "Conceptos de Paso 0 reflejados en BRD y Spec."
              : `${report.phase0Bridge.gapCount} brecha(s) entre borrador Phase0 y documentos downstream.`}
          </p>
        </div>
      ) : null}

      {report.artifacts.agentGovernance ? (
        <div className="rounded-lg border border-[var(--border)] p-3 text-xs">
          <p className="mb-1 font-semibold">Gobernanza IA</p>
          {report.artifacts.agentGovernance.compiledFromGraph ? (
            <p>
              {report.artifacts.agentGovernance.present
                ? "AGENTS.md compilado del grafo V2 (sin espejos docs/sdd)."
                : "Sin grafo V2: AGENTS.md no se puede compilar."}
            </p>
          ) : (
          <p>
            Archivos: {report.artifacts.agentGovernance.fileCount}
            {report.artifacts.agentGovernance.pathAlignmentOk ? (
              <span className="ml-2 text-[var(--success)]">· espejos docs/sdd OK</span>
            ) : (
              <span className="ml-2 text-[var(--warning)]">· espejos incompletos</span>
            )}
          </p>
          )}
          {report.artifacts.agentGovernance.missingRequiredPaths.length > 0 ? (
            <ul className="mt-1 list-inside list-disc text-[var(--warning)]">
              {report.artifacts.agentGovernance.missingRequiredPaths.slice(0, 5).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {report.artifacts.tasks.present ? (
        <p className="text-xs text-[color-mix(in_oklch,var(--foreground)_90%,var(--muted-foreground))]">
          Tasks: {report.artifacts.tasks.openTasks} abiertas / {report.artifacts.tasks.totalTasks} total
          {report.artifacts.tasks.parallelizableOpen > 0
            ? ` · ${report.artifacts.tasks.parallelizableOpen} paralelizables [P]`
            : ""}
        </p>
      ) : null}

      {report.artifacts.spec.clarificationMarkerCount > 0 ? (
        <p className="text-xs text-[var(--warning)]">
          {report.artifacts.spec.clarificationMarkerCount} marcador(es) [NEEDS CLARIFICATION] en Spec
        </p>
      ) : null}

      {report.crossArtifactGaps.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold">Hallazgos ({report.crossArtifactGaps.length})</p>
          {(Object.keys(gapsByCategory) as SddGapCategory[])
            .filter((cat) => (gapsByCategory[cat]?.length ?? 0) > 0)
            .map((cat) => (
              <div key={cat}>
                <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                  {SDD_GAP_CATEGORY_LABEL[cat]}
                </p>
                <ul className="max-h-32 space-y-0.5 overflow-y-auto text-xs text-[color-mix(in_oklch,var(--foreground)_90%,var(--muted-foreground))]">
                  {gapsByCategory[cat]!.map((g) => (
                    <li key={g} className="list-inside list-disc">
                      {g}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      ) : null}
    </div>
  );
}
