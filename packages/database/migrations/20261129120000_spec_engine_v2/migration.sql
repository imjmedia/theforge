-- The Forge v2 Fase 1: coexistencia nativa v1/v2 sin feature flag de entorno.
-- Default en BD = 'V1' para preservar todos los proyectos existentes intactos.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SpecEngineVersion') THEN
    CREATE TYPE "SpecEngineVersion" AS ENUM ('V1', 'V2');
  END IF;
END $$;

ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "specEngineVersion" "SpecEngineVersion" NOT NULL DEFAULT 'V1';
ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "systemSpecGraph" JSONB;
