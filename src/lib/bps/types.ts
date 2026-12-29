/**
 * Shared TypeScript contracts for bps-data-agent (Dual-Source BPS Data Layer,
 * Agent Orchestrator, API Routes, and Interactive Web UI).
 */

/** Official BPS statistical domain (all domains, national, province, or regency/municipality). */
export interface BpsDomain {
  /** BPS domain code (e.g. "all" all domains, "0000" national, "6400" province, "6409" regency). */
  domain_id: string;
  /** Human-readable region name (e.g. "Semua Domain BPS", "Indonesia", "Kalimantan Timur", "Penajam Paser Utara"). */
  domain_name: string;
  /** Official BPS portal URL for this domain (e.g. "https://www.bps.go.id"). */
  domain_url: string;
  /** Derived administrative tier for filtering and display. */
  level?: "all" | "national" | "province" | "regency";
  /** Parent 4-digit province domain code for regency-level entries. */
  province_id?: string;
}

/** Tabular statistical dataset normalized from static tables, dynamic query builder, or web scraper. */
export interface BpsTableResult {
  /** Unique table or variable identifier within its source. */
  id: string;
  /** Table title in Indonesian or English. */
  title: string;
  /** 4-digit BPS domain code. */
  domain: string;
  /** Resolved domain display name. */
  domainName?: string;
  /** Origin of the table payload. */
  source: "webapi" | "scraper" | "dynamic" | "publication-pdf" | "yearbook";
  /** Subject category label. */
  subject?: string;
  /** Last update or release date string. */
  updatedAt?: string;
  /** Measurement unit (e.g. "Persen", "Ribu Jiwa", "Rupiah"). */
  unit?: string;
  /** Column headers for display and CSV/JSON export. */
  headers: string[];
  /** Matrix rows aligned with `headers`. */
  rows: (string | number | null)[][];
  /** Footnotes or methodological remarks. */
  notes?: string;
  /** Direct Excel download URL if available from Web API. */
  excelUrl?: string;
  /** Official specific BPS content page or document URL for citation. */
  officialUrl?: string;
  /** Sanitized Web API endpoint path when table is generated from Web API BPS. */
  apiEndpoint?: string;
  /** Raw multidimensional metadata attached to dynamic tables for interactive pivoting. */
  dynamicMeta?: BpsDynamicTableMeta;
}

/** Dimension option entry used in BPS Dynamic Data (Query Builder). */
export interface BpsDimensionItem {
  val: string | number;
  label: string;
}

/** Multidimensional metadata attached to a dynamic table for client-side pivoting. */
export interface BpsDynamicTableMeta {
  varId: string | number;
  /** Official vertical stub column label returned by BPS (e.g. "38 Provinsi", "Komoditas"). */
  labelvervar?: string;
  vervar: BpsDimensionItem[];
  turvar: BpsDimensionItem[];
  tahun: BpsDimensionItem[];
  turtahun: BpsDimensionItem[];
  datacontent: Record<string, string | number | null>;
}

/** Multidimensional dynamic variable response from `/list/model/data/`. */
export interface BpsDynamicData {
  /** Variable ID (`var_id`). */
  varId: string | number;
  /** Variable title. */
  title: string;
  /** 4-digit BPS domain code. */
  domain: string;
  /** Resolved domain display name. */
  domainName?: string;
  /** Measurement unit. */
  unit?: string;
  /** Subject name. */
  subject?: string;
  /** Official vertical stub column label (`labelvervar`, e.g. "Provinsi"). */
  labelvervar?: string;
  /** Sanitized methodological notes and survey source remarks (`var[0].note`). */
  notes?: string;
  /** BPS recommended visualization hint (`graph_name`, e.g. "bar", "line"). */
  graphName?: string;
  /** Last update timestamp when provided by BPS metadata. */
  updatedAt?: string;
  /** Vertical variable rows (regions, commodities, age groups, etc.). */
  vervar: BpsDimensionItem[];
  /** Derived variable classifications (turunan variabel). */
  turvar: BpsDimensionItem[];
  /** Time periods (years). */
  tahun: BpsDimensionItem[];
  /** Sub-periods (months, quarters, semesters). */
  turtahun: BpsDimensionItem[];
  /**
   * Key-value map keyed by composite string:
   * `${vervar_id}${var_id}${turvar_id}${th_id}${turth_id}`
   */
  datacontent: Record<string, string | number | null>;
  /** Optional pre-pivoted tabular view ready for UI rendering and export. */
  table?: BpsTableResult;
}

/** Strategic macro indicator entry from `/list/model/indicators/`. */
export interface BpsStrategicIndicator {
  id: string;
  title: string;
  name?: string;
  value: string | number | null;
  unit?: string;
  period?: string;
  domain: string;
  domainName?: string;
  category?: string;
  varId?: string | number;
  hashId?: string;
  dataSource?: string;
  officialUrl?: string;
  apiEndpoint?: string;
}

/** Official BPS publication metadata and PDF download reference. */
export interface BpsPublication {
  pub_id: string;
  title: string;
  domain?: string;
  domainName?: string;
  abstract?: string;
  kat_no?: string;
  pub_no?: string;
  issn?: string;
  rl_date?: string;
  sch_date?: string;
  size?: string;
  pdf?: string;
  cover?: string;
  officialUrl?: string;
}

/** Official Berita Resmi Statistik (BRS / Press Release) metadata and attachments. */
export interface BpsPressRelease {
  brs_id: string;
  title: string;
  domain?: string;
  domainName?: string;
  abstract?: string;
  rl_date?: string;
  size?: string;
  pdf?: string;
  slide?: string;
  thumbnail?: string;
  officialUrl?: string;
}

/** Global search hit from `searchengine.web.bps.go.id` or Web API `/model/searching/`. */
export interface BpsSearchResult {
  id?: string;
  title: string;
  category?: string;
  snippet?: string;
  domain?: string;
  domainName?: string;
  date?: string;
  url: string;
  coverUrl?: string;
  source: "webapi" | "scraper";
}

/** Recharts-ready series configuration and data points for trend visualization. */
export interface BpsChartSeries {
  id: string;
  title: string;
  subtitle?: string;
  unit?: string;
  /** Key in each `data` item used for the X-axis (e.g. "period" or "label"). */
  xAxisKey: string;
  /** Plotted line/bar series definitions. */
  seriesKeys: Array<{
    key: string;
    label: string;
    color?: string;
  }>;
  /** Array of data objects for Recharts (`[{ period: "2024", value: 9.03 }, ...]`). */
  data: Array<Record<string, string | number | null>>;
  /** Preferred chart presentation type. */
  chartType?: "line" | "bar" | "area";
}

/** Unified resource card item rendered in the Publications / BRS / Indicators tab. */
export interface BpsResourceItem {
  id: string;
  kind: "publication" | "pressrelease" | "indicator" | "infographic" | "search";
  title: string;
  domain?: string;
  domainName?: string;
  abstract?: string;
  date?: string;
  pdfUrl?: string;
  slideUrl?: string;
  coverUrl?: string;
  officialUrl?: string;
  apiEndpoint?: string;
  size?: string;
  issn?: string;
  katNo?: string;
  value?: string | number | null;
  unit?: string;
}

/** Verifiable source citation attached to every agent response. */
export interface AgentSourceCitation {
  id?: string;
  title: string;
  sourceType: "webapi" | "scraper";
  resourceType:
    | "table"
    | "dynamic"
    | "publication"
    | "pressrelease"
    | "indicator"
    | "infographic"
    | "search";
  domain?: string;
  domainName?: string;
  period?: string;
  url?: string;
  apiEndpoint?: string;
  toolUsed?: string;
}

/** Preferred workspace tab for presenting the primary agent output. */
export type AgentPreferredTab = "tables" | "charts" | "resources" | "sources";

/** Real-time progress event streamed over SSE during `POST /api/chat`. */
export interface AgentProgressEvent {
  stage: string;
  detail: string;
  tool?: string;
  timestamp: number;
}

/** Contextual link from a chat answer to a concept in `/ontology`. */
export interface AgentOntologyLink {
  id: string;
  label: string;
  domain?: string;
  summary?: string;
  confusedWith?: string[];
}

/** Entry discovered in a BPS publication PDF's table list or table pages. */
export interface BpsPdfTableCatalogItem {
  number?: string;
  title: string;
  section?: string;
  printedPage?: number;
  pdfPage: number;
  extracted?: boolean;
}

/** Single numbered option inside an interactive clarification card (grill-me style). */
export interface AgentClarificationOption {
  label: string;
  value: string;
  description?: string;
  recommended?: boolean;
}

/** Structured interactive clarification prompt for underspecified data requests. */
export interface AgentClarificationCard {
  topic: string;
  step: number;
  totalSteps: number;
  selectedSummary: Array<{ label: string; value: string }>;
  question: string;
  hint?: string;
  options: AgentClarificationOption[];
  allowOther?: boolean;
  otherPlaceholder?: string;
  gridColumns?: 1 | 2 | 3;
}

/** Structured response payload returned by `POST /api/chat` and the Agent Orchestrator. */
export interface AgentResponsePayload {
  choices?: string[];
  clarification?: AgentClarificationCard;
  comparisonRegions?: string[];
  /** Concise grounded answer synthesized from retrieved BPS data (with citations). */
  answer: string;
  /** Normalized statistical tables ready for display and CSV/JSON export. */
  tables: BpsTableResult[];
  /** Time-series or comparison charts derived from retrieved tables/dynamic data. */
  charts: BpsChartSeries[];
  /** Publications, BRS press releases, strategic indicators, or global search hits. */
  resources: BpsResourceItem[];
  /** Verifiable citations for every source consulted. */
  sources: AgentSourceCitation[];
  /** Orchestration engine mode used for this response. */
  mode: "gemini" | "fallback";
  /** Resolved BPS domain context if a region was detected. */
  resolvedDomain?: BpsDomain;
  /** Names of tools invoked during orchestration. */
  toolsCalled?: string[];
  /** Non-fatal warnings (e.g. missing API key fallback notice). */
  warnings?: string[];
  /** Preferred workspace result tab hinted by the active skill or output shape. */
  preferredTab?: AgentPreferredTab;
  /** Canonical slash command skill applied to this response (e.g. "/table"). */
  activeSkill?: string;
  /** Single high-confidence publication match rendered directly in chat with its cover. */
  featuredPublication?: BpsResourceItem;
  /** Catalog of statistical tables discovered inside a matched publication PDF. */
  pdfTableCatalog?: BpsPdfTableCatalogItem[];
  /** Related BPS statistical ontology concepts linked from the query. */
  relatedConcepts?: AgentOntologyLink[];
  /** Client-measured elapsed response time in milliseconds. */
  responseDurationMs?: number;
  /** Server-signed token certifying recent conversation history turns. */
  historyToken?: string;
  /** Internal structured working memory persisted inside signed historyToken (stripped from HTTP JSON). */
  workingMemory?: import("@/lib/security/history-token").ConversationWorkingMemory;
}

/** Single message item stored in client chat history and sent to `POST /api/chat`. */
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  payload?: AgentResponsePayload;
  isError?: boolean;
  feedback?: "like" | "dislike";
}
