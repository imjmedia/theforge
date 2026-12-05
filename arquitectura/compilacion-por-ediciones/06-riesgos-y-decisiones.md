# 06 — Riesgos, Decisiones (ADRs) y Preguntas Abiertas

## 1. Matriz de riesgos y mitigaciones

| # | Riesgo | Probabilidad | Impacto | Mitigación en el diseño |
|---|---|---|---|---|
| **R1** | **Fuga accidental de propiedad intelectual** (entidades, endpoints, envVars, paquetes o servicios Docker comerciales aparecen en el ZIP o MCP de `oss-core`) | Media | Crítico | Filtrado exhaustivo sobre las 12 colecciones del grafo + `PagField`; redacción de nombres de ediciones superiores en `extensionPoints` al proyectar ediciones base; fail-closed (400/422) ante parámetros inválidos o estratificación rota; pruebas negativas con `assert(!output.includes("commercial_token"))` sobre todo el bundle. |
| **R2** | **Contaminación de prompts / sobrecosto de tokens en proyectos de edición única** | Alta si no se acota | Medio | `buildSystemSpecSchemaPrompt({ includeDistribution })` solo expone `distribution` y `edition` cuando `detectMultiEditionIntent` es `true` o la etapa ya tiene `distribution.enabled === true`. Cero tokens extra en proyectos monolíticos. |
| **R3** | **Ruptura del parser de 7 secciones del MDD (`mdd-markdown-parser.ts`)** | Baja | Alto | La frontera de distribución se emite como `###` (nivel 3) dentro de `## 2. Arquitectura y Stack`, nunca como `## 8.`. Prueba automatizada pasando el MDD compilado con distribución por `extractSectionByNumber` y `parseMdd`. |
| **R4** | **Desincronización entre `Stage.systemSpecGraph`, `Stage.mddContent`, `Stage.architectureGraph` y el semáforo** | Media | Alto | `PATCH :id/spec-engine/distribution` actualiza todos los artefactos derivados deterministas en una única transacción Prisma con CAS (`expectedUpdatedAt`) y llama a `StageSemaphoreSyncService` (único escritor). |
| **R5** | **Sobrecarga visual en Workshop para productos 100 % comerciales** | Media | Medio | UI estrictamente opt-in: selectores en `V2CompiledDocPanel` y `LlevarAlRepoWizardDialog` solo se renderizan cuando `distribution.enabled === true`. Sin distribución activa, solo existe una entrada discreta en configuración/panel V2. |
| **R6** | **Desalineación de `tasks.json` respecto a la edición exportada** | Media | Medio | En v1, el ZIP de una edición anota en `AGENTS.md` y `.theforge-project.json` la edición activa y `v2-tasks-inputs.util.ts` etiqueta endpoints con `[edition]` cuando hay distribución; en `TASKS.md` del ZIP filtrado se documenta claramente la frontera y Fase 2 podrá filtrar/generar `tasks.json` por edición. |

---

## 2. Decisiones de arquitectura (ADR cortos)

### ADR-ED-01 — Modelo 150 % dentro de `Stage.systemSpecGraph` (sin migraciones DB)
- **Decisión:** almacenar `distribution` y `edition?` dentro del JSONB existente `Stage.systemSpecGraph`, sin columnas ni tablas nuevas en PostgreSQL.
- **Justificación:** cero riesgo de despliegue/migración, soporte nativo por etapa (etapa 1 puede ser solo core y etapa 2 abrir edición comercial), portabilidad automática en `clone`, `rollback` y `spec-engine-migration`.
- **Alternativa descartada:** tabla relacional `ProjectEdition` en Prisma (añadiría migraciones, sincronización doble entre tabla y JSONB, y rompería el principio de que `SystemSpecGraph` es autocontenido).

### ADR-ED-02 — Jerarquía DAG con `extends[]` en lugar de enum rígido (`free | pro | enterprise`)
- **Decisión:** las ediciones son objetos declarativos con slug kebab-case (`EDITION_ID_REGEX`), `license` y `extends: string[]`. Los presets (`open-core`, `freemium`) solo generan datos iniciales sobre este esquema genérico.
- **Justificación:** evita acoplar el compilador a un único modelo de negocio; sirve igual para `oss-core + commercial`, `community + team + enterprise`, o variantes por país/regulación (`base + hipaa + eu`).

### ADR-ED-03 — Granularidad hasta `PagField` (campos dentro de entidades compartidas)
- **Decisión:** permitir `edition?: string` en `pagFieldSchema` además de entidades y nodos raíz.
- **Justificación:** en Open Core es casi universal que entidades troncales (`User`, `Organization`, `Project`) existan en el núcleo pero tengan 1–3 columnas exclusivas de la edición comercial (`stripe_customer_id`, `sso_subject`, `license_seat_limit`). Sin `PagField.edition`, habría que duplicar entidades o filtrar columnas comerciales en el repo OSS.

### ADR-ED-04 — Estratificación estricta validada en 0 ms (fail-closed)
- **Decisión:** prohibir toda dependencia desde una edición base hacia una edición superior e integrar esa validación en `validateSystemSpecGraph` (y por tanto en el semáforo y el gate de export).
- **Justificación:** si `oss-core` depende de `commercial`, el repositorio OSS no compila solo y viola el patrón Open Core. Validar en 0 ms previene errores antes de exportar o generar código.

### ADR-ED-05 — Un ZIP por edición en lugar de un monorepo mixto
- **Decisión:** `LlevarAlRepoWizardDialog` descarga un ZIP limpio por edición (`<proyecto>-<edition>-repo-handoff.zip`) con `.theforge-project.json` sellado a esa edición y licencia.
- **Justificación:** reduce a cero el riesgo operativo de hacer `git push` accidental de especificaciones o contratos propietarios al repositorio público OSS.

### ADR-ED-06 — Reasignación determinista de ediciones sin LLM (`PATCH :id/spec-engine/distribution`)
- **Decisión:** proveer un endpoint y diálogo ligero para mutar `distribution` y reasignar `edition` en nodos del grafo con recompilación inmediata determinista (0 tokens LLM).
- **Justificación:** decidir qué función es gratis vs de pago es una decisión de negocio iterativa; obligar a re-ejecutar el agente LLM para mover un endpoint de `oss-core` a `commercial` sería lento, caro y no determinista.

---

## 3. Decisiones confirmadas por Jorge (2026-12-05)

Jorge confirmó los defaults de **Q1–Q6** (`"estoy de acuerdo"`, 2026-12-05):

| # | Decisión | Estado |
|---|---|---|
| **Q1** | Almacenar todo dentro de `Stage.systemSpecGraph` JSONB (**0 migraciones DB**). | **Aprobada** (ADR-ED-01). |
| **Q2** | Soportar presets (`open-core`, `freemium`, `custom`) sobre modelo genérico `extends[]`. | **Aprobada** (ADR-ED-02). |
| **Q3** | Export ZIP aislado por edición (`<proyecto>-<edition>-repo-handoff.zip`) + opción «Maestro completo». | **Aprobada** (ADR-ED-05). |
| **Q4** | Modos `cumulative` (default UI) y `delta` (API y opción avanzada en wizard). | **Aprobada**. |
| **Q5** | `edition?` también a nivel de campo (`PagField`). | **Aprobada** (ADR-ED-03). |
| **Q6** | `TASKS.md` / `tasks.json` v1 con anotaciones `[edition]` y frontera en `AGENTS.md`; múltiples `tasks.json` queda para Fase 2. | **Aprobada**. |

---

## 4. Estado de Ariadne durante la planificación y Pre-Gate

- `list_known_projects()` devolvió `kreodevs/theforge` (`id` y `roots[0].id` = `c9d613fc-d0e3-479a-902d-bd82c0a8917a`, rama `master`).
- Tras completarse el sync (`get_sync_status` → `up_to_date` en commit `b3a26dd4`), **Gate 1** (`get_modification_plan`) devolvió `filesToModify: []` y **Gate 2** (`validate_change_plan`) devolvió **`BLOCKED` (score 0, 24 issues)**: `FILE_EXISTS` falló con `"Path not found in indexed graph"` para los 24 archivos existentes en disco (incluyendo `system-spec-graph.schema.ts` que sí aparece en `semantic_search`), mientras que los 5 archivos `add` pasaron. Es el mismo falso negativo de índice registrado en `arquitectura/modo-design-first/tasks/HANDOFF.md`.
- Se detuvo la ejecución de código conforme a `AGENTS.md` y `HANDOFF.md` a la espera de autorización explícita de Jorge para proceder sin bloqueo de Gate 2.
