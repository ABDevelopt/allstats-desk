import * as cheerio from "cheerio";
import { FALLBACK_DOMAINS } from "./domain-resolver";
import type {
  BpsChartSeries,
  BpsDynamicData,
  BpsPressRelease,
  BpsPublication,
  BpsSearchResult,
  BpsStrategicIndicator,
  BpsTableResult,
} from "./types";
import {
  buildBpsArticleUrl,
  buildBpsTableUrl,
  pickSpecificBpsUrl,
} from "./url";

const BPS_WEBAPI_BASE = "https://webapi.bps.go.id/v1/api";
const BPS_SEARCHING_CONTENT_BASE = "https://webapi.bps.go.id/v1/searching/content";
const CHART_COLORS = ["#00589C", "#F58220", "#68B92E", "#0EA5E9", "#8B5CF6", "#EC4899"];

function getApiKey(apiKey?: string): string {
  return (apiKey ?? process.env.BPS_API_KEY ?? "").trim();
}

/** Normalizes "all" / missing domains to national "0000" for `/v1/api/` endpoints that strictly require 4 digits. */
export function normalizeWebApiDomain(domain?: string): string {
  const trimmed = (domain ?? "").trim();
  return /^\d{4}$/.test(trimmed) ? trimmed : "0000";
}

/**
 * Builds a BPS Web API v1 URL using paired path-segment syntax:
 * `https://webapi.bps.go.id/v1/api/{service}/k1/v1/.../key/{token}/`
 * Spaces in parameter values are converted to `+`, and the URL always ends with `/`.
 */
export function buildWebApiUrl(
  service: string,
  params: Record<string, string | number>,
  apiKey: string
): string {
  const cleanService = service.replace(/^\/+|\/+$/g, "");
  const segments: string[] = [BPS_WEBAPI_BASE, cleanService];

  for (const [k, rawVal] of Object.entries(params)) {
    if (rawVal === undefined || rawVal === null) continue;
    let strVal = String(rawVal).trim();
    if (!strVal) continue;
    if (k === "domain") {
      strVal = normalizeWebApiDomain(strVal);
    }
    const encodedVal = strVal.replace(/\s+/g, "+");
    segments.push(k, encodedVal);
  }

  segments.push("key", apiKey.trim(), "");
  return segments.join("/");
}

async function fetchWebApiJson<T = Record<string, unknown>>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "BpsDataAgent/1.0",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as T;
    return data;
  } catch {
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

function decodeHtmlEntitiesIfEscaped(html: string): string {
  if (!html.includes("<table") && html.includes("&lt;table")) {
    return html
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, " ");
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

function expandTableRowsToGrid(
  $: cheerio.CheerioAPI,
  rowElements: cheerio.Cheerio<any>
): string[][] {
  const grid: string[][] = [];
  const occupied: boolean[][] = [];

  rowElements.each((rowIdx, trEl) => {
    if (!grid[rowIdx]) grid[rowIdx] = [];
    if (!occupied[rowIdx]) occupied[rowIdx] = [];

    const cells: RawCell[] = [];
    $(trEl)
      .children("th, td")
      .each((_, cellEl) => {
        const $cell = $(cellEl);
        const text = $cell.text().replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
        const rowspan = Math.max(1, Number.parseInt($cell.attr("rowspan") || "1", 10) || 1);
        const colspan = Math.max(1, Number.parseInt($cell.attr("colspan") || "1", 10) || 1);
        cells.push({ text, rowspan, colspan });
      });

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
  return grid.map((row) => {
    const normalized: string[] = [];
    for (let i = 0; i < maxCols; i++) {
      normalized.push(row[i] ?? "");
    }
    return normalized;
  });
}

/**
 * Parses an HTML `<table>` string (including multi-level `rowspan` and `colspan` headers/rows)
 * into flat `headers` and typed `rows` objects.
 */
export function parseBpsHtmlTable(html: string): {
  headers: string[];
  rows: Record<string, string | number | null>[];
} {
  if (!html || !html.trim()) {
    return { headers: [], rows: [] };
  }

  const normalizedHtml = decodeHtmlEntitiesIfEscaped(html);
  const $ = cheerio.load(normalizedHtml);
  const $table = $("table").first();
  if ($table.length === 0) {
    return { headers: [], rows: [] };
  }

  let $headerRows = $table.find("> thead > tr");
  let $bodyRows = $table.find("> tbody > tr");

  if ($headerRows.length === 0) {
    const $allRows = $table.find("> tbody > tr, > tr");
    if ($allRows.length === 0) {
      return { headers: [], rows: [] };
    }

    // Detect leading header rows: rows that contain <th> and no <td>
    let headerCount = 0;
    $allRows.each((idx, tr) => {
      const $tr = $(tr);
      const hasTh = $tr.children("th").length > 0;
      const hasTd = $tr.children("td").length > 0;
      if (idx === headerCount && hasTh && !hasTd) {
        headerCount++;
      }
    });

    if (headerCount === 0) {
      headerCount = 1;
    }

    $headerRows = $allRows.slice(0, headerCount);
    $bodyRows = $allRows.slice(headerCount);
  }

  const headerGrid = expandTableRowsToGrid($, $headerRows);
  const bodyGrid = expandTableRowsToGrid($, $bodyRows);

  const colCount = Math.max(
    headerGrid[0]?.length ?? 0,
    bodyGrid[0]?.length ?? 0
  );

  if (colCount === 0) {
    return { headers: [], rows: [] };
  }

  // Build unique column headers from multi-row header grid
  const rawHeaders: string[] = [];
  for (let c = 0; c < colCount; c++) {
    const parts: string[] = [];
    for (let r = 0; r < headerGrid.length; r++) {
      const val = (headerGrid[r]?.[c] ?? "").trim();
      if (val && parts[parts.length - 1] !== val) {
        parts.push(val);
      }
    }
    rawHeaders.push(parts.length > 0 ? parts.join(" - ") : `Kolom ${c + 1}`);
  }

  // Ensure unique header names
  const seenCounts = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = (seenCounts.get(h) ?? 0) + 1;
    seenCounts.set(h, count);
    return count === 1 ? h : `${h} (${count})`;
  });

  const rows: Record<string, string | number | null>[] = [];
  for (const rowCells of bodyGrid) {
    const record: Record<string, string | number | null> = {};
    let hasNonNull = false;
    for (let c = 0; c < headers.length; c++) {
      const val = parseCellValue(rowCells[c] ?? "");
      record[headers[c]] = val;
      if (val !== null) hasNonNull = true;
    }
    if (hasNonNull) {
      rows.push(record);
    }
  }

  return { headers, rows };
}

/** Searches BPS static tables via `/list/model/statictable/`. */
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

  const params: Record<string, string | number> = {
    model: "statictable",
    domain,
    page,
    lang: "ind",
  };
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
    items: items.map((item) => ({
      table_id: String(item.table_id ?? item.id ?? ""),
      title: String(item.title ?? "").trim(),
      ...(item.subj ? { subj: String(item.subj) } : {}),
      ...(item.updt_date ? { updt_date: String(item.updt_date) } : {}),
    })),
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

  const tableTitle = String(detail.title ?? `Tabel ${tableId}`).trim();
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
    ...(detail.subj ? { subject: String(detail.subj) } : {}),
    ...(detail.updt_date ? { updatedAt: String(detail.updt_date) } : {}),
    headers: parsed.headers,
    rows: matrixRows,
    ...(detail.note ? { notes: String(detail.note) } : {}),
    ...(detail.excel ? { excelUrl: String(detail.excel) } : {}),
    ...(specificUrl ? { officialUrl: specificUrl } : {}),
    apiEndpoint: `https://webapi.bps.go.id/v1/api/view/domain/${cleanDomain}/model/statictable/lang/ind/id/${tableId}/`,
  };
}

/** Lists dynamic variables via `/list/model/var/`. */
export async function listDynamicVars(
  domain: string,
  keyword: string,
  page = 1,
  apiKey?: string
): Promise<{
  items: Array<{ var_id: number; title: string; unit?: string; sub_name?: string }>;
  total: number;
}> {
  const key = getApiKey(apiKey);
  if (!key) return { items: [], total: 0 };

  const params: Record<string, string | number> = {
    model: "var",
    domain,
    page,
    lang: "ind",
  };
  if (keyword.trim()) {
    params.keyword = keyword.trim();
  }

  const url = buildWebApiUrl("list", params, key);
  const json = await fetchWebApiJson<
    BpsListEnvelope<{
      var_id?: string | number;
      title?: string;
      unit?: string;
      sub_name?: string;
    }>
  >(url);

  const { items, total } = extractListData(json);
  return {
    total,
    items: items.map((item) => ({
      var_id: Number(item.var_id ?? 0),
      title: String(item.title ?? "").trim(),
      ...(item.unit ? { unit: String(item.unit) } : {}),
      ...(item.sub_name ? { sub_name: String(item.sub_name) } : {}),
    })),
  };
}

interface RawDynamicDataResponse {
  status?: string;
  "data-availability"?: string;
  var?: Array<{ val?: string | number; label?: string; unit?: string; subj?: string; note?: string }>;
  vervar?: Array<{ val: string | number; label: string }>;
  turvar?: Array<{ val: string | number; label: string }>;
  tahun?: Array<{ val: string | number; label: string }>;
  turtahun?: Array<{ val: string | number; label: string }>;
  datacontent?: Record<string, string | number | null>;
}

/** Fetches multidimensional dynamic data from `/list/model/data/`. */
export async function getDynamicData(
  domain: string,
  varId: number | string,
  th?: string,
  apiKey?: string
): Promise<BpsDynamicData | null> {
  const key = getApiKey(apiKey);
  if (!key) return null;

  let resolvedTh = th?.trim();

  // If no period (th) is specified, query available periods first so BPS /model/data succeeds reliably
  if (!resolvedTh) {
    const thUrl = buildWebApiUrl(
      "list",
      { model: "th", domain, var: varId, lang: "ind" },
      key
    );
    const thJson = await fetchWebApiJson<
      BpsListEnvelope<{ th_id?: string | number; th?: string | number }>
    >(thUrl);
    const { items: thItems } = extractListData(thJson);
    if (thItems.length > 0) {
      // Pick up to the 5 most recent periods
      const recentIds = thItems
        .slice(-5)
        .map((t) => String(t.th_id ?? ""))
        .filter(Boolean);
      if (recentIds.length > 0) {
        resolvedTh = recentIds.join(";");
      }
    }
  }

  const params: Record<string, string | number> = {
    model: "data",
    domain,
    var: varId,
    lang: "ind",
  };
  if (resolvedTh) {
    params.th = resolvedTh;
  }

  const cleanDomain = normalizeWebApiDomain(domain);
  const url = buildWebApiUrl("list", params, key);
  const raw = await fetchWebApiJson<RawDynamicDataResponse>(url);
  if (!raw || raw.status !== "OK") return null;
  if (raw["data-availability"] && raw["data-availability"] !== "available") return null;
  if (!raw.datacontent) return null;

  const varInfo = raw.var?.[0];
  const dynamicData: BpsDynamicData = {
    varId: varInfo?.val ?? varId,
    title: String(varInfo?.label ?? `Variabel ${varId}`).trim(),
    domain: cleanDomain,
    ...(varInfo?.unit ? { unit: String(varInfo.unit) } : {}),
    ...(varInfo?.subj ? { subject: String(varInfo.subj) } : {}),
    vervar: raw.vervar ?? [],
    turvar: raw.turvar ?? [],
    tahun: raw.tahun ?? [],
    turtahun: raw.turtahun ?? [],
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
    thVal: string | number;
    turthVal: string | number;
  }

  const columns: ColumnDef[] = [];
  for (const tv of turvarList) {
    for (const th of tahunList) {
      for (const tth of turtahunList) {
        const periodParts: string[] = [];
        if (includeTurtahun && tth.label) periodParts.push(String(tth.label).trim());
        if (th.label) periodParts.push(String(th.label).trim());
        const periodLabel = periodParts.join(" ") || String(th.val);

        const headerParts: string[] = [];
        if (includeTurvar && tv.label) headerParts.push(String(tv.label).trim());
        headerParts.push(periodLabel);
        const header = headerParts.join(" - ");

        columns.push({
          header,
          periodLabel,
          turvarVal: tv.val,
          turvarLabel: tv.label,
          thVal: th.val,
          turthVal: tth.val,
        });
      }
    }
  }

  const headers = ["Wilayah / Kategori", ...columns.map((c) => c.header)];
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

  const table: BpsTableResult = {
    id: varIdStr,
    title: data.title,
    domain: data.domain,
    ...(data.domainName ? { domainName: data.domainName } : {}),
    source: "dynamic",
    ...(data.subject ? { subject: data.subject } : {}),
    ...(data.unit ? { unit: data.unit } : {}),
    headers,
    rows,
    ...(specificDynamicUrl ? { officialUrl: specificDynamicUrl } : {}),
    apiEndpoint: `https://webapi.bps.go.id/v1/api/list/model/data/domain/${data.domain}/var/${varIdStr}/`,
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
        chartType: "line",
      };
    }
  } else if (vervarList.length >= 1 && columns.length >= 1) {
    // Cross-sectional bar chart across vervar categories for the latest column
    const latestCol = columns[columns.length - 1];
    const chartPoints: Array<Record<string, string | number | null>> = [];
    for (const vv of vervarList.slice(0, 15)) {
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
  const title = String(item.title ?? "").trim();
  const rlDate = item.rl_date ? String(item.rl_date) : undefined;
  const schDate = item.sch_date ? String(item.sch_date) : undefined;
  const pdfUrl = item.pdf ? String(item.pdf) : undefined;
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
    ...(item.abstract ? { abstract: String(item.abstract) } : {}),
    ...(item.kat_no ? { kat_no: String(item.kat_no) } : {}),
    ...(item.pub_no ? { pub_no: String(item.pub_no) } : {}),
    ...(item.issn ? { issn: String(item.issn) } : {}),
    ...(rlDate ? { rl_date: rlDate } : {}),
    ...(schDate ? { sch_date: schDate } : {}),
    ...(item.size ? { size: String(item.size) } : {}),
    ...(pdfUrl ? { pdf: pdfUrl } : {}),
    ...(item.cover ? { cover: String(item.cover) } : {}),
    ...(officialUrl ? { officialUrl } : {}),
  };
}

/** Lists BPS publications via `/list/model/publication/`. */
export async function listPublications(
  domain: string,
  keyword: string,
  page = 1,
  apiKey?: string
): Promise<BpsPublication[]> {
  const key = getApiKey(apiKey);
  if (!key) return [];

  const params: Record<string, string | number> = {
    model: "publication",
    domain,
    page,
    lang: "ind",
  };
  if (keyword.trim()) {
    params.keyword = keyword.trim();
  }

  const url = buildWebApiUrl("list", params, key);
  const json = await fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(url);
  const { items } = extractListData(json);
  return items.map((item) => mapPublicationItem(item, domain));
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

function mapPressReleaseItem(
  item: Record<string, unknown>,
  domain: string
): BpsPressRelease {
  const brsId = String(item.brs_id ?? item.id ?? "");
  const title = String(item.title ?? "").trim();
  const rlDate = item.rl_date ? String(item.rl_date) : undefined;
  const pdfUrl = item.pdf ? String(item.pdf) : undefined;
  const slideUrl = item.slide ? String(item.slide) : undefined;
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
    ...(item.abstract ? { abstract: String(item.abstract) } : {}),
    ...(rlDate ? { rl_date: rlDate } : {}),
    ...(item.size ? { size: String(item.size) } : {}),
    ...(pdfUrl ? { pdf: pdfUrl } : {}),
    ...(slideUrl ? { slide: slideUrl } : {}),
    ...(item.thumbnail ? { thumbnail: String(item.thumbnail) } : {}),
    ...(officialUrl ? { officialUrl } : {}),
  };
}

/** Lists Berita Resmi Statistik (BRS) via `/list/model/pressrelease/`. */
export async function listPressReleases(
  domain: string,
  keyword: string,
  page = 1,
  apiKey?: string
): Promise<BpsPressRelease[]> {
  const key = getApiKey(apiKey);
  if (!key) return [];

  const params: Record<string, string | number> = {
    model: "pressrelease",
    domain,
    page,
    lang: "ind",
  };
  if (keyword.trim()) {
    params.keyword = keyword.trim();
  }

  const url = buildWebApiUrl("list", params, key);
  const json = await fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(url);
  const { items } = extractListData(json);
  return items.map((item) => mapPressReleaseItem(item, domain));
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

    const title = String(item.title ?? item.name ?? item.indicator ?? "").trim();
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
      ...(item.name ? { name: String(item.name) } : {}),
      value,
      ...(item.unit ? { unit: String(item.unit) } : {}),
      ...(periodRaw ? { period: String(periodRaw) } : {}),
      domain: cleanDomain,
      ...(item.category ?? item.csa ?? item.subj
        ? { category: String(item.category ?? item.csa ?? item.subj) }
        : {}),
      ...(varId !== undefined ? { varId } : {}),
      ...(hashId ? { hashId } : {}),
      ...(item.data_source ? { dataSource: String(item.data_source) } : {}),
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
  const regionLabel = domainName ? `${domainName} (${domain})` : `Domain ${domain}`;
  const firstApiEndpoint =
    indicators.find((i) => i.apiEndpoint)?.apiEndpoint ??
    `https://webapi.bps.go.id/v1/api/list/model/indicators/domain/${apiDomain}/lang/ind/`;
  const singleSpecificUrl =
    indicators.length === 1 ? pickSpecificBpsUrl(indicators[0]?.officialUrl) : undefined;

  return {
    id: `indicators-${domain}`,
    title:
      titleOverride ??
      `Indikator Strategis BPS - ${domainName ?? `Domain ${domain}`}`,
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
          ? `Web API BPS (${ind.dataSource})`
          : "Web API BPS (model/indicators)",
    ]),
    notes: `Tabel disusun langsung dari data Web API BPS resmi untuk ${regionLabel} (${firstApiEndpoint}).`,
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

/**
 * Calls BPS Web API Deep/Content Search:
 * - Specific 4-digit domain: `/v1/searching/content/domain/{domain}/model/{model}/key/{key}/?keyword=...`
 * - All domains (`"all"`): `/v1/searching/content/model/{model}/key/{key}/?keyword=...`
 */
export async function searchBpsContent(
  domain: string,
  model: BpsSearchContentModel,
  keyword: string,
  options: BpsDeepSearchOptions = {}
): Promise<BpsSearchResult[]> {
  const key = getApiKey(options.apiKey);
  if (!key || !keyword.trim()) return [];

  const trimmedDomain = domain.trim();
  const isSpecificDomain = /^\d{4}$/.test(trimmedDomain);
  const endpointBase = isSpecificDomain
    ? `${BPS_SEARCHING_CONTENT_BASE}/domain/${trimmedDomain}/model/${model}/key/${key}/`
    : `${BPS_SEARCHING_CONTENT_BASE}/model/${model}/key/${key}/`;
  const url = new URL(endpointBase);
  url.searchParams.set("keyword", keyword.trim());
  url.searchParams.set("page", String(options.page ?? 1));
  if (options.perpage) url.searchParams.set("perpage", String(options.perpage));
  if (options.from) url.searchParams.set("from", options.from);
  if (options.to) url.searchParams.set("to", options.to);
  if (options.classification) url.searchParams.set("classification", options.classification);
  if (options.lang) url.searchParams.set("lang", options.lang);

  const json = await fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(url.toString());
  const { items } = extractListData(json);

  return items.map((item) => {
    const id = item.id !== undefined ? String(item.id) : undefined;
    const rawBody = typeof item.body === "string" ? item.body : "";
    const cleanSnippet = rawBody
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 320);

    const title = String(item.title ?? "").trim() || `Hasil ${model}`;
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

    return {
      ...(id ? { id } : {}),
      title,
      category: String(item.subject ?? model),
      ...(cleanSnippet ? { snippet: cleanSnippet } : {}),
      domain: itemDomain,
      ...(matchedDomainObj ? { domainName: matchedDomainObj.domain_name } : {}),
      ...(relDate ? { date: relDate } : {}),
      url: constructedUrl ?? "",
      source: "webapi",
    };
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
    `${BPS_WEBAPI_BASE}/list/model/tablestatistic/domain/${cleanDomain}/key/${key}/`
  );
  url.searchParams.set("page", String(page));
  url.searchParams.set("perpage", String(perpage));
  if (subject !== undefined && Number.isFinite(subject)) {
    url.searchParams.set("subject", String(subject));
  }

  const json = await fetchWebApiJson<BpsListEnvelope<Record<string, unknown>>>(url.toString());
  const { items } = extractListData(json);

  return items.map((item) => ({
    id: String(item.id ?? ""),
    title: String(item.title ?? "").trim(),
    ...(item.id_subject !== undefined ? { id_subject: Number(item.id_subject) } : {}),
    ...(item.subject ? { subject: String(item.subject) } : {}),
    ...(item.id_subcat !== undefined ? { id_subcat: Number(item.id_subcat) } : {}),
    ...(item.subcat ? { subcat: String(item.subcat) } : {}),
    tablesource: String(item.tablesource ?? "1"),
  }));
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
  const url = new URL(
    `${BPS_WEBAPI_BASE}/view/domain/${cleanDomain}/model/tablestatistic/id/${encodeURIComponent(id.trim())}/lang/ind/key/${key}/`
  );
  if (year !== undefined && Number.isFinite(year)) {
    url.searchParams.set("year", String(year));
  }

  const json = await fetchWebApiJson<BpsViewEnvelope<Record<string, unknown>>>(url.toString());
  const detail = extractViewData(json);
  if (!detail) return null;

  const title = String(detail.title ?? `Tabel Statistik ${id}`).trim();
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
      return {
        id: resolvedId,
        title,
        domain: cleanDomain,
        source: tableSourceNum === "3" ? "yearbook" : "webapi",
        ...(detail.subj ? { subject: String(detail.subj) } : {}),
        ...(detail.updt_date ? { updatedAt: String(detail.updt_date) } : {}),
        ...(detail.unit ? { unit: String(detail.unit) } : {}),
        headers: parsed.headers,
        rows: parsed.rows.map((r) => parsed.headers.map((h) => r[h] ?? null)),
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
