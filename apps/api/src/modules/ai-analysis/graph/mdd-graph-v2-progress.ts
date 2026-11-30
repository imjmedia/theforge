/**
 * @module mdd-graph-v2-progress
 * @fileoverview Traduce el stream de LangGraph del pipeline MDD v2 a eventos `progress` (activo al iniciar, hecho al terminar).
 */
import type { MddV2State } from "./mdd-graph-v2.js";
import { buildMddStreamProgressEvent } from "../utils/mdd-stream-progress.util.js";

/** Orden fijo de los nodos del pipeline v2. */
export const MDD_V2_NODE_ORDER = [
  "clarifier",
  "architect_structured",
  "deterministic_compiler",
  "domain_auditor",
] as const;

export type MddV2ProgressEvent = ReturnType<typeof buildMddStreamProgressEvent>;

/**
 * Consume `graph.stream(..., { streamMode: ["updates", "values"] })` del grafo v2 y emite:
 * `progress` activo del primer nodo antes de leer el stream, y por cada nodo terminado su `progress` hecho
 * seguido del activo del siguiente (el que reporta `takePendingNodeStart`, o el siguiente en el orden fijo).
 *
 * @param stream - Stream de LangGraph en modos `updates` y `values`.
 * @param takePendingNodeStart - Nodo recién iniciado según `createMddNodeStartTracker` (o `null`).
 * @returns (valor de retorno del generador) el último estado completo del grafo.
 */
export async function* streamMddV2Progress(
  stream: AsyncIterable<unknown>,
  takePendingNodeStart: () => string | null,
  initial: MddV2State,
): AsyncGenerator<MddV2ProgressEvent, MddV2State, undefined> {
  let final = initial;
  let lastActive: string | null = null;
  const order: readonly string[] = MDD_V2_NODE_ORDER;
  const activate = (node: string | null | undefined): MddV2ProgressEvent | null => {
    if (!node || node === lastActive) return null;
    lastActive = node;
    return buildMddStreamProgressEvent(node, "active");
  };

  const first = activate(order[0]);
  if (first) yield first;
  for await (const raw of stream) {
    const [mode, data] = Array.isArray(raw) ? (raw as [string, unknown]) : ["values", raw];
    if (!data || typeof data !== "object") continue;
    if (mode === "values") {
      final = data as MddV2State;
      continue;
    }
    const node = Object.keys(data as Record<string, unknown>)[0];
    if (!node) continue;
    yield buildMddStreamProgressEvent(node, "done");
    const idx = order.indexOf(node);
    const next = activate(takePendingNodeStart() ?? (idx >= 0 ? order[idx + 1] : undefined));
    if (next) yield next;
  }
  return final;
}
