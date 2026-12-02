import { z } from "zod";

export const taskVerificationCommandKindSchema = z.enum([
  "schema",
  "typecheck",
  "test",
  "endpoint",
  "lint",
  "custom",
]);

export type TaskVerificationCommandKind = z.infer<typeof taskVerificationCommandKindSchema>;

export const taskVerificationCommandSchema = z.object({
  kind: taskVerificationCommandKindSchema,
  command: z.string().min(1),
  description: z.string().min(1),
});

export type TaskVerificationCommand = z.infer<typeof taskVerificationCommandSchema>;

export interface TaskVerificationEndpointHint {
  method?: string | null;
  path?: string | null;
  auth?: boolean | string | null;
  targetEntity?: string | null;
}

export interface TaskVerificationContext {
  orm?: string | null;
  packageManager?: string | null;
  language?: string | null;
  framework?: string | null;
  commands?: {
    test?: string | null;
    typecheck?: string | null;
  };
  endpoints?: readonly TaskVerificationEndpointHint[];
  baseUrl?: string;
}

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => v != null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function strArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((item) => str(item)).filter(Boolean);
}

function normalizeExistingCommands(raw: unknown): TaskVerificationCommand[] {
  if (!Array.isArray(raw)) return [];
  const out: TaskVerificationCommand[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) {
      out.push({
        kind: "custom",
        command: item.trim(),
        description: "Verificación declarada en la tarea",
      });
    } else if (isRec(item)) {
      const parsed = taskVerificationCommandSchema.safeParse({
        kind: item.kind ?? "custom",
        command: item.command,
        description: item.description ?? "Verificación declarada en la tarea",
      });
      if (parsed.success) out.push(parsed.data);
    }
  }
  return out;
}

function sanitizeShellToken(value: string): string {
  return value.replace(/[^a-zA-Z0-9._/:@=-]/g, "");
}

function resolveDefaultTestCommand(ctx: TaskVerificationContext): string {
  if (ctx.commands?.test?.trim()) return ctx.commands.test.trim();
  const lang = (ctx.language ?? "").toLowerCase();
  const fw = (ctx.framework ?? "").toLowerCase();
  if (lang.includes("python") || fw.includes("fastapi") || fw.includes("django")) return "pytest";
  if (lang.includes("go") || fw.includes("gin") || fw.includes("fiber")) return "go test ./...";
  const pm = (ctx.packageManager ?? "").toLowerCase();
  if (pm.includes("pnpm")) return "pnpm test";
  if (pm.includes("yarn")) return "yarn test";
  if (pm.includes("bun")) return "bun test";
  return "npm test";
}

function resolveDefaultTypecheckCommand(ctx: TaskVerificationContext): string {
  if (ctx.commands?.typecheck?.trim()) return ctx.commands.typecheck.trim();
  const lang = (ctx.language ?? "").toLowerCase();
  const fw = (ctx.framework ?? "").toLowerCase();
  if (lang.includes("python") || fw.includes("fastapi") || fw.includes("django")) return "mypy .";
  if (lang.includes("go") || fw.includes("gin") || fw.includes("fiber")) return "go vet ./...";
  const pm = (ctx.packageManager ?? "").toLowerCase();
  if (pm.includes("pnpm")) return "pnpm run typecheck";
  if (pm.includes("yarn")) return "yarn typecheck";
  if (pm.includes("bun")) return "bun run typecheck";
  return "npx tsc --noEmit";
}

function buildTargetedTestCommand(baseTestCmd: string, targetFiles: readonly string[], layer: string): string {
  const testFile = targetFiles.find((f) => /\.(spec|test)\.[a-z0-9]+$/i.test(f));
  if (testFile) {
    const safeFile = sanitizeShellToken(testFile);
    if (safeFile) {
      if (baseTestCmd.startsWith("pytest")) return `pytest ${safeFile}`;
      if (baseTestCmd.startsWith("npm test")) return `npm test -- ${safeFile}`;
      return `${baseTestCmd} ${safeFile}`;
    }
  }
  const sourceFile = targetFiles.find((f) => /\.(ts|tsx|js|jsx|py|go)$/i.test(f));
  if (sourceFile) {
    const stem = sanitizeShellToken(
      sourceFile
        .split("/")
        .pop()
        ?.replace(/\.(ts|tsx|js|jsx|py|go)$/i, "") ?? "",
    );
    if (stem && stem.length >= 3) {
      if (baseTestCmd.startsWith("pytest")) return `pytest -k ${stem}`;
      if (baseTestCmd.startsWith("go test")) return "go test ./...";
      if (baseTestCmd.startsWith("npm test")) return `npm test -- ${stem}`;
      return `${baseTestCmd} ${stem}`;
    }
  }
  if (layer.toLowerCase() === "qa") return baseTestCmd;
  return baseTestCmd;
}

function buildCurlSmokeCommand(ep: TaskVerificationEndpointHint, baseUrl: string): TaskVerificationCommand | null {
  const method = (ep.method ?? "GET").toUpperCase();
  const rawPath = str(ep.path);
  if (!rawPath) return null;
  const normalizedPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const concretePath = normalizedPath.replace(/:([a-zA-Z0-9_]+)/g, "test-$1").replace(/\{([a-zA-Z0-9_]+)\}/g, "test-$1");
  const safePath = sanitizeShellToken(concretePath);
  if (!safePath) return null;

  const needsAuth = Boolean(ep.auth) && String(ep.auth).toLowerCase() !== "none" && String(ep.auth).toLowerCase() !== "public";
  const authFlag = needsAuth ? ' -H "Authorization: Bearer $API_TOKEN"' : "";
  const bodyFlag = method === "POST" || method === "PUT" || method === "PATCH"
    ? ' -H "Content-Type: application/json" -d \'{}\''
    : "";

  return {
    kind: "endpoint",
    command: `curl -fsS -X ${method}${authFlag}${bodyFlag} "${baseUrl.replace(/\/+$/, "")}${safePath}"`,
    description: `Smoke check HTTP del contrato ${method} ${normalizedPath}`,
  };
}

/**
 * Deriva comandos mecánicos de verificación para una tarea a partir de la propia tarea,
 * el stack del proyecto y los endpoints/entidades asociados. Determinista y sin LLM.
 */
export function deriveTaskVerificationCommands(
  task: Record<string, unknown>,
  ctx: TaskVerificationContext = {},
): TaskVerificationCommand[] {
  const result: TaskVerificationCommand[] = [];
  const seen = new Set<string>();
  const push = (cmd: TaskVerificationCommand | null) => {
    if (!cmd || !cmd.command.trim()) return;
    const key = cmd.command.trim();
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ ...cmd, command: key });
  };

  // 1. Respetar comandos explícitos ya declarados en la tarea
  for (const existing of normalizeExistingCommands(task.verificationCommands ?? task.verification_commands)) {
    push(existing);
  }

  const title = str(task.title);
  const description = str(task.description);
  const layer = str(task.layer);
  const targetFiles = [
    ...strArray(task.targetFiles),
    ...strArray(task.target_files),
    ...strArray(task.targetFilesHint),
    ...strArray(task.filePaths),
  ];
  const targetEntities = [...strArray(task.targetEntities), ...strArray(task.target_entities)];
  const haystack = `${title} ${description} ${layer} ${targetFiles.join(" ")} ${targetEntities.join(" ")}`.toLowerCase();

  // 2. Verificación de esquema de datos cuando la tarea toca entidades/migraciones/prisma/sql
  const touchesSchema =
    targetEntities.length > 0 ||
    /\b(prisma|schema|migrat|entity|entidad|modelo|tabla|ddl|sql|database|bd)\b/i.test(haystack);
  const orm = (ctx.orm ?? "").toLowerCase();
  if (touchesSchema && orm.includes("prisma")) {
    push({
      kind: "schema",
      command: "npx prisma validate",
      description: "Validar integridad sintáctica y relacional del schema Prisma",
    });
  }

  // 3. Verificación de tipos / análisis estático
  const typecheckCmd = resolveDefaultTypecheckCommand(ctx);
  if (typecheckCmd) {
    push({
      kind: "typecheck",
      command: typecheckCmd,
      description: "Verificar tipado estático y compilación sin errores",
    });
  }

  // 4. Pruebas unitarias / integración focalizadas
  const baseTestCmd = resolveDefaultTestCommand(ctx);
  push({
    kind: "test",
    command: buildTargetedTestCommand(baseTestCmd, targetFiles, layer),
    description: "Ejecutar pruebas automatizadas del slice implementado",
  });

  // 5. Smoke checks HTTP para endpoints relacionados (máximo 2 para mantenerlo conciso)
  const baseUrl = ctx.baseUrl?.trim() || "http://localhost:3000";
  const endpoints = ctx.endpoints ?? [];
  let endpointCount = 0;
  for (const ep of endpoints) {
    if (endpointCount >= 2) break;
    const epPath = str(ep.path).toLowerCase();
    const epEntity = str(ep.targetEntity).toLowerCase();
    const matchesTask =
      (epPath && haystack.includes(epPath)) ||
      (epEntity && haystack.includes(epEntity)) ||
      endpoints.length <= 2;
    if (!matchesTask) continue;
    const smoke = buildCurlSmokeCommand(ep, baseUrl);
    if (smoke) {
      push(smoke);
      endpointCount++;
    }
  }

  return result;
}

/**
 * Enriquece una estructura `tasksJson` (con `tasks[]` o `phases[].tasks[]`) inyectando
 * `verificationCommands` en cada tarea sin mutar el objeto original.
 */
export function enrichTasksJsonWithVerificationCommands<T>(
  tasksJson: T,
  ctx: TaskVerificationContext = {},
): T {
  if (!isRec(tasksJson)) return tasksJson;

  const enrichTask = (raw: unknown): unknown => {
    if (!isRec(raw)) return raw;
    const verificationCommands = deriveTaskVerificationCommands(raw, ctx);
    return { ...raw, verificationCommands };
  };

  const out: Rec = { ...tasksJson };
  if (Array.isArray(out.tasks)) {
    out.tasks = out.tasks.map(enrichTask);
  }
  if (Array.isArray(out.phases)) {
    out.phases = out.phases.map((phase) => {
      if (!isRec(phase) || !Array.isArray(phase.tasks)) return phase;
      return { ...phase, tasks: phase.tasks.map(enrichTask) };
    });
  }
  return out as T;
}
