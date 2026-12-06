# TASKS — Compilación Condicional por Ediciones (`SystemSpecGraph`)

> Ejecuta los pasos **en orden estricto**. Marca cada checkbox al terminarlo. No avances si la verificación del paso no pasa.
> Contexto: [HANDOFF.md](./HANDOFF.md) · PRD: [../01-PRD.md](../01-PRD.md) · Arquitectura: [../03-arquitectura-y-diseno.md](../03-arquitectura-y-diseno.md)

Convenciones de todas las fichas:
- **[A]** = requiere aprobación explícita de Jorge **antes de empezar** (Pasos 1, 6, 8 y 9).
- Rutas relativas a `/Volumes/HDJorge/Desarrollos/jacj/theforge`.
- **Precondición global antes del Paso 1:** confirmar Q1–Q6 con Jorge, crear rama `feat/compilacion-por-ediciones` desde `master`, resincronizar Ariadne (`c9d613fc-d0e3-479a-902d-bd82c0a8917a`) y ejecutar Gate 1 (`get_modification_plan`) + Gate 2 (`validate_change_plan`).
- En cada paso que modifique `packages/shared-types`, correr siempre `pnpm run typecheck` para regenerar `dist/*.d.ts` y validar consumidores.
- **CHANGELOG:** cada paso agrega o amplía la entrada bajo `## [Unreleased]` en `CHANGELOG.md` (el Paso 14 la consolida).

## Precondición (antes del Paso 1)
- [x] Decisiones Q1–Q6 confirmadas por Jorge (o plan aprobado con defaults). Anotar aquí: **Aprobadas por Jorge (2026-12-05, defaults Q1–Q6).**
- [x] Rama `feat/compilacion-por-ediciones` creada desde `master`.
- [x] `pnpm install` sin errores.
- [x] Ariadne: `list_known_projects`, `get_sync_status("c9d613fc-d0e3-479a-902d-bd82c0a8917a")`, Gate 1 y Gate 2 ejecutados. Veredicto anotado aquí: **`APPROVED_WITH_WARNINGS` (`score: 87`, `blockers: []`, `up_to_date` en `49277f31`). 29/29 archivos PASS (24/24 Indexed + 5/5 add), 14/14 tareas PASS. Única advertencia: sugerencias V1/legacy fuera de alcance.**

## Progreso
- [x] Paso 1 [A] — Esquemas Zod de distribución y `edition?` en PAG y `SystemSpecGraph` *(Aprobado por Jorge 2026-12-05)*
- [x] Paso 2 — Núcleo SPLE puro: presets, cierre DAG, proyector (`cumulative`/`delta`) y validador de estratificación
- [x] Paso 3 — Compiladores deterministas por edición (`bundle`, `SPEC.md`, `MDD §2`, `AGENTS.md`) y regresión byte-a-byte
- [x] Paso 4 — `implementation-readiness` de distribución y preservación en `mergeLockedSpec`
- [x] Paso 5 — Normalización tolerante de alias LLM (`tier`/`plan` → `edition`) en `system-spec-normalize.util.ts`
- [x] Paso 6 [A] — Inyección condicional en `mdd-graph-v2` y prompts V2 (0 tokens extra en edición única) *(Aprobado por Jorge 2026-12-05)*
- [x] Paso 7 — `GET :id/spec-engine/compiled?edition=&mode=` con metadata de distribución y hash por variante
- [x] Paso 8 [A] — `SpecEngineDistributionService` (`GET/PATCH :id/spec-engine/distribution`) con CAS, recompilación y single-writer *(Aprobado por Jorge 2026-12-05)*
- [x] Paso 9 [A] — Export ZIP aislado por edición (`repo-handoff`, `sdd-bundle`, `openapi.{json,yaml}`, `.theforge-project.json` y tabla Tasks) *(Aprobado por Jorge 2026-12-05)*
- [x] Paso 10 — Aislamiento JIT por edición en `packages/mcp-server` (`system-spec.tools.ts`)
- [x] Paso 11 — Web: cliente API, `useCompiledSpec` con edición/modo y `downloadRepoHandoff` nombrado por edición
- [x] Paso 12 — Web: `DistributionManagerDialog` (opt-in, presets, `extensionPoints` y asignación rápida con validación en vivo)
- [x] Paso 13 — Web: selector en `V2CompiledDocPanel` y export por edición en `LlevarAlRepoWizardDialog`
- [x] Paso 14 — Documentación, consolidación de `CHANGELOG.md`, verificación de zonas protegidas y suite E2E completa

---

## Paso 1 [A] — Esquemas Zod de distribución y `edition?` en PAG y `SystemSpecGraph`
**Objetivo:** definir los contratos Zod opt-in de distribución y añadir `edition?: string` a todos los nodos relevantes del grafo (incluyendo `PagField`) manteniendo 100 % retrocompatibilidad.
**Depende de:** Precondición global.
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 2](../03-arquitectura-y-diseno.md#2-contratos-zod-y-modelo-de-datos-0-migraciones-db)
- `packages/shared-types/src/project-architecture-graph.ts`
- `packages/shared-types/src/system-spec/system-spec-graph.schema.ts`
- `packages/shared-types/src/system-spec/index.ts`

**Archivos:**
- `packages/shared-types/src/system-spec/distribution.schema.ts` [nuevo]
- `packages/shared-types/src/project-architecture-graph.ts` [modifica]
- `packages/shared-types/src/system-spec/system-spec-graph.schema.ts` [modifica]
- `packages/shared-types/src/system-spec/index.ts` [modifica]
- `packages/shared-types/src/system-spec/system-spec-graph.spec.ts` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 1.1 Pedir y registrar aprobación de Jorge (paso `[A]`).
- [ ] 1.2 Crear `distribution.schema.ts` con `EDITION_ID_REGEX`, `editionIdSchema`, `systemSpecEditionSchema`, `extensionPointKindSchema`, `systemSpecExtensionPointSchema`, `systemSpecDistributionSchema`, `compilationModeSchema` (`"cumulative" | "delta"`) y `nodeEditionPatchSchema` (para PATCH determinista en Paso 8).
- [ ] 1.3 Añadir `edition: editionIdSchema.optional()` a `pagEntitySchema`, `pagFieldSchema`, `pagEndpointSchema` y `pagServiceSchema` en `project-architecture-graph.ts` (evitar dependencias circulares; definir `EDITION_ID_REGEX` en `distribution.schema.ts` o en un pequeño helper compartido).
- [ ] 1.4 Añadir `edition: editionIdSchema.optional()` a `systemSpecActorSchema`, `systemSpecPackagePinSchema`, `systemSpecScreenSchema`, `systemSpecInvariantSchema`, `systemSpecRbacRuleSchema`, `systemSpecEnvVarSchema`, `systemSpecInfraServiceSchema`, `systemSpecAdrSchema`, y `distribution: systemSpecDistributionSchema.optional()` en `systemSpecGraphSchema`.
- [ ] 1.5 Re-exportar `distribution.schema.ts` desde `packages/shared-types/src/system-spec/index.ts`.
- [ ] 1.6 Añadir pruebas en `system-spec-graph.spec.ts`: grafo sin `distribution` parsea idéntico (CL-01); grafo con `distribution` y `edition` en nodos/campos parsea; slug inválido (`"OSS Core"`, `"123"`) falla validación Zod.
- [ ] 1.7 Actualizar `CHANGELOG.md` bajo `## [Unreleased]`.

### Criterios de aceptación
- [ ] Todos los tests existentes de `shared-types`, `api`, `mcp-server` y `web` compilan sin romper tipos.
- [ ] Ningún campo nuevo es requerido; un `SystemSpecGraph` sin `distribution` sigue siendo 100 % válido.

### Verificación
```bash
pnpm --filter @theforge/shared-types test --test-path-pattern=system-spec-graph
pnpm run typecheck
```

### Fuera de alcance de este paso
- Proyector, validador de estratificación y compiladores (Pasos 2–3).

### Notas de ejecución
<!-- aprobación de Jorge, decisiones, comandos y resultado -->

---

## Paso 2 — Núcleo SPLE puro: presets, cierre DAG, proyector (`cumulative`/`delta`) y validador de estratificación
**Objetivo:** implementar toda la lógica pura de Product Line Engineering (0 I/O, 0 LLM) e integrarla en `validateSystemSpecGraph`.
**Depende de:** Paso 1.
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 3 y § 4](../03-arquitectura-y-diseno.md#3-algoritmo-de-proyeccion-y-modos-cumulative-vs-delta)
- [../05-casos-limite.md](../05-casos-limite.md) (CL-02 a CL-15, CL-21)
- `packages/shared-types/src/system-spec/system-spec-graph.schema.ts`

**Archivos:**
- `packages/shared-types/src/system-spec/distribution.ts` [nuevo]
- `packages/shared-types/src/system-spec/distribution.spec.ts` [nuevo]
- `packages/shared-types/src/system-spec/system-spec-graph.schema.ts` [modifica]
- `packages/shared-types/src/system-spec/index.ts` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 2.1 Implementar `DISTRIBUTION_PRESETS` (`open-core`, `freemium`, `custom`) y `createDistributionFromPreset(preset)`.
- [ ] 2.2 Implementar `UnknownEditionError`, `DistributionNotEnabledError`, `resolveEditionClosure(distribution, editionId)` (con detección de ciclos) y `effectiveNodeEdition(node, distribution)`.
- [ ] 2.3 Implementar `validateDistributionStratification(spec)` cubriendo todas las reglas de I2, I3 e I4:
  - `defaultEdition` existe, IDs únicos en `editions` y `extensionPoints`, `extends` sin ciclos ni IDs desconocidos.
  - Todo `node.edition` declarado existe en `distribution.editions`.
  - Sin dependencias `base → superior` en: FKs de campos, `endpoint.targetEntity`, `endpoint.rolesAllowed` vs `rbacMatrix` en el cierre, `service.dependencies` (servicios internos), `service.handledEndpoints`, `screen.entities`, `invariant.entities`, `extensionPoint.hostService` vs `allowedEditions`.
  - Campos (`PagField`): `edition(entity) ∈ closure(edition(field))`, `primaryKey` con misma edición que la entidad, y warning si campo de edición superior sobre entidad base es `required: true` sin constraint `default`.
- [ ] 2.4 Implementar `projectSystemSpecForEdition(spec, editionId, opts?: { mode?: CompilationMode; redactHigherEditions?: boolean })` retornando `{ spec: SystemSpecGraph; projection: SystemSpecProjectionMeta }`:
  - `cumulative`: filtra las 12 colecciones + `PagField`, poda referencias cruzadas limpias, recorta `distribution.editions` al cierre, redacta nombres de ediciones superiores en `extensionPoints` si `redactHigherEditions !== false`.
  - `delta`: nodos propios de `editionId` + `deltaExtensions.entityFieldExtensions` + `baseContractsReferenced`; en edición raíz equivale a `cumulative` (CL-21).
- [ ] 2.5 Implementar `applyNodeEditionPatch(spec, patch)` para aplicar reasignaciones de `distribution` y `nodeEditions` de forma inmutable (sin mutar la entrada).
- [ ] 2.6 Integrar `validateDistributionStratification(spec)` dentro de `validateSystemSpecGraph(spec)` (cuando `spec.distribution?.enabled === true`), además de validar cada edición proyectada (I5).
- [ ] 2.7 Escribir `distribution.spec.ts` cubriendo CL-02…CL-15, CL-21, `applyNodeEditionPatch` y benchmark RNF-03 (50 entidades / 100 endpoints / 3 ediciones en < 20 ms).
- [ ] 2.8 Actualizar `index.ts` y `CHANGELOG.md`.

### Criterios de aceptación
- [ ] `validateSystemSpecGraph` detecta en 0 ms toda violación de estratificación (FK, endpoint, RBAC, servicio, pantalla, invariante, campo/PK, ciclo).
- [ ] `projectSystemSpecForEdition` no muta `spec` y garantiza que `oss-core` no contiene referencias ni nombres de ediciones superiores.
- [ ] Benchmark < 20 ms pasa en verde.

### Verificación
```bash
pnpm --filter @theforge/shared-types test --test-path-pattern="distribution|system-spec-graph"
pnpm run typecheck
```

### Fuera de alcance de este paso
- Compiladores Markdown / OpenAPI / DDL / `AGENTS.md` (Paso 3).

### Notas de ejecución
<!-- decisiones, comandos y resultado -->

---

## Paso 3 — Compiladores deterministas por edición (`bundle`, `SPEC.md`, `MDD §2`, `AGENTS.md`) y regresión byte-a-byte
**Objetivo:** cablear `edition` y `mode` en `compileSystemSpecBundle` y reflejar automáticamente la frontera de distribución en MDD §2, `SPEC.md` y `AGENTS.md` sin alterar proyectos sin distribución.
**Depende de:** Paso 2.
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 5](../03-arquitectura-y-diseno.md#5-comportamiento-de-los-compiladores)
- [../05-casos-limite.md](../05-casos-limite.md) (CL-01, CL-06, CL-07, CL-15, CL-22, CL-24)
- `packages/shared-types/src/system-spec/compilers/compile-system-spec-bundle.ts`
- `packages/shared-types/src/system-spec/compilers/compile-spec-markdown.ts`
- `packages/shared-types/src/system-spec/compilers/compile-agents-md.ts`
- `packages/shared-types/src/minimal-handoff.util.ts`

**Archivos:**
- `packages/shared-types/src/system-spec/compilers/compile-system-spec-bundle.ts` [modifica]
- `packages/shared-types/src/system-spec/compilers/compile-spec-markdown.ts` [modifica]
- `packages/shared-types/src/system-spec/compilers/compile-agents-md.ts` [modifica]
- `packages/shared-types/src/minimal-handoff.util.ts` [modifica]
- `packages/shared-types/src/system-spec/compilers/compilers.spec.ts` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 3.1 Extender `compileSystemSpecBundle(spec, opts?: { extraFiles?; edition?; mode? })` para proyectar antes de compilar si `opts.edition` está presente y devolver `projection?: SystemSpecProjectionMeta` en `CompiledSystemSpecBundle`.
- [ ] 3.2 En `compile-spec-markdown.ts`:
  - Cuando `spec.distribution?.enabled === true`, emitir subsección `### Frontera de Distribución y Puntos de Extensión` dentro de `## 2. Arquitectura y Stack` (MDD) y sección `## Distribución y Frontera de Extensión` en `SPEC.md`.
  - Si se compiló una proyección `delta`, incluir tabla de `entityFieldExtensions` y `baseContractsReferenced` en `SPEC.md` (CL-22).
  - Cuando `!spec.distribution?.enabled`, **no emitir ni un solo carácter distinto** (CL-01).
- [ ] 3.3 En `minimal-handoff.util.ts` y `compile-agents-md.ts`: aceptar opcionalmente `distributionBanner?: { edition: string; license: string; mode: CompilationMode }` manteniendo siempre `AGENTS.md ≤ 60 líneas` (CL-24).
- [ ] 3.4 Añadir tests en `compilers.spec.ts`:
  - Snapshot/comparación estricta sin `distribution` (CL-01).
  - Fixture `open-core-saas`: compilar `oss-core` y verificar que **ningún** archivo del bundle (`SPEC.md`, `MDD`, `openapi.yaml`, `schema.prisma`/`schema.sql`, `.env.example`, `docker-compose.yml`, `design/pantallas.md`, `AGENTS.md`) contiene `BillingSubscription`, `stripe_customer_id`, `STRIPE_SECRET_KEY`, `clickhouse`, `billing_admin` ni `commercial` (CL-07, CL-15).
  - Verificar que el MDD compilado con distribución mantiene exactamente `## 1.`..`## 7.` (sin `## 8.`).
  - Verificar modo `delta` con extensión de campo sobre `User` (CL-22) y `AGENTS.md ≤ 60` líneas (CL-24).
- [ ] 3.5 Actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] 0 diferencias byte-a-byte para grafos sin `distribution`.
- [ ] 0 fugas de strings comerciales en el bundle `oss-core`.
- [ ] MDD conserva exactamente 7 secciones y `AGENTS.md ≤ 60` líneas.

### Verificación
```bash
pnpm --filter @theforge/shared-types test --test-path-pattern=compilers
pnpm --filter @theforge/api test --test-path-pattern=mdd-v2-compiled-persist
pnpm run typecheck
```

### Fuera de alcance de este paso
- API REST, MCP y UI (Pasos 7–13).

### Notas de ejecución
<!-- decisiones, comandos y resultado -->

---

## Paso 4 — `implementation-readiness` de distribución y preservación en `mergeLockedSpec`
**Objetivo:** detectar huecos accionables en specs multi-edición (licencias, puertos de extensión) y asegurar que la migración V1→V2 (`mergeLockedSpec`) preserve `distribution` y `edition`.
**Depende de:** Paso 3.
**Lee antes:**
- `packages/shared-types/src/system-spec/implementation-readiness.ts`
- `packages/shared-types/src/system-spec/merge-locked-spec.ts`
- `packages/shared-types/src/semaphore/evaluate-system-spec.ts`

**Archivos:**
- `packages/shared-types/src/system-spec/implementation-readiness.ts` [modifica]
- `packages/shared-types/src/system-spec/implementation-readiness.spec.ts` [modifica]
- `packages/shared-types/src/system-spec/merge-locked-spec.ts` [modifica]
- `packages/shared-types/src/semaphore/evaluate-system-spec.spec.ts` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 4.1 En `collectImplementationReadinessGaps(spec)`: si `spec.distribution?.enabled === true`, reportar:
  - `medium` si existe alguna edición derivada (`extends.length > 0`) con servicios propios pero `extensionPoints` está vacío.
  - `medium` si una edición tiene `license` genérico/vacío o sin fijar (`UNPINNED_RE`).
- [ ] 4.2 En `mergeLockedSpec`: preservar `seed.distribution` y `edition` en nodos congelados; si el lift aporta `distribution` y la semilla no tenía, validarlo y conservarlo.
- [ ] 4.3 En `evaluate-system-spec.spec.ts`: confirmar que un grafo V2 con violación de estratificación (`oss-core` FK → `commercial`) baja el semáforo con `deliveryGateBlockers` no vacío (vía `validateSystemSpecGraph`), mientras que un grafo válido pasa en verde.
- [ ] 4.4 Añadir pruebas en `implementation-readiness.spec.ts` y actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] Proyectos sin `distribution` no reciben ningún hueco nuevo en `collectImplementationReadinessGaps`.
- [ ] Semáforo bloquea automáticamente grafos con violación de estratificación.

### Verificación
```bash
pnpm --filter @theforge/shared-types test --test-path-pattern="implementation-readiness|evaluate-system-spec|merge-locked"
pnpm run typecheck
```

### Fuera de alcance de este paso
- Normalización LLM y prompts (Pasos 5–6).

### Notas de ejecución
<!-- decisiones, comandos y resultado -->

---

## Paso 5 — Normalización tolerante de alias LLM (`tier`/`plan` → `edition`) en `system-spec-normalize.util.ts`
**Objetivo:** evitar fallos de Zod o reintentos LLM costosos cuando el modelo emite alias como `tier`, `plan` o mayúsculas en slugs de edición.
**Depende de:** Paso 4.
**Lee antes:**
- [../05-casos-limite.md](../05-casos-limite.md) (CL-23)
- `apps/api/src/modules/ai-analysis/utils/system-spec-normalize.util.ts`

**Archivos:**
- `apps/api/src/modules/ai-analysis/utils/system-spec-normalize.util.ts` [modifica]
- `apps/api/src/modules/ai-analysis/utils/system-spec-normalize.util.spec.ts` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 5.1 Implementar `normalizeEditionSlug(raw: unknown): string | undefined` (convierte `"OSS Core"` → `"oss-core"`, `"Enterprise_Plus"` → `"enterprise-plus"`, valida contra `EDITION_ID_REGEX`).
- [ ] 5.2 En `normalizeSystemSpecDraft`:
  - Normalizar `distribution.defaultEdition`, `distribution.editions[].id`, `extends[]` y `extensionPoints[].allowedEditions`.
  - En todos los nodos soportados (y `entities[].fields[]`), mapear alias (`tier`, `plan`, `licenseTier`, `distributionEdition`) hacia `edition` normalizado cuando `edition` falte.
  - Si el borrador no declara `distribution` habilitada, eliminar `edition` residual en nodos y registrar en `onDiscard` (CL-23).
- [ ] 5.3 Añadir pruebas unitarias en `system-spec-normalize.util.spec.ts` y actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] Alias comunes del LLM se normalizan determinísticamente sin mutar la entrada.
- [ ] Nunca quedan `edition` huérfanos cuando el proyecto no usa `distribution`.

### Verificación
```bash
pnpm --filter @theforge/api test --test-path-pattern=system-spec-normalize
pnpm --filter @theforge/api run test:types
```

### Fuera de alcance de este paso
- Cambios en `mdd-graph-v2.ts` y prompts (Paso 6).

### Notas de ejecución
<!-- decisiones, comandos y resultado -->

---

## Paso 6 [A] — Inyección condicional en `mdd-graph-v2` y prompts V2 (0 tokens extra en edición única)
**Objetivo:** que el Arquitecto y Auditor V2 generen/auditen `distribution` y `edition` **solo** cuando el brief/config indique un producto multi-edición, manteniendo 0 overhead en proyectos de edición única.
**Depende de:** Paso 5.
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 7](../03-arquitectura-y-diseno.md#7-integracion-llm--prompts-mdd-graph-v2ts)
- `apps/api/src/modules/ai-analysis/graph/mdd-graph-v2.ts`
- `apps/api/src/modules/ai-analysis/prompts/v2/architect-structured-v2.md`
- `apps/api/src/modules/ai-analysis/prompts/v2/domain-auditor-v2.md`

**Archivos:**
- `apps/api/src/modules/ai-analysis/graph/mdd-graph-v2.ts` [modifica]
- `apps/api/src/modules/ai-analysis/graph/mdd-graph-v2.spec.ts` [modifica]
- `apps/api/src/modules/ai-analysis/prompts/v2/architect-structured-v2.md` [modifica]
- `apps/api/src/modules/ai-analysis/prompts/v2/domain-auditor-v2.md` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 6.1 Pedir y registrar aprobación de Jorge (paso `[A]`).
- [ ] 6.2 Implementar `detectMultiEditionIntent(text: string): boolean` en `mdd-graph-v2.ts` (heurística conservadora para menciones explícitas de Open Core, edición gratuita/comercial, freemium con separación de código/licencias).
- [ ] 6.3 Modificar `buildSystemSpecSchemaPrompt(opts?: { includeDistribution?: boolean })`: cuando `includeDistribution` es `false` (default), eliminar recursivamente la propiedad `distribution` y las propiedades `edition` del `CompactJsonSchema` generado, garantizando 0 tokens extra en productos de edición única (CL-01).
- [ ] 6.4 Cuando `includeDistribution === true`, anexar al prompt del arquitecto un bloque breve con las reglas de estratificación (I2–I4) y `extensionPoints`; en `domain-auditor-v2.md` añadir 1 viñeta condicional para verificar fugas de ediciones y puertos de extensión cuando `distribution.enabled === true`.
- [ ] 6.5 Añadir tests en `mdd-graph-v2.spec.ts`: (a) brief monolítico no incluye `"distribution"` ni `"edition"` en el schema enviado al LLM; (b) brief Open Core sí los incluye y valida estratificación en el loop de reparación si el LLM genera una FK `oss-core → commercial`.
- [ ] 6.6 Actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] En briefs normales (100 % comercial), el JSON Schema enviado al arquitecto no crece en tokens ni menciona `distribution`.
- [ ] En briefs Open Core, el loop de reparación del arquitecto corrige violaciones de estratificación automáticamente.

### Verificación
```bash
pnpm --filter @theforge/api test --test-path-pattern=mdd-graph-v2
pnpm --filter @theforge/api run test:types
```

### Fuera de alcance de este paso
- Endpoints REST y UI (Pasos 7–13).

### Notas de ejecución
<!-- aprobación de Jorge, decisiones, comandos y resultado -->

---

## Paso 7 — `GET :id/spec-engine/compiled?edition=&mode=` con metadata de distribución y hash por variante
**Objetivo:** permitir consultar los artefactos compilados V2 (OpenAPI, Prisma/SQL, `.env.example`, `docker-compose.yml`, `SPEC.md`, `MDD`, `AGENTS.md`) filtrados por edición y modo en solo-lectura.
**Depende de:** Paso 3.
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 6](../03-arquitectura-y-diseno.md#6-contratos-api-rest-appsapi)
- [../05-casos-limite.md](../05-casos-limite.md) (CL-16, CL-17)
- `apps/api/src/modules/projects/spec-engine-compiled.service.ts`
- `apps/api/src/modules/projects/projects.controller.ts:618-624`

**Archivos:**
- `apps/api/src/modules/projects/spec-engine-compiled.service.ts` [modifica]
- `apps/api/src/modules/projects/spec-engine-compiled.service.spec.ts` [modifica]
- `apps/api/src/modules/projects/projects.controller.ts` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 7.1 Extender `SpecEngineCompiledResponse` con `distribution: { enabled: boolean; defaultEdition: string | null; availableEditions: Array<{ id: string; name: string; license: string; extends: string[]; repoHint?: string }>; activeEdition: string | null; activeMode: "cumulative" | "delta" }`.
- [ ] 7.2 Extender `SpecEngineCompiledService.getCompiled(projectId, opts?: { edition?: string; mode?: "cumulative" | "delta" })`:
  - Validar `mode` (400 si no es `cumulative` ni `delta`).
  - Si `opts?.edition` viene informado y `!spec.distribution?.enabled` → 422 `DISTRIBUTION_NOT_ENABLED` (CL-17).
  - Si `opts?.edition` no existe en `spec.distribution.editions` → 400 `INVALID_EDITION` con lista de ediciones válidas (CL-16).
  - Incluir `activeEdition` y `activeMode` en el cálculo del `sha256` `hash`.
- [ ] 7.3 Cablear `@Query("edition")` y `@Query("mode")` en `ProjectsController.specEngineCompiledArtifacts`.
- [ ] 7.4 Añadir pruebas en `spec-engine-compiled.service.spec.ts` (maestro, `oss-core`, `commercial`, `delta`, 400 edición inválida, 422 sin distribución, hashes distintos entre ediciones).
- [ ] 7.5 Actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] Llamar sin query params devuelve exactamente la misma estructura que hoy + el objeto `distribution` (`enabled: false` para proyectos sin ediciones).
- [ ] Fail-closed (400/422) si `edition` es desconocida o la distribución no está habilitada.

### Verificación
```bash
pnpm --filter @theforge/api test --test-path-pattern="spec-engine-compiled|projects.access-wiring"
pnpm --filter @theforge/api run test:types
```

### Fuera de alcance de este paso
- Mutación de distribución (Paso 8) y export ZIP (Paso 9).

### Notas de ejecución
<!-- decisiones, comandos y resultado -->

---

## Paso 8 [A] — `SpecEngineDistributionService` (`GET/PATCH :id/spec-engine/distribution`) con CAS, recompilación y single-writer
**Objetivo:** permitir configurar ediciones, `extensionPoints` y reasignar la edición de cualquier nodo/campo del `SystemSpecGraph` de forma determinista (0 LLM), atómica y segura ante concurrencia.
**Depende de:** Paso 7.
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 4 (I8) y § 6](../03-arquitectura-y-diseno.md#6-contratos-api-rest-appsapi)
- [../05-casos-limite.md](../05-casos-limite.md) (CL-04, CL-19)
- `apps/api/src/modules/projects/stage-semaphore-sync.service.ts`
- `apps/api/src/modules/projects/stage-semaphore-writers.inventory.spec.ts`
- `apps/api/src/modules/projects/projects.access-wiring.spec.ts`

**Archivos:**
- `apps/api/src/modules/projects/spec-engine-distribution.service.ts` [nuevo]
- `apps/api/src/modules/projects/spec-engine-distribution.service.spec.ts` [nuevo]
- `apps/api/src/modules/projects/projects.controller.ts` [modifica]
- `apps/api/src/modules/projects/projects.module.ts` [modifica]
- `apps/api/src/modules/projects/projects.access-wiring.spec.ts` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 8.1 Pedir y registrar aprobación de Jorge (paso `[A]`).
- [ ] 8.2 Crear `SpecEngineDistributionService` con:
  - `getDistribution(projectId)`: exige proyecto V2 con `systemSpecGraph` válido (422 si no), devuelve `enabled`, `distribution`, `nodesSummary` (lista tipada de nodos/campos con su `edition` actual para la UI), `validation: validateSystemSpecGraph(spec)` y `stageUpdatedAt`.
  - `updateDistribution(projectId, body)`: valida body con Zod (`expectedUpdatedAt?`, `distribution`, `nodeEditions?`), aplica `applyNodeEditionPatch`, valida con `systemSpecGraphSchema` + `validateSystemSpecGraph` (si falla → HTTP 422 con `errors` y `warnings` detallados).
  - En una `$transaction` con CAS sobre `Stage.updatedAt` (409 `STAGE_CONFLICT` si cambió, CL-19): persiste `systemSpecGraph`, `architectureGraph: systemSpecGraphToPag(nextSpec)`, `mddContent: bundle.mdd7Sections`, `specContent: bundle.specMd`.
  - Tras commit, sincroniza el semáforo **exclusivamente** llamando a `StageSemaphoreSyncService` (nunca escribir `Stage.status`/`precisionScore` directo).
- [ ] 8.3 Registrar `SpecEngineDistributionService` en `ProjectsModule` y exponer en `ProjectsController`:
  - `@ProjectScoped("read") @Get(":id/spec-engine/distribution")`
  - `@ProjectScoped("contribute") @Patch(":id/spec-engine/distribution")`
- [ ] 8.4 Añadir tests de autorización en `projects.access-wiring.spec.ts` y tests unitarios completos en `spec-engine-distribution.service.spec.ts` (GET, PATCH exitoso, 409 CAS, 422 estratificación inválida, recompilación de MDD/SPEC/PAG, single-writer de semáforo).
- [ ] 8.5 Actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] `stage-semaphore-writers.inventory.spec.ts` sigue en verde (no se agrega ningún escritor directo de semáforo).
- [ ] `projects.access-wiring.spec.ts` verifica `read` en GET y `contribute` en PATCH.
- [ ] Reasignar un nodo recompila MDD §2 y contratos en < 50 ms sin llamar a ningún LLM.

### Verificación
```bash
pnpm --filter @theforge/api test --test-path-pattern="spec-engine-distribution|projects.access-wiring|stage-semaphore-writers"
pnpm --filter @theforge/api run test:types
```

### Fuera de alcance de este paso
- Export ZIP / OpenAPI (Paso 9) y UI (Pasos 11–13).

### Notas de ejecución
<!-- aprobación de Jorge, decisiones, comandos y resultado -->

---

## Paso 9 [A] — Export ZIP aislado por edición (`repo-handoff`, `sdd-bundle`, `openapi.{json,yaml}`, `.theforge-project.json` y tabla Tasks)
**Objetivo:** permitir descargar un ZIP handoff completamente aislado por edición (sin fugas de propiedad intelectual), con `.theforge-project.json` sellado y OpenAPI filtrable por edición.
**Depende de:** Paso 8.
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 5.3 y § 6](../03-arquitectura-y-diseno.md#53-reflejo-en-agentsmd-y-theforge-projectjson)
- [../05-casos-limite.md](../05-casos-limite.md) (CL-16, CL-17, CL-18, CL-24)
- `apps/api/src/modules/projects/handoff-export.util.ts`
- `apps/api/src/modules/projects/sdd-integration.service.ts`
- `apps/api/src/modules/projects/projects.service.ts:509-534`
- `apps/api/src/modules/projects/v2-tasks-inputs.util.ts`

**Archivos:**
- `apps/api/src/modules/projects/handoff-export.util.ts` [modifica]
- `apps/api/src/modules/projects/sdd-integration.service.ts` [modifica]
- `apps/api/src/modules/projects/projects.service.ts` [modifica]
- `apps/api/src/modules/projects/projects.controller.ts` [modifica]
- `apps/api/src/modules/projects/v2-tasks-inputs.util.ts` [modifica]
- `apps/api/src/modules/projects/system-spec-compiler-validation.spec.ts` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 9.1 Pedir y registrar aprobación de Jorge (paso `[A]`).
- [ ] 9.2 En `handoff-export.util.ts`:
  - Extender `buildMinimalRepoHandoffExport(project, stage, opts?: { edition?: string; mode?: CompilationMode })`: cuando `opts?.edition` está presente, proyectar con `projectSystemSpecForEdition` y sellar `distribution: { edition, license, mode }` en `buildTheforgeProjectJson`.
  - Cuando se exporta una edición filtrada, **no** inyectar `design/pantallas.md` ni `TASKS.md` crudos sin filtrar si contendrían pantallas comerciales (preferir el `design/pantallas.md` compilado desde el grafo proyectado y anotar frontera en `AGENTS.md`).
- [ ] 9.3 En `sdd-integration.service.ts` y `projects.controller.ts`:
  - Aceptar `@Query("edition")` y `@Query("mode")` en `export/repo-handoff` y `export/sdd-bundle`.
  - Validar fail-closed: si `edition` está presente y el proyecto no es V2 o `!distribution?.enabled` → 422; si `edition` no existe → 400; si `validateDistributionStratification` falla → 422 (CL-18).
  - Incluir `edition?: string` y `license?: string` en `RepoHandoffExport`.
- [ ] 9.4 En `projects.service.ts` y `projects.controller.ts`: soportar `?edition=` opcional en `GET :id/openapi.json` y `GET :id/openapi.yaml` proyectando `stage.systemSpecGraph` cuando existe.
- [ ] 9.5 En `v2-tasks-inputs.util.ts`: si `distribution?.enabled === true`, añadir sufijo `[<edition>]` a cada fila de la tabla API enviada al generador de Tasks para que las tareas conozcan la frontera sin duplicar llamadas LLM.
- [ ] 9.6 Añadir pruebas en `system-spec-compiler-validation.spec.ts` verificando `buildMinimalRepoHandoffExport` con `edition: "oss-core"` (0 rastros comerciales, `.theforge-project.json` sellado, `AGENTS.md ≤ 60` líneas) y `edition: "commercial"`.
- [ ] 9.7 Actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] Un export `?edition=oss-core` no filtra ninguna entidad, campo, endpoint, pantalla, envVar, paquete ni servicio Docker comercial.
- [ ] Un export con estratificación rota o edición inexistente falla cerrado (400/422).
- [ ] Exports sin `?edition` son idénticos a los actuales.

### Verificación
```bash
pnpm --filter @theforge/api test --test-path-pattern="system-spec-compiler-validation|v2-tasks-inputs|projects.access-wiring"
pnpm --filter @theforge/api run test:types
```

### Fuera de alcance de este paso
- MCP server (Paso 10) y frontend (Pasos 11–13).

### Notas de ejecución
<!-- aprobación de Jorge, decisiones, comandos y resultado -->

---

## Paso 10 — Aislamiento JIT por edición en `packages/mcp-server` (`system-spec.tools.ts`)
**Objetivo:** impedir que un agente IDE trabajando en un repositorio `oss-core` reciba entidades, endpoints o invariantes comerciales al consultar el servidor MCP.
**Depende de:** Paso 2 (y alineado con Paso 9).
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 8](../03-arquitectura-y-diseno.md#8-integracion-mcp-packagesmcp-server)
- [../05-casos-limite.md](../05-casos-limite.md) (CL-20)
- `packages/mcp-server/src/tools/system-spec.tools.ts`
- `packages/mcp-server/src/tools/system-spec.tools.spec.ts`

**Archivos:**
- `packages/mcp-server/src/tools/system-spec.tools.ts` [modifica]
- `packages/mcp-server/src/tools/system-spec.tools.spec.ts` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 10.1 Añadir propiedades opcionales `edition` (string) y `mode` (`"cumulative" | "delta"`) al `inputSchema` de `get_entity_contract`, `get_endpoint_contract` y `get_task_context`, y `edition` opcional en `propose_spec_delta`.
- [ ] 10.2 En `load(api, args)`: cuando `args.edition` viene informado, parsear `r.graph` con `systemSpecGraphSchema` y proyectar con `projectSystemSpecForEdition(parsed.data, edition, { mode })`. Si la edición no existe o la distribución no está habilitada, responder error estructurado fail-closed sin exponer el grafo maestro.
- [ ] 10.3 Incluir `edition` y `mode` en la respuesta JSON de los 3 tools JIT cuando se filtró.
- [ ] 10.4 Añadir pruebas en `system-spec.tools.spec.ts`:
  - `get_entity_contract("BillingSubscription", edition: "oss-core")` devuelve error controlado y solo lista entidades `oss-core` (CL-20).
  - `get_entity_contract("User", edition: "oss-core")` omite el campo comercial `stripe_customer_id`.
  - `get_endpoint_contract("/api/v1/billing/checkout", edition: "oss-core")` no lo encuentra ni lista endpoints comerciales.
  - Sin `edition`, el comportamiento previo permanece intacto.
- [ ] 10.5 Correr `test:mcp-alignment` y actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] Cero fuga de entidades/campos/endpoints comerciales en respuestas MCP cuando `edition="oss-core"`.
- [ ] `test:mcp-alignment` pasa en verde.

### Verificación
```bash
pnpm --filter @theforge/mcp-server test
pnpm --filter @theforge/api run test:mcp-alignment
pnpm run typecheck
```

### Fuera de alcance de este paso
- Frontend Workshop (Pasos 11–13).

### Notas de ejecución
<!-- decisiones, comandos y resultado -->

---

## Paso 11 — Web: cliente API, `useCompiledSpec` con edición/modo y `downloadRepoHandoff` nombrado por edición
**Objetivo:** conectar la capa de red y estado de `apps/web` con los nuevos endpoints/parámetros de edición sin romper llamadas existentes.
**Depende de:** Pasos 7, 8 y 9.
**Lee antes:**
- `apps/web/src/utils/specEngineMigrationApi.ts`
- `apps/web/src/hooks/useCompiledSpec.ts`
- `apps/web/src/utils/downloadRepoHandoff.ts`

**Archivos:**
- `apps/web/src/utils/specEngineMigrationApi.ts` [modifica]
- `apps/web/src/hooks/useCompiledSpec.ts` [modifica]
- `apps/web/src/utils/downloadRepoHandoff.ts` [modifica]
- `apps/web/src/utils/downloadRepoHandoff.spec.ts` [modifica o nuevo]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 11.1 Extender `CompiledSpecResponse` en `specEngineMigrationApi.ts` con `distribution` y añadir `fetchCompiledSpec(projectId, signal?, opts?: { edition?: string; mode?: "cumulative" | "delta" })`.
- [ ] 11.2 Añadir `fetchSpecDistribution(projectId, signal?)` (`GET :id/spec-engine/distribution`) y `patchSpecDistribution(projectId, payload)` (`PATCH :id/spec-engine/distribution`).
- [ ] 11.3 Extender `useCompiledSpec(projectId, enabled, refreshKey, edition?, mode?)` para recargar automáticamente al cambiar `edition` o `mode`.
- [ ] 11.4 Extender `downloadRepoHandoffFromApi(projectId, projectName, profile?, opts?: { edition?: string; mode?: "cumulative" | "delta" })`: enviar `?edition=&mode=` y nombrar el ZIP `${safeName}-${safeEdition}-repo-handoff.zip` cuando `edition` está presente (sin `edition`, conserva `${safeName}-repo-handoff.zip`).
- [ ] 11.5 Escribir/ampliar pruebas unitarias para query params y nombre del archivo ZIP; actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] Llamadas existentes sin `edition` siguen compilando y descargando con el nombre original.
- [ ] `test:types` en `web` pasa en verde.

### Verificación
```bash
pnpm --filter @theforge/web test --test-path-pattern=downloadRepoHandoff
pnpm --filter @theforge/web run test:types
```

### Fuera de alcance de este paso
- Componentes React visibles (Pasos 12–13).

### Notas de ejecución
<!-- decisiones, comandos y resultado -->

---

## Paso 12 — Web: `DistributionManagerDialog` (opt-in, presets, `extensionPoints` y asignación rápida con validación en vivo)
**Objetivo:** construir el diálogo opt-in que permite habilitar distribución, elegir preset (`Open Core`, `Freemium`, `Personalizado`), declarar `extensionPoints` y reasignar nodos/campos con feedback instantáneo de estratificación.
**Depende de:** Paso 11.
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 9](../03-arquitectura-y-diseno.md#9-diseno-ui-en-workshop-appsweb)
- `apps/web/src/components/ProjectSettingsDialog.tsx` (patrón visual y tokens CSS `--foreground`, `--border`, `--primary`)
- `packages/shared-types/src/system-spec/distribution.ts`

**Archivos:**
- `apps/web/src/components/DistributionManagerDialog.tsx` [nuevo]
- `apps/web/src/components/DistributionManagerDialog.spec.tsx` [nuevo]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 12.1 Implementar `DistributionManagerDialog` usando componentes UI del repo (`Dialog`, `Button`, `Input`, tokens CSS existentes) con:
  - Toggle «Habilitar compilación por ediciones» + selector de preset (`Open Core`, `Freemium`, `Personalizado`).
  - Editor de ediciones (`id`, `name`, `license`, `extends`, `repoHint`) y `extensionPoints` (`id`, `name`, `hostService`, `kind`, `contract`, `allowedEditions`).
  - Pestaña/sección de asignación rápida de nodos agrupada (Módulos, Entidades y campos, Endpoints, Pantallas, Invariantes, RBAC, Paquetes, EnvVars, Servicios Docker, ADRs) con filtro de búsqueda y `<select>` compacto de edición.
  - Banner de errores/advertencias de estratificación (muestra los errores 422 del servidor y/o validación en vivo, impidiendo guardar si hay errores bloqueantes).
  - Manejo de conflicto CAS 409 con botón «Recargar estado actual».
- [ ] 12.2 Escribir pruebas en `DistributionManagerDialog.spec.tsx` (carga inicial desactivada, aplicar preset Open Core, asignar edición a entidad/campo, mostrar error de estratificación, guardar exitoso invocando callback `onSaved`).
- [ ] 12.3 Actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] Todos los textos y mensajes de error están en español.
- [ ] Accesibilidad: labels explícitos, `aria-label`, navegación por teclado y estados de carga/error claros.

### Verificación
```bash
pnpm --filter @theforge/web test --test-path-pattern=DistributionManagerDialog
pnpm --filter @theforge/web run test:types
```

### Fuera de alcance de este paso
- Montaje en `V2CompiledDocPanel` y `LlevarAlRepoWizardDialog` (Paso 13).

### Notas de ejecución
<!-- decisiones, comandos y resultado -->

---

## Paso 13 — Web: selector en `V2CompiledDocPanel` y export por edición en `LlevarAlRepoWizardDialog`
**Objetivo:** exponer la previsualización por edición en los paneles compilados V2 y la descarga de ZIP aislado en el wizard «Llevar al repo», manteniéndolos 100 % invisibles cuando el proyecto no habilita distribución.
**Depende de:** Paso 12.
**Lee antes:**
- [../03-arquitectura-y-diseno.md § 9](../03-arquitectura-y-diseno.md#9-diseno-ui-en-workshop-appsweb)
- `apps/web/src/components/V2CompiledDocPanel.tsx`
- `apps/web/src/components/LlevarAlRepoWizardDialog.tsx`

**Archivos:**
- `apps/web/src/components/V2CompiledDocPanel.tsx` [modifica]
- `apps/web/src/components/LlevarAlRepoWizardDialog.tsx` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 13.1 En `V2CompiledDocPanel.tsx`:
  - Añadir botón discreto «Ediciones» en la barra de acciones para abrir `DistributionManagerDialog` (cuando `onSaved` termina, disparar `reload()`).
  - **Solo cuando `compiled?.distribution?.enabled === true`:** mostrar selector de vista (`Todas (Maestro)` | cada edición con su badge de licencia) y toggle `Acumulativo` / `Solo delta` cuando la edición seleccionada tiene `extends.length > 0`.
- [ ] 13.2 En `LlevarAlRepoWizardDialog.tsx`:
  - Cuando `specEngineVersion === "V2"` y el diálogo se abre, consultar `fetchSpecDistribution` (tolerante a fallo).
  - **Solo cuando `distribution?.enabled === true`:** mostrar bloque «Edición a exportar» (tarjetas por edición con nombre, licencia y `repoHint`, más opción «Maestro completo» y toggle `cumulative`/`delta`), bloquear descarga si `validation.ok === false` (fail-closed) y pasar `{ edition, mode }` a `downloadRepoHandoffFromApi`.
  - Cuando `!distribution?.enabled`: **cero cambios visuales** respecto al wizard actual (CL-01).
- [ ] 13.3 Actualizar `CHANGELOG.md`.

### Criterios de aceptación
- [ ] En proyectos V2 sin distribución, `V2CompiledDocPanel` no muestra selector de edición y `LlevarAlRepoWizardDialog` luce idéntico a antes.
- [ ] En proyectos V2 con Open Core, cambiar entre `oss-core` y `commercial` actualiza OpenAPI, Prisma/SQL, `.env.example`, `docker-compose.yml` y `AGENTS.md` al instante, y el wizard descarga ZIPs independientes por edición.

### Verificación
```bash
pnpm --filter @theforge/web run test:types
pnpm --filter @theforge/web test
```

### Fuera de alcance de este paso
- Documentación final y verificación global (Paso 14).

### Notas de ejecución
<!-- decisiones, comandos y resultado -->

---

## Paso 14 — Documentación, consolidación de `CHANGELOG.md`, verificación de zonas protegidas y suite E2E completa
**Objetivo:** consolidar documentación, comprobar que ninguna zona protegida fue tocada y dejar toda la suite del monorepo en verde.
**Depende de:** Paso 13.
**Lee antes:**
- [../04-plan-de-pruebas.md § 4](../04-plan-de-pruebas.md#4-criterios-de-salida-del-paquete)
- `CHANGELOG.md`
- `apps/api/src/modules/projects/README.md`

**Archivos:**
- `apps/api/src/modules/projects/README.md` [modifica]
- `packages/mcp-server/README.md` [modifica]
- `CHANGELOG.md` [modifica]

### Subtareas
- [ ] 14.1 Documentar las rutas `GET/PATCH :id/spec-engine/distribution` y los parámetros `?edition=&mode=` en `apps/api/src/modules/projects/README.md`.
- [ ] 14.2 Documentar el parámetro `edition` de los tools JIT en `packages/mcp-server/README.md`.
- [ ] 14.3 Consolidar y pulir la entrada bajo `## [Unreleased]` en `CHANGELOG.md` (con párrafo `>` de resumen y subsecciones `### Added` / `### Changed`).
- [ ] 14.4 Ejecutar `detect_changes()` de Ariadne para validar el radio de impacto final.
- [ ] 14.5 Verificar que las zonas protegidas están limpias (`git diff --stat` vacío).
- [ ] 14.6 Correr build completo, typecheck, suite completa de pruebas y `test:mcp-alignment`.

### Criterios de aceptación
- [ ] `pnpm run typecheck`, `pnpm run build`, `pnpm test` y `pnpm --filter @theforge/api run test:mcp-alignment` pasan en verde.
- [ ] `git diff --stat packages/business-rules packages/database apps/api/src/modules/engine/mdd-markdown-parser.ts` sale vacío.

### Verificación
```bash
pnpm run typecheck
pnpm run build
pnpm test
pnpm --filter @theforge/api run test:mcp-alignment
git diff --stat packages/business-rules packages/database apps/api/src/modules/engine/mdd-markdown-parser.ts
```

### Fuera de alcance de este paso
- Commit, push o PR (solo si Jorge lo solicita explícitamente).
- Fase 2 (generación de múltiples `tasks.json` independientes por edición).

### Notas de ejecución
- **2026-12-05:** Ejecutados los 14 pasos en la rama `feat/compilacion-por-ediciones` (sin commit ni push).
- **Verificación final:**
  - `pnpm run typecheck` (8 paquetes) → ✅ OK.
  - `pnpm run build` (7 paquetes) → ✅ OK.
  - `@theforge/shared-types` test → ✅ 100 % PASS.
  - `@theforge/mcp-server` test → ✅ 42/42 PASS.
  - `@theforge/web` test → ✅ 100 % PASS.
  - `@theforge/api` test → ✅ 6,547/6,547 PASS (`fail: 0`, `skipped: 1` humo `theforge-mcp-tools-alignment` sin `THEFORGE_MCP_URL`).
  - Nota ajena al paquete: `packages/business-rules` (zona protegida, sin cambios) tiene un fallo preexistente en `src/mdd-ia-cost-reference.spec.ts` por `Cannot find module 'vitest'` bajo `node --test`; no se tocó por regla de parada.
  - Zonas protegidas (`git diff --stat packages/business-rules packages/database apps/api/src/modules/engine/mdd-markdown-parser.ts`) → vacío ✅.
  - Ariadne `detect_changes` → `high: 0, medium: 0, low: 2` ✅.
