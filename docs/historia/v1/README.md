# Archivo Histórico — The Forge v1

Este directorio conserva documentación histórica, planes completados, auditorías de calidad de la era **v1** y propuestas superadas por la arquitectura **The Forge v2**.

> **¿Buscas la documentación vigente?** Ve a [`docs/v2/README.md`](../../v2/README.md) y [`docs/THEFORGE-DOC-CONSUMPTION-GUIDE.md`](../../THEFORGE-DOC-CONSUMPTION-GUIDE.md).

## Qué se archivó aquí

| Carpeta / Archivo | Contenido | Motivo de archivo |
|-------------------|-----------|-------------------|
| [`THE-FORGE-V1-RELEASE.md`](./THE-FORGE-V1-RELEASE.md) | Release v1.0.0 (2026-07-15), cascada de 11 entregables y W4 post-pass | Superado por el motor `V2` (`SystemSpecGraph` + `mdd-graph-v2`) |
| [`AUDITORIA-V2-DOCS.md`](./AUDITORIA-V2-DOCS.md), [`PROPUESTA-CAMBIOS-THEFORGE.md`](./PROPUESTA-CAMBIOS-THEFORGE.md) | Auditoría piloto Microservice Copilot (2026-07-16) | Problemas sistémicos resueltos por compiladores deterministas en v2 |
| [`FORMATTER_IMPROVEMENT_PLAN.md`](./FORMATTER_IMPROVEMENT_PLAN.md), [`rfc/001-document-engine-v2.md`](./rfc/001-document-engine-v2.md) | Formateador heurístico y RFC AST-patch Markdown | Reemplazado por `SystemSpecGraph` → compiladores deterministas |
| [`GOD-REFACTOR.md`](./GOD-REFACTOR.md), [`god-refactor-baseline.json`](./god-refactor-baseline.json) | Diagnóstico histórico de refactorización (2026-07-19) | Baseline histórico |
| [`MODULARIZATION-LICENSING.md`](./MODULARIZATION-LICENSING.md) | Análisis estratégico inicial de modularización | Sustituido por `PLUGINS.md`, `ARCHITECTURE_PLUGINS.md` y `LICENSE_PORTAL_SPEC.md` |
| [`TASKS-OPENROUTER-MODELS.md`](./TASKS-OPENROUTER-MODELS.md), [`TASKS-ROL-EN-SDD.md`](./TASKS-ROL-EN-SDD.md), [`speckit-vs-theforge.md`](./speckit-vs-theforge.md) | Guías v1 de Tasks y comparativa spec-kit | Sustituido por `docs/v2/ENTREGABLES-Y-HANDOFF-V2.md` y `docs/THEFORGE-DOC-CONSUMPTION-GUIDE.md` |
| [`implementation-scope.md`](./implementation-scope.md), [`legacy-coverage-analysis.md`](./legacy-coverage-analysis.md), [`navigation-map-spec.md`](./navigation-map-spec.md), [`PR-legacy-tools.txt`](./PR-legacy-tools.txt) | Notas de diseño iniciales de Legacy / Navigation Map | Implementación consolidada; ver `docs/notebooklm/LEGACY-*` y `docs/v2/` |
| [`plans/`](./plans/) | Planes de implementación v1 (`PLAN-BROWNFIELD-*`, `PLAN-CASCADE-90-ACCURACY.md`, etc.) | Planes históricos ya ejecutados o superados |
| [`archive/`](./archive/) | Archivo previo de planes AI Evolution, Legacy v2, Planner-Executor | Consolidado bajo `docs/historia/v1/` |
| [`notebooklm/`](./notebooklm/) | Propuestas de flujo MDD, planes iniciales (`PLAN-*`), `stitch-master-prompt.md`, `ui-spec.md`, notas | Notas históricas de exploración |
| [`recovery/`](./recovery/) | Incidentes históricos de recuperación (`dbga-obp-recovery-2026-05-26*`) | Registro histórico de incidentes |
