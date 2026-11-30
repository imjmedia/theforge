/**
 * Regeneración de una sección del MDD en proyectos V2.
 *
 * En V2 el MDD se compila de forma determinista desde el `SystemSpecGraph` (SSOT). Regenerar «§N» no debe invocar el
 * arquitecto LLM de V1 (reescribe prosa que el grafo desconoce y deja MDD y derivados desalineados): se recompila el
 * documento desde el grafo persistido y se reemplaza solo esa sección, conservando el resto del MDD actual.
 */
import { compileSystemSpecToMdd7Sections, type SystemSpecGraph } from "@theforge/shared-types";
import {
  replaceArquitecturaSectionBody,
  replaceContextSectionBody,
  replaceMddSection3Body,
  replaceMddSection4Body,
  replaceMddSection5Body,
  replaceSection6Or7InDraft,
} from "./mdd-sanitize/section-merge.js";

export type RegenerateSectionFromGraphResult =
  | { ok: true; markdown: string; changed: boolean }
  | { ok: false; error: string };

/**
 * Cuerpo de `## N. …` en el MDD compilado: de la línea tras el heading hasta el siguiente `## M.` fuera de fences.
 * Se corta aquí y no con los extractores de `section-merge` porque estos descartan por «placeholder» los cuerpos
 * cortos de §6/§7, que en un grafo mínimo son legítimos.
 */
function sliceCompiledSectionBody(compiled: string, section: number): string | null {
  const lines = compiled.split("\n");
  const headingRe = new RegExp(`^##\\s+${section}\\.\\s`);
  let inFence = false;
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (start === -1) {
      if (headingRe.test(line)) start = i + 1;
    } else if (/^##\s+\d+\.\s/.test(line)) {
      end = i;
      break;
    }
  }
  if (start === -1) return null;
  const body = lines.slice(start, end).join("\n").trim();
  return body || null;
}

function replaceSection(draft: string, section: number, body: string): string {
  switch (section) {
    case 1:
      return replaceContextSectionBody(draft, body);
    case 2:
      return replaceArquitecturaSectionBody(draft, body);
    case 3:
      return replaceMddSection3Body(draft, body);
    case 4:
      return replaceMddSection4Body(draft, body);
    case 5:
      return replaceMddSection5Body(draft, body);
    case 6:
      return replaceSection6Or7InDraft(draft, 6, `## 6. Seguridad y RBAC\n\n${body}`);
    default:
      return replaceSection6Or7InDraft(draft, 7, `## 7. Infraestructura\n\n${body}`);
  }
}

/** Recompila el MDD desde `graph` y devuelve `currentMdd` con la sección `section` (1–7) reemplazada. */
export function regenerateMddSectionFromGraph(
  currentMdd: string,
  graph: SystemSpecGraph,
  section: number,
): RegenerateSectionFromGraphResult {
  if (!Number.isInteger(section) || section < 1 || section > 7) return { ok: false, error: "section debe ser 1–7" };
  const compiled = compileSystemSpecToMdd7Sections(graph);
  const body = sliceCompiledSectionBody(compiled, section);
  if (!body) {
    return { ok: false, error: `El grafo no produce contenido para §${section}.` };
  }
  const current = (currentMdd ?? "").trim();
  const markdown = replaceSection(current, section, body).trim();
  return { ok: true, markdown, changed: markdown !== current };
}
