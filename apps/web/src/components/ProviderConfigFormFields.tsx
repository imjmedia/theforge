import { useMemo } from "react";
import { ExternalLink, Eye, EyeOff } from "lucide-react";
import { highMddTopModelCostHintEs } from "@theforge/business-rules";
import { isReasoningCapableModel } from "@theforge/shared-types";
import { Input } from "./ui";
import { cn } from "@/lib/utils";
import type { ProviderCatalogEntry } from "@/types/user-providers";
import type { UserProviderFormFields, UserProviderFormState } from "@/utils/user-provider-form";

function FormField({
  id,
  label,
  hint,
  error,
  required,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-[var(--foreground)]">
        {label}
        {required ? <span className="text-[var(--destructive)]"> *</span> : null}
      </label>
      {children}
      {hint && !error ? <p className="text-xs text-[var(--foreground-muted)]">{hint}</p> : null}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-[var(--destructive)]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ModelInput({
  id,
  label,
  value,
  onChange,
  onBlur,
  options,
  placeholder,
  required,
  error,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  options?: string[];
  placeholder?: string;
  required?: boolean;
  error?: string;
  className?: string;
}) {
  const uniqueOptions = useMemo(() => {
    if (!options?.length) return undefined;
    return [...new Set(options.filter(Boolean))];
  }, [options]);

  if (uniqueOptions?.length) {
    return (
      <FormField id={id} label={label} required={required} error={error}>
        <select
          id={id}
          className={cn(
            "flex h-9 w-full rounded-md border border-[var(--input-border)] bg-[var(--input)] px-3 py-1 text-sm text-[var(--foreground)] shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]",
            className,
          )}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          aria-invalid={!!error}
        >
          {!uniqueOptions.includes(value) && value ? (
            <option value={value}>{value}</option>
          ) : null}
          {uniqueOptions.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </FormField>
    );
  }

  return (
    <FormField id={id} label={label} required={required} error={error}>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        aria-invalid={!!error}
        className={className}
      />
    </FormField>
  );
}

export interface ProviderConfigFormFieldsProps {
  idPrefix: string;
  catalog: ProviderCatalogEntry;
  form: UserProviderFormState;
  isEditing: boolean;
  apiKeyVisible: boolean;
  onToggleApiKeyVisible: () => void;
  onPatch: (patch: Partial<UserProviderFormState>) => void;
  onBlurField: (field: UserProviderFormFields) => void;
  onClearFieldError: (field: UserProviderFormFields) => void;
  showError: (field: UserProviderFormFields) => string | undefined;
  inputErrorClass: (field: UserProviderFormFields) => string;
}

/** Campos BYOK compartidos (personal y instancias de equipo). */
export function ProviderConfigFormFields({
  idPrefix,
  catalog,
  form,
  isEditing,
  apiKeyVisible,
  onToggleApiKeyVisible,
  onPatch,
  onBlurField,
  onClearFieldError,
  showError,
  inputErrorClass,
}: ProviderConfigFormFieldsProps) {
  return (
    <>
      {catalog.apiKeyHelpUrl ? (
        <a
          href={catalog.apiKeyHelpUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-[var(--primary)] hover:underline"
        >
          Obtener clave API
          <ExternalLink className="h-3 w-3" />
        </a>
      ) : null}

      <FormField
        id={`${idPrefix}-api-key`}
        label={isEditing ? "Clave API (dejar vacío para no cambiar)" : "Clave API"}
        required={!isEditing}
        error={showError("apiKey")}
      >
        <div className="relative">
          <Input
            id={`${idPrefix}-api-key`}
            name={`${idPrefix}-api-key`}
            type={apiKeyVisible ? "text" : "password"}
            autoComplete="new-password"
            data-1p-ignore
            data-lpignore="true"
            value={form.apiKey}
            onChange={(e) => {
              onPatch({ apiKey: e.target.value });
              onClearFieldError("apiKey");
            }}
            onBlur={() => onBlurField("apiKey")}
            placeholder={isEditing ? "••••••••" : "sk-…"}
            aria-invalid={!!showError("apiKey")}
            className={cn("pr-10", inputErrorClass("apiKey"))}
          />
          <button
            type="button"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--foreground-muted)]"
            onClick={onToggleApiKeyVisible}
            tabIndex={-1}
            aria-label={apiKeyVisible ? "Ocultar clave" : "Mostrar clave"}
          >
            {apiKeyVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </FormField>

      <FormField
        id={`${idPrefix}-chat-model`}
        label="Modelo de chat"
        required
        hint={`ID del modelo (p. ej. ${catalog.defaultChatModel} u openrouter/free).`}
        error={showError("chatModel")}
      >
        <Input
          id={`${idPrefix}-chat-model`}
          value={form.chatModel}
          onChange={(e) => {
            onPatch({ chatModel: e.target.value });
            onClearFieldError("chatModel");
          }}
          onBlur={() => onBlurField("chatModel")}
          placeholder={catalog.defaultChatModel}
          aria-invalid={!!showError("chatModel")}
          className={cn("font-mono text-xs", inputErrorClass("chatModel"))}
        />
      </FormField>

      <FormField
        id={`${idPrefix}-fallbacks`}
        label="Modelos de respaldo (opcional)"
        hint="Separados por coma. Se usan si el modelo principal falla."
        error={showError("chatModelFallbacks")}
      >
        <Input
          id={`${idPrefix}-fallbacks`}
          value={form.chatModelFallbacks}
          onChange={(e) => {
            onPatch({ chatModelFallbacks: e.target.value });
            onClearFieldError("chatModelFallbacks");
          }}
          onBlur={() => onBlurField("chatModelFallbacks")}
          aria-invalid={!!showError("chatModelFallbacks")}
          className={inputErrorClass("chatModelFallbacks")}
        />
      </FormField>

      <FormField
        id={`${idPrefix}-auditor-model`}
        label="Modelo auditor / planner (opcional)"
        hint="MDD Auditor (v1 y v2), Tasks Planner y Tasks Auditor LLM. Vacío = mismo que modelo de chat. Misma clave API y proveedor (p. ej. openai/gpt-4o en OpenRouter)."
        error={showError("auditorChatModel")}
      >
        <Input
          id={`${idPrefix}-auditor-model`}
          value={form.auditorChatModel}
          onChange={(e) => {
            onPatch({ auditorChatModel: e.target.value });
            onClearFieldError("auditorChatModel");
          }}
          onBlur={() => onBlurField("auditorChatModel")}
          placeholder="p. ej. anthropic/claude-opus-4"
          aria-invalid={!!showError("auditorChatModel")}
          className={cn("font-mono text-xs", inputErrorClass("auditorChatModel"))}
        />
      </FormField>

      <FormField
        id={`${idPrefix}-clarifier-model`}
        label="Modelo clarificador MDD v2 (opcional)"
        hint="Agente Clarificador del pipeline MDD v2. Vacío = mismo que modelo de chat. Ideal para un modelo rápido y económico."
        error={showError("clarifierChatModel")}
      >
        <Input
          id={`${idPrefix}-clarifier-model`}
          value={form.clarifierChatModel}
          onChange={(e) => {
            onPatch({ clarifierChatModel: e.target.value });
            onClearFieldError("clarifierChatModel");
          }}
          onBlur={() => onBlurField("clarifierChatModel")}
          placeholder="p. ej. google/gemini-3.5-flash-lite"
          aria-invalid={!!showError("clarifierChatModel")}
          className={cn("font-mono text-xs", inputErrorClass("clarifierChatModel"))}
        />
      </FormField>

      <FormField
        id={`${idPrefix}-architect-model`}
        label="Modelo arquitecto MDD v2 (opcional)"
        hint="Agente Arquitecto estructurado (SystemSpecGraph) en MDD v2. Vacío = mismo que modelo de chat. Misma clave API y proveedor."
        error={showError("architectChatModel")}
      >
        <Input
          id={`${idPrefix}-architect-model`}
          value={form.architectChatModel}
          onChange={(e) => {
            onPatch({ architectChatModel: e.target.value });
            onClearFieldError("architectChatModel");
          }}
          onBlur={() => onBlurField("architectChatModel")}
          placeholder="p. ej. anthropic/claude-sonnet-4.5"
          aria-invalid={!!showError("architectChatModel")}
          className={cn("font-mono text-xs", inputErrorClass("architectChatModel"))}
        />
      </FormField>

      <FormField
        id={`${idPrefix}-high-complexity-model`}
        label="Modelo top MDD HIGH v1 (opcional)"
        hint={highMddTopModelCostHintEs()}
        error={showError("highComplexityChatModel")}
      >
        <Input
          id={`${idPrefix}-high-complexity-model`}
          value={form.highComplexityChatModel}
          onChange={(e) => {
            onPatch({ highComplexityChatModel: e.target.value });
            onClearFieldError("highComplexityChatModel");
          }}
          onBlur={() => onBlurField("highComplexityChatModel")}
          placeholder="p. ej. anthropic/claude-opus-4"
          aria-invalid={!!showError("highComplexityChatModel")}
          className={cn("font-mono text-xs", inputErrorClass("highComplexityChatModel"))}
        />
      </FormField>

      {[form.chatModel, form.architectChatModel, form.clarifierChatModel, form.auditorChatModel].some((m) =>
        isReasoningCapableModel(m),
      ) ? (
        <FormField
          id={`${idPrefix}-reasoning-effort`}
          label="Nivel de razonamiento (opcional)"
          hint="Para modelos con thinking (Gemini 2.5/3/4, o1/o3/o4, GPT-5, Claude 4). «Bajo» o «Medio» evita timeouts en el Arquitecto MDD v2; «Alto» requiere presupuestos amplios en Ajustes → Sistema."
        >
          <select
            id={`${idPrefix}-reasoning-effort`}
            value={form.reasoningEffort}
            onChange={(e) => onPatch({ reasoningEffort: e.target.value })}
            className="flex h-9 w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-3 py-1 text-sm text-[var(--foreground)] shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]"
          >
            <option value="">Automático (default del modelo)</option>
            <option value="none">Sin razonamiento (none — más rápido)</option>
            <option value="minimal">Mínimo (minimal)</option>
            <option value="low">Bajo (low — recomendado para JSON)</option>
            <option value="medium">Medio (medium)</option>
            <option value="high">Alto (high — más lento)</option>
          </select>
        </FormField>
      ) : null}

      {catalog.supportsEmbeddings ? (
        <ModelInput
          id={`${idPrefix}-embedding`}
          label="Modelo de embeddings"
          value={form.embeddingModel}
          onChange={(v) => {
            onPatch({ embeddingModel: v });
            onClearFieldError("embeddingModel");
          }}
          onBlur={() => onBlurField("embeddingModel")}
          options={catalog.embeddingModels}
          placeholder={catalog.defaultEmbeddingModel ?? ""}
          error={showError("embeddingModel")}
          className={inputErrorClass("embeddingModel")}
        />
      ) : null}

      {catalog.supportsStt ? (
        <ModelInput
          id={`${idPrefix}-stt`}
          label="Modelo de transcripción (STT)"
          value={form.sttModel}
          onChange={(v) => {
            onPatch({ sttModel: v });
            onClearFieldError("sttModel");
          }}
          onBlur={() => onBlurField("sttModel")}
          placeholder={catalog.defaultSttModel ?? "whisper-1"}
          error={showError("sttModel")}
          className={inputErrorClass("sttModel")}
        />
      ) : null}

      {catalog.supportsVision ? (
        <>
          <FormField
            id={`${idPrefix}-vision`}
            label="Modelo de visión"
            hint="Se usa cuando el mensaje incluye imágenes. Vacío = valor del catálogo o modelo de chat."
            error={showError("visionModel")}
          >
            <Input
              id={`${idPrefix}-vision`}
              value={form.visionModel}
              onChange={(e) => {
                onPatch({ visionModel: e.target.value });
                onClearFieldError("visionModel");
              }}
              onBlur={() => onBlurField("visionModel")}
              placeholder={catalog.defaultVisionModel ?? "gpt-4o"}
              aria-invalid={!!showError("visionModel")}
              className={cn("font-mono text-xs", inputErrorClass("visionModel"))}
            />
          </FormField>
          <FormField
            id={`${idPrefix}-vision-fallback`}
            label="Respaldo de visión (opcional)"
            hint="Si falla el modelo de visión. Separado del respaldo de chat."
            error={showError("visionModelFallback")}
          >
            <Input
              id={`${idPrefix}-vision-fallback`}
              value={form.visionModelFallback}
              onChange={(e) => {
                onPatch({ visionModelFallback: e.target.value });
                onClearFieldError("visionModelFallback");
              }}
              onBlur={() => onBlurField("visionModelFallback")}
              aria-invalid={!!showError("visionModelFallback")}
              className={cn("font-mono text-xs", inputErrorClass("visionModelFallback"))}
            />
          </FormField>
        </>
      ) : null}

      {catalog.baseUrlEditable ? (
        <FormField
          id={`${idPrefix}-base-url`}
          label="URL base"
          hint="Para Cloudflare se construye a partir del Account ID si se deja vacía."
          error={showError("baseUrl")}
        >
          <Input
            id={`${idPrefix}-base-url`}
            value={form.baseUrl}
            onChange={(e) => {
              onPatch({ baseUrl: e.target.value });
              onClearFieldError("baseUrl");
            }}
            onBlur={() => onBlurField("baseUrl")}
            className={cn("font-mono text-xs", inputErrorClass("baseUrl"))}
          />
        </FormField>
      ) : null}

      {(catalog.extraFields ?? []).map((field) => {
        const fieldKey = `extra:${field.key}` as UserProviderFormFields;
        return (
          <FormField
            key={field.key}
            id={`${idPrefix}-extra-${field.key}`}
            label={field.label}
            required={field.required}
            hint={field.helpText}
            error={showError(fieldKey)}
          >
            <Input
              id={`${idPrefix}-extra-${field.key}`}
              value={form.extras[field.key] ?? ""}
              onChange={(e) => {
                onPatch({
                  extras: { ...form.extras, [field.key]: e.target.value },
                });
                onClearFieldError(fieldKey);
              }}
              onBlur={() => onBlurField(fieldKey)}
              placeholder={field.placeholder}
              aria-invalid={!!showError(fieldKey)}
              className={inputErrorClass(fieldKey)}
            />
          </FormField>
        );
      })}
    </>
  );
}
