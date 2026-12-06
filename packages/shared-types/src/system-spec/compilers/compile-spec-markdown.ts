import type { OpenApiJsonSchema, PagEntity } from "../../project-architecture-graph.js";
import type { SystemSpecProjectionMeta } from "../distribution.js";
import type { SystemSpecGraph } from "../system-spec-graph.schema.js";
import { compileDataContract, resolveOrmAdapter } from "./compile-data-contract.js";
import { compileSystemSpecToMermaidEr } from "./compile-mermaid-er.js";
import { collectErrorCatalog, renderErrorCatalogTable } from "../error-catalog.js";
import { collectExternalRefs, collectOpenItems, parseEventDecision, partitionAdrsAndEvents } from "../adr-events.js";

function glossaryLine(ent: PagEntity): string {
  const desc = ent.description?.trim()
    ? sanitizeCell(ent.description)
    : `Entidad persistente (\`${sanitizeCell(ent.tableName || ent.name.toLowerCase())}\`) con campos clave: ${ent.fields
        .slice(0, 5)
        .map((f) => `\`${f.name}\``)
        .join(", ")}.`;
  return `- **${sanitizeCell(ent.name)}:** ${desc}`;
}

function sanitizeCell(raw: string): string {
  return raw.replace(/\|/g, "-").replace(/\r?\n+/g, " ").trim();
}

function formatEndpointAuth(authRequired: boolean, rolesAllowed: readonly string[]): string {
  if (!authRequired) return "Pública";
  return rolesAllowed.length > 0 ? `JWT (${rolesAllowed.join(", ")})` : "JWT";
}

function sampleValueForFieldType(fieldName: string, fieldType: string): unknown {
  const n = fieldName.toLowerCase();
  const t = fieldType.toLowerCase();
  if (n.includes("email")) return "user@example.com";
  if (n === "id" || n.endsWith("_id") || t.includes("uuid")) return "00000000-0000-4000-8000-000000000001";
  if (t.includes("bool")) return true;
  if (t.includes("decimal") || t.includes("numeric") || t.includes("float") || t.includes("double")) return 10.5;
  if (t.includes("int") || t.includes("number")) return 1;
  if (t.includes("date") || t.includes("time") || n.endsWith("_at")) return "2026-01-01T00:00:00Z";
  if (t.includes("json")) return {};
  return "string";
}

function sampleFromOpenApiSchema(schema: OpenApiJsonSchema, depth = 0): unknown {
  if (depth > 3) return {};
  if (schema.example !== undefined) return schema.example;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
  if (schema.properties && Object.keys(schema.properties).length > 0) {
    const out: Record<string, unknown> = {};
    for (const [key, prop] of Object.entries(schema.properties).slice(0, 10)) {
      out[key] = sampleFromOpenApiSchema(prop, depth + 1);
    }
    return out;
  }
  if (schema.type === "array") {
    return schema.items ? [sampleFromOpenApiSchema(schema.items, depth + 1)] : [];
  }
  if (schema.type === "boolean") return true;
  if (schema.type === "integer") return 1;
  if (schema.type === "number") return 10.5;
  if (schema.type === "null") return null;
  if (schema.type === "object") return {};
  if (schema.format === "uuid") return "00000000-0000-4000-8000-000000000001";
  if (schema.format === "email") return "user@example.com";
  if (schema.format === "date-time") return "2026-01-01T00:00:00Z";
  return "string";
}

function sampleFromEntity(entity: PagEntity, mode: "request" | "response"): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const autoRequestSkip = new Set(["id", "created_at", "updated_at", "deleted_at"]);
  for (const field of entity.fields) {
    const lower = field.name.toLowerCase();
    if (mode === "request" && autoRequestSkip.has(lower)) continue;
    if (mode === "response" && (lower.endsWith("_encrypted") || lower.includes("password_hash") || lower.includes("secret"))) {
      continue;
    }
    out[field.name] = sampleValueForFieldType(field.name, field.type);
    if (Object.keys(out).length >= 8) break;
  }
  if (Object.keys(out).length === 0) {
    out.id = "00000000-0000-4000-8000-000000000001";
  }
  return out;
}

/**
 * Compila `SPEC.md` v2 conciso: visión, alcance In/Out-of-Scope, actores, stack fijado,
 * ADRs, invariantes + Gherkin, matriz RBAC, envVars y punteros a `contracts/` sin repetir DDL/OpenAPI.
 */
/** Carpeta raíz del backend según el runtime declarado (convención: `app/` en Python, `src/` en el resto). */
function backendRootFor(runtime: string): string {
  return /python/i.test(runtime) ? "app" : "src";
}

/**
 * Árbol de carpetas sugerido, derivado de las capas de los módulos. El grafo no define rutas: es una
 * convención por capa (módulos, workers, integraciones, superficies web), no un contrato.
 * Sustituye lo único propio que aportaba el Blueprint de V1.
 */
function compileSuggestedFolderStructure(spec: SystemSpecGraph): string[] {
  const names = (layer: string) => spec.services.filter((s) => s.layer === layer).map((s) => sanitizeCell(s.name));
  const groups: Array<{ dir: string; items: string[] }> = [
    { dir: "modules", items: names("backend_module") },
    { dir: "workers", items: names("worker_queue") },
    { dir: "integrations", items: names("gateway") },
  ].filter((g) => g.items.length > 0);
  const frontends = names("frontend_surface");
  if (groups.length === 0 && frontends.length === 0) return [];

  const tree: string[] = [];
  if (groups.length > 0) {
    tree.push(`${backendRootFor(spec.stack.runtime)}/`);
    groups.forEach((g, gi) => {
      const lastGroup = gi === groups.length - 1;
      tree.push(`${lastGroup ? "└──" : "├──"} ${g.dir}/`);
      const pad = lastGroup ? "    " : "│   ";
      g.items.forEach((name, i) => tree.push(`${pad}${i === g.items.length - 1 ? "└──" : "├──"} ${name}/`));
    });
  }
  frontends.forEach((name) => tree.push(`${name}/`));

  return [
    "",
    "### Estructura de carpetas sugerida",
    "",
    "> Derivada de las capas de los módulos; el grafo no define rutas. Es una convención sugerida, ajústala al stack.",
    "",
    "```text",
    ...tree,
    "```",
  ];
}

function compileDistributionSection(
  spec: SystemSpecGraph,
  headingLevel: "##" | "###",
  projection?: SystemSpecProjectionMeta,
): string[] {
  const dist = spec.distribution;
  if (!dist || !dist.enabled) return [];

  const sub = headingLevel === "##" ? "###" : "####";
  const lines: string[] = [
    "",
    `${headingLevel} ${headingLevel === "##" ? "Distribución y Frontera de Extensión" : "Frontera de Distribución y Puntos de Extensión"}`,
    "",
  ];

  if (projection) {
    lines.push(
      `- **Edición compilada:** \`${sanitizeCell(projection.edition.id)}\` (${sanitizeCell(projection.edition.name)})`,
      `- **Licencia:** \`${sanitizeCell(projection.edition.license)}\``,
      `- **Modo de compilación:** \`${projection.effectiveMode}\``,
    );
    if (projection.edition.repoHint) {
      lines.push(`- **Repositorio sugerido:** \`${sanitizeCell(projection.edition.repoHint)}\``);
    }
    if (projection.includedEditions.length > 1) {
      lines.push(`- **Ediciones incluidas:** ${projection.includedEditions.map((e) => `\`${sanitizeCell(e)}\``).join(", ")}`);
    }
  } else {
    lines.push(
      `- **Edición por defecto (núcleo base):** \`${sanitizeCell(dist.defaultEdition)}\``,
      "",
      `${sub} Ediciones declaradas`,
      "",
      "| Edición | Nombre | Licencia | Extiende | Repositorio |",
      "|:--------|:-------|:---------|:---------|:------------|",
    );
    for (const ed of dist.editions) {
      lines.push(
        `| \`${sanitizeCell(ed.id)}\` | ${sanitizeCell(ed.name)} | \`${sanitizeCell(ed.license)}\` | ${sanitizeCell(ed.extends.join(", ") || "—")} | ${sanitizeCell(ed.repoHint || "—")} |`,
      );
    }
  }

  if (dist.extensionPoints.length > 0) {
    const showAllowed = !projection || dist.extensionPoints.some((xp) => xp.allowedEditions.length > 0);
    lines.push("", `${sub} Puntos de extensión declarados`, "");
    if (showAllowed) {
      lines.push(
        "| ID | Nombre | Módulo anfitrión | Tipo | Contrato | Ediciones |",
        "|:---|:-------|:-----------------|:-----|:---------|:----------|",
      );
      for (const xp of dist.extensionPoints) {
        lines.push(
          `| \`${sanitizeCell(xp.id)}\` | ${sanitizeCell(xp.name)} | \`${sanitizeCell(xp.hostService)}\` | \`${xp.kind}\` | ${sanitizeCell(xp.contract)} | ${sanitizeCell(xp.allowedEditions.join(", ") || "—")} |`,
        );
      }
    } else {
      lines.push(
        "| ID | Nombre | Módulo anfitrión | Tipo | Contrato |",
        "|:---|:-------|:-----------------|:-----|:---------|",
      );
      for (const xp of dist.extensionPoints) {
        lines.push(
          `| \`${sanitizeCell(xp.id)}\` | ${sanitizeCell(xp.name)} | \`${sanitizeCell(xp.hostService)}\` | \`${xp.kind}\` | ${sanitizeCell(xp.contract)} |`,
        );
      }
    }
  }

  if (projection?.deltaExtensions) {
    const { entityFieldExtensions, baseContractsReferenced } = projection.deltaExtensions;
    if (entityFieldExtensions.length > 0) {
      lines.push(
        "",
        `${sub} Extensiones sobre entidades base (delta)`,
        "",
        "| Entidad base | Edición base | Campos añadidos |",
        "|:-------------|:-------------|:----------------|",
      );
      for (const ext of entityFieldExtensions) {
        const fieldsList = ext.addedFields.map((f) => `\`${sanitizeCell(f.name)}: ${sanitizeCell(f.type)}\``).join(", ");
        lines.push(`| \`${sanitizeCell(ext.entityName)}\` | \`${sanitizeCell(ext.baseEdition)}\` | ${fieldsList} |`);
      }
    }
    const hasBaseRefs =
      baseContractsReferenced.entities.length > 0 ||
      baseContractsReferenced.services.length > 0 ||
      baseContractsReferenced.extensionPoints.length > 0;
    if (hasBaseRefs) {
      lines.push("", `${sub} Contratos heredados del paquete base`, "");
      if (baseContractsReferenced.entities.length > 0) {
        lines.push(`- **Entidades base referenciadas:** ${baseContractsReferenced.entities.map((e) => `\`${sanitizeCell(e)}\``).join(", ")}`);
      }
      if (baseContractsReferenced.services.length > 0) {
        lines.push(`- **Servicios base referenciados:** ${baseContractsReferenced.services.map((s) => `\`${sanitizeCell(s)}\``).join(", ")}`);
      }
      if (baseContractsReferenced.extensionPoints.length > 0) {
        lines.push(`- **Puntos de extensión implementados:** ${baseContractsReferenced.extensionPoints.map((x) => `\`${sanitizeCell(x)}\``).join(", ")}`);
      }
    }
  }

  return lines;
}

export function compileSystemSpecToSpecMd(
  spec: SystemSpecGraph,
  opts?: { projection?: SystemSpecProjectionMeta },
): string {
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

  const { adrs, events } = partitionAdrsAndEvents(spec);

  if (spec.services.length > 0) {
    lines.push("", "## Módulos y Contextos", "", "| Módulo | Capa | Depende de |", "|:-------|:-----|:-----------|");
    for (const svc of spec.services) {
      lines.push(`| \`${sanitizeCell(svc.name)}\` | \`${svc.layer}\` | ${sanitizeCell(svc.dependencies.join(", ") || "—")} |`);
    }
    lines.push(...compileSuggestedFolderStructure(spec));
  }

  lines.push(...compileDistributionSection(spec, "##", opts?.projection));

  if (spec.entities.length > 0) {
    lines.push("", "## Glosario de Dominio", "");
    for (const ent of spec.entities.slice(0, 15)) lines.push(glossaryLine(ent));
  }

  if (adrs.length > 0) {
    lines.push("", "## Decisiones de Arquitectura (ADRs)", "");
    for (const adr of adrs) {
      lines.push(
        `### ${adr.id}: ${adr.title}`,
        "",
        `- **Decisión:** ${adr.decision}`,
        `- **Justificación:** ${adr.rationale}`,
        "",
      );
    }
  }

  if (events.length > 0) {
    lines.push("", "## Eventos de Dominio", "");
    for (const ev of events) {
      lines.push(`### ${ev.id}: ${ev.title}`, "");
      for (const part of parseEventDecision(ev.decision)) lines.push(`- **${part.label}:** ${part.text}`);
      if (ev.rationale.trim()) lines.push(`- **Propósito:** ${ev.rationale}`);
      lines.push("");
    }
  }

  const openItems = collectOpenItems(spec);
  const externalRefs = collectExternalRefs(spec);
  if (openItems.length > 0 || externalRefs.length > 0) {
    lines.push("", "## Supuestos y Decisiones Abiertas", "");
    for (const it of openItems) lines.push(`- **${it.source}:** ${it.text}`);
    if (externalRefs.length > 0) {
      lines.push(
        "",
        `**Referencias a documentos externos no definidas en este grafo:** ${externalRefs.join(", ")}.`,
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

  const errorCatalog = collectErrorCatalog(spec);
  if (errorCatalog.length > 0) {
    lines.push("## Catálogo de Errores", "", ...renderErrorCatalogTable(errorCatalog), "");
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
export function compileSystemSpecToMdd7Sections(
  spec: SystemSpecGraph,
  opts?: { projection?: SystemSpecProjectionMeta },
): string {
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

  if (spec.services.length > 0) {
    lines.push("", "### Mapa de contextos delimitados (DDD)", "");
    for (const svc of spec.services) {
      const deps = svc.dependencies.length > 0 ? ` — Depende de: ${svc.dependencies.join(", ")}` : "";
      lines.push(`- **\`${sanitizeCell(svc.name)}\`** (\`${svc.layer}\`)${deps}`);
    }
  }

  if (spec.entities.length > 0) {
    lines.push("", "### Glosario de dominio", "");
    for (const ent of spec.entities.slice(0, 15)) lines.push(glossaryLine(ent));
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

  lines.push(...compileDistributionSection(spec, "###", opts?.projection));

  const mddParts = partitionAdrsAndEvents(spec);
  if (mddParts.adrs.length > 0) {
    lines.push("", "### Decisiones de Arquitectura (ADRs)", "");
    for (const adr of mddParts.adrs) {
      lines.push(`- **${adr.id} (${adr.title}):** ${adr.decision} — *${adr.rationale}*`);
    }
  }
  if (mddParts.events.length > 0) {
    lines.push("", "### Eventos de Dominio", "");
    for (const ev of mddParts.events) {
      lines.push(`- **${ev.id} (${ev.title}):** ${ev.decision} — *${ev.rationale}*`);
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

    const entityByLowerName = new Map(spec.entities.map((e) => [e.name.toLowerCase(), e]));
    const payloadCandidates = [
      ...spec.endpoints.filter((ep) => ep.requestSchema != null || ep.responseSchema != null),
      ...spec.endpoints.filter(
        (ep) =>
          ep.requestSchema == null &&
          ep.responseSchema == null &&
          (ep.method === "POST" || ep.method === "PUT" || ep.method === "PATCH"),
      ),
    ].slice(0, 12);

    if (payloadCandidates.length > 0) {
      lines.push("", "### Contratos de Payload (Request / Response)", "");
      for (const ep of payloadCandidates) {
        const isWrite = ep.method === "POST" || ep.method === "PUT" || ep.method === "PATCH";
        const targetEntity = ep.targetEntity ? entityByLowerName.get(ep.targetEntity.toLowerCase()) : undefined;
        const reqPayload =
          ep.requestSchema != null
            ? sampleFromOpenApiSchema(ep.requestSchema)
            : isWrite && targetEntity
              ? sampleFromEntity(targetEntity, "request")
              : isWrite
                ? { data: {} }
                : undefined;
        const resPayload =
          ep.responseSchema != null
            ? sampleFromOpenApiSchema(ep.responseSchema)
            : targetEntity
              ? sampleFromEntity(targetEntity, "response")
              : { ok: true };
        const errorCodes = ep.errorCodes?.length ? ep.errorCodes.join(", ") : "400, 401, 403, 404, 500";

        lines.push(`#### ${ep.method} ${sanitizeCell(ep.path)}`, "");
        if (ep.description?.trim()) {
          lines.push(`${ep.description.trim()} — Códigos de error: \`${errorCodes}\`.`, "");
        } else {
          lines.push(`Códigos de error: \`${errorCodes}\`.`, "");
        }
        if (reqPayload !== undefined) {
          lines.push("**Request body:**", "", "```json", JSON.stringify(reqPayload, null, 2), "```", "");
        }
        lines.push("**Response body:**", "", "```json", JSON.stringify(resPayload, null, 2), "```", "");
      }
    }
  } else {
    lines.push(`| GET | \`${sanitizeCell(spec.infra.healthCheckPath)}\` | Health check del sistema | Pública | — |`);
  }

  lines.push("", "## 5. Lógica y Edge Cases", "", "### Invariantes de Negocio", "");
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

  const mddErrors = collectErrorCatalog(spec);
  if (mddErrors.length > 0) {
    lines.push("### Catálogo de Errores", "", ...renderErrorCatalogTable(mddErrors), "");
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
