import type { SystemSpecGraph } from "../system-spec-graph.schema.js";

function formatEnvValue(raw: string): string {
  const cleaned = raw.replace(/\r?\n/g, " ").trim();
  if (!cleaned) return "";
  if (/[\s#"'`]/.test(cleaned)) {
    return JSON.stringify(cleaned);
  }
  return cleaned;
}

function formatYamlScalar(raw: string): string {
  const cleaned = raw.replace(/\r?\n/g, " ").trim();
  if (cleaned === "" || /[:#\-\[\]{},"'\s]/.test(cleaned)) {
    return JSON.stringify(cleaned);
  }
  return cleaned;
}

/**
 * Compila `.env.example` desde `spec.infra.envVars`. Retorna `null` si está vacío.
 */
export function compileSystemSpecToEnvExample(spec: SystemSpecGraph): string | null {
  if (!spec.infra.envVars.length) return null;

  const lines: string[] = [`# Variables de entorno — ${spec.projectName}`, ""];
  for (const ev of spec.infra.envVars) {
    const reqTag = ev.required ? "required" : "optional";
    if (ev.description?.trim()) {
      lines.push(`# ${ev.description.trim()} (${reqTag})`);
    } else {
      lines.push(`# (${reqTag})`);
    }
    lines.push(`${ev.name}=${formatEnvValue(ev.example ?? "")}`);
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

/**
 * Compila `docker-compose.yml` desde `spec.infra.services`. Retorna `null` si está vacío.
 */
export function compileSystemSpecToDockerCompose(spec: SystemSpecGraph): string | null {
  if (!spec.infra.services.length) return null;

  const lines: string[] = ["services:"];
  for (const svc of spec.infra.services) {
    lines.push(`  ${svc.name}:`, `    image: ${svc.image}`, "    restart: unless-stopped");
    if (svc.ports.length > 0) {
      lines.push("    ports:");
      for (const port of svc.ports) {
        lines.push(`      - ${JSON.stringify(port)}`);
      }
    }
    const envEntries = Object.entries(svc.env ?? {}).sort(([a], [b]) => a.localeCompare(b));
    if (envEntries.length > 0) {
      lines.push("    environment:");
      for (const [key, val] of envEntries) {
        lines.push(`      ${key}: ${formatYamlScalar(val)}`);
      }
    }
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
