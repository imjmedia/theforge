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
- **Sidebar y pestañas (`DashboardSidebar.tsx`, `complexityTabs.ts`, `workshopDocNav.ts`):** muestran la cascada simplificada y vistas comerciales bajo demanda para proyectos `V2`, manteniendo las vistas completas para proyectos `V1`.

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
