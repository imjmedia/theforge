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

function mapFieldTypeToSql(field: PagField): string {
  const t = field.type.trim().toLowerCase().replace(/\s+/g, " ");
  // Tipos parametrizados explícitos: se respetan (antes caían a VARCHAR(255)).
  const len = /^(varchar|character varying|char|character)\s*\(\s*(\d+)\s*\)$/.exec(t);
  if (len) return `${len[1] === "varchar" || len[1] === "character varying" ? "VARCHAR" : "CHAR"}(${len[2]})`;
  const num = /^(?:numeric|decimal)\s*\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)$/.exec(t);
  if (num) return `NUMERIC(${num[1]}, ${num[2] ?? "0"})`;
  if (t === "smallint") return "SMALLINT";
  if (t === "timestamp with time zone" || t === "timestamp without time zone") return "TIMESTAMPTZ";
  if (t === "uuid") return "UUID";
  if (t === "int" || t === "integer") return "INTEGER";
  if (t === "bigint") return "BIGINT";
  if (t === "float" || t === "double") return "DOUBLE PRECISION";
  if (t === "number" || t === "decimal" || t === "numeric") return "NUMERIC(12, 2)";
  if (t === "boolean" || t === "bool") return "BOOLEAN";
  if (t === "datetime" || t === "date" || t === "timestamp" || t === "timestamptz") return "TIMESTAMPTZ";
  if (t.includes("json")) return "JSONB";
  if (t === "bytes" || t === "bytea") return "BYTEA";
  if (t === "text") return "TEXT";
  return "VARCHAR(255)";
}

function formatSqlDefault(rawValue: string, sqlType: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();

  if (lower === "now()" || lower === "current_timestamp") return "DEFAULT CURRENT_TIMESTAMP";
  if (lower === "uuid()" || lower === "gen_random_uuid()") return "DEFAULT gen_random_uuid()";

  if (sqlType === "BOOLEAN" && (lower === "true" || lower === "false")) {
    return `DEFAULT ${lower.toUpperCase()}`;
  }
  if (
    (sqlType === "INTEGER" || sqlType === "BIGINT" || sqlType === "DOUBLE PRECISION" || sqlType.startsWith("NUMERIC")) &&
    /^-?\d+(?:\.\d+)?$/.test(trimmed)
  ) {
    return `DEFAULT ${trimmed}`;
  }
  const unquoted = trimmed.replace(/^['"]|['"]$/g, "").replace(/'/g, "''");
  return `DEFAULT '${unquoted}'`;
}

function onDeleteClause(onDelete?: string): string {
  if (!onDelete || onDelete === "NO_ACTION") return "";
  return ` ON DELETE ${onDelete.replace(/_/g, " ")}`;
}

function sortEntitiesTopologically(entities: readonly PagEntity[]): PagEntity[] {
  const sortedByName = [...entities].sort((a, b) =>
    resolvePagTableName(a).localeCompare(resolvePagTableName(b)),
  );
  const byLowerName = new Map(sortedByName.map((e) => [e.name.toLowerCase(), e]));
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const entity of sortedByName) {
    const key = entity.name.toLowerCase();
    inDegree.set(key, 0);
    dependents.set(key, []);
  }

  for (const entity of sortedByName) {
    const key = entity.name.toLowerCase();
    const deps = new Set<string>();
    for (const field of entity.fields) {
      const fk = field.constraints.find((c) => c.type === "foreign_key" && c.reference);
      if (!fk?.reference) continue;
      const targetKey = fk.reference.entity.toLowerCase();
      if (targetKey !== key && byLowerName.has(targetKey)) {
        deps.add(targetKey);
      }
    }
    inDegree.set(key, deps.size);
    for (const dep of deps) {
      dependents.get(dep)!.push(key);
    }
  }

  const ready = sortedByName
    .filter((e) => (inDegree.get(e.name.toLowerCase()) ?? 0) === 0)
    .map((e) => e.name.toLowerCase());
  const ordered: PagEntity[] = [];
  const visited = new Set<string>();

  while (ready.length > 0) {
    ready.sort((a, b) =>
      resolvePagTableName(byLowerName.get(a)!).localeCompare(resolvePagTableName(byLowerName.get(b)!)),
    );
    const current = ready.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    ordered.push(byLowerName.get(current)!);

    for (const dep of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(dep) ?? 1) - 1;
      inDegree.set(dep, nextDeg);
      if (nextDeg <= 0 && !visited.has(dep)) {
        ready.push(dep);
      }
    }
  }

  for (const entity of sortedByName) {
    if (!visited.has(entity.name.toLowerCase())) {
      ordered.push(entity);
    }
  }

  return ordered;
}

function collectEntityIndexes(entity: PagEntity, tableName: string): string[] {
  const pk = entity.primaryKey || "id";
  const colSet = new Set(entity.fields.map((f) => toSnakeCase(f.name)));
  const seen = new Set<string>();
  const statements: string[] = [];

  const addIndex = (cols: string[]) => {
    if (cols.length === 0) return;
    const key = cols.join(",");
    if (seen.has(key)) return;
    seen.add(key);
    const idxName = `idx_${tableName}_${cols.join("_")}`;
    statements.push(`CREATE INDEX IF NOT EXISTS ${idxName} ON ${tableName} (${cols.join(", ")});`);
  };

  for (const field of entity.fields) {
    if (field.name === pk) continue;
    const isUnique = field.constraints.some((c) => c.type === "unique");
    if (!isUnique && field.constraints.some((c) => c.type === "index")) {
      addIndex([toSnakeCase(field.name)]);
    }
  }

  for (const rawIndex of entity.indexes ?? []) {
    const parenMatch = rawIndex.match(/\(([^)]+)\)/);
    const body = parenMatch?.[1] ?? rawIndex;
    const cols = body
      .split(",")
      .map((part) => toSnakeCase(part.trim().replace(/^["'`]|["'`]$/g, "")))
      .filter((col) => col.length > 0 && colSet.has(col));
    addIndex(cols);
  }

  return statements;
}

/**
 * Compila `SystemSpecGraph` a PostgreSQL DDL determinista con `CREATE TABLE IF NOT EXISTS`,
 * `UNIQUE`, `DEFAULT`, `ON DELETE` y `CREATE INDEX IF NOT EXISTS`.
 */
export function compileSystemSpecToSqlDdl(spec: SystemSpecGraph): string {
  if (!spec.entities.length) return "";

  const orderedEntities = sortEntitiesTopologically(spec.entities);
  const byLowerName = new Map(orderedEntities.map((e) => [e.name.toLowerCase(), e]));

  const blocks: string[] = [
    `-- Contrato SQL DDL compilado determinísticamente desde SystemSpecGraph (${spec.projectName})`,
    "",
  ];

  for (const entity of orderedEntities) {
    const table = resolvePagTableName(entity);
    const pk = entity.primaryKey || "id";
    const colLines: string[] = [];

    for (const field of entity.fields) {
      const colName = toSnakeCase(field.name);
      const sqlType = mapFieldTypeToSql(field);
      const isPk = field.name === pk;
      const fk = field.constraints.find((c) => c.type === "foreign_key" && c.reference);
      const defaultConstraint = field.constraints.find((c) => c.type === "default" && c.value !== undefined);

      const parts = [`  ${colName} ${sqlType}`];
      if (isPk) {
        parts.push("PRIMARY KEY");
        if (defaultConstraint?.value) {
          const def = formatSqlDefault(defaultConstraint.value, sqlType);
          if (def) parts.push(def);
        } else if (sqlType === "UUID") {
          parts.push("DEFAULT gen_random_uuid()");
        }
      } else {
        const isSetNull = fk?.reference?.onDelete === "SET_NULL";
        if (field.required && !isSetNull) {
          parts.push("NOT NULL");
        }
        if (field.constraints.some((c) => c.type === "unique")) {
          parts.push("UNIQUE");
        }
        if (defaultConstraint?.value) {
          const def = formatSqlDefault(defaultConstraint.value, sqlType);
          if (def) parts.push(def);
        }
      }

      if (fk?.reference) {
        const refEntity = byLowerName.get(fk.reference.entity.toLowerCase());
        const refTable = refEntity ? resolvePagTableName(refEntity) : toSnakeCase(fk.reference.entity);
        const refCol = toSnakeCase(fk.reference.field);
        parts.push(`REFERENCES ${refTable}(${refCol})${onDeleteClause(fk.reference.onDelete)}`);
      }

      colLines.push(parts.join(" "));
    }

    blocks.push(`CREATE TABLE IF NOT EXISTS ${table} (\n${colLines.join(",\n")}\n);`);

    const indexStatements = collectEntityIndexes(entity, table);
    if (indexStatements.length > 0) {
      blocks.push(...indexStatements);
    }
    blocks.push("");
  }

  return blocks.join("\n").trimEnd() + "\n";
}
