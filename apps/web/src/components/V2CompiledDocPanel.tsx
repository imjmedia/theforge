/**
 * @fileoverview Panel de solo lectura de un documento compilado del motor V2
 * («Contratos», «Infra (compilada)», «AGENTS.md»). Carga vía `useCompiledSpec`,
 * muestra pestañas internas por archivo con copiar/descargar y estados de carga/error/vacío.
 */
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, FileCode, Loader2, Lock, RefreshCw } from "lucide-react";
import { Button, UnderlineTabs } from "@/components/ui";
import MddViewer from "@/components/MddViewer";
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
  const { compiled, loading, error, empty, reload } = useCompiledSpec(projectId, true, refreshKey);
  const sections = useMemo(() => buildCompiledDocSections(panel, compiled), [panel, compiled]);
  const [activeId, setActiveId] = useState<string>("");
  const active = sections.find((s) => s.id === activeId) ?? sections[0];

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
      <p className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {COMPILED_READONLY_NOTICE}
        {compiled?.hash ? <span className="ml-1 font-mono opacity-70">· {compiled.hash.slice(0, 8)}</span> : null}
      </p>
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
