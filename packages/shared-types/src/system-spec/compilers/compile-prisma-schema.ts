import type { PagEntity, PagField } from "../../project-architecture-graph.js";
import type { SystemSpecGraph } from "../system-spec-graph.schema.js";

function toPascalCase(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Entity";
  const parts = trimmed.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  if (parts.length === 0) return "Entity";
  return parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
}

function toCamelCase(raw: string): string {
  const pascal = toPascalCase(raw);
  return pascal
    .replace(/^[A-Z]+(?=[A-Z][a-z]|$)/, (m) => m.toLowerCase())
    .replace(/^[A-Z]/, (m) => m.toLowerCase());
}

function pluralizeCamel(camel: string): string {
  if (/(?:s|x|z|ch|sh)$/i.test(camel)) return `${camel}es`;
  if (/[^aeiou]y$/i.test(camel)) return `${camel.slice(0, -1)}ies`;
  return `${camel}s`;
}

function resolveDatasourceProvider(database: string | undefined): "postgresql" | "sqlite" | "mysql" {
  const db = (database ?? "").trim().toLowerCase();
  if (/\bsqlite\b/.test(db)) return "sqlite";
  if (/\b(?:mysql|mariadb)\b/.test(db)) return "mysql";
  return "postgresql";
}

interface PrismaTypeMapping {
  prismaType: string;
  nativeAttr?: string;
}

function mapFieldTypeToPrisma(
  rawType: string,
  provider: "postgresql" | "sqlite" | "mysql" = "postgresql",
): PrismaTypeMapping {
  const t = rawType.trim().toLowerCase().replace(/\s+/g, " ");
  const decimalMatch = t.match(/^(?:decimal|numeric)\s*(?:\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\))?$/);
  if (decimalMatch || t === "money") {
    const precision = decimalMatch?.[1];
    const scale = decimalMatch?.[2] ?? "0";
    const nativeAttr =
      precision && (provider === "postgresql" || provider === "mysql")
        ? `@db.Decimal(${precision}, ${scale})`
        : undefined;
    return { prismaType: "Decimal", nativeAttr };
  }
  if (
    t === "int" ||
    t === "integer" ||
    t === "int2" ||
    t === "int4" ||
    t === "smallint" ||
    t === "tinyint" ||
    t === "serial" ||
    t === "smallserial"
  ) {
    return { prismaType: "Int" };
  }
  if (t === "bigint" || t === "int8" || t === "bigserial") return { prismaType: "BigInt" };
  if (
    t === "float" ||
    t === "float4" ||
    t === "float8" ||
    t === "number" ||
    t === "double" ||
    t === "double precision" ||
    t === "real"
  ) {
    return { prismaType: "Float" };
  }
  if (t === "boolean" || t === "bool") return { prismaType: "Boolean" };
  if (
    t === "datetime" ||
    t === "date" ||
    t === "timestamp" ||
    t === "timestamptz" ||
    t === "timestamp with time zone" ||
    t === "timestamp without time zone"
  ) {
    return { prismaType: "DateTime" };
  }
  if (t === "json" || t === "jsonb") return { prismaType: "Json" };
  if (t === "bytes" || t === "bytea" || t === "blob" || t === "binary" || t === "varbinary") {
    return { prismaType: "Bytes" };
  }
  return { prismaType: "String" };
}

function formatPrismaDefault(rawValue: string, prismaType: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return "";

  const lower = trimmed.toLowerCase();
  if (lower === "now()" || lower === "current_timestamp") return "@default(now())";
  if (lower === "uuid()" || lower === "gen_random_uuid()") return "@default(uuid())";
  if (lower === "cuid()") return "@default(cuid())";
  if (lower === "autoincrement()") return "@default(autoincrement())";

  if (prismaType === "Boolean" && (lower === "true" || lower === "false")) {
    return `@default(${lower})`;
  }
  if ((prismaType === "Int" || prismaType === "BigInt" || prismaType === "Float" || prismaType === "Decimal") && /^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return `@default(${trimmed})`;
  }
  const unquoted = trimmed.replace(/^['"]|['"]$/g, "");
  return `@default(${JSON.stringify(unquoted)})`;
}

function mapOnDeleteAction(onDelete?: "CASCADE" | "SET_NULL" | "RESTRICT" | "NO_ACTION"): string | null {
  if (!onDelete) return null;
  switch (onDelete) {
    case "CASCADE":
      return "Cascade";
    case "SET_NULL":
      return "SetNull";
    case "RESTRICT":
      return "Restrict";
    case "NO_ACTION":
      return "NoAction";
  }
}

function deriveRelationFieldBase(scalarFieldName: string, targetPascal: string): string {
  if (scalarFieldName.length > 2 && /(?:Id|ID)$/.test(scalarFieldName)) {
    return scalarFieldName.slice(0, -2);
  }
  if (scalarFieldName.length > 3 && scalarFieldName.endsWith("_id")) {
    return scalarFieldName.slice(0, -3);
  }
  return toCamelCase(targetPascal);
}

function allocateUniqueFieldName(base: string, used: Set<string>, fallbackSuffix?: string): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  if (fallbackSuffix) {
    const withSuffix = `${base}_${fallbackSuffix}`;
    if (!used.has(withSuffix)) {
      used.add(withSuffix);
      return withSuffix;
    }
  }
  let counter = 2;
  while (used.has(`${base}${counter}`)) {
    counter += 1;
  }
  const candidate = `${base}${counter}`;
  used.add(candidate);
  return candidate;
}

function resolveEntityIndexFields(entity: PagEntity): string[][] {
  const fieldNames = new Set(entity.fields.map((f) => f.name));
  const snakeToField = new Map<string, string>();
  for (const f of entity.fields) {
    const snake = f.name
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .toLowerCase();
    snakeToField.set(snake, f.name);
    snakeToField.set(f.name.toLowerCase(), f.name);
  }

  const pk = entity.primaryKey || "id";
  const seenKeys = new Set<string>();
  const result: string[][] = [];

  const pushFields = (cols: string[]) => {
    if (cols.length === 0) return;
    const key = cols.join(",");
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    result.push(cols);
  };

  for (const field of entity.fields) {
    if (field.name === pk) continue;
    const isUnique = field.constraints.some((c) => c.type === "unique");
    if (!isUnique && field.constraints.some((c) => c.type === "index")) {
      pushFields([field.name]);
    }
  }

  for (const rawIndex of entity.indexes ?? []) {
    const parenMatch = rawIndex.match(/\(([^)]+)\)/);
    const body = parenMatch?.[1] ?? rawIndex;
    const cols = body
      .split(",")
      .map((part) => part.trim().replace(/^["'`]|["'`]$/g, ""))
      .filter(Boolean)
      .map((col) => {
        if (fieldNames.has(col)) return col;
        return snakeToField.get(col.toLowerCase()) ?? null;
      })
      .filter((col): col is string => col !== null);
    pushFields(cols);
  }

  return result;
}

interface PendingRelation {
  sourcePascal: string;
  targetPascal: string;
  scalarFieldName: string;
  targetFieldName: string;
  relationName: string;
  onDelete: "CASCADE" | "SET_NULL" | "RESTRICT" | "NO_ACTION" | undefined;
  isOptional: boolean;
  isOneToOne: boolean;
}

/**
 * Compila `SystemSpecGraph` a un archivo `schema.prisma` válido para `prisma validate`,
 * incluyendo relaciones bidireccionales únicas para múltiples FKs y auto-relaciones.
 */
export function compileSystemSpecToPrismaSchema(spec: SystemSpecGraph): string {
  const provider = resolveDatasourceProvider(spec.stack?.database);
  const lines: string[] = [
    `// Contrato Prisma compilado determinísticamente desde SystemSpecGraph (${spec.projectName})`,
    "generator client {",
    '  provider = "prisma-client-js"',
    "}",
    "",
    "datasource db {",
    `  provider = "${provider}"`,
    '  url      = env("DATABASE_URL")',
    "}",
    "",
  ];

  if (!spec.entities.length) {
    return lines.join("\n").trimEnd() + "\n";
  }

  const entityByLowerName = new Map<string, { entity: PagEntity; pascal: string }>();
  const usedFieldNamesByModel = new Map<string, Set<string>>();

  for (const entity of spec.entities) {
    const pascal = toPascalCase(entity.name);
    entityByLowerName.set(entity.name.toLowerCase(), { entity, pascal });
    usedFieldNamesByModel.set(pascal, new Set(entity.fields.map((f) => f.name)));
  }

  const pairCounts = new Map<string, number>();
  const pendingRelations: PendingRelation[] = [];

  for (const entity of spec.entities) {
    const sourcePascal = toPascalCase(entity.name);
    const pk = entity.primaryKey || "id";

    for (const field of entity.fields) {
      const fk = field.constraints.find((c) => c.type === "foreign_key" && c.reference);
      if (!fk?.reference) continue;

      const targetInfo = entityByLowerName.get(fk.reference.entity.toLowerCase());
      if (!targetInfo) continue;

      const targetField =
        targetInfo.entity.fields.find((f) => f.name === fk.reference!.field) ??
        targetInfo.entity.fields.find((f) => f.name.toLowerCase() === fk.reference!.field.toLowerCase());
      if (!targetField) continue;

      const pairKey = `${sourcePascal}->${targetInfo.pascal}`;
      pairCounts.set(pairKey, (pairCounts.get(pairKey) ?? 0) + 1);

      const isSetNull = fk.reference.onDelete === "SET_NULL";
      const isPk = field.name === pk;
      const isOptional = isSetNull || (!field.required && !isPk);
      const isOneToOne = isPk || field.constraints.some((c) => c.type === "unique");

      pendingRelations.push({
        sourcePascal,
        targetPascal: targetInfo.pascal,
        scalarFieldName: field.name,
        targetFieldName: targetField.name,
        relationName: `${targetInfo.pascal}To${sourcePascal}_${field.name}`,
        onDelete: fk.reference.onDelete,
        isOptional,
        isOneToOne,
      });
    }
  }

  const forwardLinesByModel = new Map<string, string[]>();
  const inverseLinesByModel = new Map<string, string[]>();

  for (const rel of pendingRelations) {
    const sourceUsed = usedFieldNamesByModel.get(rel.sourcePascal)!;
    const targetUsed = usedFieldNamesByModel.get(rel.targetPascal)!;

    const forwardBase = deriveRelationFieldBase(rel.scalarFieldName, rel.targetPascal);
    const forwardField = allocateUniqueFieldName(forwardBase, sourceUsed, "rel");
    const optMark = rel.isOptional ? "?" : "";
    const prismaOnDelete = mapOnDeleteAction(rel.onDelete);
    const onDeletePart = prismaOnDelete ? `, onDelete: ${prismaOnDelete}` : "";
    const forwardLine = `  ${forwardField} ${rel.targetPascal}${optMark} @relation("${rel.relationName}", fields: [${rel.scalarFieldName}], references: [${rel.targetFieldName}]${onDeletePart})`;

    const fwdList = forwardLinesByModel.get(rel.sourcePascal) ?? [];
    fwdList.push(forwardLine);
    forwardLinesByModel.set(rel.sourcePascal, fwdList);

    const pairKey = `${rel.sourcePascal}->${rel.targetPascal}`;
    const hasMultiple = (pairCounts.get(pairKey) ?? 0) > 1;
    const sourceCamel = toCamelCase(rel.sourcePascal);
    const inverseBase = rel.isOneToOne
      ? hasMultiple
        ? `${sourceCamel}_${rel.scalarFieldName}`
        : sourceCamel
      : hasMultiple
        ? `${pluralizeCamel(sourceCamel)}_${rel.scalarFieldName}`
        : pluralizeCamel(sourceCamel);
    const inverseField = allocateUniqueFieldName(inverseBase, targetUsed, rel.scalarFieldName);
    const inverseType = rel.isOneToOne ? `${rel.sourcePascal}?` : `${rel.sourcePascal}[]`;
    const inverseLine = `  ${inverseField} ${inverseType} @relation("${rel.relationName}")`;

    const invList = inverseLinesByModel.get(rel.targetPascal) ?? [];
    invList.push(inverseLine);
    inverseLinesByModel.set(rel.targetPascal, invList);
  }

  for (const entity of spec.entities) {
    const pascal = toPascalCase(entity.name);
    const pk = entity.primaryKey || "id";
    lines.push(`model ${pascal} {`);

    for (const field of entity.fields) {
      lines.push(formatScalarFieldLine(field, pk, pendingRelations, pascal, provider));
    }

    for (const relLine of forwardLinesByModel.get(pascal) ?? []) {
      lines.push(relLine);
    }
    for (const invLine of inverseLinesByModel.get(pascal) ?? []) {
      lines.push(invLine);
    }

    for (const indexCols of resolveEntityIndexFields(entity)) {
      lines.push(`  @@index([${indexCols.join(", ")}])`);
    }

    const tableName = entity.tableName?.trim();
    if (tableName && tableName !== pascal) {
      lines.push(`  @@map("${tableName}")`);
    }

    lines.push("}", "");
  }

  return lines.join("\n").trimEnd() + "\n";
}

function formatScalarFieldLine(
  field: PagField,
  pk: string,
  relations: readonly PendingRelation[],
  modelPascal: string,
  provider: "postgresql" | "sqlite" | "mysql",
): string {
  const { prismaType, nativeAttr } = mapFieldTypeToPrisma(field.type, provider);
  const isPk = field.name === pk;
  const fkRel = relations.find(
    (r) => r.sourcePascal === modelPascal && r.scalarFieldName === field.name,
  );
  const isNullable = fkRel ? fkRel.isOptional : !field.required && !isPk;
  const nullable = isNullable ? "?" : "";
  const attrs: string[] = [];

  const defaultConstraint = field.constraints.find((c) => c.type === "default" && c.value !== undefined);
  if (isPk) {
    attrs.push("@id");
    if (defaultConstraint?.value) {
      const formatted = formatPrismaDefault(defaultConstraint.value, prismaType);
      if (formatted) attrs.push(formatted);
    } else if (prismaType === "String" || field.type.trim().toLowerCase() === "uuid") {
      attrs.push("@default(uuid())");
    }
  } else {
    if (field.constraints.some((c) => c.type === "unique")) {
      attrs.push("@unique");
    }
    if (defaultConstraint?.value) {
      const formatted = formatPrismaDefault(defaultConstraint.value, prismaType);
      if (formatted) attrs.push(formatted);
    }
  }
  if (nativeAttr) {
    attrs.push(nativeAttr);
  }

  const attrStr = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
  return `  ${field.name} ${prismaType}${nullable}${attrStr}`;
}
