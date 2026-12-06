/**
 * @fileoverview Panel de solo lectura de un documento compilado del motor V2
 * («Contratos», «Infra (compilada)», «AGENTS.md»). Carga vía `useCompiledSpec`,
 * muestra pestañas internas por archivo con copiar/descargar y estados de carga/error/vacío.
 */
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, FileCode, Layers, Loader2, Lock, RefreshCw } from "lucide-react";
import type { CompilationMode } from "@theforge/shared-types";
import { Button, UnderlineTabs } from "@/components/ui";
import MddViewer from "@/components/MddViewer";
import { DistributionManagerDialog } from "@/components/DistributionManagerDialog";
import { useCompiledSpec } from "@/hooks/useCompiledSpec";
import {
  COMPILED_HANDOFF_HINT,
  COMPILED_READONLY_NOTICE,
  buildCompiledDocSections,
  compiledEmptyMessage,
  type CompiledDocSection,
  type V2CompiledReadonlyPanel,
} from "@/utils/compiledSpecDocs";
import { triggerBrowserBlobDownload } from "@/utils/triggerBrowserBlobDownload";

export interface V2CompiledDocPanelProps {
  panel: V2CompiledReadonlyPanel;
  projectId: string;
  /** Cambia cuando el proyecto se regenera o migra, para volver a pedir el compilado. */
  refreshKey?: string | number;
}

/** Copia texto al portapapeles; devuelve `false` si el navegador lo impide. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function SectionActions({ section }: { section: CompiledDocSection }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void copyText(section.content).then((ok) => setCopied(ok))}
        aria-label={`Copiar ${section.fileName}`}
      >
        {copied ? <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden /> : <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden />}
        {copied ? "Copiado" : "Copiar"}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          triggerBrowserBlobDownload(
            new Blob([section.content], { type: `${section.mimeType};charset=utf-8` }),
            section.fileName,
          )
        }
        aria-label={`Descargar ${section.fileName}`}
      >
        <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
        Descargar
      </Button>
    </div>
  );
}

/** Documento compilado V2 (solo lectura). */
export function V2CompiledDocPanel({ panel, projectId, refreshKey = 0 }: V2CompiledDocPanelProps) {
  const [selectedEdition, setSelectedEdition] = useState<string | null>(null);
  const [selectedMode, setSelectedMode] = useState<CompilationMode>("cumulative");
  const [distDialogOpen, setDistDialogOpen] = useState(false);

  const { compiled, loading, error, empty, reload } = useCompiledSpec(
    projectId,
    true,
    refreshKey,
    selectedEdition,
    selectedMode,
  );
  const sections = useMemo(() => buildCompiledDocSections(panel, compiled), [panel, compiled]);
  const [activeId, setActiveId] = useState<string>("");
  const active = sections.find((s) => s.id === activeId) ?? sections[0];
  const distMeta = compiled?.distribution;
  const availableEditions = distMeta?.enabled ? distMeta.availableEditions : [];
  const selectedEditionObj = availableEditions.find((e) => e.id === selectedEdition);
  const canUseDelta = Boolean(selectedEditionObj && selectedEditionObj.extends.length > 0);

  useEffect(() => {
    if (!canUseDelta && selectedMode === "delta") {
      setSelectedMode("cumulative");
    }
  }, [canUseDelta, selectedMode]);

  useEffect(() => {
    if (selectedEdition && !availableEditions.some((e) => e.id === selectedEdition)) {
      setSelectedEdition(null);
      setSelectedMode("cumulative");
    }
  }, [availableEditions, selectedEdition]);

  if (loading && !compiled) {
    return (
      <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center gap-2 text-sm text-[var(--muted-foreground)]">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
        Cargando documento compilado…
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="flex min-h-[240px] flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-[var(--destructive)]">{error}</p>
        <Button type="button" variant="outline" size="sm" onClick={reload}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Reintentar
        </Button>
      </div>
    );
  }

  if (empty || !active) {
    return (
      <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
        <FileCode className="h-12 w-12 text-[var(--muted-foreground)] opacity-50" strokeWidth={1.5} aria-hidden />
        <p className="max-w-md text-sm text-[var(--muted-foreground)]">{compiledEmptyMessage(panel)}</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {COMPILED_READONLY_NOTICE}
          {compiled?.hash ? <span className="ml-1 font-mono opacity-70">· {compiled.hash.slice(0, 8)}</span> : null}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {availableEditions.length > 0 ? (
            <>
              <select
                value={selectedEdition ?? ""}
                onChange={(e) => setSelectedEdition(e.target.value || null)}
                aria-label="Edición compilada"
                className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--foreground)]"
              >
                <option value="">Todas (Maestro)</option>
                {availableEditions.map((ed) => (
                  <option key={ed.id} value={ed.id}>
                    {ed.id} · {ed.license}
                  </option>
                ))}
              </select>
              {canUseDelta ? (
                <select
                  value={selectedMode}
                  onChange={(e) => setSelectedMode(e.target.value as CompilationMode)}
                  aria-label="Modo de proyección"
                  className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--foreground)]"
                >
                  <option value="cumulative">Acumulativo</option>
                  <option value="delta">Solo delta</option>
                </select>
              ) : null}
            </>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDistDialogOpen(true)}
            aria-label="Configurar compilación por ediciones"
          >
            <Layers className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Ediciones
          </Button>
        </div>
      </div>
      <DistributionManagerDialog
        open={distDialogOpen}
        onOpenChange={setDistDialogOpen}
        projectId={projectId}
        onSaved={() => {
          setSelectedEdition(null);
          setSelectedMode("cumulative");
          reload();
        }}
      />
      <p className="text-xs text-[var(--muted-foreground)]">{COMPILED_HANDOFF_HINT}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {sections.length > 1 ? (
          <UnderlineTabs
            tabs={sections.map((s) => ({ id: s.id, label: s.label }))}
            value={active.id}
            onValueChange={setActiveId}
            ariaLabel="Archivos compilados"
            idPrefix={`v2-compiled-${panel}`}
            className="min-w-0 flex-1"
          />
        ) : (
          <span className="font-mono text-sm text-[var(--foreground)]">{active.fileName}</span>
        )}
        <SectionActions section={active} />
      </div>
      {active.kind === "markdown" ? (
        <MddViewer content={active.content} />
      ) : (
        <pre
          className="min-h-0 flex-1 overflow-auto rounded-lg border border-[var(--border)] bg-[color-mix(in_oklch,var(--muted)_50%,var(--card))] p-4 font-mono text-xs leading-relaxed text-[var(--foreground)]"
          tabIndex={0}
          aria-label={active.fileName}
        >
          {active.content}
        </pre>
      )}
    </div>
  );
}
