import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ExternalLink,
  Globe,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { ROLE_LABELS_ES } from "@theforge/business-rules";
import {
  ESTIMATION_ROLE_KEYS,
  type EstimationRatesResearchProposal,
  type EstimationRatesSnapshot,
  type EstimationRoleKey,
  type EstimationRoleRateMap,
} from "@theforge/shared-types";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "./ui";
import { api } from "@/utils/apiClient";
import { cn } from "@/lib/utils";

const ORIGIN_LABELS: Record<EstimationRatesSnapshot["current"]["origin"], string> = {
  default: "Default 2026",
  manual: "Ajuste manual",
  ai_calibrated: "Calibrado con IA",
};

function formatCurrency(value: number, currency = "MXN"): string {
  try {
    return new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `$${Math.round(value).toLocaleString("es-MX")}`;
  }
}

function pctDiff(from: number, to: number): string {
  if (!Number.isFinite(from) || from <= 0) return "—";
  const pct = Math.round(((to - from) / from) * 100);
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

function mapsEqual(a: EstimationRoleRateMap, b: EstimationRoleRateMap): boolean {
  return ESTIMATION_ROLE_KEYS.every((k) => Number(a[k]) === Number(b[k]));
}

export function EstimationRatesCard() {
  const [snapshot, setSnapshot] = useState<EstimationRatesSnapshot | null>(null);
  const [payrollDraft, setPayrollDraft] = useState<EstimationRoleRateMap | null>(null);
  const [agencyDraft, setAgencyDraft] = useState<EstimationRoleRateMap | null>(null);
  const [regionInput, setRegionInput] = useState("México");
  const [yearInput, setYearInput] = useState("2026");
  const [contextNotes, setContextNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [researching, setResearching] = useState(false);
  const [proposal, setProposal] = useState<EstimationRatesResearchProposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/admin/system-config/estimation-rates");
      if (!res.ok) {
        setError("No se pudieron cargar las tarifas de estimación.");
        return;
      }
      const data = (await res.json()) as EstimationRatesSnapshot;
      setSnapshot(data);
      setPayrollDraft({ ...data.current.payrollRates });
      setAgencyDraft({ ...data.current.agencyRates });
      setRegionInput(data.current.region || "México");
      setYearInput(String(data.current.year || 2026));
    } catch {
      setError("Error al cargar las tarifas de estimación.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const hasChanges = useMemo(() => {
    if (!snapshot || !payrollDraft || !agencyDraft) return false;
    return (
      !mapsEqual(snapshot.current.payrollRates, payrollDraft) ||
      !mapsEqual(snapshot.current.agencyRates, agencyDraft)
    );
  }, [snapshot, payrollDraft, agencyDraft]);

  const hoursPerMonth = snapshot?.current.hoursPerMonth ?? 160;
  const currency = snapshot?.current.currency ?? "MXN";

  const handleRateChange = (
    table: "payroll" | "agency",
    role: EstimationRoleKey,
    raw: string,
  ) => {
    const parsed = Number.parseFloat(raw);
    const val = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    if (table === "payroll") {
      setPayrollDraft((prev) => (prev ? { ...prev, [role]: val } : prev));
    } else {
      setAgencyDraft((prev) => (prev ? { ...prev, [role]: val } : prev));
    }
  };

  const handleSaveManual = async () => {
    if (!payrollDraft || !agencyDraft) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const yearNum = Number.parseInt(yearInput, 10);
      const res = await api.put("/admin/system-config/estimation-rates", {
        payrollRates: payrollDraft,
        agencyRates: agencyDraft,
        region: regionInput.trim() || "México",
        year: Number.isFinite(yearNum) ? yearNum : 2026,
        currency,
        hoursPerMonth,
        origin: "manual",
      });
      if (!res.ok) {
        setError("No se pudieron guardar las tarifas. Verifica que todos los valores sean mayores a 0.");
        return;
      }
      const data = (await res.json()) as EstimationRatesSnapshot;
      setSnapshot(data);
      setPayrollDraft({ ...data.current.payrollRates });
      setAgencyDraft({ ...data.current.agencyRates });
      setSuccess("Tarifas guardadas en base de datos.");
    } catch {
      setError("Error al guardar las tarifas.");
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setResetting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api.delete("/admin/system-config/estimation-rates");
      if (!res.ok) {
        setError("No se pudieron restaurar las tarifas por defecto.");
        return;
      }
      const data = (await res.json()) as EstimationRatesSnapshot;
      setSnapshot(data);
      setPayrollDraft({ ...data.current.payrollRates });
      setAgencyDraft({ ...data.current.agencyRates });
      setProposal(null);
      setSuccess("Tarifas restauradas a defaults 2026.");
    } catch {
      setError("Error al restaurar las tarifas.");
    } finally {
      setResetting(false);
    }
  };

  const handleResearch = async () => {
    setResearching(true);
    setError(null);
    setSuccess(null);
    setProposal(null);
    try {
      const yearNum = Number.parseInt(yearInput, 10);
      const res = await api.post(
        "/admin/system-config/estimation-rates/research",
        {
          region: regionInput.trim() || "México",
          year: Number.isFinite(yearNum) ? yearNum : 2026,
          currency,
          hoursPerMonth,
          ...(contextNotes.trim() ? { contextNotes: contextNotes.trim() } : {}),
        },
      );
      if (!res.ok) {
        setError("No se pudo completar la investigación con IA. Verifica tu proveedor LLM activo.");
        return;
      }
      const data = (await res.json()) as EstimationRatesResearchProposal;
      setProposal(data);
    } catch {
      setError("Error al ejecutar la investigación con IA.");
    } finally {
      setResearching(false);
    }
  };

  const handleConfirmProposal = async () => {
    if (!proposal) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api.put("/admin/system-config/estimation-rates", {
        payrollRates: proposal.payrollRates,
        agencyRates: proposal.agencyRates,
        region: proposal.region,
        year: proposal.year,
        currency: proposal.currency,
        hoursPerMonth: proposal.hoursPerMonth,
        origin: "ai_calibrated",
        notes: proposal.summary,
        sources: proposal.sources,
      });
      if (!res.ok) {
        setError("No se pudo guardar la propuesta calibrada por IA.");
        return;
      }
      const data = (await res.json()) as EstimationRatesSnapshot;
      setSnapshot(data);
      setPayrollDraft({ ...data.current.payrollRates });
      setAgencyDraft({ ...data.current.agencyRates });
      setProposal(null);
      setSuccess("Propuesta calibrada por IA confirmada y guardada.");
    } catch {
      setError("Error al confirmar la propuesta de tarifas.");
    } finally {
      setSaving(false);
    }
  };

  const handleLoadProposalToDraft = () => {
    if (!proposal) return;
    setPayrollDraft({ ...proposal.payrollRates });
    setAgencyDraft({ ...proposal.agencyRates });
    setProposal(null);
    setSuccess("Propuesta cargada en la tabla editable. Ajusta si deseas y pulsa Guardar tabla.");
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 py-8 text-sm text-[var(--foreground-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Cargando tablas de tarifas de estimación…
        </CardContent>
      </Card>
    );
  }

  if (!snapshot || !payrollDraft || !agencyDraft) {
    return (
      <Card>
        <CardContent className="py-6 text-center text-sm text-red-500">
          {error ?? "No se encontraron tarifas de estimación."}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-lg">Tablas de tarifas del estimador (Semáforo)</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{ORIGIN_LABELS[snapshot.current.origin]}</Badge>
            <Badge variant="secondary">
              {snapshot.current.region} · {snapshot.current.year} · {hoursPerMonth}h/mes
            </Badge>
          </div>
        </div>
        <CardDescription>
          <strong>Nómina interna</strong> se usa para calcular el costo interno (<code>totalMxn</code>) y{" "}
          <strong>Tarifa agencia ponderada por rol</strong> para la referencia de mercado (
          <code>referenceSaleMxn</code>). Puedes ajustar cualquier rol manualmente o recalibrar con
          investigación web real mediante IA.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border)] bg-[color-mix(in_oklch,var(--muted)_25%,var(--card))] text-xs uppercase tracking-wide text-[var(--foreground-muted)]">
              <tr>
                <th className="px-3 py-2.5">Rol</th>
                <th className="px-3 py-2.5">Nómina interna ({currency}/h)</th>
                <th className="px-3 py-2.5">Mensual nómina ({hoursPerMonth}h)</th>
                <th className="px-3 py-2.5">Tarifa agencia ({currency}/h)</th>
                <th className="px-3 py-2.5">Mensual agencia ({hoursPerMonth}h)</th>
                <th className="px-3 py-2.5 text-right">Agencia vs. nómina</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {ESTIMATION_ROLE_KEYS.map((role) => {
                const payrollVal = payrollDraft[role];
                const agencyVal = agencyDraft[role];
                const payrollChanged = payrollVal !== snapshot.current.payrollRates[role];
                const agencyChanged = agencyVal !== snapshot.current.agencyRates[role];
                return (
                  <tr key={role} className="hover:bg-[color-mix(in_oklch,var(--muted)_12%,transparent)]">
                    <td className="px-3 py-2 font-medium">
                      <div>{ROLE_LABELS_ES[role] ?? role}</div>
                      <div className="font-mono text-[11px] text-[var(--foreground-muted)]">{role}</div>
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        type="number"
                        min={1}
                        step={1}
                        value={payrollVal}
                        onChange={(e) => handleRateChange("payroll", role, e.target.value)}
                        className={cn("h-8 w-28 font-mono text-xs", payrollChanged && "border-[var(--primary)]")}
                      />
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-[var(--foreground-muted)]">
                      {formatCurrency(payrollVal * hoursPerMonth, currency)}
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        type="number"
                        min={1}
                        step={1}
                        value={agencyVal}
                        onChange={(e) => handleRateChange("agency", role, e.target.value)}
                        className={cn("h-8 w-28 font-mono text-xs", agencyChanged && "border-[var(--primary)]")}
                      />
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-[var(--foreground-muted)]">
                      {formatCurrency(agencyVal * hoursPerMonth, currency)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs text-[var(--foreground-muted)]">
                      {pctDiff(payrollVal, agencyVal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => void handleSaveManual()}
            disabled={saving || !hasChanges}
          >
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            Guardar tabla
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasChanges}
            onClick={() => {
              setPayrollDraft({ ...snapshot.current.payrollRates });
              setAgencyDraft({ ...snapshot.current.agencyRates });
            }}
          >
            <RotateCcw className="mr-1.5 h-4 w-4" />
            Descartar cambios
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleResetDefaults()}
            disabled={resetting || snapshot.current.origin === "default"}
          >
            {resetting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Trash2 className="mr-1.5 h-4 w-4" />}
            Restaurar defaults 2026
          </Button>
          {success ? (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-600">
              <Check className="h-3.5 w-3.5" />
              {success}
            </span>
          ) : null}
          {error ? <span className="text-xs text-red-500">{error}</span> : null}
        </div>

        {/* Investigación y recalibración con IA */}
        <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[color-mix(in_oklch,var(--muted)_14%,var(--card))] p-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--primary)]" />
            <h4 className="text-sm font-semibold">Recalibrar tarifas con investigación IA</h4>
          </div>
          <p className="text-xs text-[var(--foreground-muted)]">
            Ejecuta búsquedas web reales (vía <strong>Tavily</strong> si está configurado en Integraciones) y sintetiza
            con tu LLM una propuesta comparativa por rol. Los cambios <strong>no se guardan</strong> hasta que los
            confirmes.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--foreground-muted)]">Región / país</label>
              <Input
                value={regionInput}
                onChange={(e) => setRegionInput(e.target.value)}
                placeholder="México"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--foreground-muted)]">Año objetivo</label>
              <Input
                type="number"
                min={2020}
                max={2100}
                value={yearInput}
                onChange={(e) => setYearInput(e.target.value)}
                className="h-8 font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--foreground-muted)]">Contexto adicional (opcional)</label>
              <Input
                value={contextNotes}
                onChange={(e) => setContextNotes(e.target.value)}
                placeholder="Ej. agencias boutique CDMX / remoto LATAM"
                className="h-8 text-xs"
              />
            </div>
          </div>
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void handleResearch()}
              disabled={researching}
            >
              {researching ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="mr-1.5 h-4 w-4" />
              )}
              {researching ? "Investigando mercado…" : "Investigar y recalibrar con IA"}
            </Button>
          </div>
        </div>

        {/* Vista previa HITL de la propuesta IA */}
        {proposal ? (
          <div className="space-y-4 rounded-lg border-2 border-[color-mix(in_oklch,var(--primary)_45%,var(--border))] bg-[var(--card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--primary)]" />
                <h4 className="text-sm font-semibold">
                  Propuesta de recalibración ({proposal.region} · {proposal.year} · {proposal.currency})
                </h4>
              </div>
              <Badge variant={proposal.usedWebSearch ? "default" : "outline"} className="gap-1">
                <Globe className="h-3 w-3" />
                {proposal.usedWebSearch
                  ? `Investigación web real (${proposal.sources.length} fuentes)`
                  : "Solo conocimiento LLM (sin Tavily)"}
              </Badge>
            </div>

            <p className="text-xs leading-relaxed text-[var(--foreground-muted)]">{proposal.summary}</p>

            <div className="overflow-x-auto rounded-md border border-[var(--border)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border)] bg-[color-mix(in_oklch,var(--muted)_20%,var(--card))] text-[11px] uppercase text-[var(--foreground-muted)]">
                  <tr>
                    <th className="px-2.5 py-2">Rol</th>
                    <th className="px-2.5 py-2">Nómina actual → propuesta</th>
                    <th className="px-2.5 py-2">Agencia actual → propuesta</th>
                    <th className="px-2.5 py-2">Justificación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {ESTIMATION_ROLE_KEYS.map((role) => {
                    const curP = snapshot.current.payrollRates[role];
                    const newP = proposal.payrollRates[role];
                    const curA = snapshot.current.agencyRates[role];
                    const newA = proposal.agencyRates[role];
                    return (
                      <tr key={role}>
                        <td className="px-2.5 py-1.5 font-medium">{ROLE_LABELS_ES[role] ?? role}</td>
                        <td className="px-2.5 py-1.5 font-mono">
                          <span className="text-[var(--foreground-muted)]">${curP}</span> →{" "}
                          <span className="font-semibold">${newP}</span>{" "}
                          <span className="text-[11px] text-[var(--foreground-muted)]">({pctDiff(curP, newP)})</span>
                        </td>
                        <td className="px-2.5 py-1.5 font-mono">
                          <span className="text-[var(--foreground-muted)]">${curA}</span> →{" "}
                          <span className="font-semibold">${newA}</span>{" "}
                          <span className="text-[11px] text-[var(--foreground-muted)]">({pctDiff(curA, newA)})</span>
                        </td>
                        <td className="px-2.5 py-1.5 text-[var(--foreground-muted)]">
                          {proposal.roleRationales[role] ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {proposal.sources.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--foreground-muted)]">Fuentes consultadas</p>
                <ul className="space-y-1 text-xs">
                  {proposal.sources.map((src) => (
                    <li key={src.url} className="flex items-start gap-1.5">
                      <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-[var(--primary)]" />
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--primary)] underline-offset-2 hover:underline"
                      >
                        {src.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" size="sm" onClick={() => void handleConfirmProposal()} disabled={saving}>
                {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}
                Confirmar y guardar en BD
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleLoadProposalToDraft}>
                Cargar en tabla para ajustar
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setProposal(null)}>
                <X className="mr-1 h-4 w-4" />
                Descartar
              </Button>
            </div>
          </div>
        ) : null}

        {/* Fuentes guardadas de la última calibración IA */}
        {!proposal && snapshot.current.sources && snapshot.current.sources.length > 0 ? (
          <div className="space-y-1 border-t border-[var(--border)] pt-3">
            <p className="text-xs font-medium text-[var(--foreground-muted)]">
              Fuentes de la última calibración IA
              {snapshot.current.updatedAt
                ? ` (${new Date(snapshot.current.updatedAt).toLocaleDateString("es-MX")})`
                : ""}
            </p>
            <ul className="space-y-1 text-xs">
              {snapshot.current.sources.slice(0, 5).map((src) => (
                <li key={src.url} className="flex items-start gap-1.5">
                  <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-[var(--foreground-muted)]" />
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--foreground-muted)] underline-offset-2 hover:text-[var(--primary)] hover:underline"
                  >
                    {src.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
