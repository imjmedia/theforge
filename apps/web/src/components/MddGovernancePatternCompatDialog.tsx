import { useEffect, useState } from "react";
import type { GovernancePatternConflict, GovernancePatternCorrection } from "@theforge/shared-types";
import { applyGovernancePatternChoices } from "@theforge/shared-types/mdd-governance-pattern-compat";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/AlertDialog";

export interface MddGovernancePatternCompatDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  corrections: readonly GovernancePatternCorrection[];
  conflicts?: readonly GovernancePatternConflict[];
  selectedIds?: ReadonlySet<string>;
  /** p. ej. «Continuar y generar MDD» o «Guardar patrones» */
  confirmLabel: string;
  loading?: boolean;
  onConfirm: (resolvedIds?: Set<string>) => void | Promise<void>;
}

export function MddGovernancePatternCompatDialog({
  open,
  onOpenChange,
  corrections,
  conflicts = [],
  selectedIds,
  confirmLabel,
  loading = false,
  onConfirm,
}: MddGovernancePatternCompatDialogProps) {
  const [choices, setChoices] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    const initial: Record<string, string> = {};
    for (const c of conflicts) {
      initial[c.id] = c.recommendedKeepId;
    }
    setChoices(initial);
  }, [open, conflicts]);

  const hasInteractiveConflicts = conflicts.length > 0 && selectedIds && selectedIds.size > 0;

  const handleConfirm = () => {
    if (hasInteractiveConflicts) {
      const resolvedIds = applyGovernancePatternChoices(selectedIds, choices);
      void onConfirm(resolvedIds);
      return;
    }
    void onConfirm();
  };

  return (
    <AlertDialog open={open} onOpenChange={loading ? undefined : onOpenChange}>
      <AlertDialogContent className="max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Patrones SSOT contradictorios detectados</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm text-muted-foreground">
              {hasInteractiveConflicts ? (
                <>
                  <p>
                    Detectamos patrones que se contradicen entre sí. Elige cuál conservar en cada
                    conflicto antes de continuar:
                  </p>
                  <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
                    {conflicts.map((c) => {
                      const chosen = choices[c.id] ?? c.recommendedKeepId;
                      return (
                        <div
                          key={c.id}
                          className="rounded-md border border-border bg-muted/30 p-3 text-foreground"
                        >
                          <p className="mb-2 text-xs text-muted-foreground">{c.reason}</p>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {[
                              { id: c.aId, label: c.aLabel },
                              { id: c.bId, label: c.bLabel },
                            ].map((opt) => {
                              const active = chosen === opt.id;
                              const isRecommended = c.recommendedKeepId === opt.id;
                              return (
                                <label
                                  key={opt.id}
                                  className={`flex cursor-pointer items-center gap-2 rounded border px-2.5 py-2 text-xs transition-colors ${
                                    active
                                      ? "border-primary bg-primary/10 font-medium text-foreground"
                                      : "border-border bg-background/60 text-muted-foreground hover:bg-muted/50"
                                  }`}
                                >
                                  <input
                                    type="radio"
                                    name={`compat-${c.id}`}
                                    value={opt.id}
                                    checked={active}
                                    disabled={loading}
                                    onChange={() =>
                                      setChoices((prev) => ({ ...prev, [c.id]: opt.id }))
                                    }
                                    className="accent-primary"
                                  />
                                  <span className="flex-1">{opt.label}</span>
                                  {isRecommended && (
                                    <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                      Recomendado
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <p>
                    Detectamos combinaciones que no pueden aplicarse a la vez. Ajustamos la
                    selección automáticamente:
                  </p>
                  <ul className="list-disc space-y-2 pl-5 text-foreground/90">
                    {corrections.map((c) => (
                      <li key={`${c.removedId}-${c.keptId}`}>
                        Se desmarcó <strong>{c.removedLabel}</strong> (se mantiene{" "}
                        <strong>{c.keptLabel}</strong>): {c.reason}
                      </li>
                    ))}
                  </ul>
                  <p>¿Deseas continuar con la selección corregida?</p>
                </>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Cancelar</AlertDialogCancel>
          <AlertDialogAction disabled={loading} onClick={handleConfirm}>
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
