import type { SystemSpecGraph } from "@theforge/shared-types";

export type UnifiedViewFallbacks = {
  fallbackUseCases?: string | null;
  fallbackUserStories?: string | null;
};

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

  const actors = spec.scope?.actors ?? [];
  const actorNames = actors.length ? actors.map((a) => a.name) : ["Usuario"];
  const endpoints = spec.endpoints ?? [];
  const invariants = spec.invariants ?? [];
  const screens = spec.screens ?? [];

  if (spec.summary) out.push(spec.summary, "");

  out.push("## Actores", "");
  if (actors.length) for (const a of actors) out.push(`- **${a.name}**${a.description ? `: ${a.description}` : ""}`);
  else out.push("- **Usuario**");
  out.push("");

  out.push("## Casos de Uso", "");
  let n = 0;
  for (const ep of endpoints) {
    n += 1;
    const roles = ep.rolesAllowed?.length ? ep.rolesAllowed : actorNames;
    out.push(`### CU-${String(n).padStart(2, "0")}: ${ep.description || `${ep.method} ${ep.path}`}`);
    out.push(`- **Actores:** ${roles.join(", ")}`);
    out.push(`- **Interfaz:** \`${ep.method} ${ep.path}\``);
    if (ep.targetEntity) out.push(`- **Entidad:** ${ep.targetEntity}`);
    out.push(`- **Autenticación:** ${ep.authRequired ? "requerida" : "no requerida"}`, "");
  }
  if (n === 0) {
    const uc = clean(opts?.fallbackUseCases);
    out.push(uc || "_Sin endpoints definidos._", "");
  }

  out.push("## Historias de Usuario", "");
  let h = 0;
  for (const scr of screens) {
    h += 1;
    const actor = actorNames[0];
    out.push(`### HU-${String(h).padStart(2, "0")}: ${scr.name}`);
    out.push(`Como **${actor}**, quiero acceder a **${scr.name}** (\`${scr.route}\`)${scr.description ? ` para ${scr.description}` : ""}.`);
    if (scr.entities?.length) out.push(`- **Entidades:** ${scr.entities.join(", ")}`);
    out.push("");
  }
  if (h === 0) {
    for (const e of spec.entities ?? []) {
      h += 1;
      out.push(`### HU-${String(h).padStart(2, "0")}: Gestionar ${e.name}`);
      out.push(`Como **${actorNames[0]}**, quiero gestionar **${e.name}**${e.description ? ` (${e.description})` : ""}.`, "");
    }
  }
  if (h === 0) {
    const us = clean(opts?.fallbackUserStories);
    out.push(us || "_Sin pantallas ni entidades definidas._", "");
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
