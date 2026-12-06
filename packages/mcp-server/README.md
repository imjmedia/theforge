# @theforge/mcp-server

Servidor MCP que expone la API REST de The Forge como herramientas (`stdio` o HTTP streamable con `--http`).

## JSDoc de herramientas

- **`src/mcp-tools.doc.ts`** — catálogo documentado: cada `name` MCP, verbo HTTP y agrupación.
- **`src/tools/*.tools.ts`** — definiciones JSON Schema y handlers por dominio (project, generation, analysis, …).
- **`src/tools/index.ts`** — `buildMcpTools()` / `buildMcpHandlers()` (dominios + project-group + project-stage).
- **`src/index.ts`** — bootstrap JSON-RPC, auth M2M y transporte HTTP/stdio (~250 L).

**Integración Ariadne:** `resolve_forge_project_for_ariadne` resuelve el proyecto Workshop; `create_stage_from_ariadne_change_pack` crea/importa etapa desde change pack v1. En 404/409 del resolve, JSON estructurado para modal en Ariadne.

**Integración NEW ↔ LEGACY:** `get_integration_status(projectId)` → `GET /projects/:id/integration` (handoff, traces, enlaces, warnings). `get_integration_traces(projectId)` → `GET /projects/:id/integration/traces` (matriz NEW-LEG ↔ LEG).

Variables típicas: `THEFORGE_API_URL`, `MCP_M2M_SECRET` (header del cliente en HTTP), `PORT` (modo HTTP, default **3000**).

**HTTP:** escucha en `0.0.0.0:$PORT`. `GET /health` → `{"ok":true}` sin auth.

**Autenticación por petición (sin estado compartido entre usuarios):** cada petición JSON-RPC HTTP trae su `MCP_M2M_SECRET` (o `Authorization: Bearer`). `index.ts` lo fija en un `AsyncLocalStorage` (`runWithMcpSecret`) y `mcpApiClient` toma de ahí el token en cada llamada; nunca hay un JWT global. Los tokens se cachean **por secret** (clave = sha256 del secret, TTL 55 min, máx. 500 entradas con evicción de la más antigua y limpieza de caducados), así que alternar usuarios no repite `POST /auth/mcp-login`, y logins simultáneos del mismo secret se comparten. Ante un `401` (token caducado o revocado por la API) se hace un único reintento con login fresco para ese secret; si vuelve a fallar, se propaga el error. Una tool invocada sin secret en el contexto falla con «Falta el secret MCP de la petición». En modo stdio (un solo usuario) el secret sale de la variable `MCP_M2M_SECRET`. Spec: `src/mcp-api-client.spec.ts`.

**Errores de login:** `mcp-login` responde 401 si el secret no existe, incluido el anterior tras rotarlo en la web. Un 429 (límite por IP o por secret, con `Retry-After`) no se reintenta: la tool falla con `MCP login failed: HTTP 429`. Solo un 401 de una llamada a la API dispara el login de refresco.

**Healthcheck (Docker / compose):** `http://theforge-mcp:3000/health` por DNS del servicio — **no** `127.0.0.1` (en Dokploy el loopback del panel es el host físico).

**Dokploy Advanced → Swarm health:** `curl -f http://localhost:3000/health` (corre **dentro** del task). No pongas `http://127.0.0.1:3000` como URL de monitor externo.

MCP JSON-RPC: `POST /` con header `MCP_M2M_SECRET`. Traefik: path `/mcp` → raíz del contenedor.

**Grupos de proyectos:** `list_project_groups`, `get_project_group`, `create_project_group`, `rename_project_group`, `delete_project_group`, `move_project_to_group`, `move_project_group_to_first` — mismas reglas que la API (`/project-groups` y `PATCH /projects/:id` con `groupId`). Listar/ver: cualquier usuario autenticado; crear/renombrar/eliminar/mover/reordenar: admin o super_admin; el grupo por defecto «Proyectos» no se puede renombrar ni eliminar.

**Fusión:** tool `merge_projects` → `POST /projects/merge` (2+ `sourceProjectIds`, preview, suite, benchmark, archivado).

**Gobernanza IA:** `generate_agent_governance` (persiste `agentGovernanceContent` o preview), `get_agent_governance_export` (scaffold reconciliado para ZIP). También expuesto en `get_project_deliverables` / `get_project_stages` → `agentGovernanceContent`.

**Spec-kit / implement:** `get_next_implementation_task(projectId)` → `GET /projects/:id/next-task` (SSOT `tasksJson` + fallback `tasksContent`, siguiente tarea abierta, `tasksSource`, `hasTasksJson`, `deliverableBundleVersion`). `get_tasks_json` usa `resolveTasksForConsume` (mismo SSOT). `get_project_deliverables` incluye bloque `tasksSsot`; `get_project_stages` expone `deliverableBundleVersion` por etapa.

Ejemplo de sesión implement coherente:

```json
{
  "documentLayout": "spec-kit-primary",
  "constitutionPath": ".specify/memory/constitution.md",
  "tasksPath": "specs/001-my-app/tasks.md",
  "governancePresent": true,
  "agentWorkflow": [
    "1. Read IMPLEMENT.md",
    "2. Read .specify/memory/constitution.md (MDD)",
    "3. Open specs/001-my-app/tasks.md for checklist"
  ]
}
```

Repo handoff reconciliado: `GET /projects/:id/export/repo-handoff` o CLI `scripts/theforge-export.mjs`.

**Implementación sin ZIP (Cursor global):** skill personal `~/.cursor/skills/implement-from-spec/` — detecta spec local (spec-kit, `docs/sdd/`, README) o usa MCP bajo demanda (`get_next_implementation_task`, `get_project_deliverables`) cuando hay `projectId`. No requiere que el repo haya nacido en Workshop.

**Legacy MDD:** `legacy_generate_mdd` devuelve ligera; usar `get_project` para el markdown. `?includeContent=true` vía arg MCP `includeContent`.

**Contratos v2, ediciones y migración (`src/tools/system-spec.tools.ts`):** `get_entity_contract`, `get_endpoint_contract` y `get_task_context` leen el `SystemSpecGraph` y aceptan parámetros opcionales `edition` y `mode` (`cumulative` | `delta`) para proyectar fail-closed con `projectSystemSpecForEdition` (un agente en `oss-core` no recibe entidades, campos ni endpoints de ediciones superiores); `propose_spec_delta` también acepta `edition`. `get_spec_engine_migration_preview { projectId }` (solo lectura) llama a `GET /projects/:id/spec-engine/migration-preview` y devuelve elegibilidad, bloqueos, avisos y estimación de tokens sin invocar LLM. Aplicar y revertir la migración V1 → V2 no se exponen por MCP. Spec: `system-spec.tools.spec.ts`.
