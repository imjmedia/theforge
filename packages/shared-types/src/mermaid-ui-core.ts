/**
 * Núcleo UI liviano de Mermaid (Fase 5 — Oleada 5C).
 * Contiene únicamente utilidades mínimas sin heurísticas de reparación v1,
 * para que `apps/web` no arrastre las ~2,900 líneas de `mermaid.ts`.
 */

/**
 * Decodifica entidades HTML comunes que el LLM o editores a veces dejan dentro de bloques Mermaid.
 */
export function decodeMermaidHtmlEntities(text: string): string {
  return (text ?? "")
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/**
 * Elimina envoltorios ``` / ```mermaid redundantes que rodean un diagrama Mermaid.
 */
export function stripMermaidFenceWrappers(raw: string): string {
  let t = (raw ?? "").trim();
  for (let i = 0; i < 5; i++) {
    const next = t
      .replace(/^```(?:mermaid)?[ \t]*\r?\n?/i, "")
      .replace(/\r?\n?```[ \t]*$/i, "")
      .trim();
    if (next === t) break;
    t = next;
  }
  return t
    .split("\n")
    .filter((line) => !/^```(?:mermaid)?[ \t]*$/i.test(line.trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
