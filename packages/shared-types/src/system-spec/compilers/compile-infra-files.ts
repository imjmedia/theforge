import type { SystemSpecGraph } from "../system-spec-graph.schema.js";

/**
 * @module compilers/compile-infra-files
 * Compila `docker-compose.yml` y `.env.example` desde `spec.infra`. Estos campos los genera el LLM a partir de
 * un MDD/BRD editable por colaboradores, así que se tratan como entrada NO confiable: todo valor se reduce a una
 * sola línea y los identificadores (servicio, imagen, claves de env) se sanean para que ninguna entrada pueda
 * introducir claves YAML nuevas (`privileged`, `volumes`, `ports`) ni variables de entorno ajenas.
 */

/** Saltos de línea y caracteres de control (incluye NEL, LS y PS de Unicode): rompen una línea YAML/.env. */
const LINE_BREAKS_AND_CONTROLS = /[\u0000-\u001f\u007f\u0085\u2028\u2029]+/g;

/** Reduce un texto a una sola línea (saltos y controles → espacio) y recorta los extremos. */
function singleLine(raw: string): string {
  return raw.replace(LINE_BREAKS_AND_CONTROLS, " ").trim();
}

/** Nombre de servicio compose válido: `^[a-zA-Z0-9][a-zA-Z0-9_.-]*$`. Devuelve `null` si no queda nada utilizable. */
export function sanitizeServiceName(raw: string): string | null {
  const cleaned = singleLine(raw).replace(/[^a-zA-Z0-9_.-]+/g, "-").replace(/^[^a-zA-Z0-9]+/, "");
  return cleaned || null;
}

/** Imagen sin espacios, saltos ni caracteres fuera de `[A-Za-z0-9_.\-/:@]`. Devuelve `null` si queda vacía. */
export function sanitizeImage(raw: string): string | null {
  const cleaned = raw.replace(/[^A-Za-z0-9_.\-/:@]+/g, "");
  return cleaned || null;
}

/** Clave de variable de entorno válida: `^[A-Za-z_][A-Za-z0-9_]*$`. Devuelve `null` si queda vacía. */
export function sanitizeEnvKey(raw: string): string | null {
  const cleaned = singleLine(raw).replace(/[^A-Za-z0-9_]+/g, "_");
  if (!cleaned) return null;
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

function formatEnvValue(raw: string): string {
  const cleaned = singleLine(raw);
  if (!cleaned) return "";
  if (/[\s#"'`$\\]/.test(cleaned)) {
    return JSON.stringify(cleaned);
  }
  return cleaned;
}

function formatYamlScalar(raw: string): string {
  const cleaned = singleLine(raw);
  if (cleaned === "" || !/^[A-Za-z0-9_./]+$/.test(cleaned)) {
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
    const name = sanitizeEnvKey(ev.name);
    if (!name) continue;
    const reqTag = ev.required ? "required" : "optional";
    const description = singleLine(ev.description ?? "");
    if (description) {
      lines.push(`# ${description} (${reqTag})`);
    } else {
      lines.push(`# (${reqTag})`);
    }
    lines.push(`${name}=${formatEnvValue(ev.example ?? "")}`);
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
    const name = sanitizeServiceName(svc.name);
    const image = sanitizeImage(svc.image);
    // Sin nombre o imagen utilizables no hay servicio compose válido: se omite en lugar de emitir YAML dudoso.
    if (!name || !image) continue;
    lines.push(`  ${name}:`, `    image: ${image}`, "    restart: unless-stopped");
    if (svc.ports.length > 0) {
      lines.push("    ports:");
      for (const port of svc.ports) {
        lines.push(`      - ${JSON.stringify(singleLine(port))}`);
      }
    }
    const envEntries = Object.entries(svc.env ?? {})
      .flatMap(([key, val]): Array<[string, string]> => {
        const safeKey = sanitizeEnvKey(key);
        return safeKey ? [[safeKey, val]] : [];
      })
      .sort(([a], [b]) => a.localeCompare(b));
    if (envEntries.length > 0) {
      lines.push("    environment:");
      for (const [key, val] of envEntries) {
        lines.push(`      ${key}: ${formatYamlScalar(val)}`);
      }
    }
  }
  if (lines.length === 1) return null;

  return `${lines.join("\n").trimEnd()}\n`;
}
