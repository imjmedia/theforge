# Changelog

Todas las notas relevantes de este repositorio se documentan aquí. El formato sigue una variante orientada a release técnico (Added / Changed / Fixed / Architecture).

## [Unreleased]

### Fixed — «Validar MDD» repetía hallazgos imposibles de cerrar

- **Readiness (`packages/shared-types`):** la cobertura de respuestas GET ignora paginación y envoltorio en español e inglés (`siguienteCursor`, `next_cursor`, `hasMore`…) y respeta los datos calculados, declarados con `"x-calculado": true` en la propiedad o en la raíz de `responseSchema`, o en su `description`. Antes pedía «documéntalo» sin leer esa documentación.
- **Hallazgos:** cada hueco determinista lleva `key` estable y, en respuestas e informes, una propuesta concreta. Nueva `compareMddValidationFindings`.
- **Motor V2 (`apps/api`):** el arquitecto declara los datos calculados y `preserveCalculatedResponseMarks` restaura las marcas que el LLM omita al reescribir el grafo.
- **Diálogo (`apps/web`):** al terminar de aplicar, se reabre, revalida y muestra resueltos, pendientes y nuevos.

### Fixed — «Analizar consistencia SDD» evaluaba proyectos V2 con reglas de V1

- **Análisis SDD por motor (`apps/api`):**
  - `SddIntegrationService.analyzeArtifacts` (`GET /projects/:id/analyze`) delega en la nueva `buildSddAnalyzeReportV2` (`sdd-analyze-v2.util.ts`) cuando `project.specEngineVersion === "V2"`. El análisis parte del `SystemSpecGraph` de la etapa: `validateSystemSpecGraph`, `evaluateSystemSpecSemaphore` y los compilados de `compileSystemSpecBundle` (Spec, OpenAPI, pantallas, infra, `AGENTS.md`), la misma rama que el handoff V2.
  - Ya no se reportan como faltantes en V2 Blueprint ni Flujos (no aplican), ni los espejos `docs/sdd/` o rutas de gobernanza V1 (`AGENTS.md` se compila del grafo); CU, HU y UX pasan a opcionales.
  - Tasks se lee del SSOT (`tasksJson` de etapa/proyecto o `tasksContent`) y su ausencia bloquea, como en el gate V2. La exactitud cascada se calcula sobre los compilados del grafo y sin puntuar vistas comerciales.
- **Tipos (`packages/shared-types`):** `SddAnalyzeReport` suma `specEngine` y `systemSpec`; `SddArtifactPresence` suma `notApplicable` y `optional`; la gobernanza, `compiledFromGraph`.
- **Panel del semáforo (`apps/web`):** `AnalyzeDashboard` muestra el bloque «Grafo V2», tiles «N/A» y «opcional», y gobernanza compilada; nueva categoría de hallazgos «Grafo V2».
- **Pruebas:** `sdd-analyze-v2.util.spec.ts`.

## [v2.5.0] — 2026-12-08

### Added — Validador interactivo HITL de MDD V2 («Validar MDD») con checkboxes antes de generar entregables

- **Contratos compartidos (`packages/shared-types`):**
  - Nuevos esquemas Zod/TS en `system-spec/validate-mdd.schema.ts` (`MddValidationFinding`, `MddValidationResponse`, categorías `missing`, `out_of_scope`, `security_data`, `improvement`) y `buildMddValidationApplyPrompt` para empaquetar las mejoras seleccionadas (+ notas opcionales) en una instrucción estructurada para el refinamiento V2.
- **Backend en 2 capas (`apps/api`):**
  - Nuevo `POST /ai-analysis/mdd/validate-v2` (`AiAnalysisService.validateMddV2` + `mdd-v2-validate.util.ts`):
    - **Capa 1 (0 ms, 0 tokens):** validación determinista con `validateSystemSpecGraph`, `collectImplementationReadinessGaps` y `evaluateSystemSpecSemaphore`.
    - **Capa 2 (bajo demanda, 1 llamada LLM):** audita el `SystemSpecGraph` frente al BRD y Paso 0 detectando faltantes, posible fuera de alcance, riesgos de datos/seguridad (`@@unique`, roles de BD, RBAC) y mejoras accionables.
- **UI en `MDD (compilado)` (`apps/web`):**
  - Botón **«Validar MDD»** junto a **«Ediciones»** en `WorkshopMddPanel.tsx` (proyectos V2).
  - Nuevo diálogo `MddV2ValidateDialog.tsx` con chequeo instantáneo, análisis IA bajo demanda, selección por checkboxes (*Solo altas / Todas / Ninguna*), campo de notas adicionales y botón **«Aplicar mejoras seleccionadas»** conectado al refinamiento V2 sobre `existingSystemSpecGraph`.
- **Pruebas:** nueva suite `mdd-v2-validate.util.spec.ts`.

## [v2.4.2] — 2026-12-07

### Fixed — Gate MDD V2 en «Cambios pendientes» y propagación de instrucciones de chat al grafo V2

- **Gate MDD determinista V2 en «Cambios pendientes» (`apps/api`):**
  - `DocumentationGapService.listGaps` evalúa `stage.systemSpecGraph` con `validateSystemSpecGraph` + `evaluateSystemSpecSemaphore` cuando `project.specEngineVersion === "V2"`, evitando mostrar falsos bloqueos por snapshots V1 obsoletos (`Gate MDD bloqueado (92/100)` / secciones faltantes) guardados en `stage.shortTermContext`.
- **Chat MDD en V2 con instrucciones del usuario (`apps/api`):**
  - `AiAnalysisService.runMddManagerStream` propaga `initialMessage` (`userInstruction`) y el `existingSystemSpecGraph` de la etapa a `runMddPipelineStreamV2`.
  - `createMddGraphV2` (`mdd-graph-v2.ts`) inyecta la instrucción directa del usuario con prioridad máxima y, al refinar un grafo existente, omite el clarificador LLM y pasa el `SystemSpecGraph` actual al arquitecto como base a modificar sin perder detalles técnicos ni provocar regresiones.
- **Pruebas:** nuevos casos de regresión en `documentation-gap.service.spec.ts` y `mdd-graph-v2.spec.ts`.

## [v2.4.1] — 2026-12-07

### Changed — Alineación a V2 de botones de descarga y «Llevar al repo» en el header del Workshop

- **Botón «Descargar documentos» (`apps/web`):**
  - `resolveWorkshopZipStrategy` (`downloadRepoHandoff.ts`) retorna `"documents"` en proyectos V2 para descargar el ZIP de documentos del proyecto (omitiendo `blueprint.md` obsoleto) en lugar de duplicar el `repo-handoff` sin selector de edición.
  - `WorkshopDownloadZipButton` recibe `specEngineVersion` y muestra tooltip/etiqueta acordes a V2.
- **Botón «Llevar al repo» / iniciar desarrollo (`apps/web`):**
  - `WorkshopExportSddButton` recibe `specEngineVersion` y en V2 muestra *"Llevar al repo (iniciar desarrollo)"*.
  - `WorkshopHeaderBar` propaga `project?.specEngineVersion` a ambos botones y `WorkshopView` abre directamente `LlevarAlRepoWizardDialog` (perfil `minimal-executable`, gate SDD y selector de edición `cumulative`/`delta` cuando `distribution.enabled === true`), conservando el comportamiento V1 intacto.
- **Backend `GET :id/export/sdd-bundle` (`apps/api`):**
  - `SddIntegrationService.getExportBundle` usa `buildMinimalRepoHandoffExport` también para proyectos V2 sin parámetro `edition`, evitando emitir bundles `spec-kit` V1 con `blueprint.md` obsoleto.
- **Pruebas:** actualización de casos en `resolveWorkshopZipStrategy.spec.ts`.

## [v2.4.0] — 2026-12-05

### Added — Recalibración salarial 2026 por rol, edición manual e investigación real con IA (HITL)

- **Doble tabla de tarifas 2026 (`packages/business-rules`):**
  - `cost-estimation.ts` recalibra los 9 roles de entrega (`architect`, `techLead`, `pm`, `security`, `back`, `front`, `ux`, `qa`, `devops`) con referencia salarial México 2026 (base 160 h/mes): `DEFAULT_PAYROLL_RATES_MXN_PER_ROLE` (nómina interna → `totalMxn`) y `DEFAULT_AGENCY_RATES_MXN_PER_ROLE` (tarifa agencia ponderada por rol → `referenceSaleMxn`).
  - `computeCostEstimation` acepta overrides opcionales `payrollRates` y `agencyRates` y reemplaza la tarifa plana única en `referenceSaleMxn` por el cálculo ponderado de agencia por rol.
- **Contratos y persistencia (`packages/shared-types`, `apps/api`):**
  - Nuevos esquemas Zod/TS en `estimation-rates.ts` (`EstimationRatesConfig`, `EstimationRatesSnapshot`, `EstimationRatesResearchRequest`, `EstimationRatesResearchProposal`).
  - `EstimationRatesService` persiste las tablas en `AppConfig` (`estimation_rates_v1`, 0 migraciones de BD) con caché síncrona en memoria consumida por `CostCalculatorService` y `EstimationService`.
  - Endpoints `super_admin` en `/admin/system-config/estimation-rates` (`GET`, `PUT`, `DELETE`) para lectura, ajuste manual y restauración a defaults 2026.
- **Investigación web real con IA (`apps/api`):**
  - `EstimationRatesResearchService` y `POST /admin/system-config/estimation-rates/research` ejecutan búsquedas web reales vía **Tavily** (`tavily_api_key` / `TAVILY_API_KEY`) y sintetizan con el LLM BYOK una propuesta comparativa por rol con justificaciones y fuentes verificadas (modo HITL: no sobrescribe BD sin confirmación).
- **UI en Ajustes → Sistema → Coste (`apps/web`):**
  - Nuevo `EstimationRatesCard` montado en `SystemConfigCard` (pestaña **Coste**): tabla editable por rol (nómina interna, tarifa agencia, equivalencia mensual y variación %), panel de investigación IA (región, año, contexto) y vista previa comparativa **Actual → Propuesta (Δ%)** con fuentes citadas y acciones **Confirmar y guardar en BD**, **Cargar en tabla para ajustar** o **Descartar**.
- **Pruebas:** nuevos casos en `cost-estimation.spec.ts` y `estimation-rates.service.spec.ts`; actualización de snapshots 2026 en `cost-parity.characterization.spec.ts`.

## [v2.3.2] — 2026-12-05

### Fixed — Formateador Markdown (`formatDocumentMarkdown`): pasos `## 1.` en §4 y pipes inline en prosa

- **`repair-glued-headings.ts`:** `fixBareNumberedSectionGluedSubheadings` ahora usa espacios horizontales (`[ \t]+`) en vez de `\s+`; evita que los pasos numerados `1.`, `2.`, … de `§4 Flujos Principales` seguidos de `###`/`##` en la línea siguiente se promuevan en cascada a `## 1.`, `## 2.`.
- **`markdown-table.ts`:** `looksLikeGfmTableRow` exige cierre `|` y `splitProsePrefixFromTableLine` ignora pipes dentro de código inline (`` `…` ``) o paréntesis abiertos, evitando partir oraciones como ``(`active` | `canceled` | `expired`)`` en falsas filas de tabla.
- **Pruebas:** casos de regresión en `repair-glued-headings.spec.ts`, `repair-phase0-flow-format.spec.ts` y `markdown-table.spec.ts`.

## [v2.3.1] — 2026-12-05

### Added — Ediciones desde Paso 0 (borrador pre-MDD), criterios de alcance y sugerencia con IA

- **Contratos compartidos (`packages/shared-types`):** `systemSpecEditionSchema.scopeCriteria` («qué entra en esta edición»), `formatDistributionBriefBlock`, `extractDistributionDraftFromShortTermContext` y `suggestSpecDistributionBodySchema`.
- **Soporte pre-MDD y sugerencia IA (`apps/api`):**
  - `GET/PATCH :id/spec-engine/distribution` opera también antes de generar el MDD (`hasGraph: false`), guardando `distributionDraft` en `Stage.shortTermContext` con CAS (0 migraciones de BD) y validando jerarquía DAG.
  - Nuevo `POST :id/spec-engine/distribution/suggest` (`@ProjectScoped("spend")`): analiza Paso 0 / Benchmark y BRD con IA para proponer una división concreta (`scopeCriteria` + `extensionPoints`) en modo HITL (no persiste hasta confirmar).
  - `ProjectBrdService.suggestBrdFromDbga`, `AiAnalysisService.runMddPipelineStreamV2` y `mdd-graph-v2.ts` inyectan el bloque estructurado de ediciones + `scopeCriteria` directamente al BRD, Clarificador, Arquitecto V2 y Auditor V2, preservando `scopeCriteria` tras compilar.
- **UI en Paso 0 (`apps/web`):** botón **«Ediciones»** en `WorkshopBenchmarkPanel` (proyectos V2), campo editable «Qué entra en esta edición» por edición y botón **«Sugerir división con IA»** en `DistributionManagerDialog`.
- **Pruebas:** nuevos casos en `distribution.spec.ts`, `spec-engine-distribution.service.spec.ts` y `projects.access-wiring.spec.ts`.

### Added — Botón «Ediciones» en la barra de `MDD (compilado)` (V2)

- **`WorkshopMddPanel.tsx`:** añade el botón **«Ediciones»** junto a **«Editar patrones (SSOT)»** cuando el proyecto usa motor V2 compilado, abriendo `DistributionManagerDialog` y recargando automáticamente el MDD compilado tras guardar.

## [v2.3.0] — 2026-12-05

### Added — Compilación Condicional por Ediciones (SPLE / Open Core) opt-in en `SystemSpecGraph`

> Soporte opcional de líneas de producto (modelo 150 %) sobre el motor V2: permite mantener una única fuente de verdad en `Stage.systemSpecGraph` (0 migraciones de BD) y compilar entregables, vistas, contratos y ZIPs aislados por edición (p. ej. `oss-core` Apache-2.0 y `commercial` Proprietary) sin afectar ni añadir ruido a productos de edición única.

- **Esquemas y núcleo SPLE puro (`packages/shared-types`):**
  - Nuevos contratos en `system-spec/distribution.schema.ts` (`distribution`, `editions[]` con `license` y `extends[]`, `extensionPoints[]`, `nodeEditionPatchSchema`) y atributo opcional `edition?` en todos los nodos relevantes del grafo y en `PagField` (campos parciales sobre entidades compartidas).
  - Núcleo determinista en `system-spec/distribution.ts`: presets (`open-core`, `freemium`, `custom`), `resolveEditionClosure` (DAG acíclico), `validateDistributionStratification` (prohíbe dependencias `base → superior` y valida cada edición proyectada dentro de `validateSystemSpecGraph`), `projectSystemSpecForEdition` (`cumulative` y `delta`), `applyNodeEditionPatch` y `summarizeSpecNodesForDistribution`.
  - Compiladores (`compile-system-spec-bundle.ts`, `compile-spec-markdown.ts`, `compile-agents-md.ts`, `minimal-handoff.util.ts`): compilación por edición/modo, subsección automática `### Frontera de Distribución y Puntos de Extensión` dentro de MDD §2 (preservando exactamente 7 secciones), `AGENTS.md ≤ 60` líneas con edición/licencia y regresión byte-a-byte intacta cuando `distribution` no está activa.
  - `implementation-readiness.ts` señala licencias sin fijar y ediciones derivadas con módulos sin `extensionPoints`; `merge-locked-spec.ts` preserva `distribution`.
- **Pipeline LLM V2 (`apps/api/src/modules/ai-analysis`):**
  - `system-spec-normalize.util.ts`: normaliza alias LLM (`tier`/`plan`/`licenseTier` → `edition` kebab-case) y descarta etiquetas huérfanas cuando `distribution` no está habilitada.
  - `mdd-graph-v2.ts` y `domain-auditor-v2.md`: `detectMultiEditionIntent` e inyección condicional del esquema de distribución (0 tokens extra en proyectos de edición única).
- **API REST y Export aislado (`apps/api/src/modules/projects`):**
  - `GET/PATCH :id/spec-engine/distribution` (`SpecEngineDistributionService` con `@ProjectScoped("read"|"contribute")`, CAS por `Stage.updatedAt`, validación fail-closed 422, recompilación determinista 0 LLM y sync de semáforo vía `StageSemaphoreSyncService`).
  - Parámetros opcionales `?edition=&mode=cumulative|delta` en `GET :id/spec-engine/compiled`, `GET :id/export/repo-handoff`, `GET :id/export/sdd-bundle` y `GET :id/openapi.{json,yaml}`, sellando `distribution { edition, license, mode }` en `.theforge-project.json`; `v2-tasks-inputs.util.ts` anota `[edition]` en la tabla API para Tasks.
- **Aislamiento JIT en MCP (`packages/mcp-server`):** `get_entity_contract`, `get_endpoint_contract`, `get_task_context` y `propose_spec_delta` soportan `edition` y `mode`, proyectando fail-closed para evitar fugas de nodos/campos comerciales.
- **UI opt-in en Workshop (`apps/web`):** nuevo `DistributionManagerDialog` (presets, ediciones, puertos de extensión y asignación rápida de nodos con manejo de CAS 409/estratificación 422), selector de vista por edición/modo en `V2CompiledDocPanel` y selector de exportación aislada en `LlevarAlRepoWizardDialog` (invisibles cuando el proyecto no habilita distribución).
- **Pruebas:** `distribution.spec.ts`, `compilers.spec.ts`, `implementation-readiness.spec.ts`, `evaluate-system-spec.spec.ts`, `system-spec-normalize.util.spec.ts`, `mdd-graph-v2.spec.ts`, `spec-engine-compiled.service.spec.ts`, `spec-engine-distribution.service.spec.ts`, `projects.access-wiring.spec.ts`, `stage-semaphore-writers.inventory.spec.ts`, `system-spec-compiler-validation.spec.ts`, `system-spec.tools.spec.ts` y `downloadRepoHandoff.spec.ts`.

### Fixed — Tasks V2: «Regenerar Tasks» quedaba deshabilitado

- **Síntoma:** en proyectos V2 la única forma de obtener Tasks era regenerar toda la cascada, aunque el botón «Regenerar Tasks» (y el «Generar» del estado vacío) existen.
- **Causa:** `evaluateTasksGenerationPrerequisites` exigía Blueprint y Contratos API en prosa; V2 no persiste ninguno de los dos (Blueprint eliminado; API compilada del SystemSpecGraph), así que el botón mostraba «Genera antes: Blueprint, Contratos API» y no se podía pulsar.
- **Corrección:** el prerrequisito acepta `specEngineVersion`; en V2 ya no pide Blueprint ni Contratos API. Sigue exigiendo MDD y Spec (y Pantallas si hay superficie web). El backend ya aceptaba V2 y el job `tasks` corre solo ese entregable.
- **Pruebas:** `tasksGenerationPrerequisites.spec.ts`.

### Fixed — Vista previa de Tasks: ya no afirma que vienen de Ariadne

- **Síntoma:** en un producto nuevo (GhostDoc V2) la pestaña Tasks mostraba «SSOT hidratado desde pack Ariadne (tasks_json_seed / cursor_tasks_markdown)» y un `## Integration`, aunque las tasks las generó la cascada de The Forge.
- **Causa:** `buildTasksPreviewMarkdownFromTasksJson` escribía siempre esa cabecera; el Workshop la usaba para cualquier `tasksJson` válido.
- **Corrección:** nuevo `opts.origin` (`ariadne` por defecto, sin cambio para la hidratación de packs). El Workshop pasa `generated` salvo que el stage tenga `tasksSource` de Ariadne; en ese caso la cabecera indica que es una vista previa y dónde ver el documento completo («Fuente»), y las tareas se agrupan por sección (Backend, Frontend…) en vez de `## Integration`.
- **Pruebas:** `hydrate-tasks-from-ariadne-pack.util.spec.ts` y `workshopTasksPreview.util.spec.ts`.
- **Sin cambio:** la vista previa sigue siendo el modo por defecto del conmutador; el documento completo está en «Fuente».

### Fixed — Tasks V2: el gate de calidad rechazaba el resultado del propio pipeline

Primera corrida real tras el PR #592 (GhostDoc V2): la cascada ya no regeneraba documentos V1 ni se bloqueaba por DocAccuracy (84/90), pero `tasks` quedó saltado con «Tasks no cumple umbral de calidad» (determinístico 95–96, auditor LLM 58 < 92).

- **Checklist vs. ensamblador (`tasks-coverage-checklist.util.ts`):** el redactor emite `## QA tasks` e `## Infraestructura tasks`, pero el checklist exigía `## Testing tasks` y `## Deploy tasks`, así que el gate no podía cumplirse con la salida del pipeline. Ahora `## QA tasks`/`section: QA` cuenta como Testing, y Deploy se cubre con `## Deploy tasks` o con tareas Infra de Dockerfile/compose/CI/despliegue. Los mensajes de brecha lo dicen.
- **Rutas «inventadas» (`stripApiPrefix`):** la comparación tarea↔contrato ignora el prefijo global `/api` o `/api/vN`; un contrato relativo (`/documents`) ya no marca como ajena a `/api/v1/documents`.
- **Contrato V2 parseable (`v2-tasks-inputs.util.ts`):** `compileV2ApiContractsForTasks` antepone la tabla `| Método | Ruta |` al OpenAPI. El extractor de endpoints solo lee tablas y `GET /ruta`, no YAML, así que en V2 la cobertura endpoint↔task y el drift no se evaluaban contra el grafo.
- **Gate recalibrado solo para V2:**
  - `TASKS_LLM_AUDITOR_PASS_THRESHOLD_V2 = 75` y `resolveTasksLlmAuditorThreshold` (`shared-types`); en V2 el veredicto del auditor es el puntaje sin conflictos (V1 sigue en 92 y con el `passed` del modelo).
  - `evaluateTasksStructure({ lenient })`: «Rutas API ausentes» y «tareas huérfanas» pasan a `softGaps` (advertencia); truncado, secciones Backend/Infra, Frontend ausente y errores de YAML siguen bloqueando.
  - `auditTasks({ lenientDependencies })`: una dependencia a un ID ausente baja de `critical` a `error` en V2.
- **Pruebas:** `tasks-coverage-checklist.util.spec.ts`, `tasks-generation-structure.util.spec.ts`, `v2-tasks-inputs.util.spec.ts`, `task-auditor-lenient.spec.ts` y `tasks-pipeline-threshold.spec.ts` (shared-types). V1 no cambia.
- **Parche determinista de `scope` (`tasks-scope-backfill.util.ts`):** si el redactor omite `target_files`/`scope`, se inyecta `targetFilesHint` del ítem homónimo del plan (sin otra llamada LLM; no inventa rutas, sin pista no toca la tarea; idempotente). Se aplica tras el redactor y tras cada reparación. Prueba en `tasks-scope-backfill.util.spec.ts`.
- **Por verificar con una corrida real:** el auditor LLM puntuó 58 también por ids/títulos ausentes en algún bloque; no hay parche determinista para eso. Si con umbral 75 sigue bloqueando, el siguiente paso es leer la salida del auditor (hoy solo se loguea el resumen determinístico).

### Changed — V2 sin Blueprint

- **Decisión:** Blueprint no es entregable de V2. Su contenido está en la SPEC (stack, dependencias) y en el MDD (§2, §3); lo único propio era el árbol de carpetas, que ahora se compila en la SPEC.
- **`compile-spec-markdown.ts`:** nueva sección «Estructura de carpetas sugerida» dentro de «Módulos y Contextos», derivada de las capas de los módulos (convención por capa; `app/` en Python, `src/` en otro caso). Prueba en `compilers.spec.ts`.
- **`conformance-gaps.ts` (V2):** la auditoría reporta `[Tasks] Falta Tasks…` cuando el entregable núcleo no existe (antes un V2 sin `tasks` salía VERDE sin brechas). Prueba en `conformance-gaps-v2.spec.ts`.
- **`project-semaphore-composite.util.ts`:** en V2 un Blueprint heredado no cuenta en el puntaje de consistencia.
- **`deliverables-cascade.service.ts`:** el pase determinista de conformidad (que inyectaba «Completado automáticamente (conformidad)» en Blueprint/API) se omite en V2. **`project-deliverable-generators.service.ts`:** `api_contracts` ya no antepone un Blueprint en V2. Prueba en `deliverables-cascade.repair.spec.ts` con control V1.
- **Sin cambio a propósito:** la migración V1→V2 y el clonado conservan el Blueprint existente (la migración declara que los documentos que V2 oculta «se conservan en BD» para el rollback). El Blueprint ya guardado en proyectos V2 no se borra.
- **Docs:** `docs/v2/ENTREGABLES-Y-HANDOFF-V2.md` (sección «Qué ya no genera ni exige V2»).

### Fixed — Cascada V2: el post-pase W4 y la conformidad regeneraban documentos V1

- **`deliverables-cascade.service.ts`:** en la cascada principal el post-pase W4 (`runCascadePostPassRetry`) corría sin guardia V2 y regeneraba con LLM Arquitectura, Flujos y API (la variante delta ya lo omitía en V2). En una corrida real sobre un proyecto V2 reescribió `architectureContent` (37 k → 20 k caracteres) y creó `apiContractsContent` (22 k), y además agotó el presupuesto de reintentos (3/3) antes del retry de `tasks`. Ahora el post-pase se omite en V2, igual que en delta.
- **`runCascadeConformanceRetry`:** en V2 retorna sin comprobar ni regenerar API/Infra/Blueprint/Flujos (se compilan del `SystemSpecGraph`; sus chequeos son de V1). Cubre cascada y delta.
- **Pruebas:** `deliverables-cascade.repair.spec.ts` gana un caso con control V1 (confirma que la prueba discrimina) y la aserción V2 (sin reintentos directos; solo `mdd_canonical`/`tasks`). Falla contra el servicio sin el arreglo.
- **No cubierto:** el bucle de convergencia (`runCascadeConvergenceLoop`) planifica reintentos de documentos V1 con sus brechas; en la prueba V2 no regeneró nada y en la corrida real terminó sin reintentos, pero no se revisó su lógica con V2.

### Fixed — Tasks V2 bloqueado por DocAccuracy y pasos saltados reportados como completados

- **`cascade-accuracy.util.ts`:** nuevo `skipCommercialViews`. En V2 Casos de Uso e Historias son vistas comerciales bajo demanda y no se generan en la cascada, pero el preflight de Tasks no las pasa, así que C7/C8 valían 0 y el puntaje máximo era 80. Con la opción, C7/C8 no se puntúan y el puntaje se normaliza sobre los demás componentes. V1 no cambia. En GhostDoc (V2) el puntaje del preflight pasa de 65 a 82 (el umbral de bloqueo es 70), con el mismo contenido.
- **`tasks-preflight.util.ts` y `project-deliverable-generators.service.ts`:** activan `skipCommercialViews` cuando `specEngineVersion === "V2"`.
- **`deliverables-cascade.service.ts`:** un paso saltado (p. ej. `tasks` bloqueado por el preflight) ya no se registra como «completado». Se loguea como «saltado» y se expone en el progreso del job como `skippedSteps` (campo opcional; `completedSteps` solo trae los pasos realmente generados).
- **Pruebas:** caso nuevo en `cascade-accuracy.util.spec.ts`.
- **Pendiente:** el preflight de Tasks sigue sin pasar Casos de Uso/Historias en V1 (máximo 80 en ese flujo); no se tocó.

### Fixed — Pantallas (V2): endpoints desde el SystemSpecGraph

- **`ui-screens.service.ts` + `v2-api-contracts-markdown.util.ts`:** en proyectos V2 `apiContractsContent` no se persiste (el contrato se compila desde el `SystemSpecGraph`), así que el plan de pantallas no veía ningún endpoint y la columna «API principal» salía «fuera de alcance v1». Ahora, en V2, los endpoints se toman de `systemSpecGraph.endpoints` de la etapa primaria (con respaldo a `apiContractsContent` si no hay grafo válido). V1 no cambia.
- **Pruebas:** `v2-api-contracts-markdown.util.spec.ts` (nuevo) y un caso V2 en `ui-screens.service.spec.ts`.
- **Pendiente:** regenerar Pantallas de los proyectos V2 ya creados (p. ej. GhostDoc (V2)) para que el cambio se refleje; el documento persistido no se actualiza solo.

### Fixed — Vista unificada de Casos de Uso e Historias de Usuario (V2)

- **Compilador (`apps/api/src/modules/projects/v2-commercial-views.util.ts`):** los roles de los endpoints se normalizan contra los actores declarados (`anonimo` → **Anónimo**, agregado a Actores si no existía); las HU ya no usan siempre el primer actor: se deriva de la pantalla (pública → Anónimo o «Sin grupo reconocido» en pantallas de acceso denegado; `/admin/*` → Administrador; el resto, el rol de menor privilegio de los endpoints de sus entidades); la descripción de la pantalla pasa a línea `Descripción` en lugar de «para …».
- **Añadido:** línea `Errores HTTP` por CU; casos de uso de sistema `CU-S##` (actor **Sistema**) por cada servicio `worker_queue`; sección de procesos automáticos tomada de ADRs (job, cron, barrido, archivado, re-envoltura); sección **Trazabilidad** con los CU sin HU asociada.
- **Pruebas:** nuevo caso en `v2-commercial-views.util.spec.ts`.
- **Los ADR `evento-*` ya no cuentan como procesos automáticos** en los CU (`partitionAdrsAndEvents`).

### Fixed — SPEC y MDD compilados (V2)

- **Eventos de dominio en su propia sección (`packages/shared-types/src/system-spec/adr-events.ts`, `compile-spec-markdown.ts`):** los ADR con id `evento-*` salían mezclados con las decisiones de arquitectura y con las etiquetas «Decisión/Justificación». SPEC y MDD ahora los separan en **Eventos de Dominio** (en la SPEC con Productor, Consumidores y Carga). No cambia el esquema ni el prompt del arquitecto: se mantiene la convención `evento-<nombre>`.
- **SPEC más completa:** añadidas las secciones **Módulos y Contextos**, **Glosario de Dominio** y **Supuestos y Decisiones Abiertas** (supuestos, oraciones «pendiente / por confirmar» y referencias `UAT-nn` / `R-nn` que el grafo no define).
- **MDD §6 (`cross-consistency.ts`):** `ensureSecurityLockoutInSection6` ya no inyecta «Bloqueo de cuenta tras 5 intentos fallidos…» cuando la autenticación es delegada (OIDC/SSO/SAML/IdP) y deja de dispararse por la palabra «fallos» de otros contextos (p. ej. fallos de borrado).
- **Pruebas:** casos nuevos en `compilers.spec.ts` y `mdd-sanitize.spec.ts`.
- **MDD §4 — fences de JSON rotas (`repair-pasted-markdown.ts`):** `repairLooseJsonBlocks` solo miraba la línea anterior para saber si estaba dentro de una fence; la `{` de un objeto dentro de un array (`"categorias": [` + `{`) se tomaba como JSON suelto y partía el bloque, dejando `PUT /admin/configuracion/pii` y `PUT /admin/configuracion/limites` con fences y llaves corruptas. Ahora lleva el estado de fence.
- **DDL — tipos parametrizados (`compile-sql-ddl.ts`):** `VARCHAR(45)`, `VARCHAR(512)`, `CHAR(n)`, `DECIMAL(p,s)`/`NUMERIC(p,s)` y `TIMESTAMP WITH TIME ZONE` caían a `VARCHAR(255)`; ahora se respetan.
- **Catálogo de errores (`error-catalog.ts`, `compile-spec-markdown.ts`):** SPEC (`## Catálogo de Errores`) y MDD §5 (`### Catálogo de Errores`) listan los códigos (`OIDC_STATE_INVALIDO`, `PDF_SIN_CAPA_TEXTO`, `LIMITE_DE_USO_EXCEDIDO`…) con su HTTP y la invariante de origen, extraídos de invariantes, endpoints y notas de seguridad; se excluyen las variables de entorno. Los mensajes es-MX quedan marcados «Por definir».
- **Brechas de preparación (`implementation-readiness.ts`):** dos chequeos deterministas nuevos. (a) Un `GET` que devuelve datos sin campo en su entidad destino, o un sub-recurso tipo informe/reporte sin columna donde persistirse (caso `informe-alcance`). (b) Una regla RBAC con `read` sobre un recurso que ningún `GET` expone (caso `clave_maestra`).
- **Pruebas:** nuevo `implementation-readiness.spec.ts`; el grafo de muestra de `system-spec-graph.spec.ts` incorpora su `GET /api/invoices`, que el RBAC ya exigía.

## [v2.2.5] — 2026-12-02

### Fixed — Alineación V2 de completitud de documentos (`Docs %`), «Más métricas» y modal de auditoría MDD

- **Completitud V2 en API (`completeness.util.ts`, `estimation.service.ts`, `estimation.types.ts`):** añadido `computeV2DocumentCompleteness` para proyectos con `Stage.systemSpecGraph` válido, preservando `verdict.components.completeness` como `overall` y puntuando únicamente los artefactos activos en V2 (`mddContent`, `brdContent`, `specContent`, `apiContractsContent`, `infraContent` y `tasksContent`) en lugar de penalizar columnas Markdown V1 vacías; omitido `computeCrossDocumentConsistency` V1 en V2 y añadido `mddQualitySource = "system_spec"`.
- **UI del taller alineada a V2 (`WorkshopMetricsColumnInner.tsx`, `WorkshopAuditModal.tsx`, `types.ts`, `workshopSemaphoreStatus.ts`):** en proyectos `isV2Compiled`, el acordeón **Más métricas** muestra los 6 artefactos V2 (`MDD (V2)`, `BRD`, `SPEC`, `Contratos`, `Infra`, `Tasks`) y el modal de auditoría muestra `Calidad MDD (45%, grafo V2)` en lugar de `regex`.
- **Pruebas unitarias:** añadida prueba de `computeV2DocumentCompleteness` en `apps/api/src/modules/ai-analysis/estimation/__tests__/completeness.util.spec.ts`.

## [v2.2.4] — 2026-12-02

### Fixed — Preservación de fences `json` en §4 y `gherkin` en §5 durante `repairPastedMarkdown`

- **Reparador de contratos (`packages/shared-types/src/repair-pasted-markdown.ts`):** `repairOrphanBracesInContratos` ahora rastrea `inFence` para no eliminar llaves `}` ni cierres ```` ``` ```` dentro de bloques `json` válidos antes de `**Response body:**`; `repairStackedCodeFences` verifica `openFenceLangBeforeCloseLine` antes de eliminar ```` ``` ```` previos a `**Response`, evitando corrupción en cascada de los bloques `json` de `§4` y `gherkin` de `§5` en MDDs compilados v2.
- **Pruebas de regresión:** añadidas en `repair-pasted-markdown.spec.ts` y `mdd-v2-compiled-persist.spec.ts`.

## [v2.2.3] — 2026-12-02

### Fixed — Paridad V2 del desglose del semáforo MDD y compilación de §1, §4 y auditoría forense §3/§6

- **Compilador MDD v2 (`packages/shared-types/src/system-spec/compilers/compile-spec-markdown.ts`):** `compileSystemSpecToMdd7Sections` ahora genera `### Mapa de contextos delimitados (DDD)` (desde `spec.services`) y `### Glosario de dominio` (desde `spec.entities`) en `§1 Contexto y Alcance`, y compila `### Contratos de Payload (Request / Response)` con `#### POST|PUT|PATCH /ruta`, `errorCodes` y bloques JSON de request/response en `§4 Contratos de API` (a partir de `requestSchema`/`responseSchema` o `targetEntity`, omitiendo campos `*_encrypted`/`password_hash`/secretos).
- **Auditoría forense en `high_security` (`mdd-graph-v2.ts`, `architect-structured-v2.md`):** añadida `ensureHighSecurityAuditFieldsInSpec` en `deterministicCompiler` para inyectar `ip_address` y `user_agent` en la entidad de auditoría (`AuditLog`/`audit_logs`) cuando aplica perfil `high_security`; actualizado `architect-structured-v2.md` para solicitar `requestSchema`/`responseSchema` en endpoints de mutación y columnas forenses de auditoría.
- **Desglose y hints del semáforo alineados a V2 (`estimation.service.ts`, `ai-analysis.controller.ts`):** añadidos `computeSystemSpecPrecisionBreakdown` y `getPrecisionBreakdownForProject` (usados por `GET`/`POST /estimation`) para evaluar cada sección directamente sobre `Stage.systemSpecGraph`, y en `calculateLiveMetrics` los `mddReadinessHints` usan las razones del gate V2 en lugar de falsos avisos regex V1 de payloads. En V1, `computePrecisionBreakdown` ahora informa en `sectionReasons.contexto` las subsecciones constitución faltantes.

## [v2.2.2] — 2026-12-02

### Added — Validación interactiva de patrones SSOT contradictorios e inyección SSOT en MDD v2

- **Resolución interactiva de conflictos SSOT (`packages/shared-types/src/mdd-governance-pattern-compat.ts`, `MddGovernancePatternCompatDialog.tsx`, `WorkshopView.tsx`):** ampliadas las reglas de contradicción (`Arquitectura Hexagonal` ↔ `Clean/Onion`, `Arquitectura Hexagonal` ↔ `Active Record`, `Monolito Modular` ↔ `Saga`, `Monolito Modular` ↔ `SOA`) y añadidas `detectGovernancePatternConflicts` y `applyGovernancePatternChoices`. Antes de generar el MDD o guardar patrones, el diálogo señala cada par contradictorio con selector de radio (marcando la opción recomendada) para que el usuario elija cuál conservar.
- **Patrones SSOT `[X]` y red de seguridad Outbox en MDD v2 (`ai-analysis.service.ts`, `mdd-graph-v2.ts`, `architect-structured-v2.md`, `domain-auditor-v2.md`):** `runMddPipelineStreamV2` inyecta los patrones activos en `clarifier`, `architect_structured` y `domain_auditor`; `ensureOutboxInSpecIfActive` garantiza la entidad `OutboxEvent` (`outbox_events`) y `ADR-OUTBOX` (transacción ACID + relay hacia BullMQ/broker) cuando `Outbox Pattern` está activo; prompts y `collectImplementationReadinessGaps` exigen bajada en ADRs/invariantes para patrones GoF/resiliencia (`Circuit Breaker`, `Chain of Responsibility`, `Observer / Pub-Sub`, `Facade`), módulos sensibles (`mcp-module`, `channel-config-module`) y consistencia de puertos §7 (`api`/`web` vs `PORT`/CORS/Dokploy).

### Fixed — Tipos `Decimal` en Prisma y trazabilidad BRD sin truncamientos

- **Compilador Prisma (`packages/shared-types/src/system-spec/compilers/compile-prisma-schema.ts`):** `mapFieldTypeToPrisma` ahora parsea tipos SQL parametrizados (`DECIMAL(12,6)`, `NUMERIC(10,2)`, `MONEY`, `SMALLINT`, `TIMESTAMP WITH TIME ZONE`, etc.) emitiendo `Decimal` con `@db.Decimal(p, s)` en PostgreSQL/MySQL en lugar de degradarlos a `String`. `collectImplementationReadinessGaps` además detecta campos monetarios/de costo declarados como `String` y placeholders numéricos sin concretar (p. ej. `"X tokens IA/mes"`).
- **Trazabilidad BRD→MDD sin cortes a mitad de palabra (`brd-mdd-pre-patch.util.ts`, `consistency.util.ts`):** `patchMddFromBrdTraceability` agrupa bajo `### Trazabilidad BRD` y usa `truncateAtWordBoundary` en lugar de generar encabezados `### BRD — <60 chars>` truncados a mitad de palabra.

## [v2.2.1] — 2026-12-02

### Added — Selector de nivel de razonamiento (`reasoningEffort`) y timeouts ampliados

- **Detección compartida (`packages/shared-types/src/reasoning-model.util.ts`):** `isReasoningCapableModel` y `normalizeReasoningEffort` (`none | minimal | low | medium | high`) para modelos con *thinking* (`gemini-2.5/3/4`, `o1/o3/o4`, `gpt-5`, `claude-3.7/4/5`, `deepseek-r1`, `qwq/qwen3`, `grok-3-mini/4`).
- **UI de Ajustes → Proveedores de IA (`ProviderConfigFormFields`, `user-provider-form.ts`, `ProviderInstanceModal`):** muestra el selector **Nivel de razonamiento (opcional)** cuando algún modelo configurado soporta razonamiento, persistiendo `extras.reasoningEffort`.
- **Inyección en runtime (`create-dbga-llm.ts`):** `buildChatOpenAI` envía `modelKwargs.reasoning.effort` para OpenRouter (y `reasoning_effort` para OpenAI).
- **Timeouts por defecto ampliados (`system-config.ts`):** `langgraph_mdd_v2_architect_budget_ms` subido a `900000` ms (`450s` primer intento) y `langgraph_llm_timeout_ms` a `300000` ms para tolerar modelos con razonamiento alto.

## [v2.2.0] — 2026-12-02

### Added — Configuración por agente MDD v2 y presupuestos dinámicos en Ajustes

- **Modelos por agente V2 en instancias de proveedor (`ProviderInstance`):** añadidos `clarifierChatModel` y `architectChatModel` en Prisma (`packages/database/migrations/20261202125000_provider_v2_agent_chat_models/`), `ProviderInstancesService`, `UserProvidersService` (`resolveClarifierRuntime`, `resolveArchitectRuntime`), `AIFactory` y `createMddV2NodeLlms`.
- **UI de Ajustes → Proveedores de IA:** añadidos campos opcionales **Modelo clarificador MDD v2** y **Modelo arquitecto MDD v2** en `ProviderConfigFormFields` / `ProviderInstanceModal`, badges de overrides en `ProviderInstanceCard` y visibilidad en el popover `ChatProviderInfoButton` del chat.
- **Presupuestos y topes `max_tokens` MDD v2 en Ajustes → Sistema (`AppConfig`):** añadidas las llaves `langgraph_llm_timeout_ms`, `langgraph_mdd_v2_clarifier_budget_ms`, `langgraph_mdd_v2_architect_budget_ms` (default subido a `600000` ms / `300s` primer intento), `langgraph_mdd_v2_auditor_budget_ms`, `langgraph_mdd_v2_clarifier_max_tokens` (subido de `4096` a `8192`), `langgraph_mdd_v2_architect_max_tokens` y `langgraph_mdd_v2_auditor_max_tokens` en `packages/shared-types/src/system-config.ts`, conectadas en `mdd-llm-timeout.util.ts` y `create-dbga-llm.ts`.

### Changed — Limpieza UX/UI de flujos V1 en proyectos V2

- En proyectos V2 compilados (`specEngineVersion === "V2" && !isLegacyProject`), se ocultan los botones V1 de **Re-aplicar formato** y **Regenerar §5 (pipeline)** en `WorkshopMddPanel`, las acciones **Regenerar §N** / formato en `WorkshopAuditModal` y el bloque de conformidad V1 (`Opinión IA adicional`, `Modelo §3`, `Regenerar Blueprint (gaps §3)`) en `WorkshopMetricsColumnInner`.
- Etiquetadas explícitamente con `(V1)` las llaves V1/legacy en `system-config.ts` (`agent_evaluator_legacy`, `mdd_proposed_component_diagram`, `debug_mdd_section3`) y `highComplexityChatModel` en el modal y popover de proveedor.

### Fixed — Alineación de Semáforo V2 entre `StageSemaphoreSyncService` y `EstimationService`

- `buildSemaphoreInputsFromLoaded` (`semaphore-inputs.factory.ts`) ahora evalúa `stage.systemSpecGraph` directamente con `evaluateSystemSpecSemaphore(spec, { profile, source, hasTasks })` y un `inputsHash` determinista basado en `{ systemSpecGraph, profile, hasTasks }`.
- `StageSemaphoreSyncService.syncFromPersisted` delega siempre en `buildSemaphoreInputs` y `EstimationService.calculateLiveMetricsForProject` selecciona `systemSpecGraph`, eliminando falsos `persistedStale: true` y `derivativesState: "none"` en proyectos V2.

## [v2.1.2] — 2026-12-01

### Fixed — Evitar truncamiento (`length`) en `SpecMigrationAutoGraph` para proyectos grandes

- `SpecMigrationService.runFullSpecFromMdd` ahora usa el presupuesto de salida del arquitecto V2 (`resolveMddV2NodeMaxTokens("architect")` = `65,536` tokens en lugar del tope de lift parcial de `16,384`) e instruye JSON minificado y descripciones breves.
- Si un MDD muy grande o un proveedor con techo menor aun así trunca la llamada monolítica (`transport` / `invalid`), activa automáticamente un **fallback en 2 fases (`runTwoPhaseAutoGraph`)**: Fase A (`SpecMigrationAutoPag`) extrae únicamente `ProjectArchitectureGraph` y Fase B (`runLift`) completa `scope`, `screens`, `invariants`, `security` e `infra`.
- Prueba unitaria añadida en `spec-migration.service.spec.ts`.

## [v2.1.1] — 2026-12-01

### Changed — Migración automática V1 → V2 para proyectos incompletos y sin grafo (PAG)

- **Proyectos sin MDD (solo DBGA, Benchmark y/o BRD):** `NO_MDD` deja de ser un bloqueo en `evaluateMigrationBlockers`; `SpecEngineMigrationService.runJob` realiza un **cambio directo al motor V2 (0 tokens, sin llamadas LLM)** conservando todos los documentos previos intactos.
- **Proyectos con MDD pero sin grafo (`PAG` faltante o inválido):** `PAG_MISSING` deja de ser bloqueo; `SpecMigrationService.buildSpec` ejecuta automáticamente `runFullSpecFromMdd` para sintetizar el `SystemSpecGraph` completo (y su `architectureGraph` derivado) desde el MDD/BRD + ADRs durante la migración.
- **UI (`BulkMigrateEngineDialog`):** cada proyecto elegible muestra su estrategia automática (`Cambio directo · 0 tok`, `Auto-genera grafo` o `Lift asistido`). Solo quedan bloqueados proyectos `LEGACY`, archivados, ya en `V2` o con una migración activa.

## [v2.1.0] — 2026-12-01

### Added — Migración automática V1 → V2 desde la UI (uno a uno o en bloque)

- Nuevo endpoint `POST /projects/spec-engine/migrate-bulk` (`SpecEngineMigrationService.startBulk`) con contratos Zod (`startBulkSpecEngineMigrationBodySchema` / `bulkSpecEngineMigrationResultSchema`): soporta vista previa sin LLM (`dryRun: true`), lista explícita de proyectos (`projectIds`) o migración en bloque de todos los proyectos `V1` elegibles, con aislamiento de fallos por proyecto, candado `SpecEngineMigration_project_active_key` y snapshots de rollback.
- Nuevo modal `BulkMigrateEngineDialog` accesible desde el botón **«Migrar a V2 (N)»** en `DashboardPanelHeader`: vista previa automática, selección con checkboxes (uno, varios o todos), selector de modo (`in-place` / `clone`) y monitoreo de progreso en vivo por proyecto.
- Pruebas unitarias en `spec-engine-migration.service.spec.ts`.

### Added — Comandos de verificación automatizables por tarea (`verificationCommands`)

- Nuevo utilitario determinista `packages/shared-types/src/task-verification.util.ts` (`deriveTaskVerificationCommands`, `enrichTasksJsonWithVerificationCommands`): deriva comandos mecánicos por tarea (`npx prisma validate`, `typecheck`, tests focalizados y smoke checks `curl` desde los endpoints del grafo) preservando los comandos explícitos de la tarea.
- Integrado en el handoff `minimal-executable` (`minimal-handoff.util.ts` al exportar `tasks.json`) y en la herramienta MCP `get_task_context` (`packages/mcp-server/src/tools/system-spec.tools.ts`).

### Added — Feedback bidireccional Agent-to-Spec v2 en MCP (`propose_spec_delta`)

- Nuevo contrato tipado `specDeltaProposalSchema` + `buildDocumentationGapPayloadFromSpecDelta` (`packages/shared-types/src/system-spec/spec-delta.ts`).
- Nueva herramienta MCP `propose_spec_delta` en `system-spec.tools.ts`: permite a los agentes en Cursor/IDE proponer deltas estructurados o reportar bloqueos contra `SystemSpecGraph` enviándolos a la cola HITL de Workshop (`DocumentationGap`) con validación referencial previa.

### Added — Validación automatizada de migración SQL en PostgreSQL real

- Nuevo script `packages/database/scripts/verify-spec-engine-migration.sh`: verifica en una base de datos temporal aislada `prisma migrate deploy` (54 migraciones), idempotencia de `20261130120000_spec_engine_migration` y `safe-schema-sync.sql`, enforcement del índice único parcial `SpecEngineMigration_project_active_key` (`23505`) y recuperación tras `prisma db push`.
- Eliminado directorio vacío huérfano `packages/database/migrations/20260327120000_ensure_pg_enums_idempotent/` que provocaba error `P3015` en `prisma migrate deploy`.

### Architecture — Desacople Fase 5 (Oleadas 5A–5D) para retiro seguro de fontanería v1

- **Oleada 5A:** `formatDocumentMarkdown` incorpora `skipV1Repairers` / `specEngineVersion: "V2"` para omitir por completo `repairPastedMarkdown`, `repairCollapsedSql` y heurísticas v1 sobre documentos compilados.
- **Oleada 5B:** `mdd-graph.ts` (v1) marcado `@deprecated` (confirmado único consumidor runtime en `ai-analysis.service.ts`).
- **Oleada 5C:** extraído `packages/shared-types/src/mermaid-ui-core.ts` (subpath `@theforge/shared-types/mermaid-ui-core`) y migrado `ExcalidrawDiagramBlock.tsx` para no arrastrar las ~2,900 líneas de heurísticas v1 de `mermaid.ts`.
- **Oleada 5D:** `ProjectDeliverableGateService.assertDeliverablesMddGate` evalúa proyectos `V2` directamente sobre `SystemSpecGraph` (`validateSystemSpecGraph` + `evaluateSystemSpecSemaphore`), eliminando la dependencia de `ConformanceService` en `V2`.
- Auditoría y hoja de ruta en `docs/v2/FASE-5-RETIRO-V1-AUDITORIA.md`.

### Fixed — Un MDD V2 de backend Python ya no recibe un AGENTS.md con comandos de Node

- `detectCommands` siempre devolvía `pnpm install/dev/test/typecheck`, aun en GhostDoc (Python 3 + FastAPI + React/Vite), y el agente implementador recibía instrucciones contradictorias con el MDD. Ahora, si el stack declara Python/FastAPI/Django/Flask, el backend usa `pip`/`uvicorn`/`pytest`/`ruff` y, si hay React/Vite, se agrega una línea aparte «Comandos (frontend)» con el gestor Node. Stacks Node no cambian.
- Los comandos Python son convenciones (`uvicorn <paquete>.main:app`, `pip install -e ".[dev]"`), no se verifican contra un repo real: el agente debe ajustarlos al layout que cree.
- Specs nuevos en `minimal-handoff.util.spec.ts`.

### Added — Huecos deterministas que el agente implementador tendría que inventar (versiones, rol de BD, eventos)

- Nuevo `collectImplementationReadinessGaps` (shared-types), sin LLM y sin tocar el puntaje del semáforo: avisa de (1) versiones del stack «por fijar/por definir/latest» o motor de BD sin declarar, (2) restricción append-only/«solo INSERT y SELECT» sin ninguna variable de entorno que nombre el rol de servicio o de archivado, (3) arquitectura orientada a eventos sin ningún ADR `evento-*`.
- El nodo `domain_auditor` del MDD V2 los agrega a `auditorGaps` siempre, también cuando el auditor LLM falla o agota presupuesto.
- `architect-structured-v2.md` ahora exige versiones concretas, roles de BD como `infra.envVars` (+ GRANT en ADR) y eventos como ADR `evento-<nombre>`. Esto solo afecta a MDD generados desde ahora; los existentes (GhostDoc) hay que regenerarlos. Las detecciones son heurísticas por texto.

### Fixed — El ZIP plano de documentos de V2 ya no incluye `blueprint.md` obsoleto

- El blueprint está oculto en el taller V2 pero el ZIP de documentos lo exportaba tal cual, aun cuando contradecía al MDD vigente (OCR, Facade, BFF). Con `specEngineVersion: "V2"` se omite.

### Changed — Los paneles compilados V2 explican cómo llevar los archivos al repo

- «Contratos», «Infra (compilada)» y «AGENTS.md» no tienen botón de generar; ahora indican que se usa «Llevar al repo» o el botón de descarga del encabezado.

### Fixed — El botón de descarga del taller entregaba el ZIP plano de `.md` en proyectos V2

- `downloadWorkshopProjectZip` solo pedía el handoff al API si `hasAgentGovernance` era verdadero, pero en V2 la pestaña AGENTS.md es compilada y de solo lectura: nada genera `agentGovernanceContent`. Resultado: el header descargaba `*-documentos.zip` (8 `.md`) sin `schema.sql`, `openapi.yaml`, `AGENTS.md`, `.env.example` ni tareas, y el agente implementador trabajaba sin contratos.
- Ahora, con `specEngineVersion === "V2"`, descarga siempre el handoff `minimal-executable` (no depende de la gobernanza). Si el API falla (p. ej. bloqueo del análisis SDD) muestra el error en vez de degradar en silencio al ZIP plano. V1 conserva el comportamiento anterior.
- Spec nuevo `resolveWorkshopZipStrategy.spec.ts` (la decisión de qué ZIP bajar está en `resolveWorkshopZipStrategy`). No se probó la descarga real en el navegador.

### Fixed — Un MDD V2 sin la frase de cabecera ya no recibe las reparaciones de V1

- `isCompiledSystemSpecMdd` solo buscaba «Generado determinísticamente desde SystemSpecGraph», línea que se pierde al reescribir el preámbulo (gobernanza, chat, regenerar sección). Sin ella el MDD V2 caía en V1 y recibía tablas stub (`bullmq`, `dokploy`, `jwt`, `stripe`), endpoints «coherence auto» y tablas «journey core». Ahora también reconoce «compilado determinísticamente desde SystemSpecGraph», marca que conservan los contratos Prisma/SQL.
- `STACK_TECH_NAMES` incorpora tecnologías de «Dependencias Fijadas» (`bullmq`, `dokploy`, `jwt`, `stripe`, `argon2`, `otplib`, proveedores de email/IA, etc.).
- Specs nuevos. Los proyectos ya contaminados se limpian con «Regenerar sección 3/4» (recompila desde el grafo).

### Fixed — El formateo de persistencia borraba la `}` final del último modelo Prisma

- `repairStackedCodeFences` (shared-types) reemplazaba `\n}\n```\n` por un cierre de fence sin llave salvo que la línea previa pareciera JSON. En un fence ```prisma el último modelo (`@@map("audit_logs")` + `}`) perdía su llave y el schema quedaba inválido. Ahora solo actúa en fences sin lenguaje o ```json.
- Spec nuevo en `repair-pasted-markdown.spec.ts`.
- Causa del 88 % en MDD V2 contaminado (diagnóstico, sin cambio): los stubs `CREATE TABLE` disparan `mermaidParityGap` (−8: el ER lista tablas que ningún `CREATE TABLE` declara) y falta manifiesto JSON de infra (−4). Desaparece al no inyectar los stubs.

### Fixed — El ER del MDD V2 usa los mismos nombres de tabla que el SQL

- `compileSystemSpecToMermaidEr` derivaba el id de entidad del nombre lógico en mayúsculas (`SESION_OIDCLOCAL`, `DOCUMENTO`), distinto de la tabla del DDL (`sesiones_oidc_local`, `documentos`). Ahora usa `resolvePagTableName`, igual que `compile-sql-ddl`. Spec actualizado y uno nuevo.
- Las relaciones del ER salen de `foreign_key` del grafo, igual que `REFERENCES` del SQL: si el grafo no declara FK, el ER no dibuja relaciones (es el caso de GhostDoc, por ADR-006 sin FK desde `registro_uso`).

### Fixed — Tecnologías del stack (python, react, vite) ya no se tratan como entidades de dominio

- `suggestEntitiesFromProse` tomaba como entidad cualquier bullet de una palabra del BRD/DBGA/MDD, así que listas de stack generaban filas en la matriz CRUD, endpoints «journey core» `/api/v1/python|react|vite` y pantallas `PythonPage`/`ReactPage`/`VitePage`. Ahora descarta nombres de tecnología (`isStackTechName`, singular y plural).
- Spec nuevo `domain-inventory.util.spec.ts`. Los proyectos ya generados conservan las filas espurias hasta regenerar el inventario/MDD.

### Fixed — «Regenerar sección N» en proyectos V2 ya no usa el arquitecto LLM de V1

- `runMddRegenerateSectionStream` no tenía rama V2: en un proyecto V2 regenerar §1–§7 ejecutaba los agentes LLM de V1, cuyo texto no actualiza el `SystemSpecGraph` (SSOT) y dejaba MDD y derivados (OpenAPI, schema, SPEC) desalineados. Ahora, en V2, la sección se **recompila desde el grafo persistido de la etapa** (`regenerateMddSectionFromGraph`) y se reemplaza solo esa sección, conservando el resto del MDD actual (ediciones manuales incluidas). No consume tokens y repara de paso un §N corrupto o contaminado. Sin grafo guardado, devuelve un mensaje que remite a «Regenerar MDD».
- Se mantiene la ruta anterior para el sync aguas arriba (`upstreamContext`: cambios de DBGA/BRD), porque recompilar desde un grafo sin cambios los ignoraría en silencio.
- Comportamiento a tener en cuenta: en V2 «Regenerar §N» ya no re-pregunta al LLM; para cambiar el **contenido** del modelo hay que regenerar el MDD completo (nuevo grafo) o editar el grafo.
- Spec nuevo `mdd-v2-section-regen.util.spec.ts` (§1–§7, §3 corrupta con edición manual en otra sección). No se probó el stream completo contra BD/UI.

### Fixed — El formateo de persistencia corrompía el SQL de §3 (columnas perdidas y restos de comentarios)

- `repairCollapsedSqlInsideFences` (shared-types) colapsaba el cuerpo de **todo** bloque ```sql a una línea y lo re-expandía, porque `lineLooksCollapsedSql` es verdadero para cualquier texto de más de 100 caracteres. Al perder los saltos de línea, la heurística que quita comentarios `--` se comía columnas (p. ej. `dek_envuelta BYTEA,` desaparecía y un `CHECK` posterior la referenciaba) y dejaba restos de comentarios con `;` pegados al DDL (`nunca texto libre id_correlacion …`, `MB CONSTRAINT …`). Ahora un bloque multilínea con líneas cortas se conserva tal cual (`isWellFormedMultilineSql`); solo se repara SQL realmente colapsado.
- Afectaba a «Regenerar sección 3» (que en V2 corre la ruta del Arquitecto LLM de V1) y a cualquier MDD con comentarios SQL.
- Specs: `repair-collapsed-sql.spec.ts` (shared-types) y `mdd-sql-comments-persist.spec.ts` (api, a través de `prepareMddMarkdownForPersist` y `applyPreDeliveryGateFixes`).
- Aparte (no incluido): «Regenerar sección 3» en V2 no tiene rama propia y no actualiza el `SystemSpecGraph`.

### Fixed — Semáforo/Auditoría SDD en V2 comparaba el MDD contra restos de V1

- En proyectos V2 el semáforo quedaba en «Advertencia» y la Auditoría SDD mostraba decenas de brechas (`[Blueprint] Entidad… no está reflejada en el Blueprint`, `API: N sin documentar · M extra`, «Conformidad MDD↔derivados incompleta») al comparar el MDD compilado contra Blueprint/API/Flujos/Infra de prosa de V1 persistidos de antes, que V2 ya no genera. Ahora `ProjectDeliverableSource` lleva `specEngineVersion` y, en V2, `collectConformanceGaps` solo conserva el cierre humano del BRD, `buildConformanceSummary` es conforme, `collectFullCrossArtifactGaps` no espera «derivados pendientes» y la auditoría unificada (`ProjectConformanceService`) trata la conformidad de V1 como cumplida. V1 no cambia.
- Spec nuevo `conformance-gaps-v2.spec.ts` (con control V1: el mismo caso sí reporta brechas).
- Limitación conocida: el semáforo ya guardado en la etapa se recalcula en la siguiente sincronización; no se verificó en la UI real. El flujo `converge` (`sdd-integration.service.ts`) conserva su propia comprobación de V1.

### Fixed — MDD v2: §3/§4 contaminadas con stubs de V1 y §1/§5 con formato roto

- **Stubs de V1 sobre un MDD v2:** el inventario de dominio, las filas «journey core», la reparación de UAT y los endpoints «coherence auto» (`reconcileDomainInventoryIntoMdd`, `reconcileMddSsotBeforeDeliveryGate`, `repairMddCoherenceSection4Gaps`) se aplicaban también al MDD compilado desde `SystemSpecGraph`. Resultado real: tablas `python`/`react`/`vite` como único DDL de §3 y 8 filas `GET /api/v1/python|react|…` con `Bearer` en §4. Ahora esas tres reparaciones, y `applyDeterministicCrossConsistencyFixes`, se omiten cuando el documento lleva la marca «Generado determinísticamente desde SystemSpecGraph» (`isCompiledSystemSpecMdd`). El parche de trazabilidad BRD sigue aplicando.
- **§1 aplanada:** `stripContextPlaceholderDashes` usaba `\s*` en `### Título - texto` y cruzaba saltos de línea, convirtiendo `### In-Scope` + su lista en viñetas; ahora solo actúa en la misma línea.
- **Heading de invariantes partido:** `splitHeadingTitleFromInlineProse` cortaba `#### inv_x: El fin de sesión…` en el primer «El/La/Los…» y dejaba `#### inv_x:` vacío. Ahora no toca headings con forma `id: Título`.
- Spec nuevo `mdd-v2-compiled-persist.spec.ts` (pipeline de persistencia sobre un MDD v2 compilado) y casos en `repair-glued-headings.spec.ts`.
- Limitación conocida: no se verificó en el worker; en el MDD ya persistido del proyecto la regeneración lo reemplaza. Pendiente aparte: puertos de BD publicados en §7 y el catálogo de errores RFC 9457 que el scope promete.

### Fixed — MDD v2 fallaba siempre el gate por el heading de §5

- El compilador determinista (`compileSystemSpecToMdd7Sections`) emitía `## 5. Lógica de Negocio y Pantallas`, pero el gate de persistencia/entrega (`validateMddStructure`) exige `## 5. Lógica y Edge Cases`. Resultado en el worker real: `gate FAIL … Secciones obligatorias faltantes: 5. Lógica y Edge Cases` en cada corrida, aunque el Arquitecto y el Auditor terminaran bien, y BullMQ reintentaba el pipeline entero. Ahora el compilador emite el heading canónico (las invariantes y las pantallas siguen como `###` dentro de §5). El cambio previo de tolerancia a «Logica» sin tilde no atacaba esta causa.
- Verificado con un spec compilado pasado por `validateMddStructure` (sin secciones faltantes); no se probó aún en el worker.

### Fixed — Arquitecto v2 fallaba por `infra.services[].image` con espacios

- En el worker real, el Arquitecto generaba imágenes como `postgres 16` o `postgres:16 (alpine)`; la validación zod las rechazaba y la reparación LLM (que regenera el grafo completo, ~35k tokens) disponía de solo ~22 s del presupuesto de 150 s del primer intento, así que el nodo fallaba por deadline y el job reintentaba el pipeline entero. Ahora `normalizeSystemSpecDraft` repara la imagen de forma determinista (`normalizeInfraImage`: quita comillas/backticks/paréntesis, une `nombre versión` en `nombre:versión`) y lo registra con `onDiscard`. Si no hay arreglo seguro, se deja intacta y zod reporta. Los valores reales que emitió el modelo no se vieron en los logs (truncados); las formas cubiertas son las habituales.
- Limitación conocida: el primer intento sigue limitado a la mitad de `LANGGRAPH_MDD_V2_ARCHITECT_BUDGET_MS` (300 s); un Arquitecto que tarda ~128 s con otro error de esquema seguiría sin espacio para reparar.

### Fixed — Gate del MDD rechazaba §5 sin tilde o con tilde descompuesta

- `validateMddStructure` exigía `Lógica` con tilde literal, mientras el extractor de §5 y el gate de entrega aceptan `Logica`. Un encabezado `## 5. Logica y Edge Cases` (o con «ó» descompuesta) se extraía bien pero el gate lo daba por faltante, y el job MDD fallaba y reintentaba el pipeline completo. Ahora el patrón acepta ambas formas y la validación normaliza a NFC. Hipótesis de causa a partir de los logs de producción; no se verificó con el borrador real del job.

### Fixed — ADRs y generación de Tasks en proyectos V2

- **Tasks en V2 quedaba bloqueado:** el preflight estricto exigía un Blueprint (V2 no lo genera) y `api-contracts` persistidos, y `ensureTasksUpstreamArtifacts` generaba con LLM los `api-contracts` y `logic-flows` de V1. Ahora, en V2, el preflight no exige Blueprint, Tasks recibe el OpenAPI compilado del `SystemSpecGraph` como contrato de API y no se generan documentos de V1. V1 queda igual.
- **ADRs en V2:** el panel leía solo de `agentGovernanceContent`, que V2 no escribe, y quedaba vacío. `GET /ai-analysis/mdd/adrs` ahora une los ADRs de gobernanza con los de `SystemSpecGraph.adrs` de la etapa primaria (sin duplicar por título).
- Limitación conocida: el chequeo de «cascada lista» de la cascada (`deliverables-cascade.service.ts`) sigue evaluando la precisión documental con `apiContractsContent`/`logicFlowsContent` persistidos; no se verificó en ejecución real.

### Added — Etiqueta «Opcional» en el menú de proyectos V2

- En proyectos V2 (no LEGACY) los documentos que son vistas comerciales bajo demanda —Casos y H.U., Design System y AEM— muestran la etiqueta «Opcional» en la barra lateral, para distinguirlos de los obligatorios (Paso 0, BRD, MDD) y de los compilados. V1 y LEGACY no cambian.

### Fixed — «Generar todos los documentos» en proyectos V2

- La cascada de entregables, el cálculo de «cascada lista» de la web y la puerta de prerrequisitos por documento ignoraban `specEngineVersion` y usaban las oleadas de V1: un proyecto V2 generaba Blueprint, Arquitectura, Flujos, API e Infra en prosa (ocultos o sustituidos por los compilados), gastando tokens, y la web esperaba entregables que V2 nunca produce. Ahora V2 solo genera `tasks` (y `mdd_canonical` en HIGH); generar «Tasks» en V2 ya no exige los entregables de V1. V1 queda igual.

### Fixed — Diálogo «Migrar a motor V2»

- El botón quedaba deshabilitado sin explicación: exigía teclear el nombre exacto del proyecto también en «Clonar como V2» y no decía qué escribir. Ahora «Clonar como V2» (no toca el original) no pide confirmación por nombre; «Migrar en sitio» indica el nombre exacto y avisa cuando no coincide.

### Added — Migración de motor V1 → V2 («lift asistido»)

- **Contratos zod (`packages/shared-types/src/spec-engine-migration.ts`):** `specEngineMigrationPreviewSchema`, `startSpecEngineMigrationBodySchema` (`confirm: true`, `mode: in-place | clone`), `rollbackSpecEngineMigrationBodySchema` y `specEngineMigrationStatusSchema`.
- **Siembra determinista y merge congelado (`packages/shared-types/src/system-spec/`):** `pagToSeedSpec` (siembra del `SystemSpecGraph` desde el PAG, lossless frente a `systemSpecGraphToPag`), `mergeLockedSpec` (entidades, endpoints, services y stack congelados; descarta referencias huérfanas y las reporta) y `specLiftSchema`.
- **`SpecMigrationService` (`ai-analysis/spec-migration/`, exportado por `AiAnalysisModule`):** `buildSpec({ projectId, stageId, signal? })` construye un `SystemSpecGraph` validado, el MDD §1–§7 y el SPEC.md compilados, `warnings` y `tokenUsage`, sin escribir en BD (solo `TokenUsage` y trazas con capability `spec-migration`). Sin PAG válido lanza `SpecMigrationBlockedError("PAG_MISSING")` (nunca degrada a lift 100 % LLM). Hace UNA llamada estructurada (`specLiftSchema`, prompt `prompts/v2/spec-lift-v2.md`, temperatura 0.2, 1 reparación, presupuesto `LANGGRAPH_SPEC_MIGRATION_LIFT_BUDGET_MS`, default 240 s), `mergeLockedSpec`, `validateSystemSpecGraph` (`SpecMigrationInvalidError`) y un auditor de dominio informativo opcional. El aborto corta con `AbortError` sin reintento.
- **`SpecEngineMigrationService` (`apps/api/src/modules/projects/`):** `preview` (sin LLM: elegibilidad, bloqueos, avisos, documentos ocultos/obsoletos, estimación de tokens), `start` (modos `in-place` y `clone`; LEGACY/ya V2 → 422, archivado → 409, segunda migración activa → 409 con la migración en curso), `runJob` por fases (snapshot → `buildSpec` por etapa con MDD → validación → persistencia en una `$transaction` con CAS sobre `Project.specEngineVersion` y `Stage.updatedAt` → semáforo y estimación tras commit), `cancel` entre fases, `rollback` de los snapshots por etapa (409 si hubo ediciones posteriores salvo `force`; `clone` no se revierte) y retención de las 3 últimas migraciones.
- **Persistencia (`20261130120000_spec_engine_migration`, replicada idempotente en `safe-schema-sync.sql`):** modelos `SpecEngineMigration` y `SpecEngineMigrationStageSnapshot`, enum `SpecEngineMigrationStatus` e índice único parcial (un solo `PENDING`/`RUNNING` por proyecto).
- **Cola y guard de generación:** jobs exclusivos `spec-engine-migrate` y `spec-engine-rollback` (`deliverables-queue.service.ts`, un solo intento, jobId determinista por proyecto y migración); `evaluateGenerationGate` los trata como exclusivos (`project-generation-guard.ts`).
- **Candado de escritura:** `SpecEngineMigrationGuard.assertNotMigrating` (409) en PATCH proyecto/etapa, restauración de snapshots, generate-deliverables(-delta), repair-sdd-gaps y streams/jobs MDD; `ProjectGenerationGuardService.assertCanEnqueue` consulta también la fila `PENDING`/`RUNNING` en BD (cubre réplicas).
- **API:** `GET /projects/:id/spec-engine/migration-preview` y `GET …/migrations[/:migrationId]` (`read`), `POST …/migrate` (202) y `POST …/migrations/:migrationId/cancel` (`spend`), `POST …/rollback` (202, `manage`); `GET /projects/:id` expone `activeSpecEngineMigration { id, status, phase }`.
- **UI web:** cliente `utils/specEngineMigrationApi.ts` y hooks `useMigrationPreview`, `useSpecEngineMigrationRun`, `useMigrationWatcher`; `MigrateEngineDialog` con vista previa, modo «Migrar en sitio» o «Clonar como V2», confirmación escribiendo el nombre, progreso por fase, cancelar, avisos, «Volver a V1» (con `force` si hubo ediciones posteriores) y «Abrir proyecto V2» en clone. Entradas: sección «Motor del proyecto» en Configuración del proyecto (solo V1 no LEGACY) y banner descartable en el taller V1. Con una migración activa el taller muestra un overlay de bloqueo y un watcher lo libera sin recargar.
- **MCP:** tool de solo lectura `get_spec_engine_migration_preview { projectId }`; aplicar y revertir la migración no se exponen por MCP.
- **Deuda conocida:** el candado de migración no cubre todos los endpoints de escritura (solo los listados arriba); en modo `clone`, si el job falla después de crear la copia, esta no se elimina (solo se limpia si falla el arranque); la migración SQL `20261130120000` no se ha verificado contra un Postgres real; el índice único parcial no está modelado en Prisma (posible drift, ver Fixed).

### Added — Compilados V2 de solo lectura

- **API:** `GET /projects/:id/spec-engine/compiled` (`@ProjectScoped("read")`): compila el `systemSpecGraph` de la etapa primaria con `compileSystemSpecBundle` y devuelve `SpecEngineCompiledResponse` (OpenAPI, contrato de datos, `AGENTS.md`, `.env.example`, `docker-compose.yml`, SPEC y MDD, más `hash` sha256 determinista). 404 si no hay proyecto/etapa; 422 `NOT_V2` y 422 `NO_SYSTEM_SPEC_GRAPH`. Servicio `SpecEngineCompiledService`.
- **Web:** los paneles «Contratos» (openapi.yaml + schema.prisma/sql), «Infra (compilada)» (.env.example + docker-compose.yml) y «AGENTS.md» muestran el documento compilado con copiar/descargar, estados de carga/error/vacío y el aviso «Documento compilado, solo lectura»; se oculta el toggle de edición (`useCompiledSpec`, `V2CompiledDocPanel`, `compiledSpecDocs.ts`). Los paneles V1 no cambian.

### Added — The Forge v2 (`SpecEngineVersion`)

- **Coexistencia nativa `V1` / `V2` por proyecto (`20261129120000_spec_engine_v2`):**
  - Enum `SpecEngineVersion` (`V1`, `V2`) en `Project` (`@default(V1)` en Prisma; `resolveDefaultSpecEngineVersion` asigna `"V2"` por defecto a proyectos `NEW` y `DESIGN_FIRST` y `"V1"` a `LEGACY`) y columna `Stage.systemSpecGraph Json?` (`packages/database/schema.prisma`, `packages/shared-types/src/project.ts`).
  - Selector de versión de motor en `CreateProjectWizardDialog.tsx`, badge `v2`/`v1` en `ProjectFolderTile.tsx` y `WorkshopHeaderBar.tsx`/`WorkshopView.tsx`, y filtrado de navegación/pestañas en `complexityTabs.ts`, `workshopDocNav.ts` y `DashboardSidebar.tsx`.
- **`SystemSpecGraph` y compiladores deterministas (`packages/shared-types/src/system-spec/`):**
  - Esquema Zod `systemSpecGraphSchema` + `validateSystemSpecGraph`.
  - Compiladores deterministas adaptativos al ORM (`compileDataContract`: `schema.prisma` para Prisma y `schema.sql` PostgreSQL DDL para Drizzle/TypeORM/otros), OpenAPI 3.1 (`compileSystemSpecToOpenApi`), Mermaid ER (`compileSystemSpecToMermaidEr`), `SPEC.md` y MDD compatible §1–§7 (`compileSystemSpecToSpecMd`, `compileSystemSpecToMdd7Sections`), `.env.example`/`docker-compose.yml` (`compile-infra-files.ts`), `AGENTS.md` compacto ≤ 60 líneas (`compile-agents-md.ts`) y `compileSystemSpecBundle`.
- **Pipeline LangGraph de 4 nodos `mdd-graph-v2` (`apps/api/src/modules/ai-analysis/`):**
  - `graph/mdd-graph-v2.ts` (`clarifier` → `architect_structured` → `deterministic_compiler` → `domain_auditor`) y prompts compactos en `prompts/v2/`, enrutado nativo desde `ai-analysis.service.ts` y soporte `--engine=v1|v2|both` en `mdd-eval`.
- **Semáforo y drivers de costo v2:** `evaluateSystemSpecSemaphore` (`packages/shared-types/src/semaphore/evaluate-system-spec.ts`) y `countCostDriversFromSystemSpec` (`packages/business-rules/src/cost-drivers.ts`) integrados en `StageSemaphoreSyncService` y `ProjectEstimationRecalcService`.
- **Cascada v2, vista comercial unificada y handoff híbrido:**
  - `DELIVERABLE_WAVES_V2_BY_COMPLEXITY`, `V2_COMMERCIAL_HUMAN_VIEWS` (`brd`, vista unificada `use_cases_user_stories` vía `compileUnifiedUseCasesAndStoriesMarkdown`, `ux_ui_guide`, `aem`) en `packages/shared-types/src/deliverables-matrix.ts`.
  - Perfil `HandoffProfileEnum` (`minimal-executable` vs `legacy-full`) en `GET /projects/:id/export/repo-handoff?profile=` (`minimal-handoff.util.ts`) y selector en `LlevarAlRepoWizardDialog.tsx`.
- **MCP *just-in-time* (`packages/mcp-server/src/tools/system-spec.tools.ts`):** herramientas `get_entity_contract`, `get_endpoint_contract` y `get_task_context`, más soporte de `specEngineVersion` en `create_project`.
- **Documentación v2 y reorganización de `docs/`:**
  - Nueva suite en `docs/v2/` (`README.md`, `ARQUITECTURA-V2.md`, `ENTREGABLES-Y-HANDOFF-V2.md`, `GUIA-USO-V2.md`), actualización de `docs/README.md`, `docs/THEFORGE-DOC-CONSUMPTION-GUIDE.md` y todo `docs/notebooklm/` (sincronizado en NotebookLM «The Forge - by Kreo»).
  - Archivo histórico de documentación obsoleta v1 en `docs/historia/v1/`.

### Removed

- Eliminado `apps/api/src/modules/ai-analysis/nodes/mdd-llm-formatter.node.ts` (reemplazado por compilación determinista en v2).

### Fixed

- **Candado huérfano:** una migración `RUNNING` cuyo proceso moría o cuyo job se estancaba dejaba 409 indefinido en toda escritura. Ahora los eventos `failed`/`stalled` de la cola la pasan a `FAILED`, el job late (`SpecEngineMigration.heartbeatAt`) y un reaper al consultar la migración activa libera las filas sin latido (> `SPEC_ENGINE_MIGRATION_STALE_MINUTES`, default 15 min). Columna nueva idempotente en la migración `20261130120000` y `safe-schema-sync.sql`.
- **Rollback seguro tras migrar:** `SUCCEEDED` se marca al terminar el post-proceso (fase `post-process` con el candado activo), así el `updatedAt` final de cada etapa queda capturado y una edición en esa ventana ya no se absorbe; sin `stageUpdatedAtAfter` el rollback responde 409 explícito (antes el CAS se eliminaba); un solo rollback por migración (jobId determinista, 409 si ya hay uno encolado/activo).
- **Snapshot y errores:** el snapshot incluye `Stage.shortTermContext` (nueva columna idempotente) y el rollback lo restaura; `SpecEngineMigration.error` guarda un mensaje saneado (sin URLs/claves, ≤ 300) con el detalle solo en logs; los snapshots de migraciones `FAILED`/`CANCELLED` se borran.
- **Índice único parcial:** `docker/entrypoint-full.sh` reaplica `SpecEngineMigration_project_active_key` tras `prisma db push --accept-data-loss` (que lo eliminaba); documentado en `packages/database/README.md`.
- **Vigilante de migración (web):** relanza el seguimiento si la migración sigue activa tras errores de red o el tope de tiempo y comparte un único poller con el diálogo.
- **Persistencia del MDD v2 (stream y job):** `persistedOnServer` ya no se marca en todo `done` v2 (la web no hacía PATCH y se perdía el MDD si el persistidor era nulo o fallaba); solo lo fija `runGuardedMddStream` con persist `ok`/`unchanged`. `systemSpecGraph`, `architectureGraph` y `specContent` ya no se escriben antes de decidir sobre el MDD: viajan en `done.v2Artifacts` y se escriben con fence/lease tras persist ok/unchanged (o, si el cliente hará el PATCH, con el lease vigente); nunca si el suelo anti-wipe o el lease bloquean. El job los escribe tras su propio persist.
- **Arquitecto v2:** la reparación referencial recibe el JSON íntegro (antes se pre-truncaba a 40K y desaparecía el marcador de recorte); si no cabe (120K), el recorte queda marcado explícitamente. El primer intento usa ≤ 50 % del presupuesto del nodo para dejar margen a la reparación (antes 70 %, casi siempre acababa en deadline).
- **Normalización del borrador del `SystemSpecGraph`:** las constraints en string se parten por `,`/`;` solo fuera de paréntesis y comillas (`DEFAULT '{a,b}'`, `FK -> t(a, b)`); `unique` por PK solo en el campo de `entity.primaryKey` (PK compuesta: solo `required`); lo descartado se registra (`onDiscard`).
- **`mergeLockedSpec`:** los campos congelados propuestos por el LLM se parsean con su esquema zod antes de compararlos con la semilla (falsos `locked_field_ignored` por defaults omitidos).
- **Seguridad (compilador de infra):** `docker-compose.yml` y `.env.example` sanean nombre/imagen de servicio, claves de env y descripciones/valores (una sola línea) para impedir que un salto de línea inyecte claves YAML (`privileged`, `volumes`, puertos) o variables; el esquema zod de `infra` valida esos campos con regex (`^[a-zA-Z0-9][a-zA-Z0-9_.-]*$`, imagen sin espacios, `^[A-Za-z_][A-Za-z0-9_]*$`).
- **Generación de MDD v2 «ciclada» por errores de validación del `SystemSpecGraph`:** el arquitecto v2 nunca recibía el esquema que su prompt citaba y el modelo devolvía `projectName` ausente, `constraints` como strings (`"PK"`) y `stack.database`/`queue` como objetos; ambos intentos fallaban tras 1–5 min.
  - `graph/mdd-graph-v2.ts` inyecta el JSON Schema compacto de `systemSpecGraphSchema` (`utils/zod-json-schema.util.ts`, sin dependencias nuevas) y un ejemplo mínimo válido en el mensaje del arquitecto; las reparaciones envían solo prompt, esquema, errores y JSON previo.
  - Nueva normalización tolerante previa a zod (`utils/system-spec-normalize.util.ts`): `projectName` se inyecta desde el proyecto, `stack.*` objeto→string y `constraints` string→objeto (`PK`→`unique`+`required`+`primaryKey`, `FK`→`foreign_key`, `NOT NULL`→`required`).
  - Presupuesto wall-clock por nodo (clarifier 150 s, arquitecto 300 s, auditor 180 s; `LANGGRAPH_MDD_V2_*_BUDGET_MS`); al agotarse el arquitecto o el clarifier devuelven `lastStepFailed` legible y el auditor se omite sin invalidar el MDD. `invokeLlmStructured` compite cada intento contra el presupuesto (acepta `minAttemptBudgetMs` y `buildRepairMessages`).
  - Topes de tokens y temperatura 0.2 por nodo (`createMddV2NodeLlms`: clarifier 4K, arquitecto 65K, auditor 16K en vez de 128K).
  - `runMddPipelineStreamV2` ya no escribe `mddContent` ni los artefactos del grafo directamente (ver «Persistencia del MDD v2»).
- **Badge de motor `v1`/`v2` ausente en el dashboard:** `GET /projects` (listado) no emitía `specEngineVersion`; ahora `findAll` lo selecciona y `toApiProjectListItem` lo devuelve (por defecto `V1`).
- **Redirección de panel activo en Workshop:** un solo efecto (`resolveFallbackPanel`) cubre complejidad, tipo real de proyecto (ya no se castea `DESIGN_FIRST` a `NEW`) y motor; la redirección a `design-screens` aplica solo a Design-First en motor V2 (V1 conserva el comportamiento previo); al migrar a V2 el panel oculto redirige sin recargar.
- **Regeneración de entregables (GhostDoc: Flujos, API Contracts e Infra dañados tras «Corregir auto/LLM» + regenerar):** los documentos quedaban con la cabecera de fechas conteniendo el cuerpo, changelog duplicado, secciones «Contratos API (MDD §4)» repetidas con tablas vacías y YAML de Infra roto. Causas corregidas:
  - **Stamp `theforge-doc`:** ya no absorbe el H1 ni los bloques mermaid en documentos compilados con flechas `-->` / `-->>` (destruía el cuerpo en cada guardado). La regex se unificó en `THEFORGE_DOC_META_COMMENT_RE`, exportada de `@theforge/shared-types`.
  - **Registro de cambios:** `ensureDocumentChangelog` ya no duplica «Registro de cambios del documento» en Flujos/Infra compilados (encabezado numerado, tabla de 4 columnas, separador `|:---|`); `appendDocumentChangelogEntry` respeta las columnas de la tabla; `parseLatestDocumentVersion` ignora tablas ajenas al changelog (ya no lee «13» de una tabla de Tasks).
  - **API Contracts:** `reconcileApiContractsToMdd` es idempotente y no acumula bloques «Contratos API (MDD §4)»; sana documentos ya duplicados conservando las descripciones reales. Reconoce filas con método en negritas (`**GET**`) del compilador PAG y detecta la tabla de endpoints por cabecera Método/Ruta (ya no confunde tablas de convenciones o errores). Elimina endpoints extra solo en tablas de catálogo y deduplica la fila por defecto frente a la real. Sin tabla de endpoints inserta el bloque en el lugar del eliminado y conserva el resto del documento (Autenticación, §2 Esquemas, §3 Códigos…). Toma los endpoints de MDD §4 con la misma extracción que el chequeo (`extractMddSection4EndpointsForConformance`). La conformidad del reparador y del reintento LLM se decide solo por tablas (`checkApiVsMdd` con `tablesOnly`) y la conformidad determinista ya no emite parches no-op.
  - **Prefijo de API:** `prefixBareRoutes` (`api-prefix-unify.util.ts`) ya no convierte `/health` en `/api/healthhealth`.
  - **Infra:** la reparación ya no rompe compose YAML bien formado (incl. `command: >`, flow multilínea, secuencia de mapas, anchors/merge keys y sangrado base) ni convierte en bloque de código la tabla de variables de entorno.

### Changed

- **`getVisibleWorkshopTabs` y `resolveFallbackPanel` (`apps/web/src/utils/complexityTabs.ts`):** matriz de pestañas por motor × tipo × complejidad. En V2 (NEW/DESIGN_FIRST) se ocultan Arquitectura, Flujos, Blueprint e Historias de usuario (fusionadas en «Casos y H.U.»); `agent-governance` pasa a «AGENTS.md»; «Contratos» aparece en todas las complejidades; MDD, Casos e Infra compilados solo en HIGH. LEGACY y V1 no cambian.
- **Rótulos V2 (`workshopDocNav.ts`, `WorkshopDocPanelHeader.tsx`):** «MDD (compilado)», «SPEC.md», «Contratos», «Infra (compilada)», «AGENTS.md» y «Casos y H.U.» en la barra, el sidebar y el encabezado del panel.
- **Pipeline MDD v2:** `runMddPipelineStreamV2` emite `progress` al iniciar cada nodo (`graph/mdd-graph-v2-progress.ts`) y ya no escribe `mddContent` directamente (lo persiste el job/cliente con `done.markdown`).
- **Regenerar con PAG sin endpoints:** Flujos e Infra avisan en el log y en el `changeLog` (aviso `pag-sin-endpoints`) cuando se regeneran con un PAG sin endpoints, porque regenerar no cambia el documento. El aviso se omite si hay uno del mismo campo entre las últimas 30 entradas del proyecto, para no duplicarlo con el «Actualizó…» del persist.
- **`stampMarkdownIfBodyChanged`** admite `{ force }`, y `update` / persistencia de entregables aceptan `forceRestampDeliverables`. Aún no está activado en ninguna ruta (pendiente cablear la regeneración explícita).
- **Limitación conocida (API):** el reparador y el reintento LLM evalúan la conformidad de API con `tablesOnly`, pero el semáforo y la cascada usan el chequeo completo; una sección `### DELETE /x` de detalle que no figure en MDD §4 puede seguir marcando brecha en el semáforo (decisión pendiente).
- **Nota de operación:** los MDD que el stamp había corrompido pueden cambiar de hash una sola vez y mostrar el semáforo «desactualizado». Los documentos ya dañados de GhostDoc se recuperan regenerándolos tras desplegar.

## [v2.0.1] — 2026-11-27

### Fixed

- **Panel Semáforo / Auditoría SDD (refresco tras la cascada):** el panel refresca la conformidad al terminar la generación de entregables en cascada, tanto síncrona como por cola (`deliverables-job-sync.ts`).
- **Auditoría SDD («Por validar» sin decision log):** el aviso aislado ya no se duplica, indica el conteo y la ubicación (sección o línea), y se corrigió el arrastre de `lastIndex` de las regex globales de `PLACEHOLDER_PATTERNS`.
- **Semáforo guardado «desactualizado» (falso positivo):** el aviso salía casi siempre. El hash de inputs ya no incluye la fuente (draft/persisted), `StageSemaphoreSyncService` refresca `inputsHash` aunque estado y puntaje no cambien, y la cascada delta ya no lo pisa. Los hashes guardados cambian una vez; el aviso puede reaparecer hasta el siguiente sync.
- **«Corregir auto/LLM»:** ya no cuenta como corregidas las brechas corregidas solo en parte.
- **Clarificaciones (MDD y demás docs):** `resolveClarifications` y `clarifyDocument` llamaban al LLM sin tope de salida y caían al perfil `chat` (16K tokens); un MDD largo se truncaba y el guardia de persistencia respondía «El resultado borraría la mayor parte del MDD actual». Ahora usan el perfil `document` (65K).
- **Formateo de markdown (visor MDD):** `repairOrphanDockerfileBlocks` trataba cualquier línea que empezara con `Healthcheck`, `Copy`, `User`, etc. (sin distinguir mayúsculas) como instrucción de Dockerfile y abría un fence ```` ```dockerfile ```` sin cierre, así que el resto de la sección (§7.3 en adelante) se pintaba como código. Las instrucciones ahora exigen mayúsculas.

### Added

- **Auditoría SDD — ubicación de brechas:** chips «en: API · Arquitectura · …» por brecha transversal que abren el documento (`gapLocation.ts`); las brechas humanas de BRD apuntan a `brd` (`ClassifiedGap.targetDeliverables`).
- **Reparación de brechas — resultado:** el job `repair-sdd-gaps` expone `result.repair` (`{ fixed, remaining, errors, stoppedReason }`) y el panel muestra un mensaje bajo «Corregir auto/LLM» (`repairSummary.ts`).
- **Integraciones externas:** el mensaje `[Integración id]` cita la frase de alcance que lo disparó y el criterio esperado por artefacto.

### Changed

- **`repairReadinessGaps`** devuelve `{ project, repair }` en lugar del proyecto; **`runCascadeConvergenceLoop`** devuelve un resultado.

## [v2.0.0] — 2026-11-12

Release mayor: semáforo MDD alineado (P0–P16). Ver entradas por paso en `arquitectura/semaforo-alineacion/`.

### Architecture

- **Semáforo MDD alineado (Paso 0):** specs de caracterización para `calculateLiveMetrics`, `evaluateCompositeSemaphore` y paridad de costo en tres vías (`estimation-semaphore.characterization.spec.ts`, `project-semaphore-composite.util.spec.ts`, `cost-parity.characterization.spec.ts`).
- **Semáforo MDD alineado (Paso 1a):** núcleo puro en `packages/shared-types/src/semaphore/` (contratos zod, escala 85/90, completitud por fase, `normalizeMddForHash`).
- **Semáforo MDD alineado (Paso 1b):** `evaluateMddSemaphore` y `evaluateDeliverablesGate` en el núcleo compartido.

### Added

- **Semáforo MDD alineado (Paso 2):** `countCostDrivers` en `@theforge/business-rules` — contador único de entidades, pantallas y endpoints (§4 anclado).

### Fixed

- **Semáforo MDD alineado (Paso 3):** detectores anclados a headings `## N.`, PostgreSQL ≠ POST, paridad Mermaid en todos los bloques `erDiagram`, «fallo»/verify MFA según CL-09…CL-13.
- **Semáforo MDD alineado (Paso 4a):** trazabilidad BRD→MDD sin Spec como destino; `isHumanGap` por prefijo.
- **Semáforo MDD alineado (Paso 4b):** blocker del delivery gate = rojo; `resolveDeliveryGateContext`.
- **Semáforo MDD alineado (Paso 5a):** `buildSemaphoreInputsFromLoaded`, `conformance-gaps` en `engine/`; specs CL-14/CL-21.
- **Semáforo MDD alineado (Paso 5b):** `getLiveMetricsForProject` fachada núcleo (sin `conformancePenalty` ni topes >5/>8); `estimation-semaphore.spec.ts`; gate en `draft` persistido; `test:types` en detectores.
- **Semáforo MDD alineado (Paso 6):** streams/regeneración con `evaluateForStream`, complejidad real y `clearLiveDraft` al cancelar; spec `estimation-stream-parity`.
- **Semáforo MDD alineado (Paso 7):** composite adaptado al veredicto; `SemaphoreService` solo degradadores Figma/Constitución; pipeline sin fallback legacy.
- **Semáforo MDD alineado (Paso 8a/8b):** `StageSemaphoreSyncService` (CAS); GET/POST sin escritura; `persistedStale`; sync en PATCH/MDD por etapa editada; specs P8b en `estimation-semaphore.spec.ts`.
- **Semáforo MDD alineado (Paso 9a):** sync en BRD, cascada (solo fin), merge; `refreshStageSemaphoreFromProject` con `stageId`; inventario `stage-semaphore-writers.inventory.spec.ts`.
- **Semáforo MDD alineado (Paso 9b):** hash Auditor con `normalizeMddForHash` en `hashMddDraft`.
- **Semáforo MDD alineado (Paso 10):** `DELIVERABLES_GATE_REQUIRE_GREEN` en `env.schema`; puerta en `ProjectDeliverableGateService` con `evaluateDeliverablesGate` y 409 `ERR_DELIVERABLES_GATE`.
- **Semáforo MDD alineado (Paso 11):** Workshop lee `semaphore` y `deliverablesGate`; sin `effectiveStatus`.
- **Semáforo MDD alineado (Paso 12):** Design-First por `buildSemaphoreInputs` + `designFirstPhases`; eliminada rama paralela en `EstimationService`.
- **Semáforo MDD alineado (Paso 13):** costo unificado — panel, web (`costCalculator.ts`) y `ProjectEstimationRecalcService` vía `countCostDrivers` + `computeCostEstimation`; goldens de paridad actualizados (fixtures `good-ecommerce*` ~171k–325k MXN con buffer rojo).
- **Semáforo MDD alineado (Paso 14):** script CLI `recalc-stage-semaphores.ts`.
- **Semáforo MDD alineado (Paso 15):** ADR [`0007`](docs/adr/0007-nucleo-unico-semaforo-mdd.md); READMEs `estimation/`, `engine/`, `projects/`; `THEFORGE-INDEX` §4–§5; MCP `mdd-semaforo.md`.

> **Paquete Design-First** — Modo `ProjectType.DESIGN_FIRST`: pantallas y flujos primero, necesidades de datos, PAG determinista, OpenAPI 3.1, MDD con §3/§4 compiladas y repo-handoff MSW. Guía operativa: [`docs/notebooklm/DESIGN-FIRST.md`](docs/notebooklm/DESIGN-FIRST.md). Planificación: `arquitectura/modo-design-first/`; fichas en `arquitectura/modo-design-first/tasks/TASKS.md`. ADR: [`0005`](docs/adr/0005-mdd-compilado-desde-pantallas.md) (MDD pinned), [`0006`](docs/adr/0006-architecture-graph-separado.md) (`architectureGraph`). Despliegue en dos releases (`DESIGN_FIRST_ENABLED`; ver guía).

### Added

- **Design-First — modelo y tipos:** `ProjectType.DESIGN_FIRST`; `Stage.designSpec` / `designSpecRevision`; `UserFigmaCredential`; contratos zod en `@theforge/shared-types/design-first` (I1–I3, hash canónico, ScreenSpec v1).
- **Design-First — compiladores y export:** `compileDataNeedsToPag`, puertas `evaluateDesignFirstPhaseGates`, MSW v2/fixtures/markdown (`exportPagToMswHandlers`, `buildPagFixtures`, `renderDesignMarkdown`), `compilePagToMddSection3/4`, validación OpenAPI 3.1 (`openapi-validate.util.ts` + `ajv` 2020-12).
- **Design-First — API:** `DesignFirstModule` (`GET/PUT /projects/:id/design*`, `compile-contract`, imports imágenes/Figma, propuestas HITL); `FigmaModule` (`/me/integrations/figma`); creación `DESIGN_FIRST` detrás de `DESIGN_FIRST_ENABLED`.
- **Design-First — cascada y MDD:** oleadas `DELIVERABLE_WAVES_DESIGN_FIRST_BY_COMPLEXITY`; `api_contracts` desde PAG sin LLM; `design_screens_render` desde `designSpec`; grafo MDD `designFirstPinned` (`pinned_section_drift`, `design-first-clarifier.md`); puertas `ERR_DESIGN_PHASE_GATE` / `ERR_DESIGN_STALE`; repo-handoff con `openapi.yaml`, MSW y `docs/sdd/pantallas.md` / `datos.md`.
- **Design-First — operación:** semáforo por fases (tope AMARILLO sin MDD); config tipada `DESIGN_FIRST_*` y `FIGMA_API_BASE_URL`; enriquecimiento opcional vía MCP gráfico en propuestas; planificación en `arquitectura/modo-design-first/` (PRD, pruebas, CL-01…CL-31, HANDOFF/TASKS).
- **Design-First — web (pasos 21–24):** wizard con origen Design-First (`project-mode-labels.ts`); `design-first-api` + `slice-design` (CAS / 409 CL-19); paneles Workshop Pantallas/Datos/Contrato; `FigmaCredentialSettings` en Ajustes → Cuenta (`AccountConfigCard`).
- **Design-First paso 25 — documentación:** guía [`DESIGN-FIRST.md`](docs/notebooklm/DESIGN-FIRST.md); ADR [`0005`](docs/adr/0005-mdd-compilado-desde-pantallas.md) / [`0006`](docs/adr/0006-architecture-graph-separado.md); corrección de discrepancias doc↔código (THEFORGE-INDEX §4.3 Figma, ENTREGABLES §3, `MCP_GRAFICO.md`, README crypto/projects/ui-mcp/workshop).
- **Design-First paso 26 — smoke e2e:** `apps/api/src/smoke/design-first.smoke.spec.ts` (fixture `three-screens` → compile-contract → MDD simulado → cascada determinista → handoff; `openapi.yaml` validado con `validateOpenApi31` y fixtures JSON parseables).

### Changed

- **`ProjectApproach.UX_FIRST`** `@deprecated` (sustituido por Design-First). En Prisma el enfoque metodológico es **`Project.approach`** (no usar el nombre histórico `methodologicalApproach` en entradas nuevas; la sección publicada antigua del CHANGELOG aún lo menciona).
- **OpenAPI export:** `GET :id/openapi.json` / `openapi.yaml` leen `Stage.architectureGraph` primero; fallback temporal a `documentAst` con `endpoints`.
- **Enrutamiento por tipo:** helpers `project-type.ts` (`isGreenfield`, `isLegacy`, `isDesignFirst`); anti-literal en API y web.
- **Portabilidad:** clone/Notion preservan `projectType`, `designSpec`, `architectureGraph`.
- **`COMPILER_FIRST_*`:** config tipada vía `ConfigService` (no `process.env` directo en `AiService`).
- **`exportPagToOpenApiSpec`:** `operationId`, `example` con semilla, `x-theforge-sources` cuando aplica.
- **UX_FIRST oculto en el wizard** de creación (proyectos UX_FIRST existentes sin cambios).

### Fixed

- **Fase 0 (DBGA) — afirmaciones de hecho sin «haz los cambios al documento»:** una frase como «el SSO corporativo se encuentra en sso.obp.mx» se ruteaba como `chat_only`, el gate descartaba el documento y el usuario recibía «No se guardaron cambios…» aunque el asistente afirmara haber editado. Ahora `looksLikeProjectFactStatement` (`@theforge/shared-types`) la rutea a `edit_document` de forma determinística cuando hay documento en el panel (regla espejo en `WORKSHOP_INTENT_ROUTER_PROMPT`), y `session-chat-turn.runner` relanza el refinado dedicado (`shouldRetryBenchmarkAfterFalseEditClaim`) cuando el chat afirma un cambio que no se persistió. El aviso `BENCHMARK_CHAT_NO_CHANGE` ya no promete un reintento que no existía.

- **Cifrado BYOK:** `rotate-master-key.ts` rota también `UserFigmaCredential` y `UiMcpInstance`.
- **Design-First / PAG:** eliminado `AiService.lastGeneratedPag`; PAG en retorno de `generateApiContracts` y en `Stage.architectureGraph`; logic flows / infra reciben PAG por argumento.
- **Design-First / esquema:** columna `Stage.architectureGraph` + backfill desde `documentAst` (`20261104090000`).

> **Calidad del MDD (lote 2): reparaciones que no inventan contenido, Auditor sin nota, lease por hilo que falla cerrado y telemetría por llamada** — Segundo lote de la auditoría global del 2026-11-02 (`docs/handoffs/2026-11-02-auditoria-global.md` §3: H1–H6, B8, O5, O10, O14), antes de la tercera corrida del eval. Deja de sustituir flowcharts válidos por un webhook inventado, deja de puntuar 0 cuando el Auditor no responde, evita que un turno se pierda en silencio al persistir y registra latencia, intentos, coste y modelo real por llamada. Cambia contratos de stream y de eval, y exige la migración de `TokenUsage` y un Redis disponible antes del deploy (ver `docs/handoffs/2026-11-03-calidad-mdd-lote2-handoff.md`).

### Fixed

- **Deploy Dokploy / Design-First:** el entrypoint de la API marca como aplicadas (o desbloquea) las migraciones `20261104*` cuando `safe-schema-sync.sql` adelantó el DDL; evita `theforge-api` exit 1 en `migrate deploy`.
- **FigmaModule en producción:** `FigmaClient` ya no expone `FigmaClientOptions` en el constructor (Nest lo interpretaba como dependencia no registrada).
- **Eval: llamadas fallidas no cuentan como medidas** (`apps/api/src/modules/ai-analysis/eval/mdd-eval-nest-deps.ts`, `mdd-eval-runner.ts`): `llmCalls` solo cuenta filas `ok`/`invalid`; las `error|timeout|abort` van a `failedLlmCalls`/`totalFailedLlmCalls` y un caso con solo fallos queda sin coste en vez de aparecer medido con $0.
- **Fallback de modelo con latido** (`apps/api/src/modules/ai-analysis/llm/chained-fallback-chat-model.ts`): los chunks sin contenido se reenvían al instante (sirven de latido para el idle timeout de modelos con razonamiento) y el fallback solo se bloquea tras el primer chunk con contenido; el iterador abandonado se cierra.
- **Lease: TTL numérico del ConfigService** (`apps/api/src/modules/ai-analysis/checkpoint/thread-run-lock.service.ts`): `THREAD_RUN_LOCK_TTL_MS` llega ya validado como número desde `config/env.schema.ts`; el servicio lo normaliza a string en vez de fallar en todos los turnos.

- **Flowcharts válidos ya no se reemplazan** (H1, `packages/shared-types/src/mermaid.ts`): un `flowchart TD` con ≥ 8 nodos `sN(...)` se conserva; se borran `looksLikeJsonFlattenFlowchart`, `webhookSyncFlowchartBody` y `repairFlattenedWebhookFlowchart`. Los goldens `hw-fc_flatten_*` del corpus Mermaid cubren el caso.
- **Flujos en viñetas ya no generan diagramas** (H1, `packages/shared-types/src/repair-flow-sections.ts` eliminado, `repair-pasted-markdown.ts`): la reparación convertía `### Flujo de…` en un diagrama y colapsaba secciones consecutivas; el reparador ya no la invoca.
- **Auditor sin nota en vez de 0** (H2, `apps/api/src/modules/ai-analysis/nodes/mdd-auditor.node.ts`): si no hay veredicto válido tras una reparación, `auditorOutcome: "unavailable"`, sin `auditorScore`, sin bloqueo y sin volver a `clarifier`. Manager, clarifier, auditoría manual y web muestran «sin nota».
- **Grafo one-shot serializado** (H3, `apps/api/src/modules/ai-analysis/graph/mdd-graph.ts`): `format_after_redactor → cross_consistency_checker → diagram_injector` corre en serie; antes en paralelo, y `reduceMddDraft` perdía el parche o el diagrama ER.
- **Lock por hilo que falla cerrado** (H5, `apps/api/src/modules/ai-analysis/checkpoint/thread-run-lock.service.ts`, `apps/api/src/common/redis/connect-ioredis-ready.ts`): con `REDIS_URL`, si Redis no está listo o el `SET` falla, `acquire` lanza `LOCK_UNAVAILABLE` en vez de caer a un lock en proceso. Una pérdida confirmada del lease aborta el turno con `LEASE_LOST`, y `persist` comprueba el lease antes de escribir.
- **Turno que se perdía al rechazar el persist** (H6, `apps/api/src/modules/ai-analysis/ai-analysis.service.ts`, `apps/web/src/store/workshop/helpers/mdd-chat-event.ts`): el suelo anti-wipe responde `blocked` con `MDD_PERSIST_FLOOR` o `MDD_PERSIST_TOO_SHORT`, sin `persistedOnServer`; antes el turno terminaba en `done` con `persistedOnServer: true` y el documento no se guardaba. La web restaura el editor al estado previo al turno y avisa; lo mismo con `LEASE_LOST` y `LOCK_UNAVAILABLE`.
- **Cadena de modelos sin documento duplicado** (B8, `apps/api/src/modules/ai-analysis/llm/chained-fallback-chat-model.ts`): no cambia de modelo tras el primer chunk con contenido; el modelo que respondió queda en `response_metadata.chained_model`.
- **Abort no tragado** (`mdd-architect-critic.node.ts`, `mdd-cross-consistency.node.ts`, `manager-llm-turn.ts`): una cancelación del turno ya no se convierte en fallo silencioso (fail-open).
- **Títulos sueltos** (`packages/shared-types/src/repair-pasted-markdown.ts`): `isBareSectionTitle` ya no promueve «Ver §3.» ni frases con puntuación final.
- **Primer H1 del documento** (`packages/shared-types/src/theforge-doc-stamp.ts`): `promoteBareDocumentTitleBeforeH2` solo mira la primera línea y ya no crea un H1 a mitad de documento.
- **Modos `section`, `section-pipeline` y `upstream-sync` bajo lease completo** (`apps/api/src/modules/ai-analysis/ai-analysis.service.ts`, `runMddGenerationJob`): la corrección de patrones, el stream y el cierre corren dentro de `runExclusive`; antes escribían el hilo sin exclusión. Un hilo ocupado devuelve `THREAD_BUSY` y no se reintenta.
- **Corrección de patrones del chat por cola bajo el lease** (`ai-analysis.service.ts`, `runMddChatTurn`): se escribe dentro de `runExclusive` y antes de abrir el stream del turno. Se borra la rama muerta `manager`/`resume` de `runMddGenerationJob`.
- **Etapa del hilo resuelta una vez y fallando cerrado** (`ai-analysis.service.ts`, `resolveMddThread`): si la BD no responde o el proyecto no existe, lanza `LOCK_UNAVAILABLE` en vez de usar la etapa que envió el cliente. El job escribe sobre la etapa resuelta.
- **`consume` aborta por pérdida del lease** (`ai-analysis.service.ts`): lanza `ThreadLeaseLostError` (`LEASE_LOST`) en vez de seguir persistiendo el resultado de un turno que ya perdió el hilo.
- **Escrituras del MDD condicionadas por fence** (`apps/api/src/modules/projects/project-mdd-persist.service.ts`): `updateMany` con `mddLeaseFence <= fence`. Un rechazo se traduce a `lease_lost` en el persistidor; una etapa inexistente responde `NotFoundException`. Los tools del Manager toman el fence del contexto del lease (`apps/api/src/common/mdd-lease-context.ts`).
- **Auditor con presupuesto real** (`apps/api/src/modules/ai-analysis/utils/mdd-llm-structured.util.ts`, `mdd-auditor.node.ts`): al agotarse `LANGGRAPH_MDD_AUDITOR_NODE_BUDGET_MS` queda «sin nota» con `auditorUnavailableReason: "deadline"` y el turno no aborta. El presupuesto del Manager se comparte por turno (`manager-llm-turn.ts`); Critic deja `feedback` vacío y cross-consistency conserva el paso determinista.
- **Agotar el presupuesto cuenta como `timeout`** en la telemetría, no como `abort` (`apps/api/src/modules/ai-analysis/utils/mdd-llm-retry.util.ts`).
- **Editor del MDD en solo lectura durante la generación** (`apps/web/src/views/workshop/WorkshopMddPanel.tsx`): el textarea es `readOnly` y Guardar/Cancelar quedan deshabilitados mientras el stream escribe el documento.
- **Restauración condicional tras `blocked`** (`apps/web/src/store/workshop/helpers/mdd-chat-event.ts`): el editor vuelve al estado previo solo si aún contiene lo que puso el stream (`lastAppliedDraft`). Si el usuario editó durante el turno, conserva su texto y ve un aviso.
- **`LEASE_LOST` y `LOCK_UNAVAILABLE` en la web**: `LEASE_LOST` recarga el proyecto desde el servidor (`preferServerMdd`) si no había edición del usuario; `LOCK_UNAVAILABLE` restaura sin recargar; con edición previa al turno se conserva el texto con aviso.
- **`BigInt` en las respuestas de la API** (`apps/api/src/common/json-bigint.ts`, `apps/api/src/modules/projects/project-api.util.ts`): `toApiProject` omite `mddLeaseFence` de cada etapa y `installBigIntJsonSupport()` se llama en `main.ts` y `worker.ts`. Evita un 500 al serializar `Stage.mddLeaseFence`.
- **`PK, FK` válido ya no se rechaza** (`apps/api/src/modules/engine/mdd-pre-render.ts`): se quitan el rechazo por coma PK/FK en `validateMermaidSyntax` y en `preRenderMddSanity`.
- **Reparación de `erDiagram` acotada a `PK FK` sin coma** (`packages/shared-types/src/mermaid.ts`, `repairErDiagramPkFkCommas`): recupera `spec-033` sin tocar `PK, FK` válido.
- **Etiquetas de flowchart que ya no se citan de más** (`packages/shared-types/src/mermaid.ts`): `quote-flowchart-spaced-labels` no cita etiquetas con operador de arista ni `[` interior; `quote-flowchart-edge-labels` solo cita etiquetas con comillas internas, paréntesis o llaves. Un `A[Inicio --> B[Fin]` ya no se fusiona en un nodo.
- **`auditorUnavailableReason` se limpia por turno** (`apps/api/src/modules/ai-analysis/nodes/mdd-auditor.node.ts`): un motivo de Auditor de un turno anterior no aparece en el siguiente.

### Added

- **Oráculo Mermaid en runtime de la API** (`apps/api/src/modules/mermaid-oracle/`): `MermaidOracleModule`, `MermaidRuntimeService` (worker_thread, `MERMAID_PARSE_TIMEOUT_MS` default 8000), persist con `storeMddMarkdownForPersistWithOracle`, specs `mermaid-runtime.service.spec.ts`. `POST /ai/mermaid/regenerate` acepta `error` del parser y valida la salida con `resolveMermaidWithOracle`.

- **Oráculo de preservación Mermaid** (`apps/api/src/modules/mermaid-oracle/mermaid-corpus.spec.ts`): un diagrama válido debe salir igual, salvo espacios, en las etapas de documento. `PRESERVATION_KNOWN_CHANGES` registra por motivo los 66 válidos que hoy cambian por reglas genéricas (deuda de las fases 2 y 3). Variables `MERMAID_PRESERVATION_STRICT` y `MERMAID_PRESERVATION_DUMP`.
- **Foto del formateador** (`apps/api/src/modules/ai-analysis/utils/mdd-sanitize/format-snapshot.spec.ts`, `__snapshots__/`): congela la salida de `formatDocumentMarkdown`, `repairPastedMarkdown` y `prepareMddMarkdownForPersist`; se regenera con `UPDATE_SNAPSHOTS=1`.
- **Telemetría por llamada** (`packages/database/migrations/20261103000000_token_usage_telemetry/`, `packages/database/schema.prisma`, `apps/api/src/modules/ai-analysis/token-usage/token-usage.service.ts`): `TokenUsage` gana `latencyMs`, `attempts`, `outcome`, `costKnown`, `estimated` y `modelActual`; los grafos MDD registran `node` y `capability`; log `[MDD:LlmCall]`. La estimación chars/4 se marca en abort, timeout y pases scoped sin `usage_metadata`; las llamadas no facturadas (`skipCost`) no tienen coste; la tarifa usa el modelo real.
- **Caché de nodos por modelo y prompt** (`apps/api/src/modules/ai-analysis/checkpoint/node-cache-key.ts`, `node-cache.service.ts`): la clave incluye modelo y `MDD_PROMPT_VERSION` (`prompts/prompt-version.ts`); LRU de 200 entradas con `stats()`. El eval la desactiva.
- **`MERMAID_PARSE_TIMEOUT_MS`** (`apps/api/src/config/env.schema.ts`): timeout del parser Mermaid en worker (entero > 0 ms; default 8000 en runtime).
- **`THREAD_RUN_LOCK_TTL_MS`** (`apps/api/src/config/env.schema.ts`): TTL del lease por hilo, entero ≥ 1000 ms, por defecto 20 min.
- **`AuditorOutcome` y `MDD_TOP_SECTION_TITLE` exportados** desde `@theforge/shared-types` (`packages/shared-types/src/mdd-eval-api.ts`, `repair-glued-headings.ts`).
- **Fencing token del lease MDD** (`packages/database/migrations/20261103120000_stage_mdd_lease_fence/migration.sql`, `packages/database/schema.prisma`, `packages/database/scripts/safe-schema-sync.sql` bloque 11): columna `Stage.mddLeaseFence BIGINT` nullable. Decisión en `docs/adr/0004-fencing-token-escrituras-mdd.md`.
- **Fence monotónico por lease** (`apps/api/src/modules/ai-analysis/checkpoint/thread-run-lock.service.ts`, `FENCE_LUA`): `INCR` de `mdd:thread-fence` con suelo en `Date.now()`; sin Redis, `max(anterior + 1, Date.now())` en memoria. Cada lease lleva `fence`.
- **Presupuestos LLM configurables** (`apps/api/src/config/env.schema.ts`, `.env.example`): `LANGGRAPH_MDD_AUDITOR_NODE_BUDGET_MS` (360000), `LANGGRAPH_MDD_MANAGER_TURN_BUDGET_MS` (180000), `LANGGRAPH_MDD_CRITIC_BUDGET_MS` (120000) y `LANGGRAPH_MDD_CROSS_CONSISTENCY_BUDGET_MS` (120000). Enteros ≥ 15000.
- **`deadlineMs` y `DeadlineExceededError`** en `invokeLlmStructured` (`apps/api/src/modules/ai-analysis/utils/mdd-llm-structured.util.ts`): el resultado es `reason: "deadline"`. Antes de cada intento exige 15 s de presupuesto restante.
- **Registro de reglas de Mermaid** (`packages/shared-types/src/mermaid.ts`): `MERMAID_BODY_RULES` con nombres estables; `normalizeMermaidDiagramBody(raw, { disabledRules })` y `listMermaidBodyRuleNames()`.
- **Contexto del lease MDD** (`apps/api/src/common/mdd-lease-context.ts`): `runWithMddLeaseContext` y `getActiveMddLeaseFence`, fijados por `runExclusive` y por el stream HTTP.
- **Helper de conexión Redis** (`apps/api/src/common/redis/connect-ioredis-ready.ts`): entrega un cliente solo cuando está `ready`. Lo usan el almacén de auth y el lease por hilo.
- **Tipos de uso de tokens compartidos** (`packages/shared-types/src/token-usage-api.ts`, exportado desde el barril): `TokenUsageSummary` y los contadores `failedCalls`, `estimatedCalls` y `costUnknown`.
- **Clasificación de la telemetría** (`apps/api/src/modules/ai-analysis/token-usage/token-usage.context.ts`, `classifyTokenUsageOutcome`): cuenta cada fila como medida, fallida o desconocida.
- **Campos del eval** (`apps/api/src/modules/ai-analysis/eval/mdd-eval.types.ts`, `mdd-eval-dto.util.ts`): `failedLlmCalls` por caso, `totalFailedLlmCalls`, `auditorOutcome`, `auditorUnavailableCount`, `auditorInvalidCount` e `infraDegraded` en el resumen.
- **Tarjeta de tokens con fallidas y rótulos de coste** (`apps/web/src/components/TokenUsageCard.tsx`): muestra «(+N fallidas)», «coste estimado» y «coste desconocido»; `MddEvalRunResults` muestra «Sin nota» y las llamadas fallidas.
- **API pública de `projects`** (`apps/api/src/modules/projects/index.ts`): exporta `ProjectsService` y `MddWriteFencedError`, que `ai-analysis` importa desde ahí.
- **ADR 0004** (`docs/adr/0004-fencing-token-escrituras-mdd.md`): fencing token en las escrituras del MDD, aceptado e implementado.

### Changed

- **Eventos de stream MDD** (`apps/api/src/modules/ai-analysis/state/mdd-state.schema.ts`, `packages/shared-types/src/mdd-eval-api.ts`): `blocked` con `MDD_PERSIST_FLOOR | MDD_PERSIST_TOO_SHORT`; `error` con `LOCK_UNAVAILABLE | LEASE_LOST`; `done.auditorOutcome`; sin `auditorScore` si el Auditor no respondió; `auditorGaps.score` nullable y `status: "NO_EVALUADO"`.
- **Eval MDD** (`apps/api/src/modules/ai-analysis/eval/mdd-eval-runner.ts`, `mdd-eval.types.ts`): el resumen incluye `auditorUnavailableCount` e `infraDegraded` (Auditor caído en más del 20 % de los casos); `avgAuditor` solo promedia casos `scored`. La corrida 3 no es comparable con la 2 en coste, `avgAuditor`, `passRate` ni markdown.
- **Salida LLM validada con zod** (`apps/api/src/modules/ai-analysis/utils/mdd-llm-structured.util.ts`): Auditor, Critic, cross-consistency y Manager usan `invokeLlmStructured` con una reparación que re-inyecta el error. El veredicto del Critic por regex se retira; el Manager tiene timeout, abort y reintento acotado.
- **Política de reintento LLM** (`apps/api/src/modules/ai-analysis/utils/llm-error-classify.util.ts`, `mdd-llm-retry.util.ts`): 400 de contexto excedido, 401, 403 y cuota no se reintentan; 429 y sobrecarga respetan `Retry-After` (tope 30 s); los errores transitorios usan backoff con jitter.
- **Lease por hilo en la cola** (`apps/api/src/modules/ai-analysis/mdd/mdd-job-error.util.ts`): `LOCK_UNAVAILABLE` es reintentable en jobs de pipeline (máx. 2 intentos); `LEASE_LOST` y `MddPersistBlockedError` no. Los turnos de chat se encolan con `attempts: 1`.
- **Dual approval solo como hallazgo** (`apps/api/src/modules/ai-analysis/utils/mdd-sanitize/cross-consistency.ts`): se detecta y se reporta; el borrador ya no se reescribe.
- **Breaking: migración obligatoria antes del código.** `Stage.mddLeaseFence` (`20261103120000_stage_mdd_lease_fence`). Aplicarla antes de desplegar; durante el rollout las réplicas antiguas escriben sin fence.
- **Breaking: presupuestos validados al arrancar.** Un `LANGGRAPH_MDD_*_BUDGET_MS` que no sea entero ≥ 15000 impide arrancar la API (`apps/api/src/config/env.schema.ts`).
- **Breaking: el lock exige Redis operativo en producción.** Con `REDIS_URL` obligatoria, si Redis no está listo el turno falla con `LOCK_UNAVAILABLE`. Un turno de chat (`attempts: 1`) termina con `error` sin reintento; un job de pipeline reintenta una vez.
- **Modos de sección con lease** (`ai-analysis.service.ts`, `runMddGenerationJob`): `section`, `section-pipeline` y `upstream-sync` toman el mismo lease que el chat antes de escribir. La regeneración de una sección se pide con `POST /ai-analysis/mdd/jobs` y `mode: "section"`.
- **Reglas de Mermaid retiradas o acotadas** (`packages/shared-types/src/mermaid.ts`, ADR 0002, addendum): 13 reglas del registro retiradas y 3 acotadas. Los válidos del corpus que cambian pasan de 67 a 1 (`spec-054`). El suelo de reparación `REPAIR_BASELINE_MIN` baja de 30 a 29 de 58.
- **Presupuesto del Auditor de deadline real** (`mdd-auditor.node.ts`): el presupuesto es el tope total del nodo, no un tope por invocación. La entrada de `.env.example` documenta las cuatro variables.
- **Oráculo de preservación Mermaid** (`apps/api/src/modules/mermaid-oracle/mermaid-corpus.spec.ts`): `PRESERVATION_KNOWN_CHANGES` registra hoy **1 válido** que cambia (`spec-054`, `par ticipant`), no los 66 de la viñeta anterior. Con `MERMAID_PRESERVATION_STRICT=1` solo falla ese caso, en sus 4 etapas.
- **Eval: `infraDegraded` excluye las salidas `invalid`** (`apps/api/src/modules/ai-analysis/eval/mdd-eval-runner.ts`): la corrida se marca como infra degradada solo si más del 20 % de los casos quedan sin nota por causas de infraestructura. `auditorInvalidCount` cuenta las salidas de calidad aparte.
- **Telemetría por resultado** (`apps/api/src/modules/ai-analysis/utils/mdd-llm-retry.util.ts`, `manager-llm-turn.ts`): el presupuesto agotado queda como `timeout`, una salida del Manager fuera de esquema como `invalid` y una cancelación durante el backoff como `abort`.
- **Tarifa y coste en el resumen de tokens** (`apps/api/src/modules/ai-analysis/token-usage/token-usage.service.ts`): `failedCalls`, `estimatedCalls` y `costUnknown` se suman por documento y modelo. Las filas fallidas cuentan como llamadas con coste 0 y no se facturan.

### Removed

- **API pública de `@theforge/shared-types`**: `looksLikeJsonFlattenFlowchart`, `webhookSyncFlowchartBody`, `repairFlattenedWebhookFlowchart` y `repairFlowSectionsToMermaid` (con el archivo `repair-flow-sections.ts`).
- **Símbolos internos de `apps/api`**: `fixDualApprovalSchemaInDraft` (`utils/mdd-sanitize/cross-consistency.ts`) y la constante `RELATION_LABELS` (`utils/mdd-diagram-suggestions.ts`), con sus etiquetas fijas de relación.
- **Reglas de cliente** (`packages/shared-types/src/repair-pasted-markdown.ts`, `mermaid.ts`, `repair-collapsed-sql.ts`): Odoo, OBP4MO, tablas espejo, títulos fijos («Feature candidates», «Riesgos y mitigaciones», «Esquema SQL», «Flujo de sincronización», «Endpoint de recepción»), «Translation/Alpha/Execution/… Engine» y la detección de prosa filtrada como «El usuario» o «Al cargar».
- **Breaking: endpoint `POST /ai-analysis/mdd/stream/regenerate-section`** (`apps/api/src/modules/ai-analysis/ai-analysis.controller.ts`). Usar `POST /ai-analysis/mdd/jobs` con `mode: "section"`. `streamMddRegenerateSection` queda como método interno de los jobs.
- **Exports de `@theforge/shared-types`**: `normalizeErDiagramPgTypes`, `repairSequenceArrowParties`, `normalizeSequenceActivationOrder` y `erDiagramHasPkFkComma`. No tenían consumidores o quedaron sustituidos por el registro de reglas.
- **Reglas de Mermaid del registro**: `strip-comments`, `graph-to-flowchart`, `er-drop-default-attr`, `er-pg-types`, `sequence-declare-participants`, `sequence-arrow-parties`, `sequence-activation-pairs`, `sequence-activation-order`, `br-self-closing`, `inline-label-quoting`, `quoted-label-cleanup`, `sequence-repair-line` y `quote-flowchart-chinese-labels` (ADR 0002, addendum).
- **Rama muerta `manager`/`resume` de `runMddGenerationJob`** (`ai-analysis.service.ts`): esos modos van por `runMddChatTurn`.

> **Seguridad lote 1: aislamiento por proyecto, autenticación que falla cerrado y arranque validado** — Primer lote de la auditoría de seguridad del 2026-11-02 (`docs/seguridad/auditoria-2026-11-02-app-infra.md`). Cierra el IDOR por proyecto, la fuerza bruta del OTP, el JWT compartido del servidor MCP y la falta de revocación de sesiones, y hace que la API y el entrypoint fallen al arrancar si falta un secreto. Rompe contratos y exige pasos operativos antes del deploy (ver `docs/handoffs/2026-11-02-seguridad-lote1-handoff.md`). ID-102 queda parcial (dominio de Adminer en Dokploy y literal en el `Dockerfile` raíz) y ID-109 parcial (los JWT siguen durando 7 días).

### Added

- **Autorización por proyecto** (`apps/api/src/common/access/`, con README): política pura `canAccessProject` con niveles `read | contribute | spend | manage`; `ProjectAccessService`, `ProjectAccessGuard` y los decoradores `@ProjectScoped` y `@ProjectAccessExempt(motivo)`. `route-coverage.spec.ts` deniega por defecto: toda ruta con proyecto debe estar decorada o exenta, y la lista `PENDING` está vacía. Decisión en `docs/adr/0001-autorizacion-por-proyecto.md`.
- **Validación del entorno al arrancar** (`apps/api/src/config/env.schema.ts`, con README nuevo): zod con reglas de producción para `JWT_SECRET` (≥ 32 caracteres, sin literales conocidos), `DATABASE_URL`, `REDIS_URL`, `TOKEN_MASTER_KEYS` y `CORS_ORIGINS` si el rol sirve HTTP. Añade `THEFORGE_RUNTIME_ROLE` (`all | http | worker`) y `TRUST_PROXY` (default 1).
- **Revocación de JWT** (`User.tokenVersion`, migración `20261102210000_add_user_token_version`, `packages/database/scripts/safe-schema-sync.sql`): los tokens llevan el claim `tv`. `JwtStrategy` relee rol y email de la BD, con caché de 30 s (`jwt-user-cache.ts`).
- **Autorización de jobs** (`apps/api/src/modules/projects/job-access.util.ts`, `getJobAccessRef` en las tres colas): consultar exige `read` sobre el proyecto del job; cancelar, quien lo encoló o quien tiene `manage`.
- **Secret MCP por petición** (`packages/mcp-server/src/mcp-api-client.ts`): `runWithMcpSecret` (AsyncLocalStorage) y caché de tokens por `sha256(secret)`. No hay JWT global compartido.
- **Variables documentadas** en `.env.example`: `POSTGRES_PASSWORD` (obligatoria en compose) y `TRUST_PROXY`; `JWT_SECRET` queda marcada como obligatoria en producción.

### Fixed

- **IDOR por proyecto** (ID-103, `apps/api/src/modules/`): 150 declaraciones de `@ProjectScoped` (y 16 `@ProjectAccessExempt` con motivo) en `projects`, `integration`, `sessions`, `ai-analysis`, `ai-orchestrator`, `agent-supervisor`, `change-log`, `documentation-gap`, `legacy-flow`, `change-interview`, `plugins`, `ui-screens`, `theforge` y `ai`. Los hilos de Fase 0 y de auditoría quedan ligados al proyecto. `resolve-forge-project-for-ariadne` solo busca entre proyectos propios o `SHARED`; `generation-summary` filtra por lectura y admite como máximo 500 ids; `GET /sessions/:id` exige acceso actual al proyecto. `convergeWebhookSecret` solo lo recibe el dueño: `GET /projects/:id` y `GET /sessions/:id` devuelven `null` a colaboradores (ID-206).
- **Escalada admin → super_admin** (ID-108, `apps/api/src/common/roles.ts`, `auth.service.ts`): solo un `super_admin` asigna o quita `super_admin`, crea o modifica a uno, y nadie cambia su propio rol. Asignar el mismo rol no revoca sesiones.
- **JWT no revocable y rol tomado del token** (ID-109, `jwt.strategy.ts`, `auth.service.ts`): el rol y el email se leen de la BD; rotar el secret MCP, cambiar el rol o cambiar el email revoca los JWT previos.
- **JWT por defecto** (ID-101, `apps/api/src/config/env.schema.ts`, `apps/api/docker-entrypoint.sh`): la API y el entrypoint fallan en producción si `JWT_SECRET` falta, tiene menos de 32 caracteres o es un literal del repo. `docker-compose*.yml` lo exige con `${JWT_SECRET:?}`.
- **Adminer y contraseña de Postgres** (ID-102, `docker-compose.yml`, `docker-compose.coolify.yml`, `docker-compose.local.yml`): `POSTGRES_PASSWORD` y `JWT_SECRET` no tienen default; Adminer va al perfil `tools` y fuera de `dokploy-network`.
- **Fuerza bruta de OTP** (ID-105, `apps/api/src/modules/auth/auth-redis.store.ts`, `auth-rate-limit.guard.ts`): el OTP vive en Redis; cinco fallos descartan el código; la comparación usa `timingSafeEqual` y las operaciones son Lua atómicas. En producción sin Redis responde 503. Las rutas de auth limitan por IP y por email y responden 429 con `Retry-After` (`otp/request`, `otp/verify`, `mcp-login`, `sso/login`, `forgeops/provision-user`, `register-first-admin`); `mcp-login` limita además por `sha256(secret)`.
- **JWT global del servidor MCP** (ID-106, `packages/mcp-server/src/index.ts`, `mcp-api-client.ts`): cada petición usa su propio secret; ante un 401 hay un único reintento con login fresco.
- **`otp_dev_expose_code` en producción** (ID-113, `apps/api/src/modules/auth/otp-dev-expose.util.ts`): en producción el código nunca se expone, aunque el ajuste esté activo.
- **Sesiones de entrevista legacy sin dueño** (ID-118, `apps/api/src/modules/legacy-flow/change-interview.controller.ts`): quedan ligadas al proyecto y con nivel por ruta.
- **Ids de job secuenciales** (`mdd-queue.service.ts`, `deliverables-queue.service.ts`, `legacy-deliverables-queue.service.ts`): cada job recibe un id con prefijo (`mdd-`, `deliv-`, `legacy-`) y un UUID.
- **Stream SSE de entregables** (`apps/api/src/modules/projects/deliverables-sse.util.ts`): se cierra al desconectarse el cliente, termina en `completed`, `failed` o `unknown`, y tiene tope de 6 h.
- **Estado `failed` de BullMQ** (`apps/api/src/modules/ai-analysis/mdd/mdd-queue.service.ts`): `failed` es terminal; antes se devolvía `retrying` mientras quedaban reintentos.

### Changed

- **Jobs denegados responden 404** (`apps/api/src/modules/projects/job-access.util.ts`): toda denegación de `GET` y `DELETE` de un job responde `404 Job no encontrado` (antes 400 o 403). `GET` y `DELETE` de `/projects/jobs/:jobId` también resuelven jobs MDD.
- **Otros 400 pasan a 404**: `GET /ai-analysis/mdd/jobs/:jobId` (job no encontrado), `GET /ai-analysis/phase0/state/:threadId` (thread no encontrado) y las sesiones de entrevista legacy (`Session not found`).
- **Regenerar el secret MCP** (`POST /auth/mcp-secret/regenerate`) devuelve `{ mcpSecret, accessToken }`; el `accessToken` nuevo evita que la sesión web se cierre. Rotar el secret, cambiar rol o email revoca los JWT previos.
- **Auth con nuevos 429 y 503**: 429 con `Retry-After` en las rutas de OTP, `mcp-login`, SSO, ForgeOps y registro del primer admin; 503 en producción si no hay Redis.
- **Colaboradores de `SHARED` no gastan LLM**: `POST /sessions/:id/chat` (siempre), `POST /sessions/:id/messages` con imágenes, `welcome`, aprobar gaps (`documentation-gap`), `import-handoff`, `promote-to-stage` y los `generate-*` exigen `spend`, que solo tiene el dueño; el resto responde 403 `PROJECT_LEVEL_FORBIDDEN`. La web omite ese 403 en la bienvenida (`apps/web/src/store/workshop/slice-session-chat.ts`).
- **Constructores de auth**: `AuthService` recibe `AuthRedisStore` y `JwtUserCache`; `AuthRedisStore` recibe `ConfigService`. Afecta a los tests que instancian estos servicios.
- **Operación (breaking)**: `JWT_SECRET` (≥ 32) y `POSTGRES_PASSWORD` son obligatorios en Dokploy, Coolify y local. En un volumen de Postgres existente hay que ejecutar `ALTER USER theforge PASSWORD '<valor>'` antes del deploy, quitar el dominio público de Adminer y aplicar la migración `tokenVersion`. Detalle en el handoff.

> **Auditoría global 2026-11-02** — Seis pasadas de solo lectura (QA, harness IA, backend, frontend, arquitectura, seguridad) sobre `master` bfb3b21f. Sin cambios de código.

### Added

- **Informe consolidado** `docs/handoffs/2026-11-02-auditoria-global.md`: estado real de QA (lint sin `eslint.config`, CI parcial), fortalezas, bugs verificados (flowcharts válidos sustituidos por un webhook inventado en `mermaid.ts`, Auditor que puntúa 0 a documentos completos, carrera `cross_consistency_checker`/`diagram_injector` en el grafo one-shot, IDOR por falta de guard de proyecto, `JWT_SECRET` por defecto, cola offline de la web que pisa contenido), oportunidades priorizadas y decisiones abiertas.
- **Auditoría de seguridad app + secretos + infra** `docs/seguridad/auditoria-2026-11-02-app-infra.md` (ID-101..ID-125).

> **Eval MDD: el pipeline recibe el brief aunque el caso tenga DBGA** — Las expectativas de cada caso (entidades, capacidades) salen del brief, pero con DBGA el pipeline solo recibía el benchmark. En tres casos el DBGA cubría entre 12% y 24% del brief, así que las entidades y rutas pedidas nunca llegaban al modelo.

### Fixed

- **Entrada del eval con brief y DBGA** (`apps/api/src/modules/ai-analysis/eval/mdd-eval-runner.ts`): `buildEvalDbgaContent` antepone el DBGA al brief completo; sin DBGA la entrada sigue siendo la idea del usuario. Cubierto en `mdd-eval-runner.spec.ts` y documentado en `apps/api/eval/mdd/README.md`.

> **Specs preexistentes en verde** — La suite de la API tenía 14 fallos en master, casi todos por specs desalineados con código vigente o con imports que no existían. Se corrigen los specs y dos defectos reales de código.

### Fixed

- **Coma tras abridor de array en JSON pegado** (`packages/shared-types/src/repair-mdd-format.ts`): `"applications": [` seguido de `{` recibía una coma (`[,`); ahora un abridor de array no es un elemento sin coma.
- **Une fences JSON partidas** (`packages/shared-types/src/repair-pasted-markdown.ts`): un bloque `json` incompleto se une con el siguiente sin dejar el cierre en medio; un bloque completo conserva el comportamiento anterior.
- **Tareas sin timestamp no se reemplazan** (`packages/shared-types/src/merge-tasks-json-idempotent.util.ts`): sin `generatedAt` válido en el existente se hace merge y se conservan las tareas `done`; solo reemplaza un incoming con fecha más reciente.
- **Extractor de edge cases en el último bloque** (`apps/api/src/modules/ai/utils/legacy-as-is-spec.util.ts`): el regex usaba `\z` (la letra "z" en JavaScript) en lugar de `$`, así que §5 sin sección posterior no devolvía casos.

### Changed

- **Specs alineados al comportamiento vigente**: `mdd-section5`, `mdd-high-pipeline-phases` y `project-integration` pasan a `node:test` con `assert` (no dependían de `vitest`); la reparación de Node §2↔§7 se prueba como ya alineado; la pestaña Arquitectura (congelada por SSOT) no pide `---FIN_ARCH---`; `llm_configs` se filtra como ruido de plataforma fuera de alcance chat/LLM; `software_architect` arrastra `architect_critic` y `format_after_architect`; el default de `langgraph_recursion_limit` es 50; la alineación SDD se prueba como punto fijo; el límite de W4 es explícito en el test.

> **Eval MDD: segunda corrida — una sola semántica de fences, §4 que ya no se pierde en chunks y coste medible** — La segunda corrida (1/12 aprobados) mostró en `clinica-citas-historial` estructura 44 con §4–§7 "ausentes" aunque §5–§7 existían. No era el semáforo del eval: el pipeline contaba ocurrencias de ``` (paridad), el gate buscaba encabezados sin mirar fences y la rúbrica aplicaba CommonMark por líneas, igual que los renderers. Con un ```sql sin cerrar seguido de ```mermaid y ```TechnicalMetadata pegados, la "reparación" por paridad insertaba un ``` antes de `## 5.` que en CommonMark abría un bloque y se tragaba §5–§7. Además la ruta HIGH descartaba en silencio los chunks de §4 cuyos endpoints no venían como `### METODO /ruta`, y el coste seguía en $0.00 sin que el harness pudiera decir por qué.

### Fixed

- **Semántica única de fences** (`apps/api/src/modules/ai-analysis/utils/mdd-sanitize/fence-scan.util.ts`, nuevo): `scanMarkdownFences` y `normalizeMarkdownFences` (CommonMark por líneas, idempotente) reparan cierre pegado (`A --> B```), opener pegado a prosa (`firma.```sql`), opener anidado con lenguaje dentro de un bloque abierto, heading canónico §1–§7 o `###` de artefacto dentro de un bloque, y bloque abierto al EOF. `section-fence.util.ts` (`findH2HeadingMatch`, `indexOfNextH2OutsideFenced`, `indexOfNextSectionBoundaryOutsideFenced`, `closeUnclosedFencesBeforeCanonicalH2`, `closeTrailingUnclosedFences`, `ensureDocumentFenceParity`) y `stripEmptyBareCodeFences` (`persist-format.util.ts`) dejan de contar ocurrencias y usan el scan, con la misma API pública. En `persist-pipeline.ts`, `repairNestedJsonFencesInDraft` corre antes del normalizador (cuenta profundidad de ```json anidados).
- **Delivery gate alineado con el renderer** (`utils/mdd-delivery-gate.util.ts`): `extractSectionBody` ignora encabezados dentro de un fence y un blocker nuevo avisa "Bloque ``` abierto (lang, línea) se traga los encabezados §N…" o "Documento termina con bloque ``` sin cerrar". Es red de seguridad: la normalización corre antes.
- **§4 en la ruta HIGH con chunks** (`utils/mdd-api-contracts-chunk.runner.ts`, `mdd-api-contracts-chunk.util.ts`): `normalizeEndpointHeadingsForChunkMerge` convierte `#### METODO /ruta`, `**METODO /ruta**`, `**METODO** \`/ruta\``, viñetas y filas GFM a `### METODO /ruta`; el cuerpo del chunk se acepta también por `CONTRATOS_HAS_ENDPOINTS`; log por chunk `[MDD:ApiContractsChunks]` y, si §4 no queda persistible tras el fan-out, un único reintento sin chunking con `baseFn`. `mergePostCriticParallelResults` avisa `[MDD:PostCriticMerge] §4 ausente tras api_contracts`.
- **Coste $0.00 diagnosticable** (`eval/mdd-eval-runner.ts`): sin filas de `TokenUsage` el auditTrail lo dice explícitamente (verificar el commit del worker con el `gitSha` del resumen), coste y tokens quedan sin valor en lugar de 0, y los agregados `totalCostUsd`/`totalLlmCalls` son `null` cuando ningún caso tiene uso y suman solo los casos con uso.

### Added

- **Rúbrica del eval**: detalle "§N: encabezado dentro de un bloque de código abierto (lang X, abierto en línea L)" cuando una sección sale ausente por un fence; la rúbrica importa el scan compartido en vez de uno propio.
- **Specs**: `fence-scan.util.spec.ts` (golden con la secuencia real de la clínica), `mdd-api-contracts-chunk.runner.spec.ts` (chunks con `####`, fallback sin chunking, ruta canónica) y `mdd-eval-nest-deps.spec.ts` (el contexto de tokens llega a cada paso del generador del eval, incluidas promesas creadas en un paso y resueltas en otro).
- **Handoff** `docs/handoffs/2026-11-02-eval-mdd-run2-handoff.md` con el diagnóstico y los lotes ejecutados.

> **Mermaid: parser real como oráculo y reparación que no rompe válidos (Fase 1)** — La reparación regex de Mermaid se aplicaba sin condición, hasta ~10 veces entre API y web, y corrompía diagramas válidos: 13 de los 206 válidos del corpus de 267 (classDiagram 6/6, flowcharts con rombo en línea propia, `A --> B --> C`, `[[ ]]` y `[( )]`). Las reparaciones de Markdown eran ciegas a los fences y partían `||--|{`; 25 diagramas válidos perdían su fence en la API, la web dejaba el error pegado al bloque, Excalidraw pisaba la configuración de mermaid y ningún test corría contra el parser real ni en CI. Regla de oro: si el parser acepta el original no se toca; solo se repara lo que el parser rechaza, y la reparación se acepta únicamente si parsea. La API sigue reparando sin parser en runtime (la garantía la da el spec de corpus en CI); el oráculo en runtime y la regeneración validada van en la Fase 2.

### Fixed

- **Reglas destructivas de `mermaid.ts` acotadas al rechazo del parser** (`packages/shared-types/src/mermaid.ts`): `ensureErDiagramHeader` solo antepone `erDiagram` si no hay cabecera y hay relaciones o entidades ER (un `B{¿Válido?}` de flowchart ya no se convierte en ER); `ensureSequenceDiagramHeader` no actúa si la primera línea ya es una cabecera; en classDiagram ya no se añade `+` a miembros sin visibilidad (`normalizeClassDiagramVisibility` sale del pipeline) y `Class` pasa a `class`; el contador de `subgraph`/`end` se recalcula tras reparar `subgraph_ID`; `splitFlowchartMultiEdgeLines` solo parte aristas concatenadas por espacios, así que `A --> B --> C` y `S5 & SEC --> M` no se tocan; las etiquetas de flowchart ya no se recortan a 120 caracteres; `quoteFlowchartSpacedLabels` no toca `[[ ]]`, `[( )]`, `[/ /]` ni `[\ \]`; los ids con espacios se corrigen solo donde Mermaid espera un id (inicio de línea o tras flecha o `&`), nunca dentro de una etiqueta; `create participant` y `destroy` no se vuelven a declarar; `normalizeErCardinalityNotation` solo reescribe notaciones que el parser rechaza; el front-matter y las directivas `%%{init}%%` se conservan; las palabras de bloque (`alt`, `opt`, `else`, `critical`, `break`, `par`, `end`) no se toman como ids; `sanitizeFlowchartNodeIds` y `guardFlowchartSelfEdges` salen del pipeline porque rompían `1A` y `A --> A` válidos; `normalizeMermaidInDocument` ya no degrada fences a prosa.
- **Reparaciones de Markdown fence-aware** (`packages/shared-types/src/markdown-table.ts`, `repair-pasted-markdown.ts`, `apps/api/src/modules/ai-analysis/utils/mdd-sanitize/persist-pipeline.ts`): `repairProseGluedTableLines` y `repairCollapsedPipeTables` no tocan líneas dentro de fences, así `ORDERS ||--|{ ORDER_ITEMS : contains` sobrevive; `repairPromoteBareSectionHeadings` y las reparaciones de párrafos ASCII no envuelven ni promueven contenido de un ` ```mermaid ` (caso sankey); `repairLooseMermaidTextAndJsonCommas` quita `]text` solo dentro de fences mermaid y como palabra completa, y las comas sueltas de JSON solo en prosa y en fences json, nunca en mermaid o sql.
- **Fences de Mermaid que ya no se pierden en la API** (`apps/api/src/modules/engine/mdd-pre-render.ts`): `mermaidBlockHasUsableStructure` exige una cabecera reconocida (la arista solo en flowchart y graph); el cierre del fence se emite siempre, y un fence sin cerrar termina en el siguiente fence con lenguaje sin consumirlo, así un ` ```sql ` vecino no queda dentro; `stripInvalidMermaidFences` degrada a prosa solo un cuerpo sin cabecera; `sanitizeMermaidBlock` ya no llama a `ensureErDiagramHeader`.
- **ER localizado por cabecera** (`apps/api/src/modules/ai-analysis/utils/mdd-diagram-suggestions.ts`): `replaceErDiagramBlock` y `upsertErDiagramBlock` buscan el fence cuyo cuerpo empieza por `erDiagram` en vez de reemplazar el primer ` ```mermaid ` de la sección; con un flowchart antes, el ER ya no desaparece ni se duplica.
- **Auditoría sin falsos diagramas sueltos** (`apps/api/src/modules/engine/mdd-quality-audit.util.ts`): `detectBareMermaidBlocks` ignora las líneas dentro de un fence (apertura, cuerpo y cierre).
- **Web: el error no queda pegado** (`apps/web/src/components/mermaid-render.ts`, `MarkdownMermaid.tsx`): el bloque se remonta con `mermaidKey` sobre todo el contenido (antes solo los primeros 256 caracteres), así que cualquier edición limpia el error; el estado se modela con un reducer puro.
- **Web: el error muestra el mensaje real** (`MarkdownMermaid.tsx`): el panel enseña el mensaje del parser (recortado) y el código original, nunca una reparación.
- **Web: "Reparar" validado por el parser** (`apps/web/src/components/mermaid-render.ts`, `mermaid-render-prep.util.ts`): reintenta con hasta 6 candidatos de `proposeExtendedMermaidRepairs` y solo acepta lo que el parser valida; se deshabilita sobre el mismo texto ya probado (`extendedTried`). "Regenerar con IA" envía el contenido y el error del parser, pero `POST /ai/mermaid/regenerate` todavía no lo consume (regeneración validada: Fase 2).
- **Web: configuración de mermaid no pisada por Excalidraw** (`apps/web/src/lib/mermaid-runtime.ts`, `lib/mermaid-excalidraw-convert.ts`, `ExcalidrawDiagramBlock.tsx`): toda operación pasa por una cola exclusiva que aplica `initializeMermaidFor` antes de ejecutarse, y la conversión a Excalidraw restaura la configuración web al terminar. La promesa de carga de mermaid no se cachea si falla y los `div#d<id>` que deja un render fallido se eliminan.
- **Web: heurísticas de sintaxis eliminadas** (`mermaid-render-prep.util.ts`, `mermaid-fix.util.ts`): sale `normalizeMermaidSequenceSyntax` (reescribía líneas de secuencia como notas y `-->` como `-->>`), el aplanado de tabs e indentación, y `mermaid-fix.util.ts` con su spec; `assessMermaidFixStrategy` ya no interviene en el render.
- **Visor sin remontajes** (`apps/web/src/components/MddViewer.tsx`): `components` es constante de módulo, así que editar un párrafo ya no remonta todos los diagramas de la sección.
- **Specs de Mermaid en verde** (`apps/web`, `packages/shared-types`): los tres specs que importaban `vitest` (no instalado) pasan a `node:test`; la suite web pasa 262/262 (antes 171/174); se corrigen 5 aserciones obsoletas de `mermaid-document.spec.ts` y `mermaid-repair-advanced.spec.ts`.

### Added

- **Contrato del oráculo** (`packages/shared-types/src/mermaid-oracle.ts`, subpath `@theforge/shared-types/mermaid-oracle`, sin dependencia de `mermaid`): `MermaidParser`, `MermaidParseResult` (`ok` | `invalid` | `unavailable`), `MermaidResolution` (`original` | `repaired` | `invalid` | `unverified`), `resolveMermaidWithOracle` (tope de intentos y `AbortSignal`), `proposeMermaidRepairs`, `resolveMermaidBlocksInDocument` y `findTopLevelFences`. `unavailable` nunca se trata como diagrama inválido.
- **`formatDocumentMarkdown(text, { mermaid: "preserve", onMermaidReinserted })`** (`packages/shared-types/src/format-document-markdown.ts`): los fences ` ```mermaid ` de nivel raíz se enmascaran y se restituyen byte a byte; `onMermaidReinserted` avisa si un marcador desapareció. El modo por defecto sigue siendo `normalize`.
- **Exports de cabeceras y fences**: `isMermaidDiagramHeaderLine`, `splitMermaidPreamble` y `startsWithMermaidDiagramHeader` (`mermaid.ts`); `scanFenceRanges` y `fencedLineMask` (`markdown-table.ts`).
- **Runtime y render en web**: `lib/mermaid-runtime.ts` (cola exclusiva, timeouts, `initializeMermaidFor`), `lib/mermaid-excalidraw-convert.ts`, `components/mermaid-render.ts` (hook `useMermaidRender` y reducer con estados `idle`, `loading`, `ready` con origen `original`, `repaired` o `unverified`, y `error`) y `components/mermaid-fit.util.ts` (encaje y límites de pan y zoom).
- **Pruebas contra el parser real** (`apps/api/src/modules/mermaid-oracle/`): `node-mermaid-parser.ts` (jsdom y mermaid 11.15.0, solo para pruebas), corpus de 267 diagramas con el veredicto de Chrome, `mermaid-corpus.spec.ts` (10 etapas sobre los válidos, idempotencia `f(f(x)) === f(x)`, suelo de reparación de inválidos `REPAIR_BASELINE_MIN = 30`, `MERMAID_CORPUS_STRICT=1` para ver los rojos) y `scripts/mermaid-oracle-concordance.mjs` (jsdom contra Chrome; no corre en CI).
- **Runner de specs** en `packages/shared-types` y `apps/web` (`scripts/run-tests.mjs`): descubre los specs sin globs del shell y acepta `--test-path-pattern`.

### Changed

- **Vista por defecto de diagramas = SVG** (`apps/web/src/components/mermaid-diagram-type.util.ts`): `defaultMermaidViewMode` devuelve `svg` para todos los tipos. Excalidraw sigue como toggle para flowchart, erDiagram, sequenceDiagram y classDiagram (`isExcalidrawSupported`); solo flowchart y sequence producen elementos nativos (`isNativeExcalidraw`).
- **Una sola lista de cabeceras** (`packages/shared-types/src/mermaid.ts`): `MERMAID_BODY_START` sale; `MERMAID_DIAGRAM_HEADER_LINE` la reemplaza en `validateMermaid` y `looksLikeMermaidDiagramBody` y reconoce C4, sankey, block, architecture, packet, zenuml, kanban, radar y treemap.
- **Tope de intentos del oráculo**: `resolveMermaidWithOracle` usa `maxAttempts` = 5 por defecto (`DEFAULT_MAX_ATTEMPTS`).
- **Dependencias fijadas**: `mermaid@11.15.0` exacto en `apps/web` (antes `^11.12.2`) y en `apps/api` como devDependency; `jsdom@26.1.0` como devDependency de `apps/api` (solo pruebas); `tsx` como devDependency de `packages/shared-types`.
- **Build de la API**: `node-mermaid-parser.ts` y `__fixtures__` quedan fuera de `tsconfig.build.json`; el parser lanza si se carga en el hilo principal con `NODE_ENV=production`.
- **CI** (`.github/workflows/ci.yml`, job `agent-governance`): corren los specs de Mermaid de shared-types, el oráculo y pre-render de la API y la suite web completa. El paso `queueAndPoll web spec` queda cubierto por la suite web.

Pendiente (Fase 2 y 3): oráculo en runtime de la API con worker y timeout, gate con contador, regeneración validada con el error del parser, unificar los escáneres de fences, retirar `@mermaid-js/mermaid-cli`, subir mermaid a 11.17.x y reglas por tipo de diagrama.

> **Eval MDD: primera corrida real y correcciones del medidor** — La primera ejecución de los 12 casos (0/12 aprobados) mostró tres ceros falsos del medidor, no del generador: entidades en 0 porque la rúbrica cortaba §3 en los subencabezados `## 3.1`, "Auditor" tomado del porcentaje integral del panel, y tokens en 0 por generar fuera del contexto de registro. El mismo corte en `## N.M` existía en validadores del pipeline. Además, en despliegues con API y worker separados el markdown generado no era visible para la API.

### Fixed

- **Rúbrica del eval** (`eval/mdd-eval-rubric.ts`): una sección termina solo en `# `, en `## Título` sin número o en `## K.` con K distinto; `## N.M` es subsección. Entidades y capacidades con fallback a todo el documento y línea de diagnóstico (fences en §3, CREATE TABLE en §3 y en el documento, rutas en §4 y en el documento); fences SQL en cualquier capitalización o sin etiqueta con CREATE TABLE. Nuevo fixture con subsecciones.
- **Runner del eval** (`eval/mdd-eval-runner.ts`, `mdd-eval-nest-deps.ts`, `ai-analysis.service.ts`): el evento `done` de los streams MDD incluye `auditorScore` y `auditorRan`; el runner ya no usa `precision` como score del Auditor; la generación corre dentro de `runWithTokenUsageContext` (antes solo lo hacía la ruta de jobs) y el uso de tokens se lee antes de borrar el proyecto, con reintento mientras no haya filas.
- **Markdown del eval sin volumen compartido** (`eval/mdd-eval-artifact-store.ts`, nuevo): cada `<caseId>.md` se guarda también en Redis (`theforge:mdd-eval:md:<runId>:<caseKey>`, 7 días, `MDD_EVAL_ARTIFACT_TTL_SECONDS`); la API sirve disco primero y Redis después, y «Ver MDD» deja de salir deshabilitado cuando `theforge-api` y `theforge-worker` corren en contenedores distintos.
- **Validadores del pipeline no cortan en `## N.M`** (`utils/mdd-sanitize/section-fence.util.ts`, `section-merge.ts`, `contratos-format.ts`, `mdd-markdown-to-structured.ts`, `mdd-diagram-suggestions.ts`, `mdd-component-diagram.util.ts`): `getSectionBody` infiere el número de sección y termina solo en el siguiente encabezado canónico (fence-aware); `validateMddStructure`, `extractSection3Body`, `extractContratosBody`, `ensureContratosSection`, la hidratación de `mddStructured`, la regeneración del diagrama ER y el diagrama de componentes ven las subsecciones `## 3.1 Esquema SQL` / `## 4.1 Endpoints`. Antes un MDD con subsecciones podía dar falsos "§4 sin endpoints" o perder el SQL al hidratar.

> **Cirugía del harness III — theforge como sistema principal** — Auditoría forense propia de theforge (grafo, gate, Manager, nodos escritores, cola y semáforo) y corrección de los 16 puntos reportados, ejecutada en seis frentes con archivos disjuntos. Objetivo: que un documento válido no sea rechazado por reglas regex, que el bucle de auto-reparación progrese o se detenga, que el chat no pierda trabajo ni gaste tokens tras una desconexión, y que el porcentaje del panel sea el del Auditor.

### Fixed

- **Gate de entrega con un solo perfil** (`utils/mdd-delivery-gate.util.ts`, `mdd-delivery-gate-guard.util.ts`, `estimation.service.ts`, `engine/mdd-update-pipeline.service.ts`, `projects/project-deliverable-gate.service.ts`): `resolveDeliveryGateProfile(complexity?)`; sin complejidad se usa el perfil menos estricto y todos los callers (pipeline, panel, 409 de entregables, PATCH) pasan la complejidad del proyecto. `ok` es verdadero exactamente cuando no hay blockers (antes UAT duplicado −5 más "UI/UX genérico" −10 daban 85 < 90 con cero blockers y tres pasadas inútiles del Arquitecto).
- **§4 en tabla GFM es contrato válido** (`mdd-sanitize/contratos-format.ts`, `mdd-sanitize/section-merge.ts`): `isContratosSubstantial` ya no exige ```json; la falta de JSON es warning. Demotidos a warning: §4 HIGH "truncado" (<800 chars / <8 filas), ratio de schemas, §1 "constitución incompleta" por palabras literales, y las heurísticas UNIQUE sin WHERE, LDAP vs hash local, mermaid "suelto" y manifest sin `stack`. El regex de placeholder solo aplica a cuerpos cortos o que empiezan por "Pendiente: <agente>".
- **Bucle del gate que progresa o se detiene** (`utils/mdd-delivery-gate-loop.util.ts`, `nodes/mdd-prepare-output.node.ts`): el sello de §4 usa el mismo predicado que el blocker; `shouldStopDeliveryGateLoop` corta por tope, por fix target `integration` sin blockers de §6/§7, o por fingerprint de blockers idéntico al intento anterior (`deliveryGateBlockersFingerprint`, nuevo en estado). `DELIVERY_GATE_RESET_UPDATE` reinicia las banderas al cerrar el bucle y el Manager las reinicia al empezar cada turno.
- **Reversiones por ratio eliminadas** (`utils/mdd-section-preserve.util.ts`, `contratos-format.ts`, `nodes/mdd-section5.node.ts`): §3 al 50% de tablas, §4 al 50% de filas, §5 al 75% y la "regresión" de contratos ya no restauran una sección por haberse acortado; solo si quedó destruida (sin heading, placeholder o bajo el mínimo). El nodo §5 deja de rechazar su propia salida.
- **Doble arista en `format_after_redactor`** (`graph/mdd-graph.ts`): eliminada la arista estática hacia `cross_consistency_checker` en el grafo con Manager; el Executor ya no corre dos veces por plan. `routeAfterBlackboard` valida `impacted_nodes` del LLM contra el mapa de ramas (`filterBlackboardImpactedNodes`).
- **Caché por nodo** (`checkpoint/node-input-hash.ts`, `node-cache.service.ts`, `mdd-graph.ts` `wrapCache`): hash sha256 del borrador completo (antes 20 000 chars), claves con todos los campos que lee cada nodo (`auditorFeedback`, `currentStepGoal`, `deliveryGateFixTarget`, …), `stableStringify` (la clave anterior perdía `projectId`), nunca se cachean salidas vacías ni con `lastStepFailed`, y se omite el caché dentro del bucle del gate.
- **`lastStepFailed` atraviesa los nodos paralelos** (`utils/mdd-tail-parallel.util.ts`, `nodes/mdd-security-integration.node.ts`, `nodes/mdd-security.node.ts`): `mergeTailParallelResults` y `mergePostCriticParallelResults` propagan `lastStepFailed` y `section5FormatSkipped`; Security marca fallo al caer al placeholder. Completa la cirugía II.
- **Arquitecto**: alcance completo con el tope `full` (65 536 tokens) en vez del de `security` (12 288) (`createArchitectFullLlm`); el stream por alcance (`utils/mdd-scoped-stream.util.ts`) tiene timeout de inactividad, tope duro, AbortSignal, fallback sin streaming y registro de tokens (antes iteraba la Promise de `.stream()` y caía siempre al fallback).
- **Crítico con outline** (`utils/mdd-architect-critic-outline.util.ts`, nuevo): juzga tablas y endpoints completos (nunca un slice de 6 000 chars que partía §3); parse fallido, vacío o timeout → `ok`, sin regeneración.
- **Auditor: el score decide** (`nodes/mdd-auditor.node.ts`, `utils/mdd-auditor-gaps.util.ts`): `critical_gaps` son solo los del LLM; los gaps deterministas van al feedback como `[lint]` y los errores SQL/JSON a `syntax_errors`. APROBADO con score ≥ 85 y las 7 secciones presentes. `truncateDraftForAuditorLlm` es fence-aware y conserva cabeceras de tablas y filas de endpoints.
- **Manager** (`nodes/mdd-manager/*`, `mdd-plan-approval.node.ts`, `utils/mdd-user-brief.ts`, prompts): "ante la duda, delegate"; reply vacío → delegate; el mensaje del usuario viaja a `userInputAccumulated`, `planUserIntent` y la directiva en todas las rutas (incl. delegate → plan_approval, regenerar sección N, caso Benchmark); `classifyPlanResponse` acepta "Me parece bien", "Claro", "Procedan", "sí, procede, no olvides §6" y "sí, pero agrega X" (X se arrastra); respuesta ambigua re-pregunta una vez en vez de tirar el plan; las preguntas del Clarifier se muestran (las dos) antes del END; `clarifier_only` ya no activa `requestQuestionsOnly`; `withTurnReset` reinicia banderas transitorias por turno conservando memoria; ramas muertas y reglas de un cliente (AriadneSpecs, DENUE/INEGI, esquema SSO fijo, `jwt_token`) eliminadas; §5 enruta a `section5`.
- **Memoria entre turnos** (`ai-analysis.service.ts`): el checkpoint ya no se borra en `done`; un hilo nuevo arranca con `initialState`, uno existente recibe solo los campos del turno. `resume` sobre un hilo terminado cae a un turno de Manager con la memoria del checkpoint.
- **Streams con aborto real y persistencia** (`ai-analysis.controller.ts`, `ai-analysis.service.ts`, `utils/mdd-llm-retry.util.ts`, `mdd-llm-stream-invoke.util.ts`, `utils/ndjson-stream.util.ts` nuevo): `signal` llega a `graph.stream`; `invokeLlmWithRetry` respeta la señal (AsyncLocalStorage) y corta reintentos; manager y resume persisten el MDD en servidor antes de `done` con el mismo piso anti-borrado del job (`persistedOnServer` en el evento; la web no repite el PATCH y recarga el proyecto); heartbeat de 15 s en los tres streams.
- **Lock por hilo** (`checkpoint/thread-run-lock.service.ts`, nuevo): Redis `SET NX PX` por proyecto/etapa con renovación, fallback en memoria sin `REDIS_URL`; streams y jobs comparten la clave; `THREAD_BUSY` si hay turno en curso. `ioredis` declarado en el API.
- **Cola** (`mdd/mdd-queue.service.ts`, `mdd/mdd-job-error.util.ts`, `common/bullmq-orphan-recovery.util.ts`): la clave de cancelación ya no se borra tras la preempción (expira o la limpia el worker dueño); la recuperación de huérfanos ya no borra jobs en espera (`removeQueued=false`); timeouts LLM, `GraphRecursionError`, 401/403/429 y hilo ocupado son `UnrecoverableError`; `attempts: 2` con backoff fijo de 15 s.
- **Checkpointer**: `purgeStaleThreads` (14 días, `LANGGRAPH_CHECKPOINT_TTL_DAYS`) cada 6 h en el rol worker bajo advisory lock.
- **Semáforo** (`estimation/*`, `engine/mdd-internal-audit.util.ts`, web): el panel y el modal muestran el score del Auditor cuando el contenido evaluado coincide con el borrador auditado (`auditedDraftHash`), con la métrica integral como secundaria; `mddContent` pesa 0.30 en completitud; `getLiveMetricsForProject` es el único escritor de `Stage.status`; sin lectura de gaps entre etapas; regex con negación ("no se implementa MFA", delegación a Keycloak), passkeys/WebAuthn como MFA, serverless como Node, números en palabras.
- **Mensaje de recursión del flujo MDD** (`utils/dbga-stream-error.util.ts`): ya no se muestra el texto del DBGA sobre competidores en los streams MDD (`MDD_RECURSION_LIMIT`).
- **Integration y Security tolerantes**: `content` string, array suelto y alias `subsecciones`/`titulo` aceptados; "placeholder" o "thinking" dentro de una frase ya no invalidan §6.

### Added

- **Evaluación MDD desde la web** (`Ajustes → Evaluación MDD`, solo administradores; API `ai-analysis/eval/mdd`): lista de casos con detalle, lanzar corrida con concurrencia y «conservar proyectos», progreso en vivo con cancelación, tabla de resultados por caso (rúbrica por dimensión, Auditor, gate, %, duración, coste, MDD generado) y comparación entre corridas. Las corridas se ejecutan en la cola BullMQ `mdd-eval` (en proceso si no hay `REDIS_URL`), usan el proveedor LLM del usuario que las lanza y crean proyectos temporales en el grupo «Proyectos»; estado y resultados persisten en `eval/mdd/results/<runId>` (`run.json`, `summary.json`). El CLI y la web comparten `buildMddEvalDeps`.
- **Conjunto de evaluación de MDDs** (`apps/api/eval/mdd/`, `src/modules/ai-analysis/eval/`, script `pnpm --filter @theforge/api eval:mdd`): 12 casos en español de dominios distintos (3 LOW, 4 MEDIUM, 5 HIGH) con expectativas verificables sin LLM (tablas en §3, endpoints por capacidad en §4, seguridad, infraestructura, menciones en §1, tokens prohibidos de fuga); rúbrica determinista `scoreMddAgainstCase` con ocho dimensiones ponderadas y penalización por fugas; runner que crea proyectos temporales para un usuario con proveedor configurado, genera con el pipeline real, puntúa y agrega score del Auditor, gate, tokens, coste y tiempo en `summary.json`/`summary.md`, con `--compare` entre corridas y `--dry-run` sobre fixtures. Primera forma de medir la precisión de los documentos en vez de inferirla del semáforo.
- **Chat MDD vía cola (resiliente al cierre de pestaña / reinicio de réplica)** (`mdd/mdd-queue.service.ts`, `ai-analysis.service.ts` `runMddChatTurn`, `mdd/mdd-job-events.{util,service}.ts`, `mdd/mdd-queue-job-payload.util.ts`, `mdd/mdd-chat-config.util.ts`, controller; web `store/workshop/helpers/mdd-chat-{event,queue}.ts`, `utils/mddChatJob.ts`, `slice-session-chat.ts`): el turno del chat con Manager corre en el worker BullMQ (`mode: manager` y nuevo `resume`, mismo lease por hilo, `ThreadBusyError` sin reintento, persistencia en `done` igual que el stream, `attempts: 1`). Cada evento (`progress`, `draft`, `interrupt`, `done`, `error`) se relaya a `mdd:job-events:<jobId>` (Redis, TTL 24 h, últimos 3 `draft`; fallback en proceso sin `REDIS_URL`) y se consume con `GET ai-analysis/mdd/jobs/:jobId/events?cursor=N` (NDJSON con `cursor`, heartbeat 15 s). `interrupt` completa el job con `status: "waiting_user"`; la respuesta encola un `resume` sobre el mismo hilo. El Workshop usa el mismo `handleMddChatEvent` con ambos transportes, guarda `{jobId, cursor}` por proyecto+etapa en `localStorage` y reanuda al recargar; cancelar llama al DELETE del job. Flag `MDD_CHAT_VIA_QUEUE` (default `"1"`, `GET ai-analysis/mdd/config`); apagado conserva el NDJSON legacy. `MddJobMode` de shared-types suma `resume`.
- Specs `node:test` del relay (`mdd-job-events.util.spec.ts`), turno de chat (`mdd-chat-turn.spec.ts`), payload `resume` / config (`mdd-queue-job-payload.util.spec.ts`) y web (`utils/mddChatJob.spec.ts`).
- Specs `node:test` en gate, loop, contratos, section-preserve, node-cache, tail-parallel, blackboard, Manager (handlers, plan-approval, user-brief, heurísticas), thread-run-lock, ndjson-stream, job-error, orphan-recovery, checkpoint purge, internal-audit, estimation auditor-hash, critic outline, auditor verdict, scoped stream, integration, security-parse. Dos specs que importaban `vitest` convertidas a `node:test`.

> **Cirugía del harness II — falsos negativos del Auditor y bucles del Executor** — Auditoría forense del bucle de agentes (MaxPrime `feat/harness-surgery` cruzado con theforge). Se eliminan las condiciones que rechazaban documentos válidos o degradaban errores de LLM a "calidad baja": caps deterministas del Auditor, tools que obligaban a re-emitir el MDD completo, `.max(2)` en las preguntas del Clarifier, salto mesh sin tope y nodos escritores que fallaban en silencio.

### Fixed

- **Auditor: caps 79 (payloads §4) y 78 (prefijo `/api/v1` / postgis) eliminados** (`nodes/mdd-auditor.node.ts`). Una §4 en tabla GFM o una API externa documentada sin bloques ```json quedaba capada a 79 aunque el LLM diera 90+; los ejemplos del propio prompt del Arquitecto (`GET /health`, `/auth/jwks`) no cumplían el prefijo. El lint determinista ahora **informa** (issues en feedback, errores SQL/JSON en `syntax_errors`) y no puntúa. Se conserva el único cap estructural: secciones canónicas faltantes (94 + bloqueo de `done`).
- **Auditor lint-first, sin tools** (`utils/mdd-auditor-lint.util.ts`, nuevo): `validate_mdd_structure`, `validate_sql_syntax` y `validate_json_payloads` recibían `mdd_draft` como argumento y el modelo tenía que re-emitir 40-60 KB de markdown en cada tool-call; el proveedor truncaba en su límite de salida y la tool reportaba secciones faltantes / sin payloads sobre un documento incompleto. Ahora estructura + SQL (parser PostgreSQL) + JSON se validan en código sobre el borrador real y el resultado va al prompt. El Auditor pasa de 3-4 llamadas LLM (tool-loop + `forceFinalAnswer`) a **una**. `getMddAuditorTools()` eliminado; `NODE_REQUIRED_TOOLS.auditor` eliminado; prompt §7 reescrito.
- **Clarifier questions-only tolerante** (`utils/mdd-clarifier-questions.util.ts`, nuevo): `questionsOnlySchema` era `.min(1).max(2)`; tres preguntas válidas → ZodError → "¿Cuáles son los objetivos principales del sistema?". `parseClarifierQuestions()` acepta cualquier cantidad (recorta a 2), ítems objeto y prosa con «¿…?». El fallback ya no es genérico: `fallbackClarifierQuestions(auditorFeedback)` deriva preguntas de validación de los gaps del Auditor; las genéricas solo si no hay feedback. Mismo fallback en los 4 puntos del servicio que inyectaban las preguntas genéricas en `interrupt`.
- **Executor: tope de saltos mesh** (`nodes/mdd-executor.node.ts`, `meshJumpCount` en estado): Security/Integration podían emitir `[DIRECTIVE: software_architect]` en cada pasada y el plan reejecutaba architect → format → security → … hasta `recursionLimit` (GraphRecursionError → "Reanuda con un mensaje"). Máximo `MAX_MESH_JUMPS_PER_PLAN = 1` por plan; la segunda directiva se registra y el plan continúa. Spec `mdd-executor.node.spec.ts`.
- **Fallo de escritor no se audita como "calidad baja"** (`graph/mdd-graph.ts` `shouldSkipAuditor`, `nodes/mdd-software-architect.node.ts`, `mdd-integration.node.ts`, `mdd-section5.node.ts`): los bail-out silenciosos (`return {}` tras LLM vacío / sin markdown usable, §7 placeholder, catch de §5) ahora devuelven `lastStepFailed: { node, error }`; el Arquitecto lo limpia al tener éxito. Con `lastStepFailed` el grafo salta el Auditor (puntuar placeholders producía feedback genérico y preguntas genéricas) y el gate de `prepare_output` decide el reintento acotado. El evento `done` incluye `failedStep`.

### Added

- Specs `node:test`: `utils/mdd-auditor-lint.util.spec.ts`, `utils/mdd-clarifier-questions.util.spec.ts`, `nodes/mdd-executor.node.spec.ts`.

> **Cirugía del harness de agentes (LangGraph DBGA + MDD)** — Port selectivo desde MaxPrime (`feat/harness-surgery`) de los puntos que eliminaban falsos negativos en el bucle de agentes: turno final forzado tras agotar las tool-calls, Scout/Critic tolerantes, aprobación de plan por prefijo afirmativo, auto-aprobación de planes triviales, juez único en el % mostrado, Benchmark intacto y purga del hilo LangGraph al limpiar checkpoints. Lo que theforge ya tenía (BullMQ, heartbeat, AbortSignal, timeouts por nodo, `lastStepFailed`, tope de rondas Critic, Auditor sin override del semáforo) no se duplica.

### Fixed

- **Tool loops terminaban sin respuesta final** (`utils/tool-loop.ts`, nuevo): cuando Scout, Auditor DBGA, Auditor MDD, Software Architect, Redactor o `runAgentToolsRound` agotaban `MAX_TOOL_LOOPS` con el último mensaje todavía pidiendo herramientas (o vacío), el nodo caía al fallback estructural / documento sin cambios. `forceFinalAnswer()` añade la instrucción "responde ahora sin herramientas", intenta `tool_choice: "none"` y cae al LLM base; nunca lanza. En el Auditor MDD respeta el presupuesto del nodo.
- **Scout descartaba toda la ronda por un competidor inválido** (`scout.node.ts`): parseo por competidor con `safeParse`, `https://` a dominios sin protocolo, sin `.max(5)` en el schema (recorte con `slice`). `parseScoutCompetitors()` nunca lanza. **Critic** con salida no parseable → `synthesis` en vez de reventar el stream (el tope de rondas ya lo aplica `routeDbgaAfterCritic`).
- **Manager** (`mdd-manager/`): `"listo"` ya no es palabra de parada (el usuario lo usa para confirmar); `isPlanApproval()` acepta "sí, adelante", "ok, procede", "dale", "listo, ejecuta" y rechaza mensajes con señales de modificación ("sí, pero cambia…"); salida del Manager vacía o no parseable → `delegate` (sections inferidas del mensaje si hay borrador; `full_pipeline` si no) en vez del reply genérico "¿En qué más puedo ayudarte?".
- **Juez único en el % mostrado** (`ai-analysis.service.ts`): `estimationOpts()` pasa `auditorGaps` del último estado a `calculateLiveMetrics`, así el porcentaje de interrupt/done es el del Auditor LLM cuando existe y no el semáforo regex.
- **Benchmark intacto** (`manager-context.util.ts`): con Benchmark real, `dbgaContent` deja de mutarse con "Petición: …" / "Usuario: …" / respuestas a preguntas (viven en `userInputAccumulated`); sin Benchmark (placeholder) se sigue anexando como entrada.
- **Checkpoints LangGraph huérfanos** (`clearMddCheckpoint`): además de borrar la fila `agentStateCheckpoint`, llama `PostgresSaver.deleteThread(threadId)` para purgar `checkpoints` / `checkpoint_writes` / `checkpoint_blobs` del hilo.

### Changed

- **Auto-aprobación de planes triviales** (`mdd-plan-approval.node.ts`, `planWillAutoApprove()`): plan de 1 paso, un solo agente escritor en `sections`, o `autoApprove` explícito (tras responder preguntas del Clarifier) → se ejecuta directo en el Executor sin interrumpir; HITL 4.4 queda para planes con varios escritores. El Manager usa la misma regla para no gastar la llamada LLM de análisis de impacto cuando el resumen no se va a mostrar. Nuevo campo `pendingPlanApproval.autoApprove`; `plan_approval` puede ir a `executor`.

### Added

- Specs `node:test`: `utils/tool-loop.spec.ts`, `nodes/scout.node.spec.ts`, `mdd-manager/manager-heuristics.spec.ts`, casos `planWillAutoApprove` en `manager-plan.spec.ts`.

> **Arquitectura Compiler-First & Transición de Cascada Multi-Agente a Grafos Deterministas** — Rediseño integral de la cascada de generación de documentos técnicos para eliminar bucles infinitos, alucinación de especificaciones y consumo descontrolado de tokens. Introduce el **Project Architecture Graph (PAG)** con validación semántica OpenAPI 3.1, compilación determinista sin LLM a Markdown (`DocumentCompiler`), persistencia del AST en `Stage.documentAst`, Circuit Breaker global acotado a 3 intentos máximos y soporte para enfoques metodológicos UX-First y Domain-First.

### Added

- **Project Architecture Graph (PAG) & Validación Semántica OpenAPI 3.1** (`packages/shared-types/src/project-architecture-graph.ts`, 7 tests):
  - Esquema Zod canónico para el grafo de arquitectura de software (`projectArchitectureGraphSchema`): encapsula `stack` tecnológico, `entities` con campos y tipos, `endpoints` con contratos REST, `modules` lógicos y `services` de infraestructura.
  - Validación semántica recursiva OpenAPI 3.1 (`openApiJsonSchema`): verifica tipos de esquemas de request y response, obligatoriedad de `items` en colecciones tipo `array`, y correspondencia estricta entre propiedades declaradas en `required` y existentes en `properties`.
  - Integridad referencial en memoria (`validateProjectArchitectureGraph`): verifica que las rutas comiencen con `/`, códigos de error HTTP en rango canónico [100, 599], referencias válidas a entidades del modelo, y compatibilidad de stack (e.g. PostgreSQL con Prisma).
- **DocumentCompiler Determinista para Especificaciones Técnicas** (`packages/shared-types/src/document-compiler.ts`):
  - `compilePagToApiContractsMarkdown`: compila contratos de endpoints, tablas de roles/permisos RBAC, códigos de error HTTP y schemas JSON OpenAPI sin llamadas a modelos de lenguaje (zero-hallucination).
  - `compilePagToPersistenceMarkdown`: compila modelos de persistencia, campos, claves foráneas e índices.
  - `compilePagToBlueprintModulesMarkdown`: compila la estructura modular de la solución, controladores y servicios asociados.
  - `compilePagToLogicFlowsMarkdown`: compila flujos de lógica de negocio y genera algorítmicamente diagramas de secuencia **Mermaid** (`sequenceDiagram` con Cliente, Controller, Service, Repository y Database) e invariantes de negocio.
  - `compilePagToInfraMarkdown`: compila la especificación de infraestructura con diagramas de topología **Mermaid** (`graph TD`), manifiesto determinista `docker-compose.yml` (servicios de app, PostgreSQL y Redis) y matriz de variables de entorno.
- **Generación Estructurada, Compiler-First y Self-Healing en `AiService`** (`apps/api/src/modules/ai/ai.service.ts`, 6 tests):
  - `AiService.generateObject`: método para solicitar objetos tipados con JSON Schema estricto a los LLMs, desempaquetando defensivamente respuestas en bloques markdown.
  - `AiService.generateProjectArchitectureGraph`: genera y valida el PAG contra Zod antes de admitirlo en la cascada.
  - **Self-Healing Semántico guiado por el Compiler**: si la validación semántica o referencial del PAG (`validateProjectArchitectureGraph`) detecta inconsistencias, retroalimenta los diagnósticos exactos del compilador al LLM mediante un prompt especializado de reparación quirúrgica acotado estrictamente a 1 sola pasada (zero bucles infinitos).
  - Rutas Compiler-First en `generateApiContracts`, `generateLogicFlows` y `generateInfra`: derivan las especificaciones técnicas directamente del PAG compilado, eliminando divergencias entre contratos, base de datos y flujos lógicos.
- **Exportador Nativo OpenAPI 3.1.0 (JSON y YAML)** (`packages/shared-types/src/document-compiler.ts`, `apps/api/src/modules/projects/`):
  - `exportPagToOpenApiSpec` y `exportPagToOpenApiYaml`: derivan especificaciones OpenAPI 3.1.0 válidas directamente del `documentAst` estructurado sin invocar LLMs ni depender de parsers de Markdown.
  - Endpoints `GET /projects/:id/openapi.json` y `GET /projects/:id/openapi.yaml` en `ProjectsController` para consumo directo por Swagger UI, Postman, SDK generators e integraciones CI/CD.
- **Persistencia de AST de Primera Clase (`Stage.documentAst`)** (`apps/api/src/modules/projects/project-deliverable-generators.service.ts`):
  - Guarda automáticamente el grafo PAG en el campo `documentAst` de la etapa durante la corrida exitosa de la cascada, permitiendo a plugins, exportadores y agentes downstream consumir la verdad arquitectónica estructurada sin re-parsear markdown.
- **Soporte de Enfoques Metodológicos (UX-First y Domain-First)** (`packages/database/schema.prisma`, `packages/shared-types/src/project.ts`, `apps/web/`):
  - Campo `methodologicalApproach` en el modelo `Project` de Prisma (`DOMAIN_FIRST` | `UX_FIRST`).
  - Configuración y selección de enfoque en el asistente de creación de proyectos (`CreateProjectWizardDialog`) y diálogo de ajustes (`ProjectSettingsDialog`).
  - Renderizado de badges y chips informativos en el header del Workshop y en las tarjetas de proyectos.

### Changed

- **Circuit Breaker Global en Cascada de Entregables (`deliverables-cascade.service.ts`)**:
  - Reemplazo de bucles infinitos de auto-reparación por un guard estricto (`MAX_GLOBAL_CASCADE_RETRIES = 3`). Si la cascada alcanza 3 reintentos globales, aborta con error explicativo para evitar consumo desmedido de tokens y timeouts de worker.
  - Límites de una sola pasada en `cascade-w4-post-pass.util.ts` (`maxRetries = 1`) para evitar re-ejecuciones redundantes de auditoría.
- **Inyección de Contratos Técnicos en Prompts de Generación**:
  - Los prompts de Arquitectura, Blueprint y Contratos ahora reciben explícitamente los contratos canónicos de tipos y schemas, evitando que los agentes generen modelos dispares.

> **Coste IA por documento — telemetría de tokens y tipo de cambio editable** — Captura el consumo real (prompt + completion) de cada llamada LLM en los adapters (OpenAI-compat / Anthropic / Gemini) y en el pipeline MDD, lo agrupa por documento y modelo, y muestra USD + MXN estimado en una sección colapsable de la columna de métricas. El tipo de cambio MXN/USD se mantiene en Ajustes → Sistema (categoría "Coste & facturación") y se snapshotea por evento para que los totales históricos no cambien al editarlo.

### Added

- **Telemetría de tokens por documento generado**: nuevo modelo Prisma `TokenUsage` + migración `20260724_add_token_usage` (`apps/api/src/modules/ai-analysis/token-usage/`, `packages/database/prisma/migrations/20260724_add_token_usage/`). Cada llamada LLM en workshop chat, cascada de documentos (Spec, Blueprint, Architecture, etc.) y pipeline MDD (Clarifier, SoftwareArchitect, Stack, DataModel, API contracts, Section5, Security, Integration, CrossConsistency, Auditor, Formatter, DiagramInjector, etc.) persiste `promptTokens / completionTokens / totalTokens / costUsd / costMxn` con `documentField` (e.g. `mddContent`, `specContent`, `chat`), `context` (`initial` | `regenerate` | `repair` | `chat`), `node`, `providerId`, `modelId`, `jobId`. Endpoint `GET /ai-analysis/token-usage?projectId&stageId&includeChat` devuelve resumen agregado por documento y modelo, con generaciones (regens) y rango de fechas; `GET /ai-analysis/token-usage/events` lista los eventos crudos para vista admin.
- **Catálogo de pricing por modelo** (`apps/api/src/modules/ai/providers/chat-model-pricing.ts`, 13 specs): USD por millón de tokens de input/output para OpenRouter, OpenAI, Anthropic, Gemini, Groq y Cloudflare. `resolveChatModelPricing(providerId, modelId)` y `calculateChatCostUsd(...)` exponen lookup y cálculo; `registerChatModelPricingOverride` permite override en runtime (tests / instancias con precio custom). Fallback silencioso a 0 USD para modelos no catalogados.
- **`FxRateService`** (`apps/api/src/modules/fx-rate/`, 8 specs): lee `AppConfig.mxn_per_usd` con cache in-memory de 60s, default 20. `getMxnPerUsd()` async; `usdToMxn(usd)` async. El cache se invalida automáticamente desde `SystemConfigService.patchSettings` cuando el usuario guarda el valor, por lo que la siguiente lectura recarga.
- **Nueva entrada `mxn_per_usd` en Ajustes → Sistema** (`packages/shared-types/src/system-config.ts`, nueva categoría `cost`): input numérico, rango 1–100, default 20 (envKey `MXN_PER_USD`). Etiqueta "Tipo de cambio MXN/USD (estimado)" y descripción aclarando que el valor lo mantiene el usuario y no es un feed live. Se renderiza automáticamente en `SystemConfigCard` sin tocar la UI de la pestaña.
- **AsyncLocalStorage de telemetría** (`token-usage.context.ts`, 5 specs): propaga `projectId/stageId/documentField/context/node/jobId` desde controllers a adapters vía `runWithTokenUsageContext(ctx, fn)`. `withTokenUsageContextPatch` aplica patch parcial cuando entramos en una fase del pipeline (p. ej. node="auditor"). `getActiveTokenUsageContext()` consumido por los adapters para registrar uso sin inflar firmas.
- **Captura de `usage` en los 3 adapters LLM** (`apps/api/src/modules/ai/adapters/`): `OpenAICompatibleAdapter` lee `response.usage` (no-stream) y habilita `stream_options: { include_usage: true }` para recibir usage en el chunk final del stream (OpenRouter y OpenAI nativos). `AnthropicAdapter` extrae `usage.input_tokens` / `output_tokens` de `message.usage` y de los eventos `message_start` + `message_delta` del stream. `GeminiAdapter` extrae `usageMetadata.promptTokenCount` / `candidatesTokenCount` del response y de cada chunk del stream. La conversión USD→MXN la hace el helper `recordTokenUsageFromContext` (DI-agnóstico, registrado en `globalThis` por `TokenUsageService.onModuleInit`).
- **Captura en `mdd-llm-retry.util.ts`** (`apps/api/src/modules/ai-analysis/utils/mdd-llm-retry.util.ts`): el helper `invokeLlmWithRetry` extrae `usage_metadata` de la `AIMessage` retornada por LangChain y la persiste vía `recordTokenUsageFromContext`. El `providerId` / `modelId` se derivan por duck-typing del `BaseChatModel` (nombre de clase + `modelName` / `model`).
- **Wire-up a las entradas LLM existentes**:
  - `AiService.generateResponse` y `AiService.generateResponseStream` envuelven la llamada en `withTelemetryContext` cuando `options.telemetryContext` está presente; `GenerateResponseOptions.telemetryContext` añadido a la interfaz LLM (opcional, no rompe callers).
  - Session chat (`sessions.service.ts`): `buildSessionChatLlmOptions` añade `telemetryContext: { projectId, stageId, documentField: "chat", context: "chat" }`.
  - `finishDocumentGeneration` (Spec / Architecture / UseCases / UserStories / Blueprint / ApiContracts / LogicFlows / Tasks / Infra / AgentGovernance / UxUiGuide): añade `telemetryContext.documentField: "<type>Content"` en el `generateOptions` que pasa a `generateWithDocumentHooks`.
  - `mdd-queue.service.executeJob`: envuelve el job MDD entero (legacy y new pipeline) en `runWithTokenUsageContext` con `documentField: "mddContent"`, `context: "initial" | "regenerate"`, `jobId`. Así cada nodo (Clarifier, SoftwareArchitect, Stack architect, Data model, API contracts, Section5, Security, Integration, Auditor, Formatter, CrossConsistency, DiagramInjector) registra su uso atribuido al MDD.
- **Sección colapsable "Consumo IA (tokens & coste)" en la columna de métricas del Workshop** (`apps/web/src/components/TokenUsageCard.tsx`, integrado en `WorkshopMetricsColumnInner.tsx`): tabla por documento con generaciones, tokens, USD, MXN; sub-fila por modelo con `calls`; totales en cabecera (`Total acumulado`, TC, disclaimer "MXN estimado"); badge "MXN estimado" con tooltip aclarando que no es un feed live; columna "MXN (est.)" para reforzar la advertencia. Fetch lazy al expandir (`GET /ai-analysis/token-usage`). Empty state: "Aún no hay telemetría registrada".

### Changed

- **`SystemConfigService`:** inyecta `FxRateService`; al detectar cambio en `mxn_per_usd` (en `patchSettings`) llama `fxRate.invalidate()` para forzar recarga en la próxima lectura. La invalidación cubre también el caso de borrar la key (set a `null` / `""`).
- **`legacy_evidence_first_context` env-var** se mantiene como default del campo `mxn_per_usd` (20) — la nueva entrada de catálogo usa la misma envKey (`MXN_PER_USD`) para mantener compatibilidad con deployments existentes que ya configuraban la constante en `.env`.

### Fixed

- **`mdd-llm-retry.util.ts` — atribución OpenRouter en pipeline MDD:** `deriveLlmIdentity` ahora inspecciona `baseURL` (donde `createDbgaLLM` guarda el endpoint del runtime) antes de caer al heurístico por nombre de clase. OpenRouter entraba al MDD pipeline vía `ChatOpenAI` con `configuration.baseURL = "https://openrouter.ai/api/v1"`, pero la heurística anterior devolvía `providerId: "openai"` y `costUsd` quedaba en 0. Cascada ahora: 1) nombre de clase (`ChatAnthropic`, `ChatGoogleGenerativeAI`, `ChatBedrock`), 2) `baseURL` (OpenRouter, Groq, Cloudflare, OpenAI nativo, Gemini vía OpenAI-compat), 3) heurística sobre el slug del modelo (`anthropic/…`, `openai/…`, `google/…`, `meta-llama/…`, `minimax/…` → OpenRouter; `@cf/…` → Cloudflare), 4) default `openai`. 21 tests en `node:test` (`mdd-llm-retry.util.derive.spec.ts`) — todos los proveedores del catálogo OpenAI / Anthropic / Gemini / Groq / Cloudflare / OpenRouter + custom endpoint cubiertos.

### Fixed

- **MDD full-regen: §4 vacía, Mermaid partido y §1 mal formateado pasaban el gate.** Tras limpiar y regenerar el MDD (caso Jarvis IMJ), el documento cerraba en AMARILLO ~92% con `(Falta: definir endpoints…)`, diagrama de componentes con fence cerrado prematuro (`### USR["…"]` fuera de Mermaid), headings `### 1.1 Propósito Jarvis…` pegados y tablas pipe en una sola línea. Causas: el delivery gate solo medía longitud (≥200 chars); `sanitizeMermaidInDraft` aceptaba `flowchart` sin aristas; `splitHeadingTitleFromInlineProse` no cortaba títulos numerados MDD. Fix:
  - **Gate §4:** `isContratosSubstantial` / `isContratosPlaceholder` compartidos (`contratos-format.ts`); `validateMddForDelivery` bloquea placeholder o stubs sin endpoints/` ```json ` (el auto-loop re-enruta a `software_architect` vía `§4`).
  - **Mermaid:** `repairPrematureMermaidFenceClose` reensambla nodos huérfanos; fences sin aristas se eliminan; `injectProposedComponentDiagramIntoSection2` solo omite si el diagrama existente es usable.
  - **§1:** `repairGluedMarkdownHeadings` parte `### 1.1 Propósito …`; `repairCollapsedPipeTables` expande tablas colapsadas (pre-gate + `formatDocumentMarkdown`).
  - **§3 SQL:** `original text TEXT` → `original_text TEXT`; stubs `tabla_YYYY_MM` omitidos si existe la tabla padre.
- **Worker restart borraba los checkpoints de LangGraph y el MDD se truncaba.** El `docker-entrypoint.sh` corría `prisma db push --accept-data-loss` después de `migrate deploy`, lo que detectaba las tablas `public.checkpoint_*` (creadas por DDL directo en `ensureLangGraphCheckpointSchema`, no modeladas en `schema.prisma`) como "drift" y las DROPEABA. Al perder el checkpoint, la siguiente respuesta del LLM (truncada por límite de tokens) pisaba el MDD ya regenerado, borrando secciones como §4 Contratos de API o pegando bloques de otra plantilla (caso real: el proyecto "ForgeOps" perdió §5–§8 y se le insertó un bloque "## UI/UX Design Intent" de un template genérico).
  - **Capa A (`docker-entrypoint.sh`):** `prisma db push --accept-data-loss` queda DESHABILITADO por defecto. Se reactiva sólo si se define explícitamente `THEFORGE_ALLOW_DB_PUSH=1` en el contenedor. El esquema se mantiene con `prisma migrate deploy` + `safe-schema-sync.sql` (aditivo). Comentario in-line en el entrypoint documenta el incidente.
  - **Capa B (defensa en profundidad):** las tablas de LangGraph (`checkpoint_migrations`, `checkpoints`, `checkpoint_blobs`, `checkpoint_writes`) se mueven del schema `public` al schema dedicado `langgraph` mediante la nueva migración `20260722100000_move_langgraph_checkpoints_to_dedicated_schema`. Aunque alguien habilite `db push --accept-data-loss` en prod, las tablas ya no están en el schema gestionado por Prisma (`public`) y不会被 dropeadas. La migración es idempotente: en BD fresca crea el schema y las tablas; en BD vieja copia los datos existentes y borra las copias en `public`.
  - **Capa C (`mergeMddBySection`):** el orchestrator ahora MERGEA el MDD por sección (heading `## N. …`) en lugar de reemplazar el documento completo. Si el LLM devuelve un MDD regenerado pero truncado (cubre mucho menos de la mitad del existente y tiene menos secciones), se aplica merge: las secciones del incoming sustituyen a sus homólogas en el existing, y el resto del existing se preserva. Si el incoming es un placeholder vacío o claramente más corto que la sección buena (ratio < 20%), se descarta y se mantiene la sección existente. Si el incoming es un full-regen limpio (cubre todas las secciones y no se detecta truncado), sí se aplica full-replace. Code fences respetados, sub-secciones (`###`, `####`) no se promueven a secciones. Nuevo util `apps/api/src/modules/ai-orchestrator/mdd-section-merge.util.ts` con 13 tests (vitest) cubriendo: parseo por sección, ignorado de code fences, regeneración de una sola sección, full-replace, truncación defensiva, placeholders vacíos, secciones nuevas, preservación de front matter.

### Changed

- **`AiOrchestratorService.tryPersistMddContent`:** antes de persistir el MDD devuelve por la IA, hace `findOne(projectId)` para obtener el MDD actual, ejecuta `mergeMddBySection(currentMdd, incomingMdd)`, y persiste el resultado. Loggea `[Orchestrator] mddContent merge defensivo (incoming posiblemente truncado)` con `mode`, `truncatedIncoming`, `sectionsReplaced`, `sectionsKept`, `sectionsAdded` y longitudes, para que un futuro debug del flujo Workshop pueda auditar por qué se preservó X sección. Si el merge lanza (BD no accesible, etc.) cae al comportamiento anterior (replace) en lugar de bloquear el chat.
- **Decisión de devx: sin step de typecheck en CI.** El deployment de Dokploy ya rebuild-ea `@theforge/shared-types` durante el `Dockerfile` build (pnpm install + pnpm build), así que en prod/staging nunca llega un `dist/` stale. Enforzar un `pnpm typecheck` en CI duplica ese trabajo y añade un gate que rompe PRs legítimos cuando el dev olvidó rebuild-ear localmente. La responsabilidad de mantener `dist/` fresco en local queda en el dev: el githook `pre-commit` lo cubre en commits, y `pnpm --filter @theforge/shared-types build` o `pnpm typecheck` lo cubren en cualquier otro momento. Si el dev olvida y ve `TS2305` falsos positivos, ya sabe qué comando correr.

### Added

- **`apps/api/src/modules/ai-orchestrator/mdd-section-merge.util.ts`** + spec: parser y merger de MDD por sección, puro, determinista, sin dependencias externas.
- **Migración `20260722100000_move_langgraph_checkpoints_to_dedicated_schema`:** mueve los datos de `public.checkpoint_*` a `langgraph.checkpoint_*` (idempotente, seguro en BD fresca y vieja). Marca v=0..4 en `langgraph.checkpoint_migrations` para que `ensureLangGraphCheckpointSchema` arranque como no-op.
- **Script raíz `typecheck` (`package.json`):** `turbo run build && turbo run test:types`. Asegura que los `dist/*.d.ts` de `@theforge/shared-types` están frescos antes del `tsc --noEmit` de las apps, eliminando los falsos positivos `TS2305: Module '@theforge/shared-types' has no exported member 'X'` que aparecían cuando `src/` avanzaba más rápido que su build.
- **Githook `.githooks/pre-commit`:** detecta cambios staged en `apps/api/**` o `packages/shared-types/**` y dispara `pnpm turbo run build --filter=...{./apps/api}`. Resuelve el grafo `^build` de `turbo.json` (rebuild sólo lo necesario, cache hit si nada cambió). Re-stage-a `dist/`/`dist-cjs/` para que el commit los incluya. Activado por `pnpm setup:githooks`.
- **Sección "Build antes de tsc" en `packages/shared-types/README.md`:** explica por qué `dist/` puede quedar stale y la matriz de comandos (build, typecheck, githook, deployment) para cada caso. La responsabilidad de rebuild local queda en el dev (githook + comando manual); CI no enforza un typecheck porque el deployment (Dokploy) ya rebuild-ea al construir la imagen.
- **Retry automático en nodos LLM del pipeline MDD** (`apps/api/src/modules/ai-analysis/utils/mdd-llm-retry.util.ts` + spec, 9 tests). El log del job 92 del proyecto ForgeOps (2026-07-22 05:35–05:59) muestra 4 de 9 invocaciones devolviendo texto vacío (rate-limit del proveedor). Sólo el nodo `Security` tenía retry 1x; `SoftwareArchitect`, `Clarifier`, `LLMFormatter` y `Auditor` caían directamente al fallback ("borrador sin transformar", "usando fallback", "determinístico con gaps estructurados") y degradaban el MDD persistido. Nuevo `invokeLlmWithRetry(llm, messages, { tag, maxAttempts, backoffMs, isResponseValid })` — backoff por default `[0, 1500, 4000]`, aplicado a las 4 invocaciones que fallaron en el log. En los tool loops (SoftwareArchitect, Auditor) el retry sólo se aplica a la iteración final (cuando el LLM ya no devuelve `tool_calls`); iteraciones intermedias vacías son OK porque el LLM sigue invocando tools hasta agotar el loop.
- **Quality Gate endurece substance check por sección canónica** (`apps/api/src/modules/ai-analysis/utils/mdd-delivery-gate.util.ts`). El `validateMddForDelivery` solo validaba estructura (headings §1-§7 presentes, no duplicados, sin fences abiertos, TechnicalMetadata en §3). El LLMFormatter (u otro nodo) puede comprimir el MDD a ~18k chars dejando §2-§7 como `(Pendiente)` o placeholders triviales, y el gate pasaba con `ok=true score=100` — bug del job 92 del proyecto ForgeOps. Ahora se extrae el cuerpo de cada sección canónica con `extractSectionBody` (robusto a headings pegados al body por `applyDeterministicCrossConsistencyFixes` upstream y a code fences) y se bloquea si el body es un placeholder del pipeline (`isMddSectionPipelinePlaceholderBody`) o tiene < 200 chars (< 100 para §3, que típicamente trae SQL DDL). Excepciones: cuerpo que contiene `Ver §N` (referencia cruzada, ej. tras dedup de UAT) se considera válido aunque sea corto. Test que reproduce el caso del job 92 (3 de 7 secciones en Pendiente) confirma que ahora se rechazan con `ok=false score=76` en vez de persistirse silenciosamente.
- **Dedicated §5 pass: nodo `section5` que regenera SOLO `## 5. Lógica y Edge Cases`** (`apps/api/src/modules/ai-analysis/nodes/mdd-section5.node.ts` + spec, 5 tests; `mdd-delivery-gate-loop.util.ts` + spec, 6 tests). El commit `82797038` de Óscar anunció "add a dedicated architect §5 pass" pero el código nunca lo implementó — §3/§4/§5 salían siempre en un solo LLM call desde `software_architect`. Cuando el substance check falla únicamente en §5, no tiene sentido re-correr todo `software_architect` (que regenera §2-§5 juntos y puede volver a fallar en §5 por la misma razón). Ahora:
  - Nuevo nodo `createMddSection5Node(llm)` con prompt enfocado (`section5-prompt.md`) que genera SOLO el bloque `## 5. …` con reglas BDD/AAA y edge cases.
  - `DeliveryGateFixTarget` extendido a `"software_architect" | "integration" | "clarifier" | "section5"`. Si TODOS los substance blockers mencionan §5, el loop enruta a `section5` (más eficiente). Si hay blockers de otras secciones también, va a la ruta normal.
  - `getSectionsToPreserveFromExecutorPlan` reconoce `"section5"` como nodo que sólo toca §5.
  - Ambos grafos (`createMddGraph` y `createMddGraphWithManager`) registran el nodo, lo exponen en `managerEnds`/`executorEnds`, y `section5` re-empuja a `prepare_output` para re-evaluar el gate tras la regeneración.
  - 5 tests del nodo: regenera §5 preservando el resto, fallback si LLM devuelve placeholder/vacío/corto, recorte defensivo si el LLM incluye §6.
  - 6 tests del routing: §5 solo → section5; §2+§5 → software_architect; §5+§7 → integration; §1+§5 → clarifier; comportamiento legacy preservado.
- **Eliminado el `llm_formatter` (nodo LLM destructivo) del pipeline MDD** (`apps/api/src/modules/ai-analysis/graph/mdd-graph.ts`). El bug que reportaste en el proyecto ForgeOps: en la primera pasada el formato estuvo perfecto, pero al final del loop el LLM re-formateó y dejó el MDD mal. Causa raíz: el pipeline tenía 4 formatters y uno de ellos (`llm_formatter`, en `mdd-llm-formatter.node.ts`) era destructivo — re-generaba el markdown desde el JSON estructurado via LLM, descartando el formato bien armado por los 3 formatters deterministas. Su skip heurístico (`draft > 5000 chars + 7 secciones + §3 con payloads`) era frágil: tras el `section5` regen (mi commit anterior) el §3/§4 cambiaban lo suficiente para que el skip fallara y el LLM re-formateara con resultado peor. Fix: el nodo `llm_formatter` se quitó del grafo (`createMddGraph` y `createMddGraphWithManager`); los formatters deterministas (`format_after_architect`, `format_sec_int`, `format_after_redactor`) producen el formato final; el `format_after_redactor` ahora va directo a `cross_consistency_checker` + `diagram_injector` en paralelo. El archivo `mdd-llm-formatter.node.ts` se conserva marcado `@deprecated` con instrucciones de cómo reintroducirlo de forma segura si en el futuro hace falta. Confiamos en el substance check del delivery gate (mi commit anterior) para detectar MDDs degradados antes de persistir.
- **Pantallas: PascalCase limpio en `inferPageComponentName` + title legible en `buildUiProjectInstructions`** (`ui-screen-routes.util.ts` + spec, 8 tests; `ui-screens-plan.util.ts`; `ui-project-instructions.util.ts`). El bug que reportaste: el JSON de `pantallas.md` salía con `title: "-APP_PACKAGESGestionarApp_packagesPage"` y `useCase.name` con `*Referencia:* US-CRUD` redundante. Causa raíz en 3 lugares:
  - **`inferPageComponentName` (`ui-screen-routes.util.ts`):** capitalizaba solo la primera letra de cada palabra sin slugificarla — `app_packages` → `App_packages` (no `AppPackages`). Además, las palabras con acentos (`ó`, `á`) se partían porque el split usaba `[^a-zA-Z0-9]+`. Fix: nueva helper `toPascalCase` que normaliza acentos con NFD + strip combining marks antes de split; produce `AppPackages`, `GestionarAppPackagesPage`, `InicioDeSesionPage`.
  - **`buildUiProjectInstructions` (`ui-project-instructions.util.ts`):** usaba `item.pageName ?? item.screenName` para el `title` del screen — el `pageName` es el nombre de componente React (PascalCase), no un título visible. Fix: usa `item.screenName` directamente (frase legible: "Gestionar app_packages", "Chat del copiloto"). Lo mismo para el `page-header` section title.
  - **`formatStoryPurpose` (`ui-screens-plan.util.ts`):** agregaba `\n*Referencia:* ${story.id}` al final, pero ese id ya está en `useCase.id`. Fix: eliminado el duplicado.
- **Documentación para devs:**
  - `README.md` raíz: bloque `pnpm run setup:githooks` en la sección "Desarrollo".
  - `CONTRIBUTING.md`: sub-sección "Githooks (recomendado)" en "Local development" + nota en "Tests and lint" sobre `pnpm typecheck` vs `pnpm test:types`.
  - `README-LOCAL.md`: paso 6 "Githooks (recomendado)" tras los pasos de Docker / dev.

## [v1.7.0] — 2026-07-27

> **Coherencia MDD sin Falkor + fixes pipeline MDD (Clarifier / delivery gate)** — El API deja de depender de FalkorDB para el grafo SDD documental; la coherencia §3↔§4 se infiere del markdown. ADRs y legacy gate migran a fuentes Prisma/markdown. Incluye correcciones cuando el Clarifier devuelve §1 vacío con DBGA grande y cuando un cascarón MDD debe re-enrutar al arquitecto completo.

### Added

- **`engine/mdd-coherence/`** — `MddCoherenceService`, `evaluateMddCoherenceFromMarkdown`, `buildSddStageSnapshotFromMdd`, utilidades CONSUMES desde SQL §3 y rutas §4; snapshot en `Stage.shortTermContext.sddGraph`.
- **`finalizeClarifierDraft`** (`mdd-clarifier-draft.util.ts`) — preserva baseline si el LLM devuelve §1 insustancial; hidrata §1 desde scope/DBGA cuando DBGA ≥ 5k.
- **Nodo LangGraph `structured_hydrator`** — sustituye `graph_populator`: hidrata `mddStructured` y extrae ADRs a `agentGovernanceContent` (sin Falkor).
- **`persistProjectAdrsToGovernance`** — ADRs de patrones SSOT y extracción MDD en `agentGovernanceContent`.

### Changed

- **FalkorDB retirado del API:** eliminados `graph-memory/`, `SddIngestorService`, dependencia `falkordb`, tools Cypher (`query_sdd_graph`, `supervisor_query_sdd_graph`), contenedor `theforge-falkor-sdd` en `ensure-infra.js` y vars `FALKORDB_*` en `.env.example`.
- **Semáforo / pipeline HIGH:** `sddDomainGraphOk` vía `MddCoherenceService` (markdown) en lugar de `GraphMemoryService.evaluateSddDependencyHealth`.
- **Legacy index gate:** `assertLegacyIndexSddGate` usa snapshot §3/§4 parseado del MDD de la etapa, no Falkor.
- **Manager MDD:** `search_memory` ejecuta patch/enmienda MDD y MCP legacy; sin búsqueda semántica Falkor. Prompt y README alineados.
- **Workshop:** badge «Coherencia §3/§4» (antes «Grafo SDD»). Labels `SDD_GRAPH_SYNC_STATE_LABELS`: Coherente / Incoherente / Sin §3/§4.
- **Docs locales:** `README-LOCAL.md`, `scripts/README.md`, `agent-supervisor/README.md` sin Falkor SDD.

### Fixed

- **Clarifier con DBGA grande (1.3):** draft corrupto (§1 ~64 chars, §3–§7 faltantes) ya no pisa el baseline cuando el LLM devuelve §1 insustancial.
- **Delivery gate cascarón (1.4):** §1/§2 rotas + ≥3 secciones §3–§7 faltantes enrutan a `software_architect`, no a `clarifier`. `gateHasSection5SubstanceBlocker` no confunde blocker de secciones faltantes con sustancia §5.

### Architecture

- ADRs: única fuente en `agentGovernanceContent` (`ArchitectureDecisionService`, `getProjectDecisions`, wizard de patrones SSOT).
- Integración legacy/new: eliminados sync Falkor (`INTEGRATES_WITH`, handoff `SATISFIES`); persistencia Prisma intacta.

## [v1.6.3] — 2026-07-21

> **Tasks — contratos livianos y map-reduce por capa** — Sustituye el dump masivo de documentos SDD por manifiesto JSON, Context Anchors por HU y prompts segmentados Backend / Frontend / Infra / QA / Integración.

### Added

- **`tasks-context-contracts.ts`:** tipos Zod (`TasksContractManifest`, `TasksContextAnchor`, capas dominio/arquitectura/experiencia/integración).
- **`tasks-contract-layers.util.ts`:** extracción determinista del manifiesto (glosario, reglas, stack, pantallas, endpoints, servicios externos).
- **`tasks-context-anchor.util.ts`:** Context Anchor por HU + partición del plan por capa de generación.
- **`tasks-layer-context.util.ts`:** matriz de contexto mínimo por tipo de task (map-reduce).
- **Modo contratos en `generateTasks`:** `tasksContractContext` + `tasksGenerationLayer` en lugar de adjuntar markdown completo.
- **Specs:** `tasks-contract-layers.util.spec.ts`.

### Changed

- **`tasks-generation-pipeline.service.ts`:** planner sobre manifiesto JSON; redactor map-reduce por capa; fallback legacy dump solo si falla el planner.
- **`tasks-prompt.md`:** sección Context Anchor y reglas por capa.
- **README** projects y prompts Tasks.

### Fixed

- **Chat Fase 0 (DBGA) — cambios que no se persistían:** (1) `parseBenchmarkResponse` tolera variantes del marcador (`---FIN_DBGA`, `FIN_DBGA---`, `## FIN_DBGA`, `**FIN_DBGA**`). (2) `isDbgaContentNearlyIdentical` con tolerancia acotada (cap 200 chars) para no descartar ediciones pequeñas en DBGA grandes. (3) Imperativo «Haz los cambios al documento» y renombres propuestos (p. ej. **PAT Wasender** / **PAT SSO**) se detectan y validan sin rechazar acrónimos cortos. (4) Pedidos largos de edición DBGA pasan por **LLM de intención** (confianza heurística ~0.78; el clasificador por keywords ya no corta con 0.92 ante «haz los cambios» embebido). (5) `isDbgaEditEffectivelyUnchanged` no descarta renombres cortos que sí reflejan el pedido. (6) El refinado prefiere `FIN_DBGA`; si el modelo omite el marcador pero devuelve un **DBGA completo** (título + tamaño), se acepta (`acceptCompleteDbgaWithoutFinMarker`) en lugar de descartar toda la respuesta (caso Gemma).

## [v1.6.2] — 2026-07-19

> **MDD SSOT — UAT, §4 journeys y tablas plataforma** — Paridad escenarios UAT BRD→MDD, contratos CRUD/journey en §4, gate MCP/memoria alineado con contexto BRD.

### Added

- **`brd-mdd-uat-conformance.util.ts`:** paridad escenarios UAT BRD → MDD §1; inyección determinista de escenarios faltantes (p. ej. límite IA, stop-loss).
- **`mdd-journey-section4.util.ts`:** requisitos §4 para watchlists, strategies, credentials, `/dashboards/me`, `/tenants/:id/quota` y WebSocket si §2 lo describe.
- **`mdd-ssot-repair.util.ts`:** orquestación pre-gate (plataforma + UAT + §4) en `mdd-prepare-output` y estimación.
- **`platform-table-justify.util.ts`:** ancla tablas MCP/memoria en BRD §3, MDD §1 o Spec; auto-comentarios `[platform:*]`.
- **Specs:** brd-mdd-uat, mdd-journey-section4, mdd-ssot-repair, platform-table-justify.

### Changed

- **Delivery gate / W4 / `collectConformanceGaps`:** blockers `domain-uat-regression` y `domain-section4-journey`.
- **`DBGA_CORE_ENTITIES`:** incluye `strategies`.
- **`domain-inventory.util.ts`:** aliases `strategy` / `estrategia`.

### Fixed

- **Regresión UAT:** MDD ya no pierde escenarios 3–4 tras regeneración cuando el BRD los mantiene.
- **§4 sin contratos journey:** tablas §3 con endpoints CRUD y rutas especiales ausentes en contratos.
- **`normalizeApiPathForCompare`:** `{id}` ya no produce doble barra (`/tenants//*/quota`).
- **Gate tablas plataforma:** `mcp_plugins` / `conversation_memory` justificables por contexto MCP/memoria en corpus.

## [v1.6.1] — 2026-07-19

> **MDD como SSOT — brechas críticas de dominio** — Entidades DBGA en §3, tablas plataforma, prefijo API unificado, decision log BRD, trazabilidad entidad→API e integraciones externas.

### Added

- **`domain-inventory-conformance.util.ts`:** gate entidades DBGA faltantes (`users`, `watchlists`, `operations`, `credentials`, `dashboard_configs`, `otp_sessions`) y tablas plataforma (`messages`, `mcp_plugins`, `conversation_memory`) sin ancla BRD/DBGA.
- **`brd-decision-log.util.ts`:** cierre decision log (fiscal %, `$N$`, tokens/plan, «Por validar»).
- **`api-prefix-unify.util.ts`:** reconcilia `/api/` → `/api/v1/` en contratos según MDD §4.
- **`entity-api-trace.util.ts`:** matriz explícita entidad → §3 → endpoint API.
- **`dbga-benchmark-matrix.util.ts`:** aviso si DBGA promete matriz competitiva sin tabla.
- **`sdd-external-contracts.util.ts`:** WebSocket gateway, Banxico, Polygon cuando DBGA/BRD los mantienen en alcance.
- **`PLATFORM_ORPHAN_TABLES` / `DBGA_CORE_ENTITIES`** en `@theforge/shared-types`.
- **Specs:** domain-inventory-conformance, mdd-ssot-gaps.

### Changed

- **Delivery gate MDD** y **cascada W4:** blockers de dominio + decision log; retry API/Architecture ante gaps SSOT.
- **`collectConformanceGaps` / `audit_documents`:** incluye inventario, trazabilidad, benchmark DBGA e integraciones.
- **`repairApiProgrammaticGaps`:** unifica prefijo antes de inyectar endpoints §4 faltantes.
- **`mdd-quality-audit.util.ts`:** DLQ distingue RabbitMQ vs Celery; Argon2id sin cambio de contrato.

### Fixed

- **MDD auth-skewed:** inventario DBGA alimenta `suggestedEntities` y stubs §3 deterministas.
- **Drift API prefix:** contratos ya no mezclan `/api/` y `/api/v1/` tras reparación programática.

## [v1.6.0] — 2026-07-19

> **Pipeline de generación — 10 brechas post GOD-REFACTOR** — IDs US estables, SSOT tasks, bundle version atómico, conformidad cross-artifact, partición por journey, alcance v1 de pantallas, cardinalidad Prisma, parser tasksJson v2, re-estimación post-consolidación y cableado MCP/spec-kit.

### Added

- **`us-id-registry.ts`:** namespaces `US-CRUD-*` / `US-JRN-*` para IDs de user stories estables entre regeneraciones.
- **`tasks-resolve.ts` + `resolveProjectTasksSsot`:** SSOT único (`tasksJson` v2 → fallback `tasksContent`) para Workshop, spec-kit, next-task y MCP.
- **`deliverable-bundle.ts` + `deliverable-bundle-persist.util.ts`:** `bundleVersion` en snapshot de etapa tras oleadas de regeneración atómica.
- **`cross-artifact-trace.util.ts`:** conformidad pantalla → API → US → task en post-pase W4.
- **`tasks-journey-partition.util.ts`:** generación de tasks particionada por journey/fases.
- **`ui-screens-v1-scope.util.ts`:** política de pantallas fuera de alcance v1 (`v1InScope`).
- **`model-cardinality.util.ts`:** alineación cardinalidad MDD §3 = inventario = T-002 Prisma.
- **Parser `tasks-parser-v2`:** metadata solo bajo `## Metadata`; strip de `---` anidados.
- **MCP `mcp-ssot.util.ts`:** tool `get_tasks_json`; `tasksSsot` en `get_project_deliverables`; `deliverableBundleVersion` en `get_project_stages` y `get_next_implementation_task`.
- **Specs:** us-id, tasks-resolve, ui-screens-v1-scope, tasks-journey-partition, tasks-parser-v2, tasks-ssot-resolve, mcp-ssot.

### Changed

- **`buildThinUserStoriesFromInventory`:** user stories delgadas con `usId` estable desde inventario de dominio.
- **`deliverables-cascade.service.ts`:** persistencia de bundle version post-oleadas; trazabilidad cross-artifact.
- **`tasks-generation-pipeline.service.ts`:** redactor por fases/journey; heurística mín. 1 task frontend por pantalla v1 con API.
- **`tasks-coverage-checklist.util.ts` / `tasks-heuristic-plan.util.ts`:** rutas v1 en checklist y plan heurístico.
- **`spec-kit-bundle.ts` / handoff export:** `buildSpecKitBundleFiles` consume SSOT `tasksJson`.
- **`project-estimation-recalc.service.ts`:** re-estimación con `consolidatedTaskCount` tras `generateTasks`.
- **`ProjectNextTaskResponse`:** expone `tasksSource`, `hasTasksJson`, `taskCount`, `deliverableBundleVersion`.

### Fixed

- **Regeneración parcial:** snapshot de entregables versionado evita mezcla de artefactos de oleadas distintas.
- **Drift tasks markdown vs JSON:** consumidores (MCP, spec-kit, next-task) leen la misma fuente resuelta.

### Architecture

- Sin cambios en fórmulas MXN (`packages/business-rules`) ni contratos REST públicos breaking.
- Workshop web sigue leyendo `tasksContent` directamente (fuera de scope MCP; SSOT ya disponible vía API/MCP).


> **GOD-REFACTOR (Fases 0–6)** — Descomposición de god modules sin cambiar contratos públicos: MDD sanitize/manager, chat API, `projects.service`, Workshop UI/store, legacy coordinator, MCP server y gobernanía IA por artefacto. Build monorepo verde.

### Added

- **Fase 0:** red de specs de regresión (golden MDD, workshop store smoke, MCP tools).
- **`store/workshop/`:** 7 slices Zustand (`project`, `session-chat`, `mdd`, `deliverables`, `clarify`, `legacy-debug`, `ui`) + composición en `workshopStore.ts` (~51 L).
- **`packages/mcp-server/src/tools/`:** tools MCP por dominio (`project`, `generation`, `analysis`, `orchestrator`, `legacy`, `integration`, `markdown`); bootstrap HTTP/stdio ~248 L.
- **`agent-governance/`:** módulos por artefacto (`rules-artifacts`, `skills-artifacts`, `agents-artifacts`, `install-map`, `sdd-conflict`).
- **Legacy-flow:** `legacy-stage-context`, `legacy-mdd-generation`, `legacy-deliverables-orchestrator` + util/types compartidos.

### Changed

- **`mdd-sanitize.ts`:** barrel sobre submódulos (`section-merge`, `persist-pipeline`, `sql-repair`, `mermaid-fences`, …).
- **`mdd-manager`:** plan, heuristics, LLM turn, state handlers y delegate en archivos dedicados.
- **Chat API:** `workshop-system-prompt.builder.ts`, runner compartido de turnos en `sessions`; duplicación sync/stream reducida.
- **`projects.service.ts`:** fachada ~420 L; lógica en servicios por dominio (MDD persist, entregables, etapas, conformidad, …).
- **`WorkshopView.tsx`:** layout shell, paneles, hooks de props y métricas extraídos (~5 140 L vs ~5 917).
- **`legacy-coordinator.service.ts`:** ~680 L; delega MDD y entregables en orchestrators.
- **`packages/mcp-server`:** cliente API, tipos y registry en `tools/index.ts`; `.gitignore` corrige exclusión de `packages/mcp-server/src/tools/`.

### Fixed

- **Build API (Nest):** typo `systemPrompt` en multimodal; import `buildApiRetryFeedback`; narrowing `MddUpdatePipelineResult`; `legacyChangeState` con `Prisma.JsonNull`; imports muertos tras split `mdd-sanitize/internal.ts`.
- **`mdd-golden.util.ts`:** `__dirname` compatible con salida CJS del build.

### Architecture

- Documentación: `docs/GOD-REFACTOR.md` (incrementos 5a–6-4), READMEs de carpetas afectadas.
- **Sin cambios** en fórmulas MXN (`packages/business-rules`), delimitadores `---FIN_*---`, contratos MCP/REST públicos ni flujo legacy de negocio.

### Removed

- **Integración Hermes Agent:** eliminados webhook (`HERMES_*`), endpoints `GET /projects/hermes-status` y `POST /projects/:id/launch-hermes`, botón «Lanzar a Hermes» en Workshop y claves en Ajustes → Sistema. Handoff sigue vía export ZIP / repo-handoff / MCP.

## [v1.4.0] — 2026-07-18

> **Tasks — cobertura 100% determinista** — Pipeline endurecido para que el documento Tasks sea ejecutable por cualquier IA sin gaps en API, pantallas, Testing ni Deploy.

### Added

- **`tasks-coverage-checklist.util.ts`:** checklist determinista endpoint↔task, ruta↔Frontend, drift API, secciones Testing/Deploy; serialización JSON para auditor/repair LLM.
- **Use Cases en pipeline Tasks:** planner, redactor y contexto slim incluyen `useCasesContent`.
- **`tasksGenerationPrerequisites.ts` (web):** botón Tasks deshabilitado hasta cumplir MDD + Spec + Blueprint + API (+ Pantallas si UX team).

### Changed

- **Redactor Tasks:** `max_tokens` perfil **`tasksDoc` (131K)** — corrige truncado silencioso a 8K en MVPs grandes.
- **Caps upstream redactor:** API y pantallas a 20K; user stories a 12K; use cases a 10K.
- **Gates estructurales:** 1 task Backend por endpoint de `api-contracts`; 1 task Frontend por ruta en `pantallas.md`; drift API desde ≥1 ruta inventada; Testing/Deploy obligatorios cuando aplica §7/§8.
- **Task auditor v2:** `mdd_ref` error en tareas de implementación; `story_ref` error si hay user stories upstream.
- **Planner heurístico:** 1 ítem plan por endpoint (no agrupación por resource).
- **Auditor/repair LLM:** contexto ampliado (API, pantallas, checklist determinista); repair usa `tasksDoc` tokens.
- **Reparaciones:** 3 ciclos si documento truncado (`TASKS_PIPELINE_MAX_REPAIRS_TRUNCATED`).
- **W4 cascada:** `acknowledgeGaps` en retry Tasks solo si DocAccuracy upstream &lt; 70.

### Fixed

- **Tasks truncados en proyectos grandes:** el pipeline ya no usa el perfil `chat` (8K) para generar el markdown completo.

## [v1.3.0] — 2026-07-18

> **Configuración de plataforma en UI** — Tunables operativos migrados de `.env` a Ajustes → Sistema con defaults y persistencia en `AppConfig`.

### Added

- **Catálogo `system-config` (`@theforge/shared-types`):** allowlist de ~40 claves (integraciones, LLM, BullMQ, MCP, legacy, debug) con tipo, default, categoría y metadatos.
- **API `SystemConfigModule`:** `GET/PATCH /admin/system-config` (solo `super_admin`); resolución runtime **BD → env → default** vía `platform-config.runtime.ts`.
- **Web — pestaña Sistema:** `SystemConfigCard` en Ajustes (visible solo para `super_admin`); badges de origen (default/env/guardado) y aviso de reinicio para concurrencia BullMQ.

### Changed

- **Runtime API:** LLM (`llm_max_tokens`, embeddings, fallback 429), LangGraph recursion, concurrencia BullMQ, timeouts MCP, Hermes, brownfield Ariadne, caché contexto TheForge y evaluador legacy leen el catálogo de plataforma.
- **`.env.example`:** recortado a bootstrap (DB, Redis, JWT, SMTP, BYOK, MCP M2M, build); tunables documentados como override opcional o vía UI.

## [v1.2.2] — 2026-07-17

> **Workshop MDD — progreso unificado y portabilidad Notion** — Panel de avance estable en chat, detección correcta de cambios sin guardar, export/import de proyecto y jobs MDD en background.

### Added

- **Portabilidad de proyecto (formato Notion):** export/import ZIP Markdown & CSV a nivel proyecto — páginas `.md` por documento, carpetas por etapa, `Integración/Handoff items.csv`, `Integración/Trazas integración.csv`, `Etapas.csv`, `index.html` y metadatos en `_theforge/`. API: `GET /projects/:id/export/notion`, `POST /projects/import/notion`, `POST /projects/import/notion/pair` (restaura vínculo NEW↔LEGACY y matriz de trazas). UI: export en configuración del proyecto; import e import pareja en el dashboard.
- **Resolución Forge ↔ Ariadne:** tabla `project_ariadne_links`, `POST /theforge/resolve-forge-project-for-ariadne` y MCP `resolve_forge_project_for_ariadne` (404/409 con candidatos para modal en Ariadne). Enlace primario al crear proyecto LEGACY o promover handoff.
- **Change pack Ariadne → etapa LEGACY:** `POST /theforge/create-stage-from-ariadne-change-pack` y MCP `create_stage_from_ariadne_change_pack` (pack v1, `recommendedNextTools` para MDD/entregables).
- **MDD jobs — visibilidad y cancelación:** `GET /projects/:id/generation-status` incluye `mddJobs[]` (jobId, mode, status, progreso). `DELETE /projects/:id/mdd-jobs/:jobId` cancela jobs en cola o aborta pipeline activo entre nodos LangGraph. Banner Workshop con detalle del job y botón «Cancelar MDD».
- **Worker BullMQ dedicado:** proceso `worker.js` (`THEFORGE_RUNTIME_ROLE=worker`) y servicio `theforge-worker` en compose; la API (`http`) solo encola. Config `bullmq-runtime.config.ts` con concurrencia por cola (`MDD_BULLMQ_CONCURRENCY`, default 2).
- **MDD upstream sync:** banner «Sincronizar MDD» cuando Fase 0 / BRD / Benchmark cambian; regeneración parcial por secciones afectadas; baseline por etapa en BD.

### Changed

- **Producción:** `REDIS_URL` obligatorio (`NODE_ENV=production`); entrypoint, `main.ts` y `worker.ts` abortan si falta. Sin Redis queda fallback in-memory solo en desarrollo.
- **Etiquetas MDD en progreso:** `getAgentLabel` y mensajes para nodos `diagram_injector`, `format_after_architect`, `cross_consistency_checker`, etc.
- **`docker-compose.yml`:** `theforge-api` con `THEFORGE_RUNTIME_ROLE=http`; nuevo `theforge-worker` con rol `worker`.
- **Progreso MDD en chat:** un solo panel «Progreso del flujo» (sin burbuja «Generando…» duplicada); regeneración §N incluida; historial colapsado tras 6 pasos; agentes repetidos etiquetados «2ª pasada».

### Fixed

- **MDD «cambios sin guardar» falsos:** baseline alineado con `normalizeWorkshopDocumentForEditor` y `workshopDocumentBodiesEqual` tras refresh o `/formatear`.
- **Progreso MDD stream ↔ poll:** `mergeAgentProgressFromMddEvent` fusiona eventos NDJSON y snapshot del job sin acortar la lista visible al cambiar de fuente.
- **Panel «Progreso del flujo» MDD:** deduplicación de pasos idénticos reemitidos por polling del job en background (evita decenas de filas `diagram_injector`).
- **Poll MDD en Workshop:** reintentos de red (~30 s) antes de error fatal; aviso amarillo si el job sigue en servidor tras fallo de poll.
- **Listas ordenadas partidas:** `repairSplitOrderedListItems` en `formatDocumentMarkdown` une marcadores `1.` en línea sola con el texto en la siguiente.
- **Mermaid en viewer:** `<br>` → `<br/>` en SVG generado.
- **Stamp MDD en editor:** el panel MDD quita cabecera API al cargar (paridad con DBGA/Spec).

## [v1.2.1] — 2026-07-17

> **Workshop — edición DBGA y covenant de delimitadores** — Pipeline de edición en chat endurecido, heurística «revisa gaps», avisos sin jerga `---FIN_*---` para el usuario y regla firmada para agentes.

### Added

- **Workshop — pipeline de edición de documentos (3 fases):**
  - `workshop-document-turn.util.ts` — gate de persistencia por intención (`chat_only` / `confirm_then_edit` no guardan aunque venga `---FIN_*---`), `sanitizeLlmResponse` (strip thinking), prefijo `[MODO EDICIÓN]`, validación estructural MDD (§1–§7), métricas `[DocumentTurn]`.
  - `document-refine.util.ts` + `refineDocumentFromUserRequest` — segunda pasada barata de refinado para todos los tabs (paridad con DBGA).
  - `resolveMddContentForReturn` / `resolveDeliverableContentForReturn` — merge + `validateDocumentForPersist` + retry si falta delimitador o el doc no refleja la petición.
  - Dual Output RFC-001 solo en `edit_document` + tab `mdd`.
  - Intent router: contexto `lastAssistantMessage` y heurística de confirmación (`assistantOfferedDocumentEdit` + «dale» / «sí»).
- **`workshop-fin-delimiter-covenant.ts`:** covenant LLM (`WORKSHOP_DBGA_EDIT_COVENANT`, `workshopFinDelimiterCovenant`) y mensajes al usuario cuando el panel no persistió.

### Changed

- **`SessionsService.chat` / `chatStream`:** aplican gate de intención, sanitización, resolución unificada de documentos y log `[DocumentTurn]` en cada turno.
- **`IntentRouterService`:** cache incluye último mensaje del asistente; prompt LLM del router recibe contexto del turno anterior.
- **Heurística DBGA «revisa gaps»:** mensajes tipo «revisa que no tenga gaps / motor agnóstico» clasifican como edición (`looksLikeDbgaEditRequest`) aunque el router LLM diga `chat_only`.
- **Aviso UI/API con delimitador sin persistencia:** si el modelo emite documento (`hadDelimiter`) pero el panel no cambia, warning en chat + banner en Workshop (`documentHadDelimiter` / `documentPersisted` en SSE `done`).
- **Mensajes al usuario sin jerga `---FIN_*---`:** avisos de panel no persistido ya no piden reformular con delimitadores; el covenant refuerza la regla solo para agentes.
- **`AiService` / `phase0-benchmark-refine-prompt.md`:** regla firmada DBGA — documento completo + `---FIN_DBGA---`; si hay duda, preguntar en chat sin pedir delimitadores al usuario.

### Fixed

- **Ediciones accidentales en modo exploración:** el modelo ya no puede persistir documento cuando el router clasifica `chat_only` o `confirm_then_edit`, aunque emita delimitador.
- **Validación server-side alineada con web:** entregables del chat pasan por `validateDocumentForPersist` completo (no solo shrink peligroso).
- **SSE `done`:** el orquestador reenvía `documentHadDelimiter` / `documentPersisted` al frontend para el banner del Workshop.

## [v1.2.0] — 2026-07-17

> **Auditoría SDD y calidad de cascada** — Endurecimiento agnóstico del pipeline MDD→entregables: gates de calidad estructural, conformidad Infra/API ampliada, semáforo alineado con cascada, MCP `audit_documents` y panel Workshop.

### Added

- **Cascade accuracy — C7/C8:** componentes `C7_useCases` y `C8_userStories` en `computeDocAccuracy`; pesos redistribuidos.
- **Tasks planner — orphan detection:** `evaluateTasksStructure()` reporta tareas sin `target_files`/`verification`.
- **Governance — CLAUDE.md contextual** y reglas enriquecidas (`architecture-patterns`, `api-contracts`).
- **`mdd-quality-audit.util`:** detección determinista de JSON §4 desbalanceado, Mermaid sin fence, tablas SQL huérfanas, manifest §7 truncado, placeholders en §1; extracción de requisitos Infra desde manifest; alias semánticos API.
- **Delivery gate MDD:** blockers por §5/§6/§7 duplicadas y issues de calidad estructural; `applyPreDeliveryGateFixes` repara Mermaid suelto y deduplica secciones.
- **Auditor determinista:** penalización y `syntax_errors` por duplicados, JSON roto y tablas huérfanas.
- **Conformidad Infra:** `checkInfraManifestConformance` (Argon2id, DLQ, rate limits, CloudFront vs nginx, `/health` Celery).
- **API post-generación:** doble pasada de `repairApiProgrammaticGaps`; change log JSON estructurado en gaps de conformance.
- **Cascada:** `runCascadeConformanceRetry` (hasta 2 iteraciones API+Infra) tras generar entregables.
- **Estimación en vivo:** penalización por gaps API/Infra; `conformanceSummary` en `get_estimation`; Spec sustituto de BRD en trazabilidad greenfield; Use Cases thin capados a 50% completitud.
- **API:** `GET /projects/:id/audit-documents` — auditoría integral (conformidad + gaps SDD).
- **MCP:** tool `audit_documents`.
- **Workshop:** panel «Conformidad cascada» cuando `conformanceSummary.ok === false`.

### Changed

- **LLM maxTokens:** `document`, `tasksPlanner` y `default` elevados a 65,536 tokens.
- **Tasks pipeline caps** ampliados (MDD, Blueprint, Spec, API, Logic Flows, Infra).
- **Infra/Tasks prompts:** secciones CI/CD, Deploy y Testing obligatorias; `preferThinLiteraryDocs` default `false`.
- **`generateInfra`:** retry con `buildInfraConformanceGapFeedback` (incluye manifest §7).
- **Semáforo:** no puede quedar verde con `conformanceSummary` roto o >3 endpoints API faltantes.

### Fixed

- **Tasks parser front-matter:** `stripFrontMatterFromRaw()` evita duplicación de campos parseados.
- **Consistencia transversal:** proyectos sin BRD ya no quedan penalizados con score 50 fijo si tienen Spec trazable.

## [v1.1.0] — 2026-07-16

> **Motor de plugins genérico** — implementación completa del framework anunciado en `v1.0.0-RC`: hooks en todos los generadores LLM de entregables, artifacts encolables, Workshop con cola + polling, lifecycle y health de boot. Sin plugins cargados, el core se comporta igual que en v1.0.0.

### Added

- **Motor de plugins (API):**
  - `PluginDocumentPipelineService` — orquesta `beforeDocumentRender`, `afterDocumentRender`, `afterDocumentPersist` y lifecycle.
  - `PluginArtifactService` — `generateArtifact` → persistencia en `project.pluginData[pluginId]`.
  - `PluginProjectContext` — `buildProjectHookContext`, `pickPrimaryStageForHooks`, validación `requires`.
  - Cola BullMQ / in-memory: job `plugin-artifact` en `DeliverablesQueueService`.
  - Endpoints: `POST /plugins/projects/:id/generate/:pluginId/:artifactId`, `GET /plugins/health` (plugins cargados, artifacts, conteo de hooks).
  - Stub de desarrollo: `plugins-enabled/stub-plugin` (`dev.theforge.stub-plugin`, artifact `demo-report`).
  - Template terceros: `plugins-enabled/template/README.md`.
- **Hooks en generadores LLM:** `AiService.finishDocumentGeneration` integrado en Spec, Architecture, Tasks, Blueprint, API Contracts, Logic Flows, Infra, Use Cases, User Stories, Agent Governance, AEM y UX/UI Guide; `ProjectsService` pasa `hookContext` y dispara `afterDocumentPersist` tras persistir.
- **Lifecycle:** `onProjectCreate` (ya existente) + **`onProjectUpdate`** al persistir cambios de proyecto.
- **Workshop (web):**
  - `PluginDocPanel` — generación encolada con `generateAndPollPluginArtifact`, guards `requires` y `generationStatus.busy`.
  - `pluginData` en `useWorkshopStore` (sincronizado desde API).
  - `contentType` en artifacts (`markdown` | `json` | `html`) y util `pluginArtifactContent`.
  - Sidebar: `pluginId` correcto por artifact (sin hardcode EVD).
- **Shared-types:** `ArtifactTypeDefinition` ampliado (`generatable`, `requires`, `contentType`); gate `plugin-artifact` en `buildGenerationGates`.
- **CI:** spec `plugin-project-context.util.spec.ts`.

### Changed

- **`generateSpec`:** unificado en `finishDocumentGeneration` (sin rama duplicada).
- **DashboardSidebar:** deja de fetchear `pluginData` por plugin; usa el store del Workshop.

### Architecture

- **Modo A (hooks):** generación LLM con `projectId` → hooks opcionales; sin plugins = `generateResponse` directo (zero overhead).
- **Modo B (artifacts):** generación propia del plugin vía cola o sync; no entra en cascada automática de entregables core.
- **Graceful degradation:** plugin roto al boot → skip + log; la API arranca sin plugins.

## [v1.0.0] — 2026-07-15

> **General Availability** — release estable tras las RC `v1.0.0-rc.2` / `v1.0.0-rc.3`. Incluye el pipeline Tasks planner + auditor LLM, endurecimiento Excalidraw/Mermaid, cabeceras de trazabilidad en entregables y correcciones de deploy/Workshop acumuladas desde la RC.

### Added

- **Pipeline Tasks planner + auditor LLM:** `TasksGenerationPipelineService` — pre-flight estricto (`runTasksPreflightStrict`: gate MDD delivery, Spec/Blueprint obligatorios, API si §4, DocAccuracy ≥ 90; modo `legacyBaselineStage` relaja gate en AS-IS) → **Tasks Planner** (modelo `auditorChatModel`, misma ruta OpenRouter/BYOK que chat) → redacción con plan JSON (modelo de chat) → **Tasks Auditor LLM** (umbral 92, hasta 2 reparaciones dirigidas) → gates deterministas + `TaskAccuracy`. Schemas y snapshot en `@theforge/shared-types/tasks-pipeline`; persistencia `tasksQualitySnapshot` en `Stage.shortTermContext`.
- **Legacy y brownfield en el mismo pipeline:** `LegacyCoordinatorService` delega Tasks en `ProjectsService.generateTasks` (bulk y `generate-from-codebase`); si falta MDD en stage legacy se siembra AS-IS antes de encolar.
- **Workshop — badge de calidad Tasks:** `TasksQualityBadge` en toolbar Tasks (score auditor LLM + tooltip de métricas); `WorkshopStage.shortTermContext` expuesto al front.
- **IA — `generateAuditorResponse`:** `AiService` + `AIFactory.createAuditorForUser` para Planner/Auditor Tasks y reutilización del modelo auditor MDD.
- **Gobernanza multi-target:** scaffold de agent governance con varios destinos de export (`feat/agent-governance-multi-target`).
- **Workshop — trazabilidad:** inserción de gaps de trazabilidad y corrección de baseline en autoguardado (`traceability gap insert`).

### Changed

- **Ajustes → instancia activa:** etiqueta **Modelo auditor / planner** (`auditorChatModel`) — Auditor MDD, Tasks Planner y Tasks Auditor LLM comparten un solo campo.
- **Documentación:** `docs/TASKS-ROL-EN-SDD.md`, READMEs en `projects/`, `ai/`, `ai/prompts/`, `web/components/`.

### Fixed

- **Cabeceras SDD con fecha/hora completa:** `prependDocumentTimestamps` en todos los entregables (`Creado` / `Última regeneración` con segundos UTC); el formateador preserva el stamp (`preserve-doc-stamp`).
- **Deploy TS2353:** `uiScreensContent` solo en persistencia Project (`PROJECT_ONLY_DELIVERABLE_KEYS`), no en columnas Stage.
- **MDD background:** omitir delivery gate al persistir borradores de job MDD en cola.
- **Workshop MDD:** bucle de `PATCH` al persistir MDD desde chat interrumpido.
- **Excalidraw / Mermaid (web):** canvas alineado al papel del Workshop, chrome nativo oculto, toolbars opacas, pantalla completa, zoom con rueda, reparación del canvas híbrido.
- **Mermaid flowchart:** prompts endurecidos y etiquetas con `<br/>` entrecomilladas.
- **MCP agent governance:** export acotado para parse en spec-kit.

### Architecture

- Un solo runtime **auditor/planner** (`auditorChatModel`) para MDD Auditor, Tasks Planner y Tasks Auditor; redactor Tasks usa modelo de chat con plan JSON inyectado. Pre-flight sync bloquea generación aguas arriba insuficiente; legacy baseline relaja Spec/Blueprint sin saltarse gates de calidad del pipeline.

## [v1.0.0-rc.3] — 2026-07-15

### Added

- **MDD en background (greenfield + legacy):** cola `theforge-mdd` (`MddQueueService`, BullMQ con `REDIS_URL`, fallback in-memory por proyecto). Modos `pipeline`, `section`, `manager` (arranque) y `legacy`. Persistencia de borradores y `done` en servidor vía `runMddGenerationJob` + `projects.update` (sin depender de `persistMddContent` en el cliente).
- **Endpoints MDD jobs:** `POST /ai-analysis/mdd/jobs`, `GET /ai-analysis/mdd/jobs/:jobId`, `GET /projects/:id/mdd-jobs/:jobId`; legacy `POST …/legacy/generate-mdd` encola por defecto (`?queue=false` sync) + `GET …/legacy/mdd-jobs/:jobId`.
- **Web polling:** `apps/web/src/utils/pollMddJob.ts`; Workshop (`generateMddFromBenchmark`, `legacyGenerateMdd`, regeneración §N) migrado a cola + polling + `fetchGenerationStatus`.

### Changed

- **`ProjectGenerationGuardService`:** `mddStreamActive` incluye `mddQueue.isProjectBusy()` — un job MDD activo o en cola bloquea entregables downstream.
- **Ayuda Workshop:** `generacion-en-segundo-plano.md` — MDD ya va en cola; Manager HITL sigue en SSE.
- **Documentación release:** `docs/THE-FORGE-V1-RELEASE.md` §1.6 (jobs MDD); `apps/api/src/modules/ai-analysis/mdd/README.md`.

### Architecture

- Misma infra que entregables SDD (BullMQ / in-memory). Wizard SSOT de patrones (`suggest-governance-patterns`, `enforceMddGovernancePatternsOnPersist`, `appendMddGovernancePatternsToPrompt`) **sin cambios** — la cola reutiliza `streamMddAnalysis` / `prepareMddForOutput` y persiste por `projects.update`.

## [v1.0.0-rc.2] — 2026-07-15

### Added

- **Markdown Formatter — remark AST engine (Phases 1–3):**
  - **remark adapter** (`remark-adapter.ts`): `parseMarkdown`, `stringifyMarkdown`, `normalizeMarkdown` con options para bullet, emphasis, rule, GFM, frontmatter. Type guards `isHeading`, `isParagraph`, `isCode`, `isTable`, `isListItem` + helpers `findNodes`, `replaceNodes`, `extractHeadings`.
  - **AST-based repair suite**: `markdown-table-ast.ts` (table normalization), `repair-glued-headings-ast.ts` (inline headings, glued prose), `markdown-repair-ast.ts` (fence unwrap, unclosed fence repair).
  - **Pattern classifier** (`pattern-classifier.ts`): classifies content into 10 patterns (mermaid, sql, dockerfile, docker-compose, env, json, yaml, directory-tree, markdown, unknown) with confidence scores. `classifyPattern` + `classifyCodeBlock`.
  - **Repair pipeline** (`repair-pipeline.ts`): `runRepairPipeline()` orchestrates classify→repair→replace in two phases (code blocks + prose segments). Options: `skipPatterns`, `onlyPatterns`, `debug`.
  - **Pattern repairers** (`repairers/pattern-repairers.ts`): per-pattern repair dispatcher wrapping existing domain repairers (mermaid, SQL, infra, directory tree, flow sections).
  - **AST-based format orchestrator** (`format-document-markdown-ast.ts`): 9-step pipeline — trim → fence repair → heading repair → table normalization → remark stringify → pattern pipeline → boundary repair → task list normalization → optional TOC insertion. `useAst` toggle for incremental migration.
  - **TOC generator** (`toc-generator.ts`): `generateToc` from remark headings, `insertToc` with `<!-- toc -->` marker support. Options: minDepth, maxDepth, useAnchors, title.
  - **GFM task list normalizer** (`gfm-task-lists.ts`): normalizes checkbox markers (X, ✓, ✔ → [x]), detection, counting, optional sort unchecked-first.
  - **Formatter presets** (`formatter-presets.ts`): 3 built-in presets (minimal, standard, strict) + `registerPreset` for custom configs. Each preset bundles FormatOptions + TocOptions + TaskListOptions.
  - **Dependencies**: `unified`, `remark-parse`, `remark-stringify`, `remark-gfm`, `remark-frontmatter`, `mdast-util-toc`, `unist-builder`. Package now `"type": "module"`.
  - **Tests**: 26 new tests across `toc-generator.spec.ts`, `gfm-task-lists.spec.ts`, `formatter-presets.spec.ts`, `pattern-classifier.spec.ts` (20), `repair-pipeline.spec.ts` (8). Total: 148 tests pass, `tsc --noEmit` clean.
  - **Improvement plan** (`docs/FORMATTER_IMPROVEMENT_PLAN.md`): 4-phase roadmap — Phases 1–3 complete, Phase 4 (integration tests + docs) pending.

- **Document Engine v2 (RFC-001) — AST deterministic, patch semántico y validación:**
  - **MddMarkdownTranspiler** (`mdd-markdown-transpiler.ts`): motor registry-based que serializa `MddDocumentAst` → Markdown determinísticamente (sin LLM, sin heurísticas). 15 tipos de sección (`processInventory`, `crudMatrix`, `techStack`, etc.) con sus renderers. Bidireccionalmente estable: re-render de un AST siempre produce el mismo Markdown.
  - **DocumentPatchEngine** (`document-patch-engine.ts`): 6 operaciones de patch semántico (`ADD_SECTION`, `MODIFY_SECTION`, `DELETE_SECTION`, `REPLACE_SECTION`, `REPLACE_FIELD`, `ADD_FIELD`) con tracking de `entityIndex` para merge incremental por ID. Idempotente: patches repetidos no duplican datos.
  - **Validation Gates** (`validation-gates.ts`): 5 puertas de validación — Schema (Zod), Referencia Cruzada (§ refs), Completitud (campos requeridos), Circularidad (refs rotos) y Unicidad (IDs duplicados). Devuelve array de `ValidationGateResult` con passed/warnings/errors por gate.
  - **DocumentResponseParser** (`document-response-parser.ts`): detecta ` ```json ` fences en respuestas del LLM, valida contra `MddDocumentAstSchema` (Zod), calcula divergencia (secciones faltantes/extras/modificadas) y extrae `remainingMarkdown` para la parte de chat. Fallback automático al parser legacy cuando no hay bloque JSON.
  - **Intent Router** (`intent-router.service.ts`): clasificación de intención por keywords + routing a agentes (MDD, legacy, spec, architecture, tasks). Extensible con patrones regex.
  - **DocumentEngineService** (`document-engine.service.ts`): API de alto nivel — `parseResponse()`, `applyPatches()`, `classifyIntent()`. Orquesta parser → validación → patches.
  - **AST Types** (`packages/shared-types/src/document-ast/types.ts`): `MddDocumentAst`, `DocumentSection` (15 tipos), `PatchOp`, `DocumentResponse`, `IntentClassification`, `ValidationGateResult`, schemas Zod exportados.
  - **Prisma schema**: `documentAst Json?` + `documentVersion Int @default(0)` en modelo `Stage`, con migración idempotente `IF NOT EXISTS`.
  - **Dual Output Protocol**: el LLM puede emitir ` ```json ` block + markdown chat en la misma respuesta. `ChatResponseParserService.tryParseDualOutput()` intenta dual antes de `splitMddAndChat`. Si el LLM no emite JSON, fallback transparente al parser legacy (backward compatible).
  - **Persistencia en update flow**: `ProjectsService.update()` captura `documentAst`/`documentVersion` desde el DTO y los persiste en `Stage` via `prisma.stage.update()` con null handling Prisma-correcto (`Prisma.JsonNull`).
  - **docker-entrypoint.sh**: guard `P3009` para la migración `20260715100000_add_document_ast_columns` (idempotente, no bloquea deploy).

- **Excalidraw Hybrid Phase 1 — vista Excalidraw por defecto para diagramas Mermaid:**
  - **`mermaid-diagram-type.util.ts`**: detecta tipo de diagrama Mermaid (flowchart, erDiagram, sequenceDiagram, classDiagram, stateDiagram) y determina soporte Excalidraw. Flowcharts generan elementos nativos editables; ER/Sequence/Class usan fallback de imagen.
  - **`ExcalidrawDiagramBlock.tsx`**: wrapper lazy-loaded de `@excalidraw/excalidraw` + `@excalidraw/mermaid-to-excalidraw`. Convierte Mermaid → `ExcalidrawElementSkeleton[]` → `OrderedExcalidrawElement[]` via `convertToExcalidrawElements`. Toolbar con rebuild manual, toggle edición/vista, export PNG.
  - **Vista por defecto**: Excalidraw para tipos soportados (flowchart, ER, sequence, class). SVG como fallback para stateDiagram y tipos no soportados.
  - **Rebuild automático**: al editar Mermaid en source mode, el `rebuildKey` cambia y `ExcalidrawDiagramBlock` reconvierte automáticamente al volver a preview.
  - **Toggle Excalidraw/SVG**: botón `PenLine`/`Code` en toolbar para alternar entre vistas.
  - **`@excalidraw/excalidraw@^0.18.1` + `@excalidraw/mermaid-to-excalidraw@^2.2.2`** añadidos a `apps/web/package.json`.

### Architecture

- **Document Engine** como módulo independiente dentro de `modules/engine/` (5 archivos + tests + barrel index). `DocumentEngineService` registrado en `EngineModule` como provider/export.
- **Flujo de datos**: LLM response → `DocumentResponseParser.parseDualOutput()` → Zod validate → `DocumentPatchEngine.applyPatch()` → `MddMarkdownTranspiler.renderDocument()` → `prisma.stage.update(documentAst, documentVersion, mddContent)`.
- **Dual Output como opt-in**: si el LLM no emite ` ```json ` block, el sistema cae al parser legacy (`splitMddAndChat`) sin degradación. Compatible con prompts existentes sin cambios.
- **Tests**: 12/12 unit tests (transpiler, patch engine, validation gates, dual output parser) con `node:test`. No dependen de DB ni LLM.

### Fixed

- **Fase 0 / DBGA — wipe por catálogo de endpoints:** una lista numerada `POST/GET /v1/…` ya no se trata como DBGA completo ni pasa el umbral absurdo de 2500 chars que permitía sustituir un documento de 10–20k. `looksLikeApiEndpointCatalog`, merge que anexa bajo «Integración API», shrink ≥70% relativo, y prompt de refine anti-borrado.
- **Fase 0 / DBGA — merge de endpoints y anti-duplicado:** respuesta con catálogo HTTP se fusiona de forma determinista en **§11 API de Integración con Chat Externo** (cierra la pregunta pendiente + changelog) sin exigir `---FIN_DBGA---` ni verbo “integra”. `mergeDbgaOrUseFull` ya no concatena un segundo `# Domain Benchmark` truncado tras `---`; usa `deduplicateDbgaDocument`.

## [0.14.0] — 2026-07-14

### Added

- **Cascade accuracy ≥90 (PLAN-CASCADE-90-ACCURACY) — métricas F0–F4 (#438):** scores Docs/Tasks vs BRD, domain inventory + auth-skew delivery gate, analyze `accuracy` + dashboard badge, optional hard export gate (`REQUIRE_DOC_ACCURACY_90`), ui-screens plan improvements, UC/US thin.
- **Cascade agentic wiring (#438):** `brdContent` en estado MDD; Clarifier/SA/Critic/Auditor con inventario; SA no copia §3 bajo auth-skew; critic en one-shot; prepare_output con domain gate; checklist CrudMatrix/BRD; W4 si `TaskAccuracy < 90`; Falkor solo LEGACY; UC/US thin por defecto.
- **Cascade P0–P2 (este release):**
  - **P0** `Stage.domainInventory` (JSON SSOT) + sync al gate/cascade; composición determinista de stubs §3 (`mergeDomainTablesIntoMdd`) en prepare_output.
  - **P1** pantallas desde CrudMatrix/ProcessInventory; task auditor dominio (T-AUD-013/014); matching C1/T1 con aliases/stems.
  - **P2** Spec journeys desde ProcessInventory; HIGH omite UC/US literarios (`omitLiteraryUcUs` → templates thin); hard gate documentado vía `REQUIRE_DOC_ACCURACY_90` (off por defecto).

### Fixed

- **Technology Docs MCP (Context7):** el test de conexión y las llamadas reales hacen `initialize` + `Mcp-Session-Id` en `mcp.context7.com` (antes `tools/list` directo → HTTP 400 «No valid session ID»). Sesión cacheada por URL + `CONTEXT7_API_KEY`.
- **Markdown / Mermaid — SSOT de `/format`:** `formatDocumentMarkdown` repara sufijos `mermaid` pegados en headings (`Superadminmermaid`), fences que solo envuelven títulos, ``` huérfanos antes de `##`, y homologiza viñetas `*` → `-` en Fase 0/DBGA. `MddViewer` deja de duplicar un pipeline parcial y usa el mismo formateador; el orchestrator normaliza BRD del panel con `cleanDocumentContent`. Corrección en `stripOrphanFenceLineBeforeMermaid` para no eliminar cierres válidos de ` ```sql `; fences Mermaid sin cerrar cortan en `## N. Sección` colada.

### Added

- **Context7 en Fase 0 / Benchmark:** consulta automática cuando gaps o chat mencionan PAT, API key, OAuth, JWT, webhooks o vendors (`Phase0InterviewService`, `DiscoveryService`, tabs `benchmark`/`phase0`). Consulta explícita: «Según Context7, …» en el chat del Workshop. Helpers en `@theforge/shared-types/technology-docs/phase0-tech-docs.util.ts`.
- **Technology Docs MCP (`technology-docs-mcp`):** integración opcional Context7-compatible (`resolve-library-id`, `query-docs`) para enriquecer **Architecture**, **Contratos API** y **Tasks** con documentación oficial de librerías detectadas en MDD §2 / Blueprint. **Credenciales por usuario** en Ajustes → Docs técnicas (`User.techDocsMcpUrl` / `techDocsMcpToken`); sin API key = skip elegante. `@theforge/shared-types/technology-docs` — detector de stack.

## [v1.0.0-RC] — 2026-07-13

> **Release Candidate con sistema de plugins modular.**
> Extracción completa del código EVD (Executive Visual Deck) a repositorio independiente; el core ahora expone un framework de plugins genérico vía hooks. Disponible en el tag [v1.0.0-RC](https://github.com/kreodevs/theforge/releases/tag/v1.0.0-RC).

### Architecture (Breaking)

- **Sistema de Plugins:** framework genérico de extensión por hooks (`ITheForgePlugin`, `PluginLoaderService`, `PluginModule`). El core carga plugins vía `dynamic import()` desde `plugins-enabled/`; comunicación bidireccional sin imports estáticos.
- **Separación de EVD:** todo el código de Executive Visual Deck (12 archivos en `modules/evd/`, componentes React, tipos compartidos y migraciones DB) se extrajo al repositorio privado [`kreodevs/evd-plugin`](https://github.com/kreodevs/evd-plugin). El plugin comercial incluye validación de licencias, generación de imágenes con IA y exportación PDF/PPTX.

### Added

- **Plugin Framework:**
  - `ITheForgePlugin` — interfaz de contrato con lifecycle + hooks de documentos y proyectos.
  - `PluginLoaderService` — carga dinámica con graceful degradation (plugin fallido = skip, core continúa).
  - `PluginModule` — módulo NestJS registrado en `AppModule`.
  - Hooks disponibles: `beforeDocumentRender`, `afterDocumentRender`, `afterDocumentPersist`, `onProjectCreate`, `onProjectUpdate`.
  - Documentación completa: [`docs/PLUGINS.md`](./docs/PLUGINS.md) — guía de desarrollo de plugins; [`docs/ARCHITECTURE_PLUGINS.md`](./docs/ARCHITECTURE_PLUGINS.md) — arquitectura técnica.

### Removed (EVD extraction)

- **Backend:** directorio `apps/api/src/modules/evd/` completo (chart, design-system, diagram, export, image-gen, pdf, pptx, storage controller/service/module, visual-stylist, wireframe). Prompts EVD de AI. Métodos `generateEVD()`, `generateEvd()`, `generateEVDJSON()` y sus imports.
- **Frontend:** componentes `EvdSlideViewer`, `EvdBrandingDialog`. Estados EVD en workshop store. Tab EVD en navegación.
- **Packages:** tipos `evd-types.ts`, exports `@theforge/shared-types/evd-types`. Campos `evdContent` en Prisma schema (`Project`, `Stage`). Migraciones de DB `20260711_*` y `20260712_*`.

### Docs

- [`docs/PLUGINS.md`](./docs/PLUGINS.md): guía completa — estructura, contrato, ciclo de vida, hooks, instalación, ejemplos minimal y avanzado, troubleshooting.
- [`docs/ARCHITECTURE_PLUGINS.md`](./docs/ARCHITECTURE_PLUGINS.md): arquitectura técnica del sistema de plugins.
- [`docs/ARCHITECTURE_EVD_PLUGIN.md`](./docs/ARCHITECTURE_EVD_PLUGIN.md): caso de estudio del plugin comercial EVD.
- [`docs/EVD_PLUGIN_DELIVERY.md`](./docs/EVD_PLUGIN_DELIVERY.md): resumen de entrega del plugin EVD.
- [`packages/evd-executive-visual-deck/docs/LICENSE_PORTAL_SPEC.md`](./packages/evd-executive-visual-deck/docs/LICENSE_PORTAL_SPEC.md): especificación del portal de licencias (API REST, modelo de datos, seguridad).

## [0.13.0] — 2026-07-09

### Notes

- **Lint del monorepo desalineado con ESLint 9 (preexistente):** el entorno resuelve **ESLint 9.39** pero los paquetes (`shared-types`, `api`, `web`) siguen configurados con `.eslintrc.*` (sin `eslint.config.js` de flat config), por lo que `pnpm lint` falla con *"ESLint couldn't find an eslint.config.(js|mjs|cjs) file"* en los tres. No está causado por cambios de feature; la validación se cubre con `tsc --noEmit` (limpio en `api` y `web`) y los tests `node --test`. **Acción pendiente:** migrar a flat config de ESLint 9 **o** fijar `eslint@^8` en devDependencies.

### Architecture

- **SDD precisión — flujo de generación greenfield (HIGH):** el pipeline deja de ser «todos los entregables en paralelo» por un grafo de oleadas con refresh DB entre ellas. Los generadores LLM reciben checklist + phase0; tras W3, `collectSddPrecisionGaps` alimenta W4 (retry dirigido por prefijo de gap) y el semáforo (`sddCrossArtifactGapCount`). La validación es **agnóstica al proyecto** (parseo de MDD/phase0/blueprint); los fixtures `ia-trading-gaps/` son solo regresión de tests. PRs: #416 (precisión), #417 (perf W4).

### Added

- **validate_change_plan (Gate 2):** nueva tool MCP + `POST /projects/:id/validate-change-plan` en ingest Ariadne. Audita un `ChangePlan` JSON (archivos, símbolos, overlap con modification-plan, cobertura tasks) contra FalkorDB; veredicto `APPROVED` | `APPROVED_WITH_WARNINGS` | `BLOCKED`. Contrato v1 en `docs/contracts/change-plan-validation-v1.md`.
- **The Forge — integración Gate 2:** `@theforge/shared-types/change-plan` (extractor desde Tasks + legacy state), `PlanValidationService`, auto-validación tras `generateTasks` cuando hay `theforgeProjectId`, REST `GET/POST …/plan-validation`, panel **Plan Ariadne** en semáforo Workshop, ayuda `validacion-plan-ariadne.md`.

### Deferred (SDD precisión — no implementado y por qué)

- **Tasks con coordenadas exactas / diffs en repo** (`docs/implementation-scope.md` §6): **MVP wired** en `generateTasks`; **Gate 2** (`validate_change_plan`) cubre auditoría del plan vs grafo; pendiente **scanner de formularios** (Fase 1 entregables 2–3) para líneas exactas sin LLM.
- **Corregir repos de código ya generados** (p. ej. proyectos cliente con SDD incompleto): fuera de alcance; The Forge mejora el **generador**, no el output histórico.
- **Forzar despliegue microservicios reales vs monolito modular:** el check exige **módulo documentado** en architecture, no pods/K8s separados; evita imponer topología infra no elegida en el wizard.
- **Segundo pase W4 / loop hasta 0 gaps:** un solo post-pase + semáforo AMARILLO; evita cascadas de 30+ min y deja al humano decidir en Workshop (`analyzeArtifacts` + PROGRESO).
- **Regeneración de `pantallas` en W4:** doc-reconcile la incluye en orden lógico, pero W4 solo reintenta architecture/logic-flows/api/tasks; pantallas ya se sincronizan en W2b y el check de cobertura es heurístico — retry LLM de pantallas duplicaría MCP sync sin ganancia clara aún.
- **Gate MDD `assertDeliverablesAllowed` → ROJO por gaps SDD:** se optó por **AMARILLO** vía `SemaphoreService` (no bloquea generación con `acknowledgeGaps`); ROJO quedaría demasiado restrictivo mientras el LLM aún converge en un pase.
- **Test de integración cascada completa con LLM mock:** solo unit tests por check + matrix de oleadas; E2E de cascada es lento y frágil en CI — pendiente si hace falta contrato estable de jobs BullMQ.

### Fixed

- **Chat DBGA — preguntas borraban el documento sin mostrar propuesta:** mencionar «en el DBGA» en una pregunta condicional («¿te parece bien? Si es así, la integro…») activaba el fast-path de edición (`tryBenchmarkDbgaEditTurn`) y persistía un DBGA truncado con solo «Fase 0 actualizado» en chat. Ahora `isUserExploringDbgaIntent` + clasificador `explore` evitan persistir; `looksLikeDbgaEditRequest` exige verbo de cambio junto al target; `wouldShrinkDbgaDangerously` rechaza docs que pierden secciones principales (p. ej. solo registro de cambios).
- **Deploy — API exit 1 por DI circular en LegacyFlowModule:** `ResolveChangeToFilesService` (y servicios legacy hermanos) inyectaban `ProjectsService` sin `forwardRef`, lo que rompía el bootstrap tras añadir `ProjectGenerationGuardService` (#420). Corregido con `@Inject(forwardRef(() => ProjectsService))`.
- **Blueprint — gaps recurrentes en Conformance tras generar:** el pipeline ahora reintenta una vez con feedback automático aunque llegue `gapsFeedback` del Workshop; reparación determinista post-IA (`blueprint-conformance-repair.util.ts`) inyecta entidades §3 faltantes, tecnologías §2 (incl. **Redis** en el detector de stack) y cabeceras obligatorias; § UI Design System pasa a **§9** (§8 reservado al checklist del prompt); post-check usa conformidad completa MDD ↔ Blueprint.
- **Contratos API — gaps `[API falta]` / `[API extra]` tras generar:** nuevo pipeline en `generateApiContracts` (lista exacta de endpoints §4 en el prompt, reintento LLM, reparación programática de filas faltantes); normalización de rutas `{id}` ↔ `:id` en `checkApiVsMdd`; extracción mejorada de tablas markdown (columna Ruta antes que Método, path params, `/health`). Util `api-conformance-repair.util.ts` + tests `conformance-api.spec.ts`.

- **Markdown — `stripOrphanFenceLineBeforeMermaid` no borra cierres válidos entre diagramas BRD:** la heurística eliminaba cualquier ` ``` ` seguido de heading + ` ```mermaid `, incluido el cierre legítimo del diagrama anterior. Eso dejaba un fence abierto desde §4.1 y el §5 (`---`, `## 5`, listas) se renderizaba como bloque de código. Ahora solo se quita el fence huérfano si **no** cierra un bloque ` ```mermaid ` abierto. cuando el LLM cierra el primer bloque con ` ```mermaid ` en lugar de ` ``` ` y abre un segundo `sequenceDiagram`, el render fallaba y dejaba texto suelto. Nuevo `repairMermaidFenceClosedWithMermaidTag` fusiona sequence/flowchart contiguos; entrecomilla mensajes sequence con `{`/`?key=` (p. ej. respuestas JSON SSO).
- **BRD generación — fences Mermaid eliminados al extraer (bug raíz):** `extractBrdFromLlmResponse` aplicaba `stripCodeFences` a **toda** la respuesta del LLM y **borraba** todos los ` ```mermaid ` antes de persistir, aunque el modelo los hubiera generado bien. Sustituido por `stripOuterMarkdownWrapperFence` (solo quita un envoltorio ` ```markdown ` exterior). Tests de regresión en `brd-extract.util.spec.ts`.
- **BRD generación — contrato Mermaid en prompt + reintento:** el system/user prompt tenía conflicto («listas numeradas para flujos» vs §4 Mermaid) y el outline describía fences en prosa sin ejemplo literal. Añadidos `BRD_MERMAID_OUTPUT_CONTRACT`, anti-patrones, ejemplos mínimos en user prompt, `validateBrdMermaidOutput` (≥4 fences, sin headers sueltos ni `- A --> B` fuera del fence) y reintento automático con `buildBrdGenerationRetryReminder` en `suggest-brd-from-dbga` y legacy `suggest-brd-from-codebase-doc`.
- **Mermaid — diagramas sin fence ` ```mermaid ` (solución general):** el LLM a veces vuelca diagramas como markdown plano (`flowchart LR`, `erDiagram`, `stateDiagram-v2`, `sequenceDiagram` en línea suelta) con aristas en listas `- A --> B`. El normalizador solo procesaba bloques ya cercados, por lo que `/format` no cambiaba nada. Nuevo paso `repairUnfencedMermaidInDocument` detecta declaraciones de diagrama fuera de fences, absorbe el cuerpo (incl. viñetas, `### Foo->>Bar`, líneas indentadas de sequence), envuelve en ` ```mermaid ` y normaliza. Cubre flowchart, erDiagram, stateDiagram y sequenceDiagram. BRD `/format` ahora informa «sin cambios» cuando no hay diff.

- **Mermaid BRD — viñetas unicode y `erDiagram` fugado:** el LLM suele volcar aristas de `flowchart` y relaciones de `erDiagram` como listas markdown (`•`, `-`, numeradas) **fuera** del fence ` ```mermaid `; el normalizador ya reparaba `sequenceDiagram` y flowchart con `-`/`*` pero no `•` ni cardinalidad ER. `repairFragmentedSequenceMermaidInDocument` ahora detecta `erDiagram` y re-absorbe relaciones huérfanas; `sequenceLineCore`/`normalizeMermaidDiagramBody` limpian viñetas unicode y listas numeradas dentro y fuera del fence. Prompt BRD reforzado: prohibido listas para conexiones; una entidad/relación por línea en `erDiagram`. Tests BRD-style en `mermaid-document.spec.ts`.

### Added

- **Generación de entregables en segundo plano (jobs + gates de orden):** la regeneración individual (Spec, Architecture, Blueprint, API, Tasks, etc.) y la cascada se encolan por defecto (`?queue=false` solo para sync explícito). Con **Redis** (`REDIS_URL`) los jobs BullMQ persisten aunque cierres el navegador; sin Redis, cola **in-memory secuencial por proyecto**. **`ProjectGenerationGuardService`** + `project-generation-guard.ts` (shared-types): **un job activo por proyecto**, dependencias por oleadas `DELIVERABLE_WAVES_BY_COMPLEXITY` (upstream debe estar **persistido**; estar en cola **no** cuenta como listo), bloqueo durante stream MDD. **`GET /projects/:id/generation-status`** expone `{ busy, activeJob, queuedJobs, mddStreamActive, gates }`; intentos fuera de orden → **409 Conflict**. Corregido bug **`generate-spec`** que encolaba como `tasks`. Workshop: polling de estado, banner informativo, botones deshabilitados según gates; Spec/Tasks vía `queueAndPoll` (timeout ~6 h). Ayuda: **`generacion-en-segundo-plano.md`** en el modal de ayuda.
- **SDD — precisión en generación de entregables (greenfield HIGH/MEDIUM):** iniciativa para que la cascada SDD produzca documentos **más completos y coherentes entre sí**, detectando gaps cross-artifact antes del handoff (caso de regresión: proyecto fintech/trading con servicios §2 ausentes en architecture, migraciones SQL sin task, phase0 sin propagar a tasks, scheduler inconsistente, etc.). **Qué se hizo:**
  - **Cascada por oleadas** (`DELIVERABLE_WAVES_BY_COMPLEXITY`, `@theforge/shared-types`): sustituye el `Promise.allSettled` total por dependencias reales — W0 noop MDD → W1 spec+architecture → W2 UC/HU/API/flujos/UX/blueprint (paralelo intra-oleada) → W2b sync pantallas (`UiScreensService.syncUiScreens`, omitido si MCP inactivo) → W3 tasks+infra+gobernanza → **W4 post-pase** condicional. *Por qué:* tasks/API/blueprint se generaban con siblings vacíos o stale; la latencia extra compra coherencia documental.
  - **Checklist greenfield** (`sdd-coverage-checklist.util.ts`): extrae del MDD §2–§5, phase0/research, blueprint y open gaps `[OPEN-GAP]`; se inyecta en prompts de `generateArchitecture`, `generateTasks`, `generateUseCases`, `generateLogicFlows`, `generateApiContracts`, `generateBlueprint`. *Por qué:* el checklist existía solo en legacy AS-IS; greenfield lo mencionaba en prompts pero nunca lo recibía.
  - **Phase0 bridge:** `phase0SummaryContent` / `phase0GapsJson` propagados vía `LegacyGenerateOptions` y `greenfieldGenerateOptions()`. *Por qué:* research identificaba gaps (M*, open gaps) que no llegaban a tasks ni API.
  - **Validadores deterministas** (`sdd-precision-checks.util.ts` + integración en `analyzeArtifacts`, `collectConformanceGaps`, W4): architecture vs MDD §2, migraciones por columna SQL, fases blueprint en tasks, scheduler canónico, research→tasks, RabbitMQ, schemas Zod en UC, pantallas vs logic-flows. *Por qué:* conformidad previa no leía SQL §3 ni servicios core ni phase0→tasks.
  - **Semáforo y PROGRESO:** HIGH baja a **AMARILLO** (score ≤ 82) si quedan gaps cross-artifact; `PROGRESO.md` incluye **Gaps SDD pendientes**. *Por qué:* evitar falsa sensación de completitud cuando tasks es espejo incompleto.
  - **Prompts endurecidos:** architecture, tasks, logic-flows, use-cases, phase0-deep-research (módulos §2, fases blueprint, scheduler único, Zod, formato `[OPEN-GAP]`).
  - **Tests:** fixtures genéricos en `__fixtures__/ia-trading-gaps/` (dominio fintech como golden file, **sin hardcode de projectId**).
- **Tasks con coordenadas exactas (MVP):** al regenerar `tasks.md`, si el proyecto tiene anclaje a código (`theforgeProjectId` + navigation map Ariadne, **ChangeScope** en `Stage.legacyChangeState`, o árbol `modules/` en architecture), The Forge activa **modo coordenadas** en el prompt: resolución determinista de archivos vía `ResolveChangeToFilesService` (capacidades MDD §1 o descripción del ChangeScope), hints de módulos Nest desde MDD §2/architecture, y formato T-NNN con **Archivo / Función / Línea / diff sugerido** (`tasks-coordinates-context.util.ts`, `tasks-prompt.md` §Coordenadas). *Por qué:* cerrar brecha B de `legacy-coverage-analysis` / entregable 6 de `implementation-scope.md` sin esperar scanner de formularios completo. *Cuándo:* mejora iterativa sobre código indexado; greenfield día 1 solo recibe hints de módulo hasta que exista repo en Ariadne.
- **MDD §2 Frontend — MCP gráfico en UI Library:** cuando hay un MCP gráfico compatible activo, la generación del MDD incluye su librería en **### 2.2 Frontend → Stack UI → UI Library** además del stack definido por el Arquitecto (ej. `Tailwind CSS + Radix UI + Kreo UI 5.3`). Hint en el prompt del Arquitecto (`buildUiMcpFrontendArchitectHint`) + inyección determinista idempotente en `prepareMddForOutput` (`mdd-inject-ui-mcp-frontend.util.ts`). Wiring en `createMddGraph` / `createMddGraphWithManager` y `runPrepareMddForOutput`. Tests: `mdd-inject-ui-mcp-frontend.util.spec.ts`.
- **SDD UI/UX accionable — pantallas, design-system, tasks y export Kreo-agnóstico:** reglas compartidas (`sdd-ui-ux-actionable-rules`) inyectadas en prompts de Guía UX/UI, User Stories, Tasks y Blueprint; MDD § UI/UX Design Intent reorientado a personas/journeys y referencia a `pantallas.md` (sin tabla entidad→componente ni `GET /api/v1/{tabla}`); `pantallas.md` accionable por rol/ruta con API verificable desde contratos; tasks UI atómicas por pantalla; sección **🎨 Criterios UI** en historias; doc-reconcile regenera `uxUiGuide` y `pantallas`; export spec-kit incluye `pantallas.md` limpio + `ui-project.json` opcional (solo si el MCP expone `validate_ui_project_instructions`); util `buildUiProjectInstructions` y split `---UI_PROJECT_JSON---` en `@theforge/shared-types`.
- **MCP gráfico — adaptador semántico genérico:** sustituye el adaptador vendor-specific Kreo por `semantic-catalog-ui-mcp.adapter` (tools `resolve_component_for_entity` + `get_ui_component_catalog`; alias legacy `kreo` → `semantic-catalog`); `resolveUiMcpAdapterById` en el registro; etiqueta **Catálogo semántico** en Ajustes (`getUiMcpAdapterLabel` en `@theforge/shared-types` + `UiMcpInstancesCard`); sin MCP activo la documentación SDD apunta a shadcn/ui + `design-system.md`.
- **Usuarios — editar nombre y correo (admin):** nuevo endpoint `PATCH /users/:id` (`updateUserProfileSchema`, admin-only) que actualiza `name` y/o `email` de un usuario. El email se normaliza (trim + lowercase) y debe ser único (`400` si ya existe); el rol y el `mcpSecret` no se tocan (siguen en sus endpoints dedicados). En la web, `UsersList` añade acción **Editar** (ícono lápiz en la fila desktop y botón en la card móvil) con un modal (email requerido, nombre opcional) que hace el `PATCH` y refresca la fila in situ sin recargar la lista.

### Changed

- **Entregables — cola por defecto:** `POST /projects/:id/generate-*` encola en background sin exigir `?queue=true` explícito en el cliente; el Workshop y el MCP pueden recargar el proyecto al día siguiente sin mantener la pestaña abierta.
- **SDD cascada — W4 más rápido (follow-up #417):** eliminados reintentos inline duplicados en `generateArchitecture` y `generateTasks` durante W1/W3 (un solo pase LLM por oleada); la corrección por gaps de precisión queda **centralizada en W4**. W4 ejecuta architecture, logic-flows y api-contracts **en paralelo** y **tasks al final** (tasks depende del upstream ya regenerado). *Por qué:* la versión inicial (#416) podía triplicar llamadas LLM (inline + W4 secuencial) y alargar la cascada HIGH a ~20 min; se mantiene la precisión con menos wall time (~10–14 min estimado en proyectos con muchos gaps).
- **MCP gráfico / SDD UI:** eliminado hardcode Kreo en prompts, enrich MDD/Blueprint, markdown de pantallas y reglas SDD; columna dinámica **Componentes ({libraryName})** o **Componentes UI**; anexo catálogo sin duplicar tokens.
- **MCP gráfico — componentes UI reales, design system inferido y deliverable «Pantallas»:** nueva sección de Ajustes **«MCP gráfico»** (`UiMcpInstancesCard`) para conectar MCPs de componentes UI team-wide (CRUD, activar, detectar compatibilidad con badge y librería/versión). The Forge define un **contrato UI MCP** (`@theforge/shared-types/ui-mcp-contract`: `describe_capabilities`, `list_components`, `resolve_component` obligatorios; `list_screens`, `get_design_tokens` opcionales; `UI_MCP_CONTRACT_VERSION`) y detecta compatibilidad vía `tools/list` + `describe_capabilities`. Backend nuevo `modules/ui-mcp` (`UiMcpService` CRUD + token cifrado con `TokenCryptoService`, `UiMcpClientService` con validación Zod, transporte JSON-RPC/SSE propio para evitar el bug de `baseUrl`, `UiMcpController` REST). Cuando hay un MCP **compatible y activo**, un `UiComponentResolver` pluggable (`McpUiComponentResolver` con **fallback por-entidad** al `HeuristicUiComponentResolver`) sustituye los componentes genéricos por reales en **UI/UX Design Intent** del MDD (`mdd-enrich-uiux-intent`, ahora async) y en **§8 del Blueprint** (`blueprint-enrich-ui-system`, ahora async); sin MCP compatible activo se conserva la generación heurística actual. Nuevo deliverable **«Pantallas / UI Screens Spec»** (texto, sin TSX ni preview): `UiScreensService.syncUiScreens` (usa `list_screens` con respaldo por-entidad vía `resolve_component`) + `POST /projects/:id/ui-screens/sync`, persistido en `Project.uiScreensContent`/`Stage.uiScreensContent`; pestaña **Pantallas** en el Workshop con botón **Sincronizar**, visible solo si hay MCP compatible activo. La **Guía UX/UI** infiere el design system desde el MCP (`get_design_tokens` + `list_components`) anexando una sección dedicada, con fallback al design system heurístico/Ariadne del LLM. Prisma: modelo `UiMcpInstance` + `uiScreensContent` en `Project`/`Stage` (migraciones nuevas). Specs de contrato, transporte, resolver, ensamblador de pantallas y sección de design system; los specs heurísticos de enrich/blueprint siguen verdes.
- **BRD — diagramas Mermaid obligatorios (§4):** el prompt de generación (`brd-generation-prompt.md` + `BRD_SECTION_OUTLINE`) ahora exige una nueva sección **§4 Diagramas de referencia (Mermaid)** con: (1) **Arquitectura de integración (el ecosistema)** — `flowchart` con sistemas/actores de negocio sin HTTP ni tablas; (2) **Diagrama entidad-relación** — `erDiagram` con entidades corporativas; (3) **2–3 flujos críticos** — un diagrama por flujo (`stateDiagram-v2`/`flowchart`/`sequenceDiagram`). Guardas de sintaxis alineadas con casos de uso/handoff (un fence por diagrama, etiquetas entrecomilladas, sin `subgraph_ID`). Secciones posteriores renumeradas (Alcance §5, Reglas §6, …). Aplica a `suggest-brd-from-dbga`, legacy BRD y refinamiento chat (`BRD_CHAT_REFINE_BUSINESS_RULES`).
- **Docs MCP Server (`@theforge/docs-mcp-server`):** nuevo servidor MCP con el SDK oficial de Anthropic que sirve la documentación estructurada de `docs_mcp/` a agentes de IA (filosofía atómica tipo Astryx). **Recursos:** `docs://manifest` (JSON con índice/jerarquía) y `docs://<section>/<topic>` (página Markdown limpia). **Herramientas:** `search_docs(query)` (búsqueda por palabras clave con fragmentos rankeados) y `get_component_api(componentName)` (solo Props/Tipos/Uso + reglas de diseño). Transporte **stdio** (Cursor) y **HTTP streamable** (`--http`, `/health`). Entrada en `.cursor/mcp.json` (`theforge-docs`). Smoke test: `packages/docs-mcp-server/scripts/smoke.mjs`.
- **Corpus `docs_mcp/` (14 páginas):** `DOCUMENTATION_TEMPLATE.md` + **componentes** con props exactas del código (`button`, `badge`, `card`, `input`, `dialog`, `empty-state`), **arquitectura** (`monorepo-overview`, `docs-mcp-server`, `data-layer` web↔API, `estado-workshop-store` Zustand, `mdd-semaforo` con las dos capas de semáforo, `agentes-ia-langgraph` Manager+nodos+BYOK, `integracion-new-legacy` con la Regla de Oro) y **guías** (`consumir-docs-mcp`).
- **Handoff Spec — `/format` (reformatea Mermaid y repara `subgraph` persistido):** el comando de chat `/format` (alias `/formatear`, `/reformatear`, `/formato`) ahora opera también en la pestaña **Handoff Spec** (antes caía en «tab sin documento formateable»). Formatea el documento **guardado** (no solo el render) vía `formatDocumentMarkdown` → `normalizeMermaidInDocument`, lo que **repara de forma definitiva** los diagramas con header corrupto `subgraph_NEW["…"]` → `subgraph NEW["…"]` y demás normalización Mermaid/tablas/fences, y lo persiste con `persistHandoffSpecContent`. Útil cuando el documento fue generado por un build anterior al fix y el auto-repair en render no bastaba. `formatDocumentForActiveTab` (case `handoff-spec`) + `handoff-spec` añadido a `TABS_WITH_FORMAT_COMMAND`/`ActiveTab` para que el chip `/formatear` y el placeholder aparezcan en esa pestaña.
- **Casos de Uso — diagrama Mermaid por cada CU:** el prompt (`use-cases-prompt.md`) ahora exige, **además** de la tabla del caso (actor, precondiciones, flujo principal, alternativos/excepciones, postcondiciones), **un** diagrama Mermaid que represente *ese* caso. **Preferencia `stateDiagram-v2`** (estados del recurso y transiciones, con `[*]` y eventos en las aristas), con fallback a `flowchart` (procesos con decisiones) o `sequenceDiagram` (interacción entre actores/sistemas) según el caso. Incluye las guardas de sintaxis ya probadas (un solo fence ` ```mermaid ` por diagrama, sin partirlo ni usar otra etiqueta de lenguaje, etiquetas con `/{}:()` entre comillas, `subgraph ID["Título"]`, declarar cada estado/nodo una sola vez, definir todas las transiciones). Aplica también al flujo legacy etapa 1 AS-IS (usa el mismo prompt base).
- **Handoff Spec — sección «Gaps y decisiones pendientes»:** el documento ahora incluye una **tabla consolidada de gaps** (`GAP-NN`: item(s) afectados, tipo, descripción, qué bloquea, acción/decisión requerida, dueño sugerido `Equipo NEW`/`Equipo LEGACY`/`Ambos`) que reúne en un solo lugar lo que hoy quedaba disperso por item: endpoints inexistentes, contratos/DTO sin definir, tablas/relaciones por crear y decisiones de diseño abiertas. Deduplica gaps compartidos por varios items y prohíbe inventarlos (solo los derivados de la evidencia o de la ausencia comprobada de un contrato/endpoint en el contexto del proyecto NEW). El Resumen añade el contador «Gaps bloqueantes: n». Cambio de prompt (`integration-agent-prompt.md`).
- **Handoff Spec — cita el endpoint exacto del proyecto NEW:** el redactor ahora recibe los **Contratos de API del proyecto NEW** (`apiContractsContent`, deliverable etapa→proyecto) + su MDD §4 como contexto (`newApiContext`). Cuando un item propone consumir/exponer un endpoint (p. ej. «obtener `margen_minimo` consumiendo el endpoint del microservicio»), el prompt obliga a escribir el **método + ruta concretos** definidos en esos documentos en vez de la frase genérica «el endpoint del microservicio»; si la ruta no existe en los contratos NEW, se marca como pregunta abierta. Funciona al sincronizar desde el proyecto LEGACY (lee el NEW vinculado) o desde el NEW (lee el propio). `IntegrationAgentService.gatherNewApiContext`.
- **Handoff Spec — sondeo profundo de Ariadne por item:** el redactor (`integration-agent.node.ts`) ya no se limita a `validate_before_edit` + un único `semantic_search`. Por cada NEW-LEG ahora lanza **en paralelo**: `ask_codebase` con una pregunta dirigida a §3/§4 (¿qué tablas/columnas/relaciones EXISTEN?, ¿qué endpoints/servicios se afectan o deben crearse?, ¿qué archivos/símbolos son los puntos de integración?), `semantic_search` con **palabras clave de dominio** extraídas del item (incl. snake_case tipo `medio_costo`, segmentos de ruta de API) y `validate_before_edit` por símbolo PascalCase. La auth por-usuario del MCP (URL + token de Ariadne en Ajustes) se reenvía vía `X-M2M-Token`. El prompt ahora exige **afirmar con base en la evidencia** y reservar «verificar manualmente» solo cuando el bloque de evidencia esté realmente vacío (evita falsos «Sin evidencia…» cuando Ariadne sí responde). Helpers puros `extractDomainKeywords` / `buildItemQuestion` con tests (`integration-agent.node.spec.ts`).
- **Handoff Spec — diagrama por cada NEW-LEG:** el prompt del IntegrationAgent ahora pide, **por cada item NEW-LEG**, el/los diagrama(s) Mermaid que mejor expliquen ese requerimiento (no solo el diagrama global de integración): `erDiagram` para cambios de esquema (§3), `sequenceDiagram` para interacciones/contratos de API (§4), `flowchart` para flujos con decisiones, `stateDiagram-v2` para transiciones de estado; puede combinar varios cuando el item toca modelo y flujo. Incluye guardas de sintaxis (entrecomillar etiquetas con `/ { } :`, `subgraph ID["Título"]`, definir aristas).
- **Handoff Spec — edición manual + diagramas Mermaid:** la pestaña **Handoff Spec** ahora permite **editar** el documento (toggle *Editar*/*Vista previa*, autoguardado por blur/debounce vía `persistHandoffSpecContent`), no solo verlo. El prompt del IntegrationAgent (`integration-agent-prompt.md`) instruye generar **diagramas Mermaid** (`flowchart` de integración NEW→LEGACY, `erDiagram` para cambios §3, `sequenceDiagram`/`flowchart` para §4), que se renderizan en la vista previa vía `MddViewer`/`MarkdownMermaid`.
- **IntegrationAgent — `handoff-spec.md` dinámico (NEW→LEGACY):** nuevo agente especializado que traduce los items `NEW-LEG-*` registrados en la Matriz de Trazabilidad en requerimientos técnicos para el equipo legacy (Brownfield), alineados con MDD §3 (Modelo) y §4 (API). Patrón **Plan-then-Execute**: el redactor (`ai-analysis/nodes/integration-agent.node.ts`, `runIntegrationAgent`) sondea el grafo LEGACY de AriadneSpecs por item (`validate_before_edit` / `semantic_search`) y sintetiza el documento; lo orquesta `IntegrationAgentService`. **Gobernanza (Regla de Oro):** organiza y profundiza los items existentes, nunca crea handoffs. Endpoints `POST /projects/:id/integration/sync-handoff-spec` y `.../stages/:stageId/sync-handoff-spec`. Persistencia: `Stage.handoffSpecContent` (aplanado a Project como el resto de entregables). UI: pestaña **Handoff Spec** (read-only) en el Workshop con botón **«Sincronizar Especificación de Handoff»** (solo proyectos LEGACY). Prompt `apps/api/src/modules/ai/prompts/integration-agent-prompt.md`. Hook preparado del Manager (`detectLegacyIntegrationIntent`) que sugiere la sincronización al detectar intención de integración legacy. Prisma: migración `20260625120000_add_handoff_spec_content`.
- **Integración — revertir promoción de handoff (`abandon-handoff`):** `POST /projects/:id/integration/stages/:stageId/abandon-handoff` archiva una etapa legacy promovida por error (`workflowStatus: ARCHIVED`, visible en el selector del Workshop), congela el snapshot de entregables si falta, conserva `handoffSnapshot` + `abandonedAt` para auditoría, limpia `legacyStageId` en los ítems NEW-LEG y en las filas `IntegrationTrace`, y libera los ítems a `sent` (re-promovible) o `rejected` (`rejectReleasedItems`). Si la etapa abandonada estaba activa, activa la etapa 1 baseline (o `activateStageId`); el enlace NEW↔LEGACY se mantiene. UI: botón **Revertir promoción** en `IntegrationPanel`. `abandon-handoff.util.ts` (+ spec), schemas en `@theforge/shared-types`.
- **Diagramas Mermaid en tutorial/ayuda + visor a pantalla completa:** los bloques ` ```mermaid ` del tutorial brownfield (`ProjectTutorialDialog`) y de la ayuda del Workshop (`WorkshopHelpModal`) se renderizan como SVG mediante `MarkdownMermaid.tsx`, compartido también por `MddViewer`. Cada diagrama incluye botón **Pantalla completa** (overlay `100dvh` con scroll; Esc / cerrar para volver al documento), útil para diagramas ER densos en el MDD. Diagramas de flujo NEW↔LEGACY añadidos en `apps/web/src/content/tutorial/brownfield.md`.

### Fixed

- **Mermaid — auto-repara `subgraph_ID[…]` ya persistido (documentos viejos, sin re-sync):** un `handoff-spec.md` generado por un servidor anterior al fix de subgraph quedó con el header corrupto `subgraph_NEW["…"]` / `subgraph_LEGACY["…"]` **horneado en el contenido guardado** (el único diagrama con `subgraph`, por eso era el único que fallaba mientras el resto renderizaba). El normalizador solo **prevenía** crear esa corrupción, pero no la **reparaba**; como el render del web re-normaliza en cada carga, `normalizeMermaidDiagramBody` ahora restaura `subgraph_<id>` → `subgraph <id>` cuando tras el id viene `[`, `(` o `"` (header inequívoco), arreglando el documento existente sin regenerarlo por LLM. Test con el cuerpo corrupto exacto en `mermaid-document.spec.ts`.
- **Mermaid handoff-spec — etiquetas truncadas y prosa tragada por el 2.º fence:** dos correcciones sobre el normalizador (`mermaid.ts`) tras revisar un `handoff-spec.md` real ya desplegado. (1) **Truncación de etiquetas (bug propio):** `normalizeMermaidDiagramBody` recortaba toda etiqueta entrecomillada a **56 caracteres**, mutilando textos legítimos con `<br/>` o rutas (`"Microservicio … (Node/Express)"` → `"… (Node/Expre"`, `-->|"… (endpoint a crear)"|` → `… (endpoint a cre`); tope subido a **120** (`MAX_MERMAID_LABEL_CHARS`, solo corta prosa desbocada). (2) **Fence partido sin cerrar que se traga la sección siguiente:** cuando el LLM cierra el `mermaid` tras los `participant` y vuelca los mensajes en un ` ```dockerfile ` que envuelve además la prosa del item siguiente, `mergeSplitMermaidContinuationFences` ahora toma **solo el prefijo de líneas que son sintaxis Mermaid** (`splitMermaidContinuationPrefix`) y **re-emite el remanente como markdown**, en vez de fusionar todo el bloque (el umbral del 50% anterior tragaba/strippeaba el encabezado `### NEW-LEG-N` y los bullets). Tests con los fragmentos exactos del documento que falló en `mermaid-document.spec.ts`.
- **Mermaid handoff-spec — fences partidos y aristas fugadas:** el normalizador (`mermaid.ts`) ahora repara dos corrupciones recurrentes del LLM: (1) un diagrama partido en un **segundo fence con lenguaje arbitrario** (` ```dockerfile `, ` ```text `) se **fusiona** en el bloque `mermaid` original (`mergeSplitMermaidContinuationFences`), salvo que el segundo bloque arranque su propia declaración de diagrama (no fusiona `erDiagram` + `flowchart` distintos); (2) las **aristas de flowchart** que el LLM dejó fuera del fence (`### A -->|x| B`, `- A --> B`) se re-absorben — antes solo se reabsorbían líneas de `sequenceDiagram` (`isOrphanFlowchartLine`; `repairFragmentedSequenceMermaidInDocument` ahora detecta la familia del diagrama). Además limpia el `\n` literal en etiquetas (→ espacio; el prompt pide `<br/>`) y entrecomilla llaves en etiquetas de **arista** (`-->|"…/{id}/…"|`), no solo de nodo. El prompt del IntegrationAgent refuerza: un solo fence ` ```mermaid ` por diagrama, sin partirlo, sin otro lenguaje, sin líneas en blanco internas, sin `\n` literal, y **declarar cada nodo/entidad una sola vez** (evita entidades duplicadas). Tests en `mermaid-document.spec.ts`.
- **Mermaid — `subgraph ID[Título]` ya no se corrompe al normalizar:** `normalizeMermaidDiagramBody` aplicaba la regla «une `palabra espacio palabra[`» (pensada para IDs de nodo con espacios) también a las líneas `subgraph NEW[Microservicio…]`, generando `subgraph_NEW[…]` (sintaxis inválida → "No se pudo mostrar el diagrama"). Ahora se exceptúan las líneas que empiezan por palabra clave de bloque (`subgraph`, `state`, `class`, `namespace`, `direction`). Además, las etiquetas de nodo con llaves (paths tipo `/{id}`) se entrecomillan automáticamente para no romper el parser. Cubierto con tests en `mermaid-document.spec.ts`.
- **IntegrationAgent — handoff-spec visible y generable en ambos proyectos:** la pestaña **Handoff Spec** ahora aparece en proyectos **NEW y LEGACY** (no solo LEGACY), como artefacto de acuerdo mutuo (el NEW valida el modelado de la integración; el LEGACY corrobora el impacto). Además, `resolvePromptContext` ya no devuelve «sin items» en la etapa 1 (AS-IS) del legacy: cuando no hay snapshot de etapa promovida (2+), usa como *fallback* los items **SENT/ACCEPTED** del proyecto NEW enlazado, permitiendo sincronizar antes de promover una etapa.
- **Deploy Dokploy — API exit 1 tras build OK:** Entrypoint endurecido: `safe-schema-sync.sql` antes de `migrate deploy`, `resolve --applied` cuando `db push` adelantó columnas (`agentGovernanceContent`, merge suite), host Postgres desde `DATABASE_URL` (no `localhost`), validación explícita de `TOKEN_MASTER_KEYS` / `CORS_ORIGINS` vacío, log en `bootstrap().catch`.
- **Nest circular dependency (merge):** `ProjectsModule` importaba `AiAnalysisModule` solo por `Phase0InterviewService` → `Phase0Module` dedicado; rompe ciclo `AiAnalysisModule ↔ ProjectsModule`.
- **safe-schema-sync:** `FavoriteProject_userId_projectId_key` idempotente si ya existe como índice; `postgresql-client` en imagen API; fallback `mcpSecret` vía Prisma (sin `psql`).
- **BUILD_CACHE_BUST**: 94 → 96

- **BUILD_CACHE_BUST**: 96 → 97 (release 0.13.0)

## [0.12.0] — 2026-06-12

### Added

- **Fusión de proyectos en Paso 0:** Sintetiza el DBGA / borrador Fase 0 de **2 o más** productos en un destino (proyecto nuevo por defecto o existente), con vista previa, detección de conflictos y linaje.
  - `POST /projects/merge` — body `projectMergeBodySchema` (`@theforge/shared-types`): `sourceProjectIds`, `targetMode`, `deleteSources` (`keep` \| `archive` \| `delete`), `resetDownstream` (limpia MDD y entregables), `createSuite` (`parentProjectId` en fuentes), `includeBenchmark`, `autoAudit`, `preview`.
  - `ProjectMergeService` + prompt `merge-phase0-prompt.md`; conflictos deterministas (`project-merge-conflicts.util.ts`) + reporte LLM.
  - Prisma: `archivedAt`, `mergedFrom` (JSON), `parentProjectId` (suite). Migración `20260612120000_project_merge_suite`. `findAll` excluye archivados.
- **Dashboard — fusión multi-select:** Checkbox en carpetas para todos los usuarios; barra inferior con **Fusionar** (≥2 seleccionadas). Borrar masivo sigue solo admin.
- **`ProjectMergeDialog`:** Configuración, preview de markdown/conflictos y confirmación; abre Workshop del proyecto resultante.
- **Auditoría post-fusión:** `autoAudit` lanza `Phase0InterviewService.audit()`; `Phase0ManualAudit` acepta `initialAudit` para reanudar preguntas.
- **MCP:** tool `merge_projects` → `POST /projects/merge`.

### Fixed

- **Paso 0 — finalize tras auditoría:** `normalizePhase0Document` / `mergePhase0Borrador` evitan crash cuando el LLM devuelve borrador parcial (`proposito` o `roles.permisos` ausentes) al serializar con `phase0ToMarkdown`.

### Architecture

- `ProjectsModule` importa `AiAnalysisModule` para reutilizar `Phase0InterviewService` en el merge.
- Heurística de fallback si el LLM de fusión falla; el destino en `targetMode: existing` no recibe `deleteSources` sobre sí mismo.

## [0.11.3] — 2026-05-26

### Fixed

- **Deploy Dokploy — `failed to solve: base name (${NGINX_IMAGE})`:** `FROM` con imágenes ECR fijas en Dockerfiles (sin `ARG` en stage base); algunos builders no sustituyen build-args en el segundo stage.

### Changed

- **BUILD_CACHE_BUST**: 93 → 94

## [0.11.2] — 2026-05-26

### Fixed

- **Deploy Dokploy — TLS timeout a Docker Hub:** Builds y servicios `postgres`/`redis` usan por defecto **ECR Public** (`public.ecr.aws/docker/library/...`) en lugar de `docker.io`. Override `POSTGRES_IMAGE` / `REDIS_IMAGE` en compose/.env.

### Changed

- **BUILD_CACHE_BUST**: 92 → 93

## [0.11.1] — 2026-05-26

### Added

- **Media runtime desde instancia de provider (BYOK/tenant):** STT y modelo de visión se resuelven desde `ProviderInstance` / `UserProviderConfig` (`visionModel`, `sttModel`, respaldo en `extras`), no desde variables de entorno del servidor.
  - `UserProvidersService.resolveVisionRuntime`, `getRuntimeMediaConfig` y `resolveVisionModelForRuntime` en `provider-config.helpers.ts`.
  - `GET /audio/config` devuelve `{ sttModel, visionModel, supportsVision, supportsStt }` para el chat.
  - `AiService.describeImagesForChat` usa `resolveVisionRuntime` antes de describir imágenes.
- **Autoguardado no invasivo en Workshop:** `persist-field-guard` evita que un PATCH tardío pise texto si el usuario siguió escribiendo; `WorkshopDocTextarea` no aplica `value` externo con foco; guía UX/UI deja de mutar YAML en debounce (solo en blur).
- **Reparación Mermaid — flujo webhook aplanado:** `looksLikeJsonFlattenFlowchart`, `repairFlattenedWebhookFlowchart` y `webhookSyncFlowchartBody()` en `@theforge/shared-types`; las secciones «Flujo de…» con bloque existente se reparan en lugar de borrarse (`repair-flow-sections`).

### Changed

- **Chat (web):** `ChatContainer` consulta `/audio/config` y deshabilita adjuntar imagen o micrófono solo cuando la instancia activa no expone modelo (mensaje apunta a Ajustes → Gestionar instancias). Ambos layouts del compositor reciben las mismas props de visión.
- **Upsert de instancias:** `buildModelFields` con `visionModel: undefined` ya no fuerza el default del catálogo al actualizar; `provider-instances.service` conserva `existing.visionModel` si el DTO no lo envía.
- **Chat Fase 0 / Benchmark:** El asistente en pestaña benchmark persiste en `dbgaContent` (panel Análisis DBGA), no en Deep Research; mensajes con imagen (p. ej. ERD) refinan DBGA con contexto de visión; `done` del stream expone `dbgaContent` y `phase0SummaryContent`; eliminado mirror incorrecto DBGA → `phase0SummaryContent` en orquestador.
- **BUILD_CACHE_BUST**: 91 → 92 (`docker-compose.yml`, Dockerfiles api/web/mcp)

### Fixed

- **Falso «sin modelo de visión»** con instancia ya configurada (`llama/…-vision-instruct:floor`, etc.): el runtime y la UI leían env o columna sin merge; ahora la cadena instancia → `resolveVisionModelForRuntime` → `/audio/config` alimenta el adapter (`visionModelChain` sin modelos vacíos).
- **Benchmark chat sin cambio visible en Fase 0:** heurística `dbgaReflectsUserEditIntent`, `effectiveUserMessage` con bloque de visión, orden de persistencia del log tras resolver DBGA, y ack `BENCHMARK_CHAT_NO_CHANGE` cuando no aplica edición.
- **Cursor al final del textarea** tras autoguardado en paneles de documento estándar, DBGA, Benchmark y guía UX/UI.
- **Formateo `/formatear`:** diagramas `flowchart TD` con cadena `s0→s1→…` (JSON del webhook aplanado) y texto de Beneficios dentro del bloque Mermaid.

### Architecture

- `openai-compatible.adapter.ts`: cadena de modelos de visión desde runtime de instancia (`visionModel`, fallback en `extras.visionModelFallback`, chat).
- `OPENROUTER_DEFAULT_VISION_MODEL` en `llm-config.ts` queda como referencia de catálogo al crear config vacía, no como override de servidor.
- Tests: `provider-config.helpers.spec.ts`, `resolveVisionRuntime` en `user-providers.service.spec.ts`, `dbga-edit.util.spec.ts`, `persist-field-guard.spec.ts`, `repair-flow-sections.spec.ts`.

## [0.10.1] — 2026-05-25

### Fixed

- **Healthchecks en docker-compose:** Reemplazados `127.0.0.1:3000` y DNS service-name (`theforge-mcp:3000`) por `localhost:3000` en los healthchecks de `theforge-api` y `theforge-mcp`. `127.0.0.1` daba falso negativo en Dokploy (monitor externo apunta al host físico, no al contenedor). DNS por service-name fallaba en Swarm por hairpin VIP. `localhost` es portable en Compose y Swarm.
- **BUILD_CACHE_BUST**: 88 → 89

## [0.11.0] — 2026-05-25

### Added

- **Design References**: Catálogo de 54 design systems reales (Stripe, Linear, Vercel, etc.) para inspirar la Guía UX/UI.
  - `GET /api/design-refs` — lista todas las referencias
  - `GET /api/design-refs/:slug` — detalle completo con tokens de diseño
  - `POST /api/design-refs/auto-match` — matching automático por dominio del MDD
  - `POST /api/design-refs/scan-url` — escáner de URL para extraer tokens (stub)

- **uxGuideDesignRef**: Nuevo campo en el modelo Project para seleccionar design reference.
  Soporta slugs del catálogo, "auto" para matching automático, o URL personalizada.

- **Inyección en prompt UX/UI**: Cuando hay un design reference seleccionado, el LLM recibe los tokens de ese diseño como referencia visual para adaptar al proyecto. Con instrucciones explícitas de no copiar textualmente.

- **DesignRefSelector**: Componente frontend con selector visual en dropdown categorizado + URL personalizada + auto-match.

### Architecture

- Nuevo módulo `design-ref` con service, controller y data catalog.
- Integración en `ai.service.ts` → `appendUxGuideStitchPolicy()` para inyectar tokens.
- Integración en `ux-guide-llm-context.ts` para pasar el design ref a opciones del LLM.
- Prompt `ux-ui-guide-prompt.md` actualizado con instrucciones para design references.
- **DesignRefSelector**: Texto descriptivo de la funcionalidad visible en el componente.

### Fixed

- **DesignRefSelector**: Cierre de div faltante que rompía el build.
- **DesignRefItem interface**: Agregado campo `colors` faltante (TS2339).
- **ux-guide-llm-context.ts**: Import path corregido de `./data/` a `../design-ref/data/` (TS2307).
- **design-ref.service.ts**: Import no usado `DESIGN_REFERENCES` eliminado (TS6133).
- **BUILD_CACHE_BUST**: 90 → 91

## [0.10.0] — 2026-05-23

### Added

- **Fase 0 Interactiva — Entrevistador IA guiado:** Nuevo módulo dentro del pipeline de especificación que permite al usuario describir su idea (o pegar un documento externo) y recibir un borrador inicial de 8 secciones. Luego, el entrevistador hace **una pregunta a la vez** (máx 5) para llenar gaps críticos, actualizando el borrador en vivo tras cada respuesta. Al completarse, el documento se serializa a markdown y se inyecta como `dbgaContent` para que el pipeline MDD existente lo consuma automáticamente.
  - `ai-analysis/phase0/phase0.types.ts` — interfaces del documento (8 secciones: propósito, entidades, reglas, flujos, roles, integraciones, edge cases, pendientes)
  - `ai-analysis/phase0/phase0-gap-analyzer.ts` — 7 reglas lógicas de validación por criticidad (sin LLM, funciona como fallback)
  - `ai-analysis/phase0/phase0-to-markdown.ts` — serializa el JSON estructurado a markdown legible para el pipeline
  - `ai-analysis/phase0/phase0-interview.service.ts` — orquestador del loop: start → question → answer → finalize
  - 3 prompts en `prompts/phase0/`: arranque (idea/doc → borrador + gaps), question (una pregunta a la vez), update (respuesta → actualización)
  - 4 endpoints REST: `POST /ai-analysis/phase0/start`, `GET phase0/question/:threadId`, `POST phase0/answer`, `GET phase0/state/:threadId`
  - DB: 3 campos nuevos en `Project` (`phase0Status`, `phase0Gaps`, `phase0Questions`) + safe-schema-sync.sql
- **Frontend Phase0InterviewPanel:** Nuevo componente React con input inicial, indicador de progreso (5 dots), una pregunta a la vez con respuesta inline, borrador visible toggle, y estados idle/starting/interviewing/done/error. Integrado en la pestaña Fase 0 del Workshop.

### Changed

- **WorkshopView:** La pestaña Fase 0 ahora muestra el entrevistador interactivo cuando no hay `dbgaContent`, y el flujo legacy (DBGA) cuando ya existe contenido. La integración es transparente: al completar la entrevista, se genera `dbgaContent` y el panel legacy se muestra automáticamente.
- **load-prompts.ts:** Registro de `PHASE0_ARRANQUE_PROMPT`, `PHASE0_QUESTION_PROMPT`, `PHASE0_UPDATE_PROMPT` en el loader central.
- **AiAnalysisController / Module:** Import, provider, export e inyección de `Phase0InterviewService`.
- **BUILD_CACHE_BUST**: 80 → 81

## [0.10.2] — 2026-05-25

### Fixed

- **Orquestador IA — cambios de usuario con prioridad sobre inferencia del LLM:** El prompt del sistema ahora incluye instrucciones explícitas para que el LLM **no evalúe cambios como "ya cubiertos" o "impacto mínimo"**. Cuando el usuario expresa un requisito explícito (ej. "necesitamos X", "queremos Y", "falta Z", "usa W"), el LLM debe tratarlo como orden y devolver el `---FIN_MDD---` con el documento actualizado. Se corrigieron 3 puntos en `ai.service.ts`: la instrucción de desambiguación (línea 150) y las 2 reglas MDD (líneas 177 y 342).
  - `apps/api/src/modules/ai/ai.service.ts` — 3 cambios en prompts del sistema

### Changed

- **BUILD_CACHE_BUST**: 87 → 88 (Dockerfiles), 84 → 88 (docker-compose.yml)

---

## [0.10.1] — 2026-05-23

### Fixed

- **Phase0 build fix:** Eliminado import no usado de `Phase0QA` en `phase0-interview.service.ts` que rompía el build estricto de TypeScript en Docker.

### Changed

- **BUILD_CACHE_BUST**: 81 → 82

## [0.10.2] — 2026-05-23

### Fixed

- **Prompts Fase 0 contaminados con tecnología:** Los 3 prompts (arranque, question, update) no limitaban a análisis de dominio de negocio. El LLM respondía con decisiones técnicas (AriadneSpecs, PostgreSQL, FalkorDB, BullMQ, etc.) que corresponden al MDD, no a Fase 0. Se agregaron guardrails explícitos: instrucciones de QUÉ no incluir y conversión de lenguaje técnico a concepto de negocio.

### Changed

- **BUILD_CACHE_BUST**: 82 → 83

## [0.10.3] — 2026-05-23

### Fixed

- **MCP Server crash al inicio:** El Dockerfile del MCP copiaba `package.json` del mcp-server a la raíz (`./`) en vez de a su ruta correcta (`./packages/mcp-server/`), lo que rompía la resolución del workspace `@theforge/shared-types` desde node_modules hoisted.

### Changed

- **BUILD_CACHE_BUST**: 83 → 84

---


---

## [0.9.2] — 2026-05-22

### Fixed

- **Diagramas Mermaid con errores de sintaxis en el MDD:** El pipeline de normalización interna (`sanitizeMermaidBlock`) solo corregía espacios unicode y comas `PK, FK`, pero no los errores estructurales más comunes que el LLM genera: IDs con espacios, bloques alt/opt/loop sin cerrar, subgraphs sin `end`, quotes inconsistentes, etc. Estos sí los corrige la herramienta experta `normalizeMermaid` de `@theforge/shared-types/mermaid`, pero no estaba integrada en el pipeline de persistencia.
  - `sanitizeMermaidBlock` ahora llama a `normalizeMermaid` después de sus correcciones básicas — corrige IDs, cierra bloques, normaliza quotes automáticamente
  - `validateMermaidSyntax` ahora también ejecuta `validateMermaid` (experta) además del chequeo de `PK, FK`
  - Corre en cada `PATCH /projects/:id` via `mddUpdatePipeline.process()` antes de persistir
- **`validateMermaid` de shared-types no reconocía `flowchart`:** La regex de detección de tipo solo incluía `graph`, no `flowchart`. También se pasaba el contenido con fences a `validateMermaid`, que espera el contenido crudo. Se usa `require()` dinámico para evitar errores de moduleResolution en build.
- **Frontend no normalizaba diagramas viejos con la experta al renderizar:** El backend ya aplica `normalizeMermaid` de shared-types al persistir (PATCH), pero diagramas guardados antes del fix quedan con errores en DB. El frontend solo aplicaba normalización básica (unicode spaces, indent, keyword casing) sin usar la experta. Se importa `normalizeMermaid` de `@theforge/shared-types/mermaid` y se aplica como pre-paso en ambos paths de render (useEffect y ReactMarkdown custom renderer), cubriendo todos los tipos de diagrama (graph, flowchart, sequenceDiagram, erDiagram, etc.).

### Changed

- **BUILD_CACHE_BUST**: 79 → 80

---

## [0.9.1] — 2026-05-22

### Fixed

- **§6 Seguridad no se generaba con DeepSeek/Claude:** `stripThinkingTags()` solo limpiaba tags HTML-style (``), ignorando los formatos nativos de DeepSeek (`` ```think``` ``) y Claude. El texto con razonamiento llegaba a `isCorruptedSecurityLlmText()` que lo descartaba como corrupto, eliminando toda la sección 6.
  - `stripThinkingTags` ahora también remueve fenced code blocks con "think/thought/reasoning"
  - Patrón `"6\.\s*Seguridad"\s*:` removido de `CORRUPTED_SECURITY_TEXT_PATTERNS` — matcheaba falsos positivos dentro de valores JSON válidos
  - `parseSecurityLlmResponse` ahora prueba legacy JSON (`{ securitySection }`) antes del chequeo de corrupción, alineado con el formato del prompt default
- **Prompts MDD con supresión de razonamiento explícito:** Software Architect, Security, Integration y MDD Auditor ahora incluyen "NO uses tags de razonamiento ni pienses en voz alta. Devuelve ÚNICAMENTE el JSON." para prevenir thinking output desde la fuente.
- **`prepareMddForOutput` pierde §6 al reconstruir desde structured:** Nueva guarda en `shouldPreferDraftOverStructured`: si el draft tiene contenido real en §6 (>15 chars, no "Pendiente") pero el structured solo tiene placeholder, se preserva el draft.

### Changed

- **BUILD_CACHE_BUST**: 75 → 76

---

## [0.9.0] — 2026-05-22

### Added

- **Enriquecimiento semántico UI/UX en MDD:** Nueva sección `## UI/UX Design Intent` añadida automáticamente al final del MDD. Clasifica cada entidad del modelo de datos (`CREATE TABLE` de §3) como `WorkflowProcess`, `DataRegistry` o `Configuration`; infiere lifecycle states con colores sugeridos; asigna `component_type` semántico (KanbanBoard, DataTable, PropertyGrid, etc.) y mapea props del modelo a props del componente. Implementado en `utils/mdd-enrich-uiux-intent.ts`; integrado en `prepareMddForOutput()` (chokepoint único de salida MDD). No altera contenido previo.
- **Sección 8: UI Design System & Component Mapping en Blueprint:** Nueva sección anexada automáticamente al final del Blueprint. Clasifica las entidades del MDD §3 (`WorkflowProcess`, `DataRegistry`, `Configuration`), asigna componentes recomendados (KanbanBoard, DataTable, PropertyGrid), y especifica reglas de renderizado (prioridad de componente, estándar de formularios React Hook Form + Zod, responsive MobileStackView, validación de contrato previa). Implementado en `engine/blueprint-enrich-ui-system.ts`; integrado en `generateBlueprint()`. No altera secciones previas del Blueprint.

### Changed

- **BUILD_CACHE_BUST**: 74 → 75

---

## [0.8.1] — 2026-05-21

### Added

- **Validación de idea DBGA insuficiente:** `streamAnalysis` rechaza saludos o textos demasiado cortos antes de invocar el grafo LangGraph, emitiendo un evento NDJSON `error` con código `INSUFFICIENT_IDEA` y mensaje en español orientado al Benchmark.
- **Util `dbga-idea-validation`:** Heurística de saludos (normalización NFD, sin acentos) y umbral de longitud mínima; tests unitarios dedicados.

### Fixed

- **Nodo Scout (DBGA):** Si el modelo responde en prosa en lugar de JSON (p. ej. ante un saludo), el parseo ya no aborta todo el stream: se reutiliza `parseJsonOrThrow` compartido y se continúa con lista vacía de competidores.
- **Errores de stream DBGA:** `formatDbgaStreamError` traduce `SyntaxError` por JSON inválido (token inesperado) a mensaje amigable en español, sin exponer detalles del motor de parseo al cliente.

---

## [0.8.0] — 2026-05-20

### Added

- **Arquitectura multi-proveedor BYOK + tenant:** Cada usuario resuelve runtime IA con prioridad **instancia tenant** (`ProviderInstance`) y respaldo **BYOK personal** (`UserProviderConfig`). Sin fallback a claves LLM en variables de entorno (`OPENROUTER_API_KEY`, `OPENAI_API_KEY`, etc.). Documentación: `multi_provider_spec.md`.
- **Rol `super_admin`:** CRUD de instancias tenant, promoción de otros super admins, bypass de whitelist de modelos en instancias. Primer usuario (`POST /auth/register-first-admin`) → `super_admin`. Migración: usuario más antiguo por `createdAt` si no existía ningún `super_admin`.
- **Cifrado de tokens BYOK:** Módulo `crypto/` con `TOKEN_MASTER_KEYS` y `TOKEN_ACTIVE_KEY_VERSION`. Script `scripts/rotate-master-key.ts` y `npm run rotate-master-key` (incluye `provider_instances`). Guía en README § Cifrado de tokens BYOK; script empaquetado en imagen API.
- **Catálogo de proveedores:** `provider-catalog.ts` — OpenRouter, OpenAI, Anthropic, Gemini, **Cloudflare Workers AI** y **Groq** (chat, embeddings y/o STT según capacidades del proveedor).
- **`AIFactory` + adaptadores OpenAI-compatible:** Resolución tenant-first vía `UserProvidersService.resolveRuntime`; jobs BullMQ propagan `userId` con `runWithRequestUserAsync`.
- **API tenant:** `GET/POST/PUT/DELETE /provider-instances` (super_admin), `GET /provider-instances/enabled` (usuarios con instancias habilitadas).
- **API usuario:** `GET/PUT /user-providers/*` — configuración BYOK personal, ajustes activos (`activeProvider`, `activeTenantInstanceId`, `embeddingProvider`), catálogo de modelos y fallbacks.
- **Visibilidad de proyectos:** Enum `Visibility` (`PRIVATE` | `SHARED`). `PRIVATE`: solo owner; `SHARED`: accesible a usuarios autenticados del tenant. Campo en Prisma, DTO y listado/filtrado en `projects.service.ts`.
- **UI de ajustes (`#/settings`):** `ProviderInstancesCard`, `AIProvidersCard`, modales `UserProviderConfigModal` / `ProviderInstanceConfigModal`, formularios compartidos y diálogo `ModelsUnavailableDialog` cuando no hay modelos configurados.
- **Filtro de errores LLM:** `ModelsUnavailableExceptionFilter` — respuestas HTTP coherentes cuando el runtime no tiene proveedor usable o modelos disponibles (chat, MDD, DBGA, entregables).

### Changed

- **Pipeline IA (MDD, DBGA, entregables, chat, audio STT, embeddings/Falkor):** Todas las llamadas LLM usan runtime BYOK del usuario autenticado (o `job.data.userId` en cola).
- **`docker-compose` / `.env.example`:** Eliminadas variables de claves LLM en servidor; obligatorias `TOKEN_MASTER_KEYS` + `TOKEN_ACTIVE_KEY_VERSION`. Opcionales de servidor: `LLM_MAX_TOKENS`, `STT_MODEL`, `EMBEDDING_DIM` como defaults cuando el usuario omite valor en BYOK.
- **`BOOTSTRAP_ADMIN_EMAILS`:** Solo promueve a `admin` (nunca `super_admin`).
- **Setup / Login:** Primer admin con `super_admin` y `mcpSecret` autogenerado; `UsersList` permite asignar `super_admin` solo si el usuario actual lo es.
- **Workshop:** Integración de selección de instancia tenant / proveedor personal en el store y vistas.

### Fixed

- **Asignación de `super_admin`:** Lógica de bootstrap y creación de usuarios aclarada — `BOOTSTRAP_ADMIN_EMAILS` no eleva a super admin; rol reservado al primer registro o migración explícita.

### Impacto arquitectónico

- **Nuevo eje de configuración IA:** De “clave global en env” a “tenant instance → BYOK personal → error explícito”. `EngineModule` / LangGraph / `ProjectsService` dependen de `UserProvidersModule`.
- **Seguridad:** Tokens API nunca en texto plano en BD; solo `tokenCiphertext` + versión de clave. Rotación sin re-ingestar proyectos.
- **Despliegue:** Requiere migraciones `20260519120000`–`20260519140000` y definir `TOKEN_MASTER_KEYS` antes de arrancar el API en producción.

---

## [0.7.3] — 2026-05-20

### Added

- **Corazón de favoritos en proyectos:** Cada proyecto en el listado ahora muestra un ❤️ que permite marcarlo como favorito con toggle persistente en BD. Backend: `FavoriteProject` table (Prisma + migración), `POST /projects/:id/favorite`, `GET /projects/favorites`. Frontend: `isFavorite` desde API + `onToggleFavorite` en `ProjectFolderTile`.

### Changed

- **BUILD_CACHE_BUST**: 73 → 74

### Fixed

- **Blueprint pierde contenido al modificar por chat:** `mergeDocSectionOrUseFull()` tenía un fallback peligroso: si el LLM devolvía un fragmento ≥600 chars sin encabezado `## N.`, reemplazaba todo el documento. Ahora cualquier contenido sin encabezado numerado preserva el documento existente.

---

## [0.7.2] — 2026-05-21

### Fixed

- **Botón Reparar YAML en Guía UX/UI no mostraba loading:** `repairUxGuide` no establecía `uxGenerating`, por lo que no había spinner ni progreso visible. Ahora usa el mismo patrón que `generateUxGuideSequential`.
- **React error #310 al reparar YAML:** `repairUxGuide` llamaba `setUxUiGuideContent()` + `persistUxUiGuideContent()` causando doble re-render y colapso de hooks. Se eliminó la llamada directa al store — `persistUxUiGuideContent` maneja todo el estado en un solo re-render vía `persistField`.

### Changed

- **N/A**

---

## [0.7.1] — 2026-05-21

### Fixed

- **Cascada de documentos trabada en "Generando...":** El polling frontend consultaba `j.state` pero la API devuelve `j.status`. Nunca detectaba "completed" y el loop seguía hasta el deadline de 45 min.
- **Modificaciones al MDD vía chat no se aplicaban:** El LLM respondía solo con "MDD generado" sin incluir el documento actualizado con el delimitador `---FIN_MDD---`. Reforzada la instrucción en el system prompt del tab MDD para que SIEMPRE devuelva el MDD completo con los cambios.
- **Botón reparar YAML frontmatter de Guía UX/UI ahora usa LLM con contexto MDD:** Antes solo hacía regex sobre el body existente (fallaba si el formato no era limpio). Ahora llama al endpoint `POST /projects/:id/repair-ux-ui-guide` que genera el YAML de diseño desde el MDD, Blueprint y Spec.
- **Botón "Generar documentos" mostraba conteo incorrecto (125):** Cambiado de `cascadeProgress.length` (cuenta todos los ticks de polling) a `cascadeCompleted/cascadeTotal` (solo docs únicos completados).
- **Progreso sin visibilidad en el chat:** `agentProgress` ahora se muestra en el ChatContainer durante la cascada de entregables (`loadingReason === "deliverables-cascade"`).

### Changed

- **UX de progreso en cascada:** Ahora se inicializan los 11 documentos con `⚪ Nombre — Generando…` y al completarse cambian a `✅ Nombre — Terminado`. Se actualizan in-place en vez de acumular entradas duplicadas.

---

## [0.7.0] — 2026-05-19

### Added

- **Cascada de documentos en paralelo:** `generateDeliverablesCascade` reemplaza `for...of await` con `Promise.allSettled()`. Los 11 documentos (Blueprint, Spec, Arquitectura, etc.) se generan simultáneamente. HIGH: de ~5-22min a ~30s-2min. Cada documento es una llamada LLM independiente sin estado compartido — riesgo cero de `INVALID_CONCURRENT_GRAPH_UPDATE`.
- **Progreso visible en el chat:** `agentProgress` ahora acumula (append) cada documento completado con icono ✅. El botón muestra "Generando documentos (N)" con el conteo en vivo.

### Changed

- **`projects.service.ts`**: `completedCount` atómico en vez de array index para progreso real con paralelismo. Labels legibles para la UI (Blueprint, Spec, Arquitectura, etc.).
- **`workshopStore.ts`**: `generateDeliverablesCascade` usa `set((s) => ({ agentProgress: [...s.agentProgress, { agent, message }] }))` en vez de reemplazar.
- **`WorkshopView.tsx`**: Botón muestra "Generando documentos (N)" en vez de "Generando step (N/11)".

### Fixed

- **INVALID_CONCURRENT_GRAPH_UPDATE revertido (PR #175):** Security e Integration escriben ambos a `mddStructured` (canal `LastValue`). Revertidos a secuencial. CrossConsistency+DiagramInjector permanecen en paralelo porque escriben a canales distintos.
- **Docker build mcp-server (PR #171, #173, #174):** Contexto cambiado de subdirectorio a repo root para resolver workspaces npm. Agregados `@theforge/shared-types` y `@theforge/config` como dependencias. Producción copia `node_modules` raíz (npm hoist).

---

## [0.6.0] — 2026-05-19

### Added

- **NodeCacheService**: Cache en memoria por nodo LLM con TTL de 1 hora. Cada nodo del pipeline MDD (Clarifier, Software Architect, Security, Integration, LLM Formatter, Cross-Consistency) calcula un hash SHA-256 de sus campos de entrada y reusa el resultado si el input no cambió. En re-runs tras fallo, el ahorro es de ~70-85% del tiempo total del pipeline.
- **Paralelismo Security + Integration** (ambos grafos): Security (§6) e Integration (§7) corren en paralelo en el grafo `createMddGraph` (one-shot) y `createMddGraphWithManager` (Manager). Escriben keys distintas del estado (`mddStructured.seguridad` vs `mddStructured.integracion`). Ahorro ~15s.
- **Paralelismo Cross-Consistency + DiagramInjector** (grafo one-shot): CrossConsistency (read-only, produce `internalDirectives`) y DiagramInjector (code-only, inyecta diagramas) corren en paralelo tras LLMFormatter. Auditor espera a ambos mediante fan-in. Sin riesgo de precisión porque el Auditor usa shortcut code-only (99% casos) que no evalúa diagramas.

### Changed

- **`mdd-graph.ts`**: Los nodos LLM se envuelven con `wrapCache()` que checkea cache antes de ejecutar. Se añadió `routeAfterSecurity` → `format_after_redactor` (en vez de `integration`) para el caso default.
- **`ai-analysis.service.ts`**: Inyecta `NodeCacheService` y lo pasa a `createMddGraph` y `createMddGraphWithManager` via `MddGraphCompileOptions.nodeCache`.

---

## [0.5.0] — 2026-05-19

### Added

- **Cross-project table import (`get_project_tables` tool):** El Software Architect ahora puede importar tablas SQL de otro proyecto de TheForge durante la generación del MDD. Se invoca con `get_project_tables(projectId, tableNames?)`. Útil cuando un proyecto necesita tablas compartidas de un proyecto existente. Ver README sección "Cross-Project Table References".
- **MCP tool `get_project_tables`:** Nueva herramienta en el MCP server que expone la misma funcionalidad para acceso externo.
- **Detección de lenguaje natural para regenerar secciones:** El chat del MDD ahora reconoce frases como "regenera sección 2" sin necesidad del comando `/`.

### Fixed

- **Secciones §6-§7 preservadas al regenerar §2:** Doble capa: prompt + post-processing code para que el SA no reemplace Seguridad e Infraestructura con placeholders.
- **Líneas en blanco en tablas markdown:** Regla explícita en prompts para evitar renderizado roto.
- **Anti-Swagger/OpenAPI en §4:** Prohibición explícita con ejemplo concreto para evitar que el SA genere OpenAPI specs en vez de markdown plano.

### Changed

- **`tool-registry.ts`:** `getMddArchitectTools()` ahora retorna `[createGetProjectTablesTool()]` (antes array vacío).

---

## [0.4.0] — 2026-05-16

### Changed

- **BRD (greenfield y legacy):** El prompt de generación ahora exige que el BRD comience con la sección **«Pain Points & Problem Statement»**, incluyendo mapa de dolores (tabla), validación de demanda, perfil del cliente objetivo y consecuencias de no actuar. Los datos se extraen del DBGA o codebase doc; si falta evidencia se indica como «Por validar».
  - `apps/api/src/modules/projects/projects.service.ts` — prompt `DBGA_BRD_TOBE_SUGGEST_SYSTEM` + `brdPrompt` para greenfield
  - `apps/api/src/modules/legacy-flow/legacy-coordinator.service.ts` — prompts de BRD inicial y BRD de cambio para legacy

### Added

- **Sección Pain Points & Problem Statement en BRD:** Estructura estandarizada de 4 sub-secciones que obliga al LLM a documentar el problema de negocio antes de pasar a requisitos.
- **Botón «Reparar» en guía UX/UI:** Nuevo botón con icono Wrench en la toolbar del panel UX/UI Guide que toma el markdown existente (de IAs externas o copiado manualmente) y genera el YAML frontmatter estructurado para el preview visual de DesignMdPreview. Usa las funciones existentes `replaceYamlFrontMatter`, `extractDesignMdFrontMatter`, `fillDesignMdDefaults` y `tokensToYamlFrontMatter`.

---

## [0.3.0] — 2026-05-02

### Added

- **AEM (Análisis y Estrategia de Mercado)**: nueva pestaña en el Workshop con editor preview/source, auto-save al perder foco, y soporte en ZIP de descarga. Campo `aemContent` en Prisma + DTO + MCP tool `set_aem_content`.
- **Design token extraction**: reemplazado extractor LLM-based por tool MCP dedicado `extract_design_tokens` en AriadneSpecs (sin LLM, más rápido). Añadido método `extractDesignTokens()` en TheForgeService. Eliminado `design-token-extractor.ts`.

### Changed

- **Docs**: actualizados MCP server docs, CHANGELOG, README.

---

## [0.2.0] — 2026-05-02

### Added

- **BRD/To-Be/As-Is por Stage:** Campos `brdContent`, `toBeManualContent`, `asIsManualContent`, `brdApprovedAt`, `toBeApprovedAt` en Prisma `Stage`. Flujo greenfield: BRD → To-Be (gate opcional) → MDD. Flujo legacy: As-Is desde codebaseDoc → BRD/To-Be → MDD de cambio.
- **Gates BRD/To-Be:** `requireBrdTobeGate` por proyecto. Streams MDD emiten `blocked` si faltan aprobaciones. Preámbulo `composeBrdToBeAsIsPreamble` en síntesis MDD.
- **Etapas como cambios legacy:** Cada etapa de cambio es un `Stage` independiente con FalkorDB (`LegacyStage` nodos + `DERIVED_FROM` por ordinal). Dual-write legacy → stage para migración gradual.
- **Prompts incrementales en etapas legacy:** MDD de etapa base (hasta 30k chars) inyectado como contexto con instrucción "describe SOLO las modificaciones respecto a esta línea base".
- **BRD/To-Be legacy como reflejo del MDD inicial:** En Stage 1 se titulan "BRD (sistema actual)" y "Manual To-Be (sistema actual)".
- **Desambiguación en chat legacy:** Instrucción en prompt: "Si el usuario menciona un cambio o hay ambigüedad, preguntar si es consulta o cambio."
- **Botón "+ Nueva etapa de cambio":** En WorkshopView, modal con selección de etapa fuente para crear nuevas etapas legacy.
- **FalkorDB `syncLegacyStage` / `clearLegacyStage`:** Sincronización de nodos `:LegacyStage` con relaciones `DERIVED_FROM` y `HAS_LEGACY_STAGE`.
- **Schema `copyLegacyChangeFromStageId`:** En `createStageBodySchema` para copiar estado legacy entre etapas.
- **Variables de entorno:** Documentación completa de todas las variables `LEGACY_*`, `THEFORGE_CONTEXT_*`, `MCP_*`, `FALKORDB_*`, `PRISMA_*` y operacionales en `README.md` y `.env.example`.

### Changed

- **`LegacyCoordinatorService`:** Migración completa de métodos → `getLegacyChangeState()` + `persistLegacyChangeState()` con dual-write y fallback a `project.legacyFlowState`.
- **`createStage` en `proyectos.service.ts`:** Búsqueda de `parentStageId` por ordinal para FalkorDB `DERIVED_FROM`.
- **`WorkshopView.tsx` y `workshopStore.ts`:** ~30 referencias migradas de `project.legacyFlowState` → `activeLegacyState`.
- **Controller legacy:** Endpoints aceptan `stageId` opcional para operaciones multi-etapa.
- **Documentación:** `blueprint.md`, `mdd.md`, `PROJECT_BRAIN_DUMP.md` actualizados a v2.0 reflejando el estado actual del proyecto.

### Fixed

- **Error de build en Dokploy:** `@theforge/web#build` fallaba por `brdGateBlocked` declarada pero no usada en `WorkshopView.tsx`. Eliminadas IIFEs muertas. Commit `0a8c600`.
- **Legacy:** BRD/To-Be en Stage 1 ahora reflejan el MDD inicial como sistema actual, no como documento de cambio.

### Impacto arquitectónico

- **Nuevo eje en Pipeline MDD:** BRD/To-Be como precursores opcionales antes del MDD técnico. Gates que bloquean pasos LLM y emiten eventos `blocked`.
- **Grafo de etapas:** FalkorDB ahora modela relaciones `DERIVED_FROM` entre etapas legacy por ordinal, permitiendo trazabilidad completa de cambios.
- **Dual-write:** `legacyFlowState` en `legacyCoordinator` se escribe tanto en `project.legacyFlowState` como en `stage.legacyChangeState` durante migración.

---

## [0.1.0] — 2026-03-27

### Added

- **`@theforge/business-rules`**: paquete compartido con estimación de costo (MXN), parsing de horas fijas de infra, estructura de equipo por defecto y constantes alineadas con negocio. Fuente única de verdad para API y Workshop web.
- **Grafo SDD (FalkorDB) — lectura y salud** (`GraphMemoryService`):
  - `getSddStageSnapshot`: entidades y endpoints ingeridos por `projectId` + `stageId`.
  - `evaluateSddDependencyHealth`: coherencia `API_Endpoint -[:CONSUMES]-> DB_Entity` (conteo de huérfanos y bandera `isCoherent`).
- **Pipeline MDD** (`MddUpdatePipelineService`): con `graphScope` en complejidad **HIGH**, re-ingiere MDD al grafo y pasa `sddDomainGraphOk` al semáforo para **relajar** el camino documental estricto (edge_cases / field_types) cuando el grafo es coherente.
- **Legacy — puerta índice vs SDD**: `assertLegacyIndexSddGate` cruza índice Ariadne (MCP) con snapshot Falkor; discrepancia grave → `409` con código `LEGACY_INDEX_SDD_MISMATCH` y payload `gate`; resolución explícita en `legacyFlowState.legacyIndexSddResolution` (`trust_index` | `trust_sdd` | `proceed_with_warnings`). Feature flag `LEGACY_SDD_INDEX_GATE` (default activo).
- **Util `legacy-index-sdd-alignment.util.ts`**: heurísticas de solapamiento y umbrales tunables vía env (`LEGACY_SDD_*`).
- **Puertos de orquestación**: `PROJECTS_ORCHESTRATOR_PORT`, `THEFORGE_ORCHESTRATOR_PORT` con implementación `useExisting` sobre servicios concretos; tests de DI (`ai-orchestrator.di.spec.ts`, `semaphore.service.spec.ts`, specs de alineación legacy).
- **`gatherLegacyIndexSignals`** y **`legacyIndexHasUsableGraphEvidence`** en `theforge-evidence-context.util.ts` para reutilizar recolección MCP sin duplicar lógica.
- **Módulo** `graph-memory.module.ts` y documentación README en submódulos (ai-analysis graph-memory, ai-orchestrator, business-rules).

### Changed

- **`CostCalculatorService`** y **`apps/web/src/utils/costCalculator.ts`**: delegan en `@theforge/business-rules` (sin duplicar multiplicadores, buffer ni tarifas).
- **`SemaphoreService` (HIGH)**: nuevo input opcional `sddDomainGraphOk`; si el MDD tiene lagunas documentales pero el grafo SDD es sano, puede alcanzar **VERDE** con `precisionScore` ajustado (92 vs 95).
- **`MddUpdatePipelineService.process`**: ahora **async** e inyecta `GraphMemoryService`; `EngineModule` importa `GraphMemoryModule`.
- **`LegacyCoordinatorService`**: inyección de `GraphMemoryService`; manejo de `ConflictException` para el gate índice/SDD.
- **`AiOrchestratorService`**: depende de puertos `IOrchestratorProjectsPort` / `IOrchestratorTheForgePort` en lugar de clases concretas.
- **`ProjectsModule` / `TheForgeModule`**: exportan tokens de puerto para consumo del orquestador.
- **Documentación**: actualizaciones en `docs/notebooklm/THEFORGE-INDEX.md`, `docs/notebooklm/LEGACY-EVIDENCE-CONTEXT.md`, skill The Forge; ajustes en `docker-compose.yml`, `vite.config.ts` y paths TS del web según el paquete compartido.

### Fixed

- **Consistencia estimación**: elimina el riesgo de drift entre front (Workshop) y API al centralizar reglas en `business-rules`.
- **Semáforo HIGH**: reduce falsos AMARILLO cuando el modelo de dominio en grafo está enlazado aunque el texto MDD aún no cubra todos los apartados §3–§5.
- **Legacy**: evita avanzar con síntesis LLM cuando el índice MCP y el SDD ingerido divergen de forma grave, salvo resolución explícita del usuario.

### Impacto arquitectónico (grafo de dependencias)

- **Nuevo nodo de paquete**: `api` y `web` → `@theforge/business-rules` ← `@theforge/shared-types`.
- **`EngineModule` → `GraphMemoryModule`**: el motor de validación MDD/semáforo queda acoplado al subsistema de grafo (Falkor) en el camino HIGH con scope de proyecto/etapa.
- **`LegacyFlowModule` → `AiAnalysisModule`**: el coordinador legacy depende explícitamente de `GraphMemoryService` para gates de alineación.
- **Inversión de dependencias en orquestador**: `AiOrchestratorService` solo conoce interfaces (puertos); los módulos `projects` y `theforge` mantienen las implementaciones Nest y exportan los tokens.

---

|Este documento representa el estado incremental del proyecto a fecha de **20 de mayo de 2026**.

## [0.10.2] — 2026-05-23

### Added

- **Chat → Phase0**: ahora el tab `phase0` soporta el delimitador `---FIN_PHASE0---` para que las ediciones en el chat se persistan correctamente a `phase0SummaryContent`.
- **Parser**: método `splitPhase0AndChat` + `mergePhase0OrUseFull` + fallback `detectDocFallback` para tab `phase0`.
- **SessionsService**: soporte completo de `phase0SummaryContent` en `chat()`, `chatStream()`, y su tipo de retorno.
- **Orchestrator**: persistencia de `phase0SummaryContent` cuando vuelve del chat, tanto en `chat()` como en `chatStream()`.
- **LLM context**: nueva opción `currentPhase0SummaryContent` en `GenerateResponseOptions` para que el LLM reciba el documento actual al editar.
- **Controller**: `phase0SummaryContent` aceptado como parámetro desde el frontend.
- **AI service**: tag `PHASE0` registrado en el mapa de delimitadores del sistema de prompts.

### Fixed

- Las conversaciones que refinaban el documento Fase 0 en el Workshop quedaban perdidas — no existía el pipeline de parseo/persistencia para `phase0SummaryContent`. Ahora el flujo completo (LLM → parser → service → persistencia) funciona igual que para MDD, DBGA, SPEC, etc.

## [0.10.3] — 2026-05-23

### Added

- **Fallback regeneración DBGA en streaming**: cuando DeepSeek no emite el delimitador `---FIN_DBGA---` en el chat streaming del tab Benchmark, el sistema detecta la omisión y llama de nuevo al modelo con un prompt estricto que fuerza la generación completa del documento. Aplica tanto al endpoint `POST /chat` (no-streaming) como al `POST /chat/stream`.

### Fixed

- Las ediciones en el chat del tab Benchmark/Fase 0 que quedaban perdidas porque DeepSeek respondía conversacionalmente sin emitir `---FIN_DBGA---`. Ahora el fallback de regeneración captura esos casos y persiste el documento.
