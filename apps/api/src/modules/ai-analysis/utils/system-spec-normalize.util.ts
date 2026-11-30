/**
 * @module system-spec-normalize.util
 * @fileoverview Normalización tolerante del borrador JSON de `SystemSpecGraph` ANTES de validar con zod.
 *
 * Los modelos suelen desviarse del esquema de forma predecible (constraints como strings, `stack.*` como objetos,
 * `projectName` ausente). Aquí se corrigen esas desviaciones de forma determinista; lo que no se pueda mapear se
 * descarta (nunca se inventan datos) y la validación zod posterior decide si el grafo sirve.
 *
 * Semántica del esquema (`pagConstraintSchema`): `type` ∈ required | unique | index | default | foreign_key. No existe
 * un tipo «primary_key»: la clave primaria vive en `entity.primaryKey`. Por eso `PK` se traduce a
 * `{type:"unique"}` + `field.required=true` + `entity.primaryKey` (si faltaba).
 */

import { INFRA_IMAGE_REGEX } from "@theforge/shared-types";

/** Claves de `stack` cuyo valor debe ser string. */
const STACK_STRING_KEYS = ["runtime", "backendFramework", "frontendFramework", "database", "orm", "cache", "queue"] as const;
/** Claves de un objeto que suelen contener el nombre de la tecnología, en orden de preferencia. */
const STACK_NAME_KEYS = ["name", "engine", "type", "product", "provider", "technology", "tool"] as const;
const STACK_VERSION_KEYS = ["version", "ver"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function firstString(obj: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return undefined;
}

/**
 * Convierte el valor de un campo de `stack` en string: objetos → `name/engine/type… + version`, arrays → unidos por coma,
 * números → string. Si no hay forma de obtener texto devuelve `undefined` (el campo se omite y aplica su default).
 */
export function stackValueToString(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    const parts = value.map(stackValueToString).filter((p): p is string => !!p);
    return parts.length > 0 ? parts.join(", ") : undefined;
  }
  if (isRecord(value)) {
    const name = firstString(value, STACK_NAME_KEYS);
    if (!name) return undefined;
    const version = firstString(value, STACK_VERSION_KEYS);
    return version && !name.includes(version) ? `${name} ${version}` : name;
  }
  return undefined;
}

type ConstraintKind = "required" | "unique" | "index" | "default" | "foreign_key";
type NormalizedConstraint = { type: ConstraintKind; value?: string; reference?: Record<string, unknown> };
/** Resultado de normalizar una constraint: la constraint (o `null` si se descarta) y si implica clave primaria. */
type ConstraintResult = { constraint: NormalizedConstraint | null; primaryKey: boolean };

const REF_PATTERN = /([A-Za-z_][\w]*)\s*[.(]\s*([A-Za-z_][\w]*)\s*\)?/;

function referenceFromText(text: string): Record<string, unknown> | undefined {
  const m = REF_PATTERN.exec(text);
  return m ? { entity: m[1], field: m[2] } : undefined;
}

function normalizeConstraintToken(rawType: string, rest: string): ConstraintResult {
  const key = rawType.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["pk", "primary_key", "primarykey", "primary"].includes(key)) {
    return { constraint: { type: "unique" }, primaryKey: true };
  }
  if (["fk", "foreign_key", "foreignkey", "references", "reference"].includes(key)) {
    const reference = referenceFromText(rest);
    return { constraint: { type: "foreign_key", ...(reference ? { reference } : {}) }, primaryKey: false };
  }
  if (["required", "not_null", "notnull", "non_null", "mandatory", "non_nullable"].includes(key)) {
    return { constraint: { type: "required" }, primaryKey: false };
  }
  if (["unique", "uq", "unique_key"].includes(key)) return { constraint: { type: "unique" }, primaryKey: false };
  if (["index", "indexed", "idx", "key"].includes(key)) return { constraint: { type: "index" }, primaryKey: false };
  if (key === "default") {
    const value = rest.trim();
    return { constraint: { type: "default", ...(value ? { value } : {}) }, primaryKey: false };
  }
  return { constraint: null, primaryKey: false };
}

/** Normaliza una constraint en forma de string (`"PK"`, `"NOT NULL"`, `"FK -> users.id"`, `"DEFAULT now()"`). */
function normalizeConstraintString(raw: string): ConstraintResult {
  const text = raw.trim();
  const m = /^(primary\s*key|foreign\s*key|not\s*null|[A-Za-z_]+)\s*[:\-=>→(]*\s*(.*)$/i.exec(text);
  if (!m) return { constraint: null, primaryKey: false };
  return normalizeConstraintToken(m[1], m[2] ?? "");
}

function normalizeConstraintObject(raw: Record<string, unknown>): ConstraintResult {
  const type = typeof raw.type === "string" ? raw.type : typeof raw.kind === "string" ? raw.kind : "";
  const base = normalizeConstraintToken(type, "");
  const constraint = base.constraint;
  if (!constraint) return base;
  if (constraint.type === "default") {
    const v = raw.value ?? raw.default;
    if (v !== undefined && v !== null) constraint.value = String(v);
  }
  if (constraint.type === "foreign_key" && isRecord(raw.reference)) constraint.reference = { ...raw.reference };
  else if (constraint.type === "foreign_key" && typeof raw.reference === "string") {
    const ref = referenceFromText(raw.reference);
    if (ref) constraint.reference = ref;
  }
  if (typeof raw.value === "string" && constraint.type !== "default" && constraint.value === undefined) {
    constraint.value = raw.value;
  }
  return { constraint, primaryKey: base.primaryKey };
}

/** Aviso de un elemento que la normalización no pudo mapear al esquema y descartó (nunca se inventan datos). */
export interface NormalizeDiscard {
  entity: string;
  field: string;
  /** Texto u objeto original descartado (serializado). */
  raw: string;
  reason: string;
}

/**
 * `infra.services[].image` debe ser una referencia de imagen sin espacios (`INFRA_IMAGE_REGEX`). El LLM suele
 * escribir `postgres 16`, `postgres:16 (alpine)` o `` `redis:7` ``: se repara de forma determinista en lugar de
 * gastar una reparación LLM que regenera el grafo completo. Devuelve `undefined` si no hay arreglo seguro.
 */
export function normalizeInfraImage(raw: string): string | undefined {
  const cleaned = raw.trim().replace(/^[`'"]+|[`'",;.]+$/g, "").trim();
  if (!cleaned) return undefined;
  const [first, second] = cleaned.split(/\s+/);
  if (!first) return undefined;
  const head = first.replace(/^[`'"]+|[`'",;]+$/g, "");
  let candidate = head;
  if (second && !head.includes(":") && /^v?\d[\w.-]*$/.test(second.replace(/[`'",;)]+$/g, ""))) {
    candidate = `${head}:${second.replace(/[`'",;)]+$/g, "")}`;
  }
  return INFRA_IMAGE_REGEX.test(candidate) ? candidate : undefined;
}

/** Opciones de `normalizeSystemSpecDraft`. */
export interface NormalizeSystemSpecOptions {
  /** Nombre del proyecto a inyectar (del proyecto, no del LLM). */
  projectName?: string;
  /** Se invoca por cada constraint descartada o degradada, para registrarla (no cambia el resultado). */
  onDiscard?: (info: NormalizeDiscard) => void;
}

/**
 * Parte una lista de constraints por `,` o `;` SOLO fuera de paréntesis/corchetes/llaves y de comillas, para no romper
 * `DEFAULT '{a,b}'` ni `FK -> t(a, b)`.
 */
export function splitConstraintList(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = "";
  for (const ch of text) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      current += ch;
    } else if (ch === "(" || ch === "[" || ch === "{") {
      depth += 1;
      current += ch;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if ((ch === "," || ch === ";") && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

type FieldConstraintScan = {
  field: Record<string, unknown>;
  results: Array<{ item: unknown; res: ConstraintResult }>;
};

function normalizeEntity(entity: unknown, onDiscard?: (info: NormalizeDiscard) => void): void {
  if (!isRecord(entity) || !Array.isArray(entity.fields)) return;
  const entityName = typeof entity.name === "string" ? entity.name : "?";
  const scans: FieldConstraintScan[] = [];
  for (const field of entity.fields) {
    if (!isRecord(field)) continue;
    const rawList: unknown[] = Array.isArray(field.constraints)
      ? field.constraints
      : typeof field.constraints === "string"
        ? splitConstraintList(field.constraints)
        : [];
    scans.push({
      field,
      results: rawList.map((item) => ({
        item,
        res:
          typeof item === "string"
            ? normalizeConstraintString(item)
            : isRecord(item)
              ? normalizeConstraintObject(item)
              : { constraint: null, primaryKey: false },
      })),
    });
  }

  // Clave primaria: manda `entity.primaryKey`; si falta, el primer campo marcado PK. Con PK compuesta (varios campos
  // marcados) solo el campo que coincide con `entity.primaryKey` recibe `unique`; los demás solo `required`.
  const pkFields = scans
    .filter((sc) => sc.results.some((r) => r.res.primaryKey))
    .map((sc) => (typeof sc.field.name === "string" ? sc.field.name : ""))
    .filter(Boolean);
  if ((typeof entity.primaryKey !== "string" || !entity.primaryKey.trim()) && pkFields.length > 0) {
    entity.primaryKey = pkFields[0];
  }
  const entityPk = typeof entity.primaryKey === "string" ? entity.primaryKey.trim() : "";
  if (pkFields.length > 1) {
    onDiscard?.({
      entity: entityName,
      field: pkFields.join(","),
      raw: "PK",
      reason: "clave primaria compuesta: solo el campo de entity.primaryKey conserva «unique»; el resto solo «required»",
    });
  }

  for (const { field, results } of scans) {
    const fieldName = typeof field.name === "string" ? field.name : "?";
    const out: NormalizedConstraint[] = [];
    const seen = new Set<string>();
    for (const { item, res } of results) {
      if (res.primaryKey) field.required = true;
      let constraint = res.constraint;
      if (res.primaryKey && fieldName !== entityPk) constraint = null; // PK de otro campo/compuesta: solo `required`
      if (!constraint) {
        if (!res.constraint) {
          onDiscard?.({
            entity: entityName,
            field: fieldName,
            raw: typeof item === "string" ? item : JSON.stringify(item) ?? String(item),
            reason: "constraint no reconocida",
          });
        }
        continue;
      }
      const sig = JSON.stringify(constraint);
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(constraint);
    }
    field.constraints = out;
  }
}

/**
 * Normaliza el borrador del arquitecto en sitio sobre una COPIA (no muta la entrada).
 *
 * - `projectName`: si se pasa `projectName`, se fuerza (determinista); si no, se conserva el del LLM.
 * - `stack.*`: objeto/array/número → string (`{name:"PostgreSQL",version:"16"}` → `"PostgreSQL 16"`).
 * - `entities[].fields[].constraints`: strings/objetos desviados → `{type, value?, reference?}` válidos
 *   (`PK` → `unique` + `required` + `entity.primaryKey`; `FK` → `foreign_key`; `NOT NULL` → `required`; desconocidos se descartan).
 *
 * @param raw - JSON ya parseado del LLM.
 * @param options.projectName - Nombre del proyecto a inyectar (del proyecto, no del LLM).
 * @param options.onDiscard - Callback para registrar lo descartado (constraints no reconocidas, PK compuesta).
 * Las listas de constraints en string se parten por `,`/`;` solo fuera de paréntesis y comillas; `unique` por PK solo se aplica al campo de `entity.primaryKey`.
 * @returns Copia normalizada; si `raw` no es un objeto se devuelve tal cual.
 */
export function normalizeSystemSpecDraft(raw: unknown, options: NormalizeSystemSpecOptions = {}): unknown {
  if (!isRecord(raw)) return raw;
  const draft = structuredClone(raw) as Record<string, unknown>;

  const name = options.projectName?.trim();
  if (name) draft.projectName = name;

  if (isRecord(draft.stack)) {
    const stack = draft.stack;
    for (const key of STACK_STRING_KEYS) {
      if (!(key in stack)) continue;
      const str = stackValueToString(stack[key]);
      if (str === undefined) delete stack[key];
      else stack[key] = str;
    }
  }

  if (isRecord(draft.infra) && Array.isArray(draft.infra.services)) {
    draft.infra.services.forEach((svc, i) => {
      if (!isRecord(svc) || typeof svc.image !== "string" || INFRA_IMAGE_REGEX.test(svc.image)) return;
      const fixed = normalizeInfraImage(svc.image);
      options.onDiscard?.({
        entity: `infra.services[${i}]`,
        field: "image",
        raw: svc.image,
        reason: fixed ? `imagen normalizada a «${fixed}»` : "imagen inválida sin arreglo seguro",
      });
      if (fixed) svc.image = fixed;
    });
  }

  if (Array.isArray(draft.entities)) for (const entity of draft.entities) normalizeEntity(entity, options.onDiscard);
  return draft;
}
