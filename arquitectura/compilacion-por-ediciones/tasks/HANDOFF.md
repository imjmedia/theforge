# HANDOFF — Compilación Condicional por Ediciones (`SystemSpecGraph`)

Para quien ejecute este paquete **sin contexto previo**. Lee este archivo completo antes de tocar nada. Las fichas de ejecución paso a paso están en [TASKS.md](./TASKS.md).

## Resumen del objetivo

1. Extender `SystemSpecGraph` (motor V2) de forma **100 % opt-in** con `distribution?: SystemSpecDistribution` (`enabled`, `defaultEdition`, `editions[]` con `license` y `extends[]`, `extensionPoints[]`) y `edition?: string` en todos los nodos relevantes del grafo y en `PagField`.
2. Si un proyecto no declara `distribution` (o `enabled: false`, p. ej. productos 100 % comerciales), el comportamiento, prompts, UI y compilados son **idénticos byte a byte** a la versión actual. **0 migraciones de base de datos.**
3. Construir un núcleo puro en `packages/shared-types/src/system-spec/distribution.ts` con:
   - `resolveEditionClosure` (DAG acíclico de `extends`),
   - `projectSystemSpecForEdition(spec, editionId, { mode: "cumulative" | "delta" })`,
   - `validateDistributionStratification(spec)` (prohíbe fugas `base → superior` y valida integridad de cada edición en 0 ms),
   - `applyNodeEditionPatch` y presets (`open-core`, `freemium`, `custom`).
4. Conectar los compiladores (`compileSystemSpecBundle`, `compileSystemSpecToSpecMd`, `compileSystemSpecToMdd7Sections`, `compileSystemSpecToAgentsMd`) para compilar por edición, emitir `### Frontera de Distribución y Puntos de Extensión` dentro de `## 2. Arquitectura y Stack` (preservando exactamente las 7 secciones del MDD) y mantener `AGENTS.md ≤ 60` líneas.
5. Inyectar reglas de distribución al Arquitecto/Auditor V2 **solo cuando hay intención multi-edición** (0 tokens extra en edición única) y normalizar alias LLM en `normalizeSystemSpecDraft`.
6. Exponer API determinista (`GET/PATCH :id/spec-engine/distribution`, `?edition=&mode=` en `compiled`, `export/repo-handoff`, `export/sdd-bundle`, `openapi.{json,yaml}`) con CAS, validación fail-closed y single-writer de semáforo (`StageSemaphoreSyncService`).
7. Filtrar contratos JIT por `edition` en `packages/mcp-server` y sellar `edition` + `license` en `.theforge-project.json` para impedir fugas de IP comercial hacia repositorios OSS.
8. Incorporar UI opt-in en Workshop: `DistributionManagerDialog`, selector de vista en `V2CompiledDocPanel` y selector de edición/licencia en `LlevarAlRepoWizardDialog` (invisibles si el proyecto no activa distribución).

## Repo, rama y gestor de paquetes

| Campo | Valor |
|---|---|
| Repo | `/Volumes/HDJorge/Desarrollos/jacj/theforge` (`kreodevs/theforge`) |
| Rama base | `master` (commit referencia `b3a26dd4`) |
| Rama sugerida | `feat/compilacion-por-ediciones` (créala desde `master` antes del Paso 1) |
| Gestor | pnpm + Turborepo. No mezclar lockfiles ni usar npm/yarn. |
| Runner de pruebas | `node scripts/run-tests.mjs` (`node:test`) en `shared-types`, `api`, `mcp-server` y `web`; specs `*.spec.ts` junto al código. |
| Proyecto Ariadne | `c9d613fc-d0e3-479a-902d-bd82c0a8917a` (`kreodevs/theforge`, rama `master`) |

## Comandos

| Para qué | Comando |
|---|---|
| Instalar | `pnpm install` |
| Build + tipos (obligatorio tras tocar `packages/shared-types`, porque las apps leen `dist/*.d.ts`) | `pnpm run typecheck` |
| Build solo de `shared-types` | `pnpm --filter @theforge/shared-types build` |
| Pruebas `shared-types` | `pnpm --filter @theforge/shared-types test --test-path-pattern=<x>` |
| Pruebas API | `pnpm --filter @theforge/api test --test-path-pattern=<x>` |
| Pruebas MCP server | `pnpm --filter @theforge/mcp-server test` |
| Pruebas web | `pnpm --filter @theforge/web test --test-path-pattern=<x>` |
| Tipos API / web | `pnpm --filter @theforge/api run test:types` · `pnpm --filter @theforge/web run test:types` |
| Alineación de tools MCP (obligatorio en Paso 10) | `pnpm --filter @theforge/api run test:mcp-alignment` |
| Inventario escritores de semáforo (obligatorio en Paso 8) | `pnpm --filter @theforge/api test --test-path-pattern=stage-semaphore-writers` |
| Cableado `@ProjectScoped` (obligatorio en Pasos 7–9) | `pnpm --filter @theforge/api test --test-path-pattern=projects.access-wiring` |
| Build completo | `pnpm run build` |
| Suite completa | `pnpm test` |
| Verificar zonas protegidas intactas | `git diff --stat packages/business-rules packages/database apps/api/src/modules/engine/mdd-markdown-parser.ts` (debe salir vacío) |

## Convenciones obligatorias

- **Idioma:** documentación, comentarios, textos de UI, mensajes de error y commits en **español**. Identificadores de código en inglés.
- **Commits convencionales en español** (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`), asunto corto, **sin trailers `Co-authored-by`**.
- **No hagas commit, push, merge, PR ni deploy** salvo que Jorge lo pida explícitamente en el mensaje actual.
- **CHANGELOG en cada cambio commiteable:** agregar/ampliar el bloque en `## [Unreleased]` de `CHANGELOG.md` con `### Added` / `### Changed` / `### Fixed` y un párrafo `>` de resumen. El paso 14 consolida la entrada.
- **Pasos `[A]` (Pasos 1, 6, 8 y 9):** requieren **aprobación explícita de Jorge antes de empezar** (tocan contratos base PAG/SystemSpecGraph, prompts/grafo LLM V2, persistencia con CAS de `Stage.systemSpecGraph` y pipeline de export ZIP). Registra fecha y aprobación en "Notas de ejecución".
- **Preguntas abiertas Q1–Q6:** confirmar con Jorge antes del Paso 1 (ver [../06-riesgos-y-decisiones.md](../06-riesgos-y-decisiones.md#3-preguntas-abiertas-para-jorge-antes-de-iniciar-paso-1)). Si Jorge aprueba el plan "tal cual", rigen los defaults documentados en Q1–Q6.
- **Node >= 22 cuando se usen herramientas/CLIs que lo exijan:** anteponer `source ~/.nvm/nvm.sh && nvm use 22 && ...` en la misma invocación.

### Zonas protegidas (NO se tocan)

| Zona | Regla |
|---|---|
| `packages/database/**` | **0 migraciones SQL / Prisma.** Todo vive en `Stage.systemSpecGraph` JSONB. |
| `packages/business-rules/**` | Fórmulas de estimación y tarifas intactas. |
| `apps/api/src/modules/engine/mdd-markdown-parser.ts` | **Solo lectura.** El MDD compilado conserva exactamente 7 secciones (`## 1.`..`## 7.`). |
| Semántica de lease/fence del harness MDD (`docs/adr/0003`, `0004`) | No se altera. `PATCH :id/spec-engine/distribution` usa CAS propio sobre `Stage.updatedAt`. |
| Escritura directa de `Stage.status` / `Stage.precisionScore` | Solo `StageSemaphoreSyncService` los escribe. |
| Proyectos V1 | Sin cambios de comportamiento; pedir `?edition=` en V1 devuelve 422 `NOT_V2`. |

## Flujo Ariadne obligatorio

1. **Antes del Paso 1 (una sola vez):**
   - Ejecutar `list_known_projects()` y `get_sync_status("c9d613fc-d0e3-479a-902d-bd82c0a8917a")`.
   - Si el estado sigue `stale`, `syncing` o con job fallido (como ocurrió el 2026-12-05), resincronizar el índice antes de Gate 1/2.
   - Ejecutar **Gate 1** (`get_modification_plan`) y **Gate 2** (`validate_change_plan`).
   - **Si Gate 2 devuelve `BLOCKED` tras resincronizar: detente y pregunta a Jorge.** No edites con veredicto `BLOCKED` sin su decisión explícita. Si el servidor MCP de Ariadne no responde, anótalo en `TASKS.md` y continúa siguiendo el código real.
2. **Por cada símbolo que edites:** `validate_before_edit(nodeName)` (y `get_references` si cambias una firma exportada).
3. **Antes de proponer un commit:** `detect_changes()` y revisa el radio de impacto.
4. Si el grafo contradice el código, **manda el código**.

## Orden de lectura

1. Este `HANDOFF.md`.
2. [../README.md](../README.md): veredicto del análisis y resumen ejecutivo.
3. [../01-PRD.md](../01-PRD.md): análisis crítico (H1–H5), HU-01…HU-08, RF-01…RF-14, RNF-01…RNF-08.
4. [../03-arquitectura-y-diseno.md](../03-arquitectura-y-diseno.md): contratos Zod, proyección `cumulative`/`delta`, invariantes I1–I8, API, MCP y UI.
5. [../02-estructura-de-archivos.md](../02-estructura-de-archivos.md): árbol de archivos y tabla archivo → paso.
6. [../05-casos-limite.md](../05-casos-limite.md): CL-01…CL-24.
7. [../04-plan-de-pruebas.md](../04-plan-de-pruebas.md): fixtures y matriz RF → prueba.
8. [../06-riesgos-y-decisiones.md](../06-riesgos-y-decisiones.md): riesgos, ADR-ED-01…06 y Q1–Q6.
9. [TASKS.md](./TASKS.md): las 14 fichas ejecutables.

En una sesión nueva basta leer este `HANDOFF.md`, la ficha del paso activo y los archivos citados en "Lee antes".

## Protocolo de ejecución

1. Lee este `HANDOFF.md`.
2. Toma **el primer paso sin marcar** en "Progreso" de [TASKS.md](./TASKS.md). No saltes ni reordenes pasos.
3. Lee solo lo citado en "Lee antes" y los archivos que tocarás.
4. Si el paso tiene marca **[A]**, pide aprobación explícita a Jorge y espera confirmación.
5. Ariadne: `validate_before_edit` por símbolo.
6. Implementa las subtareas, incluyendo pruebas del paso y entrada en `CHANGELOG.md`.
7. Ejecuta exactamente los comandos de **Verificación** de la ficha (si tocaste `packages/shared-types`, incluye siempre `pnpm run typecheck`).
8. Marca checkboxes y registra decisiones, comandos y resultado en "Notas de ejecución".
9. Detente y reporta (o encadena solo si Jorge lo pidió).

## Reglas de parada

Detente, anota el motivo en "Notas de ejecución" y pregunta a Jorge cuando:
- Falte respuesta a Q1–Q6 que cambie el diseño del paso en curso.
- Un test ajeno al paso esté en rojo antes o después del cambio (no lo "arregles de pasada").
- Exista discrepancia doc ↔ código que cambie el alcance (**el código manda**).
- Ariadne devuelva `BLOCKED` en Gate 2 o `validate_before_edit`.
- El cambio exija tocar una **zona protegida** (`packages/database`, `packages/business-rules`, `mdd-markdown-parser.ts`, lease/fence).
- La verificación del paso no pase tras un intento razonable.

## Qué NO hacer

- No hagas commit, push, merge, PR ni deploy sin pedido explícito de Jorge.
- No agregues migraciones Prisma ni columnas en BD (todo vive en `Stage.systemSpecGraph`).
- No introduzcas ruido visual ni tokens LLM extra en proyectos que no habiliten `distribution`.
- No silencies errores de edición inválida o estratificación rota cayendo al grafo maestro (siempre fail-closed).
- No escribas `Stage.status` o `Stage.precisionScore` fuera de `StageSemaphoreSyncService`.
- No amplíes alcance a múltiples `tasks.json` independientes por edición ni a `git push` multi-repo (Fase 2).
