/**
 * @fileoverview Avisos de la migración V1 → V2 en el taller: banner descartable que invita a
 * migrar (proyectos V1 no LEGACY) y overlay de bloqueo mientras hay una migración en curso.
 */
import { useCallback, useState } from "react";
import { Loader2, Rocket, X } from "lucide-react";
import { Button } from "@/components/ui";
import {
  describeMigrationPhase,
  readMigrationBannerDismissed,
  shouldShowMigrationBanner,
  writeMigrationBannerDismissed,
  type ActiveSpecEngineMigrationRef,
} from "@/utils/specEngineMigration";

export interface EngineMigrationBannerProps {
  projectId: string;
  specEngineVersion?: "V1" | "V2" | null;
  projectType?: string | null;
  activeMigration?: ActiveSpecEngineMigrationRef | null;
  onOpenMigrate: () => void;
}

/** Banner descartable «Migra a V2» (el descarte se recuerda por proyecto en localStorage). */
export function EngineMigrationBanner({
  projectId,
  specEngineVersion,
  projectType,
  activeMigration,
  onOpenMigrate,
}: EngineMigrationBannerProps) {
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const dismissed = dismissedIds.includes(projectId) || readMigrationBannerDismissed(projectId);
  const dismiss = useCallback(() => {
    writeMigrationBannerDismissed(projectId);
    setDismissedIds((ids) => [...ids, projectId]);
  }, [projectId]);

  if (!shouldShowMigrationBanner({ specEngineVersion, projectType, activeMigration, dismissed })) return null;
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color-mix(in_oklch,var(--primary)_35%,var(--border))] bg-[color-mix(in_oklch,var(--primary)_8%,transparent)] px-4 py-2">
      <p className="flex min-w-0 items-center gap-2 text-sm text-[var(--foreground)]">
        <Rocket className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden />
        <span>
          Este proyecto usa el motor V1. Migra a V2 para compilar contratos, infraestructura y AGENTS.md desde una única especificación.
        </span>
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Button type="button" size="sm" onClick={onOpenMigrate}>
          Migrar a V2
        </Button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Descartar aviso de migración"
          className="rounded p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

export interface EngineMigrationLockOverlayProps {
  activeMigration: ActiveSpecEngineMigrationRef;
  onShowProgress: () => void;
}

/** Cubre el área de trabajo (el contenedor debe ser `relative`) mientras la migración está en curso. */
export function EngineMigrationLockOverlay({ activeMigration, onShowProgress }: EngineMigrationLockOverlayProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-[color-mix(in_oklch,var(--background)_82%,transparent)] p-6 text-center backdrop-blur-[1px]"
    >
      <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" aria-hidden />
      <p className="text-sm font-medium text-[var(--foreground)]">Migración a V2 en curso</p>
      <p className="max-w-sm text-xs text-[var(--muted-foreground)]">
        {describeMigrationPhase(activeMigration.phase)}. Generar y editar está deshabilitado hasta que termine.
      </p>
      <Button type="button" size="sm" variant="outline" onClick={onShowProgress}>
        Ver progreso
      </Button>
    </div>
  );
}
