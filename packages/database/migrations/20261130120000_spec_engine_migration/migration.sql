-- The Forge v2: migración de motor V1 → V2 («lift asistido») con snapshots para rollback.
-- Idempotente (IF NOT EXISTS / guardas de catálogo) para convivir con safe-schema-sync.sql.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SpecEngineMigrationStatus') THEN
    CREATE TYPE "SpecEngineMigrationStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'ROLLED_BACK');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "SpecEngineMigration" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "fromVersion" "SpecEngineVersion" NOT NULL,
    "toVersion" "SpecEngineVersion" NOT NULL,
    "status" "SpecEngineMigrationStatus" NOT NULL DEFAULT 'PENDING',
    "phase" TEXT NOT NULL DEFAULT 'pending',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "jobId" TEXT,
    "warnings" JSONB NOT NULL DEFAULT '[]',
    "error" TEXT,
    "createdById" TEXT NOT NULL,
    "estimationSnapshot" JSONB,
    "projectSpecEngineVersionBefore" "SpecEngineVersion",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "rolledBackAt" TIMESTAMP(3),

    CONSTRAINT "SpecEngineMigration_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SpecEngineMigrationStageSnapshot" (
    "id" TEXT NOT NULL,
    "migrationId" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "mddContent" TEXT,
    "specContent" TEXT,
    "systemSpecGraph" JSONB,
    "architectureGraph" JSONB,
    "documentAst" JSONB,
    "status" "Status" NOT NULL DEFAULT 'ROJO',
    "precisionScore" INTEGER NOT NULL DEFAULT 0,
    "shortTermContext" JSONB,
    "estimation" JSONB,
    "stageUpdatedAtBefore" TIMESTAMP(3) NOT NULL,
    "stageUpdatedAtAfter" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpecEngineMigrationStageSnapshot_pkey" PRIMARY KEY ("id")
);

-- Columnas añadidas después de la primera versión de la tabla (idempotente).
ALTER TABLE "SpecEngineMigration" ADD COLUMN IF NOT EXISTS "heartbeatAt" TIMESTAMP(3);
ALTER TABLE "SpecEngineMigrationStageSnapshot" ADD COLUMN IF NOT EXISTS "shortTermContext" JSONB;

CREATE INDEX IF NOT EXISTS "SpecEngineMigration_projectId_createdAt_idx" ON "SpecEngineMigration"("projectId", "createdAt" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "SpecEngineMigrationStageSnapshot_migrationId_stageId_key" ON "SpecEngineMigrationStageSnapshot"("migrationId", "stageId");
CREATE INDEX IF NOT EXISTS "SpecEngineMigrationStageSnapshot_stageId_idx" ON "SpecEngineMigrationStageSnapshot"("stageId");

-- Un solo registro PENDING/RUNNING por proyecto (índice único parcial; Prisma no lo modela).
CREATE UNIQUE INDEX IF NOT EXISTS "SpecEngineMigration_project_active_key"
  ON "SpecEngineMigration"("projectId") WHERE "status" IN ('PENDING', 'RUNNING');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SpecEngineMigration_projectId_fkey') THEN
    ALTER TABLE "SpecEngineMigration"
      ADD CONSTRAINT "SpecEngineMigration_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SpecEngineMigrationStageSnapshot_migrationId_fkey') THEN
    ALTER TABLE "SpecEngineMigrationStageSnapshot"
      ADD CONSTRAINT "SpecEngineMigrationStageSnapshot_migrationId_fkey"
      FOREIGN KEY ("migrationId") REFERENCES "SpecEngineMigration"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SpecEngineMigrationStageSnapshot_stageId_fkey') THEN
    ALTER TABLE "SpecEngineMigrationStageSnapshot"
      ADD CONSTRAINT "SpecEngineMigrationStageSnapshot_stageId_fkey"
      FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
