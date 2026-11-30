/**
 * @module sharedPoller
 * Poller compartido por clave: varios suscriptores (p. ej. el diálogo de migración y el
 * vigilante del taller) comparten UNA sola ejecución de polling en lugar de consultar el
 * mismo recurso en paralelo. La ejecución se aborta cuando se va el último suscriptor.
 */

/** Opciones de un suscriptor. */
export interface SharedPollerSubscription<S> {
  /** Se invoca con cada estado emitido (y con el último ya conocido al suscribirse). */
  onUpdate?: (status: S) => void;
  /** Aborta SOLO esta suscripción (rechaza con `Error("Cancelado por el usuario")`). */
  signal?: AbortSignal;
}

interface Entry<S, R> {
  listeners: Set<(status: S) => void>;
  subscribers: number;
  last?: S;
  promise: Promise<R>;
  ctrl: AbortController;
}

/**
 * Crea un registro de pollers compartidos.
 * @typeParam S - Estado emitido en cada lectura.
 * @typeParam R - Resultado final del polling.
 */
export function createSharedPoller<S, R = S>() {
  const entries = new Map<string, Entry<S, R>>();

  /**
   * Suscribe a la ejecución de `key`; si no hay una en curso, la arranca con `run`.
   * @param run - Ejecuta el polling; debe llamar a `emit` por cada lectura y respetar `signal`.
   */
  function subscribe(
    key: string,
    run: (signal: AbortSignal, emit: (status: S) => void) => Promise<R>,
    sub: SharedPollerSubscription<S> = {},
  ): Promise<R> {
    if (sub.signal?.aborted) return Promise.reject(new Error("Cancelado por el usuario"));

    let entry = entries.get(key);
    if (!entry) {
      const created: Entry<S, R> = {
        listeners: new Set(),
        subscribers: 0,
        ctrl: new AbortController(),
        promise: undefined as unknown as Promise<R>,
      };
      created.promise = run(created.ctrl.signal, (status) => {
        created.last = status;
        for (const l of [...created.listeners]) l(status);
      }).finally(() => {
        if (entries.get(key) === created) entries.delete(key);
      });
      // Evita «unhandled rejection» si todos los suscriptores se fueron antes del rechazo.
      created.promise.catch(() => undefined);
      entries.set(key, created);
      entry = created;
    }
    const current = entry;
    current.subscribers += 1;
    const listener = sub.onUpdate;
    if (listener) {
      current.listeners.add(listener);
      if (current.last !== undefined) listener(current.last);
    }

    return new Promise<R>((resolve, reject) => {
      let settled = false;
      const leave = () => {
        settled = true;
        if (listener) current.listeners.delete(listener);
        sub.signal?.removeEventListener("abort", onAbort);
        current.subscribers -= 1;
      };
      function onAbort() {
        if (settled) return;
        leave();
        if (current.subscribers === 0) {
          // Último suscriptor: se detiene el polling y la siguiente suscripción arranca uno nuevo.
          if (entries.get(key) === current) entries.delete(key);
          current.ctrl.abort();
        }
        reject(new Error("Cancelado por el usuario"));
      }
      sub.signal?.addEventListener("abort", onAbort, { once: true });
      current.promise.then(
        (r) => {
          if (settled) return;
          leave();
          resolve(r);
        },
        (e) => {
          if (settled) return;
          leave();
          reject(e);
        },
      );
    });
  }

  return { subscribe, size: () => entries.size };
}
