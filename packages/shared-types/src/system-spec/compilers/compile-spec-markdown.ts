import type { SystemSpecGraph } from "../system-spec-graph.schema.js";
import { compileDataContract, resolveOrmAdapter } from "./compile-data-contract.js";
import { compileSystemSpecToMermaidEr } from "./compile-mermaid-er.js";

function sanitizeCell(raw: string): string {
  return raw.replace(/\|/g, "-").replace(/\r?\n+/g, " ").trim();
}

function formatEndpointAuth(authRequired: boolean, rolesAllowed: readonly string[]): string {
  if (!authRequired) return "Pública";
  return rolesAllowed.length > 0 ? `JWT (${rolesAllowed.join(", ")})` : "JWT";
}

/**
 * Compila `SPEC.md` v2 conciso: visión, alcance In/Out-of-Scope, actores, stack fijado,
 * ADRs, invariantes + Gherkin, matriz RBAC, envVars y punteros a `contracts/` sin repetir DDL/OpenAPI.
 */
export function compileSystemSpecToSpecMd(spec: SystemSpecGraph): string {
  const adapter = resolveOrmAdapter(spec.stack?.orm);
  const lines: string[] = [
    `# ${spec.projectName} — SPEC.md`,
    "",
    `> Especificación ejecutiva v2 (${spec.version}) compilada determinísticamente desde SystemSpecGraph.`,
    "",
    "## Visión",
    "",
    spec.summary.trim() || `Sistema ${spec.projectName}.`,
  ];

  if (spec.technicalMetadata.length > 0) {
    lines.push("", `**Etiquetas técnicas:** ${spec.technicalMetadata.map((t) => `\`${t}\``).join(", ")}`);
  }

  lines.push("", "## Alcance", "", "### In-Scope", "");
  if (spec.scope.inScope.length > 0) {
    for (const item of spec.scope.inScope) {
      lines.push(`- ${item}`);
    }
  } else {
    lines.push("- Por definir.");
  }

  lines.push("", "### Out-of-Scope", "");
  if (spec.scope.outOfScope.length > 0) {
    for (const item of spec.scope.outOfScope) {
      lines.push(`- ${item}`);
    }
  } else {
    lines.push("- Sin exclusiones explícitas declaradas.");
  }

  lines.push("", "## Actores", "");
  if (spec.scope.actors.length > 0) {
    lines.push("| Actor | Descripción |", "|:------|:------------|");
    for (const actor of spec.scope.actors) {
      lines.push(`| \`${sanitizeCell(actor.name)}\` | ${sanitizeCell(actor.description || "—")} |`);
    }
  } else {
    lines.push("- Usuario autenticado estándar.");
  }

  lines.push(
    "",
    "## Stack Fijado",
    "",
    `- **Runtime:** ${spec.stack.runtime}`,
    `- **Backend:** ${spec.stack.backendFramework}`,
    `- **Frontend:** ${spec.stack.frontendFramework}`,
    `- **Base de datos:** ${spec.stack.database}`,
    `- **ORM / Persistencia:** ${spec.stack.orm} (\`${adapter.path}\`)`,
    `- **Package manager:** \`${spec.stack.packageManager}\``,
  );
  if (spec.stack.cache) lines.push(`- **Cache:** ${spec.stack.cache}`);
  if (spec.stack.queue) lines.push(`- **Cola / Async:** ${spec.stack.queue}`);

  if (spec.stack.packages.length > 0) {
    lines.push("", "| Paquete | Versión fijada | Propósito |", "|:--------|:---------------|:----------|");
    for (const pkg of spec.stack.packages) {
      lines.push(
        `| \`${sanitizeCell(pkg.name)}\` | \`${sanitizeCell(pkg.version)}\` | ${sanitizeCell(pkg.purpose || "—")} |`,
      );
    }
  }

  if (spec.adrs.length > 0) {
    lines.push("", "## Decisiones de Arquitectura (ADRs)", "");
    for (const adr of spec.adrs) {
      lines.push(
        `### ${adr.id}: ${adr.title}`,
        "",
        `- **Decisión:** ${adr.decision}`,
        `- **Justificación:** ${adr.rationale}`,
        "",
      );
    }
  }

  lines.push("", "## Invariantes de Negocio", "");
  if (spec.invariants.length > 0) {
    for (const inv of spec.invariants) {
      const entityHint = inv.entities.length > 0 ? ` (${inv.entities.join(", ")})` : "";
      lines.push(`### ${inv.id}: ${inv.title}${entityHint}`, "", `- **Regla:** ${inv.rule}`);
      if (inv.gherkin?.trim()) {
        lines.push("", "```gherkin", inv.gherkin.trim(), "```");
      }
      lines.push("");
    }
  } else {
    lines.push("- Sin invariantes registrados.", "");
  }

  lines.push(
    "## Seguridad y Matriz RBAC",
    "",
    `- **Estrategia de autenticación:** ${spec.security.authStrategy}`,
  );
  if (spec.security.rateLimiting) {
    lines.push(`- **Rate limiting:** ${spec.security.rateLimiting}`);
  }
  for (const note of spec.security.sensitiveDataNotes) {
    lines.push(`- **Nota de datos sensibles:** ${note}`);
  }

  if (spec.security.rbacMatrix.length > 0) {
    lines.push("", "| Rol | Recurso | Acciones |", "|:----|:--------|:---------|");
    for (const rule of spec.security.rbacMatrix) {
      lines.push(
        `| \`${sanitizeCell(rule.role)}\` | \`${sanitizeCell(rule.resource)}\` | ${rule.actions.map((a) => `\`${a}\``).join(", ")} |`,
      );
    }
  }

  lines.push("", "## Variables de Entorno e Infraestructura", "");
  lines.push(`- **Health check:** \`${spec.infra.healthCheckPath}\``);
  if (spec.infra.deploymentTarget) {
    lines.push(`- **Target de despliegue:** ${spec.infra.deploymentTarget}`);
  }
  if (spec.infra.envVars.length > 0) {
    lines.push("", "| Variable | Requerida | Ejemplo | Descripción |", "|:---------|:----------|:--------|:------------|");
    for (const ev of spec.infra.envVars) {
      lines.push(
        `| \`${sanitizeCell(ev.name)}\` | ${ev.required ? "Sí" : "No"} | \`${sanitizeCell(ev.example || "—")}\` | ${sanitizeCell(ev.description || "—")} |`,
      );
    }
  }

  lines.push(
    "",
    "## Contratos Ejecutables (SSOT)",
    "",
    `- **Modelo de datos:** [\`${adapter.path}\`](${adapter.path})`,
    "- **Contrato API (OpenAPI 3.1):** [`contracts/openapi.yaml`](contracts/openapi.yaml)",
  );
  if (spec.screens.length > 0) {
    lines.push("- **Pantallas UI:** [`design/pantallas.md`](design/pantallas.md)");
  }
  if (spec.infra.envVars.length > 0) {
    lines.push("- **Plantilla de entorno:** [`.env.example`](.env.example)");
  }
  if (spec.infra.services.length > 0) {
    lines.push("- **Orquestación local:** [`docker-compose.yml`](docker-compose.yml)");
  }

  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

/**
 * Compila el Master Design Document (MDD) canónico de 7 secciones desde `SystemSpecGraph`.
 */
export function compileSystemSpecToMdd7Sections(spec: SystemSpecGraph): string {
  const dataContract = compileDataContract(spec);
  const mermaidEr = compileSystemSpecToMermaidEr(spec).trimEnd();
  const fenceLang = dataContract.orm === "prisma" ? "prisma" : "sql";

  const lines: string[] = [
    `# Master Design Document — ${spec.projectName}`,
    "",
    `> Generado determinísticamente desde SystemSpecGraph (${spec.version}).`,
    "",
    "## 1. Contexto y Alcance",
    "",
    spec.summary.trim() || `Plataforma ${spec.projectName}.`,
    "",
    "### In-Scope",
    "",
    ...(spec.scope.inScope.length > 0 ? spec.scope.inScope.map((i) => `- ${i}`) : ["- Por definir."]),
    "",
    "### Out-of-Scope",
    "",
    ...(spec.scope.outOfScope.length > 0
      ? spec.scope.outOfScope.map((i) => `- ${i}`)
      : ["- Sin exclusiones declaradas."]),
    "",
    "### Actores",
    "",
  ];

  if (spec.scope.actors.length > 0) {
    lines.push("| Actor | Descripción |", "|:------|:------------|");
    for (const actor of spec.scope.actors) {
      lines.push(`| \`${sanitizeCell(actor.name)}\` | ${sanitizeCell(actor.description || "—")} |`);
    }
  } else {
    lines.push("- Usuario estándar.");
  }

  lines.push(
    "",
    "## 2. Arquitectura y Stack",
    "",
    `- **Runtime:** ${spec.stack.runtime}`,
    `- **Backend:** ${spec.stack.backendFramework}`,
    `- **Frontend:** ${spec.stack.frontendFramework}`,
    `- **Base de datos:** ${spec.stack.database}`,
    `- **ORM:** ${spec.stack.orm}`,
    `- **Package manager:** \`${spec.stack.packageManager}\``,
  );
  if (spec.stack.cache) lines.push(`- **Cache:** ${spec.stack.cache}`);
  if (spec.stack.queue) lines.push(`- **Cola:** ${spec.stack.queue}`);

  if (spec.stack.packages.length > 0) {
    lines.push("", "### Dependencias Fijadas", "", "| Paquete | Versión | Propósito |", "|:--------|:--------|:----------|");
    for (const pkg of spec.stack.packages) {
      lines.push(
        `| \`${sanitizeCell(pkg.name)}\` | \`${sanitizeCell(pkg.version)}\` | ${sanitizeCell(pkg.purpose || "—")} |`,
      );
    }
  }

  if (spec.services.length > 0) {
    lines.push("", "### Módulos y Servicios", "", "| Servicio | Capa | Endpoints | Dependencias |", "|:---------|:-----|:----------|:-------------|");
    for (const svc of spec.services) {
      lines.push(
        `| \`${sanitizeCell(svc.name)}\` | \`${svc.layer}\` | ${sanitizeCell(svc.handledEndpoints.join(", ") || "—")} | ${sanitizeCell(svc.dependencies.join(", ") || "—")} |`,
      );
    }
  }

  if (spec.adrs.length > 0) {
    lines.push("", "### Decisiones de Arquitectura (ADRs)", "");
    for (const adr of spec.adrs) {
      lines.push(`- **${adr.id} (${adr.title}):** ${adr.decision} — *${adr.rationale}*`);
    }
  }

  lines.push(
    "",
    "## 3. Modelo de Datos",
    "",
    `Contrato canónico (\`${dataContract.path}\`):`,
    "",
    `\`\`\`${fenceLang}`,
    dataContract.content.trimEnd() || `// Sin entidades definidas`,
    "```",
    "",
    "### Diagrama Entidad-Relación",
    "",
    "```mermaid",
    mermaidEr,
    "```",
    "",
    "## 4. Contratos de API",
    "",
    "| Método | Ruta | Descripción | Auth | Entidad |",
    "|:-------|:-----|:------------|:-----|:--------|",
  );

  if (spec.endpoints.length > 0) {
    for (const ep of spec.endpoints) {
      const desc = sanitizeCell(ep.description || `Operación ${ep.method}`);
      const auth = formatEndpointAuth(ep.authRequired, ep.rolesAllowed);
      const entity = sanitizeCell(ep.targetEntity || "—");
      lines.push(`| ${ep.method} | \`${sanitizeCell(ep.path)}\` | ${desc} | ${auth} | ${entity} |`);
    }
  } else {
    lines.push(`| GET | \`${sanitizeCell(spec.infra.healthCheckPath)}\` | Health check del sistema | Pública | — |`);
  }

  lines.push("", "## 5. Lógica de Negocio y Pantallas", "", "### Invariantes de Negocio", "");
  if (spec.invariants.length > 0) {
    for (const inv of spec.invariants) {
      const ents = inv.entities.length > 0 ? ` — Entidades: ${inv.entities.join(", ")}` : "";
      lines.push(`#### ${inv.id}: ${inv.title}${ents}`, "", inv.rule);
      if (inv.gherkin?.trim()) {
        lines.push("", "```gherkin", inv.gherkin.trim(), "```");
      }
      lines.push("");
    }
  } else {
    lines.push("- Sin invariantes declarados.", "");
  }

  lines.push("### Pantallas", "");
  if (spec.screens.length > 0) {
    lines.push("| ID | Pantalla | Ruta | Auth | Entidades |", "|:---|:---------|:-----|:-----|:----------|");
    for (const scr of spec.screens) {
      lines.push(
        `| \`${sanitizeCell(scr.id)}\` | ${sanitizeCell(scr.name)} | \`${sanitizeCell(scr.route)}\` | ${scr.authRequired ? "Sí" : "Pública"} | ${sanitizeCell(scr.entities.join(", ") || "—")} |`,
      );
    }
  } else {
    lines.push("- Sin pantallas UI declaradas.");
  }

  lines.push(
    "",
    "## 6. Seguridad y RBAC",
    "",
    `- **Estrategia:** ${spec.security.authStrategy}`,
  );
  if (spec.security.rateLimiting) {
    lines.push(`- **Rate limiting:** ${spec.security.rateLimiting}`);
  }
  for (const note of spec.security.sensitiveDataNotes) {
    lines.push(`- **Datos sensibles:** ${note}`);
  }
  if (spec.security.rbacMatrix.length > 0) {
    lines.push("", "| Rol | Recurso | Acciones |", "|:----|:--------|:---------|");
    for (const rule of spec.security.rbacMatrix) {
      lines.push(
        `| \`${sanitizeCell(rule.role)}\` | \`${sanitizeCell(rule.resource)}\` | ${rule.actions.map((a) => `\`${a}\``).join(", ")} |`,
      );
    }
  }

  lines.push(
    "",
    "## 7. Infraestructura",
    "",
    `- **Health check:** \`${spec.infra.healthCheckPath}\``,
  );
  if (spec.infra.deploymentTarget) {
    lines.push(`- **Target de despliegue:** ${spec.infra.deploymentTarget}`);
  }
  if (spec.infra.services.length > 0) {
    lines.push("", "### Servicios", "", "| Servicio | Imagen | Puertos |", "|:---------|:-------|:--------|");
    for (const svc of spec.infra.services) {
      lines.push(
        `| \`${sanitizeCell(svc.name)}\` | \`${sanitizeCell(svc.image)}\` | ${sanitizeCell(svc.ports.join(", ") || "—")} |`,
      );
    }
  }
  if (spec.infra.envVars.length > 0) {
    lines.push("", "### Variables de Entorno", "", "| Variable | Requerida | Ejemplo | Descripción |", "|:---------|:----------|:--------|:------------|");
    for (const ev of spec.infra.envVars) {
      lines.push(
        `| \`${sanitizeCell(ev.name)}\` | ${ev.required ? "Sí" : "No"} | \`${sanitizeCell(ev.example || "—")}\` | ${sanitizeCell(ev.description || "—")} |`,
      );
    }
  }

  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}
