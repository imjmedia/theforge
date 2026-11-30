# NotebookLM — corpus The Forge

Material **curado para cargar en NotebookLM** (o cualquier RAG): arquitectura vigente (**v2 y coexistencia v1**), SDD, Design-First, Legacy, MCP, despliegue y operación. **No sustituye al código**; enlaces a `apps/`, `packages/` y documentación v2 usan rutas relativas desde esta carpeta.

## Gestor de paquetes (pnpm)

El monorepo usa **pnpm 9** (`packageManager` en `package.json` raíz, `pnpm-workspace.yaml`, lockfile `pnpm-lock.yaml`). Comandos habituales **desde la raíz** del repo:

```bash
corepack enable
pnpm install
pnpm run dev              # API + Web (Turbo)
pnpm run dev:local        # Postgres (Colima/Docker) + dev
pnpm run dev:api
pnpm run dev:web
pnpm run db:generate
pnpm run db:push
pnpm run build
pnpm run test
pnpm run test:types
pnpm --filter @theforge/api run test:mcp-alignment
```

Docker multi-stage: `corepack enable` + `pnpm install --frozen-lockfile` + `pnpm exec turbo run build` (ver `apps/api/Dockerfile`, `apps/web/Dockerfile`). No uses `npm` ni `package-lock.json` en este repo.

## Orden sugerido al crear el cuaderno

1. **[../v2/README.md](../v2/README.md)** (y `ARQUITECTURA-V2.md`, `ENTREGABLES-Y-HANDOFF-V2.md`, `GUIA-USO-V2.md`) — arquitectura **The Forge v2**: `SystemSpecGraph`, compiladores deterministas (`schema.prisma` / `schema.sql`, OpenAPI, `SPEC.md`, `AGENTS.md`), pipeline de 4 nodos `mdd-graph-v2`, coexistencia `V1`/`V2`, entrega híbrida `minimal-executable` + MCP *just-in-time*.
2. **[THEFORGE-INDEX.md](THEFORGE-INDEX.md)** — visión global del monorepo, IA vía OpenRouter, semáforo, estimación MXN, Docker y Prisma.
3. **[DESIGN-FIRST.md](DESIGN-FIRST.md)** — modo `DESIGN_FIRST` (fases, API, flags, handoff; por defecto `SpecEngineVersion.V2`).
4. **[STAGE-SDD.md](STAGE-SDD.md)** — modelo `Project` → `Stage` (`systemSpecGraph`, `designSpec`, `architectureGraph`, `mddContent`) → `Estimation`.
5. **[ENTREGABLES-SDD-VALIDACION.md](ENTREGABLES-SDD-VALIDACION.md)** — MDD canónico §1–§7, oleadas v1/v2 y vistas comerciales bajo demanda.
6. **[LEGACY-FLOW-AS-IS-MDD.md](LEGACY-FLOW-AS-IS-MDD.md)**, **[LEGACY-EVIDENCE-CONTEXT.md](LEGACY-EVIDENCE-CONTEXT.md)** y **[LEGACY-NEW-INTEGRATION-GUIDE.md](LEGACY-NEW-INTEGRATION-GUIDE.md)** — flujo legacy (por defecto `V1`), evidencia-first e integración Legacy ↔ Nuevo.
7. **[CONVERGE-WEBHOOK-CI-GUIDE.md](CONVERGE-WEBHOOK-CI-GUIDE.md)** — converge brownfield desde CI.
8. **[MCP-ARQUITECTURA-THEFORGE.md](MCP-ARQUITECTURA-THEFORGE.md)** + **[integracion-theforge/](integracion-theforge/README.md)** + **[THEFORGE-MCP.md](THEFORGE-MCP.md)** — AriadneSpecs (código indexado externo) vs grafo interno.
9. **[THEFORGE-MCP-SERVER.md](THEFORGE-MCP-SERVER.md)** — servidor MCP propio del monorepo (`@theforge/mcp-server`), incluidas las herramientas *just-in-time* v2 (`get_entity_contract`, `get_endpoint_contract`, `get_task_context`).
10. **[DEPLOY-DOCKER-NETWORK-POOLS.md](DEPLOY-DOCKER-NETWORK-POOLS.md)** — pools de red Docker.

## Sincronización con NotebookLM

Cuaderno canónico: **«The Forge - by Kreo»**. Tras editar estos `.md`, volver a subir fuentes (texto) con títulos únicos tipo `docs/notebooklm/…` para no chocar con `README.md` duplicados entre raíz, `v2/` e `integracion-theforge/`. Borrar primero las fuentes obsoletas evita duplicados en el cuaderno.

## Fuera de este corpus

- **Documentación v2:** [../v2/README.md](../v2/README.md).
- **Documento rector de reingeniería (2026-11):** [../reingeniería/evaluacion-modelos-frontera-y-plan-reingenieria-2026-11.md](../reingeniería/evaluacion-modelos-frontera-y-plan-reingenieria-2026-11.md).
- **Archivo histórico (era v1):** [../historia/v1/README.md](../historia/v1/README.md).
- **Índice raíz de `docs/`:** [../README.md](../README.md).

---

*Corpus «The Forge - by Kreo» — actualizado 2026-11-29 para The Forge v2.*
