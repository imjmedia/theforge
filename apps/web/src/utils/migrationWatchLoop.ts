/**
 * @module migrationWatchLoop
 * Bucle del vigilante de migración: sigue el estado hasta un terminal y, si tras avisar
 * (`onSettled`, normalmente `fetchProject`) la migración sigue activa —por error de red o
 * tope de tiempo del polling—, relanza el seguimiento en vez de dejar el overlay fijo.
 */

/** Dependencias del bucle (inyectables para pruebas). */
export interface MigrationWatchLoopDeps {
  /** Sigue la migración hasta un estado terminal (rechaza ante errores de red o tope de tiempo). */
  follow: (signal: AbortSignal) => Promise<unknown>;
  /** Avisa de que el seguimiento terminó (recarga el proyecto). */
  onSettled: () => void | Promise<void>;
  /** `true` si, tras `onSettled`, el proyecto sigue mostrando esta migración como activa. */
  isStillActive: () => boolean;
  signal: AbortSignal;
  /** Espera entre reintentos (ms). */
  retryDelayMs?: number;
  /** Espera inyectable (pruebas). */
  sleep?: (ms: number) => Promise<void>;
}

/** Pausa entre relanzamientos del seguimiento. */
export const MIGRATION_WATCH_RETRY_DELAY_MS = 5_000;

/** Ejecuta el bucle hasta abortar o hasta que la migración deje de estar activa. */
export async function runMigrationWatchLoop(deps: MigrationWatchLoopDeps): Promise<void> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const delay = deps.retryDelayMs ?? MIGRATION_WATCH_RETRY_DELAY_MS;
  while (!deps.signal.aborted) {
    try {
      await deps.follow(deps.signal);
    } catch {
      if (deps.signal.aborted) return;
    }
    if (deps.signal.aborted) return;
    try {
      await deps.onSettled();
    } catch {
      /* el reintento decide si seguir */
    }
    await sleep(delay);
    if (deps.signal.aborted || !deps.isStillActive()) return;
  }
}
