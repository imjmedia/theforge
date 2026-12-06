/**
 * @fileoverview Diálogo opt-in para configurar compilación por ediciones (SPLE / Open Core)
 * y asignar etiquetas `edition` a nodos/campos del `SystemSpecGraph` de forma determinista (0 LLM).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, Layers, Loader2, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import {
  createDistributionFromPreset,
  type DistributionNodesSummary,
  type DistributionPreset,
  type ExtensionPointKind,
  type NodeEditionPatch,
  type SystemSpecDistribution,
  type SystemSpecEdition,
  type SystemSpecExtensionPoint,
} from "@theforge/shared-types";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@/components/ui";
import {
  SpecEngineApiError,
  fetchSpecDistribution,
  patchSpecDistribution,
  suggestSpecDistribution,
  type SpecDistributionResponse,
} from "@/utils/specEngineMigrationApi";
import { cn } from "@/lib/utils";

export interface DistributionManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  onSaved?: (res: SpecDistributionResponse) => void;
}

type NodeCategoryKey = keyof DistributionNodesSummary;

const NODE_CATEGORIES: ReadonlyArray<{ key: NodeCategoryKey; label: string }> = [
  { key: "services", label: "Módulos" },
  { key: "entities", label: "Entidades" },
  { key: "entityFields", label: "Campos" },
  { key: "endpoints", label: "Endpoints" },
  { key: "screens", label: "Pantallas" },
  { key: "invariants", label: "Invariantes" },
  { key: "rbacRules", label: "RBAC" },
  { key: "envVars", label: "EnvVars" },
  { key: "infraServices", label: "Infra" },
  { key: "packages", label: "Paquetes" },
  { key: "adrs", label: "ADRs" },
  { key: "actors", label: "Actores" },
];

const EXTENSION_POINT_KINDS: ReadonlyArray<{ value: ExtensionPointKind; label: string }> = [
  { value: "port_interface", label: "Puerto / Interfaz" },
  { value: "plugin_hook", label: "Plugin Hook" },
  { value: "event_topic", label: "Evento / Tópico" },
  { value: "middleware", label: "Middleware" },
  { value: "ui_slot", label: "UI Slot" },
];

export function DistributionManagerDialog({
  open,
  onOpenChange,
  projectId,
  onSaved,
}: DistributionManagerDialogProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestionRationale, setSuggestionRationale] = useState<string | null>(null);
  const [data, setData] = useState<SpecDistributionResponse | null>(null);
  const [distribution, setDistribution] = useState<SystemSpecDistribution | null>(null);
  const [nodeEditions, setNodeEditions] = useState<NodeEditionPatch>({});
  const [activeTab, setActiveTab] = useState<"editions" | "nodes">("editions");
  const [activeCategory, setActiveCategory] = useState<NodeCategoryKey>("entities");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [conflict, setConflict] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    setValidationErrors([]);
    setConflict(false);
    setSuggestionRationale(null);
    try {
      const res = await fetchSpecDistribution(projectId);
      setData(res);
      setDistribution(res.distribution ? structuredClone(res.distribution) : null);
      setNodeEditions({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar la configuración de ediciones.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const applyPreset = (preset: DistributionPreset) => {
    setDistribution(createDistributionFromPreset(preset));
    setValidationErrors([]);
    setError(null);
    setSuggestionRationale(null);
  };

  const handleSuggestWithAi = async () => {
    if (!projectId) return;
    setSuggesting(true);
    setError(null);
    setValidationErrors([]);
    try {
      const res = await suggestSpecDistribution(projectId, { preset: "open-core" });
      setDistribution(res.suggested);
      setSuggestionRationale(res.rationale);
      setActiveTab("editions");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo sugerir la división con IA.");
    } finally {
      setSuggesting(false);
    }
  };

  const toggleEnabled = (enabled: boolean) => {
    if (enabled && !distribution) {
      setDistribution(createDistributionFromPreset("open-core"));
    } else if (distribution) {
      setDistribution({ ...distribution, enabled });
    }
    setValidationErrors([]);
  };

  const updateEdition = (index: number, patch: Partial<SystemSpecEdition>) => {
    if (!distribution) return;
    const next = distribution.editions.map((ed, i) => (i === index ? { ...ed, ...patch } : ed));
    setDistribution({ ...distribution, editions: next });
  };

  const addEdition = () => {
    if (!distribution) return;
    const baseId = distribution.defaultEdition;
    const suffix = distribution.editions.length + 1;
    setDistribution({
      ...distribution,
      editions: [
        ...distribution.editions,
        {
          id: `edition-${suffix}`,
          name: `Edición ${suffix}`,
          license: "Proprietary",
          extends: baseId ? [baseId] : [],
        },
      ],
    });
  };

  const removeEdition = (index: number) => {
    if (!distribution || distribution.editions.length <= 1) return;
    const removed = distribution.editions[index]!;
    const remaining = distribution.editions.filter((_, i) => i !== index).map((ed) => ({
      ...ed,
      extends: ed.extends.filter((p) => p !== removed.id),
    }));
    const defaultEdition =
      distribution.defaultEdition === removed.id ? remaining[0]!.id : distribution.defaultEdition;
    setDistribution({ ...distribution, defaultEdition, editions: remaining });
  };

  const addExtensionPoint = () => {
    if (!distribution) return;
    const firstService = data?.nodesSummary.services[0]?.key ?? "core-api";
    const derivedEditions = distribution.editions
      .filter((e) => e.extends.length > 0)
      .map((e) => e.id);
    const nextIdx = distribution.extensionPoints.length + 1;
    const xp: SystemSpecExtensionPoint = {
      id: `ext-${nextIdx}`,
      name: `ExtensionPort${nextIdx}`,
      hostService: firstService,
      kind: "port_interface",
      contract: "Interfaz de extensión del núcleo",
      allowedEditions: derivedEditions,
    };
    setDistribution({
      ...distribution,
      extensionPoints: [...distribution.extensionPoints, xp],
    });
  };

  const updateExtensionPoint = (index: number, patch: Partial<SystemSpecExtensionPoint>) => {
    if (!distribution) return;
    setDistribution({
      ...distribution,
      extensionPoints: distribution.extensionPoints.map((xp, i) =>
        i === index ? { ...xp, ...patch } : xp,
      ),
    });
  };

  const removeExtensionPoint = (index: number) => {
    if (!distribution) return;
    setDistribution({
      ...distribution,
      extensionPoints: distribution.extensionPoints.filter((_, i) => i !== index),
    });
  };

  const setNodeEdition = (category: NodeCategoryKey, key: string, value: string | null) => {
    setNodeEditions((prev) => ({
      ...prev,
      [category]: {
        ...(prev[category] ?? {}),
        [key]: value,
      },
    }));
  };

  const currentItems = useMemo(() => {
    const items = data?.nodesSummary[activeCategory] ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) => it.label.toLowerCase().includes(q) || (it.detail ?? "").toLowerCase().includes(q),
    );
  }, [data, activeCategory, search]);

  const effectiveItemEdition = (category: NodeCategoryKey, key: string, persisted: string | null) => {
    const map = nodeEditions[category];
    if (map && key in map) return map[key] ?? null;
    return persisted;
  };

  const handleSave = async () => {
    if (!projectId || !data) return;
    setSaving(true);
    setError(null);
    setValidationErrors([]);
    setConflict(false);
    setSuggestionRationale(null);
    try {
      const res = await patchSpecDistribution(projectId, {
        expectedUpdatedAt: data.stageUpdatedAt,
        distribution,
        nodeEditions,
      });
      setData(res);
      setDistribution(res.distribution ? structuredClone(res.distribution) : null);
      setNodeEditions({});
      onSaved?.(res);
      onOpenChange(false);
    } catch (e) {
      if (e instanceof SpecEngineApiError) {
        if (e.status === 409 || e.code === "STAGE_CONFLICT") {
          setConflict(true);
        }
        const errs = (e.body as { errors?: unknown } | undefined)?.errors;
        if (Array.isArray(errs)) {
          setValidationErrors(errs.map(String));
        }
        setError(e.message);
      } else {
        setError(e instanceof Error ? e.message : "No se pudieron guardar los cambios.");
      }
    } finally {
      setSaving(false);
    }
  };

  const isEnabled = distribution?.enabled === true;
  const hasGraph = data?.hasGraph !== false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-[var(--primary)]" aria-hidden />
            Compilación por Ediciones (Opt-in)
          </DialogTitle>
          <DialogDescription>
            Separa un mismo SystemSpecGraph en ediciones (ej. Open Core: núcleo gratuito + edición comercial) sin
            duplicar especificaciones. Si tu producto es de edición única, déjalo desactivado.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex min-h-[200px] items-center justify-center gap-2 text-sm text-[var(--muted-foreground)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Cargando configuración de ediciones…
          </div>
        ) : (
          <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1 text-sm">
            {error ? (
              <div
                role="alert"
                className="space-y-2 rounded-md border border-[var(--destructive)]/40 bg-[color-mix(in_oklch,var(--destructive)_10%,var(--card))] p-3 text-xs text-[var(--destructive)]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  <span>{error}</span>
                </div>
                {validationErrors.length > 0 ? (
                  <ul className="list-disc space-y-0.5 pl-5">
                    {validationErrors.map((errMsg, idx) => (
                      <li key={idx}>{errMsg}</li>
                    ))}
                  </ul>
                ) : null}
                {conflict ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    Recargar estado actual
                  </Button>
                ) : null}
              </div>
            ) : null}

            {(data?.validation.warnings.length ?? 0) > 0 && isEnabled ? (
              <div className="flex items-start gap-2 rounded-md bg-[color-mix(in_oklch,var(--warning)_12%,var(--card))] p-2.5 text-xs text-[var(--warning)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <ul className="list-disc pl-4">
                  {data!.validation.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] p-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--foreground)]">
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(e) => toggleEnabled(e.target.checked)}
                  aria-label="Habilitar compilación por ediciones"
                />
                Habilitar compilación por ediciones en este proyecto
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={suggesting || saving}
                  onClick={() => void handleSuggestWithAi()}
                  title="Analiza Paso 0 / Benchmark y BRD con IA para proponer qué va a Open Core y qué va a Comercial"
                >
                  {suggesting ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  )}
                  {suggesting ? "Analizando…" : "Sugerir división con IA"}
                </Button>
                {isEnabled ? (
                  <>
                    <span className="text-[11px] text-[var(--muted-foreground)]">Preset:</span>
                    {(
                      [
                        { id: "open-core", label: "Open Core" },
                        { id: "freemium", label: "Freemium" },
                        { id: "custom", label: "Personalizado" },
                      ] as const
                    ).map((p) => (
                      <Button
                        key={p.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => applyPreset(p.id)}
                      >
                        {p.label}
                      </Button>
                    ))}
                  </>
                ) : null}
              </div>
            </div>

            {suggestionRationale ? (
              <div className="rounded-md border border-[var(--primary)]/30 bg-[color-mix(in_oklch,var(--primary)_8%,var(--card))] p-2.5 text-xs text-[var(--foreground)]">
                <span className="font-semibold">Propuesta IA: </span>
                {suggestionRationale} — Revisa/ajusta los criterios y pulsa guardar para aplicarla.
              </div>
            ) : null}

            {!hasGraph && isEnabled ? (
              <p className="rounded-md bg-[var(--muted)]/40 px-3 py-2 text-xs text-[var(--muted-foreground)]">
                <strong>Modo Paso 0 (pre-MDD):</strong> define aquí tus ediciones y qué capacidades entran en cada una.
                Al generar el BRD y el MDD, el Arquitecto V2 clasificará los módulos, entidades, endpoints y variables
                siguiendo estos criterios; después podrás ajustar nodo por nodo.
              </p>
            ) : null}

            {isEnabled && distribution ? (
              <>
                <div className="flex gap-2 border-b border-[var(--border)] pb-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("editions")}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                      activeTab === "editions"
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]",
                    )}
                  >
                    Ediciones y Puertos ({distribution.editions.length})
                  </button>
                  <button
                    type="button"
                    disabled={!hasGraph}
                    onClick={() => setActiveTab("nodes")}
                    title={
                      hasGraph
                        ? "Asigna cada módulo, entidad, campo, endpoint o variable a una edición"
                        : "Disponible después de generar el MDD (SystemSpecGraph)"
                    }
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                      activeTab === "nodes"
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]",
                    )}
                  >
                    Asignación de Nodos {!hasGraph ? "(tras MDD)" : ""}
                  </button>
                </div>

                {activeTab === "editions" ? (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--foreground)]">
                          Ediciones declaradas
                        </span>
                        <Button type="button" variant="outline" size="sm" onClick={addEdition}>
                          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                          Añadir edición
                        </Button>
                      </div>
                      <div className="space-y-2">
                        {distribution.editions.map((ed, idx) => (
                          <div
                            key={idx}
                            className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--border)] p-2.5 sm:grid-cols-12"
                          >
                            <div className="sm:col-span-3">
                              <label className="text-[10px] text-[var(--muted-foreground)]">ID (slug)</label>
                              <Input
                                value={ed.id}
                                onChange={(e) => updateEdition(idx, { id: e.target.value })}
                                aria-label={`ID edición ${idx + 1}`}
                                placeholder="oss-core"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <label className="text-[10px] text-[var(--muted-foreground)]">Nombre</label>
                              <Input
                                value={ed.name}
                                onChange={(e) => updateEdition(idx, { name: e.target.value })}
                                aria-label={`Nombre edición ${idx + 1}`}
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-[var(--muted-foreground)]">Licencia</label>
                              <Input
                                value={ed.license}
                                onChange={(e) => updateEdition(idx, { license: e.target.value })}
                                aria-label={`Licencia edición ${idx + 1}`}
                                placeholder="Apache-2.0"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <label className="text-[10px] text-[var(--muted-foreground)]">
                                Extiende (coma)
                              </label>
                              <Input
                                value={ed.extends.join(", ")}
                                onChange={(e) =>
                                  updateEdition(idx, {
                                    extends: e.target.value
                                      .split(",")
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  })
                                }
                                aria-label={`Extiende edición ${idx + 1}`}
                                placeholder="oss-core"
                              />
                            </div>
                            <div className="flex items-end justify-end sm:col-span-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={distribution.editions.length <= 1}
                                onClick={() => removeEdition(idx)}
                                aria-label={`Eliminar edición ${ed.id}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                              </Button>
                            </div>
                            <div className="sm:col-span-12">
                              <label className="text-[10px] text-[var(--muted-foreground)]">
                                Qué entra en esta edición (criterios para BRD y Arquitecto V2)
                              </label>
                              <textarea
                                value={ed.scopeCriteria ?? ""}
                                onChange={(e) => updateEdition(idx, { scopeCriteria: e.target.value })}
                                rows={2}
                                aria-label={`Qué entra en edición ${idx + 1}`}
                                placeholder={
                                  idx === 0
                                    ? "Ej. Auth básica, CRUD principal, API REST, despliegue self-hosted…"
                                    : "Ej. SSO/SAML, multi-tenant avanzado, auditoría forense, billing Stripe…"
                                }
                                className="mt-0.5 w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--foreground)] outline-none focus:ring-2 focus:ring-[var(--ring)]"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <label htmlFor="dist-default-edition" className="text-xs text-[var(--muted-foreground)]">
                          Edición base por defecto (nodos sin etiqueta):
                        </label>
                        <select
                          id="dist-default-edition"
                          value={distribution.defaultEdition}
                          onChange={(e) =>
                            setDistribution({ ...distribution, defaultEdition: e.target.value })
                          }
                          className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs"
                        >
                          {distribution.editions.map((ed) => (
                            <option key={ed.id} value={ed.id}>
                              {ed.id} ({ed.license})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-[var(--border)] pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--foreground)]">
                          Puntos de extensión (reflejados en MDD §2)
                        </span>
                        <Button type="button" variant="outline" size="sm" onClick={addExtensionPoint}>
                          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                          Añadir puerto
                        </Button>
                      </div>
                      {distribution.extensionPoints.length === 0 ? (
                        <p className="text-xs text-[var(--muted-foreground)]">
                          Sin puntos de extensión declarados. Agrega puertos para desacoplar módulos comerciales del núcleo.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {distribution.extensionPoints.map((xp, idx) => (
                            <div
                              key={idx}
                              className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--border)] p-2.5 sm:grid-cols-12"
                            >
                              <div className="sm:col-span-2">
                                <label className="text-[10px] text-[var(--muted-foreground)]">ID</label>
                                <Input
                                  value={xp.id}
                                  onChange={(e) => updateExtensionPoint(idx, { id: e.target.value })}
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <label className="text-[10px] text-[var(--muted-foreground)]">Nombre</label>
                                <Input
                                  value={xp.name}
                                  onChange={(e) => updateExtensionPoint(idx, { name: e.target.value })}
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="text-[10px] text-[var(--muted-foreground)]">Host</label>
                                <Input
                                  value={xp.hostService}
                                  onChange={(e) => updateExtensionPoint(idx, { hostService: e.target.value })}
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="text-[10px] text-[var(--muted-foreground)]">Tipo</label>
                                <select
                                  value={xp.kind}
                                  onChange={(e) =>
                                    updateExtensionPoint(idx, { kind: e.target.value as ExtensionPointKind })
                                  }
                                  className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs"
                                >
                                  {EXTENSION_POINT_KINDS.map((k) => (
                                    <option key={k.value} value={k.value}>
                                      {k.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="sm:col-span-2">
                                <label className="text-[10px] text-[var(--muted-foreground)]">Contrato</label>
                                <Input
                                  value={xp.contract}
                                  onChange={(e) => updateExtensionPoint(idx, { contract: e.target.value })}
                                />
                              </div>
                              <div className="flex items-end justify-end sm:col-span-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => removeExtensionPoint(idx)}
                                  aria-label={`Eliminar puerto ${xp.id}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {NODE_CATEGORIES.map((cat) => {
                        const count = data?.nodesSummary[cat.key].length ?? 0;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            onClick={() => setActiveCategory(cat.key)}
                            className={cn(
                              "rounded-md border px-2 py-1 text-[11px] transition-colors",
                              activeCategory === cat.key
                                ? "border-[var(--primary)] bg-[color-mix(in_oklch,var(--primary)_12%,var(--card))] font-semibold text-[var(--foreground)]"
                                : "border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]",
                            )}
                          >
                            {cat.label} ({count})
                          </button>
                        );
                      })}
                    </div>
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filtrar nodos por nombre o detalle…"
                      aria-label="Filtrar nodos"
                    />
                    <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                      {currentItems.length === 0 ? (
                        <p className="p-4 text-center text-xs text-[var(--muted-foreground)]">
                          Sin elementos en esta categoría.
                        </p>
                      ) : (
                        currentItems.map((item) => {
                          const currentVal = effectiveItemEdition(activeCategory, item.key, item.edition);
                          return (
                            <div
                              key={item.key}
                              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-mono text-xs text-[var(--foreground)]">
                                  {item.label}
                                </p>
                                {item.detail ? (
                                  <p className="truncate text-[11px] text-[var(--muted-foreground)]">
                                    {item.detail}
                                  </p>
                                ) : null}
                              </div>
                              <select
                                value={currentVal ?? ""}
                                onChange={(e) =>
                                  setNodeEdition(
                                    activeCategory,
                                    item.key,
                                    e.target.value ? e.target.value : null,
                                  )
                                }
                                aria-label={`Edición para ${item.label}`}
                                className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs"
                              >
                                <option value="">Hereda ({distribution.defaultEdition})</option>
                                {distribution.editions.map((ed) => (
                                  <option key={ed.id} value={ed.id}>
                                    {ed.id} ({ed.license})
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}

        <DialogFooter className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={loading || saving || !data}>
            {saving ? (
              <>
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                {hasGraph ? "Validando y recompilando…" : "Guardando borrador…"}
              </>
            ) : hasGraph ? (
              "Guardar y recompilar"
            ) : (
              "Guardar borrador de ediciones"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
