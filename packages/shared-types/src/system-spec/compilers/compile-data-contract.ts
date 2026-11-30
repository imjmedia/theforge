import type { DataContractOrm } from "../../minimal-handoff.util.js";
import type { SystemSpecGraph } from "../system-spec-graph.schema.js";
import { compileSystemSpecToPrismaSchema } from "./compile-prisma-schema.js";
import { compileSystemSpecToSqlDdl } from "./compile-sql-ddl.js";

export interface OrmDataContractAdapter {
  orm: DataContractOrm;
  path: string;
  compile: (spec: SystemSpecGraph) => string;
}

const PRISMA_ADAPTER: OrmDataContractAdapter = {
  orm: "prisma",
  path: "contracts/schema.prisma",
  compile: compileSystemSpecToPrismaSchema,
};

const SQL_ADAPTER: OrmDataContractAdapter = {
  orm: "sql",
  path: "contracts/schema.sql",
  compile: compileSystemSpecToSqlDdl,
};

const ORM_ADAPTER_REGISTRY = new Map<string, OrmDataContractAdapter>([
  ["prisma", PRISMA_ADAPTER],
  ["sql", SQL_ADAPTER],
  ["raw-sql", SQL_ADAPTER],
  ["typeorm", SQL_ADAPTER],
  ["drizzle", SQL_ADAPTER],
  ["sqlalchemy", SQL_ADAPTER],
  ["sequelize", SQL_ADAPTER],
  ["kysely", SQL_ADAPTER],
  ["knex", SQL_ADAPTER],
]);

/**
 * Registra un alias o adaptador personalizado de contrato de datos por ORM.
 */
export function registerOrmAdapter(ormKey: string, adapter: OrmDataContractAdapter): void {
  const key = ormKey.trim().toLowerCase();
  if (!key) return;
  ORM_ADAPTER_REGISTRY.set(key, adapter);
}

/**
 * Resuelve el adaptador de contrato de datos correspondiente al ORM declarado en el stack.
 */
export function resolveOrmAdapter(ormString?: string | null): OrmDataContractAdapter {
  const normalized = (ormString ?? "").trim().toLowerCase();
  if (!normalized) return SQL_ADAPTER;

  const exact = ORM_ADAPTER_REGISTRY.get(normalized);
  if (exact) return exact;

  if (normalized.includes("prisma")) return PRISMA_ADAPTER;
  for (const [alias, adapter] of ORM_ADAPTER_REGISTRY.entries()) {
    if (normalized.includes(alias)) return adapter;
  }

  return SQL_ADAPTER;
}

/**
 * Compila el contrato de datos ejecutable (`contracts/schema.prisma` o `contracts/schema.sql`)
 * según el ORM del `SystemSpecGraph`.
 */
export function compileDataContract(spec: SystemSpecGraph): {
  orm: DataContractOrm;
  path: string;
  content: string;
} {
  const adapter = resolveOrmAdapter(spec.stack?.orm);
  return {
    orm: adapter.orm,
    path: adapter.path,
    content: adapter.compile(spec),
  };
}
