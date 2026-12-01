import type { SystemSpecGraph } from "./system-spec-graph.schema.js";

/** Hueco determinista que impediría a un agente implementar sin adivinar. */
export interface ImplementationReadinessGap {
  severity: "high" | "medium" | "low";
  area: "business" | "security" | "rbac" | "invariant";
  description: string;
  refs: string[];
}

const UNPINNED_RE = /por\s+(fijar|definir|decidir)|\b(tbd|tba|latest)\b|^\s*\*\s*$|pendiente/i;
const APPEND_ONLY_RE = /append[-\s]?only|solo\s+(?:permisos\s+)?insert|insert\s+y\s+select|sin\s+update\s+ni\s+delete/i;
const DB_ROLE_VAR_RE = /role|rol\b|(db|database|pg|postgres|sql)_?(app_)?user/i;
const EVENT_MENTION_RE = /event[-\s]?driven|\boutbox\b|eventos?\s+(de\s+dominio|as[ií]ncronos?)|bus\s+de\s+eventos/i;
const EVENT_DECLARED_RE = /(^|[-_\s])(evento|event)s?([-_\s]|$)/i;

/**
 * Huecos que dejan al agente implementador sin dato (versiones sin fijar, rol de BD sin nombre,
 * patrón orientado a eventos sin eventos). Es determinista: no consume LLM ni altera el puntaje.
 */
export function collectImplementationReadinessGaps(spec: SystemSpecGraph): ImplementationReadinessGap[] {
  const gaps: ImplementationReadinessGap[] = [];

  // 1. Versiones sin fijar (runtime, frameworks, base de datos y dependencias).
  const stackFields: Array<[string, string | undefined]> = [
    ["runtime", spec.stack.runtime],
    ["backendFramework", spec.stack.backendFramework],
    ["frontendFramework", spec.stack.frontendFramework],
    ["database", spec.stack.database],
    ["orm", spec.stack.orm],
  ];
  const unpinned = [
    ...stackFields.filter(([, v]) => v && UNPINNED_RE.test(v)).map(([k]) => `stack.${k}`),
    ...spec.stack.packages.filter((p) => UNPINNED_RE.test(p.version)).map((p) => p.name),
  ];
  const noDatabase = !spec.stack.database?.trim();
  if (unpinned.length > 0 || noDatabase) {
    const parts: string[] = [];
    if (unpinned.length > 0) {
      parts.push(`${unpinned.length} elemento(s) del stack sin versión fijada (${unpinned.slice(0, 6).join(", ")}${unpinned.length > 6 ? ", …" : ""})`);
    }
    if (noDatabase) parts.push("motor de base de datos sin declarar");
    gaps.push({
      severity: "medium",
      area: "business",
      description: `${parts.join("; ")}. El agente implementador tendrá que elegir versiones por su cuenta; fíjalas en el grafo (stack.packages) antes de implementar.`,
      refs: unpinned.slice(0, 12),
    });
  }

  // 2. Restricción de privilegios en BD (append-only) sin rol nombrado.
  const roleVars = spec.infra.envVars.filter((v) => DB_ROLE_VAR_RE.test(v.name));
  const restricted = [
    ...spec.invariants.filter((i) => APPEND_ONLY_RE.test(`${i.title} ${i.rule}`)).map((i) => i.id),
    ...spec.adrs.filter((a) => APPEND_ONLY_RE.test(`${a.title} ${a.decision}`)).map((a) => a.id),
  ];
  if (restricted.length > 0 && roleVars.length === 0) {
    gaps.push({
      severity: "high",
      area: "security",
      description:
        "Hay una restricción de privilegios en base de datos (append-only / solo INSERT y SELECT) pero ninguna variable de entorno nombra el rol de servicio ni el de archivado. La migración no puede crear los GRANT sin inventar nombres; declara p. ej. DB_SERVICE_ROLE y DB_ARCHIVE_ROLE en infra.envVars.",
      refs: restricted,
    });
  }

  // 3. Patrón orientado a eventos sin eventos definidos.
  const prose = [spec.summary, ...spec.adrs.map((a) => `${a.title} ${a.decision}`), ...spec.invariants.map((i) => i.rule)].join("\n");
  const declaresEvents =
    spec.adrs.some((a) => EVENT_DECLARED_RE.test(a.id)) || spec.services.some((s) => EVENT_DECLARED_RE.test(s.name));
  if (EVENT_MENTION_RE.test(prose) && !declaresEvents) {
    gaps.push({
      severity: "medium",
      area: "business",
      description:
        "El diseño menciona una arquitectura orientada a eventos pero no define ningún evento (nombre, productor, consumidores, carga). Los puertos quedarán vacíos; declara cada evento como ADR con id `evento-<nombre>`.",
      refs: [],
    });
  }

  return gaps;
}
