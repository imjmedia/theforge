import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatAnthropic } from "@langchain/anthropic";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAI } from "@langchain/openai";
import { isReasoningCapableModel, normalizeReasoningEffort } from "@theforge/shared-types";
import {
  resolveLlmMaxTokensForPurpose,
  type LlmOutputTokenPurpose,
  resolveLangChainChatTemperature,
} from "../../ai/config/llm-config.js";
import type { AIFactory } from "../../ai/ai.factory.js";
import type { UserLLMRuntime } from "../../ai/providers/llm-runtime.types.js";
import type { ProviderId } from "../../ai/providers/provider-catalog.js";
import { resolvePlatformConfigNumber } from "../../system-config/platform-config.runtime.js";
import { resolveLlmTimeoutMs } from "../utils/mdd-llm-timeout.util.js";
import { ChainedFallbackChatModel } from "./chained-fallback-chat-model.js";
import { OpenRouterFallbackChatModel } from "./openrouter-fallback-chat-model.js";

/**
 * Factory de LLMs para el grafo MDD (DBGA, MDD high-complexity, Auditor, etc.).
 *
 * Cada `BaseChatModel` retornado se pasa al wrapper `invokeLlmWithRetry`
 * (mdd-llm-retry.util.ts). A su vez, ese wrapper extrae `usage_metadata`
 * del `AIMessage` retornado por LangChain y lo registra como `TokenUsage`
 * usando `deriveLlmIdentity(llm)` para reconstruir el `providerId`/`modelId`.
 *
 * IMPORTANTE — atribución de provider:
 *   Los adapters del módulo `ai/` (OpenAI-compat, Anthropic, Gemini) ya
 *   tienen `runtime.providerId` directo. El grafo MDD, en cambio, sólo
 *   recibe el `BaseChatModel`, así que la atribución depende de:
 *     1. Nombre de clase (`ChatAnthropic`, `ChatGoogleGenerativeAI`, `ChatBedrock`).
 *     2. `baseURL` en `configuration.baseURL` / `client.baseURL` / `lc_kwargs.baseURL`
 *        o `anthropicApiUrl` (OpenRouter, Groq, Cloudflare, OpenAI nativo).
 *     3. Heurística del slug del modelo (`anthropic/…` → OpenRouter, etc.).
 *   Si añades un nuevo proveedor o cambias la estructura de la config aquí,
 *   actualiza `deriveLlmIdentity` y `detectProviderFromBaseURL` en
 *   `mdd-llm-retry.util.ts`. El bug original: OpenRouter entraba vía
 *   `ChatOpenAI` con `baseURL = openrouter.ai/api/v1`; la heurística por
 *   clase devolvía `providerId: "openai"` y el coste caía a 0 USD.
 */


function chatModelChain(runtime: UserLLMRuntime): string[] {
  const chain = [runtime.chatModel, ...(runtime.chatModelFallbacks ?? [])];
  const seen = new Set<string>();
  return chain.filter((m) => {
    if (!m || seen.has(m)) return false;
    seen.add(m);
    return true;
  });
}

/**
 * Identidad estable de la cadena de modelos de un LLM: `providerId:modelo1>modelo2…` (orden de
 * fallback). Sirve para la clave de la caché por nodo: otro proveedor, modelo u orden de fallbacks
 * da otra cadena. Solo lectura; no incluye claves ni URLs.
 */
export function describeLlmModelChain(llm: BaseChatModel): string {
  const c = llm as unknown as {
    providerId?: unknown;
    modelChain?: unknown;
    modelName?: unknown;
    model?: unknown;
  };
  const provider =
    typeof c.providerId === "string" && c.providerId
      ? c.providerId
      : ((llm.constructor as { name?: string }).name ?? "unknown");
  let chain: string[] = [];
  if (Array.isArray(c.modelChain)) {
    chain = c.modelChain.filter((m): m is string => typeof m === "string");
  } else if (typeof c.modelName === "string" && c.modelName) {
    chain = [c.modelName];
  } else if (typeof c.model === "string" && c.model) {
    chain = [c.model];
  }
  return `${provider}:${chain.length > 0 ? chain.join(">") : "unknown"}`;
}

/** Opciones de creación del LLM (p. ej. temperature baja para nodos estructurales del MDD). */
export type CreateDbgaLLMOptions = {
  temperature?: number;
  /** Perfil de salida; default `langgraph` (16K por nodo). */
  outputTokenPurpose?: LlmOutputTokenPurpose;
  /** Tope explícito de salida (F6 per-scope); acotado por `llmMaxTokens()`. */
  maxTokensOverride?: number;
};

/** Alcance Arquitecto MDD para tope de tokens de salida (F6). */
export type MddArchitectScopeToken =
  | "stack"
  | "data_model"
  | "api_contracts"
  | "section5"
  | "security"
  | "integration"
  | "full";

/** Topes F6 por pasada scoped (chars ≈ tokens en modelos modernos). */
export const MDD_ARCHITECT_SCOPE_MAX_TOKENS: Record<MddArchitectScopeToken, number> = {
  stack: 4_096,
  data_model: 8_192,
  api_contracts: 12_288,
  section5: 3_072,
  security: 12_288,
  integration: 4_096,
  full: 65_536,
};

export function resolveMddArchitectScopeMaxTokens(scope: MddArchitectScopeToken): number {
  const cap = MDD_ARCHITECT_SCOPE_MAX_TOKENS[scope] ?? MDD_ARCHITECT_SCOPE_MAX_TOKENS.full;
  return Math.min(cap, resolveLlmMaxTokensForPurpose("langgraph"));
}

/** Nodos del pipeline MDD v2 con tope de salida propio. */
export type MddV2NodeToken = "clarifier" | "architect" | "auditor";

/** Topes de tokens de salida por defecto por nodo v2 (configurables vía Ajustes → Sistema). */
export const MDD_V2_NODE_MAX_TOKENS: Record<MddV2NodeToken, number> = {
  clarifier: 8_192,
  architect: 65_536,
  auditor: 16_384,
};

const MDD_V2_NODE_MAX_TOKENS_CONFIG_KEY: Record<MddV2NodeToken, string> = {
  clarifier: "langgraph_mdd_v2_clarifier_max_tokens",
  architect: "langgraph_mdd_v2_architect_max_tokens",
  auditor: "langgraph_mdd_v2_auditor_max_tokens",
};

/** Temperatura baja de los nodos v2 (salida JSON estructural reproducible), igual que los nodos estructurales v1. */
export const MDD_V2_TEMPERATURE = 0.2;

/** Tope efectivo del nodo v2: valor en Ajustes → Sistema / env / default acotado por el perfil `langgraph` y `llmMaxTokens()`. */
export function resolveMddV2NodeMaxTokens(node: MddV2NodeToken): number {
  const configured = resolvePlatformConfigNumber(MDD_V2_NODE_MAX_TOKENS_CONFIG_KEY[node]);
  return Math.min(configured, resolveLlmMaxTokensForPurpose("langgraph"));
}

function buildChatOpenAI(
  runtime: UserLLMRuntime,
  model: string,
  temperatureOverride?: number,
  maxTokens?: number,
): ChatOpenAI {
  // ⚠️ `configuration.baseURL` es la señal canónica que `deriveLlmIdentity`
  // (utils/mdd-llm-retry.util.ts) usa para distinguir OpenRouter / Groq /
  // Cloudflare / OpenAI nativo en la cascada de detección. Si cambias la
  // estructura de configuración aquí, actualiza `readBaseURL()` en ese util
  // y la lista de heurísticas en `detectProviderFromBaseURL`.
  const reasoningEffort = normalizeReasoningEffort(runtime.extras?.reasoningEffort);
  const modelKwargs: Record<string, unknown> | undefined =
    reasoningEffort && isReasoningCapableModel(model)
      ? runtime.providerId === "openrouter"
        ? { reasoning: { effort: reasoningEffort } }
        : runtime.providerId === "openai"
          ? { reasoning_effort: reasoningEffort === "none" ? "minimal" : reasoningEffort }
          : undefined
      : undefined;

  return new ChatOpenAI({
    model,
    temperature: resolveLangChainChatTemperature(temperatureOverride),
    maxTokens: maxTokens ?? resolveLlmMaxTokensForPurpose("langgraph"),
    timeout: resolveLlmTimeoutMs(),
    openAIApiKey: runtime.apiKey,
    configuration: { baseURL: runtime.baseURL },
    ...(modelKwargs ? { modelKwargs } : {}),
  });
}

function buildLangChainChat(
  runtime: UserLLMRuntime,
  model: string,
  temperatureOverride?: number,
  maxTokens?: number,
): BaseChatModel {
  const temperature = resolveLangChainChatTemperature(temperatureOverride);
  const outputCap = maxTokens ?? resolveLlmMaxTokensForPurpose("langgraph");
  switch (runtime.providerId as ProviderId) {
    case "anthropic":
      return new ChatAnthropic({
        model,
        apiKey: runtime.apiKey,
        temperature,
        maxTokens: outputCap,
        clientOptions: { timeout: resolveLlmTimeoutMs() },
      });
    case "gemini":
      return new ChatGoogleGenerativeAI({
        model,
        apiKey: runtime.apiKey,
        temperature,
        maxOutputTokens: outputCap,
        // Timeout: invokeLlmWithRetry (AbortSignal) — GoogleGenerativeAIChatInput no expone timeout SDK.
      });
    case "openrouter":
    case "openai":
    case "cloudflare":
    case "groq":
    default:
      return buildChatOpenAI(runtime, model, temperatureOverride, outputCap);
  }
}

function buildWithFallbacks(
  runtime: UserLLMRuntime,
  models: string[],
  build: (model: string) => BaseChatModel,
  temperatureOverride?: number,
  maxTokens?: number,
): BaseChatModel {
  if (models.length <= 1) {
    return build(models[0]!);
  }
  if (
    runtime.providerId === "openrouter" ||
    runtime.providerId === "openai" ||
    runtime.providerId === "cloudflare" ||
    runtime.providerId === "groq"
  ) {
    return new OpenRouterFallbackChatModel(
      (model) => buildChatOpenAI(runtime, model, temperatureOverride, maxTokens),
      models,
      undefined,
      // Telemetría: el wrapper no expone configuration.baseURL, así que
      // pasamos el providerId explícitamente para que deriveLlmIdentity
      // (mdd-llm-retry.util.ts) lo lea y no devuelva "modelId=unknown".
      runtime.providerId,
      // Modelo primario de la cadena (`runtime.chatModel`). Sin esto el
      // catálogo de pricing no encuentra la entrada y el costeSale a 0 USD.
      models[0],
    );
  }
  return new ChainedFallbackChatModel(build, models, undefined, undefined, runtime.providerId, models[0]);
}

export function createDbgaLLMFromRuntime(runtime: UserLLMRuntime, opts?: CreateDbgaLLMOptions): BaseChatModel {
  const models = chatModelChain(runtime);
  const purpose = opts?.outputTokenPurpose ?? "langgraph";
  const maxTokens =
    opts?.maxTokensOverride != null
      ? resolveLlmMaxTokensForPurpose(purpose, opts.maxTokensOverride)
      : resolveLlmMaxTokensForPurpose(purpose);
  return buildWithFallbacks(
    runtime,
    models,
    (model) => buildLangChainChat(runtime, model, opts?.temperature, maxTokens),
    opts?.temperature,
    maxTokens,
  );
}

/**
 * Factory for DBGA / MDD graphs: runtime BYOK del usuario (todos los proveedores del catálogo).
 * `opts.temperature` baja la temperatura (p. ej. 0.2 para nodos estructurales del MDD → reproducibilidad).
 */
export async function createDbgaLLM(aiFactory: AIFactory, userId: string, opts?: CreateDbgaLLMOptions): Promise<BaseChatModel> {
  const runtime = await aiFactory.resolveRuntime(userId);
  return createDbgaLLMFromRuntime(runtime, opts);
}

/**
 * LLM de Auditor (grafo MDD), Tasks Planner y Tasks Auditor LLM: `resolveAuditorRuntime` —
 * misma instancia activa con `auditorChatModel` opcional; si no hay override, `chatModel` del proveedor.
 */
export async function createMddAuditorLLM(
  aiFactory: AIFactory,
  userId: string,
): Promise<BaseChatModel> {
  const runtime = await aiFactory.resolveAuditorRuntime(userId);
  return createDbgaLLMFromRuntime(runtime, { outputTokenPurpose: "auditor" });
}

/** LLMs por nodo del pipeline v2 (cada uno con su `maxTokensOverride` y temperatura estructural). */
export type MddV2NodeLlms = {
  clarifierLlm: BaseChatModel;
  architectLlm: BaseChatModel;
  auditorLlm: BaseChatModel;
};

/**
 * Crea los LLMs de los nodos v2: clarifier 4K, arquitecto hasta 65K y auditor 16K, todos con temperatura 0.2.
 * `build` es inyectable solo para pruebas.
 *
 * @param runtime - Runtime estructural (clarifier y arquitecto).
 * @param auditorRuntime - Runtime del auditor (`resolveAuditorRuntime`).
 * @param build - Constructor del LLM (default `createDbgaLLMFromRuntime`).
 */
export function createMddV2NodeLlms(
  runtime: UserLLMRuntime,
  auditorRuntime: UserLLMRuntime,
  build: typeof createDbgaLLMFromRuntime = createDbgaLLMFromRuntime,
  nodeRuntimes?: {
    clarifierRuntime?: UserLLMRuntime;
    architectRuntime?: UserLLMRuntime;
  },
): MddV2NodeLlms {
  const opts = (node: MddV2NodeToken, purpose?: LlmOutputTokenPurpose): CreateDbgaLLMOptions => ({
    temperature: MDD_V2_TEMPERATURE,
    maxTokensOverride: resolveMddV2NodeMaxTokens(node),
    ...(purpose ? { outputTokenPurpose: purpose } : {}),
  });
  return {
    clarifierLlm: build(nodeRuntimes?.clarifierRuntime ?? runtime, opts("clarifier")),
    architectLlm: build(nodeRuntimes?.architectRuntime ?? runtime, opts("architect")),
    auditorLlm: build(auditorRuntime, opts("auditor", "auditor")),
  };
}

/**
 * LLM para §3 (modelo de datos) en pipeline HIGH: `highComplexityChatModel` opcional en la instancia;
 * si no hay override, mismo runtime que chat estructural.
 */
export async function createMddHighComplexityLLM(
  aiFactory: AIFactory,
  userId: string,
  opts?: CreateDbgaLLMOptions,
): Promise<BaseChatModel> {
  const runtime = await aiFactory.resolveHighComplexityRuntime(userId);
  const maxTokensOverride = opts?.maxTokensOverride ?? resolveMddArchitectScopeMaxTokens("data_model");
  return createDbgaLLMFromRuntime(runtime, { ...opts, maxTokensOverride });
}

/**
 * LLM rápido para chunks §4 (F6): primer fallback del runtime estructural, si existe.
 */
export function createMddApiContractsChunkLlmFromRuntime(
  runtime: UserLLMRuntime,
  opts?: Omit<CreateDbgaLLMOptions, "maxTokensOverride">,
): BaseChatModel | null {
  const fast = runtime.chatModelFallbacks?.[0]?.trim();
  if (!fast) return null;
  return createDbgaLLMFromRuntime(
    { ...runtime, chatModel: fast, chatModelFallbacks: [] },
    {
      temperature: opts?.temperature,
      outputTokenPurpose: opts?.outputTokenPurpose,
      maxTokensOverride: resolveMddArchitectScopeMaxTokens("api_contracts"),
    },
  );
}
