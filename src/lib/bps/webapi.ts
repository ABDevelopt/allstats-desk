import { DomUtils, ElementType, parseDocument } from "htmlparser2";
import { selectAll, selectOne } from "css-select";

type HtmlElement = Extract<
  ReturnType<typeof parseDocument>["children"][number],
  { attribs: Record<string, string> }
>;

function isTagElement(node: unknown): node is HtmlElement {
  return (
    typeof node === "object" &&
    node !== null &&
    "type" in node &&
    ElementType.isTag(node as { type: ElementType.ElementType })
  );
}
import { chronologicalPeriodOrder } from "@/lib/agent/comparison-period";
import { isSafeBpsHttpsUrl } from "@/lib/security/client-url";
import { FALLBACK_DOMAINS } from "./domain-resolver";
import type {
  BpsChartSeries,
  BpsDimensionItem,
  BpsDynamicData,
  BpsDynamicTableMeta,
  BpsPressRelease,
  BpsPublication,
  BpsSearchResult,
  BpsStrategicIndicator,
  BpsTableResult,
} from "./types";
import { buildBpsArticleUrl, buildBpsTableUrl, pickSpecificBpsUrl } from "./url";
import { recordSearchFailure } from "./search-health";
import { formatRegionLabel } from "./region-label";
import { cleanBpsText } from "./text";
import {
  getOntologyFallbackQuery,
  getOntologySynonymExpansions,
  rerankByOntology,
  resolveBpsOntology,
  scoreTextAgainstOntology,
  type OntologyResolutionResult,
} from "./ontology";
import {
  extractItemRecencyTimestamp,
  extractQueryYearFilter,
  fetchWithDedupAndRetry,
  normalizeBpsDateParam,
  rankSearchResults,
  scoreSearchResultStage1,
} from "./search-utils";
import { rerankCandidatesWithTransformer } from "./semantic-reranker";

const BPS_WEBAPI_BASE = "https://webapi.bps.go.id/v1/api";
const BPS_SEARCHING_CONTENT_BASE = "https://webapi.bps.go.id/v1/searching/content";
const CHART_COLORS = ["#00589C", "#F58220", "#68B92E", "#0EA5E9", "#8B5CF6", "#EC4899"];
const COVER_PLACEHOLDER_PATTERNS = [
  /^(?:null|undefined|none|n\/a|-|#)$/i,
  /(?:^|\/)(?:no[-_]?cover|placeholder|default[-_]?cover|blank)\.(?:png|jpe?g|webp|gif|svg)$/i,
];

/**
 * Normalizes a BPS publication or BRS cover/thumbnail URL:
 * trims whitespace, ignores empty/placeholder values, rejects unsafe or non-HTTPS external protocols,
 * upgrades `http://*.bps.go.id` to `https://`, and resolves relative paths against BPS domain/webapi bases.
 */
export function normalizeBpsCoverUrl(
  rawUrl: unknown,
  domainId?: string,
  explicitBaseUrl?: string
): string | undefined {
  if (typeof rawUrl !== "string") return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (COVER_PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed))) {
    return undefined;
  }

  const compact = trimmed.replace(/[\u0000-\u001F\s]+/g, "");
  if (/^(?:javascript|data|vbscript|file):/i.test(compact)) {
    return undefined;
  }

  const resolveDomainBase = (): string => {
    const explicit = (explicitBaseUrl ?? "").trim();
    if (explicit) {
      const upgraded = /^http:\/\//i.test(explicit)
        ? explicit.replace(/^http:\/\//i, "https://")
        : explicit;
      if (isSafeBpsHttpsUrl(upgraded)) {
        return new URL(upgraded).origin;
      }
    }
    const cleanDomain = (domainId ?? "").trim();
    if (/^\d{4}$/.test(cleanDomain)) {
      const matched = FALLBACK_DOMAINS.find((d) => d.domain_id === cleanDomain);
      if (matched?.domain_url) {
        const upgraded = matched.domain_url.replace(/\/+$/, "").replace(/^http:\/\//i, "https://");
        if (isSafeBpsHttpsUrl(upgraded)) {
          return new URL(upgraded).origin;
        }
      }
    }
    return "https://webapi.bps.go.id";
  };

  let candidate = trimmed;
  if (candidate.startsWith("//")) {
    candidate = `https:${candidate}`;
  } else if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(candidate)) {
    const base = /^\/?cover\.php/i.test(candidate)
      ? "https://webapi.bps.go.id"
      : resolveDomainBase();
    candidate = candidate.startsWith("/") ? `${base}${candidate}` : `${base}/${candidate}`;
  } else if (/^http:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, "https://");
  }

  if (!isSafeBpsHttpsUrl(candidate)) {
    return undefined;
  }

  try {
    const parsed = new URL(candidate);
    if (
      COVER_PLACEHOLDER_PATTERNS.some(
        (re) => re.test(parsed.pathname) || re.test(parsed.toString())
      )
    ) {
      return undefined;
    }

    return parsed.toString();
  } catch {
    return undefined;
  }
}

function getApiKey(apiKey?: string): string {
  return (apiKey ?? process.env.BPS_API_KEY ?? "").trim();
}

/** Normalizes "all" / missing domains to national "0000" for `/v1/api/` endpoints that strictly require 4 digits. */
export function normalizeWebApiDomain(domain?: string): string {
  const trimmed = (domain ?? "").trim();
  return /^\d{4}$/.test(trimmed) ? trimmed : "0000";
}

const SEMICOLON_DELIMITED_WEBAPI_KEYS = new Set([
  "th",
  "vervar",
  "turvar",
  "turtahun",
]);

function encodeWebApiSegment(value: string, spacesAsPlus = false): string {
  const normalized = spacesAsPlus
    ? value
        .split(/\s+/)
        .map((part) => encodeURIComponent(part))
        .join("+")
    : encodeURIComponent(value);
  if (normalized === ".") return "%2E";
  if (normalized === "..") return "%2E%2E";
  return normalized;
}

function encodeWebApiParamValue(key: string, value: string): string {
  if (SEMICOLON_DELIMITED_WEBAPI_KEYS.has(key)) {
    return value
      .split(";")
      .map((item) => encodeWebApiSegment(item.trim(), true))
      .filter(Boolean)
      .join(";");
  }
  return encodeWebApiSegment(value, true);
}

function stripApiKeyFromCacheKey(url: string): string {
  return url.replace(/\/key\/[^/?#]+\/?/gi, "/key/[REDACTED]/");
}

/**
 * Builds a BPS Web API v1 URL using paired path-segment syntax:
 * `https://webapi.bps.go.id/v1/api/{service}/k1/v1/.../key/{token}/`
 * Spaces in parameter values are converted to `+`, every dynamic path segment is
 * strictly percent-encoded to prevent path traversal/injection, and the URL always ends with `/`.
 */
export function buildWebApiUrl(
  service: string,
  params: Record<string, string | number>,
  apiKey: string
): string {
  const cleanService = encodeWebApiSegment(service.replace(/^\/+|\/+$/g, ""));
  const segments: string[] = [BPS_WEBAPI_BASE, cleanService];

  for (const [k, rawVal] of Object.entries(params)) {
    if (rawVal === undefined || rawVal === null) continue;
    const cleanKey = k.trim();
    if (!cleanKey) continue;
    let strVal = String(rawVal).trim();
    if (!strVal) continue;
    if (cleanKey === "domain") {
      strVal = normalizeWebApiDomain(strVal);
    }
    const encodedVal = encodeWebApiParamValue(cleanKey, strVal);
    segments.push(encodeWebApiSegment(cleanKey), encodedVal);
  }

  segments.push("key", encodeWebApiSegment(apiKey.trim()), "");
  return segments.join("/");
}

const WEBAPI_READ_CACHE_TTL_MS = 180_000;

async function fetchWebApiJson<T = Record<string, unknown>>(url: string): Promise<T | null> {
  try {
    const cacheKey = `webapi:${stripApiKeyFromCacheKey(url)}`;
    const ttlMs = process.env.NODE_ENV === "test" ? 0 : WEBAPI_READ_CACHE_TTL_MS;
    const res = await fetchWithDedupAndRetry(
      cacheKey,
      async () => {
        const response = await fetch(url, {
          headers: {
            Accept: "application/json",
            "User-Agent": "BpsDataAgent/1.0",
          },
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) {
          return { status: response.status, data: null as T | null };
        }
        const data = (await response.json()) as T;
        return { status: response.status, data };
      },
      { ttlMs },
    );
    if (res.data === null && res.status !== 404) recordSearchFailure();
    return res.data;
  } catch {
    recordSearchFailure();
    return null;
  }
}

interface BpsListEnvelope<T> {
  status?: string;
  "data-availability"?: string;
  data?: [{ total?: number; count?: number; page?: number; pages?: number }, T[]] | unknown[];
}

interface BpsViewEnvelope<T> {
  status?: string;
  "data-availability"?: string;
  data?: T | T[];
}

function extractListData<T>(json: BpsListEnvelope<T> | null): { items: T[]; total: number } {
  if (!json || json.status !== "OK") {
    return { items: [], total: 0 };
  }
  const availability = json["data-availability"];
  if (availability && availability !== "available") {
    return { items: [], total: 0 };
  }
  if (!Array.isArray(json.data) || json.data.length < 2) {
    return { items: [], total: 0 };
  }
  const meta = (json.data[0] ?? {}) as { total?: number; count?: number };
  const items = Array.isArray(json.data[1]) ? (json.data[1] as T[]) : [];
  const total = Number(meta.total ?? items.length ?? 0);
  return { items, total };
}

function extractViewData<T>(json: BpsViewEnvelope<T> | null): T | null {
  if (!json || json.status !== "OK") return null;
  const availability = json["data-availability"];
  if (availability && availability !== "available") return null;
  if (!json.data) return null;
  if (Array.isArray(json.data)) {
    return (json.data[0] as T | undefined) ?? null;
  }
  return json.data;
}

const ESCAPED_TABLE_ENTITIES: Record<string, string> = Object.assign(
  Object.create(null) as Record<string, string>,
  {
    "&lt;": "<",
    "&gt;": ">",
    "&amp;": "&",
    "&quot;": '"',
    "&#39;": "'",
    "&nbsp;": " ",
  },
);

function decodeHtmlEntitiesIfEscaped(html: string): string {
  if (!html.includes("<table") && html.includes("&lt;table")) {
    return html.replace(
      /&(?:lt|gt|amp|quot|#39|nbsp);/g,
      (entity) => ESCAPED_TABLE_ENTITIES[entity] ?? entity,
    );
  }
  return html;
}

function parseCellValue(rawText: string): string | number | null {
  const cleaned = rawText.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned === "-" || cleaned === "..." || cleaned === ".." || /^n\/a$/i.test(cleaned)) {
    return null;
  }

  // Pure integer
  if (/^-?\d+$/.test(cleaned)) {
    const num = Number(cleaned);
    return Number.isSafeInteger(num) ? num : cleaned;
  }

  // Indonesian decimal format with comma (e.g. "1.234,56" or "9,03")
  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(cleaned) || /^-?\d+,\d+$/.test(cleaned)) {
    const num = Number(cleaned.replace(/\./g, "").replace(",", "."));
    if (!Number.isNaN(num)) return num;
  }

  // Multiple dot thousands separators (e.g. "1.234.567")
  if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(cleaned)) {
    const num = Number(cleaned.replace(/\./g, ""));
    if (!Number.isNaN(num)) return num;
  }

  // US comma thousands format (e.g. "1,234.56" or "1,234")
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    const num = Number(cleaned.replace(/,/g, ""));
    if (!Number.isNaN(num)) return num;
  }

  // Standard decimal number (e.g. "9.03", "12.5")
  if (/^-?\d+\.\d+$/.test(cleaned)) {
    const num = Number(cleaned);
    if (!Number.isNaN(num)) return num;
  }

  return cleaned;
}

interface RawCell {
  text: string;
  rowspan: number;
  colspan: number;
}

interface GridRowMeta {
  hasTh: boolean;
  hasTd: boolean;
  rawCellCount: number;
  maxRowspanEnd: number;
  hasColspan: boolean;
  isEmpty: boolean;
  isSingleValueAcrossRow: boolean;
}

function expandTableRowsToGridWithMeta(
  rowElements: ReturnType<typeof parseDocument>["children"]
): { grid: string[][]; metas: GridRowMeta[] } {
  const grid: string[][] = [];
  const occupied: boolean[][] = [];
  const rawMeta: Array<{
    hasTh: boolean;
    hasTd: boolean;
    rawCellCount: number;
    maxRowspanEnd: number;
    hasColspan: boolean;
  }> = [];

  rowElements.forEach((trEl, rowIdx) => {
    if (!grid[rowIdx]) grid[rowIdx] = [];
    if (!occupied[rowIdx]) occupied[rowIdx] = [];

    const children = selectAll(":scope > th, :scope > td", trEl);
    let hasTh = false;
    let hasTd = false;
    let hasColspan = false;
    let maxRowspanEnd = rowIdx;

    const cells: RawCell[] = [];
    children.forEach((cellEl) => {
      if (!isTagElement(cellEl)) return;
      const tag = cellEl.name;
      if (tag.toLowerCase() === "th") hasTh = true;
      if (tag.toLowerCase() === "td") hasTd = true;

      const text = cleanBpsText(DomUtils.getInnerHTML(cellEl));
      const rowspan = Math.max(1, Number.parseInt(cellEl.attribs.rowspan || "1", 10) || 1);
      const colspan = Math.max(1, Number.parseInt(cellEl.attribs.colspan || "1", 10) || 1);
      if (colspan > 1) hasColspan = true;
      if (rowspan > 1) {
        maxRowspanEnd = Math.max(maxRowspanEnd, rowIdx + rowspan - 1);
      }
      cells.push({ text, rowspan, colspan });
    });

    rawMeta[rowIdx] = {
      hasTh,
      hasTd,
      rawCellCount: cells.length,
      maxRowspanEnd,
      hasColspan,
    };

    let colCursor = 0;
    for (const cell of cells) {
      while (occupied[rowIdx][colCursor]) {
        colCursor++;
      }
      for (let r = 0; r < cell.rowspan; r++) {
        const targetRow = rowIdx + r;
        if (!grid[targetRow]) grid[targetRow] = [];
        if (!occupied[targetRow]) occupied[targetRow] = [];
        for (let c = 0; c < cell.colspan; c++) {
          const targetCol = colCursor + c;
          grid[targetRow][targetCol] = cell.text;
          occupied[targetRow][targetCol] = true;
        }
      }
      colCursor += cell.colspan;
    }
  });

  const maxCols = grid.reduce((max, row) => Math.max(max, row.length), 0);
  const normalizedGrid: string[][] = [];
  const metas: GridRowMeta[] = [];

  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const normalized: string[] = [];
    const nonEmpty = new Set<string>();
    for (let c = 0; c < maxCols; c++) {
      const val = (row[c] ?? "").trim();
      normalized.push(val);
      if (val) nonEmpty.add(val.toLowerCase());
    }
    const base = rawMeta[r] ?? {
      hasTh: false,
      hasTd: false,
      rawCellCount: 0,
      maxRowspanEnd: r,
      hasColspan: false,
    };
    const isEmpty = nonEmpty.size === 0;
    const isSingleValueAcrossRow = maxCols >= 2 && nonEmpty.size === 1;
    normalizedGrid.push(normalized);
    metas.push({
      ...base,
      isEmpty,
      isSingleValueAcrossRow,
    });
  }

  return { grid: normalizedGrid, metas };
}

function isFourDigitYear(val: string | number | null): boolean {
  if (typeof val === "number") {
    return Number.isInteger(val) && val >= 1900 && val <= 2100;
  }
  if (typeof val === "string") {
    return /^(?:19|20)\d{2}(?:\s*\/\s*(?:19|20)?\d{2})?$/.test(val.trim());
  }
  return false;
}

function isColumnIndexRow(row: string[]): boolean {
  const nonEmpty = row.filter((c) => c.trim().length > 0);
  if (nonEmpty.length < 2) return false;
  return nonEmpty.every((c) => /^\(\d+\)$/.test(c.trim()) || /^\[\d+\]$/.test(c.trim()));
}

function isMissingDataMarker(rawText: string): boolean {
  const cleaned = rawText.trim();
  return (
    cleaned === "-" ||
    cleaned === "..." ||
    cleaned === ".." ||
    /^n\/a$/i.test(cleaned) ||
    cleaned === "–" ||
    cleaned === "—"
  );
}

function hasMeasurementValuesInDataCols(row: string[]): boolean {
  for (let c = 1; c < row.length; c++) {
    const raw = (row[c] ?? "").trim();
    if (!raw) continue;
    const parsed = parseCellValue(raw);
    if (typeof parsed === "number" && !isFourDigitYear(parsed)) {
      return true;
    }
  }
  return false;
}

function isFooterNoteRow(row: string[], meta?: GridRowMeta): boolean {
  const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  const first = nonEmpty[0];
  const looksLikeNotePrefix =
    /^(?:sumber|catatan|keterangan|ket\.|source|notes?|diolah dari|publikasi|\*+\s*[a-zA-Z]|\d+\)\s*[a-zA-Z])/i.test(
      first
    );
  if (!looksLikeNotePrefix) return false;
  // Footer notes span the row (single value repeated), occupy only cell 0, or split into 2-3 cells ("Sumber :" | "BPS...")
  const distinct = new Set(nonEmpty.map((v) => v.toLowerCase()));
  if (distinct.size === 1 || Boolean(meta?.isSingleValueAcrossRow) || nonEmpty.length === 1) {
    return true;
  }
  return distinct.size <= 3 && !hasMeasurementValuesInDataCols(row);
}

const BILINGUAL_HEADER_PAIRS: Record<string, string[]> = {
  provinsi: ["province", "provinces"],
  "kabupaten/kota": ["regency/municipality", "regency/city", "regency / municipality", "regency / city"],
  kabupaten: ["regency", "regencies"],
  kota: ["municipality", "city", "cities"],
  kecamatan: ["district", "districts", "subdistrict", "sub-district"],
  "desa/kelurahan": ["village", "villages"],
  bulan: ["month", "months"],
  tahun: ["year", "years"],
  triwulan: ["quarter", "quarters"],
  semester: ["semester"],
  jumlah: ["total", "sum", "number", "amount"],
  total: ["jumlah"],
  wilayah: ["region", "area", "territory"],
  "lapangan usaha": ["industry", "industrial origin", "business field"],
  "kelompok umur": ["age group", "age groups"],
  "jenis kelamin": ["sex", "gender"],
  "laki-laki": ["male", "men"],
  perempuan: ["female", "women"],
  perkotaan: ["urban"],
  perdesaan: ["rural"],
  "perkotaan+perdesaan": ["urban+rural", "urban + rural"],
  persentase: ["percentage", "percent"],
  "rata-rata": ["average", "mean"],
  nilai: ["value", "values"],
  uraian: ["description", "descriptions"],
  komoditas: ["commodity", "commodities"],
  sektor: ["sector", "sectors"],
  no: ["no.", "number"],
  "no.": ["no", "number"],
  satuan: ["unit", "units"],
  inflasi: ["inflation"],
  indeks: ["index"],
  pertumbuhan: ["growth"],
  bulanan: ["month-to-month", "m-to-m", "mtm", "monthly"],
  kumulatif: ["year-to-date", "y-to-d", "ytd", "cumulative"],
  tahunan: ["year-on-year", "y-on-y", "yoy", "annual"],
  "garis kemiskinan": ["poverty line"],
  "garis kemiskinan (rp)": ["poverty line (rupiah)", "poverty line (rp)", "poverty line"],
  "penduduk miskin": ["poor people", "poor population", "number of poor people"],
  "jumlah penduduk miskin": ["number of poor people", "poor population"],
  "persentase penduduk miskin": ["percentage of poor people", "poverty rate"],
  "(rp)": ["(rupiah)", "(idr)"],
};

function normalizeBilingualKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*\/\s*/g, "/")
    .trim();
}

function isEnglishCounterpart(idText: string, enCandidate: string): boolean {
  const idKey = normalizeBilingualKey(idText);
  const enKey = normalizeBilingualKey(enCandidate);
  if (!idKey || !enKey) return false;
  if (idKey === enKey) return true;
  const known = BILINGUAL_HEADER_PAIRS[idKey];
  return Boolean(known && known.includes(enKey));
}

function simplifyInlineBilingualCell(text: string): string {
  const trimmed = text.trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx > 0 && slashIdx < trimmed.length - 1) {
    const left = trimmed.slice(0, slashIdx).trim();
    const right = trimmed.slice(slashIdx + 1).trim();
    if (left && right && isEnglishCounterpart(left, right)) {
      return left;
    }
  }
  return trimmed;
}

function dedupeBilingualHeaderParts(rawParts: string[]): string[] {
  const cleaned: string[] = [];
  for (const part of rawParts) {
    const simplified = simplifyInlineBilingualCell(part);
    if (!simplified) continue;
    const isDuplicateOrTranslation = cleaned.some(
      (existing) =>
        existing.toLowerCase() === simplified.toLowerCase() ||
        isEnglishCounterpart(existing, simplified)
    );
    if (!isDuplicateOrTranslation) {
      cleaned.push(simplified);
    }
  }
  return cleaned;
}

function isSerialColumnHeader(headerText: string): boolean {
  return /^(?:no\.?|nomor|kode|code|kd\.?)$/i.test(headerText.trim());
}

export interface ParsedBpsHtmlTable {
  title?: string;
  headers: string[];
  rows: Record<string, string | number | null>[];
  notes?: string;
}

function isLeadingTitleBannerRow(
  row: string[],
  meta: GridRowMeta,
  hasBannerAlready: boolean,
): boolean {
  if (meta.isEmpty || meta.isSingleValueAcrossRow) return true;
  const distinct = Array.from(
    new Set(row.map((c) => c.trim()).filter(Boolean)),
  );
  if (distinct.length === 0) return true;
  if (distinct.length <= 2) {
    const first = distinct[0];
    // Classic BPS Excel export 2-cell banner: "Tabel | Garis Kemiskinan..." or "Table 4.1 | Poverty Line..."
    if (/^(?:tabel|table)(?:\s+[0-9]+(?:\.[0-9]+)*[a-z]?)?\s*:?$/i.test(first)) {
      return true;
    }
    // Continuation banner line (e.g. bilingual subtitle wrapped across 2 merged cells)
    if (
      hasBannerAlready &&
      !hasMeasurementValuesInDataCols(row) &&
      distinct.some((text) => text.length >= 28)
    ) {
      return true;
    }
  }
  return false;
}

function parseGridBlock(
  allGrid: string[][],
  allMetas: GridRowMeta[],
  explicitHeaderCount?: number
): ParsedBpsHtmlTable {
  if (allGrid.length === 0) {
    return { headers: [], rows: [] };
  }

  let headerGrid: string[][];
  let bodyGrid: string[][];
  let bodyMetas: GridRowMeta[];
  let bannerTitle: string | undefined;

  if (explicitHeaderCount !== undefined && explicitHeaderCount > 0) {
    let headStart = 0;
    while (
      headStart < explicitHeaderCount - 1 &&
      (allMetas[headStart].isEmpty || allMetas[headStart].isSingleValueAcrossRow)
    ) {
      const candidateTitle = allGrid[headStart].find((c) => c.trim())?.trim();
      if (candidateTitle && !bannerTitle) bannerTitle = candidateTitle;
      headStart++;
    }
    headerGrid = allGrid.slice(headStart, explicitHeaderCount);
    bodyGrid = allGrid.slice(explicitHeaderCount);
    bodyMetas = allMetas.slice(explicitHeaderCount);
  } else {
    const hasMultiValueRow = allMetas.some(
      (m) => !m.isEmpty && !m.isSingleValueAcrossRow
    );

    // 1. Skip leading blank rows and title/subtitle banner rows (both single-cell and 2-cell "Tabel | Title" Excel exports)
    let headerStart = 0;
    while (
      headerStart < allGrid.length - 1 &&
      (allMetas[headerStart].isEmpty ||
        (hasMultiValueRow &&
          isLeadingTitleBannerRow(
            allGrid[headerStart],
            allMetas[headerStart],
            Boolean(bannerTitle),
          )))
    ) {
      const distinctVals = Array.from(
        new Set(allGrid[headerStart].map((c) => c.trim()).filter(Boolean)),
      );
      const candidateTitle = distinctVals.find(
        (v) => !/^(?:tabel|table)(?:\s+[0-9]+(?:\.[0-9]+)*[a-z]?)?\s*:?$/i.test(v),
      ) ?? distinctVals[0];
      if (candidateTitle && !bannerTitle) bannerTitle = candidateTitle;
      headerStart++;
    }

    // 2. Detect multi-level header block (supports both <th> and Excel-exported <td> headers)
    let headerEnd = headerStart;
    let headerRowspanReach = Math.min(
      allGrid.length - 1,
      allMetas[headerStart].maxRowspanEnd
    );

    const startsWithThOnly =
      allMetas[headerStart].hasTh && !allMetas[headerStart].hasTd;

    if (startsWithThOnly) {
      for (let r = headerStart + 1; r < allGrid.length; r++) {
        const isThOnly = allMetas[r].hasTh && !allMetas[r].hasTd;
        if (isThOnly || r <= headerRowspanReach) {
          headerEnd = r;
          headerRowspanReach = Math.max(
            headerRowspanReach,
            Math.min(allGrid.length - 1, allMetas[r].maxRowspanEnd)
          );
        } else {
          break;
        }
      }
    } else {
      const tableHasNumericDataRows = allGrid
        .slice(headerStart + 1)
        .some((row) => hasMeasurementValuesInDataCols(row));

      const hasDualStub =
        allGrid[headerStart].length >= 3 &&
        isSerialColumnHeader(allGrid[headerStart][0] ?? "");
      const dataStartCol = hasDualStub ? 2 : 1;

      const maxHeaderRows = Math.min(allGrid.length - 1, headerStart + 6);
      for (let r = headerStart + 1; r < maxHeaderRows; r++) {
        const row = allGrid[r];
        const meta = allMetas[r];

        // Any row spanned by a header rowspan above belongs to the header
        if (r <= headerRowspanReach) {
          headerEnd = r;
          headerRowspanReach = Math.max(
            headerRowspanReach,
            Math.min(allGrid.length - 1, meta.maxRowspanEnd)
          );
          continue;
        }

        if (meta.isEmpty || meta.isSingleValueAcrossRow || isColumnIndexRow(row)) {
          break;
        }

        if (hasMeasurementValuesInDataCols(row)) {
          break;
        }

        const prevStub = (allGrid[headerEnd][dataStartCol - 1] ?? "").trim().toLowerCase();
        const currStub = (row[dataStartCol - 1] ?? "").trim().toLowerCase();
        const prevCol0 = (allGrid[headerEnd][0] ?? "").trim().toLowerCase();
        const currCol0 = (row[0] ?? "").trim().toLowerCase();
        const stubContinuesHeader =
          currStub === "" ||
          (prevStub !== "" &&
            (currStub === prevStub || isEnglishCounterpart(prevStub, currStub))) ||
          currCol0 === "" ||
          (prevCol0 !== "" &&
            (currCol0 === prevCol0 || isEnglishCounterpart(prevCol0, currCol0)));

        const dataCols = row.slice(dataStartCol).map((c) => c.trim()).filter(Boolean);
        const hasMissingMarker = dataCols.some((c) => isMissingDataMarker(c));
        const hasAnyNonYearNumber = dataCols.some((c) => {
          const parsed = parseCellValue(c);
          return typeof parsed === "number" && !isFourDigitYear(parsed);
        });
        const allDataColsAreHeaderLike =
          dataCols.length > 0 && !hasMissingMarker && !hasAnyNonYearNumber;

        const isMergedSubheader = meta.hasColspan && !meta.isSingleValueAcrossRow;

        if (
          isMergedSubheader ||
          (stubContinuesHeader && allDataColsAreHeaderLike) ||
          (tableHasNumericDataRows && allDataColsAreHeaderLike)
        ) {
          headerEnd = r;
          headerRowspanReach = Math.max(
            headerRowspanReach,
            Math.min(allGrid.length - 1, meta.maxRowspanEnd)
          );
        } else {
          break;
        }
      }
    }

    headerGrid = allGrid.slice(headerStart, headerEnd + 1);
    bodyGrid = allGrid.slice(headerEnd + 1);
    bodyMetas = allMetas.slice(headerEnd + 1);
  }

  // Drop leading blank rows and BPS column numbering rows like (1) | (2) | (3)
  let bodyStart = 0;
  while (
    bodyStart < bodyGrid.length &&
    (bodyMetas[bodyStart]?.isEmpty || isColumnIndexRow(bodyGrid[bodyStart]))
  ) {
    bodyStart++;
  }
  bodyGrid = bodyGrid.slice(bodyStart);
  bodyMetas = bodyMetas.slice(bodyStart);

  // Drop trailing blank rows and footer source/note rows while preserving extracted note text
  const extractedNotes: string[] = [];
  while (
    bodyGrid.length > 0 &&
    isFooterNoteRow(bodyGrid[bodyGrid.length - 1], bodyMetas[bodyGrid.length - 1])
  ) {
    const popped = bodyGrid.pop()!;
    bodyMetas.pop();
    const noteText = popped.find((c) => c.trim())?.trim();
    if (noteText) {
      extractedNotes.unshift(noteText);
    }
  }

  const colCount = Math.max(
    headerGrid[0]?.length ?? 0,
    bodyGrid[0]?.length ?? 0
  );

  if (colCount === 0) {
    return { headers: [], rows: [] };
  }

  // Build clean multi-level column headers (bilingual-deduped) and filter phantom empty columns
  const keptColIndices: number[] = [];
  const rawHeaders: string[] = [];

  for (let c = 0; c < colCount; c++) {
    const colParts: string[] = [];
    for (let r = 0; r < headerGrid.length; r++) {
      const val = (headerGrid[r]?.[c] ?? "").trim();
      if (val) colParts.push(val);
    }
    const parts = dedupeBilingualHeaderParts(colParts);

    const hasBodyDataInCol = bodyGrid.some(
      (row) => (row[c] ?? "").trim().length > 0
    );
    if (parts.length === 0 && !hasBodyDataInCol) {
      continue;
    }

    // Collapse adjacent columns that are 100% identical across all body rows AND share the same header
    // (artifact of Excel-exported BPS static tables using uniform colspan="2"/"3" layout grids).
    const candidateHeader = parts.length > 0 ? parts.join(" - ") : "";
    if (keptColIndices.length > 0) {
      const prevCol = keptColIndices[keptColIndices.length - 1];
      const prevHeader = rawHeaders[rawHeaders.length - 1] ?? "";
      const sameHeaderOrEmpty =
        candidateHeader === "" ||
        candidateHeader.toLowerCase() === prevHeader.toLowerCase() ||
        headerGrid.every((row) => (row[c] ?? "").trim() === (row[prevCol] ?? "").trim());
      const identicalBody =
        bodyGrid.length > 0 &&
        bodyGrid.every((row) => (row[c] ?? "").trim() === (row[prevCol] ?? "").trim());
      if (sameHeaderOrEmpty && identicalBody) {
        continue;
      }
    }

    keptColIndices.push(c);
    rawHeaders.push(candidateHeader || `Kolom ${keptColIndices.length}`);
  }

  if (keptColIndices.length === 0) {
    return { headers: [], rows: [] };
  }

  // Ensure unique header names
  const seenCounts = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = (seenCounts.get(h) ?? 0) + 1;
    seenCounts.set(h, count);
    return count === 1 ? h : `${h} (${count})`;
  });

  // Determine the primary text/label column index (col 1 when col 0 is No/Kode)
  const primaryLabelIdx =
    headers.length >= 2 && isSerialColumnHeader(headers[0]) ? 1 : 0;

  const rows: Record<string, string | number | null>[] = [];
  for (let r = 0; r < bodyGrid.length; r++) {
    const rowCells = bodyGrid[r];
    const rowMeta = bodyMetas[r];
    if (rowMeta?.isEmpty || isColumnIndexRow(rowCells)) continue;

    // Normalize full-width section divider rows (e.g. <td colspan="N">Perkotaan</td>)
    // so the section label sits only in the primary label column instead of repeating into numeric columns.
    if (rowMeta?.isSingleValueAcrossRow && headers.length >= 2) {
      const labelText = rowCells.find((c) => c.trim())?.trim() ?? "";
      if (labelText && parseCellValue(labelText) === labelText) {
        const record: Record<string, string | number | null> = {};
        for (let idx = 0; idx < headers.length; idx++) {
          record[headers[idx]] = idx === primaryLabelIdx ? labelText : null;
        }
        rows.push(record);
        continue;
      }
    }

    const record: Record<string, string | number | null> = {};
    let hasNonNull = false;
    for (let idx = 0; idx < keptColIndices.length; idx++) {
      const colIdx = keptColIndices[idx];
      const val = parseCellValue(rowCells[colIdx] ?? "");
      record[headers[idx]] = val;
      if (val !== null) hasNonNull = true;
    }
    if (hasNonNull) {
      rows.push(record);
    }
  }

  return {
    ...(bannerTitle ? { title: bannerTitle } : {}),
    headers,
    rows,
    ...(extractedNotes.length > 0 ? { notes: extractedNotes.join(" | ") } : {}),
  };
}

/**
 * Splits a single HTML grid into stacked sub-table segments when an Excel-exported
 * BPS static sheet contains multiple stacked tables (e.g. 2021 followed by 2022, or
 * multi-page continued tables repeating the header mid-sheet).
 */
function splitStackedGridBlocks(
  allGrid: string[][],
  allMetas: GridRowMeta[]
): Array<{ grid: string[][]; metas: GridRowMeta[] }> {
  if (allGrid.length < 6) {
    return [{ grid: allGrid, metas: allMetas }];
  }

  const hasMultiValueRow = allMetas.some(
    (m) => !m.isEmpty && !m.isSingleValueAcrossRow
  );
  if (!hasMultiValueRow) {
    return [{ grid: allGrid, metas: allMetas }];
  }

  // Locate the first table's primary header column-0 text (e.g. "Bulan", "Provinsi", "No")
  let firstHeaderIdx = 0;
  while (
    firstHeaderIdx < allGrid.length - 1 &&
    (allMetas[firstHeaderIdx].isEmpty || allMetas[firstHeaderIdx].isSingleValueAcrossRow)
  ) {
    firstHeaderIdx++;
  }
  const firstStubHeader = (allGrid[firstHeaderIdx]?.[0] ?? "").trim().toLowerCase();
  if (!firstStubHeader) {
    return [{ grid: allGrid, metas: allMetas }];
  }

  const splitPoints: number[] = [0];
  let seenDataRowsInCurrentBlock = 0;

  for (let r = firstHeaderIdx + 1; r < allGrid.length - 1; r++) {
    const row = allGrid[r];
    const meta = allMetas[r];

    if (hasMeasurementValuesInDataCols(row)) {
      seenDataRowsInCurrentBlock++;
      continue;
    }

    if (seenDataRowsInCurrentBlock < 2) {
      continue;
    }

    // Trigger A: Full-width non-footer banner followed soon by a repeated stub header & numeric data
    if (meta.isSingleValueAcrossRow && !isFooterNoteRow(row, meta)) {
      let probe = r + 1;
      while (
        probe < allGrid.length - 1 &&
        probe <= r + 3 &&
        (allMetas[probe].isEmpty || allMetas[probe].isSingleValueAcrossRow)
      ) {
        probe++;
      }
      const nextStub = (allGrid[probe]?.[0] ?? "").trim().toLowerCase();
      const hasDataAfter = allGrid
        .slice(probe + 1, Math.min(allGrid.length, probe + 7))
        .some((later) => hasMeasurementValuesInDataCols(later));
      if (nextStub === firstStubHeader && hasDataAfter) {
        splitPoints.push(r);
        seenDataRowsInCurrentBlock = 0;
        r = probe;
        continue;
      }
    }

    // Trigger B: Repeated stub header row mid-table (e.g. "Bulan | 2022 | ..." or multi-page header)
    const currStub = (row[0] ?? "").trim().toLowerCase();
    const prevWasBlank = r > 0 && allMetas[r - 1].isEmpty;
    const dataColsHaveHeaderText = row.slice(1).some((c) => c.trim().length > 0);
    if (
      currStub === firstStubHeader &&
      !meta.isSingleValueAcrossRow &&
      dataColsHaveHeaderText &&
      (prevWasBlank || meta.hasColspan || (meta.hasTh && !meta.hasTd))
    ) {
      const hasDataAfter = allGrid
        .slice(r + 1, Math.min(allGrid.length, r + 7))
        .some((later) => hasMeasurementValuesInDataCols(later));
      if (hasDataAfter) {
        splitPoints.push(r);
        seenDataRowsInCurrentBlock = 0;
      }
    }
  }

  if (splitPoints.length === 1) {
    return [{ grid: allGrid, metas: allMetas }];
  }

  const blocks: Array<{ grid: string[][]; metas: GridRowMeta[] }> = [];
  for (let i = 0; i < splitPoints.length; i++) {
    const start = splitPoints[i];
    const end = i + 1 < splitPoints.length ? splitPoints[i + 1] : allGrid.length;
    const subGrid = allGrid.slice(start, end);
    const subMetas = allMetas.slice(start, end);
    if (subGrid.some((row) => hasMeasurementValuesInDataCols(row))) {
      // Re-base maxRowspanEnd relative to the sub-block start index
      const rebasedMetas = subMetas.map((m, idx) => ({
        ...m,
        maxRowspanEnd: Math.max(idx, m.maxRowspanEnd - start),
      }));
      blocks.push({ grid: subGrid, metas: rebasedMetas });
    }
  }

  return blocks.length > 0 ? blocks : [{ grid: allGrid, metas: allMetas }];
}

function mergeStackedTables(tables: ParsedBpsHtmlTable[]): ParsedBpsHtmlTable {
  if (tables.length === 0) return { headers: [], rows: [] };
  if (tables.length === 1) return tables[0];

  const primary = tables[0];
  const combinedNotes = Array.from(
    new Set(tables.map((t) => t.notes).filter((n): n is string => Boolean(n)))
  ).join(" | ");

  // Case 1: Identical column headers across all blocks (e.g. continued multi-page table)
  const sameHeaders = tables.every(
    (t) =>
      t.headers.length === primary.headers.length &&
      t.headers.every((h, i) => h.toLowerCase() === primary.headers[i].toLowerCase())
  );
  if (sameHeaders) {
    const mergedRows: Record<string, string | number | null>[] = [];
    for (const tbl of tables) {
      for (const row of tbl.rows) {
        const normalized: Record<string, string | number | null> = {};
        primary.headers.forEach((h, i) => {
          normalized[h] = row[tbl.headers[i]] ?? null;
        });
        mergedRows.push(normalized);
      }
    }
    return {
      ...(primary.title ? { title: primary.title } : {}),
      headers: primary.headers,
      rows: mergedRows,
      ...(combinedNotes ? { notes: combinedNotes } : {}),
    };
  }

  // Case 2: Shared stub column (e.g. "Bulan") with overlapping row keys across period blocks -> merge side-by-side
  const stubHeader = primary.headers[0];
  const allShareStub =
    Boolean(stubHeader) &&
    tables.every(
      (t) =>
        t.headers.length >= 2 &&
        t.headers[0].toLowerCase() === stubHeader.toLowerCase()
    );

  if (allShareStub) {
    const primaryKeys = new Set(
      primary.rows
        .map((r) => String(r[stubHeader] ?? "").trim().toLowerCase())
        .filter(Boolean)
    );
    const hasOverlap = tables.slice(1).some((t) =>
      t.rows.some((r) =>
        primaryKeys.has(String(r[t.headers[0]] ?? "").trim().toLowerCase())
      )
    );

    if (hasOverlap) {
      const mergedHeaders: string[] = [stubHeader];
      const usedHeaders = new Set<string>([stubHeader.toLowerCase()]);
      const keyOrder: string[] = [];
      const rowMap = new Map<string, Record<string, string | number | null>>();

      const ensureRow = (keyDisplay: string): Record<string, string | number | null> => {
        const keyNorm = keyDisplay.trim().toLowerCase();
        let existing = rowMap.get(keyNorm);
        if (!existing) {
          existing = { [stubHeader]: keyDisplay };
          rowMap.set(keyNorm, existing);
          keyOrder.push(keyNorm);
        }
        return existing;
      };

      for (let tIdx = 0; tIdx < tables.length; tIdx++) {
        const tbl = tables[tIdx];
        const tblStub = tbl.headers[0];
        const blockPrefix = tbl.title?.match(/\b(?:19|20)\d{2}\b/)?.[0] || `Bagian ${tIdx + 1}`;
        const colMapping: Array<{ orig: string; target: string }> = [];

        for (const h of tbl.headers.slice(1)) {
          let target = h;
          if (usedHeaders.has(target.toLowerCase())) {
            target = `${blockPrefix} - ${h}`;
          }
          let suffix = 2;
          while (usedHeaders.has(target.toLowerCase())) {
            target = `${h} (${suffix++})`;
          }
          usedHeaders.add(target.toLowerCase());
          mergedHeaders.push(target);
          colMapping.push({ orig: h, target });
        }

        for (const row of tbl.rows) {
          const stubVal = String(row[tblStub] ?? "").trim();
          if (!stubVal) continue;
          const targetRow = ensureRow(stubVal);
          for (const { orig, target } of colMapping) {
            targetRow[target] = row[orig] ?? null;
          }
        }
      }

      const mergedRows = keyOrder.map((k) => {
        const base = rowMap.get(k)!;
        const full: Record<string, string | number | null> = {};
        for (const h of mergedHeaders) {
          full[h] = base[h] ?? null;
        }
        return full;
      });

      return {
        ...(primary.title ? { title: primary.title } : {}),
        headers: mergedHeaders,
        rows: mergedRows,
        ...(combinedNotes ? { notes: combinedNotes } : {}),
      };
    }
  }

  return primary;
}

/**
 * Parses all sub-tables found inside a BPS HTML `<table>` string (including
 * stacked multi-period Excel sheets).
 */
export function parseBpsHtmlTables(html: string): ParsedBpsHtmlTable[] {
  if (!html || !html.trim()) {
    return [];
  }

  const normalizedHtml = decodeHtmlEntitiesIfEscaped(html);
  const table = selectOne("table", parseDocument(normalizedHtml).children);
  if (!table) return [];
  const headRows = selectAll(":scope > thead > tr", table);
  const bodyRows = selectAll(":scope > tbody > tr, :scope > tr", table);

  if (headRows.length > 0) {
    const expandedHead = expandTableRowsToGridWithMeta(headRows);
    const expandedBody = expandTableRowsToGridWithMeta(bodyRows);
    const headCount = expandedHead.grid.length;
    const maxCols = Math.max(
      expandedHead.grid[0]?.length ?? 0,
      expandedBody.grid[0]?.length ?? 0
    );
    const padRow = (row: string[]) =>
      row.length < maxCols ? [...row, ...Array(maxCols - row.length).fill("")] : row;
    const combinedGrid = [
      ...expandedHead.grid.map(padRow),
      ...expandedBody.grid.map(padRow),
    ];
    const combinedMetas = [
      ...expandedHead.metas,
      ...expandedBody.metas.map((m) => ({
        ...m,
        maxRowspanEnd: m.maxRowspanEnd + headCount,
      })),
    ];
    const parsed = parseGridBlock(combinedGrid, combinedMetas, headCount);
    return parsed.headers.length > 0 ? [parsed] : [];
  }

  const allRows = bodyRows;
  if (allRows.length === 0) {
    return [];
  }

  const { grid: allGrid, metas: allMetas } = expandTableRowsToGridWithMeta(allRows);
  const segments = splitStackedGridBlocks(allGrid, allMetas);
  return segments
    .map((seg) => parseGridBlock(seg.grid, seg.metas))
    .filter((tbl) => tbl.headers.length > 0);
}

/**
 * Parses an HTML `<table>` string (including Excel-exported BPS static tables with
 * full-width title banners, multi-level `<td>` `rowspan`/`colspan` headers,
 * bilingual ID/EN header rows, dual-stub `No | Wilayah` layouts, section divider
 * rows, stacked multi-period sheets, column-numbering rows `(1) (2)`, and footer
 * source/note rows) into clean flat `headers` and typed `rows` objects.
 */
export function parseBpsHtmlTable(html: string): {
  headers: string[];
  rows: Record<string, string | number | null>[];
  notes?: string;
} {
  const tables = parseBpsHtmlTables(html);
  if (tables.length === 0) {
    return { headers: [], rows: [] };
  }
  const merged = mergeStackedTables(tables);
  return {
    headers: merged.headers,
    rows: merged.rows,
    ...(merged.notes ? { notes: merged.notes } : {}),
  };
}

async function fetchStaticTablePage(
  domain: string,
  keyword: string,
  page: number,
  key: string,
  year?: string
): Promise<{
  items: Array<{ table_id: string; title: string; subj?: string; updt_date?: string }>;
  total: number;
}> {
  const params: Record<string, string | number> = {
    model: "statictable",
    domain,
    page,
    lang: "ind",
  };
  if (year && /^\d{4}$/.test(year)) {
    params.year = year;
  }
  if (keyword.trim()) {
    params.keyword = keyword.trim();
  }

  const url = buildWebApiUrl("list", params, key);
  const json = await fetchWebApiJson<
    BpsListEnvelope<{
      table_id?: string | number;
      id?: string | number;
      title?: string;
      subj?: string;
      updt_date?: string;
    }>
  >(url);

  const { items, total } = extractListData(json);
  return {
    total,
    items: items.map((item) => {
      const subj = cleanBpsText(item.subj);
      return {
        table_id: String(item.table_id ?? item.id ?? ""),
        title: cleanBpsText(item.title),
        ...(subj ? { subj } : {}),
        ...(item.updt_date ? { updt_date: String(item.updt_date) } : {}),
      };
    }),
  };
}

function computeQuickLexicalMatch(query: string, text: string): number {
  const tokens = normalizeMatchText(query)
    .split(" ")
    .filter((t) => t.length >= 3 && !/^\d{4}$/.test(t));
  if (tokens.length === 0) return 1;
  const normText = ` ${normalizeMatchText(text)} `;
  let hits = 0;
  for (const tok of tokens) {
    if (normText.includes(` ${tok} `) || (tok.length >= 4 && normText.includes(tok))) {
      hits += 1;
    }
  }
  return hits / tokens.length;
}

function sortWithRelevanceAndRecency<T>(
  list: T[],
  query: string,
  getText: (item: T) => string,
  getMeta: (item: T) => { title?: string; date?: string },
  ontology: OntologyResolutionResult
): T[] {
  if (list.length <= 1) return list;
  return list
    .map((item, idx) => {
      const text = getText(item);
      const ont = ontology.activated ? scoreTextAgainstOntology(text, ontology) : 0;
      const lex = computeQuickLexicalMatch(query, text);
      const rel = Math.max(ont, lex);
      const bucket = rel >= 0.45 ? 2 : rel > 0 ? 1 : 0;
      return {
        item,
        idx,
        bucket,
        rel,
        ts: extractItemRecencyTimestamp(getMeta(item)),
      };
    })
    .sort((a, b) => {
      if (b.bucket !== a.bucket) return b.bucket - a.bucket;
      if (b.ts !== a.ts) return b.ts - a.ts;
      if (Math.abs(b.rel - a.rel) > 0.05) return b.rel - a.rel;
      return a.idx - b.idx;
    })
    .map((e) => e.item);
}

/**
 * Searches BPS static tables via `/list/model/statictable/` with year extraction,
 * ontology-guided fallback expansion, and semantic reranking.
 */
export async function searchStaticTables(
  domain: string,
  keyword: string,
  page = 1,
  apiKey?: string
): Promise<{
  items: Array<{ table_id: string; title: string; subj?: string; updt_date?: string }>;
  total: number;
}> {
  const key = getApiKey(apiKey);
  if (!key) return { items: [], total: 0 };

  const yearFilter = extractQueryYearFilter(keyword);
  const effectiveKw = yearFilter.year ? yearFilter.cleanedQuery : keyword;

  let primary = await fetchStaticTablePage(domain, effectiveKw, page, key, yearFilter.year);
  if (yearFilter.year && primary.items.length === 0) {
    primary = await fetchStaticTablePage(domain, effectiveKw, page, key);
  }

  const getStaticMeta = (item: { title: string; updt_date?: string }) => ({
    title: item.title,
    date: item.updt_date,
  });

  const getStaticText = (item: { title: string; subj?: string }) =>
    `${item.title} ${item.subj ?? ""}`;

  const ontology = resolveBpsOntology(keyword);
  if (!ontology.activated) {
    return {
      total: primary.total,
      items:
        yearFilter.explicitYears.length === 0
          ? sortWithRelevanceAndRecency(
              primary.items,
              effectiveKw,
              getStaticText,
              getStaticMeta,
              ontology
            )
          : primary.items,
    };
  }

  let mergedItems = primary.items;
  let total = primary.total;
  let didExpand = false;
  const fallbackKw = getOntologyFallbackQuery(effectiveKw, ontology, {
    forceAlternate: primary.items.length === 0,
  });

  if (page === 1 && fallbackKw) {
    const hasStrongHit = primary.items.some(
      (item) =>
        scoreTextAgainstOntology(`${item.title} ${item.subj ?? ""}`, ontology) >= 0.72
    );
    if (!hasStrongHit) {
      const extra = await fetchStaticTablePage(domain, fallbackKw, page, key, yearFilter.year);
      if (extra.items.length > 0) {
        didExpand = true;
        const seen = new Set(primary.items.map((item) => item.table_id));
        mergedItems = [
          ...primary.items,
          ...extra.items.filter((item) => {
            if (seen.has(item.table_id)) return false;
            seen.add(item.table_id);
            return true;
          }),
        ];
        total = Math.max(total, extra.total, mergedItems.length);
      }
    }
  }

  const finalItems =
    didExpand || fallbackKw
      ? rerankByOntology(mergedItems, getStaticText, ontology)
      : mergedItems;

  return {
    total,
    items:
      yearFilter.explicitYears.length === 0
        ? sortWithRelevanceAndRecency(
            finalItems,
            effectiveKw,
            getStaticText,
            getStaticMeta,
            ontology
          )
        : finalItems,
  };
}

/** Retrieves a BPS static table detail and parses its HTML table into `BpsTableResult`. */
export async function getStaticTableDetail(
  domain: string,
  tableId: string,
  apiKey?: string
): Promise<BpsTableResult | null> {
  const key = getApiKey(apiKey);
  if (!key) return null;

  const url = buildWebApiUrl(
    "view",
    {
      domain,
      model: "statictable",
      lang: "ind",
      id: tableId,
    },
    key
  );

  const json = await fetchWebApiJson<
    BpsViewEnvelope<{
      table_id?: string | number;
      title?: string;
      subj?: string;
      updt_date?: string;
      table?: string;
      excel?: string;
      note?: string;
    }>
  >(url);

  const detail = extractViewData(json);
  if (!detail) return null;

  const parsed = parseBpsHtmlTable(detail.table ?? "");
  const matrixRows = parsed.rows.map((rec) =>
    parsed.headers.map((header) => rec[header] ?? null)
  );

  const tableTitle = cleanBpsText(detail.title) || `Tabel ${tableId}`;
  const tableSubject = cleanBpsText(detail.subj);
  const tableNotes = cleanBpsText(detail.note) || parsed.notes || "";
  const cleanDomain = normalizeWebApiDomain(domain);
  const resolvedTableId = String(detail.table_id ?? tableId);
  const specificUrl =
    buildBpsTableUrl({
      id: resolvedTableId,
      title: tableTitle,
      tablesource: "1",
      domain: cleanDomain,
    }) ?? (detail.excel ? String(detail.excel) : undefined);

  return {
    id: resolvedTableId,
    title: tableTitle,
    domain: cleanDomain,
    source: "webapi",
    ...(tableSubject ? { subject: tableSubject } : {}),
    ...(detail.updt_date ? { updatedAt: String(detail.updt_date) } : {}),
    headers: parsed.headers,
    rows: matrixRows,
    ...(tableNotes ? { notes: tableNotes } : {}),
    ...(detail.excel ? { excelUrl: String(detail.excel) } : {}),
    ...(specificUrl ? { officialUrl: specificUrl } : {}),
    apiEndpoint: `https://webapi.bps.go.id/v1/api/view/domain/${cleanDomain}/model/statictable/lang/ind/id/${tableId}/`,
  };
}

/** Lists dynamic variables via `/list/model/var/`. */
const VAR_QUERY_NOISE_WORDS = new Set([
  "menurut",
  "berdasarkan",
  "provinsi",
  "kabupaten",
  "kota",
  "wilayah",
  "daerah",
  "kelompok",
  "pengeluaran",
  "tingkat",
  "jumlah",
  "persentase",
  "laju",
  "data",
  "tabel",
  "dinamis",
  "terbaru",
  "terkini",
  "tahun",
  "di",
  "ke",
  "dari",
  "pada",
  "untuk",
  "yang",
  "bps",
  "dan",
  "atau",
]);

const GENERIC_MODIFIER_TOKENS = new Set([
  "pertumbuhan",
  "jumlah",
  "tingkat",
  "persentase",
  "laju",
  "rasio",
  "indeks",
  "nilai",
  "rata",
  "perkembangan",
  "distribusi",
  "kontribusi",
  "perubahan",
  "produksi",
  "struktur",
]);

/** Canonical BPS statistical topic synonym expansions for dynamic variable discovery. */
export const BPS_TOPIC_SYNONYMS: Record<string, string[]> = {
  "usia produktif": ["kelompok umur", "umur", "penduduk"],
  "ketergantungan": ["kelompok umur", "umur", "penduduk"],
  "rasio ketergantungan": ["kelompok umur", "umur", "penduduk"],
  "dependency ratio": ["kelompok umur", "umur", "penduduk"],
  "bonus demografi": ["kelompok umur", "umur", "penduduk"],
  "struktur umur": ["kelompok umur", "umur", "penduduk"],
  "pertumbuhan ekonomi": ["pdrb", "produk domestik regional bruto", "laju pertumbuhan"],
  "pdrb": ["pdrb", "produk domestik regional bruto"],
  "pdb": ["pdb", "produk domestik bruto", "pdrb"],
  "pmtb": ["pmtb", "pembentukan modal tetap bruto", "pdrb pengeluaran", "pdb pengeluaran"],
  "pembentukan modal tetap bruto": ["pembentukan modal tetap bruto", "pmtb", "pdrb pengeluaran"],
  "ekonomi": ["pdrb", "produk domestik regional bruto"],
  "pengangguran": ["pengangguran", "angkatan kerja", "ketenagakerjaan"],
  "tpt": ["pengangguran", "tingkat pengangguran terbuka", "angkatan kerja"],
  "tpak": ["angkatan kerja", "partisipasi angkatan kerja", "ketenagakerjaan"],
  "tenaga kerja": ["angkatan kerja", "ketenagakerjaan", "bekerja"],
  "ketenagakerjaan": ["angkatan kerja", "pengangguran", "bekerja"],
  "kemiskinan": ["penduduk miskin", "kemiskinan", "garis kemiskinan"],
  "miskin": ["penduduk miskin", "kemiskinan"],
  "gini": ["gini", "ketimpangan", "pengeluaran"],
  "ketimpangan": ["gini", "pengeluaran", "kemiskinan"],
  "ipm": ["indeks pembangunan manusia", "ipm"],
  "inflasi": ["inflasi", "indeks harga konsumen", "ihk"],
  "ihk": ["indeks harga konsumen", "inflasi"],
  "pendidikan": ["pendidikan", "sekolah", "partisipasi sekolah", "angka melek huruf"],
  "kesehatan": ["kesehatan", "angka harapan hidup", "morbiditas"],
  "harapan hidup": ["angka harapan hidup", "harapan hidup", "ipm"],
  "kependudukan": ["penduduk", "kelompok umur", "kepadatan penduduk"],
  "jumlah penduduk": ["penduduk", "kelompok umur"],
  "populasi": ["penduduk", "jumlah penduduk"],
  "perdagangan": ["ekspor", "impor", "perdagangan"],
  "ekspor impor": ["ekspor", "impor"],
  "pertanian": ["tanaman pangan", "padi", "pertanian", "hortikultura"],
  "pariwisata": ["wisatawan", "hotel", "tingkat penghunian kamar"],
  "upah": ["upah", "ump", "umk", "pekerja"],
};

export interface DynamicVarItem {
  var_id: number;
  title: string;
  unit?: string;
  sub_name?: string;
  updatedAt?: string;
}

export interface RankedDynamicVarItem extends DynamicVarItem {
  score: number;
}

export interface BpsDynamicDimensions {
  vervar: BpsDimensionItem[];
  turvar: BpsDimensionItem[];
  th: BpsDimensionItem[];
  turtahun: BpsDimensionItem[];
}

export interface GetDynamicDataOptions {
  th?: string;
  vervar?: string;
  turvar?: string;
  turtahun?: string;
  yearCount?: number;
}

function normalizeMatchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasNormalizedPhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  return new RegExp(`(?:^|\\s)${escapeRegExp(phrase)}(?:$|\\s)`).test(haystack);
}

const SORTED_SYNONYM_KEYS = Object.keys(BPS_TOPIC_SYNONYMS).sort(
  (a, b) => b.length - a.length
);

function expandDynamicTopicSynonyms(
  query: string,
  preResolvedOntology?: OntologyResolutionResult,
): string[] {
  const norm = normalizeMatchText(query);
  if (!norm) return [];

  const expanded: string[] = [];
  const pushUnique = (val: string) => {
    const cleanSyn = normalizeMatchText(val);
    if (cleanSyn && !expanded.includes(cleanSyn)) {
      expanded.push(cleanSyn);
    }
  };

  for (const syn of getOntologySynonymExpansions(query, preResolvedOntology)) {
    pushUnique(syn);
  }

  for (const key of SORTED_SYNONYM_KEYS) {
    if (hasNormalizedPhrase(norm, key)) {
      for (const syn of BPS_TOPIC_SYNONYMS[key]) {
        pushUnique(syn);
      }
    }
  }
  return expanded;
}

function buildDynamicVarKeywordCandidates(keyword: string): string[] {
  const clean = keyword.trim().replace(/\s+/g, " ");
  if (!clean) return [""];

  const candidates: string[] = [clean];
  const seenLower = new Set<string>([clean.toLowerCase()]);
  const pushCandidate = (val: string) => {
    const trimmed = val.trim();
    const lower = trimmed.toLowerCase();
    if (trimmed && !seenLower.has(lower)) {
      seenLower.add(lower);
      candidates.push(trimmed);
    }
  };

  for (const syn of expandDynamicTopicSynonyms(clean)) {
    pushCandidate(syn);
  }

  const tokens = clean.split(/\s+/);
  if (tokens.length > 1) {
    const coreTokens = tokens.filter(
      (t) => !VAR_QUERY_NOISE_WORDS.has(t.toLowerCase())
    );
    if (coreTokens.length > 0) {
      pushCandidate(coreTokens.join(" "));
      const domainTokens = coreTokens.filter(
        (t) => !GENERIC_MODIFIER_TOKENS.has(t.toLowerCase())
      );
      for (const dt of domainTokens) {
        if (dt.length >= 3) pushCandidate(dt);
      }
      if (coreTokens.length > 1) {
        const longest = [...coreTokens].sort((a, b) => b.length - a.length)[0];
        if (longest && longest.length >= 3) pushCandidate(longest);
        const first = coreTokens[0];
        if (first && first.length >= 3) pushCandidate(first);
      }
    }
  }
  return candidates;
}

/**
 * Scores a BPS dynamic variable (`title`, `sub_name`) against user query intent,
 * applying BPS topic synonyms and penalizing variables that only match generic modifiers
 * (e.g. "Pertumbuhan Produksi IBS" for a "pertumbuhan ekonomi pdrb" query).
 */
export function scoreDynamicVarRelevance(
  item: Pick<DynamicVarItem, "title" | "sub_name" | "unit">,
  query: string,
  preResolvedOntology?: OntologyResolutionResult,
): number {
  const queryNorm = normalizeMatchText(query);
  if (!queryNorm) return 0;

  const titleNorm = normalizeMatchText(item.title ?? "");
  const subNorm = normalizeMatchText(item.sub_name ?? "");
  if (!titleNorm && !subNorm) return -50;

  const rawTokens = queryNorm
    .split(" ")
    .filter((t) => t.length >= 2 && !VAR_QUERY_NOISE_WORDS.has(t));
  const domainTokens = rawTokens.filter((t) => !GENERIC_MODIFIER_TOKENS.has(t));
  const modifierTokens = rawTokens.filter((t) => GENERIC_MODIFIER_TOKENS.has(t));
  const ontologyRes = preResolvedOntology ?? resolveBpsOntology(query);
  const synonyms = expandDynamicTopicSynonyms(queryNorm, ontologyRes);

  let score = 0;

  if (hasNormalizedPhrase(titleNorm, queryNorm)) {
    score += 100;
  }
  if (domainTokens.length > 1) {
    const domainPhrase = domainTokens.join(" ");
    if (hasNormalizedPhrase(titleNorm, domainPhrase)) {
      score += 50;
    }
  }

  let matchedDomainCount = 0;
  for (const dt of domainTokens) {
    const inTitle = hasNormalizedPhrase(titleNorm, dt);
    const inSub = hasNormalizedPhrase(subNorm, dt);
    if (inTitle) score += 35;
    if (inSub) score += 18;
    if (inTitle || inSub) {
      matchedDomainCount++;
    } else {
      const tokenSynonyms = BPS_TOPIC_SYNONYMS[dt] ?? [];
      const synMatched = tokenSynonyms.some((s) => {
        const ns = normalizeMatchText(s);
        return hasNormalizedPhrase(titleNorm, ns) || hasNormalizedPhrase(subNorm, ns);
      });
      if (synMatched) matchedDomainCount++;
    }
  }

  for (const mt of modifierTokens) {
    if (hasNormalizedPhrase(titleNorm, mt)) score += 12;
    if (hasNormalizedPhrase(subNorm, mt)) score += 5;
  }

  let matchedSynonymCount = 0;
  for (const syn of synonyms) {
    if (syn === queryNorm) continue;
    const inTitle = hasNormalizedPhrase(titleNorm, syn);
    const inSub = hasNormalizedPhrase(subNorm, syn);
    if (inTitle) {
      score += 28;
      matchedSynonymCount++;
    } else if (inSub) {
      score += 14;
      matchedSynonymCount++;
    }
  }

  if (ontologyRes.activated) {
    const titleOntScore = scoreTextAgainstOntology(item.title ?? "", ontologyRes);
    const subOntScore = scoreTextAgainstOntology(item.sub_name ?? "", ontologyRes);
    if (titleOntScore >= 0.85) {
      score += 45;
      matchedSynonymCount++;
    } else if (titleOntScore >= 0.7) {
      score += 25;
      matchedSynonymCount++;
    }
    if (subOntScore >= 0.7) {
      score += 15;
    }
  }

  if (domainTokens.length > 0) {
    const effectiveMatches = Math.min(
      domainTokens.length,
      matchedDomainCount + (matchedDomainCount === 0 && matchedSynonymCount > 0 ? 1 : 0)
    );
    score += Math.round((effectiveMatches / domainTokens.length) * 30);
    if (effectiveMatches === 0) {
      score -= 40;
    }
  } else if (synonyms.length > 0 && matchedSynonymCount === 0) {
    score -= 20;
  }

  if (
    hasNormalizedPhrase(titleNorm, "ibs") &&
    !hasNormalizedPhrase(queryNorm, "ibs") &&
    !hasNormalizedPhrase(queryNorm, "industri")
  ) {
    score -= 15;
  }

  return score;
}

async function fetchDynamicVarPage(
  domain: string,
  keyword: string,
  page: number,
  apiKey: string,
  subject?: number | string
): Promise<{ items: DynamicVarItem[]; total: number }> {
  const params: Record<string, string | number> = {
    model: "var",
    domain,
    page,
    lang: "ind",
  };
  if (keyword) {
    params.keyword = keyword;
  }
  if (subject !== undefined && subject !== null && String(subject).trim() !== "") {
    params.subject = subject;
  }

  const url = buildWebApiUrl("list", params, apiKey);
  const json = await fetchWebApiJson<
    BpsListEnvelope<{
      var_id?: string | number;
      title?: string;
      unit?: string;
      sub_name?: string;
      last_update?: string;
      updt_date?: string;
    }>
  >(url);

  const { items, total } = extractListData(json);
  return {
    total,
    items: items
      .map((item) => {
        const unit = cleanBpsText(item.unit);
        const subName = cleanBpsText(item.sub_name);
        const updatedAt = cleanBpsText(item.last_update ?? item.updt_date);
        return {
          var_id: Number(item.var_id ?? 0),
          title: cleanBpsText(item.title),
          ...(unit ? { unit } : {}),
          ...(subName ? { sub_name: subName } : {}),
          ...(updatedAt ? { updatedAt } : {}),
        };
      })
      .filter((item) => item.var_id > 0 && item.title.length > 0),
  };
}

/**
 * Searches Query Builder / dynamic variables via `/list/model/var/`, expanding up to
 * 2 non-empty keyword/synonym candidates (plus page 2 when needed) and ranking
 * results by relevance against user intent.
 */
export async function searchRankedDynamicVars(
  domain: string,
  keyword: string,
  page = 1,
  apiKey?: string
): Promise<{
  items: RankedDynamicVarItem[];
  total: number;
}> {
  const key = getApiKey(apiKey);
  if (!key) return { items: [], total: 0 };

  const candidates = buildDynamicVarKeywordCandidates(keyword);
  const merged = new Map<number, DynamicVarItem>();
  let maxTotal = 0;
  let nonEmptyHits = 0;
  const maxCandidateProbes = Math.min(candidates.length, 4);

  const probeCandidate = async (kw: string) => {
    const firstPage = await fetchDynamicVarPage(domain, kw, page, key);
    const secondPage =
      firstPage.items.length > 0 && page === 1 && firstPage.total > firstPage.items.length
        ? await fetchDynamicVarPage(domain, kw, 2, key)
        : null;
    return { firstPage, secondPage };
  };

  const absorbProbe = (res: Awaited<ReturnType<typeof probeCandidate>>) => {
    if (res.firstPage.total > maxTotal) maxTotal = res.firstPage.total;
    if (res.firstPage.items.length > 0) {
      nonEmptyHits++;
      for (const item of res.firstPage.items) {
        if (!merged.has(item.var_id)) merged.set(item.var_id, item);
      }
      if (res.secondPage) {
        for (const item of res.secondPage.items) {
          if (!merged.has(item.var_id)) merged.set(item.var_id, item);
        }
      }
    }
  };

  // Probe top 2 keyword variants in parallel to cut multi-variant latency in half
  const initialBatchCount = Math.min(2, maxCandidateProbes);
  if (initialBatchCount > 0) {
    const initialResults = await Promise.all(
      candidates.slice(0, initialBatchCount).map((kw) => probeCandidate(kw)),
    );
    for (const res of initialResults) {
      absorbProbe(res);
    }
  }

  for (let i = initialBatchCount; i < maxCandidateProbes && nonEmptyHits < 2; i++) {
    absorbProbe(await probeCandidate(candidates[i]));
  }

  const ontology = resolveBpsOntology(keyword);
  const varYearFilter = extractQueryYearFilter(keyword);
  const preferLatestVar = varYearFilter.explicitYears.length === 0;
  const refYear = Math.max(2026, new Date().getFullYear());
  const computeVarRecencyScore = (item: DynamicVarItem): number => {
    const ts = extractItemRecencyTimestamp({
      title: `${item.title} ${item.sub_name ?? ""}`,
      date: item.updatedAt,
    });
    if (ts <= 0) return 0.6;
    const yr = Math.floor(ts / 10000);
    const age = refYear - yr;
    if (age <= 0) return 1.0;
    if (age === 1) return 0.88;
    if (age === 2) return 0.72;
    if (age <= 4) return 0.5;
    if (age <= 6) return 0.32;
    return 0.16;
  };

  const ranked: RankedDynamicVarItem[] = Array.from(merged.values())
    .map((item) => {
      const baseScore = scoreDynamicVarRelevance(item, keyword, ontology);
      const recBonus =
        preferLatestVar && baseScore >= 30
          ? Math.round((computeVarRecencyScore(item) - 0.5) * 24)
          : 0;
      return {
        ...item,
        score: baseScore + recBonus,
      };
    })
    .sort((a, b) => b.score - a.score);

  const maxStage1 = Math.max(100, ...ranked.map((r) => Math.max(0, r.score)));
  const reranked = await rerankCandidatesWithTransformer(ranked, {
    query: keyword,
    ontology,
    getStage1: (item) => ({
      text: `${item.title}${item.sub_name ? ` (${item.sub_name})` : ""}`,
      heuristicScore: Math.max(0, Math.min(1, item.score / maxStage1)),
      recencyScore: computeVarRecencyScore(item),
      domainTierScore: 0.5,
    }),
  });

  return {
    items: reranked,
    total: Math.max(maxTotal, reranked.length),
  };
}

/** Searches Query Builder / dynamic variables via `/list/model/var/` (ranked by relevance). */
export async function listDynamicVars(
  domain: string,
  keyword: string,
  page = 1,
  apiKey?: string
): Promise<{
  items: DynamicVarItem[];
  total: number;
}> {
  const ranked = await searchRankedDynamicVars(domain, keyword, page, apiKey);
  return {
    total: ranked.total,
    items: ranked.items.map(({ var_id, title, unit, sub_name }) => ({
      var_id,
      title,
      ...(unit ? { unit } : {}),
      ...(sub_name ? { sub_name } : {}),
    })),
  };
}

function mapDimensionList(
  rawItems: Record<string, unknown>[],
  valKeys: string[],
  labelKeys: string[]
): BpsDimensionItem[] {
  const mapped: BpsDimensionItem[] = [];
  for (const item of rawItems) {
    let rawVal: unknown;
    for (const k of valKeys) {
      if (item[k] !== undefined && item[k] !== null && String(item[k]).trim() !== "") {
        rawVal = item[k];
        break;
      }
    }
    if (rawVal === undefined) continue;

    let rawLabel: unknown;
    for (const k of labelKeys) {
      if (item[k] !== undefined && item[k] !== null && String(item[k]).trim() !== "") {
        rawLabel = item[k];
        break;
      }
    }

    const val: string | number =
      typeof rawVal === "number" ? rawVal : String(rawVal).trim();
    const label = cleanBpsText(rawLabel) || String(val);
    mapped.push({ val, label });
  }
  return mapped;
}

/**
 * Fetches available `vervar`, `turvar`, `th`, and `turtahun` dimension metadata for a
 * dynamic variable from BPS Web API (`/list/model/{vervar,turvar,th,turtahun}/`).
 */
export async function getDynamicDimensions(
  domain: string,
  varId: number | string,
  apiKey?: string
): Promise<BpsDynamicDimensions> {
  const key = getApiKey(apiKey);
  if (!key) {
    return { vervar: [], turvar: [], th: [], turtahun: [] };
  }

  const models = ["vervar", "turvar", "th", "turtahun"] as const;
  const [vervarJson, turvarJson, thJson, turtahunJson] = await Promise.all(
    models.map((model) =>
      fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(
        buildWebApiUrl("list", { model, domain, var: varId, lang: "ind" }, key)
      )
    )
  );

  return {
    vervar: mapDimensionList(
      extractListData(vervarJson).items,
      ["kode_ver_id", "vervar_id", "val", "id"],
      ["vervar", "label", "name", "title"]
    ),
    turvar: mapDimensionList(
      extractListData(turvarJson).items,
      ["turvar_id", "val", "id"],
      ["turvar", "label", "name", "title"]
    ),
    th: mapDimensionList(
      extractListData(thJson).items,
      ["th_id", "val", "id"],
      ["th", "label", "name", "title"]
    ),
    turtahun: mapDimensionList(
      extractListData(turtahunJson).items,
      ["turtahun_id", "turth_id", "val", "id"],
      ["turtahun", "turth", "label", "name", "title"]
    ),
  };
}

interface RawDynamicDataResponse {
  status?: string;
  "data-availability"?: string;
  labelvervar?: string;
  last_update?: string;
  var?: Array<{
    val?: string | number;
    label?: string;
    unit?: string;
    subj?: string;
    note?: string;
    notes?: string;
    graph_name?: string;
    last_update?: string;
  }>;
  vervar?: Array<{ val: string | number; label: string }>;
  turvar?: Array<{ val: string | number; label: string }>;
  tahun?: Array<{ val: string | number; label: string }>;
  turtahun?: Array<{ val: string | number; label: string }>;
  datacontent?: Record<string, string | number | null>;
}

/**
 * Fetches multidimensional dynamic data from `/list/model/data/`.
 * Accepts either a legacy `th` string or an options object with `th`, `vervar`,
 * `turvar`, `turtahun`, and `yearCount` (default `5`, clamped `1..10`).
 */
export async function getDynamicData(
  domain: string,
  varId: number | string,
  optionsOrTh?: string | GetDynamicDataOptions,
  apiKey?: string
): Promise<BpsDynamicData | null> {
  const key = getApiKey(apiKey);
  if (!key) return null;

  const opts: GetDynamicDataOptions =
    typeof optionsOrTh === "string" || optionsOrTh === undefined
      ? { th: optionsOrTh }
      : optionsOrTh;

  const rawYearCount = opts.yearCount ?? 5;
  const yearCount = Math.min(
    10,
    Math.max(1, Math.trunc(Number.isFinite(rawYearCount) ? rawYearCount : 5))
  );

  let resolvedTh = opts.th?.trim();
  let recentIds: string[] = [];

  // If no period (th) is specified, query available periods first and pick the newest `yearCount` years
  if (!resolvedTh) {
    const thUrl = buildWebApiUrl(
      "list",
      { model: "th", domain, var: varId, lang: "ind" },
      key
    );
    const thJson = await fetchWebApiJson<
      BpsListEnvelope<{
        th_id?: string | number;
        th?: string | number;
        val?: string | number;
        label?: string | number;
      }>
    >(thUrl);
    const { items: thItems } = extractListData(thJson);
    if (thItems.length > 0) {
      const sortedTh = [...thItems].sort(
        (a, b) =>
          Number(b.th ?? b.label ?? b.th_id ?? b.val ?? 0) -
          Number(a.th ?? a.label ?? a.th_id ?? a.val ?? 0)
      );
      recentIds = sortedTh
        .slice(0, yearCount)
        .map((t) => String(t.th_id ?? t.val ?? ""))
        .filter(Boolean);
      if (recentIds.length > 0) {
        resolvedTh = recentIds.join(";");
      }
    }
  }

  const thAttempts = resolvedTh
    ? [
        resolvedTh,
        ...(recentIds.length > 2 ? [recentIds.slice(0, 2).join(";")] : []),
        ...(!opts.th?.trim() ? [undefined] : []),
      ]
    : [undefined];

  let raw: RawDynamicDataResponse | null = null;
  for (const thAttempt of thAttempts) {
    const params: Record<string, string | number> = {
      model: "data",
      domain,
      var: varId,
      lang: "ind",
    };
    if (thAttempt) {
      params.th = thAttempt;
    }
    if (opts.vervar?.trim()) {
      params.vervar = opts.vervar.trim();
    }
    if (opts.turvar?.trim()) {
      params.turvar = opts.turvar.trim();
    }
    if (opts.turtahun?.trim()) {
      // BPS Web API /list/model/data/ expects path parameter `turth` for turtahun filtering
      params.turth = opts.turtahun.trim();
    }

    const url = buildWebApiUrl("list", params, key);
    const candidate = await fetchWebApiJson<RawDynamicDataResponse>(url);
    if (
      candidate &&
      candidate.status === "OK" &&
      (!candidate["data-availability"] || candidate["data-availability"] === "available") &&
      candidate.datacontent &&
      Object.keys(candidate.datacontent).length > 0
    ) {
      raw = candidate;
      break;
    }
  }

  if (!raw || !raw.datacontent) return null;
  const cleanDomain = normalizeWebApiDomain(domain);

  const varInfo = raw.var?.[0];
  const cleanUnit = cleanBpsText(varInfo?.unit);
  const cleanSubject = cleanBpsText(varInfo?.subj);
  const cleanLabelVervar = cleanBpsText(raw.labelvervar);
  const cleanNotes = cleanBpsText(varInfo?.note ?? varInfo?.notes);
  const cleanGraphName = cleanBpsText(varInfo?.graph_name).toLowerCase();
  const cleanUpdatedAt = cleanBpsText(raw.last_update ?? varInfo?.last_update);
  const sanitizeDimList = (
    list?: Array<{ val: string | number; label: string }>
  ): Array<{ val: string | number; label: string }> =>
    (list ?? []).map((item) => ({
      val: item.val,
      label: cleanBpsText(item.label) || String(item.val),
    }));

  const dynamicData: BpsDynamicData = {
    varId: varInfo?.val ?? varId,
    title: cleanBpsText(varInfo?.label) || `Variabel ${varId}`,
    domain: cleanDomain,
    ...(cleanUnit ? { unit: cleanUnit } : {}),
    ...(cleanSubject ? { subject: cleanSubject } : {}),
    ...(cleanLabelVervar ? { labelvervar: cleanLabelVervar } : {}),
    ...(cleanNotes ? { notes: cleanNotes } : {}),
    ...(cleanGraphName ? { graphName: cleanGraphName } : {}),
    ...(cleanUpdatedAt ? { updatedAt: cleanUpdatedAt } : {}),
    vervar: sanitizeDimList(raw.vervar),
    turvar: sanitizeDimList(raw.turvar),
    tahun: sanitizeDimList(raw.tahun),
    turtahun: sanitizeDimList(raw.turtahun),
    datacontent: raw.datacontent,
  };

  const { table } = dynamicDataToTableAndChart(dynamicData);
  dynamicData.table = table;
  return dynamicData;
}

function isTrivialDimensionLabel(label: string, trivialWords: string[]): boolean {
  const norm = label.trim().toLowerCase();
  return !norm || trivialWords.includes(norm);
}

/**
 * Decodes a `BpsDynamicData` payload (including composite keys `${vervar}${var}${turvar}${th}${turtahun}`)
 * into a flat `BpsTableResult` and an optional Recharts-ready `BpsChartSeries`.
 */
export function dynamicDataToTableAndChart(data: BpsDynamicData): {
  table: BpsTableResult;
  chart?: BpsChartSeries;
} {
  const varIdStr = String(data.varId);
  const vervarList = data.vervar.length > 0 ? data.vervar : [];
  const turvarList = data.turvar.length > 0 ? data.turvar : [{ val: 0, label: "" }];
  const tahunList = data.tahun.length > 0 ? data.tahun : [{ val: "", label: "Nilai" }];
  const turtahunList = data.turtahun.length > 0 ? data.turtahun : [{ val: 0, label: "" }];

  const includeTurvar =
    turvarList.length > 1 ||
    !isTrivialDimensionLabel(turvarList[0]?.label ?? "", ["tidak ada", "none"]);
  const includeTurtahun =
    turtahunList.length > 1 ||
    !isTrivialDimensionLabel(turtahunList[0]?.label ?? "", ["tahun", "tahunan", "annual"]);

  interface ColumnDef {
    header: string;
    periodLabel: string;
    turvarVal: string | number;
    turvarLabel: string;
    turvarIdx: number;
    thVal: string | number;
    turthVal: string | number;
    periodOrder: number | null;
    seq: number;
  }

  const rawColumns: ColumnDef[] = [];
  let seq = 0;
  turvarList.forEach((tv, turvarIdx) => {
    for (const th of tahunList) {
      for (const tth of turtahunList) {
        const thLabel = String(th.label ?? "").trim();
        const tthLabel = String(tth.label ?? "").trim();
        const periodParts: string[] = [];
        if (includeTurtahun && tthLabel) periodParts.push(tthLabel);
        if (thLabel) periodParts.push(thLabel);
        const periodLabel = periodParts.join(" ") || String(th.val);

        let header: string;
        if (includeTurvar && tv.label) {
          header = `${String(tv.label).trim()} - ${periodLabel}`;
        } else if (includeTurtahun && tahunList.length > 1 && thLabel && tthLabel) {
          header = `${thLabel} - ${tthLabel}`;
        } else {
          header = periodLabel;
        }

        rawColumns.push({
          header,
          periodLabel,
          turvarVal: tv.val,
          turvarLabel: tv.label,
          turvarIdx,
          thVal: th.val,
          turthVal: tth.val,
          periodOrder: chronologicalPeriodOrder(`${tthLabel} ${thLabel}`),
          seq: seq++,
        });
      }
    }
  });

  rawColumns.sort((a, b) => {
    if (a.turvarIdx !== b.turvarIdx) return a.turvarIdx - b.turvarIdx;
    if (a.periodOrder !== null && b.periodOrder !== null && a.periodOrder !== b.periodOrder) {
      return a.periodOrder - b.periodOrder;
    }
    return a.seq - b.seq;
  });

  const nonEmptyColumns =
    rawColumns.length > 1 && vervarList.length > 0
      ? rawColumns.filter((col) =>
          vervarList.some((vv) => {
            const compositeKey = `${vv.val}${varIdStr}${col.turvarVal}${col.thVal}${col.turthVal}`;
            const val = data.datacontent[compositeKey];
            return val !== undefined && val !== null && val !== "";
          }),
        )
      : rawColumns;
  const columns = nonEmptyColumns.length > 0 ? nonEmptyColumns : rawColumns;

  const cleanLabelVervar = cleanBpsText(data.labelvervar);
  const cleanNotes = cleanBpsText(data.notes);
  const cleanUpdatedAt = cleanBpsText(data.updatedAt);
  const stubHeader = cleanLabelVervar || "Wilayah / Kategori";

  const headers = [stubHeader, ...columns.map((c) => c.header)];
  const rows: (string | number | null)[][] = vervarList.map((vv) => {
    const row: (string | number | null)[] = [vv.label];
    for (const col of columns) {
      const compositeKey = `${vv.val}${varIdStr}${col.turvarVal}${col.thVal}${col.turthVal}`;
      const val = data.datacontent[compositeKey];
      row.push(val !== undefined ? val : null);
    }
    return row;
  });

  const specificDynamicUrl = buildBpsTableUrl({
    id: varIdStr,
    title: data.title,
    tablesource: "2",
    domain: data.domain,
  });

  const dynamicMeta: BpsDynamicTableMeta = {
    varId: data.varId,
    ...(cleanLabelVervar ? { labelvervar: cleanLabelVervar } : {}),
    vervar: data.vervar ?? [],
    turvar: data.turvar ?? [],
    tahun: data.tahun ?? [],
    turtahun: data.turtahun ?? [],
    datacontent: data.datacontent ?? {},
  };

  const table: BpsTableResult = {
    id: varIdStr,
    title: data.title,
    domain: data.domain,
    ...(data.domainName ? { domainName: data.domainName } : {}),
    source: "dynamic",
    ...(data.subject ? { subject: data.subject } : {}),
    ...(cleanUpdatedAt ? { updatedAt: cleanUpdatedAt } : {}),
    ...(data.unit ? { unit: data.unit } : {}),
    headers,
    rows,
    ...(cleanNotes ? { notes: cleanNotes } : {}),
    ...(specificDynamicUrl ? { officialUrl: specificDynamicUrl } : {}),
    apiEndpoint: `https://webapi.bps.go.id/v1/api/list/model/data/domain/${data.domain}/var/${varIdStr}/`,
    dynamicMeta,
  };

  // Build Recharts series if numeric data is available
  let chart: BpsChartSeries | undefined;
  const uniquePeriods = Array.from(new Set(columns.map((c) => c.periodLabel)));

  if (uniquePeriods.length >= 2 && vervarList.length > 0) {
    // Time-series line chart: plot up to 5 vervar rows (using first turvar)
    const primaryTurvar = turvarList[0];
    const selectedVervar = vervarList.slice(0, 5);
    const seriesKeys = selectedVervar.map((vv, idx) => ({
      key: `s_${vv.val}`,
      label: vv.label,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }));

    const chartPoints: Array<Record<string, string | number | null>> = [];
    for (const periodLabel of uniquePeriods) {
      const col = columns.find(
        (c) => c.periodLabel === periodLabel && c.turvarVal === primaryTurvar.val
      );
      if (!col) continue;
      const point: Record<string, string | number | null> = { period: periodLabel };
      let hasNumber = false;
      for (const vv of selectedVervar) {
        const key = `${vv.val}${varIdStr}${col.turvarVal}${col.thVal}${col.turthVal}`;
        const rawVal = data.datacontent[key];
        const numVal = typeof rawVal === "number" ? rawVal : rawVal !== null && rawVal !== undefined && rawVal !== "" && !Number.isNaN(Number(rawVal)) ? Number(rawVal) : null;
        point[`s_${vv.val}`] = numVal;
        if (numVal !== null) hasNumber = true;
      }
      if (hasNumber) chartPoints.push(point);
    }

    if (chartPoints.length > 0) {
      chart = {
        id: `chart-${varIdStr}`,
        title: data.title,
        ...(data.unit ? { unit: data.unit } : {}),
        xAxisKey: "period",
        seriesKeys,
        data: chartPoints,
        chartType: data.graphName === "area" ? "area" : "line",
      };
    }
  } else if (vervarList.length >= 1 && columns.length >= 1) {
    // Cross-sectional bar chart across vervar categories for the latest column
    const latestCol = columns[columns.length - 1];
    const chartPoints: Array<Record<string, string | number | null>> = [];
    for (const vv of vervarList.slice(0, 45)) {
      const key = `${vv.val}${varIdStr}${latestCol.turvarVal}${latestCol.thVal}${latestCol.turthVal}`;
      const rawVal = data.datacontent[key];
      const numVal = typeof rawVal === "number" ? rawVal : rawVal !== null && rawVal !== undefined && rawVal !== "" && !Number.isNaN(Number(rawVal)) ? Number(rawVal) : null;
      if (numVal !== null) {
        chartPoints.push({ label: vv.label, value: numVal });
      }
    }
    if (chartPoints.length > 0) {
      chart = {
        id: `chart-${varIdStr}`,
        title: `${data.title} (${latestCol.header})`,
        ...(data.unit ? { unit: data.unit } : {}),
        xAxisKey: "label",
        seriesKeys: [
          {
            key: "value",
            label: latestCol.header,
            color: CHART_COLORS[0],
          },
        ],
        data: chartPoints,
        chartType: "bar",
      };
    }
  }

  return chart ? { table, chart } : { table };
}

function mapPublicationItem(
  item: Record<string, unknown>,
  domain: string
): BpsPublication {
  const pubId = String(item.pub_id ?? item.id ?? "");
  const title = cleanBpsText(item.title);
  const abstract = cleanBpsText(item.abstract);
  const rlDate = item.rl_date ? String(item.rl_date) : undefined;
  const schDate = item.sch_date ? String(item.sch_date) : undefined;
  const pdfUrl = item.pdf ? String(item.pdf) : undefined;
  const coverUrl = normalizeBpsCoverUrl(item.cover ?? item.thumbnail, domain);
  const articleUrl = buildBpsArticleUrl("publication", {
    id: pubId,
    title,
    releaseDate: rlDate ?? schDate,
    domain,
  });
  const officialUrl = articleUrl ?? pdfUrl;

  return {
    pub_id: pubId,
    title,
    domain,
    ...(abstract ? { abstract } : {}),
    ...(item.kat_no ? { kat_no: String(item.kat_no) } : {}),
    ...(item.pub_no ? { pub_no: String(item.pub_no) } : {}),
    ...(item.issn ? { issn: String(item.issn) } : {}),
    ...(rlDate ? { rl_date: rlDate } : {}),
    ...(schDate ? { sch_date: schDate } : {}),
    ...(item.size ? { size: String(item.size) } : {}),
    ...(pdfUrl ? { pdf: pdfUrl } : {}),
    ...(coverUrl ? { cover: coverUrl } : {}),
    ...(officialUrl ? { officialUrl } : {}),
  };
}

async function fetchPublicationsPage(
  domain: string,
  keyword: string,
  page: number,
  key: string,
  year?: string
): Promise<BpsPublication[]> {
  const params: Record<string, string | number> = {
    model: "publication",
    domain,
    page,
    lang: "ind",
  };
  if (year && /^\d{4}$/.test(year)) {
    params.year = year;
  }
  if (keyword.trim()) {
    params.keyword = keyword.trim();
  }

  const url = buildWebApiUrl("list", params, key);
  const json = await fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(url);
  const { items } = extractListData(json);
  return items.map((item) => mapPublicationItem(item, domain));
}

/** Lists BPS publications via `/list/model/publication/` with year & ontology fallback. */
export async function listPublications(
  domain: string,
  keyword: string,
  page = 1,
  apiKey?: string
): Promise<BpsPublication[]> {
  const key = getApiKey(apiKey);
  if (!key) return [];

  const yearFilter = extractQueryYearFilter(keyword);
  const effectiveKw = yearFilter.year ? yearFilter.cleanedQuery : keyword;

  let primary = await fetchPublicationsPage(domain, effectiveKw, page, key, yearFilter.year);
  if (yearFilter.year && primary.length === 0) {
    primary = await fetchPublicationsPage(domain, effectiveKw, page, key);
  }

  const getPubText = (item: BpsPublication) => `${item.title} ${item.abstract ?? ""}`;
  const getPubMeta = (item: BpsPublication) => ({
    title: item.title,
    date: item.rl_date,
  });

  const ontology = resolveBpsOntology(keyword);
  const sortPub = (list: BpsPublication[]) =>
    yearFilter.explicitYears.length === 0
      ? sortWithRelevanceAndRecency(list, effectiveKw, getPubText, getPubMeta, ontology)
      : list;

  if (!ontology.activated) return sortPub(primary);

  let merged = primary;
  let didExpand = false;
  const fallbackKw = getOntologyFallbackQuery(effectiveKw, ontology, {
    forceAlternate: primary.length === 0,
  });
  if (page === 1 && fallbackKw) {
    const hasStrongHit = primary.some(
      (item) => scoreTextAgainstOntology(getPubText(item), ontology) >= 0.72
    );
    if (!hasStrongHit) {
      const extra = await fetchPublicationsPage(domain, fallbackKw, page, key, yearFilter.year);
      if (extra.length > 0) {
        didExpand = true;
        const seen = new Set(primary.map((p) => p.pub_id));
        merged = [
          ...primary,
          ...extra.filter((p) => {
            if (seen.has(p.pub_id)) return false;
            seen.add(p.pub_id);
            return true;
          }),
        ];
      }
    }
  }

  if (!didExpand && !fallbackKw) return sortPub(merged);

  const reranked = rerankByOntology(merged, getPubText, ontology);
  return sortPub(reranked);
}

/** Retrieves publication detail & PDF URL via `/view/domain/{domain}/model/publication/`. */
export async function getPublicationDetail(
  domain: string,
  pubId: string,
  apiKey?: string
): Promise<BpsPublication | null> {
  const key = getApiKey(apiKey);
  if (!key) return null;

  const url = buildWebApiUrl(
    "view",
    { domain, model: "publication", lang: "ind", id: pubId },
    key
  );
  const json = await fetchWebApiJson<BpsViewEnvelope<Record<string, unknown>>>(url);
  const detail = extractViewData(json);
  if (!detail) return null;
  return mapPublicationItem({ ...detail, pub_id: detail.pub_id ?? pubId }, domain);
}

function normalizePubTitleForLookup(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mergeBpsPublicationFields(
  primary: BpsPublication | null,
  fallback: BpsPublication | null
): BpsPublication | null {
  if (!primary) return fallback;
  if (!fallback) return primary;
  return {
    ...fallback,
    ...primary,
    pub_id: primary.pub_id || fallback.pub_id,
    title: primary.title || fallback.title,
    domain: primary.domain || fallback.domain,
    domainName: primary.domainName || fallback.domainName,
    abstract: primary.abstract || fallback.abstract,
    kat_no: primary.kat_no || fallback.kat_no,
    pub_no: primary.pub_no || fallback.pub_no,
    issn: primary.issn || fallback.issn,
    rl_date: primary.rl_date || fallback.rl_date,
    sch_date: primary.sch_date || fallback.sch_date,
    size: primary.size || fallback.size,
    pdf: primary.pdf || fallback.pdf,
    cover: primary.cover || fallback.cover,
    officialUrl: primary.officialUrl || fallback.officialUrl,
  };
}

/**
 * Resolves full publication metadata (cover, PDF, catalog number, ISSN, size)
 * using `/view/model/publication/` and falling back to `/list/model/publication/`
 * when `/view/` returns HTTP 503 or lacks cover/PDF metadata.
 */
export async function resolvePublicationMetadata(
  domain: string,
  options: {
    pubId?: string;
    title?: string;
    apiKey?: string;
  }
): Promise<BpsPublication | null> {
  const key = getApiKey(options.apiKey);
  if (!key) return null;

  const normalizedDomain = normalizeWebApiDomain(domain);
  const cleanPubId = (options.pubId ?? "").trim();
  const cleanTitle = (options.title ?? "").trim();

  let detail: BpsPublication | null = null;
  if (cleanPubId) {
    detail = await getPublicationDetail(normalizedDomain, cleanPubId, key).catch(() => null);
    if (detail?.cover && detail?.pdf) {
      return detail;
    }
  }

  const searchTitle = cleanTitle || detail?.title || "";
  if (!searchTitle) {
    return detail;
  }

  const pubs = await listPublications(normalizedDomain, searchTitle, 1, key).catch(() => []);
  const normTarget = normalizePubTitleForLookup(searchTitle);
  const matched =
    (cleanPubId ? pubs.find((p) => p.pub_id === cleanPubId) : undefined) ??
    pubs.find((p) => normalizePubTitleForLookup(p.title) === normTarget) ??
    (pubs.length === 1 ? pubs[0] : undefined);

  return mergeBpsPublicationFields(detail, matched ?? null);
}

function mapPressReleaseItem(
  item: Record<string, unknown>,
  domain: string
): BpsPressRelease {
  const brsId = String(item.brs_id ?? item.id ?? "");
  const title = cleanBpsText(item.title);
  const abstract = cleanBpsText(item.abstract);
  const rlDate = item.rl_date ? String(item.rl_date) : undefined;
  const pdfUrl = item.pdf ? String(item.pdf) : undefined;
  const slideUrl = item.slide ? String(item.slide) : undefined;
  const thumbnailUrl = normalizeBpsCoverUrl(item.thumbnail ?? item.cover, domain);
  const articleUrl = buildBpsArticleUrl("pressrelease", {
    id: brsId,
    title,
    releaseDate: rlDate,
    domain,
  });
  const officialUrl = articleUrl ?? pdfUrl ?? slideUrl;

  return {
    brs_id: brsId,
    title,
    domain,
    ...(abstract ? { abstract } : {}),
    ...(rlDate ? { rl_date: rlDate } : {}),
    ...(item.size ? { size: String(item.size) } : {}),
    ...(pdfUrl ? { pdf: pdfUrl } : {}),
    ...(slideUrl ? { slide: slideUrl } : {}),
    ...(thumbnailUrl ? { thumbnail: thumbnailUrl } : {}),
    ...(officialUrl ? { officialUrl } : {}),
  };
}

async function fetchPressReleasesPage(
  domain: string,
  keyword: string,
  page: number,
  key: string,
  year?: string
): Promise<BpsPressRelease[]> {
  const params: Record<string, string | number> = {
    model: "pressrelease",
    domain,
    page,
    lang: "ind",
  };
  if (year && /^\d{4}$/.test(year)) {
    params.year = year;
  }
  if (keyword.trim()) {
    params.keyword = keyword.trim();
  }

  const url = buildWebApiUrl("list", params, key);
  const json = await fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(url);
  const { items } = extractListData(json);
  return items.map((item) => mapPressReleaseItem(item, domain));
}

/** Lists Berita Resmi Statistik (BRS) via `/list/model/pressrelease/` with year & ontology fallback. */
export async function listPressReleases(
  domain: string,
  keyword: string,
  page = 1,
  apiKey?: string
): Promise<BpsPressRelease[]> {
  const key = getApiKey(apiKey);
  if (!key) return [];

  const yearFilter = extractQueryYearFilter(keyword);
  const effectiveKw = yearFilter.year ? yearFilter.cleanedQuery : keyword;

  let primary = await fetchPressReleasesPage(domain, effectiveKw, page, key, yearFilter.year);
  if (yearFilter.year && primary.length === 0) {
    primary = await fetchPressReleasesPage(domain, effectiveKw, page, key);
  }

  const getBrsText = (item: BpsPressRelease) => `${item.title} ${item.abstract ?? ""}`;
  const getBrsMeta = (item: BpsPressRelease) => ({
    title: item.title,
    date: item.rl_date,
  });

  const ontology = resolveBpsOntology(keyword);
  const sortBrs = (list: BpsPressRelease[]) =>
    yearFilter.explicitYears.length === 0
      ? sortWithRelevanceAndRecency(list, effectiveKw, getBrsText, getBrsMeta, ontology)
      : list;

  if (!ontology.activated) return sortBrs(primary);

  let merged = primary;
  let didExpand = false;
  const fallbackKw = getOntologyFallbackQuery(effectiveKw, ontology, {
    forceAlternate: primary.length === 0,
  });
  if (page === 1 && fallbackKw) {
    const hasStrongHit = primary.some(
      (item) => scoreTextAgainstOntology(getBrsText(item), ontology) >= 0.72
    );
    if (!hasStrongHit) {
      const extra = await fetchPressReleasesPage(domain, fallbackKw, page, key, yearFilter.year);
      if (extra.length > 0) {
        didExpand = true;
        const seen = new Set(primary.map((b) => b.brs_id));
        merged = [
          ...primary,
          ...extra.filter((b) => {
            if (seen.has(b.brs_id)) return false;
            seen.add(b.brs_id);
            return true;
          }),
        ];
      }
    }
  }

  if (!didExpand && !fallbackKw) return sortBrs(merged);

  const reranked = rerankByOntology(merged, getBrsText, ontology);
  return sortBrs(reranked);
}

/** Retrieves BRS press release detail & PDF/slide URLs via `/view/domain/{domain}/model/pressrelease/`. */
export async function getPressReleaseDetail(
  domain: string,
  brsId: string,
  apiKey?: string
): Promise<BpsPressRelease | null> {
  const key = getApiKey(apiKey);
  if (!key) return null;

  const url = buildWebApiUrl(
    "view",
    { domain, model: "pressrelease", lang: "ind", id: brsId },
    key
  );
  const json = await fetchWebApiJson<BpsViewEnvelope<Record<string, unknown>>>(url);
  const detail = extractViewData(json);
  if (!detail) return null;
  return mapPressReleaseItem({ ...detail, brs_id: detail.brs_id ?? brsId }, domain);
}

/** Retrieves strategic macro indicators via `/list/model/indicators/`. */
export async function getStrategicIndicators(
  domain: string,
  apiKey?: string
): Promise<BpsStrategicIndicator[]> {
  const key = getApiKey(apiKey);
  if (!key) return [];

  const cleanDomain = normalizeWebApiDomain(domain);
  const url = buildWebApiUrl(
    "list",
    { model: "indicators", domain: cleanDomain, page: 1, lang: "ind" },
    key
  );
  const json = await fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(url);
  const { items } = extractListData(json);
  const apiEndpoint = `https://webapi.bps.go.id/v1/api/list/model/indicators/domain/${cleanDomain}/lang/ind/`;

  return items.map((item, idx) => {
    const rawVal = item.value ?? item.val ?? item.nilai ?? null;
    let value: string | number | null = null;
    if (typeof rawVal === "number") {
      value = rawVal;
    } else if (typeof rawVal === "string" && rawVal.trim()) {
      value = parseCellValue(rawVal);
    }

    const title = cleanBpsText(item.title ?? item.name ?? item.indicator);
    const name = cleanBpsText(item.name);
    const unit = cleanBpsText(item.unit);
    const category = cleanBpsText(item.category ?? item.csa ?? item.subj);
    const dataSource = cleanBpsText(item.data_source);
    const periodRaw = item.periode ?? item.period ?? item.tahun;
    const varRaw = item.var ?? item.var_id;
    const varId =
      typeof varRaw === "number" || typeof varRaw === "string" ? varRaw : undefined;
    const hashId = item.hash_id ? String(item.hash_id).trim() : undefined;
    const specificUrl = buildBpsTableUrl({
      id: varId,
      hashId,
      tablesource: "2",
      title,
      domain: cleanDomain,
    });

    return {
      id: String(item.indicator_id ?? item.id ?? varId ?? idx + 1),
      title,
      ...(name ? { name } : {}),
      value,
      ...(unit ? { unit } : {}),
      ...(periodRaw ? { period: cleanBpsText(periodRaw) } : {}),
      domain: cleanDomain,
      ...(category ? { category } : {}),
      ...(varId !== undefined ? { varId } : {}),
      ...(hashId ? { hashId } : {}),
      ...(dataSource ? { dataSource } : {}),
      ...(specificUrl ? { officialUrl: specificUrl } : {}),
      apiEndpoint,
    };
  });
}

/**
 * Converts strategic macro indicators returned by Web API BPS (`/list/model/indicators/`)
 * into a structured `BpsTableResult` so tabular display & CSV/JSON export always work.
 */
export function indicatorsToTable(
  indicators: BpsStrategicIndicator[],
  domain: string,
  domainName?: string,
  titleOverride?: string
): BpsTableResult | null {
  if (!indicators || indicators.length === 0) return null;

  const apiDomain = normalizeWebApiDomain(domain);
  const regionLabel = formatRegionLabel(domain, domainName);
  const firstApiEndpoint =
    indicators.find((i) => i.apiEndpoint)?.apiEndpoint ??
    `https://webapi.bps.go.id/v1/api/list/model/indicators/domain/${apiDomain}/lang/ind/`;
  const singleSpecificUrl =
    indicators.length === 1 ? pickSpecificBpsUrl(indicators[0]?.officialUrl) : undefined;

  return {
    id: `indicators-${domain}`,
    title:
      titleOverride ??
      `Indikator Strategis BPS - ${regionLabel}`,
    domain,
    ...(domainName ? { domainName } : {}),
    source: "webapi",
    subject: "Indikator Strategis",
    headers: ["Indikator", "Nilai", "Satuan", "Periode", "Keterangan"],
    rows: indicators.map((ind) => [
      ind.title || ind.name || `Indikator ${ind.id}`,
      ind.value ?? null,
      ind.unit ?? "-",
      ind.period ?? "-",
      ind.name && ind.name !== ind.title
        ? ind.name
        : ind.dataSource
          ? String(ind.dataSource)
          : "Indikator Strategis BPS",
    ]),
    notes: `Tabel disusun langsung dari data Badan Pusat Statistik untuk wilayah ${regionLabel}.`,
    ...(singleSpecificUrl ? { officialUrl: singleSpecificUrl } : {}),
    apiEndpoint: firstApiEndpoint,
  };
}

export type BpsSearchContentModel =
  | "tablestatistic"
  | "publication"
  | "pressrelease"
  | "news"
  | "infographic";

export interface BpsDeepSearchOptions {
  page?: number;
  perpage?: number;
  from?: string;
  to?: string;
  classification?: string;
  lang?: "ind" | "eng";
  apiKey?: string;
}

async function fetchBpsContentPage(
  domain: string,
  model: BpsSearchContentModel,
  keyword: string,
  options: BpsDeepSearchOptions,
  key: string
): Promise<BpsSearchResult[]> {
  const trimmedDomain = domain.trim();
  const isSpecificDomain = /^\d{4}$/.test(trimmedDomain);
  const safeModel = encodeWebApiSegment(model);
  const safeKey = encodeWebApiSegment(key.trim());
  const endpointBase = isSpecificDomain
    ? `${BPS_SEARCHING_CONTENT_BASE}/domain/${trimmedDomain}/model/${safeModel}/key/${safeKey}/`
    : `${BPS_SEARCHING_CONTENT_BASE}/model/${safeModel}/key/${safeKey}/`;
  const url = new URL(endpointBase);
  url.searchParams.set("keyword", keyword.trim());
  url.searchParams.set("page", String(options.page ?? 1));
  if (options.perpage) url.searchParams.set("perpage", String(options.perpage));
  const safeFrom = normalizeBpsDateParam(options.from, "from");
  const safeTo = normalizeBpsDateParam(options.to, "to");
  if (safeFrom) url.searchParams.set("from", safeFrom);
  if (safeTo) url.searchParams.set("to", safeTo);
  if (options.classification) url.searchParams.set("classification", options.classification);
  if (options.lang) url.searchParams.set("lang", options.lang);

  const json = await fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(url.toString());
  const { items } = extractListData(json);

  return items.map((item) => {
    const id = item.id !== undefined ? String(item.id) : undefined;
    const rawBody = typeof item.body === "string" ? item.body : "";
    const cleanSnippet = cleanBpsText(rawBody).slice(0, 320);

    const title = cleanBpsText(item.title) || `Hasil ${model}`;
    const category = cleanBpsText(item.subject) || model;
    const itemDomain = String(
      item.domain ?? (isSpecificDomain ? trimmedDomain : "all")
    ).padStart(item.domain ? 4 : 0, "0");
    const matchedDomainObj = FALLBACK_DOMAINS.find((d) => d.domain_id === itemDomain);
    const relDate =
      item.released || item.updated ? String(item.released || item.updated) : undefined;
    const rawUrl = typeof item.url === "string" ? pickSpecificBpsUrl(item.url) : undefined;
    const constructedUrl =
      rawUrl ??
      (model === "tablestatistic"
        ? buildBpsTableUrl({ id, title, tablesource: "1", domain: itemDomain })
        : model === "publication" || model === "pressrelease"
          ? buildBpsArticleUrl(model, {
              id,
              title,
              releaseDate: relDate,
              domain: itemDomain,
            })
          : undefined);

    const coverUrl = normalizeBpsCoverUrl(
      item.cover ?? item.thumbnail ?? item.image ?? item.img,
      itemDomain
    );

    return {
      ...(id ? { id } : {}),
      title,
      category,
      ...(cleanSnippet ? { snippet: cleanSnippet } : {}),
      domain: itemDomain,
      ...(matchedDomainObj ? { domainName: matchedDomainObj.domain_name } : {}),
      ...(relDate ? { date: relDate } : {}),
      url: constructedUrl ?? "",
      ...(coverUrl ? { coverUrl } : {}),
      source: "webapi",
    };
  });
}

/**
 * Calls BPS Web API Deep/Content Search with strict `YYYY-MM-DD` date extraction,
 * regency publication fallback (`/list/model/publication`), ontology-guided expansion,
 * Stage-1 Hybrid Ranking, and Stage-2 Transformer Cross-Encoder Reranking.
 */
export async function searchBpsContent(
  domain: string,
  model: BpsSearchContentModel,
  keyword: string,
  options: BpsDeepSearchOptions = {}
): Promise<BpsSearchResult[]> {
  const key = getApiKey(options.apiKey);
  if (!key || !keyword.trim()) return [];

  const page = options.page ?? 1;
  const yearFilter = extractQueryYearFilter(keyword);
  const autoAppliedDates =
    !options.from && !options.to && Boolean(yearFilter.fromDate || yearFilter.toDate);
  const effectiveKeyword = autoAppliedDates ? yearFilter.cleanedQuery : keyword.trim();
  const effectiveOptions: BpsDeepSearchOptions = {
    ...options,
    from: normalizeBpsDateParam(options.from ?? yearFilter.fromDate, "from"),
    to: normalizeBpsDateParam(options.to ?? yearFilter.toDate, "to"),
  };

  let primary = await fetchBpsContentPage(domain, model, effectiveKeyword, effectiveOptions, key);

  // If auto-extracted strict date range returned 0 hits, retry gracefully without from/to
  if (primary.length === 0 && autoAppliedDates) {
    primary = await fetchBpsContentPage(
      domain,
      model,
      effectiveKeyword,
      { ...options, from: undefined, to: undefined },
      key
    );
  }

  const ontology = resolveBpsOntology(keyword);
  let merged = primary;

  if (page === 1 && ontology.activated) {
    const fallbackKw = getOntologyFallbackQuery(effectiveKeyword, ontology, {
      forceAlternate: primary.length === 0,
    });
    if (fallbackKw) {
      const hasStrongHit = primary.some(
        (item) =>
          scoreTextAgainstOntology(
            `${item.title} ${item.snippet ?? ""} ${item.category ?? ""}`,
            ontology
          ) >= 0.72
      );
      if (!hasStrongHit) {
        const extra = await fetchBpsContentPage(
          domain,
          model,
          fallbackKw,
          effectiveOptions,
          key
        );
        if (extra.length > 0) {
          const seen = new Set(
            primary.map((item) => (item.url || `${item.id ?? ""}:${item.title}`).toLowerCase())
          );
          merged = [
            ...primary,
            ...extra.filter((item) => {
              const k = (item.url || `${item.id ?? ""}:${item.title}`).toLowerCase();
              if (seen.has(k)) return false;
              seen.add(k);
              return true;
            }),
          ];
        }
      }
    }
  }

  // Regency/City Publication Fallback: closes Deep Search indexing gap on 4-digit domains (e.g. 6409)
  const trimmedDomain = domain.trim();
  if (
    merged.length === 0 &&
    page === 1 &&
    model === "publication" &&
    /^\d{4}$/.test(trimmedDomain)
  ) {
    const fallbackPubs = await listPublications(trimmedDomain, keyword, 1, key);
    const domainObj = FALLBACK_DOMAINS.find((d) => d.domain_id === trimmedDomain);
    merged = fallbackPubs.slice(0, options.perpage ?? 10).map((pub) => ({
      id: pub.pub_id,
      title: pub.title,
      category: "Publikasi",
      ...(pub.abstract ? { snippet: pub.abstract.slice(0, 320) } : {}),
      domain: trimmedDomain,
      ...(domainObj ? { domainName: domainObj.domain_name } : {}),
      ...(pub.rl_date ?? pub.sch_date ? { date: pub.rl_date ?? pub.sch_date } : {}),
      url: pub.officialUrl ?? pub.pdf ?? "",
      ...(pub.cover ? { coverUrl: pub.cover } : {}),
      source: "webapi",
    }));
  }

  if (merged.length <= 1) return merged;

  const rankOpts = {
    query: keyword,
    requestedDomain: domain,
    ontology,
    explicitYears: yearFilter.explicitYears,
  };
  const stage1 = rankSearchResults(merged, rankOpts);
  return rerankCandidatesWithTransformer(stage1, {
    query: keyword,
    ontology,
    getStage1: (item) => {
      const b = scoreSearchResultStage1(item, rankOpts);
      return {
        text: `${item.title}. ${item.snippet ?? item.category ?? ""}`,
        heuristicScore: b.heuristicScore,
        recencyScore: b.recencyScore,
        domainTierScore: b.domainTierScore,
      };
    },
  });
}

export interface BpsCsaTableSummary {
  id: string;
  title: string;
  id_subject?: number;
  subject?: string;
  id_subcat?: number;
  subcat?: string;
  tablesource: string;
}

/**
 * Lists CSA-subject tables (Static `1`, Dynamic `2`, and Yearbook Dataset `3`)
 * via `/v1/api/list/model/tablestatistic/domain/{domain}/key/{key}/`.
 */
export async function listCsaTables(
  domain: string,
  subject?: number,
  page = 1,
  perpage = 20,
  apiKey?: string
): Promise<BpsCsaTableSummary[]> {
  const key = getApiKey(apiKey);
  if (!key) return [];

  const cleanDomain = /^\d{4}$/.test(domain.trim()) ? domain.trim() : "0000";
  const url = new URL(
    `${BPS_WEBAPI_BASE}/list/model/tablestatistic/domain/${cleanDomain}/key/${encodeWebApiSegment(key.trim())}/`
  );
  url.searchParams.set("page", String(page));
  url.searchParams.set("perpage", String(perpage));
  if (subject !== undefined && Number.isFinite(subject)) {
    url.searchParams.set("subject", String(subject));
  }

  const json = await fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(url.toString());
  const { items } = extractListData(json);

  return items.map((item) => {
    const subject = cleanBpsText(item.subject);
    const subcat = cleanBpsText(item.subcat);
    return {
      id: String(item.id ?? ""),
      title: cleanBpsText(item.title),
      ...(item.id_subject !== undefined ? { id_subject: Number(item.id_subject) } : {}),
      ...(subject ? { subject } : {}),
      ...(item.id_subcat !== undefined ? { id_subcat: Number(item.id_subcat) } : {}),
      ...(subcat ? { subcat } : {}),
      tablesource: String(item.tablesource ?? "1"),
    };
  });
}

/**
 * Retrieves detail for a CSA table (Static, Dynamic, or Yearbook Dataset `3`)
 * via `/v1/api/view/domain/{domain}/model/tablestatistic/id/{id}/lang/ind/key/{key}/`.
 */
export async function getCsaTableDetail(
  domain: string,
  id: string,
  year?: number,
  apiKey?: string
): Promise<BpsTableResult | null> {
  const key = getApiKey(apiKey);
  if (!key || !id.trim()) return null;

  const cleanDomain = /^\d{4}$/.test(domain.trim()) ? domain.trim() : "0000";
  const safeId = encodeWebApiSegment(id.trim());
  const url = new URL(
    `${BPS_WEBAPI_BASE}/view/domain/${cleanDomain}/model/tablestatistic/id/${safeId}/lang/ind/key/${encodeWebApiSegment(key.trim())}/`
  );
  if (year !== undefined && Number.isFinite(year)) {
    url.searchParams.set("year", String(year));
  }

  const json = await fetchWebApiJson<BpsViewEnvelope<Record<string, unknown>>>(url.toString());
  const detail = extractViewData(json);
  if (!detail) return null;

  const title = cleanBpsText(detail.title) || `Tabel Statistik ${id}`;
  const detailSubject = cleanBpsText(detail.subj);
  const detailUnit = cleanBpsText(detail.unit);
  const tableSourceNum = String(detail.tablesource ?? "3");
  const tablesource: "1" | "2" | "3" =
    tableSourceNum === "1" || tableSourceNum === "2" ? tableSourceNum : "3";
  const resolvedId = String(detail.id ?? detail.table_id ?? id);
  const specificCsaUrl =
    buildBpsTableUrl({
      id: resolvedId,
      title,
      tablesource,
      domain: cleanDomain,
    }) ?? (detail.excel ? String(detail.excel) : undefined);
  const apiEndpoint = `https://webapi.bps.go.id/v1/api/view/domain/${cleanDomain}/model/tablestatistic/id/${encodeURIComponent(id.trim())}/lang/ind/`;

  const tableHtml = typeof detail.table === "string" ? detail.table : "";
  if (tableHtml.trim()) {
    const parsed = parseBpsHtmlTable(tableHtml);
    if (parsed.headers.length > 0 && parsed.rows.length > 0) {
      const csaNotes = cleanBpsText(detail.note) || parsed.notes || "";
      return {
        id: resolvedId,
        title,
        domain: cleanDomain,
        source: tableSourceNum === "3" ? "yearbook" : "webapi",
        ...(detailSubject ? { subject: detailSubject } : {}),
        ...(detail.updt_date ? { updatedAt: String(detail.updt_date) } : {}),
        ...(detailUnit ? { unit: detailUnit } : {}),
        headers: parsed.headers,
        rows: parsed.rows.map((r) => parsed.headers.map((h) => r[h] ?? null)),
        ...(csaNotes ? { notes: csaNotes } : {}),
        ...(detail.excel ? { excelUrl: String(detail.excel) } : {}),
        ...(specificCsaUrl ? { officialUrl: specificCsaUrl } : {}),
        apiEndpoint,
      };
    }
  }

  // Handle dynamic / yearbook structured row arrays if present
  if (Array.isArray(detail.data) && detail.data.length > 0 && typeof detail.data[0] === "object") {
    const firstRow = detail.data[0] as Record<string, unknown>;
    const headers = Object.keys(firstRow);
    const rows = (detail.data as Record<string, unknown>[]).map((r) =>
      headers.map((h) => {
        const v = r[h];
        if (v === null || v === undefined) return null;
        if (typeof v === "number" || typeof v === "string") return v;
        return JSON.stringify(v);
      })
    );
    return {
      id: resolvedId,
      title,
      domain: cleanDomain,
      source: "yearbook",
      headers,
      rows,
      ...(specificCsaUrl ? { officialUrl: specificCsaUrl } : {}),
      apiEndpoint,
    };
  }

  return null;
}
