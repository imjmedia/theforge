# 02 — Estructura de Archivos: Compilación Condicional por Ediciones

## 1. Árbol de cambios (`[nuevo]` / `[modifica]`)

```text
packages/shared-types/src/
├── project-architecture-graph.ts                     [modifica] — `edition?: string` en PagEntity, PagField, PagEndpoint, PagService
├── minimal-handoff.util.ts                           [modifica] — líneas opcionales `edition` / `license` / `mode` en `buildMinimalAgentsMd` (≤60L)
└── system-spec/
    ├── index.ts                                      [modifica] — exportar `distribution.schema.ts` y `distribution.ts`
    ├── distribution.schema.ts                        [nuevo]    — schemas Zod (`EDITION_ID_REGEX`, Edition, ExtensionPoint, Distribution, NodeEditionPatch)
    ├── distribution.ts                               [nuevo]    — presets, `resolveEditionClosure`, `projectSystemSpecForEdition` (cumulative/delta), `validateDistributionStratification`, `applyNodeEditionPatch`
    ├── distribution.spec.ts                          [nuevo]    — unit tests de proyección, estratificación, ciclos, campos parciales, presets y patch
    ├── system-spec-graph.schema.ts                   [modifica] — `distribution?` + `edition?` en actores, paquetes, pantallas, invariantes, RBAC, envVars, infra.services, ADRs; integrar `validateDistributionStratification` en `validateSystemSpecGraph`
    ├── system-spec-graph.spec.ts                     [modifica] — casos de validación con y sin `distribution`
    ├── merge-locked-spec.ts                          [modifica] — preservar `distribution` y `edition` en migración V1→V2
    ├── implementation-readiness.ts                   [modifica] — huecos deterministas de distribución (sin licencia, derivada sin extensionPoints)
    ├── implementation-readiness.spec.ts              [modifica] — pruebas de huecos de distribución
    └── compilers/
        ├── compile-system-spec-bundle.ts             [modifica] — soportar `opts.edition` y `opts.mode`; retornar metadata `projection`
        ├── compile-spec-markdown.ts                  [modifica] — subsección `### Frontera de Distribución y Puntos de Extensión` en MDD §2 y `SPEC.md` (solo si `distribution.enabled`) + bloque delta
        ├── compile-agents-md.ts                      [modifica] — inyectar edición, licencia y regla de frontera en `AGENTS.md` (≤60L)
        └── compilers.spec.ts                         [modifica] — pruebas de regresión byte-a-byte (sin distribución) + compilación por edición (cumulative/delta)

apps/api/src/modules/
├── ai-analysis/
│   ├── utils/
│   │   ├── system-spec-normalize.util.ts             [modifica] — normalizar alias LLM (`tier`/`plan` → `edition` kebab-case) y limpiar ediciones sin `distribution`
│   │   └── system-spec-normalize.util.spec.ts        [modifica] — tests de normalización de ediciones
│   ├── prompts/v2/
│   │   ├── architect-structured-v2.md                [modifica] — bloque condicional (o nota de referencia) para distribución
│   │   └── domain-auditor-v2.md                      [modifica] — regla de auditoría de fronteras/fugas si `distribution.enabled`
│   └── graph/
│       ├── mdd-graph-v2.ts                           [modifica] — `detectMultiEditionIntent` + `buildSystemSpecSchemaPrompt({ includeDistribution })` (0 tokens extra en edición única)
│       └── mdd-graph-v2.spec.ts                      [modifica] — tests con y sin intención multi-edición
└── projects/
    ├── projects.module.ts                            [modifica] — registrar `SpecEngineDistributionService`
    ├── projects.controller.ts                        [modifica] — query `?edition=&mode=` en `compiled`, `repo-handoff`, `sdd-bundle`, `openapi.{json,yaml}` + rutas `GET/PATCH :id/spec-engine/distribution`
    ├── projects.access-wiring.spec.ts                [modifica] — verificar `@ProjectScoped` de nuevas rutas `spec-engine/distribution`
    ├── projects.service.ts                           [modifica] — `getOpenApiSpec(id, edition?)` y `getOpenApiYaml(id, edition?)`
    ├── spec-engine-compiled.service.ts               [modifica] — `getCompiled(id, { edition?, mode? })` + metadata `distribution` y hash consciente de edición/modo
    ├── spec-engine-compiled.service.spec.ts          [modifica] — pruebas de compilación por edición, 400 edición desconocida, 422 estratificación inválida
    ├── spec-engine-distribution.service.ts           [nuevo]    — `getDistribution(id)` y `updateDistribution(id, dto)` con CAS (`expectedUpdatedAt`), validación, recompilación determinista y sync de semáforo vía `StageSemaphoreSyncService`
    ├── spec-engine-distribution.service.spec.ts      [nuevo]    — pruebas de CRUD distribución, CAS 409, estratificación 422, recompilación y single-writer
    ├── handoff-export.util.ts                        [modifica] — propagar `edition` y `mode` a `buildMinimalRepoHandoffExport`, `buildTheforgeProjectJson` (sellando `distribution`) y `buildSpecKitFilesForProject`
    ├── sdd-integration.service.ts                    [modifica] — propagar `edition` y `mode` en `getRepoHandoffExport` y `getExportBundle` con validación fail-closed
    ├── v2-tasks-inputs.util.ts                       [modifica] — anotar `[edition]` en la tabla API para Tasks cuando `distribution.enabled === true`
    └── system-spec-compiler-validation.spec.ts       [modifica] — pruebas E2E de `buildMinimalRepoHandoffExport` con `edition=oss-core` y `edition=commercial` (cero fugas)

packages/mcp-server/src/tools/
├── system-spec.tools.ts                              [modifica] — parámetro opcional `edition` y `mode` en `get_entity_contract`, `get_endpoint_contract`, `get_task_context`; filtrar grafo con `projectSystemSpecForEdition`
└── system-spec.tools.spec.ts                         [modifica] — pruebas de aislamiento MCP (agente `oss-core` no ve entidades/endpoints comerciales)

apps/web/src/
├── utils/
│   ├── specEngineMigrationApi.ts                     [modifica] — `fetchCompiledSpec(id, signal, { edition?, mode? })`, `fetchSpecDistribution`, `patchSpecDistribution`
│   ├── downloadRepoHandoff.ts                        [modifica] — aceptar `edition?` y `mode?`, pasar query params y nombrar ZIP `<proyecto>-<edition>-repo-handoff.zip`
│   └── downloadRepoHandoff.spec.ts                   [modifica] — pruebas de nombre de ZIP y query params de edición
├── hooks/
│   └── useCompiledSpec.ts                            [modifica] — aceptar `edition?: string | null` y `mode?: "cumulative" | "delta"`
└── components/
    ├── DistributionManagerDialog.tsx                 [nuevo]    — diálogo opt-in de configuración de ediciones, `extensionPoints` y asignación rápida de nodos con validación en vivo
    ├── DistributionManagerDialog.spec.tsx            [nuevo]    — pruebas del diálogo (presets, validación en vivo, guardado CAS)
    ├── V2CompiledDocPanel.tsx                        [modifica] — selector compacto de edición/modo (solo si `distribution.enabled`) + botón discreto «Ediciones»
    └── LlevarAlRepoWizardDialog.tsx                  [modifica] — selector de edición y modo en export V2 (solo si `distribution.enabled`), badge de licencia y bloqueo fail-closed si hay errores

docs/ / CHANGELOG.md
├── CHANGELOG.md                                      [modifica] — entrada bajo `## [Unreleased]` en cada paso
└── docs/                                             [modifica] — guía breve de compilación por ediciones V2 (Paso 14)
```

---

## 2. Tabla archivo → responsabilidad → paso

| Archivo | Acción | Responsabilidad | Paso |
|---|---|---|---|
| `packages/shared-types/src/project-architecture-graph.ts` | `[modifica]` | Añadir `edition?: string` a `PagEntity`, `PagField`, `PagEndpoint`, `PagService` | Paso 1 |
| `packages/shared-types/src/system-spec/distribution.schema.ts` | `[nuevo]` | Esquemas Zod de distribución, ediciones, `extensionPoints` y `NodeEditionPatch` | Paso 1 |
| `packages/shared-types/src/system-spec/system-spec-graph.schema.ts` | `[modifica]` | Campo `distribution?`, `edition?` en nodos V2, invocar `validateDistributionStratification` | Paso 1, 2 |
| `packages/shared-types/src/system-spec/index.ts` | `[modifica]` | Re-exportar `distribution.schema.ts` y `distribution.ts` | Paso 1, 2 |
| `packages/shared-types/src/system-spec/distribution.ts` | `[nuevo]` | Presets, `resolveEditionClosure`, `projectSystemSpecForEdition`, `validateDistributionStratification`, `applyNodeEditionPatch` | Paso 2 |
| `packages/shared-types/src/system-spec/distribution.spec.ts` | `[nuevo]` | Unit tests exhaustivos del núcleo SPLE | Paso 2 |
| `packages/shared-types/src/system-spec/compilers/compile-system-spec-bundle.ts` | `[modifica]` | Soportar `opts.edition` y `opts.mode` | Paso 3 |
| `packages/shared-types/src/system-spec/compilers/compile-spec-markdown.ts` | `[modifica]` | Subsección MDD §2 y `SPEC.md` de frontera de distribución + extensionPoints + bloque delta | Paso 3 |
| `packages/shared-types/src/system-spec/compilers/compile-agents-md.ts` + `minimal-handoff.util.ts` | `[modifica]` | Metadatos de edición, licencia y regla de frontera en `AGENTS.md` (≤ 60 líneas) | Paso 3 |
| `packages/shared-types/src/system-spec/compilers/compilers.spec.ts` | `[modifica]` | Regresión byte-a-byte (sin distribución) + pruebas `cumulative`/`delta` | Paso 3 |
| `packages/shared-types/src/system-spec/implementation-readiness.ts` + `.spec.ts` | `[modifica]` | Huecos deterministas de licencias / `extensionPoints` | Paso 4 |
| `packages/shared-types/src/system-spec/merge-locked-spec.ts` | `[modifica]` | Preservar `distribution` y `edition` en migración V1→V2 | Paso 4 |
| `apps/api/src/modules/ai-analysis/utils/system-spec-normalize.util.ts` + `.spec.ts` | `[modifica]` | Normalización de alias LLM (`tier`/`plan` → `edition`) | Paso 5 |
| `apps/api/src/modules/ai-analysis/graph/mdd-graph-v2.ts` + prompts v2 + `.spec.ts` | `[modifica]` | Inyección condicional de esquema/reglas de distribución (0 tokens en edición única) | Paso 6 |
| `apps/api/src/modules/projects/spec-engine-compiled.service.ts` + `.spec.ts` | `[modifica]` | `getCompiled` con `?edition=&mode=` y metadata `distribution` | Paso 7 |
| `apps/api/src/modules/projects/spec-engine-distribution.service.ts` + `.spec.ts` | `[nuevo]` | `getDistribution` + `updateDistribution` (CAS, validación, recompilación, sync semáforo) | Paso 8 |
| `apps/api/src/modules/projects/projects.controller.ts` + `projects.module.ts` + `projects.access-wiring.spec.ts` | `[modifica]` | Endpoints REST + `@ProjectScoped` + wiring | Paso 7, 8, 9 |
| `apps/api/src/modules/projects/handoff-export.util.ts` + `sdd-integration.service.ts` + `projects.service.ts` + `v2-tasks-inputs.util.ts` | `[modifica]` | Export ZIP aislado por edición, `.theforge-project.json`, OpenAPI por edición y tabla Tasks | Paso 9 |
| `packages/mcp-server/src/tools/system-spec.tools.ts` + `.spec.ts` | `[modifica]` | Filtrado JIT por `edition` y aislamiento IP en MCP | Paso 10 |
| `apps/web/src/utils/specEngineMigrationApi.ts` + `hooks/useCompiledSpec.ts` + `utils/downloadRepoHandoff.ts` | `[modifica]` | Cliente API, hook y descarga ZIP nombrada por edición | Paso 11 |
| `apps/web/src/components/DistributionManagerDialog.tsx` + `.spec.tsx` | `[nuevo]` | Diálogo opt-in de configuración y asignación rápida de ediciones | Paso 12 |
| `apps/web/src/components/V2CompiledDocPanel.tsx` + `LlevarAlRepoWizardDialog.tsx` | `[modifica]` | Selector de vista por edición + export por edición en wizard | Paso 13 |
| `CHANGELOG.md` + documentación + verificación E2E | `[modifica]` | Consolidación de docs, pruebas completas y build | Paso 14 |

---

## 3. Zonas protegidas (NO se tocan)

| Zona | Motivo |
|---|---|
| `packages/database/schema.prisma` y `packages/database/migrations/**` | **0 migraciones DB** (RNF-02). Todo vive en `Stage.systemSpecGraph` JSONB. |
| `packages/business-rules/**` | Fórmulas de estimación y tarifas MXN intocables (`git diff --stat packages/business-rules` vacío). |
| `apps/api/src/modules/engine/mdd-markdown-parser.ts` | Solo lectura. El MDD mantiene estrictamente las 7 secciones `## 1.`..`## 7.`. |
| `docs/adr/0003-*` y `0004-*` (semántica de lease y fence) | No se altera la concurrencia del harness MDD; `PATCH :id/spec-engine/distribution` usa CAS propio sobre `Stage.updatedAt`. |
| Escritura directa de `Stage.status` / `Stage.precisionScore` | Solo `StageSemaphoreSyncService` puede escribirlos (`stage-semaphore-writers.inventory.spec.ts` debe seguir en verde). |
| Flujo de proyectos V1 y Design-First fase 1-2 | No se altera; los campos `edition?` en PAG son 100 % opcionales. |
