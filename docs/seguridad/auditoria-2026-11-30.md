# Auditoría de seguridad — 2026-11-30

Alcance: `app` + `infra` (migración SQL) sobre el diff sin commitear de la rama `fix/v2-mdd-menu-migracion` (migración de motor V1 → V2, «lift asistido») · Commit base: `37a4143c` (cambios en working tree, sin commit) · Herramientas: lectura estática de `git diff` y archivos untracked, `grep`; sin Ariadne (no consultado), sin pruebas ejecutadas (ver «No auditado»).

## Resumen ejecutivo

| Severidad | Conteo |
|---|---|
| CRÍTICA | 0 |
| ALTA | 0 |
| MEDIA | 1 |
| BAJA | 4 |
| INFO | 3 |

La autorización de las rutas nuevas es correcta: todas llevan `@ProjectScoped` con el nivel adecuado (`read` para preview/compiled/list/get, `spend` para migrate/cancel, `manage` para rollback) y los servicios filtran siempre por `{ id: migrationId, projectId }`, así que no se encontró IDOR entre proyectos. El modo `clone` reutiliza `ProjectLifecycleService.cloneProject`, que crea la copia a nombre del usuario de la petición (no eleva permisos ni copia datos de otro dueño). La migración SQL es DDL estática e idempotente, sin interpolación.

Los tres riesgos principales:

1. **ID-001 (MEDIA)**: inyección de YAML/líneas en `docker-compose.yml` y `.env.example` compilados a partir de campos `infra` que ahora genera un LLM leyendo el MDD/BRD (texto editable por colaboradores `contribute` en proyectos SHARED).
2. **ID-002 (BAJA)**: el mensaje de error del job (incluye texto de errores del proveedor LLM del dueño) se persiste y se expone a cualquier lector del proyecto.
3. **ID-003 (BAJA)**: los snapshots de migraciones `FAILED`/`CANCELLED` no se podan; reintentos fallidos acumulan copias completas del MDD/AST por etapa.

## Hallazgos

### [MEDIA] ID-001 — Inyección de líneas en `docker-compose.yml` / `.env.example` compilados desde salida del LLM

- Evidencia:
  - `packages/shared-types/src/system-spec/compilers/compile-infra-files.ts`: en `compileSystemSpecToDockerCompose` se emiten `svc.name`, `svc.image` y cada `key` de `svc.env` sin quitar saltos de línea ni comillas (``lines.push(`  ${svc.name}:`, `    image: ${svc.image}`, …)`` y ``lines.push(`      ${key}: …`)``); solo el valor (`formatYamlScalar`) se limpia. En `compileSystemSpecToEnvExample`, `ev.name` y `ev.description` también van sin sanear (la descripción se `trim()`ea, pero un `\n` interno abre una línea nueva fuera del comentario).
  - `packages/shared-types/src/system-spec/system-spec-graph.schema.ts:93-106`: `name`, `image` y las claves de `env` solo exigen `z.string().min(1)`.
  - `apps/api/src/modules/ai-analysis/spec-migration/spec-migration.service.ts:434-479`: el MDD (hasta 60 000 caracteres) y el BRD (hasta 20 000) se concatenan en el `HumanMessage` y `mergeLockedSpec` acepta `infra` del LLM tal cual (`packages/shared-types/src/system-spec/merge-locked-spec.ts:114`). `normalizeSystemSpecDraft` no toca `infra`.
  - `apps/api/src/modules/projects/spec-engine-compiled.service.ts:76` expone `infra.envExample` e `infra.dockerCompose` en `GET /projects/:id/spec-engine/compiled` (nivel `read`) y la UI (`apps/web/src/components/V2CompiledDocPanel.tsx`) los ofrece para copiar o descargar.
- Impacto: un colaborador con `contribute` en un proyecto SHARED (o contenido heredado o importado) puede plantar en §7 del MDD instrucciones para que el LLM devuelva, por ejemplo, un `image` con `\n    privileged: true\n    volumes: ["/:/host"]`, o puertos de BD publicados. Tras la migración que lanza el dueño, el compose «oficial» del proyecto incluye esas líneas de forma poco visible. Quien lo ejecute sin revisarlo corre contenedores con privilegios o montajes no previstos. Es un riesgo de cadena de suministro sobre un artefacto descargable, no una ejecución en el servidor de The Forge.
- Remediación sugerida: en el esquema, restringir `infra.services[].name` y las claves de `env` a `^[A-Za-z0-9_.-]+$`, `envVars[].name` a `^[A-Z_][A-Z0-9_]*$`, y validar `image` contra un patrón de referencia de imagen sin espacios ni saltos. En los compiladores, serializar con un emisor YAML (o `JSON.stringify` para cada escalar) en vez de concatenar. Opcional: avisar en la UI cuando el compose publique puertos de BD/Redis o use `privileged`/montajes del host.
- Alcanzable / explotable: alcanzable por la ruta migrate → `runLift` → persist → compiled (verificado en código). No se probó la explotación porque depende de la respuesta del LLM.

### [BAJA] ID-002 — Errores del proveedor LLM del dueño expuestos a lectores del proyecto

- Evidencia: `apps/api/src/modules/projects/spec-engine-migration.service.ts:299-303` guarda `errorMessage(err)` (hasta 2000 caracteres) en `SpecEngineMigration.error`, y `toStatus` lo devuelve en `GET :id/spec-engine/migrations` y `GET :id/spec-engine/migrations/:migrationId` (`@ProjectScoped("read")`). Los errores posibles incluyen `ModelsUnavailableError` del preflight (`apps/api/src/modules/ai-analysis/llm/mdd-llm-preflight.util.ts:139-151`, que concatena `probe.reason` de cada modelo) y `SpecMigrationLiftError` con `lastError` (`spec-migration.service.ts:114`).
- Impacto: un colaborador SHARED (solo `read`) ve el texto crudo de los errores del proveedor configurado por el dueño: modelos, endpoints o base URL personalizados y, según el proveedor, fragmentos enmascarados de la API key en mensajes de «invalid key». El patrón ya existe en otros jobs MDD; esta ruta lo amplía.
- Remediación sugerida: persistir un código y un mensaje genérico para los lectores, y dejar el detalle del proveedor solo en logs del servidor o visible para el dueño (`createdById`).
- Alcanzable / explotable: alcanzable. No se verificó si algún proveedor configurado incluye fragmentos de la key en el error.

### [BAJA] ID-003 — Snapshots de migraciones fallidas o canceladas sin retención

- Evidencia: `spec-engine-migration.service.ts:246` toma los snapshots (MDD, SPEC, `systemSpecGraph`, `architectureGraph`, `documentAst` completos por etapa) antes del LLM, y `pruneOldMigrations` (líneas 762-777) solo se invoca al terminar con éxito (línea 288). Las filas `FAILED`/`CANCELLED` y sus snapshots quedan indefinidamente.
- Impacto: crecimiento de la BD sin tope. Un ciclo migrate → fallo (ver ID-004) o migrate → cancel repetido añade cada vez una copia íntegra de los documentos. Solo lo puede provocar el dueño (`spend`), así que el impacto es de costo y almacenamiento, no de acceso.
- Remediación sugerida: podar también en las rutas de fallo y cancelación (o con un job periódico), y fijar un tope de tamaño o un límite de migraciones por proyecto y día.
- Alcanzable / explotable: sí (solo el dueño).

### [BAJA] ID-004 — La elegibilidad acepta un PAG que el lift luego rechaza (gasto de LLM y snapshots en vano)

- Evidencia: `apps/api/src/modules/projects/spec-engine-migration.util.ts:70-80` (`readStagePag`) acepta `architectureGraph` o, como fallback, `documentAst`. En cambio, `spec-migration.service.ts:330` (`parsePag(stage.architectureGraph)`) solo usa la columna dedicada y además exige `validateProjectArchitectureGraph`, que el preview no aplica.
- Impacto: un proyecto que pasa `preview`/`start` puede fallar en la etapa N después de tomar los snapshots y de pagar el lift y el auditor de las etapas 1..N-1. Es gasto de créditos del dueño que se puede repetir, y alimenta ID-003.
- Remediación sugerida: usar el mismo predicado (incluida la integridad referencial) en `evaluateMigrationBlockers` y en `buildSpec`, y validar todas las etapas antes de la primera llamada LLM.
- Alcanzable / explotable: sí, verificado por lectura de código. No se reprodujo.

### [BAJA] ID-005 — Sin tope de costo ni de frecuencia propio para `spend` de migración

- Evidencia: `POST :id/spec-engine/migrate` solo restringe la concurrencia (índice único parcial `SpecEngineMigration_project_active_key`, `migration.sql:55-56`). Cada etapa con MDD hace un lift (≤16 384 tokens de salida, prompt de hasta unos 110 000 caracteres) más una llamada al auditor, sin presupuesto acumulado por migración. No hay throttling en la API (no se encontró `@Throttle`/`ThrottlerGuard`), y `mode: "clone"` crea una copia completa del proyecto en cada intento.
- Impacto: un dueño, o un token suyo filtrado, puede encadenar migraciones o clones y consumir créditos y almacenamiento. El impacto queda acotado al propio dueño por el nivel `spend`.
- Remediación sugerida: un presupuesto de tokens por migración (cortar si `tokenUsage` supera la estimación del preview × factor), un rate limit por usuario en migrate/rollback/clone y un tope de clones por proyecto.
- Alcanzable / explotable: sí (solo el dueño).

### [INFO] ID-006 — Candado de escritura parcial durante la migración

- Evidencia: `assertNotMigrating` cubre PATCH de proyecto y etapa, restore de snapshot, generate-deliverables(-delta), repair-sdd-gaps, tres puntos de `ai-analysis.service.ts` (1362, 1634, 3258) y `assertCanEnqueue`. Otras rutas de escritura de documentos de otros controllers no se revisaron una por una.
- Impacto: ninguno de seguridad. El CAS sobre `Stage.updatedAt` en `persist` (líneas 672-689) y en `runRollback` (líneas 374-395) evita escrituras perdidas, y una edición concurrente solo provoca un 409.
- Remediación sugerida: si se quiere un candado total, aplicarlo en un interceptor sobre `@ProjectScoped` con nivel ≥ `contribute`.

### [INFO] ID-007 — jobId determinista en migrate/rollback

- Evidencia: `spec-engine-migration.service.ts:332` y `:477` pasan `deliv-migrate-<projectId>-<migrationId>` y `deliv-rollback-…-<Date.now()>`, y `deliverables-queue.service.ts` ahora acepta `options.jobId`. El comentario original advertía que los ids secuenciales permitían leer jobs ajenos.
- Impacto: ninguno. Los ids componentes son UUID y el acceso a jobs se autoriza por el `projectId` del job (`apps/api/src/modules/projects/job-access.util.ts`, `assertJobAccess`), no por el secreto del id.
- Remediación sugerida: mantener ese invariante. Si `options.jobId` se abre a otros tipos de job, documentar que el id no es un control de acceso.

### [INFO] ID-008 — Contenido del MDD (prompt injection) en el lift y en el auditor

- Evidencia: el MDD y el BRD del usuario entran sin delimitación robusta (`spec-migration.service.ts:434-442`), y `JSON.stringify(spec)` va al auditor (línea 520). La salida se valida con zod (`specLiftSchema`) y `mergeLockedSpec` descarta cambios en entities/endpoints/services/stack y las referencias huérfanas. El auditor solo produce avisos.
- Impacto: limitado a los campos no congelados (scope, screens, invariants, security.rbacMatrix, infra, technicalMetadata). El vector de infra se reporta en ID-001. En el resto, el atacante (autor del MDD) ya controla el texto equivalente del MDD V1. El Markdown compilado inserta `inv.rule` sin escapar (`compile-spec-markdown.ts:102,283`), pero el visor ya renderiza MDD de autoría del usuario con la misma política (Mermaid `securityLevel: "loose"`, `apps/web/src/lib/mermaid-runtime.ts:36`), así que no hay vector nuevo.
- Remediación sugerida: envolver el MDD y el BRD en delimitadores explícitos con la instrucción de tratarlos como datos. Revisar por separado la decisión de `securityLevel: "loose"`.

## Verificado sin hallazgos

- **Guards de rutas nuevas**: `migration-preview`, `compiled`, `migrations`, `migrations/:migrationId` (`read`); `migrate` y `migrations/:migrationId/cancel` (`spend`, solo el dueño); `rollback` (`manage` sin `allowAdmin`, solo el dueño). JWT global por `APP_GUARD` (`apps/api/src/modules/projects/projects.controller.ts`, bloque de las líneas 597-649).
- **IDOR**: `get`, `cancel` y `assertRollbackAllowed` buscan con `{ id: migrationId, projectId }` antes de actuar. `runRollback` y `runJob` solo se alcanzan desde jobs encolados tras esa verificación. Los snapshots se crean con stages del propio proyecto.
- **Modo clone**: `cloneProject` usa `loadAccessibleProjectWithStages` y `getRequestUserId()`; la copia pertenece a quien la pide (que, por `spend`, es el dueño). El borrado ante fallo se limita al id de la copia.
- **Validación de body**: `startSpecEngineMigrationBodySchema` (`confirm: z.literal(true)`, `mode` enum) y `rollbackSpecEngineMigrationBodySchema` (`migrationId` string no vacía, `force` booleano opcional) en `packages/shared-types/src/spec-engine-migration.ts`.
- **Credenciales LLM**: el lift y el auditor usan el runtime de `project.userId` (el dueño), coherente con `spend`. No se usa el runtime del colaborador ni uno global.
- **SQL**: `packages/database/migrations/20261130120000_spec_engine_migration/migration.sql` y el bloque añadido a `safe-schema-sync.sql` son DDL estática e idempotente (sin `DROP`, `TRUNCATE`, `GRANT` ni SQL dinámico). FKs con `ON DELETE CASCADE` hacia Project/Stage. El índice único parcial garantiza una migración activa por proyecto.
- **Logs**: `SpecEngineMigrationService` solo registra el id de la migración, el ordinal y el conteo de tokens. No registra el contenido del MDD ni credenciales.
- **MCP**: `get_spec_engine_migration_preview` (`packages/mcp-server/src/tools/system-spec.tools.ts`) es de solo lectura, valida `projectId` con zod, usa `encodeURIComponent` y pasa por la API con el token del usuario. Migrar o revertir no se expone por MCP.
- **Web**: `MigrateEngineDialog`, `EngineMigrationNotices`, `V2CompiledDocPanel` y los hooks y utilidades nuevos no usan `dangerouslySetInnerHTML` ni `innerHTML`. `localStorage` solo guarda el descarte del banner.
- **Secretos en el diff**: no se encontraron credenciales literales en los archivos nuevos ni en los modificados del alcance.

## No auditado (y por qué)

- **Pruebas**: no se ejecutaron `route-coverage.spec.ts` ni `projects.access-wiring.spec.ts`. El repo usa `node scripts/run-tests.mjs` (node:test) y no vitest. El intento con vitest no encontró suites.
- **Ariadne**: no se consultó `trace_reachability`. La alcanzabilidad se confirmó leyendo el código.
- **Contenido real de errores del proveedor LLM** (ID-002): no se puede verificar sin ejecutar contra proveedores.
- **Trazas o observabilidad de prompts** (TokenUsage/trazas del contexto `spec-migration`): no se revisó si persisten el texto del prompt (que incluye el MDD) ni dónde.
- **Resto de bloques** (`secretos` del repo completo, `deps`, Dockerfile/compose de despliegue y Dokploy): fuera del alcance pedido.
