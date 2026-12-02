# Fase 5 — Auditoría de Desacople y Retiro Seguro de Fontanería v1

> **Estado:** Congelado (solo bugfixes en v1). **No eliminar** hasta que todos los proyectos `V1` activos migren a `V2` y exista ruta oficial para proyectos `LEGACY` (que hoy resuelven por defecto a `V1`).

## Inventario y mapa de acoplamiento real

| Módulo v1 | LOC | Consumidores reales (sin `.spec.ts`) | Riesgo de retiro | Oleada sugerida |
|---|---:|---|---|---|
| `packages/shared-types/src/repair-pasted-markdown.ts` | 1,331 | Solo 3 archivos internos en `packages/shared-types/src/` (`format-document-markdown.ts`, `format-document-markdown-ast.ts`, `repairers/pattern-repairers.ts`) | **Bajo** | **Oleada 5A** |
| `packages/shared-types/src/repair-collapsed-sql.ts` | 457 | Solo 4 archivos internos en `packages/shared-types/src/` (mismos consumidores que `repair-pasted-markdown.ts`) | **Bajo** | **Oleada 5A** |
| `apps/api/src/modules/ai-analysis/graph/mdd-graph.ts` | 1,354 | **Solo 1 archivo runtime:** `ai-analysis.service.ts` (ruteo `V1`). Confirmado que `spec-migration.service.ts` solo importa `mdd-graph-v2.ts`. Marcado `@deprecated`. | **Bajo / Medio** (bloqueado solo por proyectos `V1`/`LEGACY`) | **Oleada 5B (congelado)** |
| `packages/shared-types/src/mermaid.ts` | 2,936 | 20+ archivos en `apps/web/src/components/` (`MarkdownMermaid.tsx`, `MddViewer.tsx`, `ExcalidrawDiagramBlock.tsx`, `mermaid-render.ts`) y `apps/api/src/modules/` (`mermaid-oracle/*`, `mdd-sanitize/*`, `legacy-coordinator.service.ts`) | **Medio / Alto** | **Oleada 5C** |
| `apps/api/src/modules/engine/conformance.service.ts` + reparadores `*-conformance-repair.util.ts` | 911 (+ utilidades) | 40+ archivos en `apps/api/src/modules/` (`projects/`, `estimation/`, `documentation-gap/`, `ai/utils/legacy-as-is-*`, `engine/`) | **Alto** | **Oleada 5D** |

---

## Plan de retiro en 4 oleadas seguras

### Pre-requisitos (Gate de entrada a Fase 5)
1. Validación en staging con PostgreSQL real (`packages/database/scripts/verify-spec-engine-migration.sh`).
2. Cero proyectos productivos nuevos en `V1` y migración completada de proyectos `NEW`/`DESIGN_FIRST` existentes.
3. Decisión explícita sobre proyectos `LEGACY` (adaptar `SystemSpecGraph` para brownfield/As-Is o aislar `LEGACY` en un submódulo dedicado).

### Oleada 5A — Reparadores de Markdown y SQL (~1,788 LOC)
- ✅ **Hecho (desacople V2):** `formatDocumentMarkdown` ahora soporta `skipV1Repairers: true` y `specEngineVersion: "V2"` (probado en `format-document-markdown-v2-bypass.spec.ts`), omitiendo por completo `repairPastedMarkdown`, `repairCollapsedSql` y el resto de heurísticas v1 sobre documentos compilados.
- ⏳ **Pendiente (retiro físico):** eliminar `repair-pasted-markdown.ts`, `repair-collapsed-sql.ts` y sus fixtures cuando no queden proyectos `V1` activos.

### Oleada 5B — Grafo LangGraph v1 (~1,354 LOC)
- ✅ **Hecho (congelación y auditoría):** confirmado que `spec-migration.service.ts` **no** importa `mdd-graph.ts` (solo `mdd-graph-v2.ts`); `mdd-graph.ts` quedó marcado `@deprecated` con un único consumidor runtime (`ai-analysis.service.ts` rama `V1`).
- ⏳ **Pendiente (retiro físico):** eliminar `apps/api/src/modules/ai-analysis/graph/mdd-graph.ts` y sus prompts v1 cuando se retire `V1`.

### Oleada 5C — Partición de `mermaid.ts` (~2,600 LOC eliminables)
- ✅ **Hecho (extracción del núcleo UI):** extraído `packages/shared-types/src/mermaid-ui-core.ts` (subpath export `@theforge/shared-types/mermaid-ui-core` con `stripMermaidFenceWrappers` y `decodeMermaidHtmlEntities`, re-exportado desde `mermaid.ts` sin rupturas). `ExcalidrawDiagramBlock.tsx` ya importa directamente del núcleo UI liviano.
- ⏳ **Pendiente:** migrar `mermaid-render-prep.util.ts` a un modo V2 sin reparadores heurísticos y retirar los ~2,600 LOC legacy de `mermaid.ts` cuando `V1` salga de producción.

### Oleada 5D — `ConformanceService` y migración automática V1 → V2
- ✅ **Hecho (bypass V2 en gates y conformidad):**
  - `ProjectConformanceService` y `StageSemaphoreSyncService` ya omitían `ConformanceService` en `V2`.
  - `ProjectDeliverableGateService.assertDeliverablesMddGate` ahora evalúa proyectos `V2` con `SystemSpecGraph` válido de forma 100% determinista (`validateSystemSpecGraph` + `evaluateSystemSpecSemaphore`) sin invocar `ConformanceService` ni heurísticas v1.
- ✅ **Hecho (migración automática V1 → V2 uno a uno o en bloque):**
  - Endpoint `POST /projects/spec-engine/migrate-bulk` (`SpecEngineMigrationService.startBulk`) con soporte de `dryRun`, `projectIds` (uno o varios), `mode` (`in-place` / `clone`), `limit`, aislamiento de fallos por proyecto, candado `SpecEngineMigration_project_active_key` y snapshots de rollback por proyecto.
  - Modal en la UI (`apps/web/src/components/BulkMigrateEngineDialog.tsx`, accesible desde el botón **«Migrar a V2 (N)»** en `DashboardPanelHeader.tsx`): vista previa automática (`dryRun`), selección uno a uno o en bloque con checkboxes, selector de modo (`in-place` / `clone`) y progreso en vivo por proyecto.
- ⏳ **Pendiente (retiro físico final):** cuando todos los proyectos `V1` hayan migrado y `LEGACY` tenga ruta de salida, eliminar `conformance.service.ts` y los reparadores `*-conformance-repair.util.ts`.
