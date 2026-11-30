/**
 * @module system-spec/pag-to-seed-spec
 * Siembra determinista de un `SystemSpecGraph` desde el PAG existente de un proyecto V1.
 * Es la inversa (lossless en entidades, endpoints, services y stack) de `systemSpecGraphToPag`.
 */
import {
  projectArchitectureGraphSchema,
  type ProjectArchitectureGraph,
} from "../project-architecture-graph.js";
import {
  systemSpecGraphSchema,
  type SystemSpecAdr,
  type SystemSpecGraph,
} from "./system-spec-graph.schema.js";

/** Opciones de `pagToSeedSpec`. */
export interface PagToSeedSpecOptions {
  /** Nombre del proyecto (prevalece sobre `pag.projectName`). */
  projectName: string;
  /** ADRs ya conocidos (p. ej. memoria arquitectónica de la etapa). */
  adrs?: SystemSpecAdr[];
}

/**
 * Construye la semilla del `SystemSpecGraph` con todo lo derivable del PAG:
 * entidades, endpoints, services y stack (congelados en la migración), más `summary`
 * desde `description`. Scope, pantallas, invariantes, seguridad, infra y metadatos
 * técnicos quedan en sus valores por defecto para que los aporte la llamada LLM acotada.
 * No muta el PAG recibido (copia profunda vía parseo zod).
 */
export function pagToSeedSpec(
  pag: ProjectArchitectureGraph,
  options: PagToSeedSpecOptions,
): SystemSpecGraph {
  const normalized = projectArchitectureGraphSchema.parse(structuredClone(pag));
  return systemSpecGraphSchema.parse({
    version: "2.0.0",
    projectName: options.projectName,
    summary: normalized.description ?? "",
    stack: normalized.stack,
    entities: normalized.entities,
    endpoints: normalized.endpoints,
    services: normalized.services,
    adrs: structuredClone(options.adrs ?? []),
  });
}
