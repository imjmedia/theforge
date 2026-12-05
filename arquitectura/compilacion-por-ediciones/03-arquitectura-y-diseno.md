# 03 — Arquitectura y Diseño Técnico: Compilación Condicional por Ediciones

## 1. Principio arquitectónico: Modelo 150 % (SPLE) sobre `SystemSpecGraph`

En Ingeniería de Líneas de Producto (SPLE), el grafo almacenado en `Stage.systemSpecGraph` actúa como **modelo 150 %** (contiene la unión del núcleo y todas las variantes). Nunca se duplican proyectos ni se edita el Markdown compilado: toda vista y todo export se obtiene aplicando una **función pura determinista**:

```mermaid
flowchart LR
  SSG["Stage.systemSpecGraph (Modelo 150% SSOT)"]
  VAL["validateDistributionStratification (0ms, 0 LLM)"]
  PROJ["projectSystemSpecForEdition(spec, edition, mode)"]
  COMP["compileSystemSpecBundle(projectedSpec)"]
  OUT_CORE["ZIP / Vista oss-core (Apache-2.0)"]
  OUT_COM["ZIP / Vista commercial (Proprietary)"]
  OUT_MCP["MCP JIT Tools (?edition=oss-core)"]

  SSG --> VAL
  VAL -->|OK| PROJ
  PROJ -->|"edition=oss-core"| COMP
  PROJ -->|"edition=commercial"| COMP
  COMP --> OUT_CORE
  COMP --> OUT_COM
  PROJ --> OUT_MCP
```

Si `spec.distribution` es `undefined` o `spec.distribution.enabled === false`, `projectSystemSpecForEdition` devuelve la identidad (`spec` sin alterar) y el pipeline completo se comporta **byte a byte** igual que antes.

---

## 2. Contratos Zod y Modelo de Datos (0 migraciones DB)

Todo vive en `Stage.systemSpecGraph` (JSONB existente). No se agrega ninguna columna ni tabla a `packages/database/schema.prisma`.

### 2.1 Slug de edición y esquemas de distribución

Nuevo archivo: `packages/shared-types/src/system-spec/distribution.schema.ts`

```ts
export const EDITION_ID_REGEX = /^[a-z][a-z0-9-]{0,39}$/;

export const systemSpecEditionSchema = z.object({
  id: z.string().regex(EDITION_ID_REGEX, "ID de edición inválido (kebab-case minúscula, ej. oss-core)"),
  name: z.string().min(1),
  license: z.string().min(1).default("Proprietary"),
  /** Ediciones padre cuyos nodos hereda esta edición (ej. commercial extiende ["oss-core"]). */
  extends: z.array(z.string().regex(EDITION_ID_REGEX)).default([]),
  description: z.string().optional(),
  /** Sugerencia de repositorio destino (ej. "org/app-core" vs "org/app-enterprise"). */
  repoHint: z.string().optional(),
});

export const extensionPointKindSchema = z.enum([
  "port_interface",
  "plugin_hook",
  "event_topic",
  "middleware",
  "ui_slot",
]);

export const systemSpecExtensionPointSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Servicio/módulo base que expone el punto de extensión (debe existir en spec.services). */
  hostService: z.string().min(1),
  kind: extensionPointKindSchema.default("port_interface"),
  /** Contrato breve que deben implementar los adaptadores (sin revelar implementación propietaria). */
  contract: z.string().min(1),
  /** Ediciones que consumen/implementan este punto de extensión. */
  allowedEditions: z.array(z.string().regex(EDITION_ID_REGEX)).default([]),
});

export const systemSpecDistributionSchema = z.object({
  enabled: z.boolean().default(false),
  /** Edición aplicada a nodos sin `edition` explícita (normalmente la edición base, ej. "oss-core"). */
  defaultEdition: z.string().regex(EDITION_ID_REGEX),
  editions: z.array(systemSpecEditionSchema).min(1),
  extensionPoints: z.array(systemSpecExtensionPointSchema).default([]),
});
```

### 2.2 Atributo `edition?: string` en los nodos del grafo

Se agrega `edition: z.string().regex(EDITION_ID_REGEX).optional()` en:

| Archivo | Esquemas modificados | Semántica |
|---|---|---|
| `project-architecture-graph.ts` | `pagEntitySchema` | Tabla/modelo pertenece a esa edición. |
| `project-architecture-graph.ts` | `pagFieldSchema` | Columna/campo específico de esa edición dentro de una entidad base (ej. `User.stripe_customer_id` en `commercial`). |
| `project-architecture-graph.ts` | `pagEndpointSchema` | Operación HTTP disponible en esa edición. |
| `project-architecture-graph.ts` | `pagServiceSchema` | Módulo/servicio/worker perteneciente a esa edición. |
| `system-spec-graph.schema.ts` | `systemSpecActorSchema` | Actor/rol de negocio exclusivo de esa edición. |
| `system-spec-graph.schema.ts` | `systemSpecPackagePinSchema` | Dependencia npm/pip exclusiva (ej. `stripe`, `passport-saml`). |
| `system-spec-graph.schema.ts` | `systemSpecScreenSchema` | Pantalla UI exclusiva de esa edición. |
| `system-spec-graph.schema.ts` | `systemSpecInvariantSchema` | Regla de negocio / Gherkin exclusiva de esa edición. |
| `system-spec-graph.schema.ts` | `systemSpecRbacRuleSchema` | Regla RBAC exclusiva de esa edición. |
| `system-spec-graph.schema.ts` | `systemSpecEnvVarSchema` | Variable `.env` exclusiva (ej. `STRIPE_SECRET_KEY`, `SAML_CERT`). |
| `system-spec-graph.schema.ts` | `systemSpecInfraServiceSchema` | Servicio `docker-compose` exclusivo (ej. `keycloak`, `clickhouse`). |
| `system-spec-graph.schema.ts` | `systemSpecAdrSchema` | ADR o evento de dominio (`evento-*`) exclusivo de esa edición. |
| `system-spec-graph.schema.ts` | `systemSpecGraphSchema` | Campo opcional `distribution: systemSpecDistributionSchema.optional()`. |

> **Nota sobre `scope.inScope` / `scope.outOfScope`:** se mantienen como `string[]` para 100 % compatibilidad con Zod/UI/tests existentes. Al proyectar una edición `E`, en `SPEC.md` y `MDD §1` se agrega una nota automática si existen ediciones excluidas ("Capacidades de ediciones superiores excluidas de esta compilación: …"), sin romper el contrato `string[]`.

### 2.3 Presets en `shared-types`

En `packages/shared-types/src/system-spec/distribution.ts`:
- `DISTRIBUTION_PRESETS`:
  - `open-core`: `defaultEdition: "oss-core"`, `editions`: `oss-core` (`Apache-2.0`, `extends: []`) y `commercial` (`Proprietary`, `extends: ["oss-core"]`).
  - `freemium`: `defaultEdition: "free"`, `editions`: `free` (`Proprietary`, `extends: []`), `pro` (`Proprietary`, `extends: ["free"]`), `enterprise` (`Proprietary`, `extends: ["pro"]`).
  - `custom`: `defaultEdition: "core"`, `editions`: `[core]`.

---

## 3. Algoritmo de proyección y modos (`cumulative` vs `delta`)

Archivo nuevo: `packages/shared-types/src/system-spec/distribution.ts`

### 3.1 Resolución del cierre transitivo (`resolveEditionClosure`)

Dado un grafo con `distribution.enabled === true` y una edición objetivo `targetEditionId`:
1. Verifica que `targetEditionId` exista en `distribution.editions` (si no, lanza `UnknownEditionError` — fail-closed).
2. Recorre recursivamente `extends` con detección de ciclos (`visiting` / `visited`).
3. Devuelve el conjunto ordenado `closure(E)` (de base hacia derivada, p. ej. `["oss-core", "commercial"]`).

### 3.2 Resolución de edición efectiva de un nodo

```ts
export function effectiveNodeEdition(
  node: { edition?: string },
  distribution: SystemSpecDistribution,
): string {
  return node.edition ?? distribution.defaultEdition;
}
```

### 3.3 Modo `cumulative` (default — aplicación autocontenida)

Sea `included = new Set(resolveEditionClosure(spec.distribution, editionId))`:
- Se conserva todo nodo cuyo `effectiveNodeEdition(node, dist)` esté en `included`.
- Para cada entidad conservada, se filtran sus `fields` conservando los que tienen `effectiveNodeEdition(field, dist) ∈ included`.
- Para cada `service` conservado, se filtran `handledEndpoints` (solo rutas presentes en `endpoints` proyectados) y `dependencies` (solo servicios internos presentes en `services` proyectados o dependencias externas no declaradas como servicio excluido).
- Para cada `extensionPoint`:
  - Si `hostService` está en `services` proyectados, se conserva **su interfaz/contrato** (para que el núcleo `oss-core` documente sus puntos de extensión), pero **se ocultan los nombres de ediciones superiores** si se activa `redactHigherEditions` (default `true` cuando `editionId` no incluye esas ediciones, evitando revelar roadmap comercial en el repo OSS!).
- En `distribution` del grafo proyectado, `editions` se recorta a `included` (para no listar detalles internos de ediciones comerciales dentro de `oss-core`).

### 3.4 Modo `delta` (opcional — repositorio separado de extensiones/plugins)

Pensado para equipos que tienen **dos repositorios Git** donde el repo comercial importa el paquete OSS como dependencia y solo implementa el delta:
- Sea `own = new Set([editionId])` y `baseClosure = new Set(closure(editionId).filter(id => id !== editionId))`.
- Se conservan solo los nodos propios (`effectiveNodeEdition === editionId`), más:
  - En `entities`: si una entidad de `baseClosure` tiene **campos propios** de `editionId` (ej. `User.stripe_customer_id`), se incluye la entidad en `deltaExtensions.entityFieldExtensions` (y en `SPEC.md` como tabla "Extensiones sobre entidades base") sin regenerar el `CREATE TABLE users` completo.
  - En `baseContractsReferenced`: lista determinista de entidades/servicios/puertos de `baseClosure` referenciados por el delta (se documentan en `SPEC.md` y `AGENTS.md` como "Contratos heredados del paquete base").
- **Regla de seguridad:** si `editionId` es una edición raíz (`extends.length === 0`), `mode: "delta"` equivale a `mode: "cumulative"`.

---

## 4. Invariantes y Validador de Estratificación (`I1`–`I8`)

| ID | Invariante | Enforcement |
|---|---|---|
| **I1** | **Cero impacto cuando está desactivado:** si `!spec.distribution?.enabled`, la proyección es identidad y todos los compiladores emiten salida idéntica byte a byte a la actual. | Tests de regresión en `compilers.spec.ts`. |
| **I2** | **Jerarquía DAG válida:** `defaultEdition` existe en `editions`; no hay IDs duplicados en `editions` ni en `extensionPoints`; `extends` solo apunta a IDs existentes y no contiene ciclos. | `validateDistributionStratification`. |
| **I3** | **Estratificación estricta (prohibido `base → superior`):** si un nodo `X` tiene edición efectiva `E_x` y depende de un nodo `Y` con edición efectiva `E_y`, entonces **`E_y ∈ closure(E_x)`**. Aplica a: FKs de campos, `endpoint.targetEntity`, `endpoint.rolesAllowed` (al menos una regla RBAC con ese rol en `closure(E_x)`), `service.dependencies` (cuando coincide con un servicio declarado), `service.handledEndpoints`, `screen.entities`, `invariant.entities`, y `extensionPoint.hostService` (el host debe existir en una edición base incluida en `allowedEditions`). | `validateDistributionStratification` → errores en `validateSystemSpecGraph`. |
| **I4** | **Integridad de campos por edición:** para cada campo `f` de entidad `E`: (a) `edition(E) ∈ closure(edition(f))` (un campo no puede ser "más abierto" que su entidad); (b) el campo `primaryKey` debe tener la misma edición que la entidad; (c) un campo de edición superior sobre una entidad base no puede ser `required: true` sin `default` salvo que la migración sea separada (se emite **warning** accionable si es `required` sin `default`). | `validateDistributionStratification`. |
| **I5** | **Integridad de cada compilación proyectada:** para cada edición `E` declarada, `validateSystemSpecGraph(projectSystemSpecForEdition(spec, E).spec)` debe pasar con `ok: true`. | `validateSystemSpecGraph`. |
| **I6** | **MDD de 7 secciones intacto:** `compileSystemSpecToMdd7Sections` nunca crea una sección `## 8.`. La frontera de distribución se renderiza como `### Frontera de Distribución y Puntos de Extensión` dentro de `## 2. Arquitectura y Stack`, y **solo** cuando `distribution.enabled === true`. | `compile-spec-markdown.ts` + test con `mdd-markdown-parser.ts`. |
| **I7** | **Aislamiento fail-closed en API y MCP:** solicitar una edición inexistente devuelve 400/422 (nunca el grafo maestro); exportar una edición cuando hay errores de estratificación bloquea el export (422); MCP con `edition` filtra antes de responder y redacta menciones de ediciones superiores. | `SpecEngineCompiledService`, `SddIntegrationService`, `system-spec.tools.ts`. |
| **I8** | **Escritor único y CAS:** `PATCH :id/spec-engine/distribution` verifica `expectedUpdatedAt` (409 si cambió), valida el grafo completo + estratificación antes de persistir, actualiza `systemSpecGraph` + `architectureGraph` + `mddContent` + `specContent` en una transacción, y sincroniza el semáforo únicamente a través de `StageSemaphoreSyncService`. | `SpecEngineDistributionService` + `stage-semaphore-writers.inventory.spec.ts`. |

---

## 5. Comportamiento de los compiladores

### 5.1 `compileSystemSpecBundle(spec, opts?)`

Se extiende la firma manteniendo 100 % compatibilidad hacia atrás:

```ts
export interface CompileSystemSpecBundleOptions {
  extraFiles?: SpecKitBundleFile[];
  /** Si se indica, proyecta el grafo a esta edición antes de compilar. */
  edition?: string;
  /** Modo de proyección (default: "cumulative"). */
  mode?: "cumulative" | "delta";
}
```

Flujo interno:
1. Si `opts?.edition` está definido:
   - Ejecuta `projectSystemSpecForEdition(spec, opts.edition, { mode: opts.mode ?? "cumulative" })`.
   - Usa el `projectedSpec` para TODOS los compiladores (`compileDataContract`, `compileSystemSpecToOpenApi`, `compileSystemSpecToMermaidEr`, `compileSystemSpecToSpecMd`, `compileSystemSpecToMdd7Sections`, `compileSystemSpecToEnvExample`, `compileSystemSpecToDockerCompose`, `compileSystemSpecToAgentsMd`).
2. Si `opts?.edition` NO está definido:
   - Compila el grafo tal cual (vista maestro 150 %).
   - Si `spec.distribution?.enabled === true`, tanto `SPEC.md` como `MDD §2` muestran la subsección **Frontera de Distribución y Puntos de Extensión** (tabla de ediciones con licencias + tabla de `extensionPoints`).

### 5.2 Reflejo en MDD §2 (cumpliendo la recomendación sin ensuciar tablas)

Cuando `spec.distribution?.enabled === true`, dentro de `## 2. Arquitectura y Stack` (después de `### Módulos y Servicios` y antes de `### Decisiones de Arquitectura (ADRs)`), se emite automáticamente:

```markdown
### Frontera de Distribución y Puntos de Extensión

- **Edición compilada:** `oss-core` (Licencia: `Apache-2.0`, Modo: `cumulative`)
- **Núcleo protegido:** módulos y contratos de `oss-core`.

#### Puntos de extensión declarados

| ID | Nombre | Módulo anfitrión | Tipo | Contrato |
|:---|:-------|:-----------------|:-----|:---------|
| `ext-billing` | BillingHookPort | `billing-core` | `port_interface` | Hook post-evento para planes y cuotas externas |
```

- Cuando se compila `oss-core`, las tablas de §3 (Prisma/SQL/ER), §4 (Endpoints), §5 (Invariantes/Pantallas), §6 (RBAC) y §7 (Servicios/EnvVars) **ya solo contienen elementos de `oss-core`** — sin ninguna columna manual de "Gratis/Pago" que mantener.
- Cuando se compila `Maestro` (sin `?edition`), la subsección lista todas las ediciones y sus licencias, y los puntos de extensión muestran las `allowedEditions`.

### 5.3 Reflejo en `AGENTS.md` y `.theforge-project.json`

Cuando se compila para una edición concreta (`edition` presente):
- `AGENTS.md` añade 2 líneas dentro del límite de ≤ 60 líneas:
  - `Edición: oss-core · Licencia: Apache-2.0 · Modo: cumulative`
  - `Frontera: implementa únicamente los contratos de esta edición; no referencies módulos de ediciones superiores y pasa edition="oss-core" en consultas MCP.`
- `.theforge-project.json` incluye:
  ```json
  {
    "distribution": {
      "edition": "oss-core",
      "license": "Apache-2.0",
      "mode": "cumulative"
    }
  }
  ```

---

## 6. Contratos API REST (`apps/api`)

Todos en `ProjectsController` (`apps/api/src/modules/projects/projects.controller.ts`):

| Método y ruta | `@ProjectScoped` | Query / Body | Respuesta |
|---|---|---|---|
| `GET :id/spec-engine/compiled` | `read` | `?edition=<id>&mode=cumulative\|delta` | `SpecEngineCompiledResponse` extendido con `distribution: { enabled, defaultEdition, availableEditions[], activeEdition: string \| null, activeMode: "cumulative" \| "delta" }`. Hash incluye `edition` y `mode`. |
| `GET :id/spec-engine/distribution` | `read` | — | `{ enabled, distribution, nodesSummary, validation: { ok, errors, warnings }, stageUpdatedAt }` |
| `PATCH :id/spec-engine/distribution` | `contribute` | `{ expectedUpdatedAt?: string, distribution: SystemSpecDistribution \| null, nodeEditions?: NodeEditionPatch }` | Actualiza `Stage.systemSpecGraph`, valida estratificación (422 si falla), recompila MDD/SPEC/PAG determinísticamente, sincroniza semáforo vía `StageSemaphoreSyncService` y devuelve nuevo `stageUpdatedAt`, `validation` y `hash`. |
| `GET :id/export/repo-handoff` | `read` | `?profile=...&edition=<id>&mode=cumulative\|delta` | Si `edition` está presente en proyecto V2, proyecta antes de `compileSystemSpecBundle`, sella `.theforge-project.json` y devuelve `edition` + `license` en el metadata de respuesta. 400 si `edition` inválida; 422 si el grafo falla estratificación o no es V2. |
| `GET :id/export/sdd-bundle` | `read` | `?edition=<id>&mode=cumulative\|delta` | Mismo soporte para proyectos V2 con `systemSpecGraph`. |
| `GET :id/openapi.json` y `openapi.yaml` | `read` | `?edition=<id>` | Si `edition` está presente y existe `systemSpecGraph`, proyecta antes de emitir OpenAPI 3.1. |

> **Nota sobre `PATCH :id/spec-engine/distribution`:** en lugar de enviar el `SystemSpecGraph` entero desde el frontend (riesgo de sobreescribir campos), el cliente envía un patch tipado (`distribution` + mapa de reasignaciones `nodeEditions` por tipo e identificador: `entities`, `entityFields`, `endpoints`, `services`, `screens`, `invariants`, `rbacRules`, `envVars`, `infraServices`, `packages`, `adrs`, `actors`). El servidor aplica el patch en memoria sobre el grafo persistido, valida con Zod + `validateSystemSpecGraph`, y persiste atómicamente con CAS sobre `Stage.updatedAt`.

---

## 7. Integración LLM / Prompts (`mdd-graph-v2.ts`)

Principio clave: **0 tokens extra si el producto no es multi-edición**.

1. En `mdd-graph-v2.ts`:
   - Función pura `detectMultiEditionIntent(brief: string): boolean` que detecta menciones explícitas de *open core / open-core / edición gratuita / free tier / edición comercial / enterprise edition / licencias separadas* en `dbgaContent`/`brdContent`, **o** si la etapa ya tiene `distribution.enabled === true`.
   - `buildSystemSpecSchemaPrompt({ includeDistribution })`: si `includeDistribution === false`, **omite** `distribution` y los campos `edition` del JSON Schema compacto inyectado al arquitecto (protegiendo el presupuesto de tokens y evitando alucinaciones de ediciones en productos monolíticos).
   - Cuando `includeDistribution === true`, añade el bloque conciso de reglas de estratificación al prompt del arquitecto (`architect-structured-v2.md`) y del auditor (`domain-auditor-v2.md`).
2. En `normalizeSystemSpecDraft`:
   - Mapea sinónimos frecuentes del LLM (`tier`, `plan`, `licenseTier`, `distributionEdition`) hacia `edition` normalizado en kebab-case.
   - Si un nodo trae `edition` pero no existe `distribution`, descarta el campo y lo registra en `onDiscard`.

---

## 8. Integración MCP (`packages/mcp-server`)

En `packages/mcp-server/src/tools/system-spec.tools.ts`:
- `get_entity_contract`, `get_endpoint_contract`, `get_task_context`: aceptan argumento opcional `edition?: string` (y `mode?: "cumulative" | "delta"`).
- Cuando `edition` viene informado, el handler proyecta `r.graph` con `projectSystemSpecForEdition` **antes** de buscar entidades, endpoints o invariantes.
  - Si un agente en `oss-core` pide `get_entity_contract(entityName: "BillingSubscription", edition: "oss-core")`, responde `{ error: "Entidad 'BillingSubscription' no disponible en la edición 'oss-core'", availableEntities: [...] }` (sin revelar campos ni esquema de la entidad comercial).
- `propose_spec_delta`: permite incluir `proposedPatch.edition` y registra la edición objetivo en la evidencia de `DocumentationGap` si el agente la envía.

---

## 9. Diseño UI en Workshop (`apps/web`)

Regla de UX: **invisible para productos de edición única**.

1. **Punto de entrada opt-in (V2):**
   - En el encabezado de documentos V2 (o acción secundaria en la barra de `V2CompiledDocPanel` / `ProjectSettingsDialog` cuando `specEngineVersion === "V2"`), un botón discreto **«Ediciones»** (o chip «Edición única» → abre `DistributionManagerDialog`).
   - En proyectos sin `distribution.enabled`, **no aparece ningún selector extra** ni en `V2CompiledDocPanel` ni en `LlevarAlRepoWizardDialog`.
2. **`DistributionManagerDialog.tsx` (nuevo):**
   - Paso/sección 1: Toggle «Habilitar compilación por ediciones» + presets rápidos (`Open Core`, `Freemium`, `Personalizado`) + lista editable de ediciones (`id`, `name`, `license`, `extends`, `repoHint`) y `extensionPoints`.
   - Paso/sección 2: Tabla agrupada por categoría (Módulos, Entidades y campos, Endpoints, Pantallas, Invariantes, RBAC, Paquetes, EnvVars, Infra, ADRs) con un `<select>` compacto por ítem para asignar su `edition`.
   - Panel de validación en vivo (usa los mismos errores de `validateDistributionStratification` devueltos por `shared-types` en cliente antes de guardar + confirmación del backend).
3. **`V2CompiledDocPanel.tsx` (modifica):**
   - Cuando `compiled.distribution?.enabled === true`, muestra un selector compacto junto al título: `Vista: [Todas (Maestro) | oss-core (Apache-2.0) | commercial (Proprietary)]` + toggle opcional `Acumulativo / Solo delta` para ediciones derivadas.
   - Cambiar la selección llama `useCompiledSpec(projectId, true, refreshKey, selectedEdition, selectedMode)` y actualiza `openapi.yaml`, `schema.prisma`/`schema.sql`, `.env.example`, `docker-compose.yml`, `AGENTS.md` y el hash al instante.
4. **`LlevarAlRepoWizardDialog.tsx` (modifica):**
   - Cuando el proyecto V2 tiene `distribution.enabled === true`, muestra un selector de edición objetivo (obligatorio elegir una edición o «Maestro completo») con badge de licencia y resumen de artefactos incluidos, y descarga `<proyecto>-<edition>-repo-handoff.zip`.
   - Si existe algún error de estratificación, muestra alerta y bloquea la descarga de esa edición (fail-closed).
