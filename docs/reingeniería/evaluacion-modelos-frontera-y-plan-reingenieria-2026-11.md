# Evaluación Profunda de The Forge frente a Modelos Frontera (2026) y Plan de Reingeniería v2

> **Fecha:** 2026-11-29  
> **Estado:** **Documento rector vigente de la arquitectura v2**  
> **Objetivo evaluado:** Generar especificaciones de **sistemas nuevos (greenfield)** para que los agentes de IA implementadores **no sufran alucinaciones** y para mantener **documentados los desarrollos**, maximizando señal y eliminando sobre-ingeniería.

---

## Resumen Ejecutivo (Veredicto Directo)

**Sí: hoy The Forge v1 genera demasiada información redundante y carga una sobre-ingeniería severa.** Tres puntos clave definen el diagnóstico y la estrategia de transición hacia **The Forge v2**:

1. **Las ventanas de 1M–2M tokens NO permiten «meter un documento gigante en caché y ya está».** Estudios empíricos de 2025–2026 (*Chroma Context Rot*, *NoLiMa*, *RULER*, *IFScale* y *ETH Zurich 2026*) demuestran que **la prosa redundante y los archivos de contexto extensos generados por LLM empeoran el rendimiento de los agentes frontera (-3% tasa de éxito, +20% costo)** por dilución de atención y obediencia excesiva a reglas irrelevantes.
2. **El problema real de The Forge v1 no es solo generar muchos archivos, sino generar demasiada PROSA Markdown duplicada y pocos CONTRATOS EJECUTABLES**, y sostener **~35,500 líneas de código de producción** dedicadas únicamente a reparar Markdown/Mermaid/SQL y reconciliar contradicciones entre documentos que el propio sistema generó por separado.
3. **La buena noticia:** The Forge ya construyó los cimientos correctos para 2026: el enfoque **Compiler-First**, el **`Project Architecture Graph (PAG)`**, **Design-First (`designSpec`)**, la compilación determinista a **OpenAPI 3.1 / MSW v2**, el motor de costos MXN y **`@theforge/mcp-server`**.

> **Tesis central de The Forge v2:** Lo que evita alucinaciones en modelos frontera en 2026 **no son 13 documentos Markdown que repiten las mismas entidades 5 veces**, sino un **núcleo estructurado único (SSOT tipado)** del que se compilan **artefactos ejecutables verificables por máquina** (contrato de datos adaptado al ORM del stack, `openapi.yaml`, invariantes de negocio testeables, `TASKS.md`/`tasks.json` por *vertical slices*) más **documentación humana comercial exportable bajo demanda**, todo consumible tanto en **repositorio autocontenido** como ***just-in-time* vía MCP**.

---

## Decisiones Rectoras de The Forge v2 (Aprobadas)

Estas 5 decisiones gobiernan el diseño y la implementación de v2:

| ID | Decisión | Definición operativa en The Forge v2 |
| :--- | :--- | :--- |
| **D1** | **Vistas humanas comerciales (bajo demanda)** | Se conservan como **vistas de solo lectura exportables bajo demanda** (fuera del circuito crítico de la IA implementadora): **BRD**, **Casos de Uso / Historias de Usuario** (unificados en un único entregable funcional), **AEM** (opcional e independiente) y **Guía UX/UI** (design system). Se descartan como artefactos editables de prosa solapada: `Blueprint`, `Architecture`, `Logic Flows` boilerplate, `Infra` prosa, `API Contracts` prosa editable y `Spec` duplicado. |
| **D2** | **Contrato de datos según el ORM del stack** | El compilador de persistencia selecciona el formato ejecutable según `SystemSpecGraph.stack.orm`: p. ej. `prisma` → `schema.prisma` (validado con `prisma validate`), mientras `typeorm` / `drizzle` / `sqlalchemy` / `raw-sql` / otros → `schema.sql` DDL (PostgreSQL), mediante un registro extensible de adaptadores por ORM. |
| **D3** | **Entrega híbrida (autocontenida + MCP)** | El `repo-handoff` v2 soporta **ambos modos sin conflicto**: (a) **ZIP minimalista autocontenido** (`AGENTS.md` ≤60 líneas, `SPEC.md`, `contracts/openapi.yaml`, `contracts/schema.prisma` o `schema.sql`, `design/pantallas.md`, `TASKS.md`/`tasks.json`, `docker-compose.yml`/`.env.example`) para agentes que operan solo sobre archivos locales, **y** (b) consumo **granulado *just-in-time*** vía `@theforge/mcp-server` (`get_entity_contract`, `get_endpoint_contract`, `get_task_context`). |
| **D4** | **Documento rector único de v2** | Este documento ([`evaluacion-modelos-frontera-y-plan-reingenieria-2026-11.md`](./evaluacion-modelos-frontera-y-plan-reingenieria-2026-11.md)) es la única fuente rectora para la transición a v2. |
| **D5** | **Coexistencia nativa `v1` / `v2` sin variable de entorno** | **No** se usará flag de entorno para activar v2. Se añade `specEngineVersion` (`V1 \| V2`) al modelo `Project`: en base de datos el default histórico de fila es **`V1`** (todos los proyectos existentes siguen funcionando intactos en v1), mientras que al crear proyectos nuevos en API/DTO (`createProjectSchema`) y en el wizard de la UI el default es **`V2`**, con selector explícito en UI para elegir `v2` o `v1` al crear un proyecto. |

---

## Parte 1 — Investigación Profunda: Capacidades y Límites Reales de los Modelos Frontera (2025–2026)

### 1.1 Qué SÍ dominan hoy los modelos frontera (Claude Opus/Sonnet, GPT-5/Codex, Gemini Pro/Neon)

| Capacidad | Estado real en 2026 | Implicación directa para The Forge |
| :--- | :--- | :--- |
| **Edición multi-archivo y arquitectura estándar** | Resuelven 80%–90%+ en *SWE-bench Verified* (benchmark ya saturado). Conocen patrones estándar de NestJS, React, Prisma, Tailwind, Docker, CRUD, paginación, JWT y estados `loading/empty/error` **sin que se los expliques en 15 páginas**. | Explicar cómo estructurar módulos NestJS, cómo hacer CRUDs, o repetir boilerplate de `200/400/401/404/500` y `sequenceDiagram` genéricos añade **cero valor** y **consume presupuesto de atención**. |
| **Razonamiento en tiempo de inferencia (*Test-Time Compute*)** | Planifican dependencias cruzadas (entidad ↔ API ↔ permisos ↔ flujo) internamente antes de responder, reduciendo la necesidad de fragmentar un diseño en 7–10 micro-agentes en cadena. | Dividir la redacción de un diseño coherente en 27 nodos LangGraph con merges de texto diluye la coherencia global y multiplica puntos de falla. |
| **Prompt Caching & Tool Use / MCP (*Just-in-Time Context*)** | Reducción de 80%–90% en costo de prefijos cacheados y capacidad nativa de consultar herramientas MCP bajo demanda (*Anthropic: Effective Context Engineering*). | En lugar de volcar 25 archivos Markdown al repositorio destino (duplicados 2x), el agente puede trabajar con contratos compactos + consultas puntuales por MCP. |
| **Salidas Estructuradas (*Structured Outputs* / JSON Schema)** | Constrained decoding garantiza conformidad estructural a nivel de token (esquemas Zod/JSON válidos sin regex ni delimitadores `---FIN_MDD---`). | **Matiz crítico (*Tam et al., "Let Me Speak Freely?"*):** forzar sintaxis rígida *durante* el razonamiento reduce calidad lógica. Solución óptima: **dejar razonar al modelo (thinking) y serializar a JSON/Schema limpio**, y compilar el Markdown/Mermaid/SQL/Prisma **determinísticamente en código**. |

### 1.2 Qué sigue FALLANDO en modelos frontera (por qué las «ventanas infinitas» son un mito)

1. **Context Rot y Ventana Efectiva (*Chroma Research*, jul 2025; *NoLiMa*; *RULER*):**
   - Chroma evaluó **18 modelos frontera** (~195,000 llamadas): **todos** degradan su precisión conforme crece el contexto, mucho antes de llegar a 128K/1M tokens.
   - *NIAH* clásico (buscar una palabra exacta) está resuelto, pero *NoLiMa* (asociación semántica sin coincidencia léxica literal) mostró caídas severas incluso a **32K tokens**. *RULER* demuestra que la **longitud efectiva de contexto** es una fracción del límite anunciado.
   - **Los distractores temáticamente relacionados** (como 4 documentos distintos hablando casi de lo mismo con ligeras variaciones) son los que **más dañan la atención**.

2. **Bloat de Contexto Generado por LLM Daña a los Agentes (*ETH Zurich / Gloaguen et al., 2026 — "Evaluating AGENTS.md"*):**
   - Evaluaron archivos de contexto de repositorio (`AGENTS.md`, `CLAUDE.md`) en agentes de código reales.
   - **Hallazgo:** Los archivos de contexto **generados por LLM** que describen arquitectura, directorios y reglas extensas **REDUJERON la tasa de éxito en ~3%** frente a no tener archivo, y **AUMENTARON el costo de inferencia en >20%**.
   - **Causa raíz ("trampa del agente demasiado obediente"):** Los modelos frontera siguen instrucciones literalmente; cuando reciben docenas de reglas, guías y documentos extensos, desperdician turnos, herramientas y razonamiento tratando de obedecer boilerplate redundante.
   - **Lo que SÍ ayudó (+4%):** Archivos humanos/curados ultra-concisos (10–60 líneas) con **solo información no descubrible** (comandos exactos, versiones/herramientas específicas, trampas conocidas y restricciones de negocio duras).

3. **Degradación por Densidad de Instrucciones (*IFScale*, 2025–2026):**
   - Al aumentar el número de restricciones simultáneas en un prompt (de 10 a 500), incluso los modelos de razonamiento sufren **caída abrupta (*threshold decay*) o lineal** (tope ~68% a 500 reglas) y fuerte **sesgo de primacía** (ignoran las instrucciones del final).
   - **Impacto:** Prompts de sistema de 15–27 KB cargados de reglas de formato, sintaxis Mermaid, SQL, tablas y negocio simultáneamente garantizan omisiones.

4. **Las 4 Alucinaciones Reales en Sistemas Nuevos en 2026 (*SWE-bench Pro*, *FrontierSWE*, *slopsquatting*):**
   - **Lógica de negocio silenciosa:** Código que compila y pasa tests superficiales, pero inventa cálculos, estados o permisos no especificados.
   - **Deriva de contratos (Frontend ↔ Backend ↔ BD):** Inventar campos, nombres de columnas, tipos (`string` vs `uuid` vs `int`), rutas o códigos HTTP distintos entre capas cuando el contrato está redactado solo en prosa Markdown.
   - **Alucinación de paquetes/versiones (*slopsquatting*, ~2.2%–3.4%):** Inventar métodos de una versión distinta del framework o librerías inexistentes.
   - **Deriva en horizonte largo:** En tareas largas (como *SWE-bench Pro*, donde incluso modelos frontera caen a 20%–50%+), si las tareas no están acotadas con **verificación ejecutable** (tests/typecheck/contratos), el agente acumula errores propios y deriva de la intención original.

5. **Consenso SDD (*Birgitta Böckeler / Martin Fowler — Thoughtworks, 2025–2026*):**
   - Distingue 3 niveles: **Nivel 1 (Spec-First desechable)**, **Nivel 2 (Spec-Anchored / documentación viva ligera junto al código)** y **Nivel 3 (Spec-as-Source / código desechable)**.
   - El consenso industrial convergió en **Nivel 2 (*Spec-Anchored*)** con **proporcionalidad** (no usar burocracia de 13 documentos para un MVP o feature mediana) y advierte contra resucitar el fracaso histórico del **MDD/UML en cascada** donde mantener 10 artefactos sincronizados cuesta más que el software mismo.

---

## Parte 2 — Auditoría Forense de The Forge v1 (Código Real vs. Evidencia 2026)

### 2.1 Métricas reales del repositorio (solo código de producción, sin tests ni `apps/web`)

| Módulo / Categoría | Archivos prod | LOC prod | Hallazgo |
| :--- | ---: | ---: | :--- |
| `apps/api/src/modules/ai-analysis` | 347 | **60,386** | **Hipertrofia severa.** Solo `utils/` suma 151 archivos y 24,341 LOC; `mdd-graph.ts` tiene **1,354 LOC, 27 nodos únicos y 33 `addConditionalEdges`**. |
| `packages/shared-types/src` | 149 | **26,809** | En lugar de ser contratos ligeros, carga `mermaid.ts` (**2,936 LOC**), `repair-pasted-markdown.ts` (**1,327 LOC**), `repair-infra-markdown.ts` (**754 LOC**) y `repair-collapsed-sql.ts` (**446 LOC**). |
| `apps/api/src/modules/projects` | 88 | **21,169** | Cascadas en 6 oleadas, loops de reparación W4 y handoffs multi-espejo. |
| `apps/api/src/modules/ai` | 126 | **17,154** | Generadores de 12+ docs + `agent-governance.util.ts` (1,872 LOC) + `suggest-agent-governance-artifacts.ts` (1,631 LOC). |
| `apps/api/src/modules/engine` | 67 | **12,475** | `ConformanceService` y reparadores cruzados entre documentos duplicados. |
| **Impuesto de fontanería (transversal)** | | | |
| ↳ Sanitize / Repair / Format / Stamp / Merge | 86 | **18,829** | Reparar Markdown/SQL/tablas/fences que el propio pipeline rompe. |
| ↳ Conformance / Audit / Gates / Cross-checks | 61 | **10,962** | Detectar y parchar contradicciones entre docs redundantes. |
| ↳ Mermaid repair / oracle / corpus | 21 | **5,700** | Arreglar Mermaid (incluso generó el bug crítico H1 sustituyendo flowcharts válidos por webhooks falsos). |
| ↳ Catálogo de prompts (`ai` + `ai-analysis`) | 115 | **448 KB (~112k tokens)** | Prompts individuales de hasta **26.8 KB (~6,700 tokens)** solo en system prompt (`software-architect-prompt.md`). |

> **Prueba en `CHANGELOG.md` (`[Unreleased]` y `v2.0.1`):** La mayoría de los bugs críticos recientes en producción (GhostDoc: stamp `theforge-doc` devorando cuerpos/Mermaid, `ensureDocumentChangelog` duplicando tablas, `reconcileApiContractsToMdd` acumulando bloques vacíos, `repairOrphanDockerfileBlocks` rompiendo §7.3, `looksLikeJsonFlattenFlowchart` sustituyendo flowcharts válidos por un webhook inventado) **no eran bugs del producto, sino bugs provocados por las propias ~35,500 LOC de reparación y reconciliación**.

### 2.2 Los 5 Focos Reales de Sobre-Ingeniería y Exceso Documental

#### Foco 1 — Explosión y Solapamiento de Artefactos (13+ documentos en `HIGH`)
En `packages/shared-types/src/deliverables-matrix.ts`, para un proyecto nuevo `HIGH`, la cascada ejecuta **6 oleadas + post-pase W4** generando:
`DBGA/Benchmark` + `BRD` + `Phase0` + `AEM` → **`MDD (7 secciones)`** → `Spec` + `Architecture` + `Blueprint` + `Use Cases` + `User Stories` + `API Contracts` + `Logic Flows` + `UX/UI Guide` + `UI Screens (Pantallas)` + `Tasks` + `Infra` + `Agent Governance`.

El solapamiento es masivo:
- **¿Qué / Por qué / Alcance?** Repetido en `DBGA`, `BRD`, `Spec`, `MDD §1`, `Use Cases`, `User Stories`.
- **Arquitectura y Stack:** Repetido en `MDD §2`, `Architecture`, `Blueprint`.
- **Modelo de Datos:** Repetido en `MDD §3`, `Blueprint`, `data-model.md`.
- **Endpoints API:** Repetido en `MDD §4`, `API Contracts`, `Blueprint §3`, `OpenAPI`.
- **Lógica y Flujos:** Repetido en `MDD §5`, `Logic Flows`, `Use Cases`. (Además, en `document-compiler.ts`, `compilePagToLogicFlowsMarkdown` genera un `sequenceDiagram` idéntico *Client → Controller → Service → DB* para cada endpoint CRUD: relleno visual sin información de negocio).
- **Infraestructura:** Repetido en `MDD §7`, `Infra`.

#### Foco 2 — El `repo-handoff` Viola Directamente la Evidencia Empírica (ETH Zurich 2026 + Context Rot)
En `handoff-export.util.ts` y `spec-kit-bundle.ts`, el ZIP que recibe el agente implementador contiene:
1. Layout **spec-kit primario** (`.specify/memory/constitution.md`, `specs/001-slug/{spec,plan,tasks,data-model,quickstart,research,pantallas,design-system,logic-flows,infra}.md`, `contracts/*`).
2. **Espejo 100% duplicado** en `docs/sdd/` (12 archivos repetidos) **+ `docs/sdd/PROGRESO.md`** (tercera copia de `tasks.md`).
3. **Paquete de gobernanza multi-IDE generado por LLM**: `AGENTS.md`, `CLAUDE.md`, `IMPLEMENT.md`, `PROMPT-INICIAL.md`, `PROMPT-INICIAL.{cursor,claude,...}.md`, `THEFORGE-DOC-CONSUMPTION-GUIDE.md`, `docs/agent-governance/{rules,skills,references,INSTALACION,COMO-USAR-GOBERNANZA-IA}`, `scripts/install-agent-governance.sh`, `openspec/BRANCH-POLICY.md`.

Además, la guía `docs/THEFORGE-DOC-CONSUMPTION-GUIDE.md` muestra la consecuencia inevitable de mantener tanta prosa:
- Tiene **drift interno** (dice que `MDD §4` son Reglas de Negocio y `§5` es Stack, cuando en el MDD real `§2` es Stack, `§4` es API y `§5` es Lógica).
- Filtra ejemplos hardcodeados de un cliente específico (`@memoria/ui-components`, `planner_subscriptions`, `video_jobs`).
- Obliga al agente en `IMPLEMENT.md` a leer **8+ documentos en secuencia** antes de escribir una línea de código, disparando exactamente el patrón que el estudio de ETH Zurich demostró que **reduce la tasa de éxito y aumenta >20% el costo**.

#### Foco 3 — Orquestación LangGraph Sobredimensionada (27 nodos para producir 1 Markdown)
`apps/api/src/modules/ai-analysis/graph/mdd-graph.ts` coordina 27 nodos únicos (`clarifier`, `stack_architect`, `data_model`, `api_contracts`, `software_architect`, `architect_critic`, `data_model_patch`, `section5`, `security`, `integration`, `security_integration`, `tail_parallel`, `post_critic_parallel`, `blackboard`, `manager`, `plan_approval`, `executor`, `auditor`, `cross_consistency_checker`, `diagram_injector`, `format_after_architect`, `format_after_redactor`, `format_sec_int`, `merge_section1_only`, `prepare_output`, `structured_hydrator`, `ask_initial_topic`).
- Esta topología nació para sortear límites de salida (4K–8K tokens) y falta de razonamiento de modelos de 2024.
- Su consecuencia fue construir `section-merge.ts` (1,715 LOC), `cross-consistency.ts` (1,221 LOC), `mdd-section-preserve.util.ts` (994 LOC), `mdd-tail-parallel.util.ts` (603 LOC), fencing tokens en BD, locks distribuidos complejos y presupuestos por nodo.

#### Foco 4 — Prompts Monolíticos con Sobrecarga de Reglas (*IFScale* en contra)
`software-architect-prompt.md` (26.8 KB) + `software-architect-prompt-base.md` (24.7 KB) + `tasks-prompt.md` (18.9 KB) + `blueprint-prompt.md` (16.6 KB) mezclan en la misma llamada: diseño de dominio, reglas de sintaxis Markdown/GFM, reglas Mermaid, formato estricto de tablas para el parser del semáforo y reglas anti-alucinación. Bajo *IFScale*, esta sobrecarga garantiza fallos en las reglas del final del prompt.

#### Foco 5 — Estado Real de Infraestructura SDD (FalkorDB local y riesgo de péndulo)
- **FalkorDB SDD local ya fue retirado** del `docker-compose.yml` y de `mdd-structured-hydrator.node.ts` (quedan únicamente ~25 archivos con referencias/stubs residuales y documentación desactualizada en `THEFORGE-INDEX.md` que conviene limpiar en Fase 5).
- **Evitar el péndulo hacia «1 solo prompt monolítico en Markdown»:** producir las 7 secciones directamente como prosa Markdown en una sola llamada seguiría sufriendo *IFScale* y *Context Rot* durante la implementación. La solución sólida en 2026 es **Structured SSOT (`SystemSpecGraph`) + Compilación Determinista de Contratos Ejecutables**.

---

## Parte 3 — Arquitectura Objetivo de The Forge v2: Conservar, Simplificar, Eliminar

### Conservar y Potenciar (El Núcleo de Alto Valor en 2026)

1. **Arquitectura *Compiler-First* + `Project Architecture Graph (PAG)` + `designSpec` (Design-First):** compilar `openapi.yaml` 3.1, handlers MSW v2, fixtures JSON y vistas Markdown desde un **único JSON tipado validado con Zod** elimina las alucinaciones de contratos *por construcción*.
2. **Entrevista de Clarificación / Descubrimiento HITL (Fase 0 / BRD acotado):** ningún modelo frontera conoce las reglas de negocio privadas del cliente, lo que queda fuera del MVP, políticas de cobro/cancelación, roles exactos o integraciones propietarias.
3. **Motor Determinista de Estimación MXN (`packages/business-rules`) + Semáforo Unificado (`packages/shared-types/src/semaphore/`):** fórmula auditable y determinista irreemplazable.
4. **AriadneSpecs MCP (Brownfield/Legacy) y `@theforge/mcp-server` (consumo *Just-in-Time*):** consultar por MCP solo la entidad, endpoint o tarea actual evita *Context Rot*.
5. **Versionado por Etapas (`Stage`), Telemetría `TokenUsage`, Eval MDD y Seguridad Lote 1 (`ProjectAccessGuard`).**

### Arquitectura v2 (De 13+ docs Markdown → Núcleo Ejecutable + Vistas Comerciales Bajo Demanda)

```mermaid
flowchart LR
  subgraph Discovery ["1. Descubrimiento (HITL)"]
    Brief["Brief / Entrevista / Pantallas"]
  end

  subgraph SSOT ["2. Núcleo Estructurado Único (JSON + Zod)"]
    Model["SystemSpecGraph\n(PAG + Dominio + Invariantes + RBAC + UI + Stack/ORM)"]
  end

  subgraph Executable ["3. Paquete Híbrido IA (Repo Autocontenido + MCP)"]
    Schema["contracts/schema.prisma o schema.sql\n(según ORM del stack)"]
    OpenAPI["contracts/openapi.yaml (3.1) + MSW/Fixtures"]
    SpecMd["SPEC.md (Alcance IN/OUT, Stack, Invariantes, ADRs)"]
    Tasks["TASKS.md / tasks.json (vertical slices)"]
    Agents["AGENTS.md (≤60 líneas, 0 espejos)"]
    MCP["@theforge/mcp-server\n(get_entity_contract, get_endpoint_contract, get_task_context)"]
  end

  subgraph HumanViews ["4. Vistas Comerciales y Diseño (Solo Lectura / Bajo Demanda)"]
    Brd["BRD"]
    UcHu["Casos de Uso + Historias de Usuario\n(unificado)"]
    UxGuide["Guía UX/UI (Design System)"]
    Aem["AEM (opcional e independiente)"]
  end

  Brief -->|"Clarifier + 1 llamada Reasoning + Zod"| Model
  Model -->|"Compilador por ORM (0 LLM)"| Schema
  Model -->|"Compilador OpenAPI (0 LLM)"| OpenAPI
  Model -->|"Compilador SPEC (0 LLM)"| SpecMd
  Model -->|"Compilación + 1 pase ligero"| Tasks
  Model -->|"Compilador AGENTS (0 LLM)"| Agents
  Model -->|"Consultas Just-in-Time"| MCP
  Model -->|"Export / Vista derivada"| Brd
  Model -->|"Export / Vista derivada"| UcHu
  Model -->|"Export / Vista derivada"| UxGuide
  Brief -->|"Opcional independiente"| Aem
```

#### Catálogo Exacto de Artefactos en v2

**A. Núcleo Ejecutable IA (generado para implementación, entregado en ZIP minimalista autocontenido + expuesto vía MCP):**

| Artefacto | Cómo se produce | Qué alucinación elimina |
| :--- | :--- | :--- |
| **`contracts/schema.prisma`** o **`contracts/schema.sql`** | **Compilador adaptativo por ORM (`D2`):** según `stack.orm` (`prisma` → `.prisma`; `typeorm`/`drizzle`/`sqlalchemy`/`raw-sql` → DDL SQL PostgreSQL), validado mecánicamente | Alucinación de columnas, tipos, FKs, cardinalidades e índices |
| **`contracts/openapi.yaml` (3.1)** (+ MSW/fixtures en `DESIGN_FIRST` o cuando aplique) | Compilado determinísticamente desde el PAG y validado con AJV | Alucinación de rutas, métodos, payloads, status codes y DTOs |
| **`SPEC.md`** | Compilado desde `SystemSpecGraph`: visión, alcance explícito (**IN / OUT**), stack con **versiones fijadas**, ADRs, **invariantes de negocio, matriz RBAC**, edge cases y criterios Gherkin verificables (sin re-transcribir tablas ya en SQL/OpenAPI) | Alucinación de lógica de negocio silenciosa y *slopsquatting* de librerías |
| **`design/pantallas.md`** *(si hay UI)* | Compilado desde `designSpec` + componentes reales del MCP gráfico | Alucinación de pantallas, flujos de navegación y componentes inexistentes |
| **`TASKS.md` / `tasks.json`** | Tareas ordenadas por *vertical slices* con archivos objetivo, contratos que implementa y **comando/test de verificación** | Deriva de horizonte largo y cambios fuera de alcance |
| **`AGENTS.md` (≤ 60 líneas)** | Compilado determinísticamente (**0 LLM**): stack + versiones exactas, comandos de build/test, prohibiciones duras y punteros tanto a los archivos locales como a las herramientas MCP (`D3`) | Bloat de contexto (*ETH Zurich 2026*) y saturación (*IFScale*) |

**B. Vistas Humanas Comerciales (`D1` — bajo demanda, fuera del circuito crítico IA):**
- **`BRD`** (contexto ejecutivo, KPIs, problema y alcance comercial).
- **`Casos de Uso / Historias de Usuario`** (combinados en un solo artefacto funcional legible para negocio/QA/PM).
- **`Guía UX/UI`** (tokens, sistema visual y directrices de accesibilidad/marca).
- **`AEM`** (Análisis y Estrategia de Mercado — opcional e independiente del núcleo técnico).

Estas vistas son **derivaciones de solo lectura** (excepto edición manual de negocio o AEM independiente); **no** entran al `repo-handoff` de la IA implementadora, **no** bloquean el semáforo técnico y **no** pasan por `ConformanceService`.

### Eliminar / Retirar Progresivamente

| Qué retirar | Ahorro estimado | Por qué hoy estorba |
| :--- | :---: | :--- |
| **Espejo duplicado `docs/sdd/` + `PROGRESO.md`** en `repo-handoff` | Reduce ~50% el tamaño del handoff | Duplicación física literal de todos los docs; provoca deriva y *Context Rot*. |
| **Generación LLM de `agent_governance`** (15+ archivos `.cursor/rules`, `skills`, múltiples `PROMPT-INICIAL.*.md`, `THEFORGE-DOC-CONSUMPTION-GUIDE.md` inflada) | ~3,500 LOC + 1 llamada LLM lenta | Empíricamente contraproducente (*ETH Zurich 2026*: -3% éxito, +20% costo). Reemplazar por `AGENTS.md` determinista ≤60 líneas + MCP. |
| **Artefactos redundantes de prosa técnica** (`blueprint`, `architecture`, `logic_flows` boilerplate, `infra` prosa, `api_contracts` editable separado, `spec` duplicado) + bucle W4 | 6–8 llamadas LLM por proyecto + ~10k LOC de `ConformanceService` y reparadores | Repiten el MDD, crean drift y obligaron a construir la maquinaria de `conformance-repair`. |
| **Maquinaria de reparación Markdown/Mermaid/SQL sobre salida LLM** (`repair-pasted-markdown.ts`, `repair-collapsed-sql.ts`, `repair-infra-markdown.ts`, `section-merge.ts`, 2,936 LOC de `mermaid.ts`) | ~18k–24k LOC a retirar progresivamente | Si el SSOT es JSON/Zod y el compilador emite Markdown/SQL/Mermaid/Prisma determinista, el 90% de estos reparadores desaparece. (Mantener solo un formateador ligero para ediciones manuales del usuario). |
| **Restos de FalkorDB SDD local y rutas `@deprecated`** (`UX_FIRST`, `mdd-llm-formatter.node.ts`, referencias en `mdd-coherence/` y `THEFORGE-INDEX.md`) | Limpieza de ~25 archivos + docs | Confunden al equipo y a los agentes que mantienen The Forge. |

---

## Parte 4 — Diseño de Coexistencia Nativa `v1` / `v2` (Sin Variable de Entorno)

Para cumplir **D5** —que `v2` arranque de inmediato en el despliegue coexistiendo con todos los proyectos `v1` existentes, y que todo proyecto nuevo use `v2` por defecto con selector explícito en UI— el esquema y enrutamiento quedan así:

1. **Base de datos (`packages/database/schema.prisma`):**
   - Nuevo enum `SpecEngineVersion { V1 V2 }`.
   - En `Project`: `specEngineVersion SpecEngineVersion @default(V1)` para garantizar **retrocompatibilidad cero-riesgo** en migración: todas las filas preexistentes en producción quedan marcadas como `V1` sin tocar un solo dato histórico.
   - En `Stage`: campo opcional `systemSpecGraph Json?` (junto con `architectureGraph` / `designSpec`) para almacenar el SSOT tipado de proyectos `V2`.
2. **Contratos y API (`packages/shared-types/src/project.ts` + `projects.service.ts`):**
   - `SpecEngineVersionEnum = z.enum(["V1", "V2"])`.
   - En `createProjectSchema`: `specEngineVersion: SpecEngineVersionEnum.default("V2")` (todo proyecto nuevo creado por UI o API arranca en **V2** salvo que se envíe `"V1"`).
   - Enrutamiento en runtime por `project.specEngineVersion` (sin `env` flag):
     - `V1` → usa el grafo LangGraph v1, cascada clásica, `ConformanceService` y `handoffProfile: "legacy-full"`.
     - `V2` → usa `mdd-graph-v2`, compiladores deterministas por ORM, cascada v2 (Núcleo IA + vistas bajo demanda) y `handoffProfile: "minimal-executable"` híbrido.
3. **UI (`apps/web/src/App.tsx`, modal de creación, `complexityTabs.ts`):**
   - Selector en el modal de creación de proyecto: **Motor de Especificación: `v2 — Contratos Ejecutables (Recomendado)` / `v1 — Clásico (MDD 7 secciones)`**, preseleccionado en **`v2`**.
   - Badge visual `v1` / `v2` en tarjetas del dashboard y cabecera del Workshop.
   - `complexityTabs.ts` adapta las pestañas del Workshop según `specEngineVersion`: en `V2` muestra las vistas compiladas (`SPEC`, `Datos/ORM`, `OpenAPI`, `Pantallas`, `Tareas`, `AGENTS.md`) y el menú de vistas comerciales bajo demanda (`BRD`, `Casos de Uso / HU`, `Guía UX/UI`, `AEM`), ocultando las pestañas redundantes de v1 (`Blueprint`, `Arquitectura`, `Flujos` boilerplate).

---

## Parte 5 — Plan de Reingeniería Propuesto (5 Fases Incrementales)

```mermaid
flowchart LR
  F1["Fase 1: Coexistencia v1/v2 + Handoff Híbrido Minimalista\n(BD V1 default, UI/API V2 default, 0 espejos)"] --> F2["Fase 2: SystemSpecGraph + Compiladores por ORM\n(Prisma/SQL, OpenAPI, SPEC, AGENTS)"]
  F2 --> F3["Fase 3: Pipeline v2 de 4 Nodos\n(sin env flag, enrutado por specEngineVersion)"]
  F3 --> F4["Fase 4: Cascada v2 + Vistas Comerciales\n+ MCP Just-in-Time"]
  F4 --> F5["Fase 5: Retiro Progresivo de Deuda\n(-30k a -45k LOC)"]
```

### Fase 1 — Coexistencia `v1`/`v2` + Handoff Híbrido Minimalista *(Arranque inmediato, riesgo mínimo)*
- **Objetivo:** Habilitar el selector `v1`/`v2` en el despliegue (sin env flag) y limpiar el `repo-handoff` para dejar de intoxicar a los agentes implementadores hoy mismo.
- **Archivos:**
  - `packages/database/schema.prisma` + migración (`SpecEngineVersion`, `@default(V1)` en BD + `Stage.systemSpecGraph Json?`)
  - `packages/shared-types/src/project.ts` (`specEngineVersion` con default `"V2"` en `createProjectSchema`)
  - `apps/web/src/App.tsx`, modal de creación y `apps/web/src/utils/complexityTabs.ts` (selector `v2`/`v1` con `v2` por defecto y badge)
  - `apps/api/src/modules/projects/handoff-export.util.ts`, `packages/shared-types/src/spec-kit-bundle.ts`, `apps/api/src/modules/ai/utils/agent-governance.util.ts`
  - `docs/THEFORGE-DOC-CONSUMPTION-GUIDE.md`
- **Cambios en handoff:**
  - Introducir `handoffProfile: "minimal-executable" | "legacy-full"` (automático `"minimal-executable"` para proyectos `V2`, y seleccionable al exportar en `V1`).
  - En `"minimal-executable"`: eliminar espejo `docs/sdd/*` y `docs/sdd/PROGRESO.md`; generar `AGENTS.md` determinista ≤ 60 líneas (0 LLM) apuntando tanto a los archivos locales autocontenidos como a `@theforge/mcp-server`; limpiar referencias hardcodeadas de clientes viejos y corregir el drift de numeración MDD en `THEFORGE-DOC-CONSUMPTION-GUIDE.md`.
- **Criterio de salida:** Migración aplicada sin afectar proyectos `V1` existentes, selector funcional en UI, y reducción de **65%–80% en tokens del ZIP** verificada sobre 2 proyectos greenfield de prueba.

### Fase 2 — `SystemSpecGraph` (extensión del PAG) + Compiladores Ejecutables por ORM
- **Objetivo:** Producir contratos ejecutables reales y deterministas para todos los proyectos `V2` desde un único esquema Zod.
- **Archivos nuevos / modificados:**
  - `packages/shared-types/src/system-spec/system-spec-graph.schema.ts` (unifica `ProjectArchitectureGraph` + `domainInventory` + `TechnicalMetadata` + `scope` IN/OUT + `stack` con `orm` y versiones exactas + `entities` + `endpoints` + `invariants` + `security`/RBAC + `infra` + `adrs`)
  - `packages/shared-types/src/system-spec/compilers/`:
    - `compile-data-contract.ts` + registro de adaptadores por ORM (`prisma` → `compile-prisma-schema.ts`; `typeorm` / `drizzle` / `sqlalchemy` / `raw-sql` → `compile-sql-ddl.ts`)
    - `compile-openapi.ts` (extiende `exportPagToOpenApiSpec` + validación AJV OpenAPI 3.1)
    - `compile-spec-markdown.ts` (genera `SPEC.md` y vista compatible cuando haga falta, con Mermaid válido por construcción)
    - `compile-agents-md.ts` (≤ 60 líneas, híbrido archivos + MCP)
    - `compile-infra-files.ts` (`.env.example` + `docker-compose.yml`)
  - `packages/shared-types/src/semaphore/` y `packages/business-rules/` (lectura directa desde `SystemSpecGraph` sin regex sobre Markdown)
- **Criterio de salida:** Tests de round-trip + validación automática con `prisma validate` / parser SQL, `ajv` (OpenAPI 3.1) y `MermaidRuntimeService` (**0% errores de sintaxis**).

### Fase 3 — Pipeline MDD v2 de 4 Nodos (Coexistencia Nativa por `specEngineVersion`)
- **Objetivo:** Sustituir en proyectos `V2` la cadena fragmentada de 27 nodos Markdown por un pipeline limpio de 4 nodos sobre modelos frontera + `SystemSpecGraph`, coexistiendo en el mismo despliegue con el grafo `V1` para proyectos `V1`.
- **Archivos nuevos / modificados:**
  - `apps/api/src/modules/ai-analysis/graph/mdd-graph-v2.ts`
  - `apps/api/src/modules/ai-analysis/prompts/v2/` (prompts < 3–4 KB centrados en rigor de dominio, sin reglas de formato Markdown/Mermaid)
  - `apps/api/src/modules/ai-analysis/ai-analysis.service.ts` (despacho directo según `project.specEngineVersion === "V2"`, sin variable de entorno)
- **Topología v2 (4 nodos):**
  1. `clarifier` (HITL: preguntas bloqueantes de negocio, reglas privadas y alcance `OUT`)
  2. `architect_structured` (razonamiento frontera → `SystemSpecGraph` Zod + 1 reintento guiado por errores de esquema o integridad referencial)
  3. `deterministic_compiler` (0 LLM: compila `schema.prisma|sql`, `openapi.yaml`, `SPEC.md`, `AGENTS.md`, calcula Semáforo y Costo MXN)
  4. `domain_auditor` (1 pase opcional enfocado **solo** en huecos de negocio, seguridad, RBAC e invariantes)
- **Criterio de salida:** Benchmark A/B en `mdd-eval` (v1 vs v2) demostrando menor latencia (-50% a -70%), menor costo (-40% a -60%), **0% errores de formato** y cobertura superior de invariantes/contratos.

### Fase 4 — Cascada v2 Consolidada + Vistas Comerciales Bajo Demanda + MCP *Just-in-Time*
- **Objetivo:** Consolidar la generación de entregables en `V2` y habilitar el consumo híbrido completo por MCP.
- **Archivos a modificar:**
  - `packages/shared-types/src/deliverables-matrix.ts` y `apps/api/src/modules/projects/deliverables-cascade.service.ts`:
    - **Núcleo automático `V2`:** contratos compilados desde `SystemSpecGraph` + `design_screens_render` (si hay UI) + 1 pase ligero de `TASKS.md`/`tasks.json` (vertical slices con archivos objetivo y comandos de verificación).
    - **Vistas comerciales bajo demanda (`V2`):** `BRD`, `Casos de Uso + Historias de Usuario` (unificado), `Guía UX/UI` y `AEM` (opcional e independiente).
  - `packages/mcp-server/`: añadir herramientas granulares *just-in-time* sobre `SystemSpecGraph` (`get_entity_contract`, `get_endpoint_contract`, `get_task_context`) para que el agente consulte únicamente el contrato de la tarea activa.
- **Criterio de salida:** Tests de cascada `V2`, smoke e2e greenfield `V2` y prueba de implementación end-to-end de un sistema nuevo consumiendo vía ZIP minimalista y vía `@theforge/mcp-server`.

### Fase 5 — Limpieza Estructural y Retiro de Deuda
- **Objetivo:** Una vez consolidado `V2` en producción y migrados o cerrados los proyectos `V1` activos:
  - Retirar referencias residuales de FalkorDB SDD local (~25 archivos + actualizar `THEFORGE-INDEX.md`).
  - Retirar ramas `@deprecated` (`ProjectApproach.UX_FIRST`, `mdd-llm-formatter.node.ts`).
  - Deprecar/retirar el pipeline `V1` de 27 nodos, loops de `conformance-repair` entre documentos duplicados y el excedente de reparadores Markdown/Mermaid (meta: reducir ~30,000–45,000 LOC de fontanería defensiva).

---

## Orden de Ejecución y Criterios de Arranque

| Fase | Estado | Alcance implementado |
| :--- | :--- | :--- |
| **Fase 1** | ✅ **Implementada** | `SpecEngineVersion` (`@default(V1)` en BD, `V2` por defecto en nuevos), selector `v2`/`v1` en creación, badge en dashboard/Workshop y `handoffProfile: "minimal-executable"` híbrido (0 espejos, `AGENTS.md` ≤60 líneas). |
| **Fase 2** | ✅ **Implementada** | `SystemSpecGraph` + compiladores deterministas por ORM (`schema.prisma` / `schema.sql`), OpenAPI 3.1, `SPEC.md`, `AGENTS.md`, `evaluateSystemSpecSemaphore` y `countCostDriversFromSystemSpec` (validado con AJV, `prisma validate` y `validateMermaidSyntax`). |
| **Fase 3** | ✅ **Implementada** | Pipeline `mdd-graph-v2` (4 nodos) enrutado nativamente por `project.specEngineVersion === "V2"` en stream one-shot, jobs BullMQ y `Manager`. |
| **Fase 4** | ✅ **Implementada** | Oleadas `DELIVERABLE_WAVES_V2_BY_COMPLEXITY`, vista unificada `Casos de Uso + Historias de Usuario`, pestañas `V2` en Workshop/Sidebar y tools MCP *just-in-time* (`get_entity_contract`, `get_endpoint_contract`, `get_task_context`). |
| **Fase 5** | 🟡 **Coexistencia activa** | Retirado código muerto (`mdd-llm-formatter.node.ts`) y notas obsoletas de FalkorDB SDD; `mdd-graph.ts` y `ConformanceService` se conservan mientras existan proyectos `V1` activos. |

---

## Fuentes y Evidencia Empírica Consultada

- **Chroma Research (2025):** *Context Rot: How Increasing Input Tokens Impacts LLM Performance* (18 modelos frontera, ~195k llamadas).
- **NoLiMa & RULER Benchmarks (2025–2026):** Evaluación de longitud efectiva de contexto más allá de NIAH literal.
- **ETH Zurich / LogicStar.ai (Gloaguen et al., 2026):** *Evaluating AGENTS.md: Are Repository-Level Context Files Helpful for Coding Agents?* (-3% éxito y +20% costo con archivos de contexto generados por LLM).
- **IFScale (2025–2026):** *How Many Instructions Can LLMs Follow at Once?* (degradación por densidad de instrucciones y sesgo de primacía).
- **Tam et al. (EMNLP):** *Let Me Speak Freely? A Study on the Impact of Format Restrictions on Performance of Large Language Models*.
- **Anthropic Engineering (2024–2026):** *Building Effective Agents* y *Effective Context Engineering for AI Agents*.
- **Birgitta Böckeler / Thoughtworks en Martin Fowler (2025–2026):** *Spec-Driven Development* (Niveles Spec-First, Spec-Anchored, Spec-as-Source; análisis de Kiro, Spec Kit y Tessl).
- **SWE-bench Verified vs. Scale SWE-bench Pro / FrontierSWE (2025–2026):** Saturación en tareas acotadas vs. deriva de horizonte largo y alucinaciones de paquetes (*slopsquatting*).
- **Auditoría directa del monorepo The Forge:** `packages/database/schema.prisma`, `packages/shared-types/src/project.ts`, `packages/shared-types/src/deliverables-matrix.ts`, `apps/api/src/modules/ai-analysis/graph/mdd-graph.ts`, `apps/api/src/modules/projects/handoff-export.util.ts`, `packages/shared-types/src/spec-kit-bundle.ts`, `packages/shared-types/src/document-compiler.ts`, `apps/web/src/App.tsx`, `apps/web/src/utils/complexityTabs.ts`, `CHANGELOG.md`, `docs/handoffs/2026-11-02-auditoria-global.md`, `docker-compose.yml`.
