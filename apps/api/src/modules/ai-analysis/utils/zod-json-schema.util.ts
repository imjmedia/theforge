/**
 * @module zod-json-schema.util
 * @fileoverview Conversión compacta de esquemas zod v3 a JSON Schema simplificado para inyectarlos en prompts.
 *
 * `zod-to-json-schema` no es dependencia del API y zod v3 no trae `toJSONSchema`; este helper recorre `_def`
 * y cubre solo los constructos que usan los contratos del repo (objetos, arrays, enums, literales,
 * opcionales/default, records, uniones, lazy y efectos). Un constructo desconocido degrada a `{}` (cualquier valor).
 */
import type { z } from "zod";

/** Nodo del JSON Schema simplificado (subconjunto suficiente para guiar a un LLM). */
export type CompactJsonSchema = {
  type?: string;
  enum?: unknown[];
  const?: unknown;
  properties?: Record<string, CompactJsonSchema>;
  required?: string[];
  items?: CompactJsonSchema;
  additionalProperties?: CompactJsonSchema;
  anyOf?: CompactJsonSchema[];
  minItems?: number;
  minLength?: number;
};

/** Profundidad máxima de recorrido (corta esquemas recursivos vía `z.lazy`). */
const DEFAULT_MAX_DEPTH = 12;

type ZodDefLike = { typeName?: string; [key: string]: unknown };

/** Un campo es opcional en el esquema si acepta `undefined` (`optional` / `default`). */
function isOptionalDef(def: ZodDefLike): boolean {
  return def.typeName === "ZodOptional" || def.typeName === "ZodDefault";
}

function convert(schema: z.ZodTypeAny, depth: number, maxDepth: number): CompactJsonSchema {
  if (depth > maxDepth) return {};
  const def = schema._def as ZodDefLike;
  const next = (inner: unknown): CompactJsonSchema =>
    convert(inner as z.ZodTypeAny, depth + 1, maxDepth);

  switch (def.typeName) {
    case "ZodString": {
      const checks = (def.checks as Array<{ kind: string; value?: number }> | undefined) ?? [];
      const min = checks.find((c) => c.kind === "min")?.value;
      return { type: "string", ...(min ? { minLength: min } : {}) };
    }
    case "ZodNumber":
      return { type: "number" };
    case "ZodBoolean":
      return { type: "boolean" };
    case "ZodLiteral":
      return { const: def.value };
    case "ZodEnum":
      return { type: "string", enum: [...(def.values as string[])] };
    case "ZodNativeEnum":
      return { enum: Object.values(def.values as Record<string, unknown>) };
    case "ZodArray": {
      const min = (def.minLength as { value: number } | null | undefined)?.value;
      return { type: "array", items: next(def.type), ...(min ? { minItems: min } : {}) };
    }
    case "ZodRecord":
      return { type: "object", additionalProperties: next(def.valueType) };
    case "ZodObject": {
      const shape = (typeof def.shape === "function" ? (def.shape as () => unknown)() : def.shape) as Record<
        string,
        z.ZodTypeAny
      >;
      const properties: Record<string, CompactJsonSchema> = {};
      const required: string[] = [];
      for (const [key, value] of Object.entries(shape)) {
        properties[key] = next(value);
        if (!isOptionalDef(value._def as ZodDefLike)) required.push(key);
      }
      return { type: "object", properties, ...(required.length > 0 ? { required } : {}) };
    }
    case "ZodOptional":
    case "ZodNullable":
    case "ZodDefault":
      return next(def.innerType);
    case "ZodLazy":
      return next((def.getter as () => unknown)());
    case "ZodEffects":
      return next(def.schema);
    case "ZodUnion":
    case "ZodDiscriminatedUnion": {
      const options = Array.isArray(def.options)
        ? (def.options as unknown[])
        : Array.from((def.options as Map<unknown, unknown>).values());
      return { anyOf: options.map(next) };
    }
    default:
      return {};
  }
}

/**
 * Convierte un esquema zod v3 a un JSON Schema compacto. Los campos con `.default()`/`.optional()` no se marcan
 * como `required`, de modo que el LLM solo está obligado a emitir lo realmente necesario.
 *
 * @param schema - Esquema zod a describir.
 * @param maxDepth - Tope de profundidad (default 12) para cortar recursión de `z.lazy`.
 * @returns JSON Schema simplificado, serializable con `JSON.stringify`.
 */
export function zodToCompactJsonSchema(schema: z.ZodTypeAny, maxDepth: number = DEFAULT_MAX_DEPTH): CompactJsonSchema {
  return convert(schema, 0, maxDepth);
}
