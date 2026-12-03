import type { SystemSpecGraph } from "./system-spec-graph.schema.js";

export type ErrorCatalogEntry = {
  codigo: string;
  /** Estado HTTP si el texto fuente lo declara junto al código. */
  status?: number;
  /** Invariantes / endpoints donde se menciona el código. */
  fuentes: string[];
};

const CODE_RE = /\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/g;

function statusAround(text: string, start: number, end: number): number | undefined {
  const before = /(\d{3})\s+$/.exec(text.slice(Math.max(0, start - 8), start));
  if (before) return Number(before[1]);
  const after = /^\s*\(\s*(\d{3})\s*\)/.exec(text.slice(end, end + 10));
  if (after) return Number(after[1]);
  return undefined;
}

/**
 * Catálogo de errores derivado de forma determinista: códigos en MAYÚSCULAS_CON_GUION_BAJO que
 * aparecen en invariantes, descripciones de endpoints y notas de seguridad. Se excluyen las variables
 * de entorno declaradas. No se escanean ADRs (citan entidades del motor como IBAN_CODE).
 */
export function collectErrorCatalog(spec: SystemSpecGraph): ErrorCatalogEntry[] {
  const envNames = new Set(spec.infra.envVars.map((v) => v.name));
  const byCode = new Map<string, ErrorCatalogEntry>();
  const scan = (source: string, text: string | undefined) => {
    if (!text) return;
    for (const m of text.matchAll(CODE_RE)) {
      const codigo = m[0];
      if (envNames.has(codigo)) continue;
      const status = statusAround(text, m.index ?? 0, (m.index ?? 0) + codigo.length);
      const cur = byCode.get(codigo) ?? { codigo, fuentes: [] };
      if (cur.status === undefined && status !== undefined) cur.status = status;
      if (!cur.fuentes.includes(source)) cur.fuentes.push(source);
      byCode.set(codigo, cur);
    }
  };
  for (const inv of spec.invariants) {
    scan(inv.id, inv.rule);
    scan(inv.id, inv.gherkin);
    scan(inv.id, inv.title);
  }
  for (const ep of spec.endpoints) scan(`${ep.method} ${ep.path}`, ep.description);
  scan("security.rateLimiting", spec.security.rateLimiting);
  for (const n of spec.security.sensitiveDataNotes) scan("security", n);
  return [...byCode.values()].sort((a, b) => (a.status ?? 999) - (b.status ?? 999) || a.codigo.localeCompare(b.codigo));
}

export function renderErrorCatalogTable(entries: readonly ErrorCatalogEntry[]): string[] {
  const lines = ["| Código | HTTP | Mensaje (es-MX) | Fuente |", "|:-------|:-----|:----------------|:-------|"];
  for (const e of entries) {
    lines.push(`| \`${e.codigo}\` | ${e.status ?? "—"} | _Por definir (texto fijo del catálogo)_ | ${e.fuentes.join(", ")} |`);
  }
  return lines;
}
