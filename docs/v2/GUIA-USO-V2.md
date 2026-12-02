# Guía de Uso — The Forge v2

## 1. Crear proyectos `V2` vs `V1`

- **Desde el Wizard (`CreateProjectWizardDialog.tsx`):**
  - Proyectos **Nuevo (`NEW`)** y **Design-First (`DESIGN_FIRST`)** seleccionan **`V2`** por defecto.
  - Proyectos **Legacy (`LEGACY`)** seleccionan **`V1`** por defecto.
  - Puedes cambiar manualmente el selector de versión de motor antes de crear el proyecto.
- **Desde API / MCP (`create_project`):**
  - Incluye `specEngineVersion: "V2"` (o `"V1"`). Si se omite, `resolveDefaultSpecEngineVersion(projectType)` aplica el valor por defecto según el tipo de proyecto.

---

## 2. Identificar la versión en la interfaz

- **Tiles de proyecto (`ProjectFolderTile.tsx`):** muestran el badge `v2` o `v1`.
- **Cabecera del Taller (`WorkshopHeaderBar.tsx` / `WorkshopView.tsx`):** muestra el badge `v2` o `v1` junto al proyecto activo.
- **Sidebar y pestañas (`DashboardSidebar.tsx`, `complexityTabs.ts`, `workshopDocNav.ts`):** muestran la cascada simplificada y vistas comerciales bajo demanda para proyectos `V2`, manteniendo las vistas completas para proyectos `V1`. Ver la tabla por motor en la sección 5.

---

## 3. Exportar al repositorio (`Llevar al repo`)

1. Abre **Llevar al repo** (`LlevarAlRepoWizardDialog.tsx`) en el taller.
2. Elige el perfil:
   - **`minimal-executable`** (recomendado en `V2`): incluye `AGENTS.md`, `SPEC.md`, `schema.prisma`/`schema.sql`, `openapi.yaml`, `.env.example` y `tasks`.
   - **`legacy-full`**: incluye la documentación completa estilo `V1`.
3. Configura el servidor MCP de The Forge en tu IDE/agente para consultar `get_entity_contract`, `get_endpoint_contract` y `get_task_context` bajo demanda durante la implementación.

---

## 4. Evaluación A/B (`mdd-eval`) y migración de base de datos

- **Migración Prisma (`20261129120000_spec_engine_v2`):**
  Al actualizar un entorno existente, aplica las migraciones de `@theforge/database` antes de iniciar API/Web. Todos los proyectos previos permanecen en `V1`.
- **Evaluación comparativa V1 vs V2:**
  El comando CLI de evaluación `mdd-eval` soporta `--engine=v1|v2|both` (`apps/api/src/modules/ai-analysis/eval/`) para comparar métricas de latencia, tokens, costo y calidad estructural entre ambos motores.

---

## 5. Migrar un proyecto V1 a V2

Un proyecto `V1` (`NEW` o `DESIGN_FIRST`) puede pasar al motor `V2` sin recrearlo. Los proyectos `LEGACY` **no son migrables** (422 `LEGACY`).

### Dónde se inicia

- **Configuración del proyecto → «Motor del proyecto» → «Migrar a V2»** (el botón solo aparece en proyectos V1 no LEGACY).
- Banner descartable «Migrar a V2» en el taller V1 (el descarte se recuerda por proyecto en `localStorage`).

### Modos

| Modo | Qué hace | Reversible |
|------|----------|------------|
| **«Migrar en sitio»** (`in-place`) | Toma un snapshot por etapa y migra el mismo proyecto. | Sí: «Volver a V1» (rollback). |
| **«Clonar como V2»** (`clone`) | Copia el proyecto (nombre `<nombre> (V2)`) y migra la copia; el original no se toca. La UI lo sugiere con integración o proyecto compartido. | No tiene rollback (422 `SPEC_ENGINE_ROLLBACK_MODE`): se elimina la copia. |

### Vista previa (sin LLM)

`GET /projects/:id/spec-engine/migration-preview` (también la tool MCP de solo lectura `get_spec_engine_migration_preview`) informa elegibilidad, bloqueos, avisos, qué documentos se conservan, ocultan o quedan obsoletos y una estimación de tokens. No invoca ningún modelo.

Bloqueos posibles: `ARCHIVED` (409), `LEGACY`, `ALREADY_V2`, `NO_MDD` (ninguna etapa con MDD) y `PAG_MISSING` (una etapa con MDD sin PAG/grafo de arquitectura; genera la arquitectura antes). Se migran todas las etapas con MDD o ninguna.

### Qué hace el lift asistido

1. **Siembra determinista** del `SystemSpecGraph` desde el PAG de la etapa (`pagToSeedSpec`), más los ADRs de la memoria episódica.
2. **Una sola llamada LLM acotada** que completa solo `scope`, `screens`, `invariants`, `security`, `infra` y `technicalMetadata`.
3. **Entidades, endpoints, services y stack quedan congelados**: lo que el modelo proponga sobre ellos se descarta (`mergeLockedSpec`) y las referencias huérfanas se eliminan y se reportan como avisos.
4. Validación con `validateSystemSpecGraph` y compilación de MDD §1–§7 y SPEC.md; un auditor de dominio informativo opcional agrega avisos.
5. La persistencia de todas las etapas ocurre en **una sola transacción**; después se recalculan semáforo y estimación (si fallan, queda un aviso).

Tras confirmar escribiendo el nombre del proyecto, el diálogo muestra el progreso por fase y permite cancelar entre fases.

### Snapshot, rollback y concurrencia

- **Snapshot por etapa** (contenidos, grafos, `shortTermContext`, semáforo, estimación). Se conservan las 3 últimas migraciones por proyecto; los snapshots de migraciones `FAILED`/`CANCELLED` se borran.
- **CAS (compare-and-set):** la persistencia exige que el proyecto siga en `V1` y que cada `Stage.updatedAt` no haya cambiado desde el snapshot. El rollback exige que `Stage.updatedAt` siga siendo el que dejó la migración; si hubo ediciones posteriores responde 409 `SPEC_ENGINE_ROLLBACK_EDITED_AFTER`, salvo `force: true` (la UI lo ofrece como «Volver a V1 y descartar las ediciones posteriores»).
- **Candado en BD:** mientras hay una migración `PENDING`/`RUNNING`, las escrituras de documentos y la generación responden 409 y el taller muestra un overlay de bloqueo. Solo puede haber una migración activa por proyecto (índice único parcial). Es una consulta a BD, por lo que cubre varias réplicas.
- **Migraciones huérfanas:** el job emite un latido cada minuto; una migración `RUNNING` sin latido durante más de `SPEC_ENGINE_MIGRATION_STALE_MINUTES` (por defecto 15) se libera sola al consultar la migración activa.

### Permisos

| Acción | Nivel |
|--------|-------|
| Vista previa, listar/consultar migraciones, compilados | `read` |
| Iniciar y cancelar migración | `spend` |
| Rollback («Volver a V1») | `manage` |

### Códigos de error frecuentes

| HTTP | `code` | Significado |
|------|--------|-------------|
| 409 | `SPEC_ENGINE_MIGRATION_ACTIVE` | Ya hay una migración en curso (la UI la retoma). |
| 409 | `ARCHIVED` | Proyecto archivado. |
| 422 | `LEGACY`, `ALREADY_V2`, `NO_MDD`, `PAG_MISSING` | Bloqueos de elegibilidad. |
| 422 | `SPEC_INVALID` | El grafo resultante no pasa la validación. |
| 409 | `SPEC_ENGINE_CAS_PROJECT` / `SPEC_ENGINE_CAS_STAGE` | El proyecto o una etapa cambió durante la migración. |
| 409 | `SPEC_ENGINE_SNAPSHOT_MISSING` | Falta el snapshot de una etapa. |
| 409 | `SPEC_ENGINE_MIGRATION_NOT_CANCELLABLE` | La migración ya está en post-proceso o terminó. |
| 409 | `SPEC_ENGINE_ROLLBACK_STATE` | Solo se revierte una migración `SUCCEEDED`. |
| 409 | `SPEC_ENGINE_ROLLBACK_IN_PROGRESS` | Ya hay un rollback encolado o activo. |
| 409 | `SPEC_ENGINE_ROLLBACK_EDITED_AFTER` | Hubo ediciones posteriores (usa `force`). |
| 422 | `SPEC_ENGINE_ROLLBACK_MODE` | Una migración `clone` no se revierte. |

### Limitaciones conocidas

- El candado de migración no cubre todos los endpoints de escritura: solo PATCH de proyecto y etapa, restauración de snapshots, generate-deliverables(-delta), repair-sdd-gaps y los streams/jobs MDD.
- En modo `clone`, si el job falla después de crear la copia, la copia no se elimina automáticamente (solo se limpia si falla el arranque).
- La migración SQL `20261130120000_spec_engine_migration` no se ha verificado contra un Postgres real.

---

## 6. Pestañas del taller por motor

Fuente: `getVisibleWorkshopTabs` en `apps/web/src/utils/complexityTabs.ts` y rótulos en `workshopDocNav.ts`.

| Aspecto | V1 | V2 `NEW` | V2 `DESIGN_FIRST` |
|---------|----|----------|-------------------|
| Arquitectura, Flujos, Blueprint, Historias de usuario | Según complejidad | Ocultas | Ocultas |
| Casos de uso | Según complejidad | «Casos y H.U.» (vista unificada), solo HIGH | Igual que `NEW` |
| MDD | Según complejidad | «MDD (compilado)», solo HIGH | Oculto |
| Spec | «Spec» | «SPEC.md» | «SPEC.md» |
| API / Contratos | «API», según complejidad (oculta en LOW) | «Contratos», todas las complejidades | Igual que `NEW` |
| Infra | Según complejidad | «Infra (compilada)», solo HIGH | Igual que `NEW` |
| Gobernanza de agentes | «Gobernanza IA» | «AGENTS.md», todas las complejidades | Igual que `NEW` |
| Pantallas de diseño (`design-*`) | No | No | Sí |
| Panel de reemplazo si el activo queda oculto (`resolveFallbackPanel`) | `spec` (en MEDIUM LEGACY, `mdd`) | `spec` | `design-screens` |

En V2 los paneles **Contratos** (`openapi.yaml` + `schema.prisma`/`schema.sql`), **Infra (compilada)** (`.env.example` + `docker-compose.yml`) y **AGENTS.md** son de **solo lectura**: muestran el documento compilado (`GET /projects/:id/spec-engine/compiled`) con copiar/descargar y el aviso «Documento compilado, solo lectura». SPEC.md y MDD (compilado) usan sus paneles habituales con rótulos V2 (no figuran en `V2_COMPILED_READONLY_PANELS`, que cubre únicamente los tres paneles anteriores).

LEGACY y V1 conservan el comportamiento previo.

---

## 7. Migración automática V1 → V2 desde la UI (uno a uno o en bloque)

Desde el **Panel de proyectos** (`DashboardPanelHeader`), cuando existan proyectos `V1` migrables aparece el botón **«Migrar a V2 (N)»**, que abre el modal `BulkMigrateEngineDialog`:

1. Al abrirse ejecuta automáticamente una vista previa (`POST /projects/spec-engine/migrate-bulk` con `dryRun: true`) sin invocar LLM.
2. Muestra la lista de **proyectos elegibles** con checkboxes (puedes elegir **1 proyecto**, varios o **todos**) y el modo automático que aplicará a cada uno:
   - **Cambio directo · 0 tok:** proyectos incompletos sin MDD (solo DBGA, Benchmark y/o BRD) pasan directamente a `V2` conservando todos sus documentos.
   - **Auto-genera grafo:** proyectos con MDD pero sin grafo (`PAG`) sintetizan automáticamente `SystemSpecGraph` y su `PAG` derivado desde el MDD/BRD durante la migración.
   - **Lift asistido:** proyectos con MDD + PAG ejecutan el lift acotado estándar.
   Solo se omiten proyectos `LEGACY`, archivados, ya en `V2` o con una migración activa.
3. Permite elegir el modo (**`in-place`** con rollback automático o **`clone`** sin tocar el original).
4. Al confirmar, encola cada proyecto seleccionado de forma aislada y muestra una **barra de progreso y estado en vivo por proyecto**, refrescando el panel automáticamente al concluir.
