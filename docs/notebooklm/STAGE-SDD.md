# Etapas (Stage) y SDD — modelo mental

**Propósito:** Una sola página con el mapa **Proyecto → Etapa → Constitución + coste → grafo Falkor**. Complementa [THEFORGE-INDEX.md](THEFORGE-INDEX.md) §7 y [MCP-ARQUITECTURA-THEFORGE.md](MCP-ARQUITECTURA-THEFORGE.md) §2 sin repetir Docker ni AriadneSpecs.

---

## 1. Por qué existe `Stage`

El **MDD** (Constitución SDD), el **semáforo** (`Status`: ROJO / AMARILLO / VERDE), **`precisionScore`** y la **estimación** (`Estimation`: horas, MXN, `teamStructure`) son entregables *constitucionales* que evolucionan por **fase de vida** (borrador MDD, impacto legacy, auditoría, etc.). Vivían en `Project` y pasaron a **`Stage`** (relación 1:N) para no monolitizar el proyecto: el resto de documentos (SPEC, Blueprint, API, Infra, …) siguen en `Project` como hoy.

---

## 2. Diagrama de datos (Prisma)

```mermaid
erDiagram
  Project ||--o{ Stage : has
  Project ||--o{ Session : has
  Stage ||--o| Estimation : has
  Project {
    string id PK
    string name
    enum projectType
    enum specEngineVersion "V1 | V2 (@default V1 en BD; V2 default en NEW/DESIGN_FIRST)"
    string relicProjectId "nullable"
    text blueprintContent "y otros entregables globales"
    json legacyFlowState "read-only fallback sin etapas"
  }
  Stage {
    string id PK
    string projectId FK
    int ordinal
    enum workflowStatus "DRAFT | ACTIVE | …"
    text mddContent
    json systemSpecGraph "grafo estructurado v2 (nullable)"
    json designSpec "spec Design-First (nullable)"
    json architectureGraph "PAG Design-First (nullable)"
    text brdContent
    json legacyChangeState "estado cambio por etapa"
    json deliverableSnapshot "congelado read-only"
    text changeSpecContent "delta etapa 2+"
    json handoffSnapshot
  }
  Estimation {
    string id PK
    string stageId FK "unique"
    float totalHours
    float totalMxn
    json teamStructure
  }
```

**Elección de etapa “en foco”:** la primera con `workflowStatus === ACTIVE` (menor `ordinal`); si ninguna, la de menor `ordinal`. Ver `pickPrimaryStage` en `apps/api/src/modules/projects/stage-helpers.ts`.

---

## 3. Entregables por etapa (`deliverableSnapshot`)

| Momento | Fuente snapshot | Campo `source` |
|---------|-----------------|----------------|
| Tras cascada `generate-deliverables` | Proyecto activo | `cascade` |
| Tras import/promote handoff | Proyecto tras handoff | `manual` |
| Al archivar / completar / superseded | Proyecto si faltaba | `manual` |
| Al activar etapa N (N>1) | Etapa anterior activa | `cascade` |

**Lectura:** `GET /projects/:id/stages/:stageId/deliverables` → `resolveStageDeliverables`. Etapas históricas (`readOnly: true`) sirven snapshot; etapa ACTIVE lee campos live de `Project`.

**Escritura:** Los generadores siguen persistiendo en `Project.*Content`; el snapshot congela una copia en hitos del ciclo de vida.

---

## 4. Gates brownfield (etapa 2+ legacy)

| Gate | Condición | API | Workshop |
|------|-----------|-----|----------|
| **Cambio descrito** | `legacyChangeState.description`, handoff importado, o `legacy/start` | `assertLegacyChangeGate` | Banner + disabled MDD |
| **Handoff integración** | Proyecto NEW enlazado + etapa 2+ sin `handoffImportedAt` | `LEGACY_INTEGRATION_HANDOFF_GATE=1` | Toggle strict + banner |

`legacyChangeState` es la **única escritura** de estado de cambio cuando existen etapas. `Project.legacyFlowState` queda como fallback de lectura (proyectos sin etapas) y para `codebaseDoc` AS-IS en etapa 1 hasta migración completa.

---

## 5. API REST y front

`GET /projects/:id` y `PATCH /projects/:id` **aplanan** sobre el objeto proyecto: `mddContent`, `status`, `precisionScore`, `estimation` — como si siguieran en `Project` — para no romper Workshop ni stores.

- **`PATCH`** opcional: `{ "stageId": "<uuid>" }` para escribir el MDD en otra etapa.
- **`PATCH /stages/:stageId`:** admite `workflowStatus` (COMPLETED, ARCHIVED, SUPERSEDED) → dispara snapshot si falta.
- Sin `stageId`: se usa la etapa en foco.

---

## 6. Grafo estructurado v2 (`systemSpecGraph`) vs FalkorDB SDD (legado)

- **The Forge v2 (`specEngineVersion === 'V2'`):** La fuente estructurada por etapa es **`Stage.systemSpecGraph`** (persistido en PostgreSQL y validado con `systemSpecGraphSchema`), compilado de forma determinista a `SPEC.md`, `schema.prisma`/`schema.sql`, OpenAPI y `AGENTS.md`, y consultado bajo demanda vía MCP (`get_entity_contract`, `get_endpoint_contract`, `get_task_context`).
- **Legado (`theforge-falkor-sdd`, obsoleto en `docker-compose.yml`):** Anteriormente existía una instancia FalkorDB local para ingesta documental SDD (`Stage` / `LegacyStage`, `HandoffItem`). Ese servicio ya no está activo en el stack por defecto. Detalle: [MCP-ARQUITECTURA-THEFORGE.md](MCP-ARQUITECTURA-THEFORGE.md).

---

## 7. Export spec-kit / OpenSpec / Handoff híbrido v2

- **Repo handoff híbrido:** `GET /projects/:id/export/repo-handoff?profile=minimal-executable|legacy-full`
  - **`minimal-executable` (defecto en `V2`):** `AGENTS.md` (≤ 60 líneas), `SPEC.md`, `schema.prisma` o `schema.sql`, `openapi.yaml`, `.env.example` / `docker-compose.yml` y `tasks`.
  - **`legacy-full` (defecto en `V1`):** bundle documental completo estilo v1.
- **Spec-kit:** `GET /projects/:id/export/sdd-bundle` — incluye `changeSpecContent` y `quickstart.md` derivado de criterios + delta.
- **OpenSpec parity:** `openspec/changes/{slug}/proposal.md`, `tasks.md`, micro-specs `openspec/handoff/NEW-LEG-xx.md`.
- **Ramas:** política `00N-{slug}` documentada en `IMPLEMENT.md` y `openspec/BRANCH-POLICY.md`.

---

## 8. Referencias rápidas

| Tema | Dónde |
|------|--------|
| Esquema Prisma actual | `packages/database/schema.prisma`, `packages/database/migrations/20261129120000_spec_engine_v2/` |
| Arquitectura v2 | [../v2/ARQUITECTURA-V2.md](../v2/ARQUITECTURA-V2.md) |
| Snapshot util | `stage-deliverable-snapshot.util.ts` |
| Integración handoff | `project-integration.service.ts` |
| Plan P1–P3 (histórico) | [../historia/v1/plans/PLAN-BROWNFIELD-P1-P2-P3.md](../historia/v1/plans/PLAN-BROWNFIELD-P1-P2-P3.md) |

---

*Mantener alineado con el código; si cambia el contrato API de aplanado, actualizar §5.*

---

*Corpus «The Forge - by Kreo» — actualizado 2026-11-29 (v2).*
