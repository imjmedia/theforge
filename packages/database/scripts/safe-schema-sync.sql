-- Safe schema sync: align PostgreSQL with schema.prisma without dropping LangGraph checkpoints or row data.
-- Idempotent: safe to run multiple times.

-- 1. FavoriteProject (missing in some deploys; migration file is not in _prisma_migrations)
CREATE TABLE IF NOT EXISTS "FavoriteProject" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FavoriteProject_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'FavoriteProject_userId_projectId_key'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'FavoriteProject_userId_projectId_key'
  ) THEN
    ALTER TABLE "FavoriteProject"
      ADD CONSTRAINT "FavoriteProject_userId_projectId_key" UNIQUE ("userId", "projectId");
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'FavoriteProject_userId_fkey'
  ) THEN
    ALTER TABLE "FavoriteProject"
      ADD CONSTRAINT "FavoriteProject_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'FavoriteProject_projectId_fkey'
  ) THEN
    ALTER TABLE "FavoriteProject"
      ADD CONSTRAINT "FavoriteProject_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "FavoriteProject_userId_idx" ON "FavoriteProject"("userId");

-- 2. Project: merge relicProjectId into theforgeProjectId before dropping orphan column
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'Project' AND column_name = 'relicProjectId'
  ) THEN
    UPDATE "Project"
    SET "theforgeProjectId" = "relicProjectId"
    WHERE "theforgeProjectId" IS NULL AND "relicProjectId" IS NOT NULL;

    ALTER TABLE "Project" DROP COLUMN "relicProjectId";
  END IF;
END $$;

-- 3. LangGraph checkpoint tables (keep data; create if missing)
CREATE TABLE IF NOT EXISTS "public"."checkpoint_migrations" (
  v INTEGER PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "public"."checkpoints" (
  thread_id TEXT NOT NULL,
  checkpoint_ns TEXT NOT NULL DEFAULT '',
  checkpoint_id TEXT NOT NULL,
  parent_checkpoint_id TEXT,
  type TEXT,
  checkpoint JSONB NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}',
  PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
);

CREATE TABLE IF NOT EXISTS "public"."checkpoint_blobs" (
  thread_id TEXT NOT NULL,
  checkpoint_ns TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL,
  version TEXT NOT NULL,
  type TEXT NOT NULL,
  blob BYTEA,
  PRIMARY KEY (thread_id, checkpoint_ns, channel, version)
);

CREATE TABLE IF NOT EXISTS "public"."checkpoint_writes" (
  thread_id TEXT NOT NULL,
  checkpoint_ns TEXT NOT NULL DEFAULT '',
  checkpoint_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  channel TEXT NOT NULL,
  type TEXT,
  blob BYTEA NOT NULL,
  PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
);

ALTER TABLE "public"."checkpoint_blobs" ALTER COLUMN "blob" DROP NOT NULL;

INSERT INTO "public"."checkpoint_migrations" (v) VALUES (0) ON CONFLICT (v) DO NOTHING;
INSERT INTO "public"."checkpoint_migrations" (v) VALUES (1) ON CONFLICT (v) DO NOTHING;
INSERT INTO "public"."checkpoint_migrations" (v) VALUES (2) ON CONFLICT (v) DO NOTHING;
INSERT INTO "public"."checkpoint_migrations" (v) VALUES (3) ON CONFLICT (v) DO NOTHING;
INSERT INTO "public"."checkpoint_migrations" (v) VALUES (4) ON CONFLICT (v) DO NOTHING;

-- 4. User: MCP / Ariadne columns (present in schema.prisma; add if missing on older DBs)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "mcpSecret" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "ariadneMcpUrl" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "ariadneMcpToken" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "techDocsMcpUrl" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "techDocsMcpToken" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS "User_mcpSecret_key" ON "User"("mcpSecret");

-- 5. Project: Fase 0 interactive interview columns
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "phase0Gaps" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "phase0Status" TEXT NOT NULL DEFAULT 'idle';
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "phase0Questions" INTEGER NOT NULL DEFAULT 0;

-- 6. Project: gobernanza de agentes (migración 20260609120000; db push puede adelantarla)
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "agentGovernanceContent" TEXT;

-- 8. Project integration NEW ↔ LEGACY (migración 20260616120000)
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "linkedLegacyProjectId" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "linkedNewProjectId" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "integrationHandoff" JSONB;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "integrationHandoffUpdatedAt" TIMESTAMP(3);
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "linkedNewProjectId" TEXT;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "handoffSnapshot" JSONB;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "handoffImportedAt" TIMESTAMP(3);
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "mergedFrom" JSONB;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "parentProjectId" TEXT;

CREATE INDEX IF NOT EXISTS "Project_archivedAt_idx" ON "Project"("archivedAt");
CREATE INDEX IF NOT EXISTS "Project_parentProjectId_idx" ON "Project"("parentProjectId");

-- 9. UI MCP (migraciones 20260702 / 20260703180000; db push o ruta prisma/migrations previa)
CREATE TABLE IF NOT EXISTS "UiMcpInstance" (
    "id" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "tokenCiphertext" TEXT,
    "tokenKeyVersion" INTEGER,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "teamVisible" BOOLEAN NOT NULL DEFAULT true,
    "compatible" BOOLEAN NOT NULL DEFAULT false,
    "contractVersion" TEXT,
    "libraryName" TEXT,
    "libraryVersion" TEXT,
    "capabilitiesJson" JSONB,
    "lastCheckedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UiMcpInstance_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "UiMcpInstance_isActive_idx" ON "UiMcpInstance"("isActive");
CREATE INDEX IF NOT EXISTS "UiMcpInstance_enabled_idx" ON "UiMcpInstance"("enabled");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'UiMcpInstance_createdByUserId_fkey'
  ) THEN
    ALTER TABLE "UiMcpInstance"
      ADD CONSTRAINT "UiMcpInstance_createdByUserId_fkey"
      FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "UiMcpInstance" ADD COLUMN IF NOT EXISTS "adapterId" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "uiScreensContent" TEXT;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "uiScreensContent" TEXT;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "domainInventory" JSONB;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Project_parentProjectId_fkey'
  ) THEN
    ALTER TABLE "Project"
      ADD CONSTRAINT "Project_parentProjectId_fkey"
      FOREIGN KEY ("parentProjectId") REFERENCES "Project"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;

-- 10. TokenUsage (telemetría de tokens LLM; migración 20260724_add_token_usage).
-- La migración está en migrations/, pero en deploys donde la BD tiene
-- drift (workspace image stale, image sin la migración aplicada a _prisma_migrations),
-- esta entrada idempotente la recrea sin DROP. El entrypoint añade
-- `resolve_applied_if_table "20260724_add_token_usage" "TokenUsage"` justo
-- después de correr este script para que migrate deploy no falle al reintentar.
CREATE TABLE IF NOT EXISTS "TokenUsage" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "stageId" TEXT,
    "documentField" TEXT NOT NULL,
    "context" TEXT NOT NULL,
    "node" TEXT,
    "providerId" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "promptTokens" INTEGER NOT NULL,
    "completionTokens" INTEGER NOT NULL,
    "totalTokens" INTEGER NOT NULL,
    "costUsd" DOUBLE PRECISION NOT NULL,
    "costMxn" DOUBLE PRECISION NOT NULL,
    "jobId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TokenUsage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TokenUsage_projectId_documentField_createdAt_idx"
    ON "TokenUsage"("projectId", "documentField", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "TokenUsage_stageId_documentField_idx"
    ON "TokenUsage"("stageId", "documentField");

CREATE INDEX IF NOT EXISTS "TokenUsage_projectId_providerId_modelId_idx"
    ON "TokenUsage"("projectId", "providerId", "modelId");

CREATE INDEX IF NOT EXISTS "TokenUsage_projectId_createdAt_idx"
    ON "TokenUsage"("projectId", "createdAt" DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'TokenUsage_projectId_fkey'
  ) THEN
    ALTER TABLE "TokenUsage"
      ADD CONSTRAINT "TokenUsage_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'TokenUsage_stageId_fkey'
  ) THEN
    ALTER TABLE "TokenUsage"
      ADD CONSTRAINT "TokenUsage_stageId_fkey"
      FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 10b. TokenUsage: telemetría por llamada (migración 20261103000000_token_usage_telemetry).
ALTER TABLE "TokenUsage" ADD COLUMN IF NOT EXISTS "latencyMs" INTEGER;
ALTER TABLE "TokenUsage" ADD COLUMN IF NOT EXISTS "attempts" INTEGER;
ALTER TABLE "TokenUsage" ADD COLUMN IF NOT EXISTS "outcome" TEXT;
ALTER TABLE "TokenUsage" ADD COLUMN IF NOT EXISTS "costKnown" BOOLEAN;
ALTER TABLE "TokenUsage" ADD COLUMN IF NOT EXISTS "estimated" BOOLEAN;
ALTER TABLE "TokenUsage" ADD COLUMN IF NOT EXISTS "modelActual" TEXT;

-- 11. Stage.mddLeaseFence: fencing token del lease MDD.
-- ADR 0004 (migración 20261103120000_stage_mdd_lease_fence).
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "mddLeaseFence" BIGINT;

-- 12. Stage.architectureGraph: PAG (OpenAPI/endpoints) separado de documentAst (MDD AST).
-- Design-First migración 20261104090000_stage_architecture_graph (CL-24).
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "architectureGraph" JSONB;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "architectureGraphSourceHash" TEXT;

UPDATE "Stage"
SET "architectureGraph" = "documentAst"
WHERE "architectureGraph" IS NULL
  AND "documentAst" IS NOT NULL
  AND "documentAst" ? 'endpoints';

-- 13. Design-First paso 5: designSpec por etapa + UserFigmaCredential (20261104110000).
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "designSpec" JSONB;
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "designSpecRevision" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "UserFigmaCredential" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenCiphertext" TEXT NOT NULL,
    "tokenKeyVersion" INTEGER NOT NULL,
    "figmaHandle" TEXT,
    "lastValidatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserFigmaCredential_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserFigmaCredential_userId_key" ON "UserFigmaCredential"("userId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'UserFigmaCredential_userId_fkey'
  ) THEN
    ALTER TABLE "UserFigmaCredential"
      ADD CONSTRAINT "UserFigmaCredential_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 13b. ProjectType.DESIGN_FIRST (20261104100000) — enum value aparte.
ALTER TYPE "ProjectType" ADD VALUE IF NOT EXISTS 'DESIGN_FIRST';

-- 14. The Forge v2 Fase 1: SpecEngineVersion + Stage.systemSpecGraph (20261129120000).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SpecEngineVersion') THEN
    CREATE TYPE "SpecEngineVersion" AS ENUM ('V1', 'V2');
  END IF;
END $$;

ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "specEngineVersion" "SpecEngineVersion" NOT NULL DEFAULT 'V1';
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "systemSpecGraph" JSONB;

-- 15. The Forge v2: migración de motor V1 -> V2 con snapshots (20261130120000).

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
