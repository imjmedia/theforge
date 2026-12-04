import {
  buildTasksPreviewMarkdownFromTasksJson,
  hasValidTasksJson,
  resolveTasksForConsume,
} from "@theforge/shared-types";

/**
 * Preview Tasks: prefer SSOT tasksJson sobre checklist handoff markdown.
 * `tasksSource` (origen Ariadne del stage) decide la etiqueta: sin él, las tasks las generó
 * The Forge y la vista previa no debe afirmar que vienen de un pack de Ariadne.
 */
export function resolveWorkshopTasksPreviewContent(input: {
  tasksContent?: string | null;
  tasksJson?: unknown;
  stageTasksJson?: unknown;
  tasksSource?: string | null;
}): string | null {
  const tasksJson = input.stageTasksJson ?? input.tasksJson;
  const resolved = resolveTasksForConsume({
    tasksContent: input.tasksContent ?? null,
    tasksJson,
  });
  if (resolved.hasTasksJson && resolved.tasksJson) {
    const fromJson = buildTasksPreviewMarkdownFromTasksJson(resolved.tasksJson, {
      origin: input.tasksSource ? "ariadne" : "generated",
    }).trim();
    if (fromJson.length > 0) return fromJson;
  }
  const md = input.tasksContent?.trim();
  return md && md.length > 0 ? md : null;
}

export function workshopHasHydratedTasksJson(input: {
  tasksJson?: unknown;
  stageTasksJson?: unknown;
}): boolean {
  return hasValidTasksJson(input.stageTasksJson ?? input.tasksJson);
}
