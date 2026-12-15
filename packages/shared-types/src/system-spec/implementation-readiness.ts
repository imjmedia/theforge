import type { SystemSpecGraph } from "./system-spec-graph.schema.js";

/** Hueco determinista que impediría a un agente implementar sin adivinar. */
export interface ImplementationReadinessGap {
  severity: "high" | "medium" | "low";
  area: "business" | "security" | "rbac" | "invariant";
  description: string;
  refs: string[];
  /** Identidad estable del hueco entre validaciones (no depende del orden ni del texto). */
  key: string;
  /** Cambio concreto a aplicar; si falta, se propone completar lo descrito. */
  suggestion?: string;
}

const UNPINNED_RE = /por\s+(fijar|definir|decidir)|\b(tbd|tba|latest)\b|^\s*\*\s*$|pendiente/i;
const APPEND_ONLY_RE = /append[-\s]?only|solo\s+(?:permisos\s+)?insert|insert\s+y\s+select|sin\s+update\s+ni\s+delete/i;
const DB_ROLE_VAR_RE = /role|rol\b|(db|database|pg|postgres|sql)_?(app_)?user/i;
const EVENT_MENTION_RE = /event[-\s]?driven|\boutbox\b|eventos?\s+(de\s+dominio|as[ií]ncronos?)|bus\s+de\s+eventos/i;
const EVENT_DECLARED_RE = /(^|[-_\s])(evento|event)s?([-_\s]|$)/i;
const OUTBOX_ENTITY_RE = /outbox/i;
const MONETARY_FIELD_RE = /(?:^|_)(?:cost|price|amount|total|fee|usd|mxn|eur|balance|salary|budget)(?:_|$)/i;
const MONETARY_FIELD_EXCLUDE_RE = /(?:_cents|_currency|_code|_id|_status|_type|_unit|_label|_name)$/i;
const STRING_TYPE_RE = /^(?:string|varchar(?:\(\d+\))?|text|char(?:\(\d+\))?)$/i;
const PLACEHOLDER_QUANTITY_RE = /\bX\s+(?:tokens?|usuarios?|users?|peticiones?|requests?|mensajes?|GB|MB)\b/i;

/** Envoltorio y paginación de la respuesta (claves ya normalizadas con `normKey`): nunca son columnas. */
const GENERIC_RESPONSE_KEY_RE =
  /^(ok|success|message|mensaje|id|data|datos|items|elementos|results?|resultados?|count|total(count|items|pages|elementos|paginas|resultados)?|page(size|number|token)?|perpage|pagina(actual)?|limite?|offset|(next|prev|previous)(cursor|page|pagetoken|token)|cursor(siguiente|anterior)?|(siguiente|anterior|proximo|proxima)(cursor|pagina)|has(more|next|nextpage|previouspage)|haymas|tienemas)$/;

/** Extensión OpenAPI que declara un dato de respuesta como calculado (sin columna que lo persista). */
export const CALCULATED_RESPONSE_MARK = "x-calculado";
const CALCULATED_DESCRIPTION_RE =
  /\b(se\s+calcula|calculad[oa]s?|derivad[oa]s?|computed|no\s+(se\s+)?(persiste|guarda|almacena)|no\s+persistid[oa]s?)\b/i;
const NOT_CALCULATED_RE = /\bno\s+(se\s+calcula|(es|son|est[aá]n?)\s+(calculad|derivad|computed))/i;

type ResponseSchemaNode = { description?: unknown; properties?: Record<string, unknown> } & Record<string, unknown>;

/** ¿El nodo del `responseSchema` está marcado (o descrito) como calculado? */
function isCalculatedResponseNode(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const n = node as ResponseSchemaNode;
  if (typeof n[CALCULATED_RESPONSE_MARK] === "boolean") return n[CALCULATED_RESPONSE_MARK] === true;
  return (
    typeof n.description === "string" &&
    CALCULATED_DESCRIPTION_RE.test(n.description) &&
    !NOT_CALCULATED_RE.test(n.description)
  );
}

/**
 * Restaura las marcas `x-calculado` del grafo anterior que el LLM omitió al reescribirlo completo.
 * Solo actúa sobre el mismo método + ruta + propiedad y respeta un valor explícito nuevo.
 */
export function preserveCalculatedResponseMarks(next: SystemSpecGraph, previous?: SystemSpecGraph): SystemSpecGraph {
  if (!previous) return next;
  const before = new Map(previous.endpoints.map((e) => [`${e.method} ${e.path}`, e.responseSchema as ResponseSchemaNode | undefined]));
  const restore = (node: unknown, prev: unknown): unknown => {
    if (!node || typeof node !== "object" || !prev || typeof prev !== "object") return node;
    if ((prev as ResponseSchemaNode)[CALCULATED_RESPONSE_MARK] !== true || CALCULATED_RESPONSE_MARK in node) return node;
    return { ...node, [CALCULATED_RESPONSE_MARK]: true };
  };
  return {
    ...next,
    endpoints: next.endpoints.map((ep) => {
      const prev = before.get(`${ep.method} ${ep.path}`);
      if (!prev || !ep.responseSchema) return ep;
      const schema = restore(ep.responseSchema, prev) as ResponseSchemaNode;
      if (!schema.properties) return { ...ep, responseSchema: schema };
      const properties = Object.fromEntries(
        Object.entries(schema.properties).map(([name, node]) => [name, restore(node, prev.properties?.[name])]),
      );
      return { ...ep, responseSchema: { ...schema, properties } };
    }),
  };
}
const REPORT_SEGMENT_RE = /informe|reporte|report|resumen|resultado/i;

function normKey(s: string): string {
  return s.normalize("NFD").replace(/[^a-z0-9]/gi, "").toLowerCase();
}

function singularTokens(s: string): string[] {
  return s
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((t) => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t));
}

const DETAIL_REQUIRED_PATTERNS: ReadonlyArray<{ id: string; label: string; re: RegExp }> = [
  { id: "circuit-breaker", label: "Circuit Breaker", re: /circuit\s*breaker|cortacircuito|half[-\s]?open/i },
  { id: "chain-of-responsibility", label: "Chain of Responsibility", re: /chain\s+of\s+responsibility|cadena\s+de\s+responsabilidad|pipeline\s+de\s+manejadores/i },
  { id: "observer-pub-sub", label: "Observer / Pub-Sub", re: /observer|pub[-\s/]?sub|suscriptor|publicador/i },
  { id: "facade-fachada", label: "Facade", re: /\bfacade\b|\bfachada\b/i },
  { id: "outbox-pattern", label: "Outbox Pattern", re: /\boutbox\b|outbox_events/i },
  { id: "saga-transacciones-distribuidas", label: "Saga", re: /\bsaga\b|compensaci[oó]n/i },
  { id: "cqrs-command-query-responsibility-segregation", label: "CQRS", re: /\bcqrs\b/i },
  { id: "event-sourcing", label: "Event Sourcing", re: /event\s+sourcing/i },
];

export interface ImplementationReadinessOptions {
  /** IDs de patrones SSOT marcados con [X] en el wizard del MDD. */
  activePatternIds?: ReadonlySet<string> | readonly string[];
}

function normalizePatternIdSet(
  ids?: ReadonlySet<string> | readonly string[],
): ReadonlySet<string> {
  if (!ids) return new Set();
  return ids instanceof Set ? ids : new Set(ids);
}

/**
 * Huecos que dejan al agente implementador sin dato (versiones sin fijar, rol de BD sin nombre,
 * patrón orientado a eventos sin eventos, patrones SSOT sin ADR/invariante, campos monetarios como String,
 * puertos inconsistentes). Es determinista: no consume LLM ni altera el puntaje.
 */
export function collectImplementationReadinessGaps(
  spec: SystemSpecGraph,
  opts?: ImplementationReadinessOptions,
): ImplementationReadinessGap[] {
  const gaps: ImplementationReadinessGap[] = [];
  const activePatterns = normalizePatternIdSet(opts?.activePatternIds);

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
      key: "versiones",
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
      key: "rol-bd",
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
      key: "eventos",
      description:
        "El diseño menciona una arquitectura orientada a eventos pero no define ningún evento (nombre, productor, consumidores, carga). Los puertos quedarán vacíos; declara cada evento como ADR con id `evento-<nombre>`.",
      refs: [],
    });
  }

  // 4. Outbox Pattern activo o mencionado sin entidad outbox_events en el modelo de datos.
  const outboxActive = activePatterns.has("outbox-pattern") || /\boutbox\b/i.test(prose);
  const hasOutboxEntity = spec.entities.some(
    (e) => OUTBOX_ENTITY_RE.test(e.name) || OUTBOX_ENTITY_RE.test(e.tableName ?? ""),
  );
  if (outboxActive && !hasOutboxEntity) {
    gaps.push({
      severity: "high",
      area: "invariant",
      key: "outbox",
      description:
        "El patrón Outbox está activo o mencionado, pero falta la entidad `OutboxEvent` (`outbox_events`) en el modelo de datos y el flujo atómico de publicación hacia la cola/broker.",
      refs: ["outbox_events"],
    });
  }

  // 5. Patrones SSOT [X] de resiliencia/GoF sin bajada mínima en ADRs o invariantes.
  if (activePatterns.size > 0) {
    const adrAndInvText = [
      ...spec.adrs.map((a) => `${a.id} ${a.title} ${a.decision} ${a.rationale}`),
      ...spec.invariants.map((i) => `${i.id} ${i.title} ${i.rule}`),
    ].join("\n");
    const undocumented = DETAIL_REQUIRED_PATTERNS.filter(
      (p) => activePatterns.has(p.id) && !p.re.test(adrAndInvText),
    );
    if (undocumented.length > 0) {
      gaps.push({
        severity: "medium",
        area: "business",
        key: "patrones",
        description: `Los siguientes patrones SSOT marcados con [X] no tienen bajada concreta en ADRs ni invariantes: ${undocumented.map((p) => p.label).join(", ")}. Documenta umbrales, responsabilidades y alcance por módulo.`,
        refs: undocumented.map((p) => p.id),
      });
    }
  }

  // 6. Campos monetarios o de costo tipados como String en vez de Decimal/Numeric.
  const stringMoneyFields: string[] = [];
  for (const entity of spec.entities) {
    for (const field of entity.fields) {
      if (
        MONETARY_FIELD_RE.test(field.name) &&
        !MONETARY_FIELD_EXCLUDE_RE.test(field.name) &&
        STRING_TYPE_RE.test(field.type.trim())
      ) {
        stringMoneyFields.push(`${entity.name}.${field.name}`);
      }
    }
  }
  if (stringMoneyFields.length > 0) {
    gaps.push({
      severity: "medium",
      area: "invariant",
      key: "monetarios",
      description: `Campos monetarios o de costo declarados como String en lugar de Decimal numérico (${stringMoneyFields.join(", ")}). Usa DECIMAL(12,6) o DECIMAL(10,2).`,
      refs: stringMoneyFields.slice(0, 12),
    });
  }

  // 7. Placeholders sin resolver heredados del BRD (p. ej. "X tokens IA/mes").
  const placeholderSources: string[] = [];
  for (const item of spec.scope.inScope) {
    if (PLACEHOLDER_QUANTITY_RE.test(item)) placeholderSources.push(`scope.inScope: ${item.slice(0, 60)}`);
  }
  for (const inv of spec.invariants) {
    if (PLACEHOLDER_QUANTITY_RE.test(`${inv.title} ${inv.rule}`)) placeholderSources.push(inv.id);
  }
  if (placeholderSources.length > 0) {
    gaps.push({
      severity: "low",
      area: "business",
      key: "placeholders",
      description:
        "Se detectaron placeholders numéricos sin concretar (p. ej. «X tokens/mes»). Reemplázalos por una cuota configurable en entidad/variable o un supuesto numérico en ADR.",
      refs: placeholderSources.slice(0, 8),
    });
  }

  // 8. Consistencia de puertos entre servicios de infraestructura (§7) y variables de entorno (PORT / API_URL / CORS).
  const apiSvc = spec.infra.services.find((s) => /^(?:api|backend|server)$/i.test(s.name.trim()));
  if (apiSvc && apiSvc.ports.length > 0) {
    const portMatch = apiSvc.ports[0]?.match(/(\d{2,5})\s*:\s*(\d{2,5})/);
    const containerPort = portMatch?.[2];
    const portEnv = spec.infra.envVars.find((v) => /^(?:PORT|API_PORT)$/i.test(v.name.trim()));
    const envPortNum = portEnv?.example?.match(/\b(\d{2,5})\b/)?.[1];
    if (containerPort && envPortNum && containerPort !== envPortNum) {
      gaps.push({
        severity: "medium",
        area: "business",
        key: "puertos",
        description: `El servicio \`${apiSvc.name}\` expone el puerto contenedor ${containerPort} (${apiSvc.ports[0]}), pero \`${portEnv!.name}\` tiene ejemplo ${envPortNum}. Alinea puertos con Dokploy/proxy y CORS.`,
        refs: [apiSvc.name, portEnv!.name],
      });
    }
  }

  gaps.push(
    ...collectResponseCoverageGaps(spec),
    ...collectRbacReadWithoutGetGaps(spec),
    ...collectDistributionReadinessGaps(spec),
  );

  return gaps;
}

/** 11. Huecos deterministas cuando `distribution.enabled === true`: licencias sin fijar y ediciones derivadas sin extensionPoints. */
function collectDistributionReadinessGaps(spec: SystemSpecGraph): ImplementationReadinessGap[] {
  const dist = spec.distribution;
  if (!dist || !dist.enabled) return [];
  const gaps: ImplementationReadinessGap[] = [];

  const unpinnedLicenses = dist.editions
    .filter((ed) => !ed.license.trim() || UNPINNED_RE.test(ed.license))
    .map((ed) => ed.id);
  if (unpinnedLicenses.length > 0) {
    gaps.push({
      severity: "medium",
      area: "business",
      key: "licencias",
      description: `Las siguientes ediciones tienen licencia sin fijar (${unpinnedLicenses.join(", ")}). Declara una licencia concreta (ej. Apache-2.0, MIT, Proprietary) antes de exportar repositorios separados.`,
      refs: unpinnedLicenses,
    });
  }

  const derivedIds = new Set(dist.editions.filter((ed) => ed.extends.length > 0).map((ed) => ed.id));
  const derivedServices = spec.services.filter((s) => s.edition && derivedIds.has(s.edition));
  if (derivedServices.length > 0 && dist.extensionPoints.length === 0) {
    gaps.push({
      severity: "medium",
      area: "business",
      key: "extension-points",
      description: `Hay módulos en ediciones derivadas (${derivedServices.map((s) => s.name).join(", ")}) pero ningún extensionPoint declarado en distribution.extensionPoints. Documenta los puertos de extensión para mantener desacoplado el núcleo.`,
      refs: derivedServices.map((s) => s.name),
    });
  }

  return gaps;
}

function findEntity(spec: SystemSpecGraph, ref?: string) {
  if (!ref) return undefined;
  const k = normKey(ref);
  return spec.entities.find((e) => normKey(e.name) === k || (e.tableName ? normKey(e.tableName) === k : false));
}

/**
 * 9. Lecturas (GET) cuyo resultado no tiene dónde persistirse: propiedades de la respuesta que no
 * corresponden a ningún campo de la entidad destino y sub-recursos tipo informe/reporte sin campo.
 */
function collectResponseCoverageGaps(spec: SystemSpecGraph): ImplementationReadinessGap[] {
  const gaps: ImplementationReadinessGap[] = [];
  for (const ep of spec.endpoints) {
    if (ep.method !== "GET") continue;
    const entity = findEntity(spec, ep.targetEntity);
    if (!entity) continue;
    const fieldKeys = entity.fields.map((f) => normKey(f.name));
    const covers = (key: string) =>
      fieldKeys.some((f) => f === key || (key.length >= 5 && f.length >= 5 && (f.includes(key) || key.includes(f))));

    const schema = ep.responseSchema as ResponseSchemaNode | undefined;
    // Respuesta calculada por completo (p. ej. un resumen agregado): nada que persistir.
    if (isCalculatedResponseNode(schema)) continue;
    const missing = Object.entries(schema?.properties ?? {})
      .filter(([p, node]) => !GENERIC_RESPONSE_KEY_RE.test(normKey(p)) && !covers(normKey(p)) && !isCalculatedResponseNode(node))
      .map(([p]) => p);
    if (missing.length > 0) {
      gaps.push({
        severity: "low",
        area: "business",
        description: `GET ${ep.path} devuelve ${missing.map((m) => `\`${m}\``).join(", ")} pero la entidad \`${entity.name}\` no tiene campo equivalente. Si es un dato persistido, agrega la columna/tabla; si se calcula, márcalo como calculado.`,
        key: `respuesta:GET ${ep.path}`,
        suggestion: `En GET ${ep.path}, declara como calculados (no persistidos) ${missing.map((m) => `\`${m}\``).join(", ")}: añade \`"${CALCULATED_RESPONSE_MARK}": true\` y una \`description\` con su origen en cada propiedad de \`responseSchema\`. No agregues columnas, salvo para los que las notas adicionales pidan guardar.`,
        refs: [`GET ${ep.path}`, ...missing.slice(0, 6)],
      });
    }

    const segment = ep.path.split("/").filter((p) => p && !p.startsWith("{")).pop() ?? "";
    if (REPORT_SEGMENT_RE.test(segment)) {
      const stem = normKey(segment.split("-")[0] ?? segment);
      if (stem.length >= 4 && !fieldKeys.some((f) => f.includes(stem))) {
        gaps.push({
          severity: "medium",
          area: "business",
          key: `informe:GET ${ep.path}`,
          suggestion: `Declara en \`${entity.name}\` la columna que guarda «${segment}» (p. ej. JSONB) o la entidad que lo almacena. Solo si las notas adicionales indican que se calcula en cada petición, añade en su lugar \`"${CALCULATED_RESPONSE_MARK}": true\` en la raíz de \`responseSchema\`.`,
          description: `GET ${ep.path} sirve un «${segment}» persistido, pero la entidad \`${entity.name}\` no tiene ningún campo para guardarlo. Declara la columna (p. ej. JSONB) o la entidad que lo almacena.`,
          refs: [`GET ${ep.path}`, entity.name],
        });
      }
    }
  }
  return gaps;
}

/** 10. RBAC con `read` sobre un recurso que ningún endpoint GET expone. */
function collectRbacReadWithoutGetGaps(spec: SystemSpecGraph): ImplementationReadinessGap[] {
  const getEndpoints = spec.endpoints.filter((e) => e.method === "GET");
  const resources = new Map<string, Set<string>>();
  for (const r of spec.security.rbacMatrix) {
    if (!r.actions.some((a) => a === "read" || a === "manage")) continue;
    const roles = resources.get(r.resource) ?? new Set<string>();
    roles.add(r.role);
    resources.set(r.resource, roles);
  }
  const gaps: ImplementationReadinessGap[] = [];
  for (const [resource, roles] of resources) {
    const key = normKey(resource);
    const tokens = singularTokens(resource);
    const exposed = getEndpoints.some((ep) => {
      if (ep.targetEntity && normKey(ep.targetEntity) === key) return true;
      const pathTokens = new Set(singularTokens(ep.path));
      return tokens.length > 0 && tokens.every((t) => pathTokens.has(t));
    });
    if (!exposed) {
      gaps.push({
        severity: "medium",
        area: "rbac",
        key: `rbac:${key}`,
        description: `La matriz RBAC concede \`read\` sobre \`${resource}\` a ${[...roles].join(", ")}, pero ningún endpoint GET lo expone. La pantalla o consumidor que lo necesite no tendrá contrato; agrega el GET o retira el permiso.`,
        refs: [resource],
      });
    }
  }
  return gaps;
}
