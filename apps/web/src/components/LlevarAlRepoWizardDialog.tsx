import { useEffect, useState } from "react";
import { FolderGit2, Loader2, CheckCircle2, AlertCircle, AlertTriangle } from "lucide-react";
import type {
  CompilationMode,
  HandoffProfile,
  SddAnalyzeReport,
  SpecEngineVersion,
} from "@theforge/shared-types";
import {
  fetchSpecDistribution,
  type SpecDistributionResponse,
} from "@/utils/specEngineMigrationApi";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { downloadRepoHandoffFromApi } from "@/utils/downloadRepoHandoff";
import { downloadSpecKitBundleFromApi } from "@/utils/downloadSpecKitBundle";
import { apiFetch, API_BASE } from "@/utils/apiClient";
import { cn } from "@/lib/utils";

interface LlevarAlRepoWizardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  projectName: string;
  hasAgentGovernance: boolean;
  hasMdd: boolean;
  specEngineVersion?: SpecEngineVersion;
  analyzeReport?: SddAnalyzeReport | null;
  onError?: (message: string) => void;
  onSuccess?: (message: string) => void;
}

/**
 * Post-VERDE wizard: export spec-kit bundle + agent governance + IMPLEMENT.md for repo handoff.
 */
export function LlevarAlRepoWizardDialog({
  open,
  onOpenChange,
  projectId,
  projectName,
  hasAgentGovernance,
  hasMdd,
  specEngineVersion = "V1",
  analyzeReport: analyzeReportProp,
  onError,
  onSuccess,
}: LlevarAlRepoWizardDialogProps) {
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<"intro" | "done">("intro");
  const [profile, setProfile] = useState<HandoffProfile>(
    specEngineVersion === "V2" ? "minimal-executable" : "legacy-full",
  );
  const [analyzeReport, setAnalyzeReport] = useState<SddAnalyzeReport | null>(
    analyzeReportProp ?? null,
  );
  const [analyzeLoading, setAnalyzeLoading] = useState(false);
  const [distInfo, setDistInfo] = useState<SpecDistributionResponse | null>(null);
  const [selectedEdition, setSelectedEdition] = useState<string | null>(null);
  const [selectedMode, setSelectedMode] = useState<CompilationMode>("cumulative");

  useEffect(() => {
    setProfile(specEngineVersion === "V2" ? "minimal-executable" : "legacy-full");
  }, [open, specEngineVersion]);

  useEffect(() => {
    if (!open || !projectId || specEngineVersion !== "V2") {
      setDistInfo(null);
      setSelectedEdition(null);
      setSelectedMode("cumulative");
      return;
    }
    const ctrl = new AbortController();
    fetchSpecDistribution(projectId, ctrl.signal)
      .then((res) => {
        setDistInfo(res);
        setSelectedEdition(res.enabled && res.distribution ? res.distribution.defaultEdition : null);
        setSelectedMode("cumulative");
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setDistInfo(null);
      });
    return () => ctrl.abort();
  }, [open, projectId, specEngineVersion]);

  useEffect(() => {
    if (analyzeReportProp) setAnalyzeReport(analyzeReportProp);
  }, [analyzeReportProp]);

  useEffect(() => {
    if (!open || !projectId || analyzeReportProp) return;
    let cancelled = false;
    setAnalyzeLoading(true);
    void (async () => {
      try {
        const r = await apiFetch(`${API_BASE}/projects/${projectId}/analyze`);
        if (!r.ok || cancelled) return;
        setAnalyzeReport((await r.json()) as SddAnalyzeReport);
      } catch {
        /* gate opcional — no bloquear si analyze falla */
      } finally {
        if (!cancelled) setAnalyzeLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, projectId, analyzeReportProp]);

  const analyzeStatus = analyzeReport?.summary.status;
  const distEnabled = specEngineVersion === "V2" && distInfo?.enabled === true && Boolean(distInfo.distribution);
  const distValidationBlocked = distEnabled && Boolean(selectedEdition) && distInfo?.validation.ok === false;
  const handoffBlocked = analyzeStatus === "blocked" || distValidationBlocked;
  const handoffWarnings = analyzeStatus === "warnings";
  const selectedEditionObj = distInfo?.distribution?.editions.find((e) => e.id === selectedEdition);
  const canUseDelta = Boolean(selectedEditionObj && selectedEditionObj.extends.length > 0);

  const handleDownloadFull = async () => {
    if (!projectId || !hasMdd) return;
    if (handoffWarnings) {
      const ok = window.confirm(
        "El análisis SDD reporta advertencias. ¿Descargar handoff de todos modos?",
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      const editionOpts =
        distEnabled && selectedEdition
          ? { edition: selectedEdition, mode: canUseDelta ? selectedMode : "cumulative" }
          : undefined;
      const result = await downloadRepoHandoffFromApi(projectId, projectName, profile, editionOpts);
      if (result.ok) {
        setStep("done");
        onSuccess?.(
          editionOpts
            ? `✅ ZIP repo-handoff descargado (edición ${editionOpts.edition} · ${editionOpts.mode})`
            : profile === "minimal-executable"
              ? "✅ ZIP repo-handoff descargado (minimalista híbrido v2)"
              : "✅ ZIP repo-handoff descargado (spec-kit + gobernanza reconciliada)",
        );
      } else {
        onError?.(result.error ?? "No se pudo generar el bundle de handoff.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSpecOnly = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const result = await downloadSpecKitBundleFromApi(projectId, projectName);
      if (result.ok) onSuccess?.("✅ Bundle spec-kit descargado");
      else onError?.(result.error ?? "No hay contenido MDD para exportar.");
    } finally {
      setBusy(false);
    }
  };

  const handleClose = () => {
    setStep("intro");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent size="lg" className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderGit2 className="h-5 w-5 text-[var(--success)]" aria-hidden />
            Llevar al repo
          </DialogTitle>
          <DialogDescription>
            Exporta la estructura compatible con{" "}
            <a
              href="https://github.com/github/spec-kit"
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              spec-kit
            </a>{" "}
            para implementar en tu repositorio con un agente IDE.
          </DialogDescription>
        </DialogHeader>

        {step === "intro" ? (
          <div className="space-y-3 text-sm text-[var(--foreground)]">
            {analyzeLoading ? (
              <p className="flex items-center gap-2 text-xs text-[color-mix(in_oklch,var(--foreground)_85%,var(--muted-foreground))]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                Verificando consistencia SDD…
              </p>
            ) : null}
            {analyzeStatus === "blocked" ? (
              <div className="flex items-start gap-2 rounded-md bg-[color-mix(in_oklch,var(--destructive)_12%,var(--card))] p-2 text-xs text-[var(--destructive)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>
                  Análisis bloqueado: {analyzeReport?.summary.headline}. Resuelve hallazgos antes del
                  handoff completo.
                </span>
              </div>
            ) : null}
            {handoffWarnings ? (
              <div className="flex items-start gap-2 rounded-md bg-[color-mix(in_oklch,var(--warning)_12%,var(--card))] p-2 text-xs text-[var(--warning)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>{analyzeReport?.summary.headline}</span>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[var(--foreground)]">Perfil de handoff</p>
              <div
                className="grid gap-2 sm:grid-cols-2"
                role="radiogroup"
                aria-label="Perfil de handoff"
              >
                {(
                  [
                    {
                      value: "minimal-executable",
                      title: "Minimalista híbrido v2",
                      description: "contratos + AGENTS.md ≤60L + MCP",
                    },
                    {
                      value: "legacy-full",
                      title: "Completo v1",
                      description: "spec-kit + docs/sdd + gobernanza",
                    },
                  ] as const
                ).map((option) => {
                  const active = profile === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={busy}
                      onClick={() => setProfile(option.value)}
                      className={cn(
                        "flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]",
                        active
                          ? "border-[var(--primary)] bg-[color-mix(in_oklch,var(--primary)_8%,var(--card))]"
                          : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]/45",
                      )}
                    >
                      <span className="text-xs font-semibold text-[var(--foreground)]">
                        {option.title}
                      </span>
                      <span className="text-[11px] leading-tight text-[var(--foreground-muted)]">
                        {option.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {distEnabled && distInfo?.distribution ? (
              <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
                <p className="text-xs font-medium text-[var(--foreground)]">
                  Edición a exportar (ZIP aislado)
                </p>
                {distValidationBlocked ? (
                  <div className="flex items-start gap-2 rounded-md bg-[color-mix(in_oklch,var(--destructive)_12%,var(--card))] p-2 text-xs text-[var(--destructive)]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    <span>
                      Estratificación inválida: {distInfo.validation.errors[0]}. Corrige la frontera en «Ediciones» antes de exportar.
                    </span>
                  </div>
                ) : null}
                <div className="grid gap-1.5 sm:grid-cols-2" role="radiogroup" aria-label="Edición a exportar">
                  {distInfo.distribution.editions.map((ed) => {
                    const active = selectedEdition === ed.id;
                    return (
                      <button
                        key={ed.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={busy}
                        onClick={() => {
                          setSelectedEdition(ed.id);
                          if (ed.extends.length === 0) setSelectedMode("cumulative");
                        }}
                        className={cn(
                          "flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                          active
                            ? "border-[var(--primary)] bg-[color-mix(in_oklch,var(--primary)_8%,var(--card))]"
                            : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]/45",
                        )}
                      >
                        <span className="text-xs font-semibold text-[var(--foreground)]">
                          {ed.name}{" "}
                          <span className="font-mono text-[10px] font-normal text-[var(--muted-foreground)]">
                            ({ed.license})
                          </span>
                        </span>
                        <span className="text-[11px] text-[var(--muted-foreground)]">
                          {ed.repoHint || ed.id}
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedEdition === null}
                    disabled={busy}
                    onClick={() => {
                      setSelectedEdition(null);
                      setSelectedMode("cumulative");
                    }}
                    className={cn(
                      "flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                      selectedEdition === null
                        ? "border-[var(--primary)] bg-[color-mix(in_oklch,var(--primary)_8%,var(--card))]"
                        : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]/45",
                    )}
                  >
                    <span className="text-xs font-semibold text-[var(--foreground)]">Maestro completo</span>
                    <span className="text-[11px] text-[var(--muted-foreground)]">
                      Todas las ediciones (modelo 150 %)
                    </span>
                  </button>
                </div>
                {canUseDelta ? (
                  <div className="flex items-center gap-2 pt-1 text-xs">
                    <span className="text-[var(--muted-foreground)]">Modo:</span>
                    <select
                      value={selectedMode}
                      onChange={(e) => setSelectedMode(e.target.value as CompilationMode)}
                      aria-label="Modo de exportación de edición"
                      className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs"
                    >
                      <option value="cumulative">Acumulativo (app autocontenida)</option>
                      <option value="delta">Solo delta (repo de extensiones)</option>
                    </select>
                  </div>
                ) : null}
              </div>
            ) : null}

            <p className="font-medium">El ZIP incluye:</p>
            {profile === "minimal-executable" ? (
              <>
                <ul className="list-disc space-y-1 pl-5 text-[color-mix(in_oklch,var(--foreground)_90%,var(--muted-foreground))]">
                  <li>
                    <code className="text-xs">AGENTS.md</code> compacto (≤60 líneas) con comandos y
                    rutas de contratos
                  </li>
                  <li>
                    Contratos ejecutables: <code className="text-xs">contracts/schema.sql</code> /{" "}
                    <code className="text-xs">prisma/schema.prisma</code> y{" "}
                    <code className="text-xs">contracts/openapi.yaml</code>
                  </li>
                  <li>
                    <code className="text-xs">SPEC.md</code> +{" "}
                    <code className="text-xs">TASKS.json</code> + configuración MCP (sin{" "}
                    <code className="text-xs">docs/sdd/</code> extenso)
                  </li>
                </ul>
                <p className="text-xs text-[color-mix(in_oklch,var(--foreground)_85%,var(--muted-foreground))]">
                  Descomprime en la raíz del repo destino y abre el proyecto con tu agente IDE
                  usando <code className="text-[10px]">AGENTS.md</code> y MCP.
                </p>
              </>
            ) : (
              <>
                <ul className="list-disc space-y-1 pl-5 text-[color-mix(in_oklch,var(--foreground)_90%,var(--muted-foreground))]">
                  <li>
                    <code className="text-xs">.specify/memory/constitution.md</code> (MDD)
                  </li>
                  <li>
                    <code className="text-xs">specs/NNN-slug/</code> — spec, plan, tasks,
                    contracts…
                  </li>
                  <li>
                    <code className="text-xs">IMPLEMENT.md</code> +{" "}
                    <code className="text-xs">THEFORGE-DOC-CONSUMPTION-GUIDE.md</code>
                  </li>
                  {hasAgentGovernance ? (
                    <li>
                      Gobernanza multi-target: <code className="text-xs">install-targets/</code>,{" "}
                      <code className="text-xs">PROMPT-INICIAL.{"{ide}"}.md</code>, rules/skills
                    </li>
                  ) : (
                    <li className="flex items-start gap-1.5 text-[var(--warning)]">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                      Gobernanza IA no generada — opcional pero recomendada
                    </li>
                  )}
                </ul>
                <p className="text-xs text-[color-mix(in_oklch,var(--foreground)_85%,var(--muted-foreground))]">
                  Descomprime en la raíz del repo destino. Pega{" "}
                  <code className="text-[10px]">PROMPT-INICIAL.{"{tu-ide}"}.md</code> en sesión 0
                  (índice en <code className="text-[10px]">PROMPT-INICIAL.md</code>).
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-sm text-[var(--success)]">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
            Bundle listo. Instala gobernanza según INSTALACION.md si aplica.
          </div>
        )}

        <DialogFooter className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          {step === "intro" ? (
            <>
              <button
                type="button"
                onClick={() => void handleDownloadSpecOnly()}
                disabled={busy || !hasMdd}
                className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium hover:bg-[var(--muted)] disabled:opacity-50"
              >
                Solo spec-kit
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadFull()}
                disabled={busy || !hasMdd || handoffBlocked}
                title={
                  handoffBlocked
                    ? "Resuelve bloqueos del análisis SDD antes de descargar el handoff completo"
                    : undefined
                }
                className={cn(
                  "flex min-h-9 items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold",
                  "bg-[var(--success)] text-[var(--success-foreground)] hover:bg-[color-mix(in_oklch,var(--success)_88%,black)] disabled:opacity-50",
                )}
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    Generando…
                  </>
                ) : (
                  "Descargar handoff completo"
                )}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)]"
            >
              Cerrar
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
