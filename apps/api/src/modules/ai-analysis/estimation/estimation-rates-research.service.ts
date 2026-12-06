/**
 * @fileoverview Servicio de investigación real con IA (Tavily + LLM BYOK) para proponer
 * recalibraciones de las tablas de tarifas (nómina interna y tarifa agencia por rol).
 * Nunca sobrescribe la BD automáticamente: devuelve una propuesta para revisión HITL.
 */
import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { TavilySearch } from "@langchain/tavily";
import { ROLE_LABELS_ES, STANDARD_HOURS_PER_MONTH } from "@theforge/business-rules";
import {
  ESTIMATION_ROLE_KEYS,
  estimationRatesResearchProposalSchema,
  estimationRatesResearchRequestSchema,
  type EstimationRatesResearchProposal,
  type EstimationRatesResearchRequest,
  type EstimationRateSource,
  type EstimationRoleRateMap,
} from "@theforge/shared-types";
import { AIFactory } from "../../ai/ai.factory.js";
import { resolvePlatformConfigByKey } from "../../system-config/platform-config.runtime.js";
import { EstimationRatesService } from "../../system-config/estimation-rates.service.js";
import { createDbgaLLM } from "../llm/create-dbga-llm.js";
import { extractFirstJsonObject } from "../utils/parse-json.js";

interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

const SYSTEM_PROMPT = `Eres un analista senior de compensación TI y tarifas de consultoría/agencias de software en Latinoamérica.
Tu tarea es proponer una tabla recalibrada de tarifas por hora para los 9 roles de entrega de software:
- architect (Arquitectura / Arquitecto Mid-Sr)
- techLead (Tech lead / Coordinación de Desarrollo)
- pm (Producto / Product Owner / PM)
- security (AppSec / Seguridad de aplicaciones)
- back (Backend Mid)
- front (Frontend Mid)
- ux (UX/UI Mid)
- qa (QA / Testing Mid)
- devops (DevOps / SRE Mid)

Reglas estrictas:
1. "payrollRates" representa el COSTO DE NÓMINA INTERNA POR HORA = salario mensual bruto promedio de mercado dividido entre hoursPerMonth (normalmente 160 h/mes).
2. "agencyRates" representa la TARIFA DE AGENCIA / CONSULTORA POR HORA facturada al cliente (normalmente +65% a +125% sobre payrollRates por carga patronal, overhead, gestión y margen).
3. Siempre debe cumplirse: agencyRates[rol] > payrollRates[rol] > 0 para todos los roles.
4. Si se incluyen resultados de búsqueda web reales en el prompt, BASA tus números en esa evidencia y cita únicamente URLs que aparezcan literalmente en los resultados. NO inventes URLs.
5. Si no hubo búsqueda web disponible, indícalo claramente en "summary" y devuelve "sources": [].
6. Responde EXCLUSIVAMENTE con un objeto JSON válido sin texto adicional ni fences markdown, con esta forma exacta:
{
  "payrollRates": { "architect": 0, "techLead": 0, "pm": 0, "security": 0, "back": 0, "front": 0, "ux": 0, "qa": 0, "devops": 0 },
  "agencyRates": { "architect": 0, "techLead": 0, "pm": 0, "security": 0, "back": 0, "front": 0, "ux": 0, "qa": 0, "devops": 0 },
  "roleRationales": { "architect": "...", "techLead": "...", "pm": "...", "security": "...", "back": "...", "front": "...", "ux": "...", "qa": "...", "devops": "..." },
  "sources": [{ "title": "...", "url": "https://...", "snippet": "..." }],
  "summary": "Resumen breve en español (2-4 frases) explicando el criterio, fuentes y variación respecto a la tabla actual."
}`;

@Injectable()
export class EstimationRatesResearchService {
  private readonly logger = new Logger(EstimationRatesResearchService.name);

  constructor(
    private readonly aiFactory: AIFactory,
    private readonly estimationRates: EstimationRatesService,
  ) {}

  async researchAndPropose(
    userId: string,
    rawReq?: EstimationRatesResearchRequest,
  ): Promise<EstimationRatesResearchProposal> {
    const parsedReq = estimationRatesResearchRequestSchema.safeParse(rawReq ?? {});
    if (!parsedReq.success) {
      throw new BadRequestException("Parámetros de investigación inválidos");
    }

    const current = await this.estimationRates.reloadFromDb();
    const region = (parsedReq.data.region ?? current.region ?? "México").trim();
    const year = parsedReq.data.year ?? new Date().getFullYear();
    const currency = (parsedReq.data.currency ?? current.currency ?? "MXN").trim().toUpperCase();
    const hoursPerMonth = parsedReq.data.hoursPerMonth ?? current.hoursPerMonth ?? STANDARD_HOURS_PER_MONTH;
    const contextNotes = parsedReq.data.contextNotes?.trim();

    const { hits, usedWebSearch } = await this.runWebResearch(region, year, currency);
    const verifiedUrlSet = new Set(hits.map((h) => h.url));

    const userPrompt = this.buildUserPrompt({
      region,
      year,
      currency,
      hoursPerMonth,
      contextNotes,
      currentPayroll: current.payrollRates,
      currentAgency: current.agencyRates,
      hits,
      usedWebSearch,
    });

    const llm = await createDbgaLLM(this.aiFactory, userId, {
      temperature: 0.1,
      maxTokensOverride: 4096,
    });

    const response = await llm.invoke([
      new SystemMessage(SYSTEM_PROMPT),
      new HumanMessage(userPrompt),
    ]);

    const rawText =
      typeof response.content === "string"
        ? response.content
        : Array.isArray(response.content)
          ? response.content
              .map((part) => (typeof part === "string" ? part : (part as { text?: string })?.text ?? ""))
              .join("\n")
          : "";

    const jsonStr = extractFirstJsonObject(rawText);
    if (!jsonStr) {
      this.logger.warn(`Respuesta LLM sin JSON parseable en investigación de tarifas: ${rawText.slice(0, 240)}`);
      throw new BadRequestException("La IA no devolvió una propuesta JSON válida. Intenta nuevamente.");
    }

    let rawObj: Record<string, unknown>;
    try {
      rawObj = JSON.parse(jsonStr) as Record<string, unknown>;
    } catch {
      throw new BadRequestException("No se pudo parsear el JSON de la propuesta de tarifas.");
    }

    const normalizedSources = this.normalizeSources(rawObj.sources, hits, verifiedUrlSet, usedWebSearch);
    const normalizedRationales = this.normalizeRationales(rawObj.roleRationales);

    const candidate = {
      payrollRates: this.normalizeRateMap(rawObj.payrollRates, current.payrollRates),
      agencyRates: this.normalizeRateMap(rawObj.agencyRates, current.agencyRates),
      roleRationales: normalizedRationales,
      sources: normalizedSources,
      usedWebSearch,
      summary:
        typeof rawObj.summary === "string" && rawObj.summary.trim().length > 0
          ? rawObj.summary.trim().slice(0, 2000)
          : usedWebSearch
            ? `Propuesta recalibrada para ${region} (${year}, ${currency}) con evidencia web.`
            : `Propuesta estimada para ${region} (${year}, ${currency}) sin búsqueda web activa (configura TAVILY_API_KEY en Integraciones para investigación web en vivo).`,
      region,
      year,
      currency,
      hoursPerMonth,
      researchedAt: new Date().toISOString(),
    };

    const validated = estimationRatesResearchProposalSchema.safeParse(candidate);
    if (!validated.success) {
      const issue = validated.error.issues[0];
      throw new BadRequestException(
        `La propuesta de la IA no pasó validación: ${issue ? `${issue.path.join(".")}: ${issue.message}` : "esquema inválido"}`,
      );
    }

    return validated.data;
  }

  private resolveTavilyKey(): string {
    try {
      const fromConfig = resolvePlatformConfigByKey("tavily_api_key").trim();
      if (fromConfig) return fromConfig;
    } catch {
      /* fallback a env */
    }
    return (process.env.TAVILY_API_KEY ?? "").trim();
  }

  private async runWebResearch(
    region: string,
    year: number,
    currency: string,
  ): Promise<{ hits: SearchHit[]; usedWebSearch: boolean }> {
    const apiKey = this.resolveTavilyKey();
    if (!apiKey) {
      this.logger.log("TAVILY_API_KEY no configurada; investigación de tarifas usará solo conocimiento del LLM.");
      return { hits: [], usedWebSearch: false };
    }

    const tavily = new TavilySearch({
      maxResults: 5,
      searchDepth: "basic",
      includeAnswer: false,
      includeRawContent: false,
      tavilyApiKey: apiKey,
    });

    const queries = [
      `salarios programador fullstack backend frontend QA UX ${region} ${year} ${currency} mensual`,
      `salario arquitecto software tech lead product owner devops seguridad ${region} ${year} ${currency}`,
      `tarifa hora agencia desarrollo software consultora TI ${region} ${year} ${currency}`,
    ];

    const settled = await Promise.allSettled(
      queries.map(async (query) => {
        const res = await tavily.invoke({ query });
        return this.extractTavilyHits(res);
      }),
    );

    const byUrl = new Map<string, SearchHit>();
    for (const item of settled) {
      if (item.status !== "fulfilled") {
        this.logger.warn(`Búsqueda Tavily fallida: ${String(item.reason)}`);
        continue;
      }
      for (const hit of item.value) {
        if (!byUrl.has(hit.url)) {
          byUrl.set(hit.url, hit);
        }
      }
    }

    const hits = Array.from(byUrl.values()).slice(0, 12);
    return { hits, usedWebSearch: hits.length > 0 };
  }

  private extractTavilyHits(raw: unknown): SearchHit[] {
    let parsed: unknown = raw;
    if (typeof raw === "string") {
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch {
        return [];
      }
    }
    const results = Array.isArray(parsed)
      ? parsed
      : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { results?: unknown }).results)
        ? (parsed as { results: unknown[] }).results
        : [];

    const out: SearchHit[] = [];
    for (const r of results) {
      if (typeof r !== "object" || r === null) continue;
      const obj = r as Record<string, unknown>;
      const url = typeof obj.url === "string" ? obj.url.trim() : "";
      if (!/^https?:\/\//i.test(url)) continue;
      const title =
        typeof obj.title === "string" && obj.title.trim()
          ? obj.title.trim().slice(0, 220)
          : url;
      const content =
        typeof obj.content === "string"
          ? obj.content.trim().slice(0, 420)
          : typeof obj.snippet === "string"
            ? obj.snippet.trim().slice(0, 420)
            : "";
      out.push({ title, url, snippet: content });
    }
    return out;
  }

  private buildUserPrompt(params: {
    region: string;
    year: number;
    currency: string;
    hoursPerMonth: number;
    contextNotes?: string;
    currentPayroll: EstimationRoleRateMap;
    currentAgency: EstimationRoleRateMap;
    hits: SearchHit[];
    usedWebSearch: boolean;
  }): string {
    const currentLines = ESTIMATION_ROLE_KEYS.map((role) => {
      const label = ROLE_LABELS_ES[role] ?? role;
      const p = params.currentPayroll[role];
      const a = params.currentAgency[role];
      return `- ${role} (${label}): nómina ${p} ${params.currency}/h (~${Math.round(p * params.hoursPerMonth)}/mes) | agencia ${a} ${params.currency}/h`;
    }).join("\n");

    const evidenceBlock = params.usedWebSearch
      ? params.hits
          .map((h, i) => `${i + 1}. [${h.title}](${h.url})\n   ${h.snippet}`)
          .join("\n\n")
      : "(Sin búsqueda web activa: TAVILY_API_KEY no configurada. Usa tu mejor referencia de mercado para el país/año solicitado y deja sources vacío.)";

    return [
      `Parámetros de calibración:`,
      `- Región / país: ${params.region}`,
      `- Año objetivo: ${params.year}`,
      `- Moneda: ${params.currency}`,
      `- Base mensual: ${params.hoursPerMonth} horas/mes`,
      params.contextNotes ? `- Notas adicionales del administrador: ${params.contextNotes}` : null,
      ``,
      `Tabla actual configurada (referencia):`,
      currentLines,
      ``,
      `Evidencia web recopilada:`,
      evidenceBlock,
      ``,
      `Devuelve exclusivamente el JSON con payrollRates, agencyRates, roleRationales, sources y summary.`,
    ]
      .filter((line): line is string => line !== null)
      .join("\n");
  }

  private normalizeRateMap(raw: unknown, fallback: EstimationRoleRateMap): EstimationRoleRateMap {
    const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
    const out = { ...fallback };
    for (const role of ESTIMATION_ROLE_KEYS) {
      const val = Number(obj[role]);
      if (Number.isFinite(val) && val > 0 && val <= 100_000) {
        out[role] = Math.round(val * 100) / 100;
      }
    }
    return out;
  }

  private normalizeRationales(raw: unknown): Record<string, string> {
    const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
    const out: Record<string, string> = {};
    for (const role of ESTIMATION_ROLE_KEYS) {
      const val = obj[role];
      if (typeof val === "string" && val.trim()) {
        out[role] = val.trim().slice(0, 400);
      }
    }
    return out;
  }

  private normalizeSources(
    raw: unknown,
    hits: SearchHit[],
    verifiedUrlSet: Set<string>,
    usedWebSearch: boolean,
  ): EstimationRateSource[] {
    if (!usedWebSearch) return [];
    const list = Array.isArray(raw) ? raw : [];
    const out: EstimationRateSource[] = [];
    const seen = new Set<string>();

    for (const item of list) {
      if (typeof item !== "object" || item === null) continue;
      const obj = item as Record<string, unknown>;
      const url = typeof obj.url === "string" ? obj.url.trim() : "";
      if (!url || !verifiedUrlSet.has(url) || seen.has(url)) continue;
      seen.add(url);
      const hit = hits.find((h) => h.url === url);
      out.push({
        title: (typeof obj.title === "string" && obj.title.trim() ? obj.title.trim() : hit?.title ?? url).slice(0, 240),
        url,
        snippet: (typeof obj.snippet === "string" && obj.snippet.trim() ? obj.snippet.trim() : hit?.snippet ?? "").slice(0, 480) || undefined,
      });
    }

    if (out.length === 0 && hits.length > 0) {
      for (const h of hits.slice(0, 6)) {
        out.push({
          title: h.title.slice(0, 240),
          url: h.url,
          snippet: h.snippet ? h.snippet.slice(0, 480) : undefined,
        });
      }
    }

    return out.slice(0, 12);
  }
}
