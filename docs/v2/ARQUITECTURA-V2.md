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

En `apps/api/src/modules/ai-analysis/ai-analysis.service.ts`, `runMddPipelineStream`, `runMddManagerStream` y `runMddGenerationJob` enrutan automáticamente a `mdd-graph-v2` cuando `project.specEngineVersion === 'V2'`.

---

## 5. Semáforo y Drivers de Costo

- **Semáforo v2 (`packages/shared-types/src/semaphore/evaluate-system-spec.ts`):** `evaluateSystemSpecSemaphore`, `computeSystemSpecQuality` y `buildPlanningDocumentsFromSystemSpec` evalúan directamente sobre `SystemSpecGraph` e integran con `StageSemaphoreSyncService`.
- **Drivers de costo MXN (`packages/business-rules/src/cost-drivers.ts`):** `countCostDriversFromSystemSpec` calcula entidades, endpoints, pantallas e integraciones desde `SystemSpecGraph` e integra con `ProjectEstimationRecalcService`.
