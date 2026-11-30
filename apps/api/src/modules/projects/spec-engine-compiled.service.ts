/**
 * @module spec-engine-compiled.service
 * Lectura de los artefactos compilados V2 de un proyecto: toma el `systemSpecGraph` de la etapa
 * primaria y reutiliza `compileSystemSpecBundle` (la misma rama V2 del handoff). Solo lectura:
 * no invoca LLM ni escribe en BD; es determinista (mismo grafo → mismo `hash`).
 */
import { createHash } from "node:crypto";
import { Injectable, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { compileSystemSpecBundle, systemSpecGraphSchema } from "@theforge/shared-types";
import { PrismaService } from "../../prisma/prisma.service.js";
import { pickPrimaryStage } from "./stage-helpers.js";

/** Respuesta de `GET /projects/:id/spec-engine/compiled`. */
export interface SpecEngineCompiledResponse {
  engine: "V2";
  /** sha256 hex determinista del bundle compilado (rutas + contenido de cada archivo). */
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
}

/** Servicio de lectura de compilados V2. */
@Injectable()
export class SpecEngineCompiledService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Compila el `systemSpecGraph` de la etapa activa del proyecto.
   *
   * @param projectId Id del proyecto.
   * @throws NotFoundException 404 si el proyecto o su etapa no existen.
   * @throws UnprocessableEntityException 422 `NOT_V2` (proyecto V1) o `NO_SYSTEM_SPEC_GRAPH` (sin grafo válido).
   */
  async getCompiled(projectId: string): Promise<SpecEngineCompiledResponse> {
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
    const bundle = compileSystemSpecBundle(parsed.data);
    const file = (path: string): string | null => bundle.files.find((f) => f.path === path)?.content ?? null;
    const hash = createHash("sha256")
      .update(JSON.stringify(bundle.files.map((f) => [f.path, f.content])))
      .digest("hex");
    const dc = bundle.dataContract;
    return {
      engine: "V2",
      hash,
      openapi: bundle.openApiYaml || null,
      dataContract: dc.content.trim() ? { fileName: dc.path, content: dc.content } : null,
      agentsMd: bundle.agentsMd || null,
      infra: { envExample: file(".env.example"), dockerCompose: file("docker-compose.yml") },
      specMd: bundle.specMd || null,
      mddMd: bundle.mdd7Sections || null,
    };
  }
}
