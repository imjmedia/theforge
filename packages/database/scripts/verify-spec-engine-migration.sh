#!/usr/bin/env bash
# Verificación real contra PostgreSQL de la migración 20261130120000_spec_engine_migration,
# idempotencia con safe-schema-sync.sql, índice único parcial y recuperación tras prisma db push.
# Usa una base de datos temporal aislada y la elimina al salir.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../../.." && pwd)"
PG_HOST="${PGHOST:-localhost}"
PG_PORT="${PGPORT:-5432}"
PG_USER="${PGUSER:-$(whoami)}"
ADMIN_DB="${PGADMIN_DB:-postgres}"
TMP_DB="theforge_verify_tmp_$$"

AUTH_PREFIX="${PG_USER}"
if [ -n "${PGPASSWORD:-}" ]; then
  AUTH_PREFIX="${PG_USER}:${PGPASSWORD}"
fi

ADMIN_URL="postgresql://${AUTH_PREFIX}@${PG_HOST}:${PG_PORT}/${ADMIN_DB}"
PSQL_URL="postgresql://${AUTH_PREFIX}@${PG_HOST}:${PG_PORT}/${TMP_DB}"
PRISMA_URL="${PSQL_URL}?schema=public"

cleanup() {
  psql "$ADMIN_URL" -v ON_ERROR_STOP=0 -c "DROP DATABASE IF EXISTS \"${TMP_DB}\" WITH (FORCE);" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "[verify] Creando base de datos temporal ${TMP_DB} en ${PG_HOST}:${PG_PORT}..."
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${TMP_DB}\";"

echo "[verify] 1/6 prisma migrate deploy (54 migraciones)..."
DATABASE_URL="$PRISMA_URL" npx --prefix "${ROOT_DIR}/packages/database" prisma migrate deploy --schema="${ROOT_DIR}/packages/database/schema.prisma"

echo "[verify] 2/6 Idempotencia: re-ejecutar 20261130120000_spec_engine_migration/migration.sql..."
psql "$PSQL_URL" -v ON_ERROR_STOP=1 -f "${ROOT_DIR}/packages/database/migrations/20261130120000_spec_engine_migration/migration.sql"

echo "[verify] 3/6 Idempotencia: ejecutar safe-schema-sync.sql..."
psql "$PSQL_URL" -v ON_ERROR_STOP=1 -f "${ROOT_DIR}/packages/database/scripts/safe-schema-sync.sql"

echo "[verify] 4/6 Verificando índices de SpecEngineMigration y SpecEngineMigrationStageSnapshot..."
psql "$PSQL_URL" -v ON_ERROR_STOP=1 -c "
SELECT indexname, indexdef
FROM pg_indexes
WHERE tablename IN ('SpecEngineMigration', 'SpecEngineMigrationStageSnapshot')
ORDER BY indexname;
"

echo "[verify] 5/6 Prueba funcional del índice único parcial y FKs..."
psql "$PSQL_URL" -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO "User" ("id", "email", "name") VALUES ('u_test', 'test@example.com', 'Test');
INSERT INTO "ProjectGroup" ("id", "name", "slug") VALUES ('g_test', 'Test Group', 'test-group');
INSERT INTO "Project" ("id", "name", "userId", "groupId") VALUES ('p_test', 'Proj Test', 'u_test', 'g_test');
INSERT INTO "Stage" ("id", "projectId", "name", "updatedAt") VALUES ('s_test', 'p_test', 'Stage 1', NOW());

-- Múltiples migraciones históricas (SUCCEEDED / FAILED / ROLLED_BACK) deben permitirse
INSERT INTO "SpecEngineMigration" ("id", "projectId", "mode", "fromVersion", "toVersion", "status", "createdById")
VALUES
  ('m_ok_1', 'p_test', 'assisted', 'V1', 'V2', 'SUCCEEDED', 'u_test'),
  ('m_ok_2', 'p_test', 'assisted', 'V1', 'V2', 'FAILED', 'u_test'),
  ('m_ok_3', 'p_test', 'assisted', 'V1', 'V2', 'ROLLED_BACK', 'u_test');

-- Primera migración activa (PENDING) debe permitirse
INSERT INTO "SpecEngineMigration" ("id", "projectId", "mode", "fromVersion", "toVersion", "status", "createdById")
VALUES ('m_active_1', 'p_test', 'assisted', 'V1', 'V2', 'PENDING', 'u_test');

-- Snapshot debe insertarse correctamente
INSERT INTO "SpecEngineMigrationStageSnapshot" ("id", "migrationId", "stageId", "stageUpdatedAtBefore")
VALUES ('snap_1', 'm_active_1', 's_test', NOW());

-- Segunda migración activa (RUNNING) para el mismo proyecto DEBE fallar con 23505
DO $$
BEGIN
  BEGIN
    INSERT INTO "SpecEngineMigration" ("id", "projectId", "mode", "fromVersion", "toVersion", "status", "createdById")
    VALUES ('m_active_2', 'p_test', 'assisted', 'V1', 'V2', 'RUNNING', 'u_test');
    RAISE EXCEPTION 'ERROR: El índice único parcial NO bloqueó una segunda migración activa';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'OK: SpecEngineMigration_project_active_key bloqueó RUNNING duplicado (23505)';
  END;
END $$;
SQL

echo "[verify] 6/6 Prueba de drift con prisma db push --accept-data-loss y recuperación..."
DATABASE_URL="$PRISMA_URL" npx --prefix "${ROOT_DIR}/packages/database" prisma db push --accept-data-loss --skip-generate --schema="${ROOT_DIR}/packages/database/schema.prisma"
AFTER_PUSH=$(psql "$PSQL_URL" -tAc "SELECT count(*) FROM pg_indexes WHERE indexname = 'SpecEngineMigration_project_active_key';")
echo "[verify] Índice parcial inmediatamente después de db push: ${AFTER_PUSH}"

psql "$PSQL_URL" -v ON_ERROR_STOP=1 -c 'CREATE UNIQUE INDEX IF NOT EXISTS "SpecEngineMigration_project_active_key" ON "SpecEngineMigration"("projectId") WHERE "status" IN ('"'"'PENDING'"'"', '"'"'RUNNING'"'"');'
AFTER_REAPPLY=$(psql "$PSQL_URL" -tAc "SELECT count(*) FROM pg_indexes WHERE indexname = 'SpecEngineMigration_project_active_key';")
echo "[verify] Índice parcial después de reaplicar: ${AFTER_REAPPLY}"
test "$AFTER_REAPPLY" = "1"

echo "[verify] OK: todas las verificaciones en PostgreSQL real pasaron."
