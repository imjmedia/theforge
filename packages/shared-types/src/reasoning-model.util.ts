/**
 * Utilidades compartidas para detectar modelos con nivel de razonamiento configurable
 * (OpenRouter `reasoning.effort`, OpenAI `reasoning_effort`, Gemini thinking, etc.).
 */

export const REASONING_EFFORT_LEVELS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
] as const;

export type ReasoningEffortLevel = (typeof REASONING_EFFORT_LEVELS)[number];

const REASONING_MODEL_PATTERNS: readonly RegExp[] = [
  /(?:^|\/)gemini-(?:2\.5|3|4)/i,
  /(?:^|\/)(?:o1|o3|o4)(?:$|-)/i,
  /(?:^|\/)gpt-5/i,
  /(?:^|\/)claude-(?:3[.-]7|sonnet-4|opus-4|haiku-4|4|5)/i,
  /(?:^|\/)deepseek-r1/i,
  /(?:^|\/)(?:qwq|qwen3)/i,
  /(?:^|\/)grok-(?:3-mini|4)/i,
];

/** Normaliza un valor crudo de `extras.reasoningEffort`; devuelve `null` si es vacío o inválido. */
export function normalizeReasoningEffort(raw: unknown): ReasoningEffortLevel | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  return (REASONING_EFFORT_LEVELS as readonly string[]).includes(v)
    ? (v as ReasoningEffortLevel)
    : null;
}

/** Devuelve `true` si el slug del modelo soporta ajuste de nivel de razonamiento. */
export function isReasoningCapableModel(modelId: string | null | undefined): boolean {
  const m = modelId?.trim();
  if (!m) return false;
  return REASONING_MODEL_PATTERNS.some((re) => re.test(m));
}
