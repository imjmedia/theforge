import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  buildMddValidationApplyPrompt,
  compareMddValidationFindings,
  type MddValidationComparison,
  type MddValidationFinding,
  type MddValidationFindingCategory,
  type MddValidationFindingSeverity,
  type MddValidationResponse,
} from "@theforge/shared-types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { apiFetch, API_BASE } from "@/utils/apiClient";
import { readApiErrorMessage } from "@/utils/readApiErrorMessage";
import { useWorkshopStore } from "@/store/workshopStore";
import { cn } from "@/lib/utils";

interface MddV2ValidateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  stageId?: string | null;
}

const CATEGORY_META: Record<
  MddValidationFindingCategory,
  { label: string; badgeClass: string }
> = {
  missing: {
    label: "Faltante",
    badgeClass:
      "border-[color-mix(in_oklch,var(--warning)_45%,var(--border))] bg-[color-mix(in_oklch,var(--warning)_14%,transparent)] text-[var(--foreground)]",
  },
  out_of_scope: {
    label: "Fuera de alcance",
    badgeClass:
      "border-[color-mix(in_oklch,var(--primary)_40%,var(--border))] bg-[color-mix(in_oklch,var(--primary)_12%,transparent)] text-[var(--foreground)]",
  },
  security_data: {
    label: "Seguridad / Datos",
    badgeClass:
      "border-[color-mix(in_oklch,var(--destructive)_45%,var(--border))] bg-[color-mix(in_oklch,var(--destructive)_12%,transparent)] text-[var(--foreground)]",
  },
  improvement: {
    label: "Mejora",
    badgeClass:
      "border-[var(--border)] bg-[color-mix(in_oklch,var(--muted)_65%,transparent)] text-[var(--foreground-subtle)]",
  },
};

const SEVERITY_META: Record<
  MddValidationFindingSeverity,
  { label: string; dotClass: string }
> = {
  high: { label: "Alta", dotClass: "bg-[var(--destructive)]" },
  medium: { label: "Media", dotClass: "bg-[var(--warning)]" },
  low: { label: "Baja", dotClass: "bg-[var(--muted-foreground)]" },
};

/**
 * Validador interactivo HITL del SystemSpecGraph V2 (antes de generar todos los documentos).
 * 1) Al abrir ejecuta chequeo determinista (0 ms, 0 tokens).
 * 2) Bajo demanda ejecuta 1 análisis IA (faltantes, fuera de alcance, seguridad/datos, mejoras).
 * 3) Los checkboxes seleccionados se envían como instrucción estructurada al chat MDD V2.
 * 4) Al terminar se reabre, revalida y muestra qué se resolvió, qué sigue pendiente y qué es nuevo.
 */
export function MddV2ValidateDialog({
  open,
  onOpenChange,
  projectId,
  stageId,
}: MddV2ValidateDialogProps) {
  const [loadingDet, setLoadingDet] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MddValidationResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [extraNotes, setExtraNotes] = useState("");
  const [comparison, setComparison] = useState<MddValidationComparison | null>(null);
  /** Hallazgos previos a la última aplicación, a la espera de compararse con la revalidación. */
  const appliedRef = useRef<{ before: MddValidationFinding[]; selected: MddValidationFinding[] } | null>(null);

  const runValidation = useCallback(
    async (useLlm: boolean) => {
      if (!projectId?.trim()) return;
      if (useLlm) setLoadingAi(true);
      else setLoadingDet(true);
      setError(null);
      try {
        const res = await apiFetch(`${API_BASE}/ai-analysis/mdd/validate-v2`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: projectId.trim(),
            ...(stageId?.trim() ? { stageId: stageId.trim() } : {}),
            useLlm,
          }),
        });
        if (!res.ok) {
          setError(
            await readApiErrorMessage(res, "No se pudo validar el SystemSpecGraph V2."),
          );
          return;
        }
        const data = (await res.json()) as MddValidationResponse;
        setResult(data);
        const applied = appliedRef.current;
        if (applied && !useLlm) {
          appliedRef.current = null;
          setComparison(compareMddValidationFindings(applied.before, applied.selected, data.findings));
        }
        setSelectedIds(
          new Set(data.findings.filter((f) => f.severity === "high").map((f) => f.id)),
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error de red al validar el MDD.");
      } finally {
        setLoadingDet(false);
        setLoadingAi(false);
      }
    },
    [projectId, stageId],
  );

  useEffect(() => {
    if (!open) return;
    setResult(null);
    setComparison(null);
    setSelectedIds(new Set());
    setExtraNotes("");
    setError(null);
    void runValidation(false);
  }, [open, runValidation]);

  const findings = result?.findings ?? [];
  const selectedFindings = useMemo(
    () => findings.filter((f) => selectedIds.has(f.id)),
    [findings, selectedIds],
  );
  const canApply = (selectedFindings.length > 0 || extraNotes.trim().length > 0) && !applying;

  const toggleFinding = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(findings.map((f) => f.id)));
  const selectHigh = () =>
    setSelectedIds(new Set(findings.filter((f) => f.severity === "high").map((f) => f.id)));
  const selectNone = () => setSelectedIds(new Set());

  const handleApplySelected = () => {
    const prompt = buildMddValidationApplyPrompt(selectedFindings, extraNotes);
    if (!prompt) return;
    const applied = { before: findings, selected: selectedFindings };
    const initialStageId = useWorkshopStore.getState().activeStageId;
    setApplying(true);
    onOpenChange(false);
    void useWorkshopStore
      .getState()
      .sendMessage(prompt, "mdd")
      .then(() => {
        const state = useWorkshopStore.getState();
        // Con error, o si se cambió de proyecto/etapa, no hay resultado que comparar: el chat ya muestra el fallo.
        if (state.error || state.projectId !== projectId || state.activeStageId !== initialStageId) return;
        appliedRef.current = applied;
        onOpenChange(true);
      })
      .finally(() => setApplying(false));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--primary)]" aria-hidden />
            Validar MDD (SystemSpecGraph V2)
          </DialogTitle>
          <DialogDescription>
            Revisa faltantes, posible fuera de alcance y mejoras de datos/seguridad antes de
            generar todos los documentos. Marca las casillas que quieras aplicar en una sola pasada.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[color-mix(in_oklch,var(--muted)_40%,var(--card))] px-3 py-2">
            <div className="flex items-center gap-2 text-xs">
              {loadingDet ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--primary)]" aria-hidden />
                  <span>Ejecutando validación estructural…</span>
                </>
              ) : result ? (
                <>
                  {result.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--success)]" aria-hidden />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-[var(--warning)]" aria-hidden />
                  )}
                  <span className="font-semibold text-[var(--foreground)]">
                    Score {result.score}/100
                  </span>
                  <span className="text-[var(--foreground-subtle)]">
                    · {result.deterministicCount} estructurales
                    {result.usedLlm ? ` · ${result.aiCount} por IA` : ""}
                  </span>
                </>
              ) : (
                <span className="text-[var(--foreground-subtle)]">Listo para validar</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void runValidation(true)}
              disabled={loadingDet || loadingAi}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                "border-[color-mix(in_oklch,var(--primary)_45%,var(--border))] bg-[color-mix(in_oklch,var(--primary)_12%,transparent)] text-[var(--foreground)]",
                "hover:bg-[color-mix(in_oklch,var(--primary)_20%,transparent)] disabled:opacity-50",
              )}
            >
              {loadingAi ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden />
              )}
              {loadingAi
                ? "Analizando con IA…"
                : result?.usedLlm
                  ? "Re-analizar con IA"
                  : "Analizar con IA (faltantes, alcance y mejoras)"}
            </button>
          </div>

          {error ? (
            <p
              className="rounded-md border border-[color-mix(in_oklch,var(--destructive)_40%,var(--border))] bg-[color-mix(in_oklch,var(--destructive)_10%,var(--card))] px-3 py-2 text-xs text-[var(--foreground)]"
              role="alert"
            >
              {error}
            </p>
          ) : null}

          {comparison ? (
            <div
              role="status"
              className="space-y-1 rounded-lg border border-[var(--border)] bg-[color-mix(in_oklch,var(--muted)_40%,var(--card))] px-3 py-2 text-xs text-[var(--foreground)]"
            >
              <p className="font-semibold">
                Resultado de aplicar: {comparison.resolved.length} resueltos ·{" "}
                {comparison.pending.length} pendientes · {comparison.introduced.length} nuevos
              </p>
              {comparison.introduced.length > 0 ? (
                <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
                  {comparison.introduced.map((f) => (
                    <li key={f.id}>Nuevo: {f.description}</li>
                  ))}
                </ul>
              ) : null}
              {comparison.unverified.length > 0 ? (
                <p className="text-[11px] text-[var(--foreground-subtle)]">
                  {comparison.unverified.length} de IA sin comprobar: usa «Analizar con IA» para revisarlos.
                </p>
              ) : null}
            </div>
          ) : null}

          {result?.summary ? (
            <p className="text-xs leading-relaxed text-[var(--foreground-subtle)]">
              {result.summary}
            </p>
          ) : null}

          {findings.length > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--foreground-subtle)]">
                <span>
                  {selectedFindings.length} de {findings.length} seleccionados
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={selectHigh} className="underline hover:text-[var(--foreground)]">
                    Solo altas
                  </button>
                  <button type="button" onClick={selectAll} className="underline hover:text-[var(--foreground)]">
                    Todas
                  </button>
                  <button type="button" onClick={selectNone} className="underline hover:text-[var(--foreground)]">
                    Ninguna
                  </button>
                </div>
              </div>

              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {findings.map((finding: MddValidationFinding) => {
                  const checked = selectedIds.has(finding.id);
                  const cat = CATEGORY_META[finding.category];
                  const sev = SEVERITY_META[finding.severity];
                  return (
                    <label
                      key={finding.id}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-xs transition-colors",
                        checked
                          ? "border-[color-mix(in_oklch,var(--primary)_55%,var(--border))] bg-[color-mix(in_oklch,var(--primary)_8%,var(--card))]"
                          : "border-[var(--border)] bg-[var(--card)] hover:bg-[color-mix(in_oklch,var(--muted)_35%,var(--card))]",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFinding(finding.id)}
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--primary)]"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[var(--foreground)]">
                            {finding.title}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium",
                              cat.badgeClass,
                            )}
                          >
                            {cat.label}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] text-[var(--foreground-subtle)]">
                            <span className={cn("h-1.5 w-1.5 rounded-full", sev.dotClass)} aria-hidden />
                            {sev.label}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug text-[var(--foreground-subtle)]">
                          {finding.description}
                        </p>
                        <p className="text-[11px] leading-snug text-[var(--foreground)]">
                          <span className="font-medium">Propuesta:</span> {finding.suggestion}
                        </p>
                        {finding.refs.length > 0 ? (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {finding.refs.map((ref) => (
                              <code
                                key={ref}
                                className="rounded bg-[color-mix(in_oklch,var(--muted)_70%,transparent)] px-1.5 py-0.5 text-[10px] text-[var(--foreground-subtle)]"
                              >
                                {ref}
                              </code>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : !loadingDet && !loadingAi && result ? (
            <div className="rounded-lg border border-[color-mix(in_oklch,var(--success)_35%,var(--border))] bg-[color-mix(in_oklch,var(--success)_8%,var(--card))] px-3 py-2.5 text-xs text-[var(--foreground)]">
              Sin errores estructurales detectados. Puedes ejecutar <strong>Analizar con IA</strong>{" "}
              para revisar posibles faltantes respecto al BRD, alcance extra o mejoras de seguridad.
            </div>
          ) : null}

          <div className="space-y-1">
            <label
              htmlFor="mdd-v2-validate-notes"
              className="block text-[11px] font-medium text-[var(--foreground-subtle)]"
            >
              Notas o ajustes adicionales (opcional)
            </label>
            <textarea
              id="mdd-v2-validate-notes"
              value={extraNotes}
              onChange={(e) => setExtraNotes(e.target.value)}
              rows={2}
              placeholder="Ej. Usa @@unique([tenant_id, user_id]) en Membership y separa DATABASE_URL de DB_SERVICE_ROLE…"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            />
          </div>
        </div>

        <DialogFooter className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium hover:bg-[var(--muted)]"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={handleApplySelected}
            disabled={!canApply}
            className={cn(
              "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold",
              "bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50",
            )}
          >
            Aplicar mejoras seleccionadas
            {selectedFindings.length > 0 ? ` (${selectedFindings.length})` : ""}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
