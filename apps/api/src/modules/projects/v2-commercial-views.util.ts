import { partitionAdrsAndEvents, type SystemSpecGraph } from "@theforge/shared-types";

export type UnifiedViewFallbacks = {
  fallbackUseCases?: string | null;
  fallbackUserStories?: string | null;
};

const ANON_NAME = "Anónimo";
const ANON_DESC = "Visitante sin sesión iniciada";
const SYSTEM_NAME = "Sistema";
const SYSTEM_DESC = "Procesos automáticos internos (tareas programadas, jobs de retención y mantenimiento)";
const ANON_RE = /^(anonimo|anonymous|publico|public)$/;
const DENIED_ACTOR_RE = /^sin (grupo|rol)|no reconocid/;
const DENIED_SCREEN_RE = /denegad|forbidden|sin acceso/;
const JOB_ADR_RE = /\b(job|cron|barrido|programad|re-envoltura|archivad)/i;

function norm(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function clean(s: string | null | undefined): string {
  return (s ?? "").trim();
}

/** Vista comercial unificada Casos de Uso + Historias de Usuario (determinista). */
export function compileUnifiedUseCasesAndStoriesMarkdown(
  spec: SystemSpecGraph | null | undefined,
  opts?: UnifiedViewFallbacks,
): string {
  const out: string[] = ["# Casos de Uso e Historias de Usuario", ""];
  if (!spec) {
    const uc = clean(opts?.fallbackUseCases);
    const us = clean(opts?.fallbackUserStories);
    if (!uc && !us) {
      out.push("_Sin SystemSpecGraph disponible; genera la especificación para ver esta vista._", "");
      return out.join("\n");
    }
    if (uc) out.push("## Casos de Uso", "", uc, "");
    if (us) out.push("## Historias de Usuario", "", us, "");
    return out.join("\n");
  }

  const declaredActors = spec.scope?.actors ?? [];
  const endpoints = spec.endpoints ?? [];
  const invariants = spec.invariants ?? [];
  const screens = spec.screens ?? [];
  const workers = (spec.services ?? []).filter((s) => s.layer === "worker_queue");
  const jobAdrs = partitionAdrsAndEvents({ adrs: spec.adrs ?? [] }).adrs.filter((a) => JOB_ADR_RE.test(`${a.title} ${a.decision}`));

  // Actores: declarados + implícitos que usan los CU (Anónimo, roles RBAC no declarados, Sistema).
  const actorList: { name: string; description: string }[] = declaredActors.map((a) => ({
    name: a.name,
    description: a.description ?? "",
  }));
  const canonical = (raw: string): string => {
    const key = norm(raw);
    if (ANON_RE.test(key)) return ensureActor(ANON_NAME, ANON_DESC);
    const hit = actorList.find((a) => norm(a.name) === key);
    if (hit) return hit.name;
    const created = { name: raw.trim(), description: "" };
    actorList.push(created);
    return created.name;
  };
  const ensureActor = (name: string, description: string): string => {
    const hit = actorList.find((a) => norm(a.name) === norm(name));
    if (hit) return hit.name;
    actorList.push({ name, description });
    return name;
  };
  const rbacRoles = (spec.security?.rbacMatrix ?? []).map((r) => r.role);
  const defaultRoles = declaredActors.length ? declaredActors.map((a) => a.name) : ["Usuario"];

  const rolesOf = (ep: SystemSpecGraph["endpoints"][number]): string[] => {
    if (ep.rolesAllowed?.length) return ep.rolesAllowed.map(canonical);
    if (!ep.authRequired) return [ensureActor(ANON_NAME, ANON_DESC)];
    const base = [...new Set(rbacRoles.filter((r) => !ANON_RE.test(norm(r))))];
    return (base.length ? base : defaultRoles).map(canonical);
  };
  const epRoles = endpoints.map(rolesOf);

  // Frecuencia global de cada rol: el de menor frecuencia es el de menos privilegios.
  const roleFreq = new Map<string, number>();
  for (const roles of epRoles) for (const r of roles) roleFreq.set(r, (roleFreq.get(r) ?? 0) + 1);
  const leastPrivileged = (cands: string[]): string =>
    [...cands].sort((a, b) => (roleFreq.get(a) ?? 0) - (roleFreq.get(b) ?? 0))[0];

  const screenActor = (scr: SystemSpecGraph["screens"][number]): string => {
    if (!scr.authRequired) {
      const denied = actorList.find((a) => DENIED_ACTOR_RE.test(norm(a.name)));
      if (denied && DENIED_SCREEN_RE.test(norm(`${scr.name} ${scr.route}`))) return denied.name;
      return ensureActor(ANON_NAME, ANON_DESC);
    }
    const ents = new Set(scr.entities ?? []);
    const related = endpoints
      .map((ep, i) => ({ ep, roles: epRoles[i] }))
      .filter(({ ep }) => ep.authRequired && ep.targetEntity && ents.has(ep.targetEntity));
    const cands = [...new Set(related.flatMap((r) => r.roles))];
    if (cands.length) return leastPrivileged(cands);
    if (/^\/admin(\/|$)/.test(scr.route)) {
      const adminRoles = endpoints
        .map((ep, i) => ({ ep, roles: epRoles[i] }))
        .filter(({ ep }) => /^\/admin(\/|$)/.test(ep.path))
        .flatMap((r) => r.roles);
      if (adminRoles.length) return leastPrivileged([...new Set(adminRoles)]);
    }
    return defaultRoles[0];
  };
  const huActors = screens.map(screenActor);
  const systemActor = workers.length || jobAdrs.length ? ensureActor(SYSTEM_NAME, SYSTEM_DESC) : "";

  if (spec.summary) out.push(spec.summary, "");

  out.push("## Actores", "");
  if (actorList.length) for (const a of actorList) out.push(`- **${a.name}**${a.description ? `: ${a.description}` : ""}`);
  else out.push("- **Usuario**");
  out.push("");

  out.push("## Casos de Uso", "");
  let n = 0;
  for (const [i, ep] of endpoints.entries()) {
    n += 1;
    out.push(`### CU-${String(n).padStart(2, "0")}: ${ep.description || `${ep.method} ${ep.path}`}`);
    out.push(`- **Actores:** ${epRoles[i].join(", ")}`);
    out.push(`- **Interfaz:** \`${ep.method} ${ep.path}\``);
    if (ep.targetEntity) out.push(`- **Entidad:** ${ep.targetEntity}`);
    out.push(`- **Autenticación:** ${ep.authRequired ? "requerida" : "no requerida"}`);
    if (ep.errorCodes?.length) out.push(`- **Errores HTTP:** ${ep.errorCodes.join(", ")}`);
    out.push("");
  }
  if (n === 0) {
    const uc = clean(opts?.fallbackUseCases);
    out.push(uc || "_Sin endpoints definidos._", "");
  }
  if (workers.length) {
    out.push("### Casos de uso de sistema (procesos automáticos)", "");
    let s = 0;
    for (const w of workers) {
      s += 1;
      out.push(`#### CU-S${String(s).padStart(2, "0")}: Ejecución automática de ${w.name}`);
      out.push(`- **Actores:** ${systemActor}`);
      out.push(`- **Componente:** \`${w.name}\` (${w.layer})`);
      if (w.dependencies.length) out.push(`- **Dependencias:** ${w.dependencies.join(", ")}`);
      out.push("- **Autenticación:** no aplica (proceso interno)", "");
    }
  }
  if (jobAdrs.length) {
    out.push("### Procesos automáticos documentados en ADRs", "");
    for (const a of jobAdrs) out.push(`- **${a.id}** — ${a.title}`);
    out.push("");
  }

  out.push("## Historias de Usuario", "");
  let h = 0;
  for (const [i, scr] of screens.entries()) {
    h += 1;
    out.push(`### HU-${String(h).padStart(2, "0")}: ${scr.name}`);
    out.push(`Como **${huActors[i]}**, quiero acceder a **${scr.name}** (\`${scr.route}\`).`);
    if (scr.description) out.push(`- **Descripción:** ${scr.description}`);
    if (scr.entities?.length) out.push(`- **Entidades:** ${scr.entities.join(", ")}`);
    out.push("");
  }
  if (h === 0) {
    for (const e of spec.entities ?? []) {
      h += 1;
      out.push(`### HU-${String(h).padStart(2, "0")}: Gestionar ${e.name}`);
      out.push(`Como **${defaultRoles[0]}**, quiero gestionar **${e.name}**${e.description ? ` (${e.description})` : ""}.`, "");
    }
  }
  if (h === 0) {
    const us = clean(opts?.fallbackUserStories);
    out.push(us || "_Sin pantallas ni entidades definidas._", "");
  }

  if (endpoints.length && screens.length) {
    const huByEntity = (ent: string) =>
      screens.flatMap((scr, i) => (scr.entities?.includes(ent) ? [`HU-${String(i + 1).padStart(2, "0")}`] : []));
    const rows = endpoints.map((ep, i) => ({
      cu: `CU-${String(i + 1).padStart(2, "0")}`,
      ep,
      hus: ep.targetEntity ? huByEntity(ep.targetEntity) : [],
    }));
    const orphans = rows.filter((r) => r.hus.length === 0);
    if (orphans.length) {
      out.push("## Trazabilidad", "", "Casos de uso sin historia de usuario asociada por entidad (revisar si falta una pantalla o acción de UI):", "");
      for (const r of orphans) out.push(`- ${r.cu}: \`${r.ep.method} ${r.ep.path}\``);
      out.push("");
    }
  }

  if (invariants.length) {
    out.push("## Reglas de negocio y criterios de aceptación", "");
    for (const inv of invariants) {
      out.push(`- **${inv.id} — ${inv.title}:** ${inv.rule}`);
      if (inv.gherkin) out.push("", "  ```gherkin", ...inv.gherkin.split("\n").map((l) => `  ${l}`), "  ```");
    }
    out.push("");
  }
  return out.join("\n");
}
