import {
  buildDocumentationGapPayloadFromSpecDelta,
  compilationModeSchema,
  deriveTaskVerificationCommands,
  DistributionNotEnabledError,
  EditionCycleError,
  projectSystemSpecForEdition,
  specDeltaProposalSchema,
  systemSpecGraphSchema,
  UnknownEditionError,
  type CompilationMode,
} from "@theforge/shared-types";
import { z } from "zod";
import { pickPrimaryStageFromApi, resolveTasksSsotFromProjectApi } from "../mcp-ssot.util.js";
import type { McpApiClient, McpHandler, McpTool } from "../mcp-tool.types.js";

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => v != null && typeof v === "object" && !Array.isArray(v);
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const lc = (v: unknown): string => str(v).toLowerCase();

/** Argumentos de `get_spec_engine_migration_preview`. */
const migrationPreviewArgsSchema = z.object({ projectId: z.string().min(1) });

export const SYSTEM_SPEC_TOOLS: McpTool[] = [
  {
    name: "get_spec_engine_migration_preview",
    description:
      "Solo lectura: vista previa de la migración de motor V1 → V2 de un proyecto (elegibilidad, bloqueos, avisos, estimación de tokens). No invoca LLM ni migra; aplicar/revertir NO se expone por MCP.",
    inputSchema: {
      type: "object",
      properties: { projectId: { type: "string" } },
      required: ["projectId"],
    },
  },
  {
    name: "get_entity_contract",
    description:
      "JIT: devuelve el contrato de UNA entidad (campos, constraints, FKs) + invariantes y endpoints que la tocan, desde systemSpecGraph (fallback architectureGraph) de la etapa.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        entityName: { type: "string" },
        stageId: { type: "string", description: "Etapa objetivo (default: activa)" },
        edition: { type: "string", description: "Edición de distribución opcional (ej. oss-core) para aislar contratos" },
        mode: { type: "string", enum: ["cumulative", "delta"], description: "Modo de proyección (default: cumulative)" },
      },
      required: ["projectId", "entityName"],
    },
  },
  {
    name: "get_endpoint_contract",
    description:
      "JIT: devuelve el contrato de UN endpoint (método, ruta, auth/roles, requestSchema, responseSchema, errorCodes, entidad objetivo).",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        path: { type: "string" },
        method: { type: "string" },
        stageId: { type: "string" },
        edition: { type: "string", description: "Edición de distribución opcional (ej. oss-core) para aislar contratos" },
        mode: { type: "string", enum: ["cumulative", "delta"], description: "Modo de proyección (default: cumulative)" },
      },
      required: ["projectId", "path"],
    },
  },
  {
    name: "get_task_context",
    description:
      "JIT: devuelve SOLO una tarea (taskId o primera pendiente) + el subconjunto mínimo de entidades, endpoints e invariantes que toca + verificationCommands ejecutables.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        taskId: { type: "string" },
        stageId: { type: "string" },
        edition: { type: "string", description: "Edición de distribución opcional (ej. oss-core) para aislar contratos" },
        mode: { type: "string", enum: ["cumulative", "delta"], description: "Modo de proyección (default: cumulative)" },
      },
      required: ["projectId"],
    },
  },
  {
    name: "propose_spec_delta",
    description:
      "Feedback bidireccional v2 (Agent-to-Spec): propone un delta estructurado o reporta una inconsistencia/bloqueo contra el SystemSpecGraph de la etapa. Queda en cola HITL (DocumentationGap) para aprobación humana en Workshop antes de mutar el spec.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        stageId: { type: "string", description: "Etapa objetivo (default: activa)" },
        edition: { type: "string", description: "Edición de distribución opcional cuando el agente trabaja acotado a una edición" },
        targetSection: {
          type: "string",
          enum: ["entities", "endpoints", "invariants", "services", "screens", "security", "infra", "adrs"],
        },
        operation: {
          type: "string",
          enum: ["add", "update", "remove", "flag_inconsistency"],
        },
        targetName: {
          type: "string",
          description: "Nombre de la entidad, ruta del endpoint o ID del invariante/ADR afectado",
        },
        reason: {
          type: "string",
          description: "Bloqueo técnico o inconsistencia descubierta durante la implementación (mín. 20 chars)",
        },
        proposedPatch: {
          type: "object",
          description: "Parche estructurado sugerido para aplicar sobre SystemSpecGraph",
        },
        evidence: {
          type: "object",
          properties: {
            codePaths: { type: "array", items: { type: "string" } },
            taskId: { type: "string" },
            errorSnippet: { type: "string" },
          },
        },
      },
      required: ["projectId", "targetSection", "operation", "targetName", "reason"],
    },
  },
];

function pickStage(project: Rec, stageId?: string): Rec | null {
  const stages = arr(project.stages);
  if (stageId) return stages.find((s) => s.id === stageId) ?? null;
  return pickPrimaryStageFromApi(stages);
}

function pickGraph(stage: Rec | null, project: Rec): { graph: Rec | null; source: string | null } {
  for (const key of ["systemSpecGraph", "architectureGraph"]) {
    const g = stage?.[key] ?? project[key];
    if (isRec(g)) return { graph: g, source: key };
  }
  return { graph: null, source: null };
}

function entityName(e: Rec): string {
  return str(e.name) || str(e.id);
}
function mentions(obj: unknown, name: string): boolean {
  return JSON.stringify(obj ?? "").toLowerCase().includes(name.toLowerCase());
}
const err = (error: string, extra: Rec = {}) => JSON.stringify({ error, ...extra });

async function load(api: McpApiClient, args: Rec) {
  const projectId = str(args.projectId);
  const stageId = str(args.stageId) || undefined;
  const requestedEdition = str(args.edition).trim() || undefined;
  const rawMode = str(args.mode).trim();
  let mode: CompilationMode = "cumulative";
  if (rawMode) {
    const parsedMode = compilationModeSchema.safeParse(rawMode);
    if (!parsedMode.success) {
      return { fail: err(`Modo de compilación inválido '${rawMode}'. Usa 'cumulative' o 'delta'.`) };
    }
    mode = parsedMode.data;
  }

  const project = (await api.get(`/projects/${projectId}`)) as Rec;
  const stage = pickStage(project, stageId);
  if (stageId && !stage) {
    return { fail: err(`Etapa ${stageId} no encontrada`, { availableStages: arr(project.stages).map((s) => s.id) }) };
  }
  const { graph, source } = pickGraph(stage, project);
  if (!graph) return { fail: err("La etapa no tiene systemSpecGraph ni architectureGraph", { projectId, stageId: stage?.id ?? null }) };

  if (requestedEdition) {
    const parsedSpec = systemSpecGraphSchema.safeParse(graph);
    if (!parsedSpec.success) {
      return {
        fail: err("El grafo de la etapa no es un SystemSpecGraph V2 válido para filtrar por edición", {
          projectId,
          stageId: stage?.id ?? null,
        }),
      };
    }
    try {
      const projected = projectSystemSpecForEdition(parsedSpec.data, requestedEdition, { mode });
      return {
        project,
        stage,
        graph: projected.spec as unknown as Rec,
        source,
        projectId,
        edition: projected.projection.edition.id,
        mode: projected.projection.effectiveMode,
      };
    } catch (e) {
      if (e instanceof UnknownEditionError) {
        return { fail: err(e.message, { code: e.code, availableEditions: e.availableEditions }) };
      }
      if (e instanceof DistributionNotEnabledError || e instanceof EditionCycleError) {
        return { fail: err(e.message, { code: e.code }) };
      }
      throw e;
    }
  }

  return { project, stage, graph, source, projectId, edition: undefined as string | undefined, mode: undefined as CompilationMode | undefined };
}

function endpointOut(ep: Rec) {
  return {
    method: ep.method ?? null,
    path: ep.path ?? null,
    auth: ep.auth ?? ep.authRequired ?? null,
    roles: ep.roles ?? ep.rbac ?? ep.allowedRoles ?? null,
    requestSchema: ep.requestSchema ?? null,
    responseSchema: ep.responseSchema ?? null,
    errorCodes: ep.errorCodes ?? null,
    targetEntity: ep.targetEntity ?? null,
  };
}

function normPath(p: string): string {
  return p.trim().replace(/\/+$/, "").toLowerCase();
}

export function createSystemSpecHandlers(api: McpApiClient): Record<string, McpHandler> {
  return {
    async get_spec_engine_migration_preview(args) {
      const parsed = migrationPreviewArgsSchema.safeParse(args);
      if (!parsed.success) return err("Argumentos inválidos: se requiere projectId", { issues: parsed.error.issues });
      const preview = await api.get(`/projects/${encodeURIComponent(parsed.data.projectId)}/spec-engine/migration-preview`);
      return JSON.stringify(preview);
    },
    async get_entity_contract(args) {
      const name = str(args.entityName);
      const r = await load(api, args);
      if ("fail" in r) return r.fail as string;
      const entities = arr(r.graph.entities);
      const entity = entities.find((e) => entityName(e).toLowerCase() === name.toLowerCase());
      if (!entity) {
        return err(
          r.edition
            ? `Entidad '${name}' no disponible en la edición '${r.edition}'`
            : `Entidad '${name}' no encontrada`,
          { availableEntities: entities.map(entityName), source: r.source, ...(r.edition ? { edition: r.edition } : {}) },
        );
      }
      const ename = entityName(entity);
      return JSON.stringify({
        projectId: r.projectId,
        stageId: r.stage?.id ?? null,
        source: r.source,
        ...(r.edition ? { edition: r.edition, mode: r.mode } : {}),
        entity,
        invariants: arr(r.graph.invariants).filter((i) => mentions(i, ename)),
        endpoints: arr(r.graph.endpoints)
          .filter((e) => lc(e.targetEntity) === ename.toLowerCase())
          .map(endpointOut),
      });
    },

    async get_endpoint_contract(args) {
      const path = normPath(str(args.path));
      const method = str(args.method).toUpperCase();
      const r = await load(api, args);
      if ("fail" in r) return r.fail as string;
      const eps = arr(r.graph.endpoints);
      const matches = eps.filter(
        (e) => normPath(str(e.path)) === path && (!method || str(e.method).toUpperCase() === method),
      );
      if (matches.length === 0) {
        return err(
          r.edition
            ? `Endpoint '${method} ${args.path}' no disponible en la edición '${r.edition}'`
            : `Endpoint '${method} ${args.path}' no encontrado`,
          {
            availableEndpoints: eps.map((e) => `${str(e.method)} ${str(e.path)}`),
            source: r.source,
            ...(r.edition ? { edition: r.edition } : {}),
          },
        );
      }
      return JSON.stringify({
        projectId: r.projectId,
        stageId: r.stage?.id ?? null,
        source: r.source,
        ...(r.edition ? { edition: r.edition, mode: r.mode } : {}),
        endpoints: matches.map(endpointOut),
      });
    },

    async get_task_context(args) {
      const taskId = str(args.taskId);
      const r = await load(api, args);
      if ("fail" in r) return r.fail as string;
      const ssot = resolveTasksSsotFromProjectApi(r.project, r.stage);
      const tj = ssot.tasksJson;
      const raw: unknown[] = Array.isArray(tj)
        ? tj
        : isRec(tj)
          ? Array.isArray(tj.tasks)
            ? tj.tasks
            : Array.isArray(tj.phases)
              ? arr(tj.phases).flatMap((p) => arr(p.tasks))
              : []
          : [];
      const tasks = raw.filter(isRec);
      if (tasks.length === 0) return err("No hay tasksJson con tareas en la etapa/proyecto", { projectId: r.projectId });
      const isDone = (t: Rec) => /^(done|completed|complete|finished)$/i.test(str(t.status));
      const task = taskId
        ? tasks.find((t) => str(t.id) === taskId || str(t.taskId) === taskId)
        : tasks.find((t) => !isDone(t));
      if (!task) {
        return err(taskId ? `Tarea '${taskId}' no encontrada` : "No hay tareas pendientes", {
          availableTasks: tasks.map((t) => str(t.id) || str(t.taskId)),
        });
      }
      const haystack = JSON.stringify({
        t: task.title, d: task.description, f: task.targetFiles, e: task.targetEntities,
      }).toLowerCase();
      const entities = arr(r.graph.entities).filter((e) => {
        const n = entityName(e).toLowerCase();
        return n.length > 0 && haystack.includes(n);
      });
      const names = entities.map((e) => entityName(e).toLowerCase());
      const endpoints = arr(r.graph.endpoints).filter(
        (e) => names.includes(lc(e.targetEntity)) || (str(e.path) && haystack.includes(str(e.path).toLowerCase())),
      );
      const invariants = arr(r.graph.invariants).filter((i) => entities.some((e) => mentions(i, entityName(e))));
      const stack = isRec(r.graph.stack) ? r.graph.stack : {};
      const verificationCommands = deriveTaskVerificationCommands(task, {
        orm: str(stack.orm) || undefined,
        packageManager: str(stack.packageManager) || undefined,
        language: str(stack.language) || undefined,
        framework: str(stack.framework) || undefined,
        endpoints: endpoints.map((e) => ({
          method: str(e.method) || undefined,
          path: str(e.path) || undefined,
          auth: (e.auth ?? e.authRequired) as boolean | string | null | undefined,
          targetEntity: str(e.targetEntity) || undefined,
        })),
      });
      return JSON.stringify({
        projectId: r.projectId,
        stageId: r.stage?.id ?? null,
        source: r.source,
        ...(r.edition ? { edition: r.edition, mode: r.mode } : {}),
        task,
        verificationCommands,
        contracts: { entities, endpoints: endpoints.map(endpointOut), invariants },
      });
    },

    async propose_spec_delta(args) {
      const parsed = specDeltaProposalSchema.safeParse(args);
      if (!parsed.success) {
        return err("Propuesta de delta inválida para SystemSpecGraph", { issues: parsed.error.issues });
      }
      const proposal = parsed.data;
      const r = await load(api, {
        projectId: proposal.projectId,
        stageId: proposal.stageId,
        edition: args.edition,
      });
      if ("fail" in r) return r.fail as string;
      const stageId = str(r.stage?.id);
      if (!stageId) return err("No se encontró etapa activa para registrar el delta", { projectId: r.projectId });

      // Validación referencial ligera cuando se pide update/remove sobre entidades
      if (
        proposal.targetSection === "entities" &&
        (proposal.operation === "update" || proposal.operation === "remove")
      ) {
        const entities = arr(r.graph.entities);
        const exists = entities.some((e) => entityName(e).toLowerCase() === proposal.targetName.toLowerCase());
        if (!exists) {
          return err(`Entidad '${proposal.targetName}' no existe en ${r.source}`, {
            availableEntities: entities.map(entityName),
            source: r.source,
          });
        }
      }

      const payload = buildDocumentationGapPayloadFromSpecDelta(proposal);
      const created = (await api.post(
        `/projects/${encodeURIComponent(r.projectId)}/stages/${encodeURIComponent(stageId)}/documentation-gaps`,
        payload,
      )) as Rec;

      return JSON.stringify({
        ok: true,
        projectId: r.projectId,
        stageId,
        source: r.source,
        targetSection: proposal.targetSection,
        operation: proposal.operation,
        targetName: proposal.targetName,
        reference: payload.evidence.reference,
        pendingApproval: created?.pendingApproval ?? true,
        gapId: created?.id ?? created?.gapId ?? null,
        response: created,
      });
    },
  };
}
