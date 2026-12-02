# Arquitectura de The Forge v2

## 1. Coexistencia nativa `V1` / `V2`

The Forge v2 no usa feature flags globales de entorno para cambiar de motor. La versión del motor es una propiedad explícita de cada proyecto:

- **Base de datos (`packages/database/schema.prisma`, migración `20261129120000_spec_engine_v2`):**
  - `enum SpecEngineVersion { V1 V2 }`
  - `Project.specEngineVersion SpecEngineVersion @default(V1)` (preserva proyectos existentes como `V1` sin migración destructiva).
  - `Stage.systemSpecGraph Json?` (almacena el grafo tipado v2 cuando el proyecto es `V2`).
- **Resolución de defecto (`packages/shared-types/src/project.ts`):**
  - `resolveDefaultSpecEngineVersion(projectType)` devuelve `"V2"` para proyectos `NEW` y `DESIGN_FIRST`, y `"V1"` para `LEGACY`.
  - El schema de creación (`createProjectSchema`) y el MCP (`create_project` en `packages/mcp-server/src/tools/project.tools.ts`) aceptan `specEngineVersion` explícito (`"V1"` o `"V2"`).

---

## 2. `SystemSpecGraph`: Fuente Única de Verdad

En `v1`, el LLM redactaba Markdown extenso (MDD, Spec, API, Schema) y el sistema intentaba extraer o parchear estructura con heurísticas. En `v2`, el LLM produce un objeto tipado validado por Zod (`systemSpecGraphSchema` en `packages/shared-types/src/system-spec/system-spec-graph.schema.ts`) y los artefactos técnicos se compilan de forma **100% determinista**.

`SystemSpecGraph` extiende el PAG (Project Architecture Graph) e incluye:
- `stack`: lenguaje, framework, `orm` (`prisma`, `drizzle`, `typeorm`, etc.), `packageManager`, base de datos y `packages`.
- `scope`: alcance `inScope` / `outOfScope` y `actors`.
- `entities`: entidades, campos, tipos, nulabilidad, unicidad y relaciones.
- `endpoints`: método, ruta, auth, roles, request/response y códigos de error.
- `services`: servicios de dominio y dependencias.
- `screens`: pantallas UI, rutas, componentes y acciones.
- `invariants`: reglas de negocio e invariantes con escenarios Gherkin.
- `security`: matriz `rbacMatrix`.
- `infra`: `envVars` y servicios de infraestructura.
- `adrs` y `technicalMetadata`.

Validación determinista: `validateSystemSpecGraph` (`packages/shared-types/src/system-spec/`).

---

## 3. Compiladores deterministas (ORM-adaptativos)

Ubicados en `packages/shared-types/src/system-spec/compilers/`:

| Compilador | Archivo | Salida |
|------------|---------|--------|
| **Data Contract** | `compile-data-contract.ts`, `compile-prisma-schema.ts`, `compile-sql-ddl.ts` | Si el stack usa Prisma → `schema.prisma`; si usa Drizzle, TypeORM u otro ORM/SQL → `schema.sql` (PostgreSQL DDL). |
| **OpenAPI 3.1** | `compile-openapi.ts` | `openapi.yaml` / contrato OpenAPI derivado de `endpoints` y `entities`. |
| **Mermaid ER** | `compile-mermaid-er.ts` | Diagrama `erDiagram` derivado de `entities`. |
| **Spec & MDD** | `compile-spec-markdown.ts` | `SPEC.md` compacto y compilado MDD compatible de 7 secciones (`§1`–`§7`) para lectura y compatibilidad de downstream. |
| **Infraestructura** | `compile-infra-files.ts` | `.env.example` y `docker-compose.yml`. |
| **AGENTS.md** | `compile-agents-md.ts` | `AGENTS.md` compacto (máx. 60 líneas) con reglas y punteros al MCP de The Forge. |
| **Bundle completo** | `compile-system-spec-bundle.ts` | `compileSystemSpecBundle` orquesta todos los compiladores sobre un `SystemSpecGraph`. |

---

## 4. Pipeline LangGraph de 4 nodos (`mdd-graph-v2`)

Implementado en `apps/api/src/modules/ai-analysis/graph/mdd-graph-v2.ts` (`createMddGraphV2`) con prompts compactos en `apps/api/src/modules/ai-analysis/prompts/v2/`:

1. **`clarifier`** (`clarifier-v2.md`): resuelve ambigüedades críticas antes de diseñar.
2. **`architect_structured`** (`architect-structured-v2.md`): genera el `SystemSpecGraph` vía Structured Outputs (Zod).
3. **`deterministic_compiler`**: ejecuta los compiladores deterministas (cero costo de tokens LLM) para producir `schema.prisma` o `schema.sql`, OpenAPI, Mermaid ER, `SPEC.md`, `AGENTS.md`, `.env.example` y MDD §1–§7.
4. **`domain_auditor`** (`domain-auditor-v2.md`): audita cobertura funcional, seguridad RBAC e invariantes sin reescribir manualmente los artefactos compilados.

### Robustez del arquitecto estructurado

- **Esquema en el prompt:** el mensaje del arquitecto incluye el JSON Schema compacto de `systemSpecGraphSchema` (`utils/zod-json-schema.util.ts`) y un ejemplo mínimo válido; las reparaciones reciben solo prompt, esquema, errores y JSON previo. Antes el modelo nunca veía el esquema y devolvía `projectName` ausente, `constraints` como strings y `stack.database`/`queue` como objetos, lo que cerraba ambos intentos con errores de validación zod (job «ciclado»).
- **Normalización previa a zod** (`utils/system-spec-normalize.util.ts`): inyecta `projectName` desde el proyecto, convierte `stack.*` objeto a string y `constraints` string a objeto (`PK` a `unique`+`required`+`primaryKey`, `FK` a `foreign_key`, `NOT NULL` a `required`). Las constraints en string se parten por `,`/`;` solo fuera de paréntesis y comillas; lo descartado se registra con `onDiscard`.
- **Presupuestos wall-clock por nodo** (`utils/mdd-llm-timeout.util.ts`): clarifier 150 s, arquitecto 300 s, auditor 180 s. Al agotarse el clarifier o el arquitecto se devuelve un `lastStepFailed` legible; el auditor se omite sin invalidar el MDD. `invokeLlmStructured` compite cada intento contra el presupuesto (`minAttemptBudgetMs`, `buildRepairMessages`) y el primer intento del arquitecto usa como máximo el 50 % para dejar margen a la reparación.
- **Topes de tokens y temperatura** (`createMddV2NodeLlms`): temperatura 0.2; salida máxima clarifier 4 096, arquitecto 65 536, auditor 16 384 (acotados por el perfil `langgraph`).

| Variable | Default | Efecto |
|----------|---------|--------|
| `LANGGRAPH_MDD_V2_CLARIFIER_BUDGET_MS` | `150000` | Presupuesto del clarifier v2. |
| `LANGGRAPH_MDD_V2_ARCHITECT_BUDGET_MS` | `300000` | Presupuesto del arquitecto v2 (intento, reparación e integridad referencial). |
| `LANGGRAPH_MDD_V2_AUDITOR_BUDGET_MS` | `180000` | Presupuesto del auditor v2. |
| `LANGGRAPH_SPEC_MIGRATION_LIFT_BUDGET_MS` | `240000` | Presupuesto de la llamada LLM del lift de migración V1 a V2. |

Un valor no numérico o ≤ 0 usa el default (no se validan en `env.schema.ts`).

### Persistencia del resultado v2

El `done` del pipeline v2 lleva un campo interno `v2Artifacts` (`systemSpecGraph`, `architectureGraph`, `specContent`). `systemSpecGraph`, `architectureGraph` y `specContent` ya no se escriben antes de decidir sobre el MDD: el persistidor los escribe con fence/lease tras persist `ok`/`unchanged` (nunca si el suelo anti-wipe o el lease bloquean) y el job los escribe tras su propio persist. `runMddPipelineStreamV2` emite `progress` al iniciar cada nodo.

En `apps/api/src/modules/ai-analysis/ai-analysis.service.ts`, `runMddPipelineStream`, `runMddManagerStream` y `runMddGenerationJob` enrutan automáticamente a `mdd-graph-v2` cuando `project.specEngineVersion === 'V2'`.

---

## 5. Semáforo y Drivers de Costo

- **Semáforo v2 (`packages/shared-types/src/semaphore/evaluate-system-spec.ts`):** `evaluateSystemSpecSemaphore`, `computeSystemSpecQuality` y `buildPlanningDocumentsFromSystemSpec` evalúan directamente sobre `SystemSpecGraph` e integran con `StageSemaphoreSyncService`.
- **Drivers de costo MXN (`packages/business-rules/src/cost-drivers.ts`):** `countCostDriversFromSystemSpec` calcula entidades, endpoints, pantallas e integraciones desde `SystemSpecGraph` e integra con `ProjectEstimationRecalcService`.

---

## 6. Migración V1 → V2 («lift asistido»)

Permite pasar un proyecto V1 existente (no LEGACY) al motor V2. Uso y errores: `GUIA-USO-V2.md`, sección 5.

- **Siembra desde PAG** (`packages/shared-types/src/system-spec/pag-to-seed-spec.ts`): `pagToSeedSpec` construye un `SystemSpecGraph` parcial desde el PAG de la etapa (lossless frente a `systemSpecGraphToPag`). Sin PAG válido la migración se bloquea (`PAG_MISSING`); nunca se degrada a un lift 100 % LLM.
- **Lift** (`ai-analysis/spec-migration/spec-migration.service.ts`): una llamada estructurada (`specLiftSchema`, prompt `prompts/v2/spec-lift-v2.md`, temperatura 0.2, una reparación, presupuesto `LANGGRAPH_SPEC_MIGRATION_LIFT_BUDGET_MS`) que solo completa `scope`, `screens`, `invariants`, `security`, `infra` y `technicalMetadata`.
- **Merge congelado** (`merge-locked-spec.ts`): `mergeLockedSpec` conserva de la semilla entidades, endpoints, services y stack; descarta cambios del LLM sobre esos campos (los parsea con su esquema zod antes de comparar) y referencias huérfanas, y los reporta como avisos.
- **Orquestación** (`apps/api/src/modules/projects/spec-engine-migration.service.ts`): job exclusivo en BullMQ; snapshot, lift por etapa, persistencia en una `$transaction` con CAS (`Project.specEngineVersion` y `Stage.updatedAt`), semáforo y estimación tras el commit.
- **Tablas** (migración `20261130120000_spec_engine_migration`, replicada de forma idempotente en `safe-schema-sync.sql`):
  - `SpecEngineMigration`: estado (`PENDING`, `RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED`, `ROLLED_BACK`), modo, fase, `jobId`, `heartbeatAt`, `error` saneado.
  - `SpecEngineMigrationStageSnapshot`: estado previo de cada etapa para el rollback.
- **Índice único parcial** `SpecEngineMigration_project_active_key` (un solo `PENDING`/`RUNNING` por proyecto): se crea en SQL crudo y **Prisma no lo modela**, por lo que `prisma db push --accept-data-loss` puede eliminarlo (posible drift). `docker/entrypoint-full.sh` lo reaplica tras el `db push`.
- **Candado y reaper:** `SpecEngineMigrationGuard` consulta la BD (no memoria) para bloquear escrituras; los eventos `failed`/`stalled` de la cola y un reaper por latido (`SPEC_ENGINE_MIGRATION_STALE_MINUTES`, default 15) liberan migraciones huérfanas.
- **Verificación en PostgreSQL real:** validada contra PostgreSQL 15 con el script automatizado `packages/database/scripts/verify-spec-engine-migration.sh` (`prisma migrate deploy` completo, idempotencia con `safe-schema-sync.sql`, prueba funcional del índice único parcial `23505` y prueba de `prisma db push`).
