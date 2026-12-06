/**
 * @module spec-engine-compiled.service
 * Lectura de los artefactos compilados V2 de un proyecto: toma el `systemSpecGraph` de la etapa
 * primaria y reutiliza `compileSystemSpecBundle` (la misma rama V2 del handoff). Soporta proyección
 * opcional por edición (`?edition=<id>&mode=cumulative|delta`) de forma determinista y fail-closed.
 */
import { createHash } from "node:crypto";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  compilationModeSchema,
  compileSystemSpecBundle,
  DistributionNotEnabledError,
  EditionCycleError,
  systemSpecGraphSchema,
  UnknownEditionError,
  validateDistributionStratification,
  type CompilationMode,
} from "@theforge/shared-types";
import { PrismaService } from "../../prisma/prisma.service.js";
import { pickPrimaryStage } from "./stage-helpers.js";

export interface CompiledDistributionEditionInfo {
  id: string;
  name: string;
  license: string;
  extends: string[];
  repoHint?: string;
}

export interface CompiledDistributionMetadata {
  enabled: boolean;
  defaultEdition: string | null;
  availableEditions: CompiledDistributionEditionInfo[];
  activeEdition: string | null;
  activeMode: CompilationMode;
}

/** Respuesta de `GET /projects/:id/spec-engine/compiled`. */
export interface SpecEngineCompiledResponse {
  engine: "V2";
  /** sha256 hex determinista del bundle compilado (incluye edición y modo activos). */
  hash: string;
  /** OpenAPI en YAML (`contracts/openapi.yaml`). */
  openapi: string | null;
  /** Contrato de datos (esquema ORM/SQL) con su nombre de archivo. */
  dataContract: { fileName: string; content: string } | null;
  agentsMd: string | null;
  infra: { envExample: string | null; dockerCompose: string | null };
  specMd: string | null;
  /** MDD de 7 secciones compilado desde el grafo. */
  mddMd: string | null;
  /** Metadatos de distribución condicional (siempre presente; `enabled: false` en edición única). */
  distribution: CompiledDistributionMetadata;
}

export interface GetCompiledOptions {
  edition?: string;
  mode?: string;
}

/** Servicio de lectura de compilados V2. */
@Injectable()
export class SpecEngineCompiledService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Compila el `systemSpecGraph` de la etapa activa del proyecto (completo o proyectado a una edición).
   *
   * @throws NotFoundException 404 si el proyecto o su etapa no existen.
   * @throws BadRequestException 400 si `mode` o `edition` son inválidos.
   * @throws UnprocessableEntityException 422 `NOT_V2`, `NO_SYSTEM_SPEC_GRAPH`, `DISTRIBUTION_NOT_ENABLED` o `DISTRIBUTION_STRATIFICATION_INVALID`.
   */
  async getCompiled(
    projectId: string,
    opts?: GetCompiledOptions,
  ): Promise<SpecEngineCompiledResponse> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { stages: { orderBy: { ordinal: "asc" } } },
    });
    if (!project) throw new NotFoundException("Project not found");
    const stage = pickPrimaryStage(project.stages);
    if (!stage) throw new NotFoundException("Stage not found");
    if (project.specEngineVersion !== "V2") {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NOT_V2",
        message: "El proyecto usa el motor V1: no hay compilados V2.",
      });
    }
    const parsed = stage.systemSpecGraph ? systemSpecGraphSchema.safeParse(stage.systemSpecGraph) : null;
    if (!parsed?.success) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: "NO_SYSTEM_SPEC_GRAPH",
        message: "La etapa activa no tiene un systemSpecGraph válido.",
      });
    }

    const rawMode = opts?.mode?.trim();
    let mode: CompilationMode = "cumulative";
    if (rawMode) {
      const parsedMode = compilationModeSchema.safeParse(rawMode);
      if (!parsedMode.success) {
        throw new BadRequestException({
          statusCode: 400,
          code: "INVALID_COMPILATION_MODE",
          message: `Modo de compilación inválido: "${rawMode}". Valores permitidos: cumulative, delta.`,
        });
      }
      mode = parsedMode.data;
    }

    const edition = opts?.edition?.trim() || undefined;
    const spec = parsed.data;
    if (edition) {
      if (!spec.distribution?.enabled) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: "DISTRIBUTION_NOT_ENABLED",
          message: "La compilación por ediciones no está habilitada en este proyecto.",
        });
      }
      const strat = validateDistributionStratification(spec);
      if (!strat.ok) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: "DISTRIBUTION_STRATIFICATION_INVALID",
          message: `El grafo tiene errores de estratificación entre ediciones: ${strat.errors.slice(0, 3).join("; ")}`,
          errors: strat.errors,
        });
      }
    }

    let bundle: ReturnType<typeof compileSystemSpecBundle>;
    try {
      bundle = compileSystemSpecBundle(spec, edition ? { edition, mode } : undefined);
    } catch (err) {
      if (err instanceof UnknownEditionError) {
        throw new BadRequestException({
          statusCode: 400,
          code: err.code,
          message: err.message,
          availableEditions: err.availableEditions,
        });
      }
      if (err instanceof DistributionNotEnabledError || err instanceof EditionCycleError) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: err.code,
          message: err.message,
        });
      }
      throw err;
    }

    const activeEdition = bundle.projection?.edition.id ?? null;
    const activeMode: CompilationMode = bundle.projection?.effectiveMode ?? mode;
    const file = (path: string): string | null => bundle.files.find((f) => f.path === path)?.content ?? null;
    const hash = createHash("sha256")
      .update(
        JSON.stringify({
          edition: activeEdition,
          mode: activeEdition ? activeMode : null,
          files: bundle.files.map((f) => [f.path, f.content]),
        }),
      )
      .digest("hex");
    const dc = bundle.dataContract;
    const dist = spec.distribution;
    const availableEditions: CompiledDistributionEditionInfo[] =
      dist?.enabled
        ? dist.editions.map((e) => ({
            id: e.id,
            name: e.name,
            license: e.license,
            extends: [...e.extends],
            ...(e.repoHint ? { repoHint: e.repoHint } : {}),
          }))
        : [];

    return {
      engine: "V2",
      hash,
      openapi: bundle.openApiYaml || null,
      dataContract: dc.content.trim() ? { fileName: dc.path, content: dc.content } : null,
      agentsMd: bundle.agentsMd || null,
      infra: { envExample: file(".env.example"), dockerCompose: file("docker-compose.yml") },
      specMd: bundle.specMd || null,
      mddMd: bundle.mdd7Sections || null,
      distribution: {
        enabled: dist?.enabled === true,
        defaultEdition: dist?.enabled ? dist.defaultEdition : null,
        availableEditions,
        activeEdition,
        activeMode,
      },
    };
  }
}
