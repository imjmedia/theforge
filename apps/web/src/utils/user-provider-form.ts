import { normalizeReasoningEffort } from "@theforge/shared-types";
import type {
  ProviderCatalogEntry,
  ProviderInstanceSummary,
  UserProviderConfigSummary,
} from "@/types/user-providers";

export interface UserProviderFormState {
  apiKey: string;
  chatModel: string;
  chatModelFallbacks: string;
  auditorChatModel: string;
  clarifierChatModel: string;
  architectChatModel: string;
  highComplexityChatModel: string;
  embeddingModel: string;
  sttModel: string;
  visionModel: string;
  visionModelFallback: string;
  reasoningEffort: string;
  baseUrl: string;
  extras: Record<string, string>;
}

export function visionFallbackFromExtras(raw?: Record<string, unknown> | null): string {
  const v = raw?.visionModelFallback;
  return typeof v === "string" ? v : "";
}

export function reasoningEffortFromExtras(raw?: Record<string, unknown> | null): string {
  return normalizeReasoningEffort(raw?.reasoningEffort) ?? "";
}

export function extrasFromRecord(
  catalog: ProviderCatalogEntry,
  raw?: Record<string, unknown> | null,
): Record<string, string> {
  const extrasRaw = raw ?? {};
  return Object.fromEntries(
    (catalog.extraFields ?? []).map((f) => {
      const v = extrasRaw[f.key];
      if (typeof v === "string") return [f.key, v];
      if (v != null && f.key === "headers") return [f.key, JSON.stringify(v)];
      return [f.key, ""];
    }),
  );
}

export function configFormFromInstance(
  inst: ProviderInstanceSummary,
  catalog: ProviderCatalogEntry,
): UserProviderFormState {
  return {
    apiKey: "",
    chatModel: inst.chatModel,
    chatModelFallbacks: inst.chatModelFallbacks?.join(", ") ?? "",
    auditorChatModel: inst.auditorChatModel ?? "",
    clarifierChatModel: inst.clarifierChatModel ?? "",
    architectChatModel: inst.architectChatModel ?? "",
    highComplexityChatModel: inst.highComplexityChatModel ?? "",
    embeddingModel: inst.embeddingModel ?? "",
    sttModel: inst.sttModel ?? "",
    visionModel: inst.visionModel ?? "",
    visionModelFallback: visionFallbackFromExtras(inst.extras),
    reasoningEffort: reasoningEffortFromExtras(inst.extras),
    baseUrl: inst.baseUrl ?? "",
    extras: extrasFromRecord(catalog, inst.extras),
  };
}

export function configFormFromUserConfig(
  catalog: ProviderCatalogEntry,
  cfg: UserProviderConfigSummary,
): UserProviderFormState {
  return {
    apiKey: "",
    chatModel: cfg.chatModel || catalog.defaultChatModel,
    chatModelFallbacks: cfg.chatModelFallbacks?.join(", ") ?? "",
    auditorChatModel: "",
    clarifierChatModel: "",
    architectChatModel: "",
    highComplexityChatModel: "",
    embeddingModel: cfg.embeddingModel ?? catalog.defaultEmbeddingModel ?? "",
    sttModel: cfg.sttModel ?? catalog.defaultSttModel ?? "",
    visionModel: cfg.visionModel ?? catalog.defaultVisionModel ?? "",
    visionModelFallback: visionFallbackFromExtras(cfg.extras),
    reasoningEffort: reasoningEffortFromExtras(cfg.extras),
    baseUrl: cfg.baseUrl ?? catalog.defaultBaseUrl,
    extras: extrasFromRecord(catalog, cfg.extras),
  };
}

/** Formulario vacío para «agregar proveedor» (sin modelos precargados del catálogo). */
export function createEmptyUserProviderForm(
  catalog: ProviderCatalogEntry,
): UserProviderFormState {
  return {
    apiKey: "",
    chatModel: catalog.defaultChatModel,
    chatModelFallbacks: "",
    auditorChatModel: "",
    clarifierChatModel: "",
    architectChatModel: "",
    highComplexityChatModel: "",
    embeddingModel: catalog.defaultEmbeddingModel ?? "",
    sttModel: catalog.defaultSttModel ?? "",
    visionModel: catalog.defaultVisionModel ?? "",
    visionModelFallback: "",
    reasoningEffort: "",
    baseUrl: "",
    extras: Object.fromEntries(
      (catalog.extraFields ?? []).map((f) => [f.key, ""]),
    ),
  };
}

export type UserProviderFormFields =
  | "apiKey"
  | "chatModel"
  | "chatModelFallbacks"
  | "auditorChatModel"
  | "clarifierChatModel"
  | "architectChatModel"
  | "highComplexityChatModel"
  | "embeddingModel"
  | "sttModel"
  | "visionModel"
  | "visionModelFallback"
  | "baseUrl"
  | `extra:${string}`;

export type UserProviderFormErrors = Partial<Record<UserProviderFormFields, string>>;

export function parseFallbacks(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function buildExtrasPayload(
  catalog: ProviderCatalogEntry,
  extras: Record<string, string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of catalog.extraFields ?? []) {
    const raw = extras[field.key]?.trim() ?? "";
    if (!raw) continue;
    if (field.key === "headers") {
      try {
        out.headers = JSON.parse(raw) as unknown;
      } catch {
        out.headers = raw;
      }
    } else {
      out[field.key] = raw;
    }
  }
  return out;
}

/** Fusiona extras del catálogo con campos de visión (respaldo en JSON extras). */
export function buildProviderExtrasPayload(
  catalog: ProviderCatalogEntry,
  form: Pick<UserProviderFormState, "extras" | "visionModelFallback" | "reasoningEffort">,
): Record<string, unknown> {
  const out = buildExtrasPayload(catalog, form.extras);
  const vf = form.visionModelFallback.trim();
  if (vf) out.visionModelFallback = vf;
  const re = normalizeReasoningEffort(form.reasoningEffort);
  if (re) out.reasoningEffort = re;
  return out;
}

export function validateUserProviderForm(args: {
  catalog: ProviderCatalogEntry;
  form: UserProviderFormState;
  isEditing: boolean;
}): UserProviderFormErrors {
  const { catalog, form } = args;
  const errors: UserProviderFormErrors = {};

  if (!args.isEditing && !form.apiKey.trim()) {
    errors.apiKey = "La clave API es obligatoria";
  }

  if (!form.chatModel.trim()) {
    errors.chatModel = "El modelo de chat es obligatorio";
  } else if (form.chatModel.trim().length < 2) {
    errors.chatModel = "Indica un modelo de chat válido";
  }

  const fallbacks = parseFallbacks(form.chatModelFallbacks);
  if (form.chatModelFallbacks.trim() && fallbacks.length === 0) {
    errors.chatModelFallbacks =
      "Los modelos de respaldo deben ser nombres separados por coma";
  }
  for (const fb of fallbacks) {
    if (fb === form.chatModel.trim()) {
      errors.chatModelFallbacks = "El modelo de respaldo no puede ser igual al principal";
      break;
    }
  }

  const validateOptionalAgentModel = (
    field: "auditorChatModel" | "clarifierChatModel" | "architectChatModel" | "highComplexityChatModel",
    invalidMsg: string,
  ) => {
    const val = form[field].trim();
    if (!val) return;
    if (val.length < 2) {
      errors[field] = invalidMsg;
    } else if (val === form.chatModel.trim()) {
      errors[field] =
        "Si es el mismo que el de chat, déjalo vacío (se usará el modelo de chat)";
    }
  };

  validateOptionalAgentModel("auditorChatModel", "Indica un modelo auditor/planner válido");
  validateOptionalAgentModel("clarifierChatModel", "Indica un modelo clarificador válido");
  validateOptionalAgentModel("architectChatModel", "Indica un modelo arquitecto válido");
  validateOptionalAgentModel("highComplexityChatModel", "Indica un modelo top válido para MDD HIGH");

  if (catalog.supportsEmbeddings && form.embeddingModel.trim()) {
    if (form.embeddingModel.trim().length < 2) {
      errors.embeddingModel = "Indica un modelo de embeddings válido";
    }
  }

  if (catalog.supportsStt && form.sttModel.trim() && form.sttModel.trim().length < 2) {
    errors.sttModel = "Indica un modelo de transcripción válido";
  }

  if (catalog.supportsVision && form.visionModel.trim() && form.visionModel.trim().length < 2) {
    errors.visionModel = "Indica un modelo de visión válido";
  }

  if (catalog.supportsVision && form.visionModelFallback.trim() && form.visionModelFallback.trim().length < 2) {
    errors.visionModelFallback = "Indica un modelo de respaldo de visión válido";
  }

  if (catalog.baseUrlEditable && form.baseUrl.trim()) {
    try {
      const u = new URL(form.baseUrl.trim());
      if (!/^https?:$/i.test(u.protocol)) {
        errors.baseUrl = "La URL base debe usar http o https";
      }
    } catch {
      errors.baseUrl = "URL base no válida";
    }
  }

  for (const field of catalog.extraFields ?? []) {
    const key = `extra:${field.key}` as UserProviderFormFields;
    const raw = form.extras[field.key]?.trim() ?? "";
    if (field.required && !raw) {
      errors[key] = `${field.label} es obligatorio`;
      continue;
    }
    if (field.key === "headers" && raw) {
      try {
        JSON.parse(raw);
      } catch {
        errors[key] = "Headers debe ser JSON válido";
      }
    }
  }

  return errors;
}
