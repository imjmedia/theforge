import { Injectable } from "@nestjs/common";
import { OpenAICompatibleAdapter } from "./adapters/openai-compatible.adapter.js";
import { AnthropicAdapter } from "./adapters/anthropic.adapter.js";
import { GeminiAdapter } from "./adapters/gemini.adapter.js";
import type { LLMProvider } from "./interfaces/llm-provider.interface.js";
import type { UserLLMRuntime } from "./providers/llm-runtime.types.js";
import { UserProvidersService } from "../user-providers/user-providers.service.js";

@Injectable()
export class AIFactory {
  constructor(private readonly userProviders: UserProvidersService) {}

  create(runtime: UserLLMRuntime): LLMProvider {
    switch (runtime.providerId) {
      case "openrouter":
      case "openai":
      case "cloudflare":
      case "groq":
        return new OpenAICompatibleAdapter(runtime);
      case "anthropic":
        return new AnthropicAdapter(runtime);
      case "gemini":
        return new GeminiAdapter(runtime);
      default:
        return new OpenAICompatibleAdapter(runtime);
    }
  }

  async resolveRuntime(userId: string): Promise<UserLLMRuntime> {
    return this.userProviders.resolveRuntime(userId);
  }

  async resolveAuditorRuntime(userId: string): Promise<UserLLMRuntime> {
    return this.userProviders.resolveAuditorRuntime(userId);
  }

  async resolveHighComplexityRuntime(userId: string): Promise<UserLLMRuntime> {
    return this.userProviders.resolveHighComplexityRuntime(userId);
  }

  async resolveClarifierRuntime(userId: string): Promise<UserLLMRuntime> {
    return this.userProviders.resolveClarifierRuntime(userId);
  }

  async resolveArchitectRuntime(userId: string): Promise<UserLLMRuntime> {
    return this.userProviders.resolveArchitectRuntime(userId);
  }

  async createForUser(userId: string): Promise<LLMProvider> {
    const runtime = await this.resolveRuntime(userId);
    return this.create(runtime);
  }

  /** Mismo adaptador que chat; runtime con `auditorChatModel` si está configurado en la instancia activa. */
  async createAuditorForUser(userId: string): Promise<LLMProvider> {
    const runtime = await this.resolveAuditorRuntime(userId);
    return this.create(runtime);
  }

  async resolveEmbeddingRuntime(userId: string): Promise<UserLLMRuntime> {
    return this.userProviders.resolveEmbeddingRuntime(userId);
  }

  async createEmbeddingForUser(userId: string): Promise<LLMProvider> {
    const runtime = await this.resolveEmbeddingRuntime(userId);
    return this.create(runtime);
  }

  async resolveSttRuntime(userId: string): Promise<UserLLMRuntime & { sttModel: string }> {
    return this.userProviders.resolveSttRuntime(userId);
  }

  async resolveVisionRuntime(userId: string): Promise<UserLLMRuntime & { visionModel: string }> {
    return this.userProviders.resolveVisionRuntime(userId);
  }

  async createForVisionUser(userId: string): Promise<LLMProvider> {
    const runtime = await this.resolveVisionRuntime(userId);
    return this.create(runtime);
  }

  async resolveImageRuntime(userId: string): Promise<(UserLLMRuntime & { imageModel: string }) | null> {
    return this.userProviders.resolveImageRuntime(userId);
  }

  async getRuntimeMediaConfig(userId: string) {
    return this.userProviders.getRuntimeMediaConfig(userId);
  }
}

/** @deprecated Use AIFactory.createForUser */
export async function createLLMProviderForUser(
  userId: string,
  factory: AIFactory,
): Promise<LLMProvider> {
  return factory.createForUser(userId);
}
