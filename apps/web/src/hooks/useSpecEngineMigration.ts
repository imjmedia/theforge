/**
 * @module useSpecEngineMigration
 * Hooks de la migración V1 → V2: carga de la vista previa y ejecución con polling
 * (iniciar, reanudar una migración activa, cancelar, volver a V1).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  SpecEngineMigrationMode,
  SpecEngineMigrationPreview,
  SpecEngineMigrationStatus,
} from "@theforge/shared-types";
import {
  SpecEngineApiError,
  cancelMigration,
  fetchMigrationPreview,
  followMigrationStatus,
  pollMigrationStatus,
  rollbackMigration,
  startMigration,
} from "@/utils/specEngineMigrationApi";

/** Intentos de lectura tras pedir rollback (≈ 2 min con intervalo de 2 s). */
const ROLLBACK_POLL_ATTEMPTS = 60;

function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Carga la vista previa de migración cuando `enabled` (diálogo abierto). */
export function useMigrationPreview(projectId: string | null, enabled: boolean) {
  const [preview, setPreview] = useState<SpecEngineMigrationPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled || !projectId) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchMigrationPreview(projectId, ctrl.signal)
      .then((p) => setPreview(p))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setPreview(null);
        setError(errorMessage(e, "No se pudo obtener la vista previa"));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId, enabled, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { preview, loading, error, reload };
}

export type MigrationRunStage = "idle" | "starting" | "running" | "finished" | "rollingBack";

export interface MigrationRunState {
  stage: MigrationRunStage;
  migrationId: string | null;
  /** Proyecto sobre el que corre la migración (la copia en modo clone). */
  targetProjectId: string | null;
  mode: SpecEngineMigrationMode | null;
  status: SpecEngineMigrationStatus | null;
  error: string | null;
  /** `true` si el rollback pidió `force` (ediciones posteriores a la migración). */
  rollbackNeedsForce: boolean;
}

const INITIAL: MigrationRunState = {
  stage: "idle",
  migrationId: null,
  targetProjectId: null,
  mode: null,
  status: null,
  error: null,
  rollbackNeedsForce: false,
};

/** Ejecuta la migración y hace polling de su estado; `onFinished` se invoca al llegar a un estado terminal. */
export function useSpecEngineMigrationRun(
  onFinished?: (status: SpecEngineMigrationStatus, ctx: { targetProjectId: string; mode: SpecEngineMigrationMode | null }) => void,
) {
  const [state, setState] = useState<MigrationRunState>(INITIAL);
  const abortRef = useRef<AbortController | null>(null);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  useEffect(() => () => abortRef.current?.abort(), []);

  const follow = useCallback(
    async (targetProjectId: string, migrationId: string, mode: SpecEngineMigrationMode | null) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setState((s) => ({ ...s, stage: "running", migrationId, targetProjectId, mode, error: null }));
      try {
        // Polling compartido con el vigilante del taller (una sola consulta por ciclo).
        const final = await followMigrationStatus(targetProjectId, migrationId, {
          signal: ctrl.signal,
          onUpdate: (status) => setState((s) => ({ ...s, status })),
        });
        setState((s) => ({ ...s, stage: "finished", status: final }));
        onFinishedRef.current?.(final, { targetProjectId, mode });
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setState((s) => ({ ...s, stage: "finished", error: errorMessage(e, "Error al seguir la migración") }));
      }
    },
    [],
  );

  /** Encola la migración y empieza a seguirla. */
  const start = useCallback(
    async (projectId: string, mode: SpecEngineMigrationMode) => {
      setState({ ...INITIAL, stage: "starting", mode });
      try {
        const res = await startMigration(projectId, mode);
        await follow(res.projectId, res.migrationId, mode);
      } catch (e) {
        setState({ ...INITIAL, error: errorMessage(e, "No se pudo iniciar la migración") });
      }
    },
    [follow],
  );

  /** Sigue una migración ya activa (p. ej. al reabrir el diálogo o tras recargar). */
  const resume = useCallback(
    (projectId: string, migrationId: string) => follow(projectId, migrationId, null),
    [follow],
  );

  /** Pide cancelar; el polling en curso observará el estado CANCELLED. */
  const cancel = useCallback(async () => {
    const { targetProjectId, migrationId } = state;
    if (!targetProjectId || !migrationId) return;
    try {
      await cancelMigration(targetProjectId, migrationId);
    } catch (e) {
      setState((s) => ({ ...s, error: errorMessage(e, "No se pudo cancelar la migración") }));
    }
  }, [state]);

  /** Vuelve a V1 (rollback). Con 409 por ediciones posteriores marca `rollbackNeedsForce`. */
  const rollback = useCallback(
    async (projectId: string, migrationId: string, force = false) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setState((s) => ({ ...s, stage: "rollingBack", migrationId, targetProjectId: projectId, error: null }));
      try {
        await rollbackMigration(projectId, migrationId, force);
        const final = await pollMigrationStatus(projectId, migrationId, {
          signal: ctrl.signal,
          until: (st) => st.status === "ROLLED_BACK",
          maxAttempts: ROLLBACK_POLL_ATTEMPTS,
          onUpdate: (status) => setState((s) => ({ ...s, status })),
        });
        setState((s) => ({ ...s, stage: "finished", status: final }));
        onFinishedRef.current?.(final, { targetProjectId: projectId, mode: null });
      } catch (e) {
        if (ctrl.signal.aborted) return;
        const needsForce =
          e instanceof SpecEngineApiError && e.status === 409 && e.code === "SPEC_ENGINE_ROLLBACK_EDITED_AFTER";
        setState((s) => ({
          ...s,
          stage: "finished",
          rollbackNeedsForce: needsForce,
          error: needsForce
            ? "Una etapa se editó después de migrar. Volver a V1 descartaría esas ediciones."
            : errorMessage(e, "No se pudo volver a V1"),
        }));
      }
    },
    [],
  );

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setState(INITIAL);
  }, []);

  return { state, start, resume, cancel, rollback, reset };
}
