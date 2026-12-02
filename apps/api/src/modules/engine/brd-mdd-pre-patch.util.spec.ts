import { test } from "node:test";
import assert from "node:assert/strict";
import { patchMddFromBrdTraceability } from "./brd-mdd-pre-patch.util.js";
import { computeCrossDocumentConsistency } from "../ai-analysis/estimation/consistency.util.js";

const SAMPLE_BRD = `# BRD — Plataforma de Telemedicina

## 1. Contexto
Plataforma de consulta en línea para pacientes y especialistas.

## 2. Capacidades Funcionales del Producto

### 9 Continuidad de sesión y gestión de incidencias
- Continuidad de sesión tras reconexión de red y gestión de incidencias clínicas con registro auditable.
- Reasignación automática de consulta cuando el especialista sufre desconexión prolongada.

### Reglas de operación
- Penalización por cancelación tardía menor a dos horas antes del inicio programado.
`;

const SAMPLE_MDD_PARTIAL = `# MDD — Plataforma de Telemedicina

## 1. Contexto y Alcance
Sistema de sesiones de videoconsulta para pacientes y especialistas.

## 4. Contratos de API
| Método | Ruta | Descripción |
| --- | --- | --- |
| POST | /api/v1/sessions | Iniciar sesión |

## 5. Lógica de Negocio
- El sistema registra cada sesión creada por un paciente autenticado.
`;

test("patchMddFromBrdTraceability cierra brechas parciales detectadas por computeCrossDocumentConsistency", () => {
  const before = computeCrossDocumentConsistency({
    brdContent: SAMPLE_BRD,
    mddContent: SAMPLE_MDD_PARTIAL,
  });
  assert.ok(before.gaps.length >= 2, `esperaba >= 2 gaps previos, obtuve ${before.gaps.length}`);
  assert.ok(
    before.gaps.some((g) => /continuidad de sesi[oó]n y gesti[oó]n de incidencias/i.test(g.concept)),
    "debe detectar cobertura parcial de la capacidad de continuidad/incidencias",
  );

  const patched = patchMddFromBrdTraceability(SAMPLE_MDD_PARTIAL, SAMPLE_BRD);
  assert.ok(patched.injected.length >= 2, "debe inyectar los conceptos faltantes en §1/§5");

  const after = computeCrossDocumentConsistency({
    brdContent: SAMPLE_BRD,
    mddContent: patched.markdown,
  });
  assert.equal(after.gaps.length, 0, `esperaba 0 gaps tras parchear, quedaron: ${after.gaps.map((g) => g.concept).join("; ")}`);
  assert.equal(after.score, 100);
  assert.ok(!/### BRD — /.test(patched.markdown), "no debe generar headings H3 truncados por ítem");
  assert.ok(patched.markdown.includes("### Trazabilidad BRD"), "debe agrupar bajo ### Trazabilidad BRD");
});

test("patchMddFromBrdTraceability no corta palabras a la mitad en requisitos largos", () => {
  const longBrd = `# BRD — SaaS IA

## 2. Capacidades Funcionales del Producto

### Suscripciones y credenciales
- Activación automática de la suscripción y habilitación de funcionalidades premium al confirmar el pago en Stripe.
- Almacenamiento seguro de credenciales sin posibilidad de lectura en texto plano desde la interfaz administrativa.
`;
  const patched = patchMddFromBrdTraceability(SAMPLE_MDD_PARTIAL, longBrd);
  assert.ok(patched.markdown.includes("habilitación de funcionalidades"));
  assert.ok(patched.markdown.includes("posibilidad de lectura"));
  assert.ok(!patched.markdown.includes("habilitación de fu\n"));
  assert.ok(!patched.markdown.includes("posibilidad de lec\n"));
});
