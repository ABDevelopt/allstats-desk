import { Type, type FunctionDeclaration } from "@google/genai";
import { isSafeBpsHttpsUrl } from "@/lib/security/client-url";
import { resolveDomainFromQuery } from "@/lib/bps/domain-resolver";
import {
  getBpsConceptById,
  getDimensionProfileForConcept,
  getDisseminationForConcept,
  resolveBpsOntology,
} from "@/lib/bps/ontology";
import {
  lookupBpsKnowledge,
  parseClassificationQuery,
  resolveBpsClassification,
} from "@/lib/bps/ontology/sqlite-store";
import {
  enqueuePdfTablePreindex,
  filterIndexedTablesByQuery,
  getIndexedPdfTables,
} from "@/lib/bps/pdf-table-index";
import {
  globalSearchBps,
  scrapePressReleases,
  scrapePublications,
  scrapeStatisticsTables,
} from "@/lib/bps/scraper";
import type {
  AgentSourceCitation,
  BpsChartSeries,
  BpsDomain,
  BpsPressRelease,
  BpsPublication,
  BpsResourceItem,
  BpsSearchResult,
  BpsStrategicIndicator,
  BpsTableResult,
} from "@/lib/bps/types";
import {
  dynamicDataToTableAndChart,
  getCsaTableDetail,
  getDynamicData,
  getStaticTableDetail,
  getStrategicIndicators,
  indicatorsToTable,
  listCsaTables,
  listPressReleases,
  listPublications,
  normalizeBpsCoverUrl,
  resolvePublicationMetadata,
  searchBpsContent,
  searchRankedDynamicVars,
  searchStaticTables,
  type BpsSearchContentModel,
  type GetDynamicDataOptions,
} from "@/lib/bps/webapi";
import { buildBpsTableUrl, pickSpecificBpsUrl } from "@/lib/bps/url";

/** Request-scoped accumulator collected across agent tool calls. */
export interface AgentAccumulator {
  tables: BpsTableResult[];
  charts: BpsChartSeries[];
  resources: BpsResourceItem[];
  sources: AgentSourceCitation[];
  resolvedDomain?: BpsDomain;
  toolsCalled: string[];
  warnings: string[];
}

export function createAgentAccumulator(): AgentAccumulator {
  return {
    tables: [],
    charts: [],
    resources: [],
    sources: [],
    toolsCalled: [],
    warnings: [],
  };
}

function pushUniqueTable(acc: AgentAccumulator, table: BpsTableResult): void {
  if (!acc.tables.some((t) => t.id === table.id && t.source === table.source)) {
    acc.tables.push(table);
  }
}

function pushUniqueChart(acc: AgentAccumulator, chart: BpsChartSeries): void {
  if (!acc.charts.some((c) => c.id === chart.id)) {
    acc.charts.push(chart);
  }
}

export function mergeResourceMetadata(
  existing: BpsResourceItem,
  incoming: BpsResourceItem,
): BpsResourceItem {
  const upgradedKind =
    existing.kind === "search" && incoming.kind !== "search"
      ? incoming.kind
      : existing.kind;
  return {
    ...existing,
    kind: upgradedKind,
    title:
      incoming.title && incoming.title.length > existing.title.length
        ? incoming.title
        : existing.title,
    domain:
      existing.domain && existing.domain !== "all"
        ? existing.domain
        : (incoming.domain ?? existing.domain),
    domainName:
      existing.domainName && existing.domainName !== "Semua Domain BPS"
        ? existing.domainName
        : (incoming.domainName ?? existing.domainName),
    abstract: existing.abstract || incoming.abstract,
    date: existing.date || incoming.date,
    pdfUrl: existing.pdfUrl || incoming.pdfUrl,
    slideUrl: existing.slideUrl || incoming.slideUrl,
    coverUrl: existing.coverUrl || incoming.coverUrl,
    officialUrl: existing.officialUrl || incoming.officialUrl,
    apiEndpoint: existing.apiEndpoint || incoming.apiEndpoint,
    size: existing.size || incoming.size,
    issn: existing.issn || incoming.issn,
    katNo: existing.katNo || incoming.katNo,
    value: existing.value ?? incoming.value,
    unit: existing.unit || incoming.unit,
  };
}

function pushUniqueResource(acc: AgentAccumulator, item: BpsResourceItem): void {
  const existingIdx = acc.resources.findIndex(
    (r) =>
      (r.kind === item.kind && r.id === item.id) ||
      (Boolean(item.officialUrl) &&
        Boolean(r.officialUrl) &&
        r.officialUrl === item.officialUrl) ||
      (Boolean(item.id) &&
        r.id === item.id &&
        (r.kind === "publication" || item.kind === "publication")),
  );
  if (existingIdx >= 0) {
    acc.resources[existingIdx] = mergeResourceMetadata(
      acc.resources[existingIdx],
      item,
    );
    return;
  }
  acc.resources.push(item);
}

function normalizeSourceTitleKey(title: string): string {
  return title.toLowerCase().replace(/\s+/g, " ").trim();
}

function pushUniqueSource(
  acc: AgentAccumulator,
  citation: AgentSourceCitation,
): void {
  const cleanTitle = citation.title?.trim();
  if (!cleanTitle) return;
  const normalizedTitle = normalizeSourceTitleKey(cleanTitle);
  const cleanUrl = pickSpecificBpsUrl(citation.url);

  const existingIdx = acc.sources.findIndex(
    (s) =>
      (cleanUrl && s.url && s.url === cleanUrl) ||
      (s.resourceType === citation.resourceType &&
        Boolean(citation.id) &&
        s.id === citation.id) ||
      (s.resourceType === citation.resourceType &&
        normalizeSourceTitleKey(s.title) === normalizedTitle),
  );

  if (existingIdx >= 0) {
    const existing = acc.sources[existingIdx];
    acc.sources[existingIdx] = {
      ...existing,
      id: existing.id || citation.id,
      domain: existing.domain || citation.domain,
      domainName: existing.domainName || citation.domainName,
      period: existing.period || citation.period,
      url: existing.url || cleanUrl,
      apiEndpoint: existing.apiEndpoint || citation.apiEndpoint,
      toolUsed: existing.toolUsed || citation.toolUsed,
    };
    return;
  }

  acc.sources.push({
    ...citation,
    title: cleanTitle,
    ...(cleanUrl ? { url: cleanUrl } : { url: undefined }),
  });
}

export function extractYearScore(
  ...candidates: Array<string | undefined | null>
): number {
  let best = 0;
  for (const c of candidates) {
    if (!c) continue;
    const matches = c.match(/\b(19\d{2}|20\d{2})\b/g);
    if (!matches) continue;
    for (const m of matches) {
      const y = Number(m);
      if (y > best) best = y;
    }
  }
  return best;
}

export function sortByNewestYear<T>(
  items: T[],
  getFields: (item: T) => Array<string | undefined | null>,
): T[] {
  return [...items].sort((a, b) => {
    const ya = extractYearScore(...getFields(a));
    const yb = extractYearScore(...getFields(b));
    return yb - ya;
  });
}

export function publicationToResource(
  pub: BpsPublication,
  domain?: BpsDomain,
): BpsResourceItem {
  const officialUrl = pickSpecificBpsUrl(pub.officialUrl);
  const coverUrl = normalizeBpsCoverUrl(
    pub.cover,
    pub.domain ?? domain?.domain_id,
    domain?.domain_url,
  );
  return {
    id: pub.pub_id,
    kind: "publication",
    title: pub.title,
    domain: pub.domain ?? domain?.domain_id ?? "all",
    domainName: pub.domainName ?? domain?.domain_name,
    abstract: pub.abstract,
    date: pub.rl_date ?? pub.sch_date,
    pdfUrl: pub.pdf,
    ...(coverUrl ? { coverUrl } : {}),
    ...(officialUrl ? { officialUrl } : {}),
    size: pub.size,
    issn: pub.issn,
    katNo: pub.kat_no,
  };
}

export function pressReleaseToResource(
  brs: BpsPressRelease,
  domain?: BpsDomain,
): BpsResourceItem {
  const officialUrl = pickSpecificBpsUrl(brs.officialUrl);
  const coverUrl = normalizeBpsCoverUrl(
    brs.thumbnail,
    brs.domain ?? domain?.domain_id,
    domain?.domain_url,
  );
  return {
    id: brs.brs_id,
    kind: "pressrelease",
    title: brs.title,
    domain: brs.domain ?? domain?.domain_id ?? "all",
    domainName: brs.domainName ?? domain?.domain_name,
    abstract: brs.abstract,
    date: brs.rl_date,
    pdfUrl: brs.pdf,
    slideUrl: brs.slide,
    ...(coverUrl ? { coverUrl } : {}),
    ...(officialUrl ? { officialUrl } : {}),
    size: brs.size,
  };
}

export function indicatorToResource(ind: BpsStrategicIndicator): BpsResourceItem {
  const officialUrl = pickSpecificBpsUrl(ind.officialUrl);
  return {
    id: ind.id,
    kind: "indicator",
    title: ind.title || ind.name || `Indikator ${ind.id}`,
    domain: ind.domain,
    domainName: ind.domainName,
    date: ind.period,
    ...(officialUrl ? { officialUrl } : {}),
    ...(ind.apiEndpoint ? { apiEndpoint: ind.apiEndpoint } : {}),
    value: ind.value,
    unit: ind.unit,
  };
}

export function searchHitToResource(
  hit: BpsSearchResult,
  index: number,
  preferredKind?: BpsResourceItem["kind"],
): BpsResourceItem {
  const officialUrl = pickSpecificBpsUrl(hit.url);
  const coverUrl = normalizeBpsCoverUrl(hit.coverUrl, hit.domain);
  const lowerCategory = hit.category?.toLowerCase() ?? "";
  const lowerUrl = hit.url.toLowerCase();
  const isInfographic =
    preferredKind === "infographic" ||
    lowerCategory.includes("infografis") ||
    lowerUrl.includes("/infographic");
  const isPublication =
    !isInfographic &&
    (preferredKind === "publication" ||
      lowerCategory.includes("publikasi") ||
      lowerCategory.includes("publication") ||
      /\/(?:id|en)\/publication\//i.test(hit.url));
  const isPressRelease =
    !isInfographic &&
    !isPublication &&
    (preferredKind === "pressrelease" ||
      lowerCategory === "brs" ||
      lowerCategory.includes("berita resmi") ||
      /\/(?:id|en)\/pressrelease\//i.test(hit.url));
  return {
    id: hit.id || `search-${index}-${hit.url.slice(-24)}`,
    kind: isInfographic
      ? "infographic"
      : isPublication
        ? "publication"
        : isPressRelease
          ? "pressrelease"
          : (preferredKind ?? "search"),
    title: hit.title,
    domain: hit.domain ?? "all",
    domainName: hit.domainName,
    abstract: hit.snippet,
    date: hit.date,
    ...(coverUrl ? { coverUrl } : {}),
    ...(officialUrl ? { officialUrl } : {}),
  };
}

/** Gemini FunctionDeclarations for BPS Data Agent tools. */
export const BPS_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "resolve_bps_concept",
    description:
      "Resolve everyday Indonesian statistical terms, BPS acronyms/concepts (e.g. 'daya beli petani', 'P1 dan P2', 'ADHB vs ADHK', 'TPT vs TPAK', 'NTP', 'TPK', 'IPM', 'Sensus Ekonomi'), official SDSN/SIRUSA definitions, and hierarchical BPS statistical classifications (KBLI 2025 22-category A-V / 5-digit codes, KBJI 2026 6-digit XXXX.XX codes, HS codes) into official BPS terminology, catalog search keywords, plain-language definitions, disambiguation notes, and related indicators.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description:
            "User statistical term, layman phrase, BPS acronym, SDSN concept, or KBLI 2025 / KBJI 2026 / HS classification code or description to resolve.",
        },
        scheme: {
          type: Type.STRING,
          description:
            "Optional classification scheme filter: 'kbli2025', 'kbji2026', 'hs', 'sdsn', 'sirusa', 'csa', or 'mskeg'.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "resolve_region",
    description:
      "Resolve an Indonesian administrative region name or abbreviation (e.g. 'Indonesia', 'Kalimantan Timur', 'Kaltim', 'Penajam Paser Utara', 'PPU', 'Jawa Barat') into its BPS domain code ('all' for all domains when unspecified, '0000' national, 'XX00' province, 'XXXX' regency/city).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Region name, abbreviation, or full user query.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "search_bps_global",
    description:
      "Search across the official BPS AllStats search engine (searchengine.web.bps.go.id) for tables, publications, press releases, news, or infographics, scoped by BPS domain ('all' for all domains across Indonesia, or 4-digit mfd).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Search keywords in Indonesian (e.g. 'kemiskinan kalimantan timur').",
        },
        domain: {
          type: Type.STRING,
          description: "Optional BPS domain code (mfd), e.g. 'all' (default), '0000', '6400', '6409'.",
        },
        content: {
          type: Type.STRING,
          description:
            "Content filter: 'all', 'table', 'publication', 'pressrelease', 'news', or 'infographic'. Defaults to 'all'.",
        },
        page: {
          type: Type.INTEGER,
          description: "Result page number (starting at 1).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "search_bps_deep",
    description:
      "Call BPS Official Web API Deep/Content Search (/v1/searching/content/) for full-text relevance search inside publications, statistical tables, press releases, news, or infographics across all domains ('all') or a specific 4-digit domain. For 'publication', also resolves PDF download URLs when needed.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        domain: {
          type: Type.STRING,
          description: "BPS domain code: 'all' (all domains, default) or 4-digit code (e.g. '0000', '6400', '6409').",
        },
        model: {
          type: Type.STRING,
          description:
            "Content model: 'publication', 'tablestatistic', 'pressrelease', 'news', or 'infographic'. Defaults to 'publication'.",
        },
        keyword: {
          type: Type.STRING,
          description: "Deep-search keywords (e.g. 'kelapa sawit', 'stunting', 'inflasi komoditas').",
        },
        from: {
          type: Type.STRING,
          description: "Optional start date YYYY-MM-DD.",
        },
        to: {
          type: Type.STRING,
          description: "Optional end date YYYY-MM-DD.",
        },
        page: {
          type: Type.INTEGER,
          description: "Page number (starting at 1).",
        },
      },
      required: ["keyword"],
    },
  },
  {
    name: "get_yearbook_tables",
    description:
      "List or retrieve CSA / Yearbook Dataset tables (including tablesource=3 'Dalam Angka' tables) via /model/tablestatistic/ for a BPS domain.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        domain: {
          type: Type.STRING,
          description: "BPS domain code: 'all' (default) or 4-digit code (e.g. '0000', '6400', '6409').",
        },
        tableId: {
          type: Type.STRING,
          description: "Optional CSA table ID to fetch full table detail directly.",
        },
        subject: {
          type: Type.INTEGER,
          description: "Optional CSA subject ID filter.",
        },
        year: {
          type: Type.INTEGER,
          description: "Optional 4-digit year filter when fetching tableId detail.",
        },
        page: {
          type: Type.INTEGER,
          description: "Page number when listing (starting at 1).",
        },
      },
    },
  },
  {
    name: "read_publication_pdf",
    description:
      "Download an official BPS publication or BRS PDF from *.bps.go.id, locate the pages matching the user's topic via TOC/keyword indexing, and extract the statistical table or numbers directly from the PDF. Use this whenever statistical tables lack the requested data or year, but a publication PDF exists.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        pdfUrl: {
          type: Type.STRING,
          description: "Official BPS PDF download URL (must be on *.bps.go.id / webapi.bps.go.id).",
        },
        pubTitle: {
          type: Type.STRING,
          description: "Publication or BRS title for citation.",
        },
        query: {
          type: Type.STRING,
          description: "Specific topic, indicator, or table title to locate inside the PDF.",
        },
        domain: {
          type: Type.STRING,
          description: "BPS domain code (default 'all').",
        },
        maxPages: {
          type: Type.INTEGER,
          description: "Optional maximum number of PDF pages to inspect and extract (default 6, clamped 1..10).",
        },
      },
      required: ["pdfUrl", "query"],
    },
  },
  {
    name: "get_static_tables",
    description:
      "Search ready-to-read static statistical tables for a BPS domain by keyword. Returns table IDs and titles so you can call get_static_table_detail.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        domain: {
          type: Type.STRING,
          description: "BPS domain code (default 'all'; 4-digit '0000' national, '6400' province, '6409' regency).",
        },
        keyword: {
          type: Type.STRING,
          description: "Topic keyword in Indonesian (e.g. 'penduduk miskin', 'inflasi', 'pengangguran').",
        },
        page: {
          type: Type.INTEGER,
          description: "Page number (starting at 1).",
        },
      },
      required: ["keyword"],
    },
  },
  {
    name: "get_static_table_detail",
    description:
      "Retrieve the full parsed headers, rows, units, and notes of a specific static statistical table by domain and tableId.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        domain: {
          type: Type.STRING,
          description: "BPS domain code (default 'all'; 4-digit '0000', '6400', '6409').",
        },
        tableId: {
          type: Type.STRING,
          description: "Static table ID obtained from get_static_tables.",
        },
      },
      required: ["domain", "tableId"],
    },
  },
  {
    name: "get_dynamic_variables",
    description:
      "Search multidimensional dynamic data variables (Query Builder) by domain and keyword. Returns var_id values for get_dynamic_data.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        domain: {
          type: Type.STRING,
          description: "BPS domain code (default 'all'; 4-digit '0000', '6400', '6409').",
        },
        keyword: {
          type: Type.STRING,
          description: "Indicator or variable keyword in Indonesian.",
        },
        page: {
          type: Type.INTEGER,
          description: "Page number (starting at 1).",
        },
      },
      required: ["keyword"],
    },
  },
  {
    name: "get_dynamic_data",
    description:
      "Fetch multidimensional dynamic statistical data for a varId (with optional dimension/period filters vervar, turvar, th, turtahun, yearCount) and convert it into structured table rows and trend chart series.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        domain: {
          type: Type.STRING,
          description: "BPS domain code (default 'all'; 4-digit '0000', '6400', '6409').",
        },
        varId: {
          type: Type.STRING,
          description: "Variable ID (var_id) obtained from get_dynamic_variables.",
        },
        th: {
          type: Type.STRING,
          description: "Optional BPS year ID filter (semicolon-separated for multiple).",
        },
        vervar: {
          type: Type.STRING,
          description: "Optional vertical variable ID filter (e.g. region or category val).",
        },
        turvar: {
          type: Type.STRING,
          description: "Optional derived variable ID filter (turunan variabel).",
        },
        turtahun: {
          type: Type.STRING,
          description: "Optional sub-period ID filter (e.g. month, quarter, semester).",
        },
        yearCount: {
          type: Type.INTEGER,
          description: "Optional number of newest years to fetch when 'th' is omitted (default 5, clamped 1..10).",
        },
      },
      required: ["varId"],
    },
  },
  {
    name: "get_publications",
    description:
      "Search official BPS statistical publications (books, yearbooks, reports) with abstract and PDF download URLs.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        domain: {
          type: Type.STRING,
          description: "BPS domain code (default 'all'; 4-digit '0000', '6400', '6409').",
        },
        keyword: {
          type: Type.STRING,
          description: "Publication search keyword.",
        },
        page: {
          type: Type.INTEGER,
          description: "Page number (starting at 1).",
        },
      },
      required: ["keyword"],
    },
  },
  {
    name: "get_press_releases",
    description:
      "Search official BPS Berita Resmi Statistik (BRS / Press Releases) with release dates, abstracts, PDFs, and slides.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        domain: {
          type: Type.STRING,
          description: "BPS domain code (default 'all'; 4-digit '0000', '6400', '6409').",
        },
        keyword: {
          type: Type.STRING,
          description: "Press release search keyword.",
        },
        page: {
          type: Type.INTEGER,
          description: "Page number (starting at 1).",
        },
      },
      required: ["keyword"],
    },
  },
  {
    name: "get_strategic_indicators",
    description:
      "Retrieve BPS strategic macro indicators (e.g. inflation, poverty rate, unemployment, economic growth, HDI) for a specific domain.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        domain: {
          type: Type.STRING,
          description: "BPS domain code (default 'all'; 4-digit '0000', '6400', '6409').",
        },
      },
    },
  },
];

const KNOWN_TOOL_NAMES = new Set(
  BPS_TOOL_DECLARATIONS.map((d) => d.name).filter((n): n is string => Boolean(n)),
);

const ALLOWED_CONCEPT_SCHEMES = new Set([
  "kbli2025",
  "kbli2020",
  "kbji2026",
  "hs",
  "sdsn",
  "sdsn_klasifikasi",
  "sirusa",
  "csa",
  "mskeg",
  "kbki",
]);

const SAFE_ID_PATTERN = /^[a-zA-Z0-9._:+-]{1,64}$/;
const SAFE_DIMENSION_FILTER_PATTERN = /^[a-zA-Z0-9;._-]{1,128}$/;
const SAFE_DATE_PARAM_PATTERN = /^(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))?$/;
const CONTROL_CHAR_STRIP = /[\u0000-\u001f\u007f]+/g;

function normalizeToolArgs(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  return raw as Record<string, unknown>;
}

function asString(val: unknown, fallback = "", maxLength = 300): string {
  const raw =
    typeof val === "string"
      ? val
      : typeof val === "number" && Number.isFinite(val)
        ? String(val)
        : fallback;
  return raw.replace(CONTROL_CHAR_STRIP, " ").trim().slice(0, maxLength);
}

function asPositiveInt(val: unknown, fallback = 1, max = 50): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(max, Math.floor(n));
}

function asOptionalClampedInt(
  val: unknown,
  min: number,
  max: number,
): number | undefined {
  if (val === undefined || val === null || val === "") return undefined;
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function asOptionalBoundedInt(
  val: unknown,
  min: number,
  max: number,
): number | undefined {
  if (val === undefined || val === null || val === "") return undefined;
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return undefined;
  const truncated = Math.trunc(n);
  if (truncated < min || truncated > max) return undefined;
  return truncated;
}

function asSafeId(val: unknown): string {
  const candidate = asString(val, "", 64);
  if (!candidate || candidate === "." || candidate === ".." || candidate.includes("..")) {
    return "";
  }
  return SAFE_ID_PATTERN.test(candidate) ? candidate : "";
}

function asSafeDimensionFilter(val: unknown): string | undefined {
  const candidate = asString(val, "", 128);
  if (!candidate || candidate.includes("..")) return undefined;
  return SAFE_DIMENSION_FILTER_PATTERN.test(candidate) ? candidate : undefined;
}

function asSafeDateParam(val: unknown): string | undefined {
  const candidate = asString(val, "", 16);
  return SAFE_DATE_PARAM_PATTERN.test(candidate) ? candidate : undefined;
}

function asSafeConceptScheme(val: unknown): string | undefined {
  const candidate = asString(val, "", 32).toLowerCase();
  return ALLOWED_CONCEPT_SCHEMES.has(candidate) ? candidate : undefined;
}

function resolveEffectiveDomain(
  argDomain: unknown,
  acc: AgentAccumulator,
): string {
  const explicit = asString(argDomain);
  if (explicit.toLowerCase() === "all") {
    return "all";
  }
  if (/^\d{4}$/.test(explicit)) {
    return explicit;
  }
  return acc.resolvedDomain?.domain_id ?? "all";
}

function sanitizeSearchContent(
  raw: unknown,
): "all" | "table" | "publication" | "pressrelease" | "news" | "infographic" {
  const allowed = new Set([
    "all",
    "table",
    "publication",
    "pressrelease",
    "news",
    "infographic",
  ]);
  const s = asString(raw, "all").toLowerCase();
  return allowed.has(s)
    ? (s as "all" | "table" | "publication" | "pressrelease" | "news" | "infographic")
    : "all";
}

function summarizeTableForModel(table: BpsTableResult): Record<string, unknown> {
  return {
    id: table.id,
    title: table.title,
    domain: table.domain,
    domainName: table.domainName,
    source: table.source,
    unit: table.unit,
    updatedAt: table.updatedAt,
    headers: table.headers,
    totalRows: table.rows.length,
    sampleRows: table.rows.slice(0, 25),
    notes: table.notes,
    officialUrl: table.officialUrl,
    apiEndpoint: table.apiEndpoint,
  };
}

/**
 * Dispatches a BPS Agent tool call and records structured tables, charts,
 * resources, citations, and resolved domain in the request-scoped accumulator.
 */
export async function executeAgentTool(
  name: string,
  rawArgs: Record<string, unknown>,
  accumulator: AgentAccumulator = createAgentAccumulator(),
): Promise<Record<string, unknown>> {
  const args = normalizeToolArgs(rawArgs);
  if (!KNOWN_TOOL_NAMES.has(name)) {
    return { error: `Unknown tool: ${asString(name, "unknown", 64)}` };
  }
  if (!accumulator.toolsCalled.includes(name)) {
    accumulator.toolsCalled.push(name);
  }

  switch (name) {
    case "resolve_bps_concept": {
      const query = asString(args.query, "", 240);
      const scheme = asSafeConceptScheme(args.scheme);
      if (!query) {
        return { activated: false, matches: [], error: "Parameter 'query' is required." };
      }
      const resolved = resolveBpsOntology(query, { maxMatches: 4 });
      const parsedClass = parseClassificationQuery(query, scheme);
      const shouldCheckClassification =
        Boolean(parsedClass.scheme) ||
        Boolean(parsedClass.code) ||
        (scheme !== undefined && ["kbli2025", "kbli2020", "kbji2026", "hs", "sdsn_klasifikasi"].includes(scheme.toLowerCase()));

      const classification = shouldCheckClassification
        ? resolveBpsClassification(query, { scheme, limit: 6, includeHierarchy: true })
        : null;

      const knowledge = lookupBpsKnowledge(query, {
        limit: 5,
        tiers: [1],
        schemes: scheme && !shouldCheckClassification ? [scheme] : undefined,
        includeTier0: false,
      });

      return {
        activated: resolved.activated,
        expandedKeywords: resolved.expandedKeywords,
        matches: resolved.matches.map((m) => {
          const dissem = getDisseminationForConcept(m.concept.id);
          const dim =
            m.concept.entityKind === "activity"
              ? null
              : getDimensionProfileForConcept(m.concept.id);
          return {
            id: m.concept.id,
            prefLabel: m.concept.prefLabel,
            acronyms: m.concept.acronyms,
            score: m.score,
            matchType: m.matchType,
            catalogKeywords: m.concept.catalogKeywords,
            plainDefinition: m.concept.plainDefinition,
            disambiguation: m.concept.disambiguation ?? null,
            unit: m.concept.unit ?? null,
            sourceSurvey: m.concept.sourceSurvey ?? null,
            ...(dissem
              ? {
                  dissemination: {
                    survey: dissem.survey,
                    publicationSeries: dissem.publicationSeries,
                    tableKeywords: dissem.tables,
                    ...(dissem.url ? { referenceUrl: dissem.url } : {}),
                  },
                }
              : {}),
            ...(dim
              ? {
                  dimensions: {
                    frequencies: dim.frequencies,
                    ...(dim.semiannualPeriods ? { semiannualPeriods: dim.semiannualPeriods } : {}),
                    ...(dim.basisChoices ? { basisChoices: dim.basisChoices } : {}),
                    regionScope: dim.regionScope,
                  },
                }
              : {}),
            components: (m.concept.components ?? [])
              .map((cid) => getBpsConceptById(cid)?.prefLabel)
              .filter(Boolean),
            confusedWith: (m.concept.confusedWith ?? [])
              .map((cid) => getBpsConceptById(cid)?.prefLabel)
              .filter(Boolean),
          };
        }),
        relatedConcepts: resolved.relatedConcepts.map((r) => ({
          id: r.id,
          prefLabel: r.prefLabel,
          acronyms: r.acronyms,
          plainDefinition: r.plainDefinition,
        })),
        standardMetadata: knowledge.records.slice(0, 4).map((r) => ({
          id: r.id,
          scheme: r.scheme,
          code: r.code ?? null,
          prefLabel: r.prefLabel,
          definition: r.definition,
          unit: r.unit ?? null,
          measure: r.measure ?? null,
          formula: r.formula ?? null,
          subjectCsa: r.subjectCsa ?? null,
          sourceSurvey: r.sourceSurvey ?? null,
        })),
        ...(classification && classification.matches.length > 0
          ? {
              classification: {
                scheme: classification.detectedScheme,
                code: classification.detectedCode,
                exactMatch: classification.exactMatch,
                parent: classification.parent,
                children: classification.children.slice(0, 5),
                matches: classification.matches.slice(0, 5),
              },
            }
          : {}),
      };
    }

    case "resolve_region": {
      const query = asString(args.query, "all");
      const { domain, matchedTerm } = await resolveDomainFromQuery(query);
      accumulator.resolvedDomain = domain;
      return {
        domain,
        matchedTerm: matchedTerm ?? null,
      };
    }

    case "search_bps_global": {
      const query = asString(args.query);
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const content = sanitizeSearchContent(args.content);
      const page = asPositiveInt(args.page, 1);
      if (!query) {
        return { results: [], error: "Parameter 'query' is required." };
      }

      const results = await globalSearchBps(query, content, page, domain, false);
      results.slice(0, 15).forEach((hit, idx) => {
        const mappedResource = searchHitToResource(hit, idx);
        if (idx < 8) {
          pushUniqueResource(accumulator, mappedResource);
        }
        const cleanHitUrl = pickSpecificBpsUrl(hit.url);
        const lowerCat = hit.category?.toLowerCase() ?? "";
        const isTableHit =
          mappedResource.kind === "search" &&
          (lowerCat === "table" ||
            lowerCat.includes("tabel") ||
            /\/(?:id|en)\/statistics-table\//i.test(hit.url));
        const mappedResourceType: AgentSourceCitation["resourceType"] = isTableHit
          ? "table"
          : mappedResource.kind === "publication" ||
              mappedResource.kind === "pressrelease" ||
              mappedResource.kind === "infographic"
            ? mappedResource.kind
            : "search";
        pushUniqueSource(accumulator, {
          id: hit.id,
          title: hit.title,
          sourceType: "scraper",
          resourceType: mappedResourceType,
          domain: hit.domain ?? domain,
          domainName:
            hit.domainName ?? accumulator.resolvedDomain?.domain_name ?? "Semua Domain BPS",
          period: hit.date,
          ...(cleanHitUrl ? { url: cleanHitUrl } : {}),
          toolUsed: name,
        });
      });

      return {
        domain,
        total: results.length,
        results: results.slice(0, 10),
      };
    }

    case "search_bps_deep": {
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const keyword = asString(args.keyword);
      const rawModel = asString(args.model, "publication").toLowerCase();
      const allowedModels = new Set<BpsSearchContentModel>([
        "publication",
        "tablestatistic",
        "pressrelease",
        "news",
        "infographic",
      ]);
      const model: BpsSearchContentModel = allowedModels.has(rawModel as BpsSearchContentModel)
        ? (rawModel as BpsSearchContentModel)
        : "publication";
      const page = asPositiveInt(args.page, 1, 50);
      const from = asSafeDateParam(args.from);
      const to = asSafeDateParam(args.to);

      if (!keyword) {
        return { results: [], error: "Parameter 'keyword' is required." };
      }

      let results = await searchBpsContent(domain, model, keyword, {
        page,
        perpage: 10,
        from,
        to,
      });
      if (model === "publication") {
        results = sortByNewestYear(results, (r) => [r.date, r.title]);
      }

      const deepEndpoint = `https://webapi.bps.go.id/v1/searching/content/domain/${domain}/model/${model}/`;
      const enrichedItems: Array<Record<string, unknown>> = [];
      for (const [idx, hit] of results.slice(0, 10).entries()) {
        let pdfUrl: string | undefined;
        let pubDetailUrl: string | undefined;
        let coverUrl: string | undefined = hit.coverUrl;
        let pushedPubResource = false;
        if (model === "publication" && hit.id && idx < 3) {
          const hitDomain = /^\d{4}$/.test(hit.domain ?? "") ? hit.domain! : domain;
          const pubDetail = await resolvePublicationMetadata(hitDomain, {
            pubId: hit.id,
            title: hit.title,
          }).catch(() => null);
          if (pubDetail) {
            const mergedPub = {
              ...pubDetail,
              cover: pubDetail.cover ?? hit.coverUrl,
              officialUrl: pubDetail.officialUrl ?? pickSpecificBpsUrl(hit.url),
            };
            coverUrl = mergedPub.cover ?? coverUrl;
            pdfUrl = mergedPub.pdf;
            pubDetailUrl = pickSpecificBpsUrl(mergedPub.officialUrl);
            pushUniqueResource(
              accumulator,
              publicationToResource(mergedPub, accumulator.resolvedDomain),
            );
            pushedPubResource = true;
          }
        }
        if (!pushedPubResource) {
          const fallbackKind: BpsResourceItem["kind"] | undefined =
            model === "infographic"
              ? "infographic"
              : model === "publication"
                ? "publication"
                : model === "pressrelease"
                  ? "pressrelease"
                  : undefined;
          pushUniqueResource(
            accumulator,
            searchHitToResource(hit, idx, fallbackKind),
          );
        }
        const preferredUrl =
          pickSpecificBpsUrl(hit.url) ?? pubDetailUrl ?? pickSpecificBpsUrl(pdfUrl);
        pushUniqueSource(accumulator, {
          id: hit.id,
          title: hit.title,
          sourceType: "webapi",
          resourceType:
            model === "publication"
              ? "publication"
              : model === "pressrelease"
                ? "pressrelease"
                : model === "tablestatistic"
                  ? "table"
                  : model === "infographic"
                    ? "infographic"
                    : "search",
          domain: hit.domain ?? domain,
          domainName: hit.domainName ?? accumulator.resolvedDomain?.domain_name,
          period: hit.date,
          ...(preferredUrl ? { url: preferredUrl } : {}),
          apiEndpoint: deepEndpoint,
          toolUsed: name,
        });
        enrichedItems.push({
          ...hit,
          ...(pdfUrl ? { pdfUrl } : {}),
          ...(coverUrl ? { coverUrl } : {}),
        });
      }

      return {
        source: "webapi-deepsearch",
        domain,
        model,
        total: results.length,
        results: enrichedItems,
      };
    }

    case "get_yearbook_tables": {
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const rawTableId = asString(args.tableId, "", 64);
      const tableId = asSafeId(args.tableId);
      const year = asOptionalBoundedInt(args.year, 1900, 2100);

      if (rawTableId && !tableId) {
        return { found: false, domain, error: "Parameter 'tableId' tidak valid." };
      }

      if (tableId) {
        const table = await getCsaTableDetail(domain, tableId, year);
        if (!table) {
          return { found: false, domain, tableId };
        }
        const specificUrl =
          pickSpecificBpsUrl(table.officialUrl) ??
          buildBpsTableUrl({
            id: table.id,
            title: table.title,
            tablesource: table.source === "yearbook" ? "3" : "1",
            domain: table.domain,
            domainUrl: accumulator.resolvedDomain?.domain_url,
          });
        pushUniqueTable(accumulator, table);
        pushUniqueSource(accumulator, {
          id: table.id,
          title: table.title,
          sourceType: "webapi",
          resourceType: "table",
          domain: table.domain,
          domainName: table.domainName ?? accumulator.resolvedDomain?.domain_name,
          period: table.updatedAt ?? (year ? String(year) : undefined),
          ...(specificUrl ? { url: specificUrl } : {}),
          ...(table.apiEndpoint ? { apiEndpoint: table.apiEndpoint } : {}),
          toolUsed: name,
        });
        return {
          found: true,
          table: summarizeTableForModel(table),
        };
      }

      const subject = asOptionalBoundedInt(args.subject, 1, 999_999);
      const page = asPositiveInt(args.page, 1, 50);
      const items = await listCsaTables(domain, subject, page, 20);
      for (const item of items.slice(0, 15)) {
        const tableSrc: "1" | "2" | "3" =
          item.tablesource === "2" ? "2" : item.tablesource === "1" ? "1" : "3";
        const csaUrl = buildBpsTableUrl({
          id: item.id,
          title: item.title,
          tablesource: tableSrc,
          domain,
          domainUrl: accumulator.resolvedDomain?.domain_url,
        });
        pushUniqueSource(accumulator, {
          id: item.id,
          title: item.title,
          sourceType: "webapi",
          resourceType: tableSrc === "2" ? "dynamic" : "table",
          domain,
          domainName: accumulator.resolvedDomain?.domain_name,
          ...(csaUrl ? { url: csaUrl } : {}),
          toolUsed: name,
        });
      }
      return {
        domain,
        total: items.length,
        items: items.slice(0, 15),
      };
    }

    case "read_publication_pdf": {
      const pdfUrl = asString(args.pdfUrl, "", 1024);
      const pubTitle = asString(args.pubTitle, "Publikasi BPS", 300);
      const query = asString(args.query, "", 240);
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const maxPages = asOptionalClampedInt(args.maxPages, 1, 10) ?? 6;

      if (!pdfUrl || !query) {
        return { found: false, error: "Parameters 'pdfUrl' and 'query' are required." };
      }
      if (!isSafeBpsHttpsUrl(pdfUrl)) {
        return {
          found: false,
          error: "URL PDF harus berasal dari domain HTTPS *.bps.go.id.",
        };
      }

      const keyInput = {
        officialUrl: accumulator.resources.find((r) => r.pdfUrl === pdfUrl)?.officialUrl,
        pubId: accumulator.resources.find((r) => r.pdfUrl === pdfUrl)?.id,
        pdfUrl,
      };
      const indexed = getIndexedPdfTables(keyInput);
      if (!indexed) {
        enqueuePdfTablePreindex({
          ...keyInput,
          pdfUrl,
          pubTitle,
          query,
          domain,
          domainName: accumulator.resolvedDomain?.domain_name,
        });
        return {
          found: false,
          indexing: true,
          message:
            "Tabel publikasi PDF belum ada di indeks pra-ekstraksi dan sedang diproses di latar belakang. Pengguna dapat membuka tombol Baca PDF atau tab Ekstrak Tabel pada kartu publikasi.",
        };
      }

      const matched = filterIndexedTablesByQuery(indexed.tables, query, pubTitle);
      const selected = matched.slice(0, maxPages);

      for (const table of selected) {
        pushUniqueTable(accumulator, table);
      }

      if (selected.length > 0) {
        pushUniqueSource(accumulator, {
          title: `${pubTitle} (Indeks PDF, ${indexed.totalPages} hal.)`,
          sourceType: "webapi",
          resourceType: "publication",
          domain,
          domainName: accumulator.resolvedDomain?.domain_name,
          period: `Indeks tabel PDF (${indexed.totalPages} hal.)`,
          url: indexed.officialUrl || pdfUrl,
          toolUsed: name,
        });
      }

      return {
        found: selected.length > 0,
        fromIndex: true,
        summary: indexed.summary,
        matchedPageNumbers: indexed.matchedPageNumbers,
        totalPages: indexed.totalPages,
        tables: selected.map(summarizeTableForModel),
        excerpts: [],
      };
    }

    case "get_static_tables": {
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const keyword = asString(args.keyword);
      const page = asPositiveInt(args.page, 1);

      const webApiResult = await searchStaticTables(domain, keyword, page);
      if (webApiResult.items.length > 0) {
        for (const item of webApiResult.items.slice(0, 15)) {
          const tableUrl =
            pickSpecificBpsUrl((item as { officialUrl?: string }).officialUrl) ??
            buildBpsTableUrl({
              id: item.table_id,
              title: item.title,
              tablesource: "1",
              domain,
              domainUrl: accumulator.resolvedDomain?.domain_url,
            });
          pushUniqueSource(accumulator, {
            id: item.table_id,
            title: item.title,
            sourceType: "webapi",
            resourceType: "table",
            domain,
            domainName: accumulator.resolvedDomain?.domain_name,
            period: item.updt_date,
            ...(tableUrl ? { url: tableUrl } : {}),
            toolUsed: name,
          });
        }
        return {
          source: "webapi",
          domain,
          total: webApiResult.total,
          items: webApiResult.items.slice(0, 10),
        };
      }

      // Complementary portal discovery when querying all domains or national Web API returns empty
      if ((domain === "all" || domain === "0000") && keyword) {
        const scraped = await scrapeStatisticsTables(keyword);
        for (const item of scraped.slice(0, 15)) {
          const tableUrl =
            pickSpecificBpsUrl((item as { url?: string }).url) ??
            buildBpsTableUrl({
              id: item.id,
              title: item.title,
              tablesource: "1",
              domain: "0000",
            });
          pushUniqueSource(accumulator, {
            id: item.id,
            title: item.title,
            sourceType: "scraper",
            resourceType: "table",
            domain: "0000",
            domainName: "BPS RI (Nasional)",
            period:
              item.oldest_period && item.latest_period
                ? `${item.oldest_period}-${item.latest_period}`
                : item.last_update,
            ...(tableUrl ? { url: tableUrl } : {}),
            toolUsed: name,
          });
        }
        return {
          source: "scraper",
          domain,
          total: scraped.length,
          items: scraped.slice(0, 10).map((item) => ({
            table_id: item.id,
            title: item.title,
            subj: item.subject,
            updt_date: item.last_update,
            oldest_period: item.oldest_period,
            latest_period: item.latest_period,
            url: (item as { url?: string }).url,
          })),
        };
      }

      return {
        source: "webapi",
        domain,
        total: 0,
        items: [],
      };
    }

    case "get_static_table_detail": {
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const tableId = asSafeId(args.tableId);
      if (!tableId) {
        return { found: false, error: "Parameter 'tableId' tidak valid atau kosong." };
      }

      const table = await getStaticTableDetail(domain, tableId);
      if (!table) {
        return { found: false, domain, tableId };
      }

      const specificStaticUrl =
        pickSpecificBpsUrl(table.officialUrl) ??
        buildBpsTableUrl({
          id: table.id,
          title: table.title,
          tablesource: "1",
          domain: table.domain,
          domainUrl: accumulator.resolvedDomain?.domain_url,
        });

      pushUniqueTable(accumulator, table);
      pushUniqueSource(accumulator, {
        id: table.id,
        title: table.title,
        sourceType: table.source === "scraper" ? "scraper" : "webapi",
        resourceType: "table",
        domain: table.domain,
        domainName: table.domainName ?? accumulator.resolvedDomain?.domain_name,
        period: table.updatedAt,
        ...(specificStaticUrl ? { url: specificStaticUrl } : {}),
        ...(table.apiEndpoint ? { apiEndpoint: table.apiEndpoint } : {}),
        toolUsed: name,
      });

      return {
        found: true,
        table: summarizeTableForModel(table),
      };
    }

    case "get_dynamic_variables": {
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const keyword = asString(args.keyword);
      const page = asPositiveInt(args.page, 1);

      const res = await searchRankedDynamicVars(domain, keyword, page);
      const hasPositiveScore = res.items.some((item) => (item.score ?? 0) > 0);
      const relevantVars = (
        hasPositiveScore
          ? res.items.filter((item) => (item.score ?? 0) > 0)
          : res.items
      ).slice(0, 15);
      for (const item of relevantVars) {
        const dynUrl = buildBpsTableUrl({
          id: String(item.var_id),
          title: item.title,
          tablesource: "2",
          domain,
          domainUrl: accumulator.resolvedDomain?.domain_url,
        });
        pushUniqueSource(accumulator, {
          id: String(item.var_id),
          title: item.title,
          sourceType: "webapi",
          resourceType: "dynamic",
          domain,
          domainName: accumulator.resolvedDomain?.domain_name,
          ...(dynUrl ? { url: dynUrl } : {}),
          toolUsed: name,
        });
      }
      return {
        domain,
        total: res.total,
        items: res.items.slice(0, 10).map((item) => ({
          var_id: item.var_id,
          title: item.title,
          ...(item.unit !== undefined ? { unit: item.unit } : {}),
          ...(item.sub_name !== undefined ? { sub_name: item.sub_name } : {}),
          score: item.score,
        })),
      };
    }

    case "get_dynamic_data": {
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const varId = asSafeId(args.varId);
      const th = asSafeDimensionFilter(args.th);
      const vervar = asSafeDimensionFilter(args.vervar);
      const turvar = asSafeDimensionFilter(args.turvar);
      const turtahun = asSafeDimensionFilter(args.turtahun);
      const yearCount = asOptionalClampedInt(args.yearCount, 1, 10);

      if (!varId) {
        return { found: false, error: "Parameter 'varId' tidak valid atau kosong." };
      }

      const options: GetDynamicDataOptions = {
        ...(th ? { th } : {}),
        ...(vervar ? { vervar } : {}),
        ...(turvar ? { turvar } : {}),
        ...(turtahun ? { turtahun } : {}),
        ...(yearCount !== undefined ? { yearCount } : {}),
      };

      const dynData = await getDynamicData(domain, varId, options);
      if (!dynData) {
        return { found: false, domain, varId };
      }

      const { table, chart } = dynamicDataToTableAndChart(dynData);
      const specificDynamicUrl =
        pickSpecificBpsUrl(table.officialUrl) ??
        buildBpsTableUrl({
          id: String(dynData.varId),
          title: dynData.title,
          tablesource: "2",
          domain: dynData.domain,
          domainUrl: accumulator.resolvedDomain?.domain_url,
        });
      pushUniqueTable(accumulator, table);
      if (chart) {
        pushUniqueChart(accumulator, chart);
      }
      pushUniqueSource(accumulator, {
        id: String(dynData.varId),
        title: dynData.title,
        sourceType: "webapi",
        resourceType: "dynamic",
        domain: dynData.domain,
        domainName: dynData.domainName ?? accumulator.resolvedDomain?.domain_name,
        period: dynData.tahun.map((t) => t.label).join(", ") || undefined,
        ...(specificDynamicUrl ? { url: specificDynamicUrl } : {}),
        apiEndpoint:
          table.apiEndpoint ??
          `https://webapi.bps.go.id/v1/api/list/model/data/domain/${dynData.domain}/var/${dynData.varId}/`,
        toolUsed: name,
      });

      return {
        found: true,
        table: summarizeTableForModel(table),
        availableTurvar: dynData.turvar
          .slice(0, 25)
          .map((d) => ({ val: d.val, label: d.label })),
        availableTahun: dynData.tahun
          .slice(0, 25)
          .map((d) => ({ val: d.val, label: d.label })),
        availableTurtahun: dynData.turtahun
          .slice(0, 25)
          .map((d) => ({ val: d.val, label: d.label })),
        chartSummary: chart
          ? {
              id: chart.id,
              title: chart.title,
              unit: chart.unit,
              points: chart.data.slice(0, 20),
            }
          : null,
      };
    }

    case "get_publications": {
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const keyword = asString(args.keyword);
      const page = asPositiveInt(args.page, 1);

      let pubs = await listPublications(domain, keyword, page);
      let sourceType: "webapi" | "scraper" = "webapi";

      if (pubs.length === 0 && (domain === "all" || domain === "0000") && keyword) {
        pubs = await scrapePublications(keyword);
        sourceType = "scraper";
      }

      pubs = sortByNewestYear(pubs, (p) => [p.rl_date, p.sch_date, p.title]);

      pubs.slice(0, 12).forEach((pub, idx) => {
        if (idx < 8) {
          pushUniqueResource(
            accumulator,
            publicationToResource(pub, accumulator.resolvedDomain),
          );
        }
        const pubUrl =
          pickSpecificBpsUrl(pub.officialUrl) ?? pickSpecificBpsUrl(pub.pdf);
        pushUniqueSource(accumulator, {
          id: pub.pub_id,
          title: pub.title,
          sourceType,
          resourceType: "publication",
          domain: pub.domain ?? domain,
          domainName:
            pub.domainName ?? accumulator.resolvedDomain?.domain_name,
          period: pub.rl_date ?? pub.sch_date,
          ...(pubUrl ? { url: pubUrl } : {}),
          toolUsed: name,
        });
      });

      return {
        source: sourceType,
        domain,
        total: pubs.length,
        items: pubs.slice(0, 8),
      };
    }

    case "get_press_releases": {
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const keyword = asString(args.keyword);
      const page = asPositiveInt(args.page, 1);

      let releases = await listPressReleases(domain, keyword, page);
      let sourceType: "webapi" | "scraper" = "webapi";

      if (releases.length === 0 && (domain === "all" || domain === "0000") && keyword) {
        releases = await scrapePressReleases(keyword);
        sourceType = "scraper";
      }

      releases.slice(0, 12).forEach((brs, idx) => {
        if (idx < 8) {
          pushUniqueResource(
            accumulator,
            pressReleaseToResource(brs, accumulator.resolvedDomain),
          );
        }
        const brsUrl =
          pickSpecificBpsUrl(brs.officialUrl) ??
          pickSpecificBpsUrl(brs.pdf) ??
          pickSpecificBpsUrl(brs.slide);
        pushUniqueSource(accumulator, {
          id: brs.brs_id,
          title: brs.title,
          sourceType,
          resourceType: "pressrelease",
          domain: brs.domain ?? domain,
          domainName:
            brs.domainName ?? accumulator.resolvedDomain?.domain_name,
          period: brs.rl_date,
          ...(brsUrl ? { url: brsUrl } : {}),
          toolUsed: name,
        });
      });

      return {
        source: sourceType,
        domain,
        total: releases.length,
        items: releases.slice(0, 8),
      };
    }

    case "get_strategic_indicators": {
      const domain = resolveEffectiveDomain(args.domain, accumulator);
      const indicators = await getStrategicIndicators(domain);
      const apiEndpoint = `https://webapi.bps.go.id/v1/api/list/model/indicators/domain/${domain}/lang/ind/`;

      const indicatorTable = indicatorsToTable(
        indicators,
        domain,
        accumulator.resolvedDomain?.domain_name,
      );
      if (indicatorTable) {
        pushUniqueTable(accumulator, indicatorTable);
      }

      indicators.slice(0, 15).forEach((ind, idx) => {
        if (idx < 12) {
          pushUniqueResource(accumulator, indicatorToResource(ind));
        }
        const indUrl = pickSpecificBpsUrl(ind.officialUrl);
        pushUniqueSource(accumulator, {
          id: ind.id,
          title: ind.title || ind.name || `Indikator ${ind.id}`,
          sourceType: "webapi",
          resourceType: "indicator",
          domain: ind.domain ?? domain,
          domainName:
            ind.domainName ?? accumulator.resolvedDomain?.domain_name,
          period: ind.period,
          ...(indUrl ? { url: indUrl } : {}),
          apiEndpoint: ind.apiEndpoint ?? apiEndpoint,
          toolUsed: name,
        });
      });

      return {
        domain,
        apiEndpoint,
        total: indicators.length,
        table: indicatorTable ? summarizeTableForModel(indicatorTable) : null,
        items: indicators.slice(0, 15),
      };
    }

    default:
      return { error: `Unknown tool: ${name}` };
  }
}
