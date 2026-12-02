ALTER TABLE "ProviderInstance" ADD COLUMN IF NOT EXISTS "clarifierChatModel" TEXT;
ALTER TABLE "ProviderInstance" ADD COLUMN IF NOT EXISTS "architectChatModel" TEXT;
