/**
 * @module useCompiledSpec
 * Carga los documentos compilados del motor V2 (`GET /projects/:id/spec-engine/compiled`)
 * para los paneles de solo lectura «Contratos», «Infra (compilada)» y «AGENTS.md».
 */
import type { CompilationMode } from "@theforge/shared-types";
import { useCallback, useEffect, useState } from "react";
import { describeCompiledError } from "@/utils/compiledSpecDocs";
import {
  SpecEngineApiError,
  fetchCompiledSpec,
  type CompiledSpecResponse,
} from "@/utils/specEngineMigrationApi";

export interface UseCompiledSpecResult {
  compiled: CompiledSpecResponse | null;
  loading: boolean;
  /** Mensaje de error real (distinto del estado vacío). */
  error: string | null;
  /** `true` si el API indica que aún no hay especificación compilada (404 / NO_SYSTEM_SPEC_GRAPH). */
  empty: boolean;
  reload: () => void;
}

/**
 * @param projectId - Proyecto V2.
 * @param enabled - Solo consulta cuando el panel es visible y el proyecto es V2.
 * @param refreshKey - Cambiarlo (p. ej. tras migrar o regenerar) fuerza la recarga.
 * @param edition - Edición opcional a proyectar (`null`/`undefined` = vista maestro).
 * @param mode - Modo de proyección (`cumulative` | `delta`) cuando `edition` está presente.
 */
export function useCompiledSpec(
  projectId: string | null,
  enabled: boolean,
  refreshKey: string | number = 0,
  edition?: string | null,
  mode: CompilationMode = "cumulative",
): UseCompiledSpecResult {
  const [compiled, setCompiled] = useState<CompiledSpecResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled || !projectId) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setEmpty(false);
    fetchCompiledSpec(projectId, ctrl.signal, { edition, mode })
      .then((c) => setCompiled(c))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setCompiled(null);
        const status = e instanceof SpecEngineApiError ? e.status : undefined;
        const code = e instanceof SpecEngineApiError ? e.code : undefined;
        const fallback = e instanceof Error ? e.message : "No se pudieron cargar los documentos compilados";
        const d = describeCompiledError(status, code, fallback);
        if (d.empty) setEmpty(true);
        else setError(d.message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId, enabled, refreshKey, edition, mode, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { compiled, loading, error, empty, reload };
}
