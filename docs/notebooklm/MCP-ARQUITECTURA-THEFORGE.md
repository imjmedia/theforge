# MCP: TheForge (externo) vs necesidades propias de TheForge

TheForge **no** implementa el mismo protocolo ni el mismo despliegue que el MCP de **TheForge**. Son capas distintas; mezclarlas en configuración o en documentación genera errores de despliegue y de expectativas.

## 1. MCP AriadneSpecs (código indexado) — **ajeno** al repo The Forge

- **Qué es:** Servidor **AriadneSpecs Oracle** (MCP), p. ej. JSON-RPC **Streamable HTTP** sobre `POST https://<host>/mcp`. Indexa el **código** del cliente en FalkorDB + ingest. Especificación: monorepo **Ariadne** — `docs/MCP_HTTPS.md` (contrato cliente HTTP), `docs/mcp_server_specs.md` (SPEC-MCP-001, herramientas, `projectId` proyecto vs `roots[].id`), `docs/MCP_AYUDA.md` (Cursor, `.ariadne-project`, troubleshooting).
- **Cómo lo usa The Forge:** La API Nest (`TheForgeService`) hace **HTTP POST** a `THEFORGE_MCP_URL` con JSON-RPC `tools/call`, headers `MCP-Protocol-Version: 2025-03-26`, `Accept: application/json, text/event-stream` (véase `MCP_HTTPS.md` §3). Herramientas típicas: `list_known_projects`, `get_modification_plan`, `ask_codebase`, `validate_before_edit`, `get_file_content`, `get_legacy_impact`, `semantic_search`, etc. El servidor es **stateless** (no depende de `initialize` entre llamadas). Detalle: [integracion-theforge/THEFORGE-COMO-INVOCA-THEFORGE-MCP.md](integracion-theforge/THEFORGE-COMO-INVOCA-THEFORGE-MCP.md).
- **Autenticación:** `MCP_AUTH_TOKEN` → `Authorization: Bearer`; o `MCP_X_M2M_TOKEN` → header `X-M2M-Token` (alternativa documentada en Ariadne).
- **Timeouts:** `THEFORGE_MCP_TIMEOUT_MS` (default **60000**) para herramientas MCP rápidas. **`ask_codebase`** usa `THEFORGE_MCP_ASK_CODEBASE_TIMEOUT_MS` si está definido; si no, la API aplica **900000** ms (15 min) solo a esa herramienta para alinear con ingest largo. En Ariadne: `MCP_ASK_CODEBASE_TIMEOUT_MS` en el proceso MCP / ingest.
- **Depuración:** `DEBUG_MCP=1` hace que la API registre cada petición JSON-RPC y la respuesta cruda del MCP (ver también `DEBUG_MCP_MAX_REQUEST_CHARS` / `DEBUG_MCP_MAX_RESPONSE_CHARS`). En Docker: variable en el servicio `theforge-api`.
- **Cursor / IDE:** El MCP que configures en `~/.cursor/mcp.json` apuntando a TheForge sirve al **editor**, no sustituye la variable `THEFORGE_MCP_URL` de la API en producción.
- **Crítica del evaluador en el chat** (`evaluatorCritique` en la respuesta del orquestador) viene del **pipeline TheForge** (evaluador opcional), no del endpoint TheForge: son canales independientes.

## 2. Grafo estructurado v2 (`systemSpecGraph`) vs FalkorDB SDD (legado)

- **The Forge v2 (`specEngineVersion === 'V2'`):** La fuente estructurada por etapa es **`Stage.systemSpecGraph`** en PostgreSQL (validado por `systemSpecGraphSchema`), consultable bajo demanda desde agentes de código mediante las herramientas *just-in-time* de `@theforge/mcp-server`.
- **FalkorDB SDD (legado / obsoleto):** Anteriormente existía un contenedor `theforge-falkor-sdd` en Docker para el grafo documental por etapa (`FALKORDB_SDD_URL`). Ese servicio ya no está activo en `docker-compose.yml` (se mantiene únicamente soporte de lectura/herramientas legado donde aplique).

## 3. MCP propio de The Forge (`@theforge/mcp-server`)

El monorepo incluye su **propio servidor MCP** en `packages/mcp-server` (`@theforge/mcp-server`), con transporte **stdio** y **HTTP** (`StreamableHTTPServerTransport`), autenticado por `MCP_M2M_SECRET` contra `THEFORGE_API_URL`.

- Expone operaciones de proyectos, etapas, entregables, orquestador, flujo legacy y **herramientas *just-in-time* v2** sobre `SystemSpecGraph` (`get_entity_contract`, `get_endpoint_contract`, `get_task_context`).
- **No** sustituye a AriadneSpecs (`THEFORGE_MCP_URL`) ni mezcla credenciales. Detalle completo: [THEFORGE-MCP-SERVER.md](THEFORGE-MCP-SERVER.md).

## 4. Resumen

| Capa              | Transporte      | Datos                    |
|------------------|-----------------|---------------------------|
| AriadneSpecs MCP (`THEFORGE_MCP_URL`) | HTTPS JSON-RPC (Streamable HTTP) | Código / grafo indexado (cliente: `TheForgeService`) |
| `Stage.systemSpecGraph` (v2) | PostgreSQL (Prisma) | Grafo tipado v2 por etapa |
| `@theforge/mcp-server` | STDIO / Streamable HTTP | Proyectos, entregables, legacy y contratos JIT v2 sobre la API Nest |
| FalkorDB SDD (legado) | Redis/FalkorDB | Obsoleto en `docker-compose.yml` |

Ver también: [THEFORGE-MCP.md](./THEFORGE-MCP.md), [THEFORGE-MCP-SERVER.md](./THEFORGE-MCP-SERVER.md), carpeta [integracion-theforge/](./integracion-theforge/README.md).

---

*Corpus «The Forge - by Kreo» — actualizado 2026-11-29 (v2).*
