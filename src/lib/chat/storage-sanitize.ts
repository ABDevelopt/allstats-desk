import type {
  AgentClarificationCard,
  AgentClarificationOption,
  AgentOntologyLink,
  AgentPreferredTab,
  AgentResponsePayload,
  AgentSourceCitation,
  BpsChartSeries,
  BpsDimensionItem,
  BpsDomain,
  BpsDynamicTableMeta,
  BpsPdfTableCatalogItem,
  BpsResourceItem,
  BpsTableResult,
  ChatMessage,
} from "@/lib/bps/types";
import { sanitizeBpsHref, sanitizeClientImageUrl } from "@/lib/security/client-url";

export const MAX_STORED_USER_CHARS = 4000;
export const MAX_STORED_ASSISTANT_CHARS = 24000;
export const MAX_HISTORY_TOKEN_CHARS = 32_768;

const FORBIDDEN_RECORD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const VALID_TABLE_SOURCES = new Set<BpsTableResult["source"]>([
  "webapi",
  "scraper",
  "dynamic",
  "publication-pdf",
  "yearbook",
]);
const VALID_RESOURCE_KINDS = new Set<BpsResourceItem["kind"]>([
  "publication",
  "pressrelease",
  "indicator",
  "infographic",
  "search",
]);
const VALID_SOURCE_TYPES = new Set<AgentSourceCitation["sourceType"]>(["webapi", "scraper"]);
const VALID_RESOURCE_TYPES = new Set<AgentSourceCitation["resourceType"]>([
  "table",
  "dynamic",
  "publication",
  "pressrelease",
  "indicator",
  "infographic",
  "search",
]);
export const VALID_PREFERRED_TABS = new Set<AgentPreferredTab>([
  "tables",
  "charts",
  "resources",
  "sources",
]);
const VALID_CHART_TYPES = new Set<NonNullable<BpsChartSeries["chartType"]>>([
  "line",
  "bar",
  "area",
]);
const VALID_DOMAIN_LEVELS = new Set<NonNullable<BpsDomain["level"]>>([
  "all",
  "national",
  "province",
  "regency",
]);

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function readOptionalString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

export function readRequiredString(value: unknown, maxLen: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function readCellValue(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return value.slice(0, 1000);
  return null;
}

function sanitizeStoredDimensionItems(raw: unknown, maxItems: number): BpsDimensionItem[] {
  if (!Array.isArray(raw)) return [];
  const items: BpsDimensionItem[] = [];
  for (const entry of raw.slice(0, maxItems)) {
    if (!isPlainRecord(entry)) continue;
    const val =
      typeof entry.val === "number" && Number.isFinite(entry.val)
        ? entry.val
        : typeof entry.val === "string"
          ? entry.val.slice(0, 64)
          : null;
    if (val === null) continue;
    const label = typeof entry.label === "string" ? entry.label.slice(0, 300) : "";
    items.push({ val, label });
  }
  return items;
}

function sanitizeStoredDynamicMeta(raw: unknown): BpsDynamicTableMeta | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const varId =
    typeof raw.varId === "number" && Number.isFinite(raw.varId)
      ? raw.varId
      : readRequiredString(raw.varId, 64);
  if (varId === null) return undefined;

  const datacontent: Record<string, string | number | null> = {};
  if (isPlainRecord(raw.datacontent)) {
    let count = 0;
    for (const [k, v] of Object.entries(raw.datacontent)) {
      if (count >= 25_000) break;
      if (FORBIDDEN_RECORD_KEYS.has(k) || k.length > 128) continue;
      datacontent[k] = readCellValue(v);
      count += 1;
    }
  }

  const labelvervar = readOptionalString(raw.labelvervar, 200);
  return {
    varId,
    ...(labelvervar ? { labelvervar } : {}),
    vervar: sanitizeStoredDimensionItems(raw.vervar, 500),
    turvar: sanitizeStoredDimensionItems(raw.turvar, 200),
    tahun: sanitizeStoredDimensionItems(raw.tahun, 200),
    turtahun: sanitizeStoredDimensionItems(raw.turtahun, 200),
    datacontent,
  };
}

function sanitizeStoredTable(raw: unknown): BpsTableResult | null {
  if (!isPlainRecord(raw)) return null;
  const id = readRequiredString(raw.id, 128);
  const title = readRequiredString(raw.title, 500);
  const domain = readRequiredString(raw.domain, 32);
  if (!id || !title || !domain) return null;
  if (
    typeof raw.source !== "string" ||
    !VALID_TABLE_SOURCES.has(raw.source as BpsTableResult["source"])
  ) {
    return null;
  }
  if (!Array.isArray(raw.headers) || !Array.isArray(raw.rows)) return null;

  const headers = raw.headers
    .slice(0, 100)
    .map((h) => (typeof h === "string" ? h.slice(0, 300) : String(h ?? "").slice(0, 300)));
  const rows: (string | number | null)[][] = [];
  for (const r of raw.rows.slice(0, 2000)) {
    if (!Array.isArray(r)) continue;
    rows.push(r.slice(0, 100).map(readCellValue));
  }

  const domainName = readOptionalString(raw.domainName, 200);
  const subject = readOptionalString(raw.subject, 200);
  const updatedAt = readOptionalString(raw.updatedAt, 100);
  const unit = readOptionalString(raw.unit, 100);
  const notes = readOptionalString(raw.notes, 2000);
  const excelUrl = sanitizeBpsHref(raw.excelUrl);
  const officialUrl = sanitizeBpsHref(raw.officialUrl);
  const dynamicMeta = sanitizeStoredDynamicMeta(raw.dynamicMeta);

  return {
    id,
    title,
    domain,
    source: raw.source as BpsTableResult["source"],
    headers,
    rows,
    ...(domainName ? { domainName } : {}),
    ...(subject ? { subject } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(unit ? { unit } : {}),
    ...(notes ? { notes } : {}),
    ...(excelUrl ? { excelUrl } : {}),
    ...(officialUrl ? { officialUrl } : {}),
    ...(dynamicMeta ? { dynamicMeta } : {}),
  };
}

function sanitizeStoredChart(raw: unknown): BpsChartSeries | null {
  if (!isPlainRecord(raw)) return null;
  const id = readRequiredString(raw.id, 128);
  const title = readRequiredString(raw.title, 500);
  const xAxisKey = readRequiredString(raw.xAxisKey, 64);
  if (!id || !title || !xAxisKey) return null;
  if (!Array.isArray(raw.seriesKeys) || !Array.isArray(raw.data)) return null;

  const seriesKeys: BpsChartSeries["seriesKeys"] = [];
  for (const sk of raw.seriesKeys.slice(0, 20)) {
    if (!isPlainRecord(sk)) continue;
    const key = readRequiredString(sk.key, 64);
    const label = readRequiredString(sk.label, 200);
    if (!key || !label || FORBIDDEN_RECORD_KEYS.has(key)) continue;
    const color = readOptionalString(sk.color, 32);
    seriesKeys.push({ key, label, ...(color ? { color } : {}) });
  }
  if (seriesKeys.length === 0) return null;

  const data: Array<Record<string, string | number | null>> = [];
  for (const point of raw.data.slice(0, 500)) {
    if (!isPlainRecord(point)) continue;
    const cleanPoint: Record<string, string | number | null> = {};
    let fieldCount = 0;
    for (const [k, v] of Object.entries(point)) {
      if (fieldCount >= 30) break;
      if (FORBIDDEN_RECORD_KEYS.has(k) || k.length > 64) continue;
      cleanPoint[k] = readCellValue(v);
      fieldCount += 1;
    }
    data.push(cleanPoint);
  }

  const subtitle = readOptionalString(raw.subtitle, 300);
  const unit = readOptionalString(raw.unit, 100);
  const chartType =
    typeof raw.chartType === "string" &&
    VALID_CHART_TYPES.has(raw.chartType as NonNullable<BpsChartSeries["chartType"]>)
      ? (raw.chartType as BpsChartSeries["chartType"])
      : undefined;

  return {
    id,
    title,
    xAxisKey,
    seriesKeys,
    data,
    ...(subtitle ? { subtitle } : {}),
    ...(unit ? { unit } : {}),
    ...(chartType ? { chartType } : {}),
  };
}

function sanitizeStoredResource(raw: unknown): BpsResourceItem | null {
  if (!isPlainRecord(raw)) return null;
  const id = readRequiredString(raw.id, 128);
  const title = readRequiredString(raw.title, 500);
  if (!id || !title) return null;
  if (
    typeof raw.kind !== "string" ||
    !VALID_RESOURCE_KINDS.has(raw.kind as BpsResourceItem["kind"])
  ) {
    return null;
  }

  const domain = readOptionalString(raw.domain, 32);
  const domainName = readOptionalString(raw.domainName, 200);
  const abstract = readOptionalString(raw.abstract, 3000);
  const date = readOptionalString(raw.date, 100);
  const pdfUrl = sanitizeBpsHref(raw.pdfUrl);
  const slideUrl = sanitizeBpsHref(raw.slideUrl);
  const coverUrl = sanitizeClientImageUrl(raw.coverUrl);
  const officialUrl = sanitizeBpsHref(raw.officialUrl);
  const size = readOptionalString(raw.size, 64);
  const issn = readOptionalString(raw.issn, 64);
  const katNo = readOptionalString(raw.katNo, 64);
  const unit = readOptionalString(raw.unit, 100);
  const value = raw.value !== undefined ? readCellValue(raw.value) : undefined;

  return {
    id,
    kind: raw.kind as BpsResourceItem["kind"],
    title,
    ...(domain ? { domain } : {}),
    ...(domainName ? { domainName } : {}),
    ...(abstract ? { abstract } : {}),
    ...(date ? { date } : {}),
    ...(pdfUrl ? { pdfUrl } : {}),
    ...(slideUrl ? { slideUrl } : {}),
    ...(coverUrl ? { coverUrl } : {}),
    ...(officialUrl ? { officialUrl } : {}),
    ...(size ? { size } : {}),
    ...(issn ? { issn } : {}),
    ...(katNo ? { katNo } : {}),
    ...(value !== undefined ? { value } : {}),
    ...(unit ? { unit } : {}),
  };
}

function sanitizeStoredSource(raw: unknown): AgentSourceCitation | null {
  if (!isPlainRecord(raw)) return null;
  const title = readRequiredString(raw.title, 500);
  if (!title) return null;
  if (
    typeof raw.sourceType !== "string" ||
    !VALID_SOURCE_TYPES.has(raw.sourceType as AgentSourceCitation["sourceType"])
  ) {
    return null;
  }
  if (
    typeof raw.resourceType !== "string" ||
    !VALID_RESOURCE_TYPES.has(raw.resourceType as AgentSourceCitation["resourceType"])
  ) {
    return null;
  }

  const id = readOptionalString(raw.id, 128);
  const domain = readOptionalString(raw.domain, 32);
  const domainName = readOptionalString(raw.domainName, 200);
  const period = readOptionalString(raw.period, 100);
  const url = sanitizeBpsHref(raw.url);
  const toolUsed = readOptionalString(raw.toolUsed, 80);

  return {
    title,
    sourceType: raw.sourceType as AgentSourceCitation["sourceType"],
    resourceType: raw.resourceType as AgentSourceCitation["resourceType"],
    ...(id ? { id } : {}),
    ...(domain ? { domain } : {}),
    ...(domainName ? { domainName } : {}),
    ...(period ? { period } : {}),
    ...(url ? { url } : {}),
    ...(toolUsed ? { toolUsed } : {}),
  };
}

function sanitizeStoredDomain(raw: unknown): BpsDomain | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const domain_id = readRequiredString(raw.domain_id, 32);
  const domain_name = readRequiredString(raw.domain_name, 200);
  if (!domain_id || !domain_name) return undefined;
  const domain_url = sanitizeBpsHref(raw.domain_url) ?? "https://www.bps.go.id";
  const level =
    typeof raw.level === "string" &&
    VALID_DOMAIN_LEVELS.has(raw.level as NonNullable<BpsDomain["level"]>)
      ? (raw.level as BpsDomain["level"])
      : undefined;
  const province_id = readOptionalString(raw.province_id, 32);

  return {
    domain_id,
    domain_name,
    domain_url,
    ...(level ? { level } : {}),
    ...(province_id ? { province_id } : {}),
  };
}

function sanitizeStoredOntologyLink(raw: unknown): AgentOntologyLink | null {
  if (!isPlainRecord(raw)) return null;
  const id = readRequiredString(raw.id, 128);
  const label = readRequiredString(raw.label, 200);
  if (!id || !label) return null;

  const domain = readOptionalString(raw.domain, 80);
  const summary = readOptionalString(raw.summary, 600);
  const confusedWith = Array.isArray(raw.confusedWith)
    ? raw.confusedWith
        .slice(0, 10)
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 120))
    : undefined;

  return {
    id,
    label,
    ...(domain ? { domain } : {}),
    ...(summary ? { summary } : {}),
    ...(confusedWith && confusedWith.length > 0 ? { confusedWith } : {}),
  };
}

function sanitizeStoredClarification(raw: unknown): AgentClarificationCard | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const topic = readRequiredString(raw.topic, 120);
  const question = readRequiredString(raw.question, 300);
  const step =
    typeof raw.step === "number" && Number.isInteger(raw.step) && raw.step >= 1
      ? Math.min(raw.step, 10)
      : null;
  const totalSteps =
    typeof raw.totalSteps === "number" && Number.isInteger(raw.totalSteps) && raw.totalSteps >= 1
      ? Math.min(raw.totalSteps, 10)
      : null;
  if (!topic || !question || step === null || totalSteps === null || !Array.isArray(raw.options)) {
    return undefined;
  }

  const options: AgentClarificationOption[] = [];
  for (const entry of raw.options.slice(0, 16)) {
    if (!isPlainRecord(entry)) continue;
    const label = readRequiredString(entry.label, 120);
    const value = readRequiredString(entry.value, 160);
    if (!label || !value) continue;
    const description = readOptionalString(entry.description, 240);
    const recommended = typeof entry.recommended === "boolean" ? entry.recommended : undefined;
    options.push({
      label,
      value,
      ...(description ? { description } : {}),
      ...(recommended ? { recommended } : {}),
    });
  }
  if (options.length === 0) return undefined;

  const selectedSummary: Array<{ label: string; value: string }> = [];
  if (Array.isArray(raw.selectedSummary)) {
    for (const item of raw.selectedSummary.slice(0, 8)) {
      if (!isPlainRecord(item)) continue;
      const label = readRequiredString(item.label, 40);
      const value = readRequiredString(item.value, 120);
      if (label && value) selectedSummary.push({ label, value });
    }
  }

  const hint = readOptionalString(raw.hint, 260);
  const allowOther = typeof raw.allowOther === "boolean" ? raw.allowOther : undefined;
  const otherPlaceholder = readOptionalString(raw.otherPlaceholder, 160);
  const gridColumns =
    raw.gridColumns === 1 || raw.gridColumns === 2 || raw.gridColumns === 3
      ? raw.gridColumns
      : undefined;

  return {
    topic,
    step,
    totalSteps,
    selectedSummary,
    question,
    ...(hint ? { hint } : {}),
    options,
    ...(allowOther ? { allowOther } : {}),
    ...(otherPlaceholder ? { otherPlaceholder } : {}),
    ...(gridColumns ? { gridColumns } : {}),
  };
}

export function sanitizeStoredPayload(raw: unknown): AgentResponsePayload | undefined {
  if (!isPlainRecord(raw)) return undefined;
  if (typeof raw.answer !== "string") return undefined;

  const answer = raw.answer.slice(0, MAX_STORED_ASSISTANT_CHARS);
  const mode: AgentResponsePayload["mode"] =
    raw.mode === "gemini" || raw.mode === "fallback" ? raw.mode : "fallback";

  const tables = Array.isArray(raw.tables)
    ? raw.tables
        .slice(0, 40)
        .map(sanitizeStoredTable)
        .filter((t): t is BpsTableResult => t !== null)
    : [];
  const charts = Array.isArray(raw.charts)
    ? raw.charts
        .slice(0, 12)
        .map(sanitizeStoredChart)
        .filter((c): c is BpsChartSeries => c !== null)
    : [];
  const resources = Array.isArray(raw.resources)
    ? raw.resources
        .slice(0, 50)
        .map(sanitizeStoredResource)
        .filter((r): r is BpsResourceItem => r !== null)
    : [];
  const sources = Array.isArray(raw.sources)
    ? raw.sources
        .slice(0, 80)
        .map(sanitizeStoredSource)
        .filter((s): s is AgentSourceCitation => s !== null)
    : [];

  const resolvedDomain = sanitizeStoredDomain(raw.resolvedDomain);
  const toolsCalled = Array.isArray(raw.toolsCalled)
    ? raw.toolsCalled
        .slice(0, 30)
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 80))
    : undefined;
  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings
        .slice(0, 10)
        .filter((w): w is string => typeof w === "string" && w.trim().length > 0)
        .map((w) => w.trim().slice(0, 500))
    : undefined;
  const preferredTab =
    typeof raw.preferredTab === "string" &&
    VALID_PREFERRED_TABS.has(raw.preferredTab as AgentPreferredTab)
      ? (raw.preferredTab as AgentPreferredTab)
      : undefined;
  const activeSkill = readOptionalString(raw.activeSkill, 64);
  const featuredPublication = sanitizeStoredResource(raw.featuredPublication) ?? undefined;
  const pdfTableCatalog = Array.isArray(raw.pdfTableCatalog)
    ? raw.pdfTableCatalog
        .slice(0, 120)
        .map((entry): BpsPdfTableCatalogItem | null => {
          if (!isPlainRecord(entry)) return null;
          const title = readRequiredString(entry.title, 400);
          const pdfPage =
            typeof entry.pdfPage === "number" &&
            Number.isInteger(entry.pdfPage) &&
            entry.pdfPage >= 1
              ? entry.pdfPage
              : null;
          if (!title || pdfPage === null) return null;
          const number = readOptionalString(entry.number, 32);
          const section = readOptionalString(entry.section, 120);
          const printedPage =
            typeof entry.printedPage === "number" &&
            Number.isInteger(entry.printedPage) &&
            entry.printedPage >= 1
              ? entry.printedPage
              : undefined;
          const extracted =
            typeof entry.extracted === "boolean" ? entry.extracted : undefined;
          return {
            ...(number ? { number } : {}),
            title,
            ...(section ? { section } : {}),
            ...(printedPage !== undefined ? { printedPage } : {}),
            pdfPage,
            ...(extracted !== undefined ? { extracted } : {}),
          };
        })
        .filter((x): x is BpsPdfTableCatalogItem => x !== null)
    : undefined;
  const relatedConcepts = Array.isArray(raw.relatedConcepts)
    ? raw.relatedConcepts
        .slice(0, 10)
        .map(sanitizeStoredOntologyLink)
        .filter((c): c is AgentOntologyLink => c !== null)
    : undefined;

  const choices = Array.isArray(raw.choices)
    ? raw.choices
        .slice(0, 16)
        .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        .map((c) => c.trim().slice(0, 160))
    : undefined;
  const clarification = sanitizeStoredClarification(raw.clarification);
  const responseDurationMs =
    typeof raw.responseDurationMs === "number" &&
    Number.isFinite(raw.responseDurationMs) &&
    raw.responseDurationMs >= 0 &&
    raw.responseDurationMs <= 600_000
      ? Math.round(raw.responseDurationMs)
      : undefined;

  return {
    answer,
    tables,
    charts,
    resources,
    sources,
    mode,
    ...(choices && choices.length > 0 ? { choices } : {}),
    ...(clarification ? { clarification } : {}),
    ...(resolvedDomain ? { resolvedDomain } : {}),
    ...(toolsCalled && toolsCalled.length > 0 ? { toolsCalled } : {}),
    ...(warnings && warnings.length > 0 ? { warnings } : {}),
    ...(preferredTab ? { preferredTab } : {}),
    ...(activeSkill ? { activeSkill } : {}),
    ...(featuredPublication ? { featuredPublication } : {}),
    ...(pdfTableCatalog && pdfTableCatalog.length > 0 ? { pdfTableCatalog } : {}),
    ...(relatedConcepts && relatedConcepts.length > 0 ? { relatedConcepts } : {}),
    ...(responseDurationMs !== undefined ? { responseDurationMs } : {}),
  };
}

export function sanitizeStoredMessage(raw: unknown): ChatMessage | null {
  if (!isPlainRecord(raw)) return null;
  const id = readRequiredString(raw.id, 128);
  if (!id) return null;
  if (raw.role !== "user" && raw.role !== "assistant") return null;
  if (typeof raw.content !== "string") return null;

  const maxChars =
    raw.role === "user" ? MAX_STORED_USER_CHARS : MAX_STORED_ASSISTANT_CHARS;
  const content = raw.content.slice(0, maxChars);
  const createdAt = readOptionalString(raw.createdAt, 64) ?? new Date().toISOString();
  const isError = typeof raw.isError === "boolean" ? raw.isError : undefined;
  const feedback =
    raw.role === "assistant" && (raw.feedback === "like" || raw.feedback === "dislike")
      ? raw.feedback
      : undefined;
  const payload =
    raw.role === "assistant" ? sanitizeStoredPayload(raw.payload) : undefined;

  return {
    id,
    role: raw.role,
    content,
    createdAt,
    ...(payload ? { payload } : {}),
    ...(isError ? { isError } : {}),
    ...(feedback ? { feedback } : {}),
  };
}
