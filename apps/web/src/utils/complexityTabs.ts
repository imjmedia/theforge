/** Pestañas de documentos en Workshop (alineado con `DocPanel` en WorkshopView). */
import {
  isDesignFirst,
  isLegacy,
  ProjectTypeEnum,
  type ProjectType,
  type SpecEngineVersion,
} from "@theforge/shared-types";

export type WorkshopDocTab =
  | "benchmark"
  | "legacy"
  | "mdd-inicial"
  | "spec"
  | "brd"
  | "mdd"
  | "ux-ui-guide"
  | "blueprint"
  | "tasks"
  | "agent-governance"
  | "api-contracts"
  | "logic-flows"
  | "architecture"
  | "use-cases"
  | "user-stories"
  | "infra"
  | "adrs"
  | "aem"
  | "integration"
  | "handoff-spec"
  | "ui-screens"
  | "design-screens"
  | "design-data-needs"
  | "design-contract"
  ;

/** Alias web del tipo de proyecto (SSOT: `@theforge/shared-types`). */
export type ProjectTypeForTabs = ProjectType;

export interface TabVisibilityOpts {
  projectType?: ProjectTypeForTabs;
  legacyStageOrdinal?: number;
  specEngineVersion?: SpecEngineVersion;
}

/**
 * Pestañas v1 que el motor V2 oculta en proyectos no LEGACY: prosa técnica redundante
 * (Arquitectura, Flujos, Blueprint) y Historias de usuario (fusionadas en «Casos y H.U.»).
 */
const V2_HIDDEN_TABS: WorkshopDocTab[] = ["blueprint", "architecture", "logic-flows", "user-stories"];

/** Todas las pestañas de documento conocidas (orden estable para `getVisibleWorkshopTabs`). */
export const ALL_WORKSHOP_DOC_TABS: readonly WorkshopDocTab[] = [
  "benchmark",
  "legacy",
  "mdd-inicial",
  "brd",
  "mdd",
  "spec",
  "architecture",
  "use-cases",
  "user-stories",
  "blueprint",
  "ux-ui-guide",
  "ui-screens",
  "api-contracts",
  "logic-flows",
  "agent-governance",
  "tasks",
  "infra",
  "integration",
  "adrs",
  "aem",
  "handoff-spec",
  "design-screens",
  "design-data-needs",
  "design-contract",
];

type ComplexityTier = "LOW" | "MEDIUM" | "HIGH";

/**
 * Matriz V2 (NEW / DESIGN_FIRST): pestañas que dependen de la complejidad.
 * `mdd` e `infra` (compilados) y `use-cases` (vista unificada «Casos y H.U.») solo en HIGH;
 * el resto de entregables V2 se muestra en todas las complejidades.
 */
const V2_HIGH_ONLY_TABS: WorkshopDocTab[] = ["mdd", "use-cases", "infra"];

/** Pestañas V2 visibles en cualquier complejidad (además de las de diseño/AEM/etc. resueltas antes). */
const V2_ALWAYS_TABS: WorkshopDocTab[] = [
  "benchmark",
  "brd",
  "spec",
  "ux-ui-guide",
  "api-contracts",
  "agent-governance",
  "tasks",
  "adrs",
];

/** Etapa 1 = AS-IS/baseline; etapa 2+ = modificación (solo MDD de cambio). */
export function isLegacyModificationStage(
  projectType: ProjectTypeForTabs | undefined,
  stageOrdinal: number | undefined,
): boolean {
  const pt = projectType ?? ProjectTypeEnum.enum.NEW;
  return isLegacy(pt) && (stageOrdinal ?? 1) >= 2;
}

/**
 * Visibilidad de pestañas según `Project.complexity` y tipo de proyecto.
 * Alineado con `DELIVERABLES_BY_COMPLEXITY` (incl. `agent_governance` en LOW/MEDIUM/HIGH).
 *
 * - **LOW:** oculta MDD, Blueprint y API (constitución vía DBGA / Spec).
 * - **MEDIUM + NEW:** solo Paso 0, Spec, API, Guía UX/UI, Tasks, ADRs — sin MDD en barra (insumo: DBGA/Spec); sin Arq., Casos, H.U., Blueprint, Flujos, Infra.
 * - **MEDIUM + LEGACY:** Modificación, MDD, Spec, API, Guía UX/UI, Tasks — el MDD sigue siendo la constitución del cambio.
 * - **HIGH:** todas las pestañas.
 * - **Motor V2 (NEW/DESIGN_FIRST):** matriz propia — oculta Arq., Flujos, Blueprint y H.U.; MDD, Casos e Infra
 *   (compilados) solo en HIGH; Contratos y AGENTS.md en todas las complejidades. LEGACY no cambia.
 */
export function isTabVisibleForComplexity(
  tab: WorkshopDocTab,
  complexity: "LOW" | "MEDIUM" | "HIGH" | undefined,
  opts?: TabVisibilityOpts,
): boolean {
  const c = complexity ?? "HIGH";
  const pt: ProjectTypeForTabs = opts?.projectType ?? ProjectTypeEnum.enum.NEW;
  const legacyModification = isLegacyModificationStage(pt, opts?.legacyStageOrdinal);

  if (isDesignFirst(pt)) {
    if (tab === "design-screens" || tab === "design-data-needs" || tab === "design-contract") {
      return true;
    }
    if (tab === "benchmark" || tab === "mdd" || tab === "ui-screens") {
      return false;
    }
  } else if (
    tab === "design-screens" ||
    tab === "design-data-needs" ||
    tab === "design-contract"
  ) {
    return false;
  }

  // En etapas de modificación (ordinal ≥ 2) no se generan MDD Inicial ni BRD.
  if (legacyModification && (tab === "mdd-inicial" || tab === "brd")) return false;

  // AEM siempre visible, sin importar complejidad ni tipo de proyecto
  if (tab === "aem") return true;

  // Integración cross-project NEW ↔ LEGACY
  if (tab === "integration") return true;

  // Handoff Spec: artefacto de acuerdo mutuo NEW ↔ LEGACY. El NEW (greenfield) valida que está
  // modelando bien la integración; el LEGACY (brownfield) corrobora el impacto. Visible en ambos
  // lados, igual que la pestaña Integración.
  if (tab === "handoff-spec") return true;

  if (opts?.specEngineVersion === "V2" && !isLegacy(pt)) {
    if (V2_HIDDEN_TABS.includes(tab)) return false;
    // Pantallas: misma regla que V1 (gate real en shouldShowUiScreensTab).
    if (tab === "ui-screens") return true;
    if (V2_HIGH_ONLY_TABS.includes(tab)) return c === "HIGH";
    if (V2_ALWAYS_TABS.includes(tab)) return true;
    // legacy / mdd-inicial no existen en proyectos V2 no LEGACY.
    return false;
  }

  // Pantallas: gate principal en shouldShowUiScreensTab (MCP, contenido o detectWebSurfaces).
  // A nivel de complejidad no se oculta; buildWorkshopDocNavItems omite visible() para ui-screens.
  if (tab === "ui-screens") return true;

  if (c === "HIGH") return true;

  if (c === "LOW") {
    const hidden: WorkshopDocTab[] = ["mdd", "blueprint", "api-contracts"];
    return !hidden.includes(tab);
  }

  if (c === "MEDIUM") {
    if (isLegacy(pt)) {
      const allow: WorkshopDocTab[] = [
        "legacy",
        "mdd-inicial",
        "brd",
        "mdd",
        "spec",
        "api-contracts",
        "ux-ui-guide",
        "agent-governance",
        "tasks",
      ];
      return allow.includes(tab);
    }
    const allowNew: WorkshopDocTab[] = [
      "benchmark",
      "spec",
      "brd",
      "api-contracts",
      "ux-ui-guide",
      "agent-governance",
      "tasks",
      "adrs",
    ];
    return allowNew.includes(tab);
  }

  return true;
}

/** Paneles que no deben quedar activos cuando la complejidad los oculta (para redirigir). */
export function centralPanelHiddenForComplexity(
  panel: string,
  complexity: "LOW" | "MEDIUM" | "HIGH" | undefined,
  opts?: TabVisibilityOpts,
): boolean {
  return !isTabVisibleForComplexity(panel as WorkshopDocTab, complexity, opts);
}

/** Pestañas de documento visibles para la combinación complejidad × tipo × motor (orden de `ALL_WORKSHOP_DOC_TABS`). */
export function getVisibleWorkshopTabs(
  complexity: ComplexityTier | undefined,
  opts?: TabVisibilityOpts,
): WorkshopDocTab[] {
  return ALL_WORKSHOP_DOC_TABS.filter((t) => isTabVisibleForComplexity(t, complexity, opts));
}

/**
 * Panel de reemplazo cuando el panel activo quedó oculto por complejidad, tipo o motor.
 *
 * Devuelve `null` si no hay que redirigir: el panel es visible, o no es una pestaña de documento
 * conocida (paneles de plugin, actividad de agentes, etc.). Destinos: Design-First en motor V2 → `design-screens`;
 * LEGACY sin MDD Inicial/BRD → `legacy`; LEGACY en MEDIUM → `mdd`; resto → `spec`.
 */
export function resolveFallbackPanel(
  panel: string,
  complexity: ComplexityTier | undefined,
  opts?: TabVisibilityOpts,
): WorkshopDocTab | null {
  if (!(ALL_WORKSHOP_DOC_TABS as readonly string[]).includes(panel)) return null;
  if (isTabVisibleForComplexity(panel as WorkshopDocTab, complexity, opts)) return null;
  const pt: ProjectTypeForTabs = opts?.projectType ?? ProjectTypeEnum.enum.NEW;
  const c = complexity ?? "HIGH";
  // Solo motor V2: en V1 DESIGN_FIRST el comportamiento previo se conserva (se trata como NEW → `spec`).
  if (isDesignFirst(pt) && opts?.specEngineVersion === "V2") return "design-screens";
  // Etapas de modificación: MDD Inicial y BRD no aplican → Modificación.
  if (isLegacy(pt) && (panel === "mdd-inicial" || panel === "brd")) return "legacy";
  if (isLegacy(pt) && c === "MEDIUM") return "mdd";
  return "spec";
}
