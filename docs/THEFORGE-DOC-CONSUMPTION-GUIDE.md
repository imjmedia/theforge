# TheForge Document Consumption Guide

> **SSOT en handoff:** En The Forge **v2**, el formato estándar de exportación es **`minimal-executable` — Híbrido (Repo Autocontenido + MCP)**: el repositorio incluye los artefactos ejecutables mínimos para trabajar de inmediato sin sobrecarga de tokens, más `.theforge-project.json` para consultar contexto extendido *just-in-time* vía `@theforge/mcp-server`. Ante cualquier conflicto entre resúmenes y contratos ejecutables o la constitución, prevalece la jerarquía definida en este documento.

---

## Layout v2 (`minimal-executable`) — Híbrido (Repo Autocontenido + MCP)

Estructura estándar para proyectos nuevos exportados por The Forge v2:

| Archivo / Ruta | Rol | Contenido y Uso |
|----------------|-----|-----------------|
| **`AGENTS.md`** | Reglas operativas | ≤ 60 líneas con reglas duras del proyecto, restricciones críticas y comandos de build/test/lint. **Léelo primero en cada sesión.** |
| **`SPEC.md`** | Constitución del proyecto | Alcance **IN / OUT**, invariantes de negocio, modelo de roles y permisos (**RBAC**), y criterios globales de aceptación. |
| **`contracts/schema.prisma`** o **`contracts/schema.sql`** | Modelo de datos ejecutable | Esquema de base de datos (entidades, tipos, relaciones, índices y constraints) según el ORM o motor definido en el stack. |
| **`contracts/openapi.yaml`** | Contratos de API | Especificación **OpenAPI 3.1** vinculante con rutas, métodos HTTP, esquemas de request/response y códigos de error. |
| **`design/pantallas.md`** | Especificación de UI *(si hay UI)* | Vistas, rutas, componentes autorizados, props/binding hacia `contracts/openapi.yaml` y comportamiento responsive. |
| **`TASKS.md`** / **`tasks.json`** | Plan de ejecución | Checklist priorizado (y formato estructurado para agentes) de implementación. Ver [TASKS-ROL-EN-SDD.md](./TASKS-ROL-EN-SDD.md). |
| **`.theforge-project.json`** | Enlace MCP *just-in-time* | Identificador y configuración para consultar documentación extendida, secciones completas del MDD o decisiones arquitectónicas bajo demanda mediante **`@theforge/mcp-server`**. |

### Cómo opera el modelo Híbrido (Repo Autocontenido + MCP)

1. **Repo Autocontenido:** `AGENTS.md`, `SPEC.md`, `contracts/*`, `design/pantallas.md` y `TASKS.md` / `tasks.json` contienen todo lo necesario para implementar el MVP sin depender de lectura masiva de prosa.
2. **Consumo *just-in-time* vía MCP:** Cuando una tarea requiera detalle profundo de negocio, edge cases históricos o contexto adicional que no está en los contratos resumidos, usa **`@theforge/mcp-server`** (enlazado por `.theforge-project.json`) para recuperar únicamente la sección necesaria.

---

## Estructura Legacy (v1) — `spec-kit` + `docs/sdd/`

> [!NOTE]
> Los proyectos generados con **The Forge v1** utilizan el layout **`spec-kit`** con espejo en **`docs/sdd/`** (o documentos sueltos en `docs/sdd/<proyecto>/`). Se mantiene esta referencia únicamente para mantener compatibilidad con repositorios legacy.

### Layout `spec-kit` + espejo `docs/sdd/` (Legacy v1)

| Primario (`spec-kit` - v1) | Espejo (`docs/sdd/` - v1) |
|----------------------------|---------------------------|
| `.specify/memory/constitution.md` | `docs/sdd/mdd.md` |
| `specs/NNN-slug/spec.md` | `docs/sdd/spec.md` |
| `specs/NNN-slug/plan.md` | `docs/sdd/blueprint.md` |
| `specs/NNN-slug/tasks.md` | `docs/sdd/tasks.md` |
| `specs/NNN-slug/pantallas.md` | `docs/sdd/pantallas.md` |

En proyectos v1, revisa **`IMPLEMENT.md`** y **`PROMPT-INICIAL.md`** (si existen) antes de codificar.

### Documentos sueltos en `docs/sdd/<proyecto>/` (Legacy v1)

| Archivo | Qué Contiene | Cómo Usarlo |
|---------|--------------|-------------|
| **`mdd.md`** | Master Design Document — la **constitución** del proyecto. Define contexto, arquitectura/stack, modelo de datos, contratos de API, lógica, seguridad e infraestructura | **Léelo primero.** Es la fuente de verdad cuando no existe `SPEC.md` + `contracts/*` de v2 |
| **`spec.md`** | Especificación funcional — requisitos, user stories, criterios de aceptación | Guía para saber qué features implementar y bajo qué condiciones se consideran completas |
| **`blueprint.md`** | Blueprint de implementación — estructura del monorepo, UI component mapping (§8), pipeline CI/CD, convenciones de código, pruebas | **Crítico para UI en v1.** El §8 mapea qué componente visual debe usarse para cada tipo de entidad |
| **`api-contracts.md`** | Contratos REST — endpoints, métodos, DTOs de request/response, códigos de error | Implementa los endpoints **exactamente** como se especifica aquí. Los DTOs deben coincidir |
| **`logic-flows.md`** | Diagramas de flujo de lógica de negocio — auth, pagos, pipelines asíncronos, expiración | Guía para implementar servicios complejos con múltiples pasos y condiciones |
| **`infra.md`** | Infraestructura — Docker, dominios, redes, almacenamiento de objetos, backups | Configura el despliegue y la infraestructura según lo especificado |
| **`tasks.md`** | Lista de tareas priorizadas — desglose de implementación paso a paso | Úsalo como checklist, contrastando siempre contra `mdd.md` y `blueprint.md`. Ver [TASKS-ROL-EN-SDD.md](./TASKS-ROL-EN-SDD.md) |
| **`design-system.md`** | Guía de diseño — paleta, tipografía, espaciado, componentes UI autorizados (`colorSource: system-default` cuando no hay marca) | Tokens primitivos + semánticos; mismo DS en producto y admin |
| **`pantallas.md`** | Pantallas / UI Screens Spec — vistas, rutas, componentes, columnas Layout + Responsive | **Distinto de `design-system.md`.** Gana sobre Blueprint §8; import UI solo vía `packages/ui` (`@scope/ui`) |
| **`aem.md`** | Análisis y Estrategia de Mercado (opcional) — contexto de negocio | Contexto para entender el "por qué" del producto |
| **`phase0-deep-research.md`** | Investigación profunda — benchmark, análisis de competencia | Contexto adicional, no vinculante para implementación |
| **`benchmark.md`** | Benchmark contra competidores | Referencia, no vinculante |

---

## 🧠 Reglas de Consumo de Documentos

### Regla 1: El MDD es la Constitución

Todo lo que implementes debe ser **consistente** con el MDD (y en v2 con `SPEC.md` + `contracts/*`, que materializan su núcleo ejecutable). Si hay conflicto entre documentos narrativos, el **MDD tiene prioridad**:

```
MDD §1 → Contexto y alcance
MDD §2 → Arquitectura y Stack (framework, librerías, versiones)
MDD §3 → Modelo de Datos (entidades, atributos, relaciones, constraints)
MDD §4 → Contratos de API (endpoints, payloads, códigos)
MDD §5 → Lógica y Edge Cases (reglas de negocio, cálculos, validaciones, límites)
MDD §6 → Seguridad (autenticación, RBAC, rate limiting)
MDD §7 → Infraestructura (Docker, variables de entorno, CI/CD)
```

### Regla 2: `design/pantallas.md` (o `pantallas.md` v1) vs Blueprint §8

**Si existe `design/pantallas.md` (v2) o `pantallas.md` (v1), gana sobre heurísticas de Blueprint §8.** En ausencia de especificación de pantallas en proyectos v1, sigue Blueprint §8 y `design-system.md`. Multi-superficie: `AppShell` (producto) y `AdminShell` (admin) comparten DS; responsive mobile-first (`sm`–`xl`) en pantallas y tareas de frontend.

| Tipo de Entidad | Componente a Usar | Ejemplo |
|-----------------|-------------------|---------|
| **Workflow / State machine** (tiene `status` con transiciones) | `KanbanBoard` o `KanbanTaskBoard` | `orders`, `export_jobs`, `user_sessions` |
| **Catálogo / Registry** (CRUD plano, sin estado transicional) | `DataTable` | `products`, `categories`, `plans` |
| **User / Persona** (listado con búsqueda y acciones) | `UserTable` | `tenants`, `org_admins`, `users` |
| **Configuración** (pocos campos, tipo formulario) | `PropertyGrid` | `theme_settings`, `feature_flags`, `integration_config` |
| **Auditoría / Logs** (solo lectura, paginado) | `AuditList` o `ChatTimeline` | `security_events`, `export_jobs` history |
| **Dashboard / KPI** (métricas, resúmenes) | `DashboardKPI` o `StatsCard` | `usage_metrics`, `admin_dashboard` |

**Si no encuentras el componente específico del design system, usa el genérico de `@acme/ui`** (`Button`, `Card`, `DataTable`, `EmptyState`, `LoadingSpinner`, `PageHeader`, `Badge`, `Input`, `Label`, `AppShell`).

### Regla 2b: Pantallas (`design/pantallas.md` / `pantallas.md`)

Cuando el proyecto incluye **`design/pantallas.md`** (v2) o **`pantallas.md`** (v1: `specs/NNN-slug/pantallas.md` / `docs/sdd/pantallas.md`):

1. **Una sección del doc = una vista** — no mezcles flujos.
2. Usa **solo** los componentes de la tabla (con paquete/versión indicados).
3. Cablea **Props / Binding** a los endpoints de `contracts/openapi.yaml` (v2) o `api-contracts.md` (v1).
4. Si **`pantallas.md` contradice Blueprint §8**, gana **`pantallas.md`**.
5. Sin `pantallas.md` (solo v1), sigue Regla 2 (Blueprint §8) y `design-system.md`.

### Regla 3: Mobile Responsive es Obligatorio

- Toda `DataTable` debe transformarse en **`MobileStackView`** por debajo de **768px**
- Toda pantalla debe ser mobile-first. No hay "desktop first" con afterthought mobile
- Los formularios deben ser full-width en mobile (`<768px`)

### Regla 4: Cada Pantalla CRUD Debe Tener 4 Operaciones

| Operación | Backend | Frontend |
|-----------|---------|----------|
| **Create** | `POST /api/...` | Formulario de creación |
| **Read/List** | `GET /api/...` (+ paginación y filtros) | `DataTable` + `EmptyState` cuando no hay datos + `LoadingSpinner` mientras carga |
| **Update** | `PUT /api/.../:id` (o `PATCH` según contrato) | Formulario de edición (precargado) |
| **Delete / Deactivate** | `DELETE /api/.../:id` (soft-delete si aplica) | Botón con confirmación |

**Excepción:** Entidades de solo lectura (logs, auditoría) pueden omitir Create/Update/Delete.

### Regla 5: Los Contratos de API Son Vinculantes

- Los endpoints deben implementarse **exactamente** con los métodos, paths y códigos HTTP especificados en `contracts/openapi.yaml` (v2) o `api-contracts.md` / `MDD §4` (v1)
- Los DTOs de request/response deben coincidir con el esquema definido (OpenAPI / Zod / class-validator)
- Si el contrato dice `POST /api/admin/tenants`, no implementes `POST /api/tenants`

### Regla 6: Seguridad MVP (`SPEC.md` / `MDD §6`)

- **Authentication:** Usa JWT + guards (o el mecanismo definido en `SPEC.md` / `MDD §6`). Implementa login, refresh y logout exactamente como se especifica
- **Authorization:** Usa role-based guards (`@Roles('admin')` o equivalente). Cada endpoint debe validar que el usuario tiene el rol y ownership correctos
- **Rate limiting:** Implementa `@nestjs/throttler` (o equivalente del stack) en endpoints de autenticación, webhooks y operaciones costosas como `export_jobs`
- **Input validation:** Todos los DTOs deben validar entrada (Zod, class-validator, etc.) y rechazar datos inválidos con `400`
- **CORS:** Restringir a los orígenes configurados en `.env`
- **CSRF:** `SameSite=Strict` (o la política especificada) en cookies de sesión
- Si la especificación incluye **CSP headers**, `X-Content-Type-Options` o `X-Frame-Options`, impleméntalos como middleware global

### Regla 7: Estados de UI Obligatorios

Toda pantalla que cargue datos debe manejar estos estados:

```
┌──────────┐    ┌──────────┐    ┌──────────┐
│ Loading  │ →  │  Data    │ →  │  Empty   │
│ (spinner)│    │ (table)  │    │ (state)  │
└──────────┘    └──────────┘    └──────────┘
                     ↓
               ┌──────────┐
               │  Error   │
               │ (message)│
               └──────────┘
```

### Regla 8: Retry & Backoff para Operaciones Asíncronas

Si la especificación (`SPEC.md`, `MDD §5` o `logic-flows.md`) define retry/backoff (llamadas a IA, `export_jobs`, uploads, webhooks), implementa **exactamente** esos valores:

| Operación | Retries | Backoff | Timeout |
|-----------|---------|---------|---------|
| Según especificación | Según especificación | Según especificación | Según especificación |

No uses defaults arbitrarios — respeta lo que dice el documento.

### Regla 9: No Inventes Lo Que No Está en los Docs

- No agregues campos extra a las entidades (`contracts/schema.*` / `MDD §3`)
- No crees endpoints adicionales no especificados (`contracts/openapi.yaml` / `MDD §4`)
- No uses librerías que no estén en el stack definido en `MDD §2` (y `AGENTS.md` / `SPEC.md`)
- Si algo no está claro, consulta primero vía `@theforge/mcp-server` (si hay `.theforge-project.json`) o **pregunta antes de suponer**

### Regla 10: Valida Contra Contratos y Diseño al Terminar

Antes de dar por terminada una pantalla o módulo, verifica:

```
☐ ¿Las entidades de catálogo usan DataTable?
☐ ¿Las entidades de workflow usan KanbanBoard?
☐ ¿Las tablas tienen MobileStackView <768px?
☐ ¿Los settings usan PropertyGrid o formulario inline?
☐ ¿Cada CRUD tiene Create/Read/Update/Delete?
☐ ¿Hay LoadingSpinner mientras carga?
☐ ¿Hay EmptyState cuando no hay datos?
☐ ¿Hay mensaje de error cuando falla la API?
☐ ¿Los endpoints coinciden con contracts/openapi.yaml (o api-contracts.md en v1) / MDD §4?
☐ ¿Las entidades y DTOs coinciden con contracts/schema.* / MDD §3?
```

---

## 🔄 Flujo de Trabajo Recomendado

### En proyectos v2 (`minimal-executable`)

```
1. Lee AGENTS.md → respeta reglas duras, comandos y límites del proyecto
2. Lee SPEC.md → entiende alcance IN/OUT, invariantes y RBAC
3. Revisa contracts/schema.* + contracts/openapi.yaml → fija modelo de datos y API
4. Revisa design/pantallas.md (si hay UI) → planifica vistas y componentes
5. Ejecuta TASKS.md / tasks.json por etapas: backend → frontend → verificación
6. Consulta @theforge/mcp-server (vía .theforge-project.json) solo si necesitas detalle adicional del MDD
7. Valida contra contratos, diseño y reglas de este documento
```

### En proyectos Legacy (v1)

```
1. Lee mdd.md completo → entiende alcance (§1), stack (§2), entidades (§3), API (§4), lógica (§5), seguridad (§6) e infra (§7)
2. Lee blueprint.md → especialmente el §8 para UI component mapping (o pantallas.md si existe)
3. Lee api-contracts.md → planifica los endpoints
4. Lee logic-flows.md → entiende los flujos complejos
5. Implementa backend primero: entities → services → controllers
6. Implementa frontend: routes → pages → components
7. Valida contra pantallas.md / blueprint §8 y las reglas de este documento
```

---

## 💡 Ejemplo de Implementación Correcta

**La especificación dice:**
- Entidad `orders` en `contracts/schema.prisma` (`MDD §3`) tiene `status` (`pending`, `processing`, `shipped`, `cancelled`) — es workflow
- Diseño / UI mapping asigna workflow → `KanbanBoard`
- `contracts/openapi.yaml` (`MDD §4`): `GET /api/admin/tenants/{tenantId}/orders`

**Implementación correcta:**
```tsx
// NO hacer: <DataTable columns={['Status', ...]} rows={[...]} />
// SÍ hacer:
import { KanbanBoard } from '@acme/ui';

<KanbanBoard
  columns={[
    { id: 'pending', title: 'Pendientes' },
    { id: 'processing', title: 'En proceso' },
    { id: 'shipped', title: 'Enviados' },
    { id: 'cancelled', title: 'Cancelados' },
  ]}
  cards={orders.map(o => ({
    id: o.id,
    title: o.order_number,
    status: o.status,
  }))}
/>
```

---

## 📦 Contenido del Repositorio

### Layout v2 (`minimal-executable`) — Estándar Actual

```
<proyecto>/
├── AGENTS.md                  # ≤ 60 líneas: reglas duras y comandos
├── SPEC.md                    # Constitución, alcance IN/OUT, invariantes, RBAC
├── TASKS.md                   # Plan de tareas legible
├── tasks.json                 # Plan de tareas estructurado
├── .theforge-project.json     # Enlace JIT a @theforge/mcp-server
├── contracts/
│   ├── schema.prisma          # (o schema.sql según el ORM del stack)
│   └── openapi.yaml           # Contratos API OpenAPI 3.1
└── design/
    └── pantallas.md           # Especificación de pantallas (si hay UI)
```

### Estructura Legacy (v1) — `docs/sdd/<proyecto>/`

```
docs/sdd/<proyecto>/
├── aem.md                     # Análisis de Mercado (opcional)
├── api-contracts.md           # ← Contratos REST vinculantes
├── benchmark.md               # Benchmark (opcional)
├── blueprint.md               # ← §8 UI Mapping
├── design-system.md           # Guía de diseño visual
├── infra.md                   # Infraestructura y despliegue
├── logic-flows.md             # Flujos de negocio complejos
├── mdd.md                     # ← CONSTITUCIÓN (§1–§7)
├── pantallas.md               # Especificación de pantallas (opcional)
├── phase0-deep-research.md    # Investigación profunda (opcional)
├── tasks.md                   # Checklist de tareas
└── spec.md                    # Requisitos funcionales
```

---

> **Versión:** 2.0 — Para uso con proyectos generados por TheForge (`minimal-executable` v2 y compatibilidad Legacy v1)
> **Actualizado:** Fase 1 The Forge v2
