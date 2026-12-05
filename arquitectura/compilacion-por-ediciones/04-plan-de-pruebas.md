# 04 — Plan de Pruebas: Compilación Condicional por Ediciones

## 1. Estrategia y pirámide de pruebas

El 80 % de la complejidad crítica (proyección, jerarquía DAG, estratificación, compilación determinista y prevención de fugas) vive en **funciones puras sin I/O en `packages/shared-types`**, lo que permite pruebas unitarias rápidas (< 1 s) y deterministas con `node:test`.

1. **Unitarias puras (`packages/shared-types`):** proyección `cumulative`/`delta`, validador de estratificación, campos parciales, compiladores (`MDD`, `SPEC.md`, `OpenAPI`, `Prisma`, `SQL`, `erDiagram`, `.env.example`, `docker-compose.yml`, `AGENTS.md`), regresión byte-a-byte y `implementation-readiness`.
2. **Integración de servicios y contratos (`apps/api`):** normalizador LLM, `mdd-graph-v2` (con/sin intención multi-edición), `SpecEngineCompiledService`, `SpecEngineDistributionService` (CAS 409, validación 422, single-writer), `buildMinimalRepoHandoffExport` (cero fugas IP), `projects.access-wiring.spec.ts`.
3. **Contrato MCP (`packages/mcp-server`):** `system-spec.tools.spec.ts` + alineación `pnpm --filter @theforge/api run test:mcp-alignment`.
4. **UI y utilidades cliente (`apps/web`):** `DistributionManagerDialog.spec.tsx`, `downloadRepoHandoff.spec.ts`, tipos `test:types` y verificación manual visual en Workshop.

## 2. Fixtures canónicos

Crear/reutilizar dos fixtures de referencia en pruebas:
- **`single-edition-commercial` (control de regresión):** `SystemSpecGraph` sin campo `distribution` (producto 100 % comercial). Debe producir **exactamente el mismo hash y contenido** antes y después de todos los cambios.
- **`open-core-saas` (escenario completo):**
  - Ediciones: `oss-core` (`Apache-2.0`, `extends: []`) y `commercial` (`Proprietary`, `extends: ["oss-core"]`).
  - `extensionPoints`: `ext-billing` (`BillingHookPort` en `core-api`, `allowedEditions: ["commercial"]`).
  - Entidades: `User` (`oss-core`) con campo base `email` (`oss-core`) y campo comercial `stripe_customer_id` (`commercial`); `BillingSubscription` (`commercial`, FK → `User.id`).
  - Endpoints: `GET /api/v1/users` (`oss-core`, rol `member`), `POST /api/v1/billing/checkout` (`commercial`, rol `billing_admin`, `targetEntity: "BillingSubscription"`).
  - Servicios: `core-api` (`oss-core`), `billing-module` (`commercial`, depende de `core-api`).
  - Pantallas: `scr-users` (`oss-core`), `scr-billing` (`commercial`).
  - Invariantes: `INV-1` (`oss-core`), `INV-BILLING` (`commercial`).
  - RBAC: `member -> User` (`oss-core`), `billing_admin -> BillingSubscription` (`commercial`).
  - EnvVars / Infra / Packages / ADRs: `DATABASE_URL` + `postgres` (`oss-core`), `STRIPE_SECRET_KEY` + `clickhouse` + `stripe@16.0.0` + `ADR-BILLING` (`commercial`).

## 3. Matriz Requisito → Prueba → Comando

| RF / RNF | Qué se verifica | Archivo de prueba | Comando |
|---|---|---|---|
| RF-01, RF-02, RF-03 | Parseo Zod de `distribution`, `editions`, `extensionPoints`, `edition?` en todos los nodos y `PagField`; presets `open-core` y `freemium` | `packages/shared-types/src/system-spec/distribution.spec.ts` | `pnpm --filter @theforge/shared-types test --test-path-pattern=distribution` |
| RF-04, RF-05 | Proyección `cumulative` y `delta`; detección de ciclos, IDs desconocidos, FK `core → commercial`, PK comercial, rol RBAC faltante en `oss-core`, `screen`/`invariant` con entidad superior | `packages/shared-types/src/system-spec/distribution.spec.ts` y `system-spec-graph.spec.ts` | `pnpm --filter @theforge/shared-types test --test-path-pattern=system-spec` |
| RF-06, RNF-01, RNF-04 | Regresión byte-a-byte sin `distribution`; compilación `oss-core` sin rastro de `BillingSubscription`/`stripe_customer_id`/`STRIPE_SECRET_KEY`/`clickhouse`/`stripe`; MDD §2 con frontera y exactamente 7 secciones; `AGENTS.md` ≤ 60 líneas | `packages/shared-types/src/system-spec/compilers/compilers.spec.ts` | `pnpm --filter @theforge/shared-types test --test-path-pattern=compilers` |
| RF-07, RF-14 | Huecos de `implementation-readiness` (sin licencia, derivada sin `extensionPoints`); preservación en `mergeLockedSpec` | `implementation-readiness.spec.ts`, `merge-locked-spec.spec.ts` | `pnpm --filter @theforge/shared-types test --test-path-pattern=readiness` |
| RF-08 | Normalización de `tier`/`plan`/mayúsculas hacia `edition` kebab-case; descarte cuando no hay `distribution` | `apps/api/src/modules/ai-analysis/utils/system-spec-normalize.util.spec.ts` | `pnpm --filter @theforge/api test --test-path-pattern=system-spec-normalize` |
| RF-09 | `mdd-graph-v2` omite esquema de distribución cuando el brief es de edición única y lo inyecta cuando hay intención multi-edición | `apps/api/src/modules/ai-analysis/graph/mdd-graph-v2.spec.ts` | `pnpm --filter @theforge/api test --test-path-pattern=mdd-graph-v2` |
| RF-10, RNF-05, RNF-06, RNF-07 | `GET :id/spec-engine/compiled?edition=&mode=`, `GET/PATCH :id/spec-engine/distribution` (CAS 409, 422 estratificación, recompilación, sync semáforo), `@ProjectScoped` | `spec-engine-compiled.service.spec.ts`, `spec-engine-distribution.service.spec.ts`, `projects.access-wiring.spec.ts`, `stage-semaphore-writers.inventory.spec.ts` | `pnpm --filter @theforge/api test --test-path-pattern="spec-engine|access-wiring|semaphore-writers"` |
| RF-11 | `buildMinimalRepoHandoffExport` con `edition=oss-core` emite ZIP limpio sin strings comerciales y sella `.theforge-project.json` | `apps/api/src/modules/projects/system-spec-compiler-validation.spec.ts` | `pnpm --filter @theforge/api test --test-path-pattern=system-spec-compiler-validation` |
| RF-12 | MCP `get_entity_contract`, `get_endpoint_contract`, `get_task_context` con `edition="oss-core"` ocultan nodos comerciales y no filtran esquemas | `packages/mcp-server/src/tools/system-spec.tools.spec.ts` | `pnpm --filter @theforge/mcp-server test` + `pnpm --filter @theforge/api run test:mcp-alignment` |
| RF-13 | `DistributionManagerDialog`, selector en `V2CompiledDocPanel`, export en `LlevarAlRepoWizardDialog`, nombre de ZIP `<proyecto>-<edition>-repo-handoff.zip` | `DistributionManagerDialog.spec.tsx`, `downloadRepoHandoff.spec.ts` | `pnpm --filter @theforge/web test --test-path-pattern="DistributionManager|downloadRepoHandoff"` |
| RNF-03 | Benchmark determinista: grafo 50 entidades / 100 endpoints / 3 ediciones proyecta y valida en < 20 ms | `packages/shared-types/src/system-spec/distribution.spec.ts` | `pnpm --filter @theforge/shared-types test --test-path-pattern=distribution` |

## 4. Criterios de salida del paquete

1. `pnpm run typecheck` en verde (incluye build previo de `@theforge/shared-types`).
2. `pnpm test` en verde en `@theforge/shared-types`, `@theforge/api`, `@theforge/mcp-server` y `@theforge/web`.
3. `pnpm --filter @theforge/api run test:mcp-alignment` en verde.
4. `git diff --stat packages/business-rules packages/database apps/api/src/modules/engine/mdd-markdown-parser.ts` **completamente vacío**.
5. Verificación manual de regresión en proyecto V2 sin distribución: 0 elementos UI nuevos en `V2CompiledDocPanel` y `LlevarAlRepoWizardDialog`; hash compilado sin cambios.
6. Verificación manual en proyecto V2 Open Core: descarga de `oss-core` y `commercial` produce dos ZIPs distintos; un `grep` sobre el ZIP `oss-core` por cualquier entidad/envVar/paquete comercial devuelve 0 coincidencias.
