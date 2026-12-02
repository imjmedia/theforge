# Entregables, Vistas Comerciales y Handoff Híbrido v2

## 1. Oleadas de entregables v2 (`DELIVERABLE_WAVES_V2_BY_COMPLEXITY`)

Definidas en `packages/shared-types/src/deliverables-matrix.ts`, las oleadas `V2` reducen la cascada de 11+ artefactos redundantes de `V1` a **5 entregables técnicos núcleo** (derivados de `SystemSpecGraph` o generados sobre él) más vistas comerciales opcionales bajo demanda:

- **Núcleo técnico v2:**
  1. `SPEC.md` (especificación ejecutable compacta + MDD §1–§7 compatible).
  2. Contrato de datos (`schema.prisma` o `schema.sql`, según ORM del proyecto).
  3. Contrato API (`openapi.yaml` + matriz RBAC/seguridad).
  4. `tasks.md` / backlog estructurado (`tasksJson`).
  5. `AGENTS.md` + guía de consumo (`docs/THEFORGE-DOC-CONSUMPTION-GUIDE.md`).

---

## 2. Vistas comerciales y humanas bajo demanda (`V2_COMMERCIAL_HUMAN_VIEWS`)

Para clientes no técnicos, ventas o validación de negocio, The Forge v2 ofrece 4 vistas generables bajo demanda sin contaminar el contexto del agente de código:

| Vista | Descripción |
|-------|-------------|
| `brd` | Business Requirements Document orientado a negocio y objetivos. |
| `use_cases_user_stories` | **Vista comercial unificada**: fusiona Casos de Uso y Historias de Usuario (`compileUnifiedUseCasesAndStoriesMarkdown`) en un único documento legible con trazabilidad. |
| `ux_ui_guide` | Guía UX/UI y flujos de pantalla para diseño y frontend. |
| `aem` | Architecture & Engineering Manual (opcional bajo demanda). |

En la UI, `complexityTabs.ts`, `workshopDocNav.ts`, `DashboardSidebar.tsx` y `WorkshopView.tsx` filtran pestañas y navegación según `specEngineVersion`.

---

## 3. Handoff híbrido al repositorio (`minimal-executable` vs `legacy-full`)

Endpoint: `GET /projects/:id/export/repo-handoff?profile=minimal-executable|legacy-full` (implementado en `packages/shared-types/src/minimal-handoff.util.ts` y `apps/api/src/modules/projects/`).

- **`minimal-executable` (defecto en `V2`):**
  Exporta únicamente lo necesario para arrancar e implementar sin saturar la ventana de contexto del agente:
  - `AGENTS.md` (≤ 60 líneas)
  - `SPEC.md`
  - `schema.prisma` o `schema.sql`
  - `openapi.yaml`
  - `.env.example` / `docker-compose.yml` (si aplica)
  - `tasks.md` / `tasks.json`
- **`legacy-full` (defecto en `V1`, disponible como opción):**
  Exporta el paquete documental completo de `V1`.

El asistente `LlevarAlRepoWizardDialog.tsx` permite seleccionar el perfil directamente desde la UI.

---

## 4. Herramientas MCP *just-in-time* (`packages/mcp-server/src/tools/system-spec.tools.ts`)

Para evitar que los agentes de código carguen megabytes de Markdown al contexto, el servidor MCP de The Forge expone 3 herramientas *just-in-time* sobre el `SystemSpecGraph` del proyecto:

| Herramienta MCP | Propósito |
|-----------------|-----------|
| `get_entity_contract` | Devuelve el contrato exacto de una entidad específica (campos, tipos, relaciones, restricciones). |
| `get_endpoint_contract` | Devuelve el contrato de un endpoint específico (método, ruta, auth/RBAC, request, response, errores). |
| `get_task_context` | Devuelve únicamente las entidades, endpoints, pantallas e invariantes relevantes para una tarea (`taskId`), más `verificationCommands` ejecutables derivados del stack y los contratos. |
| `propose_spec_delta` | Feedback bidireccional v2 (Agent-to-Spec): propone un delta estructurado o reporta una inconsistencia contra `SystemSpecGraph` en la cola HITL (`DocumentationGap`) para aprobación humana en Workshop antes de mutar el spec. |
| `get_spec_engine_migration_preview` | Solo lectura: vista previa de la migración V1 → V2 de un proyecto (`projectId`; llama a `GET /projects/:id/spec-engine/migration-preview`). No invoca LLM; aplicar y revertir la migración no se exponen por MCP. |

---

## 5. Pestañas compiladas y endpoint `GET /projects/:id/spec-engine/compiled`

En proyectos V2 no LEGACY, los paneles **Contratos**, **Infra (compilada)** y **AGENTS.md** del taller muestran documentos compilados de solo lectura (con copiar/descargar) en lugar de texto editable.

- **Endpoint:** `GET /projects/:id/spec-engine/compiled` (`read`, sin LLM). Compila con `compileSystemSpecBundle` el `systemSpecGraph` de la etapa primaria y responde `engine: "V2"`, `hash` (sha256 determinista), `openapi`, `dataContract` (`schema.prisma` o `schema.sql`, o `null`), `agentsMd`, `infra { envExample, dockerCompose }`, `specMd` y `mddMd`.
- **Errores:** 404 si no hay proyecto o etapa; 422 `NOT_V2` (proyecto V1); 422 `NO_SYSTEM_SPEC_GRAPH` (etapa sin grafo válido).
- **Paneles:** Contratos = `openapi.yaml` + contrato de datos; Infra = `.env.example` + `docker-compose.yml`; AGENTS.md = `agentsMd`. Implementación: `useCompiledSpec`, `V2CompiledDocPanel` y `compiledSpecDocs.ts`.
- **Saneamiento de infra:** `compile-infra-files.ts` sanea nombre e imagen de servicio, claves de env y descripciones/valores (una sola línea) para que un salto de línea no inyecte claves YAML ni variables; el esquema zod de `infra` valida esos campos con regex.
