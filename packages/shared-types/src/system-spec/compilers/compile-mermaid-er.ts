import { resolvePagTableName } from "../../design-first/pag-entity-to-sql.js";
import type { PagEntity, PagField } from "../../project-architecture-graph.js";
import type { SystemSpecGraph } from "../system-spec-graph.schema.js";

function toSnakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

/** Mismo identificador que la tabla del DDL (`resolvePagTableName`), para que ER y SQL coincidan. */
function toErEntityId(entity: PagEntity): string {
  return toSnakeCase(resolvePagTableName(entity)) || "entity";
}

function mapFieldTypeToEr(rawType: string): string {
  const t = rawType.trim().toLowerCase();
  if (t === "uuid") return "uuid";
  if (t === "int" || t === "integer") return "int";
  if (t === "bigint") return "bigint";
  if (t === "float" || t === "double") return "float";
  if (t === "number" || t === "decimal" || t === "numeric") return "decimal";
  if (t === "boolean" || t === "bool") return "boolean";
  if (t === "datetime" || t === "date" || t === "timestamp" || t === "timestamptz") return "datetime";
  if (t.includes("json")) return "json";
  if (t === "bytes" || t === "bytea") return "bytes";
  return "string";
}

function resolveSingleAttributeKey(field: PagField, pk: string): "PK" | "FK" | "UK" | null {
  if (field.name === pk) return "PK";
  if (field.constraints.some((c) => c.type === "foreign_key" && c.reference)) return "FK";
  if (field.constraints.some((c) => c.type === "unique")) return "UK";
  return null;
}

/**
 * Compila `SystemSpecGraph` a un diagrama `erDiagram` de Mermaid válido sin comas
 * entre `PK` y `FK` (máximo un marcador `PK`, `FK` o `UK` por atributo) y relaciones
 * únicamente entre entidades declaradas.
 */
export function compileSystemSpecToMermaidEr(spec: SystemSpecGraph): string {
  const lines: string[] = ["erDiagram"];
  if (!spec.entities.length) {
    return `${lines.join("\n")}\n`;
  }

  const entityByLowerName = new Map<string, PagEntity>();
  for (const entity of spec.entities) {
    entityByLowerName.set(entity.name.toLowerCase(), entity);
  }

  for (const entity of spec.entities) {
    const entityId = toErEntityId(entity);
    const pk = entity.primaryKey || "id";
    lines.push(`  ${entityId} {`);
    for (const field of entity.fields) {
      const erType = mapFieldTypeToEr(field.type);
      const rawName = toSnakeCase(field.name) || "field";
      const attrName = rawName === "default" ? "default_value" : rawName;
      const key = resolveSingleAttributeKey(field, pk);
      const keyPart = key ? ` ${key}` : "";
      lines.push(`    ${erType} ${attrName}${keyPart}`);
    }
    lines.push("  }");
  }

  for (const entity of spec.entities) {
    const childId = toErEntityId(entity);
    for (const field of entity.fields) {
      const fk = field.constraints.find((c) => c.type === "foreign_key" && c.reference);
      if (!fk?.reference) continue;
      const targetEntity = entityByLowerName.get(fk.reference.entity.toLowerCase());
      if (!targetEntity) continue;

      const parentId = toErEntityId(targetEntity);
      const fkCol = toSnakeCase(field.name) || "fk";
      lines.push(`  ${parentId} ||--o{ ${childId} : "${fkCol}"`);
    }
  }

  return `${lines.join("\n")}\n`;
}
