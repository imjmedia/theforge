# Documentación de The Forge

Índice central de la documentación técnica, operativa y de arquitectura de **The Forge** (actualizado para **The Forge v2**).

## The Forge v2 (Documentación Principal)

| Documento | Descripción |
|-----------|-------------|
| [Suite v2 — Índice](v2/README.md) | Punto de entrada de la arquitectura v2 (`SystemSpecGraph`, coexistencia `V1`/`V2`, entrega híbrida). |
| [Arquitectura v2](v2/ARQUITECTURA-V2.md) | Coexistencia `SpecEngineVersion`, `SystemSpecGraph`, compiladores deterministas (`Prisma` / `SQL DDL`, OpenAPI, Mermaid ER, `SPEC.md`, `AGENTS.md`), grafo `mdd-graph-v2`, semáforo y drivers MXN. |
| [Entregables y Handoff v2](v2/ENTREGABLES-Y-HANDOFF-V2.md) | Oleadas v2, vistas comerciales bajo demanda (`BRD`, `Casos de Uso + Historias de Usuario`, `Guía UX/UI`, `AEM`), perfil `minimal-executable` y MCP *just-in-time*. |
| [Guía de Uso v2](v2/GUIA-USO-V2.md) | Creación de proyectos `V2`/`V1`, navegación en Workshop/Sidebar, exportación al repo y evaluación A/B (`mdd-eval`). |
| [Plan de Reingeniería y Evaluación 2026-11](reingenier%C3%ADa/evaluacion-modelos-frontera-y-plan-reingenieria-2026-11.md) | Documento rector de evaluación de modelos frontera, auditoría forense y decisiones aprobadas (D1–D5). |

---

## Guías de Consumo, MCP y Flujos Vigentes

| Documento | Descripción |
|-----------|-------------|
| [Guía de consumo en el repo](THEFORGE-DOC-CONSUMPTION-GUIDE.md) | Cómo los agentes de código deben leer los entregables exportados (v2 híbrido y v1 legacy). *(Leído en runtime por la API).* |
| [MCP Gráfico (UI)](MCP_GRAFICO.md) | Conexión a design systems externos para enriquecer pantallas y componentes UI. |
| [Modelos por Proveedor IA](MODELOS-PROVEEDOR-IA.md) | Configuración de modelos por fase en Ajustes → Proveedores de IA. |
| [NotebookLM / Guías SDD y Legacy](notebooklm/README.md) | Guías de taller (`STAGE-SDD.md`, `ENTREGABLES-SDD-VALIDACION.md`, `DESIGN-FIRST.md`, `LEGACY-*`, `THEFORGE-MCP*`, `integracion-theforge/`). |
| [Contrato de hidratación Ariadne → Tasks](contracts/theforge-tasks-hydration-from-ariadne-v1.md) | Contrato de hidratación de `tasks` desde el parity pack de Ariadne. |

---

## Arquitectura, Plugins, Operación y Seguridad

| Área | Documentos |
|------|------------|
| **ADRs** | [0001](adr/0001-autorizacion-por-proyecto.md) · [0002](adr/0002-reparacion-mermaid-solo-si-el-parser-rechaza.md) · [0003](adr/0003-lease-por-hilo-falla-cerrado.md) · [0004](adr/0004-fencing-token-escrituras-mdd.md) · [0005](adr/0005-mdd-compilado-desde-pantallas.md) · [0006](adr/0006-architecture-graph-separado.md) · [0007](adr/0007-nucleo-unico-semaforo-mdd.md) |
| **Plugins y Licencias** | [PLUGINS.md](PLUGINS.md) · [ARCHITECTURE_PLUGINS.md](ARCHITECTURE_PLUGINS.md) · [PLUGINS-PACKAGING.md](PLUGINS-PACKAGING.md) · [PLUGINS_PROVISIONING_DBGA.md](PLUGINS_PROVISIONING_DBGA.md) · [LICENSE_PORTAL_SPEC.md](LICENSE_PORTAL_SPEC.md) |
| **Despliegue y Operación** | [DEPLOY-COOLIFY.md](DEPLOY-COOLIFY.md) · [DOKPLOY-MIGRACION-CONFIG-SISTEMA.md](DOKPLOY-MIGRACION-CONFIG-SISTEMA.md) · [DEPLOY-DOCKER-NETWORK-POOLS.md](notebooklm/DEPLOY-DOCKER-NETWORK-POOLS.md) · [CONVERGE-WEBHOOK-CI-GUIDE.md](notebooklm/CONVERGE-WEBHOOK-CI-GUIDE.md) |
| **Auditorías y Handoffs (2026-11)** | [handoffs/](handoffs/) · [seguridad/](seguridad/) · [JSDOC.md](JSDOC.md) |

---

## Archivo Histórico (Era v1)

Toda la documentación obsoleta, planes ya ejecutados, RFCs superados y notas de exploración de **The Forge v1** fueron movidos a [`historia/v1/`](historia/v1/README.md).
