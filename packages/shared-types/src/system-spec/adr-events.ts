import type { SystemSpecAdr, SystemSpecGraph } from "./system-spec-graph.schema.js";

/** Convención del arquitecto v2: cada evento de dominio se declara como ADR con id `evento-<nombre>`. */
export const DOMAIN_EVENT_ID_RE = /^evento-/i;

export function isDomainEventAdr(adr: Pick<SystemSpecAdr, "id">): boolean {
  return DOMAIN_EVENT_ID_RE.test(adr.id);
}

/** Separa decisiones de arquitectura (ADR) de eventos de dominio (`evento-*`), conservando el orden. */
export function partitionAdrsAndEvents(spec: Pick<SystemSpecGraph, "adrs">): {
  adrs: SystemSpecAdr[];
  events: SystemSpecAdr[];
} {
  const adrs: SystemSpecAdr[] = [];
  const events: SystemSpecAdr[] = [];
  for (const a of spec.adrs ?? []) (isDomainEventAdr(a) ? events : adrs).push(a);
  return { adrs, events };
}

const EVENT_PART_RE = /(?=\b(?:Productor|Consumidores|Carga):)/;

/** Descompone «Productor: … Consumidores: … Carga: …» en partes etiquetadas; el resto queda como `Descripción`. */
export function parseEventDecision(decision: string): { label: string; text: string }[] {
  const parts = decision
    .split(EVENT_PART_RE)
    .map((p) => p.trim())
    .filter(Boolean);
  const out: { label: string; text: string }[] = [];
  for (const p of parts) {
    const m = /^(Productor|Consumidores|Carga):\s*([\s\S]*)$/.exec(p);
    if (m) out.push({ label: m[1] ?? "", text: (m[2] ?? "").trim() });
    else out.push({ label: "Descripción", text: p });
  }
  return out;
}

const PENDING_RE = /pendient|por confirmar|sin confirmar|no (?:est[aá] )?confirmad/i;
const EXTERNAL_REF_RE = /\b(?:UAT|R)-\d{1,3}\b/g;

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.;])\s+(?=\([a-z]\))|(?<=\.)\s+(?=[A-ZÁÉÍÓÚÑ(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export type OpenItem = { source: string; text: string };

/**
 * Pendientes y supuestos abiertos, extraídos de forma determinista:
 * todo el contenido de ADRs `*supuesto*` y las oraciones con «pendiente / por confirmar» del resto
 * de ADRs, eventos, variables de entorno y alcance.
 */
export function collectOpenItems(spec: SystemSpecGraph): OpenItem[] {
  const items: OpenItem[] = [];
  const seen = new Set<string>();
  const push = (source: string, text: string) => {
    const t = text.trim();
    const key = `${source}|${t}`;
    if (!t || seen.has(key)) return;
    seen.add(key);
    items.push({ source, text: t });
  };
  for (const a of spec.adrs) {
    if (/supuesto/i.test(a.id)) {
      for (const s of splitSentences(a.decision)) push(a.id, s);
      continue;
    }
    for (const s of splitSentences(`${a.decision} ${a.rationale}`)) if (PENDING_RE.test(s)) push(a.id, s);
  }
  for (const v of spec.infra.envVars) {
    if (v.description && PENDING_RE.test(v.description)) push(v.name, v.description);
  }
  for (const s of spec.scope.inScope) if (PENDING_RE.test(s)) push("alcance", s);
  return items;
}

/** Referencias a documentos externos (UAT-nn, R-nn) que este grafo no define. */
export function collectExternalRefs(spec: SystemSpecGraph): string[] {
  const text = [
    spec.summary,
    ...spec.adrs.flatMap((a) => [a.decision, a.rationale]),
    ...spec.invariants.flatMap((i) => [i.rule, i.gherkin ?? ""]),
  ].join("\n");
  const refs = new Set<string>(text.match(EXTERNAL_REF_RE) ?? []);
  return [...refs].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
}
