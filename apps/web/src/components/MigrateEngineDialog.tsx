/**
 * @fileoverview Diálogo de migración del motor V1 → V2: vista previa (qué se conserva, oculta,
 * obsoletiza y recalcula, bloqueos, avisos y coste), selector de modo, confirmación por nombre,
 * progreso por fase con polling, cancelación, resultado con avisos y «Volver a V1».
 */
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Undo2, XCircle } from "lucide-react";
import type { SpecEngineMigrationMode, SpecEngineMigrationStatus } from "@theforge/shared-types";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@/components/ui";
import { cn } from "@/lib/utils";
import { useMigrationPreview, useSpecEngineMigrationRun } from "@/hooks/useSpecEngineMigration";
import {
  MIGRATION_MODE_TEXT,
  canSubmitMigration,
  isProjectNameConfirmed,
  clampProgress,
  describeMigrationPhase,
  describeMigrationStatus,
  isMigrationActiveStatus,
  suggestMigrationMode,
  summarizeMigrationPreview,
  type ActiveSpecEngineMigrationRef,
} from "@/utils/specEngineMigration";

/** Contexto que recibe `onFinished` al terminar una migración o un rollback. */
export interface MigrationFinishedContext {
  status: SpecEngineMigrationStatus;
  /** Proyecto sobre el que corrió (la copia en modo clone). */
  targetProjectId: string;
  /** Proyecto desde el que se abrió el diálogo. */
  sourceProjectId: string;
  mode: SpecEngineMigrationMode | null;
}

export interface MigrateEngineDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  projectName: string;
  /** Proyecto compartido (sugiere «Clonar como V2»). */
  shared?: boolean;
  /** Migración PENDING/RUNNING existente: el diálogo la sigue en lugar de ofrecer una nueva. */
  activeMigration?: ActiveSpecEngineMigrationRef | null;
  /** Al terminar (cualquier estado terminal): refrescar proyecto y listado. */
  onFinished?: (ctx: MigrationFinishedContext) => void | Promise<void>;
  /** Modo clone: abrir el proyecto nuevo. */
  onOpenProject?: (projectId: string) => void;
}

function SummaryList({ title, items, tone }: { title: string; items: string[]; tone?: "warn" }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className={cn("text-xs font-semibold", tone === "warn" ? "text-[var(--warning)]" : "text-[var(--foreground)]")}>
        {title}
      </p>
      <ul className="list-disc space-y-0.5 pl-5 text-xs text-[var(--muted-foreground)]">
        {items.map((it) => (
          <li key={it}>{it}</li>
        ))}
      </ul>
    </div>
  );
}

/** Diálogo «Migrar a V2». */
export function MigrateEngineDialog({
  open,
  onOpenChange,
  projectId,
  projectName,
  shared = false,
  activeMigration,
  onFinished,
  onOpenProject,
}: MigrateEngineDialogProps) {
  const run = useSpecEngineMigrationRun((status, ctx) => {
    void onFinished?.({ status, targetProjectId: ctx.targetProjectId, sourceProjectId: projectId, mode: ctx.mode });
  });
  const { state } = run;
  const resumedRef = useRef<string | null>(null);

  const followingExisting = !!activeMigration && isMigrationActiveStatus(activeMigration.status);
  const previewEnabled = open && state.stage === "idle" && !followingExisting;
  const { preview, loading: previewLoading, error: previewError, reload } = useMigrationPreview(projectId, previewEnabled);

  const [mode, setMode] = useState<SpecEngineMigrationMode>("in-place");
  const [modeTouched, setModeTouched] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [confirmRollback, setConfirmRollback] = useState(false);

  // Reinicia el formulario cada vez que se abre.
  useEffect(() => {
    if (open) {
      setTypedName("");
      setModeTouched(false);
      setConfirmRollback(false);
    } else if (state.stage !== "starting" && state.stage !== "running" && state.stage !== "rollingBack") {
      // Con una migración en curso se sigue el polling aunque se cierre el diálogo.
      resumedRef.current = null;
      run.reset();
    }
    // `run.reset` es estable; `state.stage` se lee solo al cambiar `open`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Sugiere el modo según la vista previa, salvo que el usuario ya eligiera.
  useEffect(() => {
    if (preview && !modeTouched) {
      setMode(suggestMigrationMode({ hasIntegrationLinks: preview.hasIntegrationLinks, shared }));
    }
  }, [preview, shared, modeTouched]);

  // Reanuda el seguimiento si ya hay una migración activa.
  useEffect(() => {
    if (open && followingExisting && activeMigration && resumedRef.current !== activeMigration.id) {
      resumedRef.current = activeMigration.id;
      void run.resume(projectId, activeMigration.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, followingExisting, activeMigration?.id, projectId]);

  const summary = preview ? summarizeMigrationPreview(preview) : null;
  const busy = state.stage === "starting" || state.stage === "running" || state.stage === "rollingBack";
  const canSubmit = canSubmitMigration({ preview, typedName, projectName, busy, mode });
  const status = state.status;
  const succeeded = state.stage === "finished" && status?.status === "SUCCEEDED";
  const canRollback = succeeded && status?.canRollback === true && state.mode !== "clone";
  const showForm = state.stage === "idle" && !followingExisting;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Migrar a motor V2</DialogTitle>
          <DialogDescription>
            Convierte la especificación de «{projectName}» al SystemSpecGraph. Los documentos V1 se conservan en la base de datos.
          </DialogDescription>
        </DialogHeader>

        {showForm ? (
          <div className="space-y-4">
            {previewLoading ? (
              <div className="flex items-center gap-2 text-sm text-[var(--muted-foreground)]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Analizando el proyecto…
              </div>
            ) : null}
            {previewError ? (
              <div role="alert" className="space-y-2">
                <p className="text-sm text-[var(--destructive)]">{previewError}</p>
                <Button type="button" variant="outline" size="sm" onClick={reload}>
                  Reintentar
                </Button>
              </div>
            ) : null}

            {summary && preview ? (
              <>
                {summary.blockers.length > 0 ? (
                  <div role="alert" className="rounded-md border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 p-3">
                    <SummaryList title="No se puede migrar todavía" items={summary.blockers} />
                  </div>
                ) : null}
                {summary.warnings.length > 0 ? (
                  <div className="rounded-md border border-[var(--warning)]/40 bg-[var(--warning)]/10 p-3">
                    <SummaryList title="Avisos" items={summary.warnings} tone="warn" />
                  </div>
                ) : null}
                {summary.stagesWithPagOlderThanMdd.length > 0 ? (
                  <p className="text-xs text-[var(--warning)]">
                    En la(s) etapa(s) {summary.stagesWithPagOlderThanMdd.join(", ")} el PAG es anterior al MDD: la siembra podría estar desactualizada.
                  </p>
                ) : null}

                <div className="space-y-3 rounded-md border border-[var(--border)] bg-[var(--muted)]/20 p-3">
                  <SummaryList title="Se conserva" items={summary.preserved} />
                  <SummaryList title="Se oculta en V2 (sigue en la base de datos)" items={summary.hidden} />
                  <SummaryList title="Quedará obsoleto: conviene regenerar" items={summary.stale} />
                  <SummaryList title="Se recalcula" items={summary.recalculated} />
                  <p className="text-xs text-[var(--muted-foreground)]">
                    Coste estimado: <span className="font-medium text-[var(--foreground)]">{summary.estimatedTokensLabel} tokens</span>{" "}
                    (una llamada acotada por etapa).
                  </p>
                </div>

                {preview.eligible ? (
                  <>
                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium text-[var(--foreground)]">Modo</legend>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {(["in-place", "clone"] as const).map((m) => {
                          const suggested =
                            m === suggestMigrationMode({ hasIntegrationLinks: preview.hasIntegrationLinks, shared });
                          return (
                            <button
                              key={m}
                              type="button"
                              role="radio"
                              aria-checked={mode === m}
                              onClick={() => {
                                setMode(m);
                                setModeTouched(true);
                              }}
                              className={cn(
                                "flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-colors",
                                mode === m
                                  ? "border-[var(--primary)] bg-[color-mix(in_oklch,var(--primary)_10%,var(--card))] ring-1 ring-[var(--primary)]"
                                  : "border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)]/40",
                              )}
                            >
                              <span className="text-xs font-semibold text-[var(--foreground)]">
                                {MIGRATION_MODE_TEXT[m].label}
                                {suggested && m === "clone" ? " · sugerido" : ""}
                              </span>
                              <span className="text-[10px] leading-tight text-[var(--muted-foreground)]">
                                {MIGRATION_MODE_TEXT[m].description}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                    {mode === "in-place" ? (
                      <div className="space-y-1.5">
                        <label htmlFor="migrate-engine-confirm" className="text-sm font-medium text-[var(--foreground)]">
                          Para confirmar, escribe exactamente «{projectName}»
                        </label>
                        <Input
                          id="migrate-engine-confirm"
                          value={typedName}
                          onChange={(e) => setTypedName(e.target.value)}
                          placeholder={projectName}
                          autoComplete="off"
                        />
                        {typedName.trim().length > 0 && !isProjectNameConfirmed(typedName, projectName) ? (
                          <p className="text-xs text-[var(--muted-foreground)]">
                            El nombre no coincide con «{projectName}» (se distinguen mayúsculas).
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--muted-foreground)]">
                        «Clonar como V2» no modifica este proyecto, así que no pide confirmación por nombre.
                      </p>
                    )}
                  </>
                ) : null}
              </>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3" aria-live="polite">
            {busy || (state.stage === "finished" && !status && !state.error) ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-[var(--foreground)]">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    {state.stage === "rollingBack"
                      ? "Volviendo a V1…"
                      : describeMigrationPhase(status?.phase ?? activeMigration?.phase)}
                  </span>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {status ? describeMigrationStatus(status.status) : "En cola"} · {clampProgress(status?.progress)}%
                  </span>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-[var(--muted)]"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={clampProgress(status?.progress)}
                >
                  <div
                    className="h-full bg-[var(--primary)] transition-all"
                    style={{ width: `${clampProgress(status?.progress)}%` }}
                  />
                </div>
                <p className="text-xs text-[var(--muted-foreground)]">
                  Puedes cerrar este diálogo: la migración sigue en el servidor y el taller permanece bloqueado hasta que termine.
                </p>
              </div>
            ) : null}

            {state.stage === "finished" && status ? (
              <div
                className={cn(
                  "flex items-start gap-2 rounded-md border p-3 text-sm",
                  status.status === "SUCCEEDED" || status.status === "ROLLED_BACK"
                    ? "border-[var(--success,var(--primary))]/40"
                    : "border-[var(--destructive)]/40 bg-[var(--destructive)]/10",
                )}
              >
                {status.status === "SUCCEEDED" || status.status === "ROLLED_BACK" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--destructive)]" aria-hidden />
                )}
                <div className="space-y-1">
                  <p className="font-medium text-[var(--foreground)]">{describeMigrationStatus(status.status)}</p>
                  {status.status === "SUCCEEDED" ? (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {state.mode === "clone"
                        ? "Se creó una copia del proyecto con el motor V2; este proyecto no cambió."
                        : "El proyecto ya usa el motor V2. Regenera los documentos obsoletos cuando quieras."}
                    </p>
                  ) : null}
                  {status.error ? <p className="text-xs text-[var(--destructive)]">{status.error}</p> : null}
                </div>
              </div>
            ) : null}

            {status && status.warnings.length > 0 ? (
              <div className="rounded-md border border-[var(--warning)]/40 bg-[var(--warning)]/10 p-3">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--warning)]">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                  Avisos de la migración
                </p>
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-[var(--muted-foreground)]">
                  {status.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {state.error ? (
              <p role="alert" className="text-sm text-[var(--destructive)]">
                {state.error}
              </p>
            ) : null}

            {confirmRollback && canRollback ? (
              <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--muted)]/20 p-3">
                <p className="text-sm text-[var(--foreground)]">
                  ¿Volver a V1? Se restauran las etapas tal como estaban antes de migrar y se recalculan semáforo y estimación.
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      setConfirmRollback(false);
                      if (status) void run.rollback(state.targetProjectId ?? projectId, status.id);
                    }}
                  >
                    Sí, volver a V1
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setConfirmRollback(false)}>
                    No
                  </Button>
                </div>
              </div>
            ) : null}

            {state.rollbackNeedsForce && status ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => void run.rollback(state.targetProjectId ?? projectId, status.id, true)}
              >
                Volver a V1 y descartar las ediciones posteriores
              </Button>
            ) : null}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          {showForm ? (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="button" disabled={!canSubmit} onClick={() => void run.start(projectId, mode)}>
                {state.stage === "starting" ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    Iniciando…
                  </>
                ) : mode === "clone" ? (
                  "Clonar como V2"
                ) : (
                  "Migrar a V2"
                )}
              </Button>
            </>
          ) : (
            <>
              {state.stage === "running" && status && isMigrationActiveStatus(status.status) ? (
                <Button type="button" variant="outline" onClick={() => void run.cancel()}>
                  Cancelar migración
                </Button>
              ) : null}
              {canRollback && !confirmRollback ? (
                <Button type="button" variant="outline" onClick={() => setConfirmRollback(true)}>
                  <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
                  Volver a V1
                </Button>
              ) : null}
              {succeeded && state.mode === "clone" && state.targetProjectId && onOpenProject ? (
                <Button
                  type="button"
                  onClick={() => {
                    onOpenProject(state.targetProjectId!);
                    onOpenChange(false);
                  }}
                >
                  Abrir proyecto V2
                </Button>
              ) : null}
              <Button type="button" variant={succeeded ? "default" : "outline"} onClick={() => onOpenChange(false)}>
                {state.stage === "finished" ? "Cerrar" : "Ocultar"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
