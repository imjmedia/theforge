/**
 * @fileoverview Diálogo de migración automática V1 → V2 (uno a uno o en bloque) desde la UI.
 * Ejecuta primero una vista previa (`dryRun: true`) para clasificar proyectos elegibles y omitidos,
 * permite seleccionar uno, varios o todos los elegibles, elegir modo (`in-place` o `clone`),
 * lanzar las migraciones y seguir el progreso en vivo por proyecto.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Sparkles, XCircle } from "lucide-react";
import type {
  BulkSpecEngineMigrationResult,
  SpecEngineMigrationMode,
  SpecEngineMigrationStatus,
} from "@theforge/shared-types";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import { cn } from "@/lib/utils";
import { fetchMigrationStatus, runBulkMigration } from "@/utils/specEngineMigrationApi";
import {
  MIGRATION_MODE_TEXT,
  clampProgress,
  describeMigrationPhase,
  describeMigrationStatus,
  isMigrationTerminalStatus,
} from "@/utils/specEngineMigration";

export interface BulkMigrateEngineDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Callback para refrescar el dashboard cuando terminan las migraciones. */
  onCompleted?: () => void | Promise<void>;
}

interface LiveMigrationEntry {
  projectId: string;
  projectName: string;
  targetProjectId: string;
  migrationId: string;
  status: SpecEngineMigrationStatus | null;
  error?: string;
}

export function BulkMigrateEngineDialog({
  open,
  onOpenChange,
  onCompleted,
}: BulkMigrateEngineDialogProps) {
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BulkSpecEngineMigrationResult | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<SpecEngineMigrationMode>("in-place");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [liveEntries, setLiveEntries] = useState<LiveMigrationEntry[]>([]);
  const [failedOnStart, setFailedOnStart] = useState<BulkSpecEngineMigrationResult["failed"]>([]);

  const pollTimerRef = useRef<number | null>(null);
  const completedNotifiedRef = useRef(false);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current != null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadPreview = useCallback(async (signal?: AbortSignal) => {
    setLoadingPreview(true);
    setPreviewError(null);
    try {
      const res = await runBulkMigration({ dryRun: true, mode: "in-place", limit: 200 }, signal);
      setPreview(res);
      setSelectedIds(new Set(res.eligible.map((item) => item.projectId)));
    } catch (err) {
      if (signal?.aborted) return;
      setPreviewError(err instanceof Error ? err.message : "No se pudo analizar los proyectos V1.");
    } finally {
      if (!signal?.aborted) setLoadingPreview(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      stopPolling();
      return;
    }
    const ctrl = new AbortController();
    setSubmitError(null);
    setLiveEntries([]);
    setFailedOnStart([]);
    completedNotifiedRef.current = false;
    void loadPreview(ctrl.signal);
    return () => {
      ctrl.abort();
      stopPolling();
    };
  }, [open, loadPreview, stopPolling]);

  // Polling en vivo mientras haya migraciones activas
  useEffect(() => {
    if (!open || liveEntries.length === 0) return;

    const allTerminal = liveEntries.every(
      (entry) => entry.error || (entry.status != null && isMigrationTerminalStatus(entry.status.status)),
    );
    if (allTerminal) {
      stopPolling();
      if (!completedNotifiedRef.current) {
        completedNotifiedRef.current = true;
        void onCompleted?.();
      }
      return;
    }

    if (pollTimerRef.current != null) return;

    const pollOnce = async () => {
      setLiveEntries((prev) => prev); // mantener ref estable
      const updates = await Promise.all(
        liveEntries.map(async (entry) => {
          if (entry.error || (entry.status && isMigrationTerminalStatus(entry.status.status))) {
            return entry;
          }
          try {
            const st = await fetchMigrationStatus(entry.targetProjectId, entry.migrationId);
            return { ...entry, status: st };
          } catch (err) {
            return {
              ...entry,
              error: err instanceof Error ? err.message : "Error al consultar estado",
            };
          }
        }),
      );
      setLiveEntries(updates);
    };

    pollTimerRef.current = window.setInterval(() => {
      void pollOnce();
    }, 3000);

    return () => stopPolling();
  }, [open, liveEntries, onCompleted, stopPolling]);

  const eligibleList = preview?.eligible ?? [];
  const skippedList = preview?.skipped ?? [];
  const allSelected = eligibleList.length > 0 && selectedIds.size === eligibleList.length;
  const isRunningView = liveEntries.length > 0 || failedOnStart.length > 0;

  const toggleProject = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(eligibleList.map((item) => item.projectId)));
    }
  };

  const handleStartMigration = async () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    setSubmitting(true);
    setSubmitError(null);
    completedNotifiedRef.current = false;
    try {
      const res = await runBulkMigration({
        dryRun: false,
        confirm: true,
        mode,
        projectIds: ids,
        limit: ids.length,
      });
      setFailedOnStart(res.failed);
      setLiveEntries(
        res.started.map((item) => ({
          projectId: item.projectId,
          projectName: item.projectName,
          targetProjectId: item.targetProjectId,
          migrationId: item.migrationId,
          status: null,
        })),
      );
      if (res.started.length === 0) {
        void onCompleted?.();
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "No se pudo iniciar la migración.");
    } finally {
      setSubmitting(false);
    }
  };

  const totalEstimatedTokens = eligibleList
    .filter((item) => selectedIds.has(item.projectId))
    .reduce((acc, item) => acc + item.estimatedTokens, 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--primary)]" aria-hidden />
            Migración automática V1 → V2
          </DialogTitle>
          <DialogDescription>
            Selecciona uno, varios o todos los proyectos V1 elegibles para migrarlos al motor V2 con
            snapshots de rollback automáticos.
          </DialogDescription>
        </DialogHeader>

        {loadingPreview ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--muted-foreground)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Analizando proyectos V1 elegibles...
          </div>
        ) : previewError ? (
          <div className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 p-4 text-sm text-[var(--destructive)]">
            <p className="font-medium">No se pudo cargar la vista previa</p>
            <p className="mt-1 text-xs">{previewError}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => void loadPreview()}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Reintentar
            </Button>
          </div>
        ) : isRunningView ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--foreground)]">
                Progreso por proyecto ({liveEntries.length})
              </p>
              <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                {liveEntries.map((entry) => {
                  const st = entry.status;
                  const pct = st ? clampProgress(st.progress) : 5;
                  const isOk = st?.status === "SUCCEEDED";
                  const isFail = Boolean(entry.error) || st?.status === "FAILED" || st?.status === "CANCELLED";
                  return (
                    <div key={entry.migrationId} className="space-y-1.5 p-3">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium text-[var(--foreground)]">{entry.projectName}</span>
                        <span className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                          {isOk ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" aria-hidden />
                          ) : isFail ? (
                            <XCircle className="h-3.5 w-3.5 text-[var(--destructive)]" aria-hidden />
                          ) : (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--primary)]" aria-hidden />
                          )}
                          {entry.error
                            ? "Error de consulta"
                            : st
                              ? `${describeMigrationStatus(st.status)} · ${describeMigrationPhase(st.phase)}`
                              : "Encolada..."}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--muted)]">
                        <div
                          className={cn(
                            "h-full transition-all duration-300",
                            isOk
                              ? "bg-emerald-500"
                              : isFail
                                ? "bg-[var(--destructive)]"
                                : "bg-[var(--primary)]",
                          )}
                          style={{ width: `${isOk ? 100 : pct}%` }}
                        />
                      </div>
                      {st?.error || entry.error ? (
                        <p className="text-xs text-[var(--destructive)]">{st?.error ?? entry.error}</p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>

            {failedOnStart.length > 0 ? (
              <div className="space-y-1.5 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/5 p-3">
                <p className="text-xs font-semibold text-[var(--destructive)]">
                  No se pudieron iniciar ({failedOnStart.length})
                </p>
                <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--muted-foreground)]">
                  {failedOnStart.map((f) => (
                    <li key={f.projectId}>
                      <span className="font-medium text-[var(--foreground)]">{f.projectName}:</span> {f.error}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Elegibles */}
            {eligibleList.length === 0 ? (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/30 p-4 text-center text-sm text-[var(--muted-foreground)]">
                No hay proyectos V1 elegibles para migrar en este momento.
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)]"
                    />
                    Proyectos elegibles ({selectedIds.size}/{eligibleList.length})
                  </label>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    Estimado: ~{totalEstimatedTokens.toLocaleString("es-MX")} tokens
                  </span>
                </div>

                <div className="max-h-56 divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)]">
                  {eligibleList.map((item) => {
                    const checked = selectedIds.has(item.projectId);
                    const isDirectSwitch = item.estimatedTokens === 0;
                    const isAutoGraph = item.warnings.some((w) => /generará el SystemSpecGraph/i.test(w));
                    return (
                      <label
                        key={item.projectId}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 p-3 transition-colors hover:bg-[var(--muted)]/40",
                          checked && "bg-[var(--primary)]/5",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleProject(item.projectId)}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border)] accent-[var(--primary)]"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="truncate text-sm font-medium text-[var(--foreground)]">
                              {item.projectName}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {isDirectSwitch ? (
                                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                  Cambio directo · 0 tok
                                </span>
                              ) : isAutoGraph ? (
                                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                  Auto-genera grafo · ~{item.estimatedTokens.toLocaleString("es-MX")} tok
                                </span>
                              ) : (
                                <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)]">
                                  Lift asistido · ~{item.estimatedTokens.toLocaleString("es-MX")} tok
                                </span>
                              )}
                            </div>
                          </div>
                          {item.warnings.length > 0 ? (
                            <p className="flex items-start gap-1 text-xs text-[var(--muted-foreground)]">
                              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[var(--warning)]" aria-hidden />
                              <span>{item.warnings[0]}</span>
                            </p>
                          ) : null}
                        </div>
                      </label>
                    );
                  })}
                </div>

                {/* Selector de modo */}
                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  {(["in-place", "clone"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={cn(
                        "rounded-lg border p-3 text-left transition-colors",
                        mode === m
                          ? "border-[var(--primary)] bg-[var(--primary)]/10"
                          : "border-[var(--border)] hover:bg-[var(--muted)]/40",
                      )}
                    >
                      <p className="text-xs font-semibold text-[var(--foreground)]">
                        {MIGRATION_MODE_TEXT[m].label}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                        {MIGRATION_MODE_TEXT[m].description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Omitidos */}
            {skippedList.length > 0 ? (
              <details className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/20 p-3">
                <summary className="cursor-pointer text-xs font-semibold text-[var(--muted-foreground)]">
                  Proyectos omitidos ({skippedList.length})
                </summary>
                <ul className="mt-2 space-y-1.5 text-xs text-[var(--muted-foreground)]">
                  {skippedList.map((s) => (
                    <li key={s.projectId}>
                      <span className="font-medium text-[var(--foreground)]">{s.projectName}:</span>{" "}
                      {s.reasons.join("; ")}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            {submitError ? (
              <p className="text-xs text-[var(--destructive)]">{submitError}</p>
            ) : null}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {isRunningView ? (
            <Button type="button" onClick={() => onOpenChange(false)}>
              Cerrar
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={loadingPreview || submitting || selectedIds.size === 0}
                onClick={() => void handleStartMigration()}
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
                    Iniciando...
                  </>
                ) : selectedIds.size === 1 ? (
                  "Migrar 1 proyecto"
                ) : (
                  `Migrar ${selectedIds.size} proyectos`
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
