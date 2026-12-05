# 01 — PRD y Análisis Crítico: Compilación Condicional por Ediciones

## 1. Contexto y necesidad real

En The Forge se especifican productos muy distintos:
- **Productos de edición única** (p. ej. un SaaS 100 % comercial o una aplicación interna corporativa): **no necesitan** separación por ediciones ni licencias. Cualquier complejidad adicional en el flujo, prompts o UI sería fricción innecesaria.
- **Productos multi-edición / Open Core** (p. ej. un producto comercial con núcleo gratuito/open-source y módulos empresariales de pago): necesitan mantener **una única fuente de verdad (SSOT)** de diseño para no duplicar especificaciones ni desincronizar modelos de datos, pero **generar entregables coherentes y separados por edición** para alojarlos en repositorios Git distintos sin mezclar licencias ni exponer diseño comercial en el repositorio público.

## 2. Análisis crítico de las recomendaciones recibidas

### 2.1 Lo que es 100 % correcto (se adopta íntegramente)

| Recomendación recibida | Evaluación contra The Forge (`b3a26dd4`) |
|---|---|
| **Hacerlo en el grafo (`SystemSpecGraph`) antes de compilar, nunca editando el MDD a mano** | **Correcto.** En motor V2 (`packages/shared-types/src/system-spec/compilers/compile-system-spec-bundle.ts`), el MDD de 7 secciones, `SPEC.md`, `contracts/openapi.yaml`, `prisma/schema.prisma`/`contracts/schema.sql`, `erDiagram`, `.env.example`, `docker-compose.yml` y `AGENTS.md` son **salidas derivadas deterministas** de `Stage.systemSpecGraph`. Editar el MDD a mano desincroniza contratos y se pierde en la siguiente compilación. |
| **Patrones: Conditional Compilation + Open Core + Product Line Engineering (SPLE)** | **Correcto.** En ingeniería de software corresponde exactamente al patrón **150 % Model** de SPLE: un único grafo maestro contiene la unión de núcleo y variantes, y un proyector determinista compila cada variante válida. |
| **En el MDD solo reflejar la frontera de extensión, sin mantener manualmente qué es gratis/pago en cada tabla** | **Correcto.** En The Forge el MDD está protegido por la regla de 7 secciones (`apps/api/src/modules/engine/mdd-markdown-parser.ts`). Documentar la frontera de distribución y puertos de extensión como subsección automática dentro de `## 2. Arquitectura y Stack` —y dejar que las tablas de §3–§7 se filtren automáticamente por edición al compilar— elimina mantenimiento manual y respeta el parser. |
| **Generar entregables coherentes para repos Git separados sin mezclar licencias** | **Correcto.** Cada edición declara su licencia (`Apache-2.0`, `MIT`, `Proprietary`, etc.) y su bundle de handoff se exporta aislado en su propio ZIP con su propio `AGENTS.md`, contratos y `.theforge-project.json` sellado a esa edición. |

### 2.2 Los 5 huecos/matices críticos que las recomendaciones omitieron (y cómo los resolvemos)

| # | Hueco en la recomendación | Por qué fallaría en The Forge si no se corrige | Solución en este plan |
|---|---|---|---|
| **H1** | **Filtrado ingenuo rompe la integridad referencial** | `validateSystemSpecGraph` y `compileSystemSpecToPrismaSchema`/`SqlDdl`/`OpenApi` fallan si una entidad `oss-core` tiene una FK hacia una entidad `commercial`, o si un endpoint `oss-core` exige un rol que solo existe en `rbacMatrix` comercial. | **Validador de estratificación (`validateDistributionStratification`)** integrado en `validateSystemSpecGraph` y el semáforo: prohíbe dependencias de una edición base hacia una edición superior (solo se permite `superior → base` o a través de un `extensionPoint` declarado) y valida cada edición proyectada en 0 ms. |
| **H2** | **Faltan nodos y falta granularidad a nivel de campo (`PagField`)** | La recomendación lista solo módulos, entidades, endpoints, invariantes y envVars. En `SystemSpecGraph` también existen `screens`, `security.rbacMatrix`, `infra.services`, `stack.packages`, `adrs` y `scope.actors`. Además, una entidad compartida (`User`, `Organization`) suele tener columnas exclusivamente comerciales (`stripe_customer_id`, `sso_provider_id`). | Soporte de `edition?: string` en **todos** los tipos de nodo relevantes **y en `PagField`**. Un campo nunca puede tener una edición inferior a la de su entidad padre, y la `primaryKey` nunca puede quedar en una edición superior a la entidad. |
| **H3** | **Ediciones como etiquetas planas sin herencia ni modo delta** | Si `oss-core` y `commercial` son etiquetas planas, compilar `commercial` dejaría fuera el core; y si solo existe modo acumulativo, un segundo repositorio Git tipo "plugin comercial" recibiría duplicadas todas las tablas del core. | Jerarquía acíclica `extends: string[]` en cada edición (`commercial` extiende `oss-core`) + dos modos de proyección determinista: `cumulative` (app autocontenida, default) y `delta` (solo nodos exclusivos de la edición superior + lista de contratos base consumidos). |
| **H4** | **Ausencia de edición determinista de `SystemSpecGraph` en Workshop** | Hoy `Stage.systemSpecGraph` solo lo escribe el LLM (`mdd-graph-v2` o migración V1→V2). Si el usuario quiere mover un endpoint o entidad de `oss-core` a `commercial`, no puede hacerlo sin re-ejecutar el pipeline LLM (costoso y no determinista). | Endpoint `PATCH /projects/:id/spec-engine/distribution` con CAS (`expectedUpdatedAt`) + panel ligero opt-in en Workshop para configurar ediciones y reasignar etiquetas determinísticamente (0 tokens LLM, recompilación inmediata de MDD/SPEC/PAG). |
| **H5** | **Fuga de contratos comerciales vía MCP JIT y `.theforge-project.json`** | Los agentes IDE consultan `get_entity_contract`, `get_endpoint_contract` y `get_task_context` en `packages/mcp-server`. Si el agente del repo OSS público consulta el mismo proyecto sin filtro de edición, recibiría entidades y endpoints comerciales. | Parámetro `edition?: string` en tools MCP de `system-spec.tools.ts` + sellado de `edition` y `license` en `.theforge-project.json` y `AGENTS.md` del ZIP exportado por edición. |

## 3. Objetivos

1. **Opt-in sin costo:** un proyecto sin `distribution` (o con `enabled: false`) funciona **idénticamente** a hoy (0 cambios en salida, 0 migraciones DB, 0 ruido visual).
2. **SSOT único, múltiples entregables válidos:** mantener un único `SystemSpecGraph` maestro y compilar determinísticamente vistas y bundles ZIP limpios por edición (`oss-core`, `commercial`, `free`/`pro`/`enterprise`, etc.).
3. **Cero fugas y cero contratos rotos:** garantizar en tiempo de validación (0 ms) que cada edición proyectada pasa integridad referencial completa y no filtra artefactos de ediciones superiores.
4. **Reasignación determinista sin LLM:** permitir ajustar qué va en cada edición y qué puertos de extensión existen sin re-invocar modelos.
5. **Compatibilidad total con V2 y MCP:** integrar la compilación por ediciones en `GET :id/spec-engine/compiled`, `GET :id/export/repo-handoff`, `GET :id/openapi.{json,yaml}`, `V2CompiledDocPanel`, `LlevarAlRepoWizardDialog` y `packages/mcp-server`.

## 4. Usuarios y escenarios (Historias de usuario)

- **HU-01 (Producto monolítico comercial — no aplica):** Como arquitecto de un SaaS 100 % comercial, creo y compilo mi proyecto V2 sin ver pantallas, preguntas ni columnas de ediciones; mis artefactos compilados son idénticos a la versión actual.
- **HU-02 (Activar distribución Open Core):** Como fundador de un producto Open Core, activo el perfil de distribución (p. ej. preset `Open Core`: `oss-core` Apache-2.0 + `commercial` Proprietary extendiendo `oss-core`) en mi proyecto V2, ya sea desde el brief inicial o después de generar el grafo maestro.
- **HU-03 (Clasificar nodos y campos sin LLM):** Como arquitecto, asigno o cambio la edición de módulos, entidades, campos individuales, endpoints, pantallas, invariantes, reglas RBAC, paquetes, variables de entorno y servicios Docker desde Workshop, recibiendo validación inmediata si rompo la frontera core → commercial.
- **HU-04 (Documentar puntos de extensión en MDD §2):** Como arquitecto, declaro puertos de extensión (`extensionPoints`, ej. `BillingHookPort`, `AuthProviderPort`) en `distribution` y el MDD compilado refleja automáticamente la frontera de extensión dentro de `## 2. Arquitectura y Stack` sin editar Markdown a mano.
- **HU-05 (Previsualizar compilados por edición):** Como arquitecto, cambio el selector de edición en `V2CompiledDocPanel` (`Maestro` / `oss-core` / `commercial`) y veo al instante el `openapi.yaml`, `schema.prisma`/`schema.sql`, `.env.example`, `docker-compose.yml`, `SPEC.md`, `MDD` y `AGENTS.md` exactos de esa edición.
- **HU-06 (Exportar ZIPs aislados para repos Git distintos):** Como Tech Lead, descargo en «Llevar al repo» un ZIP limpio de `oss-core` para el repositorio público Apache-2.0 y otro ZIP de `commercial` (acumulativo o delta) para el repositorio privado propietario, sin mezclar licencias ni código comercial.
- **HU-07 (Consumo seguro desde agente IDE vía MCP):** Como desarrollador usando un agente IDE en el repositorio `oss-core`, el agente lee `edition: "oss-core"` de `.theforge-project.json` y al llamar `get_entity_contract`/`get_endpoint_contract`/`get_task_context` recibe solo contratos permitidos para `oss-core`.
- **HU-08 (Generación asistida por LLM cuando el brief lo pide):** Como arquitecto, si mi brief/BRD describe explícitamente un producto Open Core o freemium (o si activé distribución antes de generar MDD v2), el agente Arquitecto V2 genera el `SystemSpecGraph` ya etiquetado con `distribution` y `edition` por nodo, y el Auditor V2 señala fugas o puertos de extensión faltantes.

## 5. Requisitos funcionales (RF)

| ID | Requisito |
|---|---|
| **RF-01** | Extender `SystemSpecGraph` y `ProjectArchitectureGraph` con `distribution?: SystemSpecDistribution` (opt-in) y `edition?: string` opcional en: `entities`, `entities[].fields`, `endpoints`, `services`, `screens`, `invariants`, `security.rbacMatrix`, `infra.envVars`, `infra.services`, `stack.packages`, `adrs`, `scope.actors`. |
| **RF-02** | Incluir en `distribution`: `enabled: boolean`, `defaultEdition: string`, `editions: SystemSpecEdition[]` (`id`, `name`, `license`, `extends`, `description?`, `repoHint?`), y `extensionPoints: SystemSpecExtensionPoint[]` (`id`, `name`, `hostService`, `kind`, `contract`, `allowedEditions`). |
| **RF-03** | Proveer presets reutilizables en `shared-types`: `open-core` (`oss-core` + `commercial`), `freemium` (`free` + `pro` + `enterprise`), y configuración personalizada vacía. |
| **RF-04** | Implementar proyector puro determinista `projectSystemSpecForEdition(spec, editionId, opts?: { mode?: "cumulative" | "delta" })` que resuelve el cierre transitivo de `extends` y devuelve un `SystemSpecGraph` proyectado más metadatos de proyección (`edition`, `mode`, `includedEditions`, `omittedCounts`, `baseContractsReferenced`). |
| **RF-05** | Implementar validador determinista `validateDistributionStratification(spec)` e integrarlo en `validateSystemSpecGraph(spec)`: detecta ciclos en `extends`, IDs desconocidos, nodos con `edition` no declarada, dependencias hacia arriba (`base → superior`) en FKs, `targetEntity`, roles RBAC, `service.dependencies`, `handledEndpoints`, `screen.entities`, `invariant.entities`, y campos con edición incompatible respecto a su entidad o `primaryKey`. |
| **RF-06** | Integrar `compileSystemSpecBundle(spec, { edition?, mode? })` y los compiladores derivados (`SPEC.md`, `MDD` 7 secciones, `AGENTS.md`, `.env.example`, `docker-compose.yml`, OpenAPI, Prisma/SQL, `erDiagram`): cuando `edition` está presente, compilan la proyección; cuando `distribution.enabled === true`, MDD §2 y `SPEC.md` incluyen la subsección automática de frontera de distribución y puntos de extensión; `AGENTS.md` incluye edición, licencia y regla de frontera. |
| **RF-07** | Añadir chequeo determinista en `collectImplementationReadinessGaps(spec)`: si `distribution.enabled === true`, reporta ediciones sin `license`, ediciones derivadas sin `extensionPoints` y variables de entorno comerciales sin prefijo/descripción clara. |
| **RF-08** | Normalización tolerante en `normalizeSystemSpecDraft`: normaliza alias LLM (`tier`, `plan`, `distributionTier`, mayúsculas/espacios en slug) hacia `edition` en kebab-case y limpia ediciones inválidas reportándolas en `onDiscard`. |
| **RF-09** | Inyección condicional en prompts V2 (`mdd-graph-v2.ts`, `architect-structured-v2.md`, `domain-auditor-v2.md`): las instrucciones de `distribution`/`edition` solo se inyectan cuando el brief/config indica multi-edición, manteniendo 0 tokens extra en proyectos de edición única. |
| **RF-10** | Endpoints REST en `ProjectsController` (con `@ProjectScoped`): `GET :id/spec-engine/compiled?edition=&mode=`, `GET :id/spec-engine/distribution`, `PATCH :id/spec-engine/distribution` (CAS + validación + recompilación determinista + sync de semáforo), `GET :id/export/repo-handoff?profile=&edition=&mode=`, `GET :id/openapi.json?edition=`, `GET :id/openapi.yaml?edition=`. |
| **RF-11** | Sellar `edition`, `license` y `compilationMode` en `.theforge-project.json` cuando se exporta una edición específica y nombrar el ZIP `<proyecto>-<edition>-repo-handoff.zip`. |
| **RF-12** | Soporte de parámetro opcional `edition?: string` en las herramientas MCP `get_entity_contract`, `get_endpoint_contract`, `get_task_context` y `propose_spec_delta` de `packages/mcp-server/src/tools/system-spec.tools.ts`, filtrando mediante `projectSystemSpecForEdition` para evitar fuga de nodos comerciales. |
| **RF-13** | UI opt-in en Workshop (`apps/web`): selector de edición en `V2CompiledDocPanel` (visible solo si `availableEditions.length > 0`), selector de edición y modo (`cumulative`/`delta`) en `LlevarAlRepoWizardDialog` (visible solo si hay ediciones), y diálogo/panel de gestión de distribución y asignación rápida de nodos (`DistributionManagerDialog`) accesible solo en proyectos V2 con grafo válido. |
| **RF-14** | Compatibilidad con `mergeLockedSpec` (migración V1 → V2) y clonado/rollback de proyectos: `distribution` y `edition` se preservan íntegros y sin pérdidas. |

## 6. Requisitos no funcionales (RNF)

| ID | Requisito |
|---|---|
| **RNF-01** | **Retrocompatibilidad total (byte-a-byte):** cualquier `SystemSpecGraph` existente sin `distribution` compila exactamente el mismo MDD, `SPEC.md`, OpenAPI, DDL/Prisma, `.env.example`, `docker-compose.yml` y `AGENTS.md` que antes del cambio. |
| **RNF-02** | **Cero migraciones de base de datos:** toda la estructura vive dentro de `Stage.systemSpecGraph` (JSONB existente). |
| **RNF-03** | **Determinismo y latencia < 20 ms:** proyectar, validar estratificación y compilar un grafo de 50 entidades / 100 endpoints / 3 ediciones debe completarse en memoria en < 20 ms (0 llamadas LLM). |
| **RNF-04** | **Inmutabilidad del MDD de 7 secciones:** `mdd-markdown-parser.ts` no se modifica; el MDD compilado conserva exactamente `## 1.` a `## 7.`. |
| **RNF-05** | **Aislamiento de propiedad intelectual (fail-closed):** si se solicita `?edition=<inexistente>` o el grafo falla estratificación, el endpoint de export falla cerrado con HTTP 400/422; nunca cae silenciosamente al grafo maestro completo. |
| **RNF-06** | **Control de concurrencia (CAS):** `PATCH :id/spec-engine/distribution` exige/comprueba `expectedUpdatedAt` (409 en conflicto) y actualiza semáforo exclusivamente vía `StageSemaphoreSyncService`. |
| **RNF-07** | **Seguridad y autorización:** toda ruta nueva lleva `@ProjectScoped` (`read` o `contribute`) verificado en `projects.access-wiring.spec.ts`. |
| **RNF-08** | **Idioma:** textos de UI, mensajes de error, documentación y comentarios en español; identificadores de código en inglés. |

## 7. Fuera de alcance explícito (v1)

- Generación separada de múltiples `tasks.json` independientes con múltiples pasadas LLM por edición (en v1 `tasks.json` sigue siendo uno solo, consciente de etiquetas de edición; un generador multi-edición de Tasks sería Fase 2).
- Soporte para proyectos V1 (basados en Markdown libre sin `SystemSpecGraph`). Quien use V1 y quiera ediciones debe migrar a V2 con el flujo ya existente `spec-engine/migrate`.
- Integración automática con GitHub para hacer `git push` a dos repositorios distintos (The Forge entrega ZIPs aislados + MCP scoped).
- Gestión de facturación, feature flags en runtime de las apps generadas o verificación legal de licencias SPDX.
- Modificación de la fórmula de estimación/tarifas en `packages/business-rules`.
