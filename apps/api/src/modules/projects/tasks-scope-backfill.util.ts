/**
 * @fileoverview Parche determinista de `target_files` en tasks generadas por el redactor.
 *
 * El redactor LLM a veces omite `target_files`/`scope` aunque el planner ya dio
 * `targetFilesHint` para ese ítem. Esa información está en el plan, así que se inyecta sin
 * otra llamada al modelo. Nunca inventa rutas: sin pista en el plan, la task no se toca.
 *
 * @copyright 2026 Jorge Correa
 * @license Apache-2.0
 */
import type { TasksGenerationPlan } from "@theforge/shared-types";

export type TasksScopeBackfillResult = {
  markdown: string;
  /** IDs de tareas a las que se les inyectó `target_files`. */
  patchedIds: string[];
};

const ID_LINE_RE = /^id:\s*(T-\d+)\s*$/;

function cleanHint(hint: string): string {
  return hint.trim().replace(/^NEW_FILE:\s*/i, "").trim();
}

/** Región del front-matter que contiene la línea `id:` (entre su `---` previo y el siguiente). */
function frontMatterBounds(lines: string[], idIndex: number): { start: number; end: number } {
  let start = idIndex;
  while (start > 0 && lines[start - 1]!.trim() !== "---") start -= 1;
  let end = idIndex;
  while (end < lines.length - 1 && lines[end + 1]!.trim() !== "---") end += 1;
  return { start, end };
}

/**
 * Inyecta `target_files` en las tareas que no declaran `target_files` ni `scope`, usando
 * `targetFilesHint` del ítem homónimo del plan.
 */
export function backfillTaskScopeFromPlan(
  markdown: string,
  plan: Pick<TasksGenerationPlan, "items"> | null | undefined,
): TasksScopeBackfillResult {
  if (!plan?.items.length) return { markdown, patchedIds: [] };
  const hintsById = new Map<string, string[]>();
  for (const item of plan.items) {
    const hints = item.targetFilesHint.map(cleanHint).filter(Boolean);
    if (hints.length > 0) hintsById.set(item.id, hints);
  }
  if (hintsById.size === 0) return { markdown, patchedIds: [] };

  const lines = markdown.split("\n");
  const inserts: Array<{ afterIndex: number; id: string; hints: string[] }> = [];
  for (let i = 0; i < lines.length; i++) {
    const id = ID_LINE_RE.exec(lines[i]!)?.[1];
    if (!id) continue;
    const hints = hintsById.get(id);
    if (!hints) continue;
    const { start, end } = frontMatterBounds(lines, i);
    const region = lines.slice(start, end + 1);
    const hasScope = region.some((l) => /^(?:target_files|targetFiles|scope)\s*:/.test(l));
    if (!hasScope) inserts.push({ afterIndex: i, id, hints });
  }
  if (inserts.length === 0) return { markdown, patchedIds: [] };

  // De abajo hacia arriba para no desplazar los índices pendientes.
  for (const ins of inserts.reverse()) {
    const block = ["target_files:", ...ins.hints.map((h) => `  - ${JSON.stringify(h)}`)];
    lines.splice(ins.afterIndex + 1, 0, ...block);
  }
  return { markdown: lines.join("\n"), patchedIds: inserts.map((i) => i.id).reverse() };
}
