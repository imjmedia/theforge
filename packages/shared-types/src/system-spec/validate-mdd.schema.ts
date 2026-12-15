import { z } from "zod";

export const mddValidationFindingCategorySchema = z.enum([
  "missing",
  "out_of_scope",
  "security_data",
  "improvement",
]);
export type MddValidationFindingCategory = z.infer<typeof mddValidationFindingCategorySchema>;

export const mddValidationFindingSeveritySchema = z.enum(["high", "medium", "low"]);
export type MddValidationFindingSeverity = z.infer<typeof mddValidationFindingSeveritySchema>;

export const mddValidationFindingSourceSchema = z.enum(["deterministic", "ai"]);
export type MddValidationFindingSource = z.infer<typeof mddValidationFindingSourceSchema>;

export const mddValidationFindingSchema = z.object({
  id: z.string().min(1),
  source: mddValidationFindingSourceSchema,
  category: mddValidationFindingCategorySchema,
  severity: mddValidationFindingSeveritySchema,
  title: z.string().min(1),
  description: z.string().min(1),
  suggestion: z.string().min(1),
  refs: z.array(z.string()).default([]),
  /** Identidad estable entre validaciones; solo en hallazgos deterministas (los de IA no son reproducibles). */
  key: z.string().optional(),
});
export type MddValidationFinding = z.infer<typeof mddValidationFindingSchema>;

export const mddValidationResponseSchema = z.object({
  ok: z.boolean(),
  score: z.number().min(0).max(100),
  summary: z.string(),
  usedLlm: z.boolean(),
  deterministicCount: z.number().int().min(0),
  aiCount: z.number().int().min(0),
  findings: z.array(mddValidationFindingSchema),
});
export type MddValidationResponse = z.infer<typeof mddValidationResponseSchema>;

const CATEGORY_LABELS_ES: Record<MddValidationFindingCategory, string> = {
  missing: "Faltante",
  out_of_scope: "Fuera de alcance",
  security_data: "Seguridad / Datos",
  improvement: "Mejora técnica",
};

/**
 * Empaqueta los hallazgos marcados con checkbox (+ notas opcionales del usuario)
 * en una única instrucción estructurada para el refinamiento del SystemSpecGraph V2.
 */
export function buildMddValidationApplyPrompt(
  selectedFindings: readonly Pick<
    MddValidationFinding,
    "category" | "title" | "description" | "suggestion" | "refs"
  >[],
  extraNotes?: string | null,
): string {
  const notes = (extraNotes ?? "").trim();
  if (selectedFindings.length === 0 && !notes) return "";

  const lines: string[] = [
    "Aplica las siguientes mejoras y correcciones aprobadas sobre el SystemSpecGraph actual (preserva todo lo demás sin regresiones):",
  ];

  selectedFindings.forEach((f, idx) => {
    const label = CATEGORY_LABELS_ES[f.category] ?? f.category;
    const refs = f.refs.length > 0 ? ` [${f.refs.join(", ")}]` : "";
    lines.push(`${idx + 1}. [${label}] ${f.title}${refs}: ${f.suggestion} (Motivo: ${f.description})`);
  });

  if (notes) {
    lines.push("", `Notas adicionales del usuario:\n${notes}`);
  }

  return lines.join("\n");
}

export interface MddValidationComparison {
  /** Seleccionados que ya no aparecen. */
  resolved: MddValidationFinding[];
  /** Seleccionados que siguen apareciendo. */
  pending: MddValidationFinding[];
  /** No existían antes de aplicar. */
  introduced: MddValidationFinding[];
  /** Seleccionados de IA: la revalidación determinista no puede comprobarlos. */
  unverified: MddValidationFinding[];
}

/** Compara los hallazgos deterministas antes y después de aplicar las mejoras seleccionadas. */
export function compareMddValidationFindings(
  before: readonly MddValidationFinding[],
  selected: readonly MddValidationFinding[],
  after: readonly MddValidationFinding[],
): MddValidationComparison {
  const keysOf = (list: readonly MddValidationFinding[]) => new Set(list.flatMap((f) => (f.key ? [f.key] : [])));
  const beforeKeys = keysOf(before);
  const afterKeys = keysOf(after);
  const verifiable = selected.filter((f) => f.key);
  return {
    resolved: verifiable.filter((f) => !afterKeys.has(f.key!)),
    pending: verifiable.filter((f) => afterKeys.has(f.key!)),
    introduced: after.filter((f) => f.key && !beforeKeys.has(f.key)),
    unverified: selected.filter((f) => !f.key),
  };
}
