/**
 * @module useMigrationWatcher
 * Vigila una migración activa del proyecto abierto (p. ej. tras recargar la página o cerrar el diálogo)
 * y avisa al llegar a un estado terminal para que el taller se desbloquee sin recargar.
 * Comparte el polling con el diálogo de migración (`followMigrationStatus`) y, si tras un error de
 * red o el tope de tiempo la migración sigue activa, relanza el seguimiento.
 */
import { useEffect, useRef } from "react";
import { followMigrationStatus } from "@/utils/specEngineMigrationApi";
import { isMigrationActiveStatus, type ActiveSpecEngineMigrationRef } from "@/utils/specEngineMigration";
import { runMigrationWatchLoop } from "@/utils/migrationWatchLoop";

/**
 * Mientras `activeMigration` esté PENDING/RUNNING consulta su estado; al terminar invoca `onSettled`
 * (normalmente `fetchProject(id)`). Si la migración sigue activa tras `onSettled`, vuelve a seguirla.
 */
export function useMigrationWatcher(
  projectId: string | null | undefined,
  activeMigration: ActiveSpecEngineMigrationRef | null | undefined,
  onSettled: () => void | Promise<void>,
): void {
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const migrationId = isMigrationActiveStatus(activeMigration?.status) ? activeMigration!.id : null;
  // Id activo más reciente (lo actualiza cada render): permite saber si, tras `fetchProject`, sigue activa.
  const currentIdRef = useRef<string | null>(migrationId);
  currentIdRef.current = migrationId;

  useEffect(() => {
    if (!projectId || !migrationId) return;
    const ctrl = new AbortController();
    void runMigrationWatchLoop({
      signal: ctrl.signal,
      follow: (signal) => followMigrationStatus(projectId, migrationId, { signal }),
      onSettled: () => onSettledRef.current(),
      isStillActive: () => currentIdRef.current === migrationId,
    });
    return () => ctrl.abort();
  }, [projectId, migrationId]);
}
