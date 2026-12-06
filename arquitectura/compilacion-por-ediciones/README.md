# Compilación Condicional por Ediciones (Product Line Engineering) en `SystemSpecGraph`

| Campo | Valor |
|---|---|
| Fecha | 2026-12-05 |
| Modo | Modificación (extensión opt-in sobre motor V2 / `SystemSpecGraph`) |
| Repo | `kreodevs/theforge` (monorepo pnpm + Turborepo) |
| Rama base | `master` (commit `b3a26dd4`) |
| Estado | **Implementado completo y publicado en `v2.3.0` (`feat/compilacion-por-ediciones` → `master`)** |
| Carpeta | `arquitectura/compilacion-por-ediciones/` |
| Pasos | 14 fichas en orden estricto (Pasos 1–14, ver [tasks/TASKS.md](./tasks/TASKS.md)) |

> **Ariadne:** `list_known_projects()` devolvió `kreodevs/theforge` (`c9d613fc-d0e3-479a-902d-bd82c0a8917a`, rama `master`), pero `get_sync_status` reportó `syncing` con el último job full fallido (2026-12-05) y `semantic_search` solo indexó parcialmente `system-spec-graph.schema.ts`. Todas las rutas, símbolos y líneas de este plan se verificaron por lectura directa del código en `b3a26dd4`. Antes del Paso 1 el ejecutor debe resincronizar Ariadne y correr Gate 1/Gate 2 (ver [HANDOFF](./tasks/HANDOFF.md#flujo-ariadne-obligatorio)).

## Veredicto del análisis de recomendaciones

**Sí, las recomendaciones son arquitectónicamente correctas en su principio central (~90 %)** y encajan de forma natural con el motor V2 de The Forge (`SystemSpecGraph` como SSOT + compilación determinista de MDD, `SPEC.md`, OpenAPI, Prisma/SQL, `erDiagram`, `.env.example`, `docker-compose.yml` y `AGENTS.md`).

Sin embargo, **implementarlas tal cual sin cerrar 5 huecos técnicos provocaría compilaciones rotas, fugas de propiedad intelectual hacia repositorios OSS o fricción en proyectos monolíticos**:

1. **Integridad referencial estratificada (el mayor riesgo):** filtrar nodos ingenuamente rompe claves foráneas, endpoints, pantallas, invariantes y RBAC si un nodo base (`oss-core`) referencia a uno superior (`commercial`). Se requiere un **validador determinista de estratificación** sobre el grafo proyectado por cada edición.
2. **Granularidad a nivel de campo (`PagField.edition`) y cobertura total de nodos:** las recomendaciones omitieron campos parciales dentro de entidades compartidas (p. ej. `User.stripe_customer_id`), además de `screens`, `security.rbacMatrix`, `infra.services`, `stack.packages` y `adrs`. Sin filtrarlos, el paquete `oss-core` filtraría tablas, pantallas, paquetes pagos o servicios Docker comerciales.
3. **Jerarquía acumulativa (`extends`) + modo `delta` opcional:** las ediciones no son etiquetas planas aisladas; `commercial` extiende `oss-core` (`cumulative`), y para arquitecturas de dos repositorios (núcleo OSS + repo de extensiones comerciales) conviene poder proyectar también en modo `delta` con fronteras de extensión (`extensionPoints`).
4. **Edición determinista de etiquetas sin regenerar con LLM:** hoy `Stage.systemSpecGraph` no tiene UI/endpoint de edición directa de nodos en Workshop. Hay que exponer un `PATCH /projects/:id/spec-engine/distribution` determinista (0 tokens LLM, con CAS y recompilación inmediata) para reasignar ediciones sin regenerar el MDD completo.
5. **Aislamiento en export ZIP, `TASKS` y servidor MCP:** un agente IDE conectado por MCP trabajando en el repo `oss-core` **no debe recibir** contratos de entidades/endpoints comerciales vía `get_entity_contract`, `get_endpoint_contract` o `get_task_context`. `.theforge-project.json` debe sellar `edition` y `license`.

## Resumen del diseño

1. **100 % opt-in (cero ruido para productos de edición única):** `SystemSpecGraph.distribution` es opcional y ausente por defecto. Si un proyecto es 100 % comercial (o monolítico), no declara `distribution`: 0 cambios en prompts, 0 badges en UI, 0 cambios byte a byte en MDD/SPEC/OpenAPI/DDL/ZIP, **0 migraciones de base de datos** (vive en el JSONB existente `Stage.systemSpecGraph`).
2. **Modelo 150 % + proyector determinista puro (`projectSystemSpecForEdition`):** en `packages/shared-types/src/system-spec/distribution.ts`, proyecta un `SystemSpecGraph` maestro hacia cualquier edición declarada (`cumulative` o `delta`) en 0 ms y 0 tokens.
3. **Frontera de extensión automática en MDD §2 sin tocar las 7 secciones:** cuando `distribution.enabled === true`, `compileSystemSpecToMdd7Sections` añade la subsección `### Frontera de Distribución y Puntos de Extensión` dentro de `## 2. Arquitectura y Stack` (preservando intacto `mdd-markdown-parser.ts`) y compila el resto de secciones filtradas a la edición solicitada.
4. **Validación estricta en 0 ms integrada al semáforo:** `validateSystemSpecGraph` verifica que la jerarquía `extends` sea acíclica y que cada edición proyectada compile con integridad referencial perfecta (0 fugas core → commercial).
5. **Superficies completas (API, Export, MCP, Workshop):** previsualización por edición en `V2CompiledDocPanel`, edición determinista de etiquetas vía panel ligero opt-in, descarga de ZIP limpio por edición en `LlevarAlRepoWizardDialog` (`<proyecto>-<edition>-repo-handoff.zip`), y filtrado JIT en `packages/mcp-server`.

## Índice

| Documento | Contenido |
|---|---|
| [tasks/HANDOFF.md](./tasks/HANDOFF.md) | Entrega al ejecutor: precondiciones, Ariadne, comandos, reglas y zonas protegidas |
| [01-PRD.md](./01-PRD.md) | Análisis crítico de recomendaciones, problema, objetivos, HU-01…HU-08, RF-01…RF-14, RNF-01…RNF-08 |
| [02-estructura-de-archivos.md](./02-estructura-de-archivos.md) | Árbol `[nuevo]`/`[modifica]`, tabla archivo → responsabilidad → paso, zonas protegidas |
| [03-arquitectura-y-diseno.md](./03-arquitectura-y-diseno.md) | Contratos Zod, algoritmo de proyección (cumulative/delta), invariantes I1–I8, API, MCP, prompts y UI |
| [04-plan-de-pruebas.md](./04-plan-de-pruebas.md) | Pirámide de pruebas, matriz RF → prueba → comando, fixtures y criterios de salida |
| [05-casos-limite.md](./05-casos-limite.md) | Catálogo CL-01…CL-24 con comportamiento esperado, prueba y paso |
| [06-riesgos-y-decisiones.md](./06-riesgos-y-decisiones.md) | Riesgos, ADR-ED-01…ADR-ED-06 y preguntas abiertas Q1–Q6 para Jorge |
| [tasks/TASKS.md](./tasks/TASKS.md) | 14 fichas ejecutables paso a paso con verificación exacta |

## Orden de lectura recomendado

1. [tasks/HANDOFF.md](./tasks/HANDOFF.md)
2. [01-PRD.md](./01-PRD.md)
3. [03-arquitectura-y-diseno.md](./03-arquitectura-y-diseno.md)
4. [02-estructura-de-archivos.md](./02-estructura-de-archivos.md)
5. [05-casos-limite.md](./05-casos-limite.md)
6. [04-plan-de-pruebas.md](./04-plan-de-pruebas.md)
7. [06-riesgos-y-decisiones.md](./06-riesgos-y-decisiones.md)
8. [tasks/TASKS.md](./tasks/TASKS.md)

## Decisiones propuestas (pendientes de confirmación de Jorge)

| # | Decisión propuesta | Default recomendado |
|---|---|---|
| Q1 | ¿Almacenamiento solo en `Stage.systemSpecGraph` JSONB (0 migraciones SQL) o columna dedicada en `Project`? | **Solo `Stage.systemSpecGraph` JSONB** (sin migración Prisma; editable por etapa; 100 % portable en clone/rollback). |
| Q2 | ¿Soportar presets rápidos al activar distribución (`Open Core: oss-core + commercial`, `Freemium: free + pro + enterprise`, `Personalizado`)? | **Sí**, presets en UI/shared-types que pueblan el mismo array `distribution.editions[]` genérico (sin hardcodear nombres en el compilador). |
| Q3 | ¿Export ZIP: un ZIP por edición elegida o un ZIP único con subcarpetas por edición? | **Un ZIP por edición** (`<proyecto>-<edition>-repo-handoff.zip`) para evitar mezclar licencias y código comercial en el mismo repo Git. |
| Q4 | ¿Habilitar modo `delta` desde v1 o dejar solo `cumulative`? | **Implementar ambos en el proyector puro (`shared-types`) y API (`?mode=cumulative|delta`),** con `cumulative` como default en UI y `delta` como opción avanzada en el wizard de export. |
| Q5 | ¿Incluir `edition` en campos (`PagField`) además de entidades completas? | **Sí** — evita duplicar entidades compartidas (`User`, `Organization`) cuando solo 1–2 columnas son comerciales. |
| Q6 | ¿Alcance sobre `TASKS.md` / `tasks.json` en v1? | **En v1:** si el proyecto tiene distribución activa, `compileV2ApiContractsForTasks` y el pipeline de Tasks reciben las etiquetas de edición en el contexto y soportan `?edition=` opcional al exportar; generar árboles `tasks.json` completamente separados por edición queda como fase 2 (se preserva el flujo único sin multiplicar costos LLM). |
