import { chronologicalPeriodOrder } from "@/lib/agent/comparison-period";
import { cleanBpsText, parseBpsNumericValue } from "@/lib/bps/text";
import type { BpsChartSeries, BpsTableResult } from "@/lib/bps/types";

export const BPS_SERIES_VARS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
] as const;

/**
 * Resolves the canonical theme-adaptive CSS color variable for a chart series
 * so plotted marks, interactive legend, and exported SVG/PNG legend always match.
 */
export function getChartSeriesColorVar(
  seriesKeys: ReadonlyArray<Pick<BpsChartSeries["seriesKeys"][number], "key">>,
  seriesKey: string,
  fallbackIdx: number,
): string {
  const idx = seriesKeys.findIndex((s) => s.key === seriesKey);
  return BPS_SERIES_VARS[(idx >= 0 ? idx : fallbackIdx) % BPS_SERIES_VARS.length];
}

export type ChartViewType = "line" | "area" | "bar" | "horizontal" | "map";
export type ChartSortOrder = "default" | "desc" | "asc";
export type ChartLimitOption = "all" | 5 | 10;
export type ChartYScaleMode = "auto" | "zero";

export interface TransformChartOptions {
  activeSeriesKeys: string[];
  sortOrder: ChartSortOrder;
  limit: ChartLimitOption;
  isTimeSeries: boolean;
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === "string") {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function scoreRowForSort(
  row: Record<string, string | number | null>,
  seriesKeys: string[],
): number | null {
  const firstKey = seriesKeys[0];
  if (!firstKey) return null;
  const primary = toFiniteNumber(row[firstKey]);
  if (primary !== null) return primary;

  for (const key of seriesKeys.slice(1)) {
    const val = toFiniteNumber(row[key]);
    if (val !== null) return val;
  }
  return null;
}

/**
 * Applies sorting and item/period limiting to chart rows without mutating source data.
 * For time-series charts in chronological ("default") order, numeric limits keep the latest N periods.
 */
export function transformChartData(
  chart: Pick<BpsChartSeries, "data" | "seriesKeys"> & { xAxisKey?: string },
  options: TransformChartOptions,
): Array<Record<string, string | number | null>> {
  const source = Array.isArray(chart.data) ? chart.data : [];
  if (source.length === 0) return [];

  const keys =
    options.activeSeriesKeys.length > 0
      ? options.activeSeriesKeys
      : chart.seriesKeys.map((s) => s.key);

  let rows = [...source];

  if (options.isTimeSeries && options.sortOrder === "default" && rows.length > 1) {
    const xKey = chart.xAxisKey ?? ("period" in (rows[0] ?? {}) ? "period" : "label");
    const keyed = rows.map((row, idx) => ({
      row,
      idx,
      order: chronologicalPeriodOrder(String(row[xKey] ?? "")),
    }));
    const validCount = keyed.filter((k) => k.order !== null).length;
    if (validCount / keyed.length >= 0.6) {
      rows = keyed
        .sort((a, b) => {
          if (a.order !== null && b.order !== null && a.order !== b.order) {
            return a.order - b.order;
          }
          return a.idx - b.idx;
        })
        .map((k) => k.row);
    }
  }

  if (options.sortOrder !== "default" && keys.length > 0) {
    const dir = options.sortOrder === "desc" ? -1 : 1;
    rows = rows
      .map((row, idx) => ({ row, idx, val: scoreRowForSort(row, keys) }))
      .sort((a, b) => {
        if (a.val === null && b.val === null) return a.idx - b.idx;
        if (a.val === null) return 1;
        if (b.val === null) return -1;
        if (a.val !== b.val) return (a.val - b.val) * dir;
        return a.idx - b.idx;
      })
      .map((entry) => entry.row);
  }

  if (options.limit !== "all" && rows.length > options.limit) {
    if (options.isTimeSeries && options.sortOrder === "default") {
      rows = rows.slice(-options.limit);
    } else {
      rows = rows.slice(0, options.limit);
    }
  }

  return rows;
}

/** Formats axis and data-label numbers concisely in Indonesian locale. */
export function formatAxisTickValue(val: number | string): string {
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) return String(val);

  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) {
    return `${(num / 1_000_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} M`;
  }
  if (abs >= 1_000_000) {
    return `${(num / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
  }
  if (abs >= 10_000) {
    return `${(num / 1_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} rb`;
  }
  return num.toLocaleString("id-ID", { maximumFractionDigits: 2 });
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  let text = String(value);
  // Protect spreadsheets against CWE-1236 formula injection while keeping valid negative numbers
  if (/^[=+@\t\r]/.test(text) || (/^-/.test(text) && !/^-\d+(?:[.,]\d+)?$/.test(text))) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Serializes the currently visible/filtered chart data into an Excel-safe UTF-8 CSV string.
 */
export function formatChartCsv(
  xAxisKey: string,
  rows: Array<Record<string, string | number | null>>,
  visibleSeries: BpsChartSeries["seriesKeys"],
  xHeaderLabel = "Kategori / Periode",
): string {
  const headerLine = [xHeaderLabel, ...visibleSeries.map((s) => s.label)]
    .map(escapeCsvCell)
    .join(",");

  const dataLines = rows.map((row) =>
    [row[xAxisKey] ?? "", ...visibleSeries.map((s) => row[s.key] ?? "")]
      .map(escapeCsvCell)
      .join(","),
  );

  return `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`;
}

export const TIME_SERIES_HEADER_RE =
  /\b(tahun|bulan|periode|triwulan|semester|kuartal|tanggal|waktu|year|month|period|quarter)\b/i;

export const TIME_SERIES_VALUE_RE =
  /^(?:\d{4}(?:[-/]\d{1,2})?|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|aug|sep|okt|oct|nov|des|dec|triwulan\s*[ivx1-4]+|tw\s*[ivx1-4]+|semester\s*(?:ii|i|[12])|q[1-4](?:\s*\d{4})?|s[12](?:\s*\d{4})?)\b/i;

export function isTimeSeriesChart(chart: BpsChartSeries): boolean {
  if (TIME_SERIES_HEADER_RE.test(chart.xAxisKey)) return true;
  if (!chart.data || chart.data.length === 0) return false;
  const labels = chart.data
    .map((d) => String(d[chart.xAxisKey] ?? "").trim())
    .filter(Boolean);
  if (labels.length === 0) return false;
  const matched = labels.filter((lbl) => TIME_SERIES_VALUE_RE.test(lbl)).length;
  return matched / labels.length >= 0.6;
}

function cleanSeriesLabel(header: string, tableTitle: string, fallbackIdx: number): string {
  const cleanedHeader = cleanBpsText(header);
  const cleanedTitle = cleanBpsText(tableTitle);
  if (!cleanedHeader) return `Seri ${fallbackIdx + 1}`;
  if (cleanedTitle && cleanedHeader.toLowerCase().startsWith(cleanedTitle.toLowerCase())) {
    const rest = cleanedHeader.slice(cleanedTitle.length).replace(/^[\s\-–:|]+/, "").trim();
    if (/^\(\d+\)$/.test(rest)) return `Seri ${fallbackIdx + 1}`;
    if (rest) return rest;
    return `Seri ${fallbackIdx + 1}`;
  }
  return cleanedHeader;
}

/**
 * Derives Recharts-compatible series from numeric table columns when the API
 * payload does not already include explicit `charts` entries.
 */
export function deriveChartsFromTables(tables: BpsTableResult[]): BpsChartSeries[] {
  const derived: BpsChartSeries[] = [];

  for (const table of tables) {
    if (table.headers.length < 2 || table.rows.length < 2) continue;

    const colStats = table.headers.map((header, idx) => {
      let nonEmpty = 0;
      let numeric = 0;
      for (const row of table.rows) {
        const val = row[idx];
        if (val === null || val === undefined || String(val).trim() === "") continue;
        nonEmpty += 1;
        if (parseBpsNumericValue(val) !== null) numeric += 1;
      }
      return {
        idx,
        header,
        isNumeric: nonEmpty > 0 && numeric / nonEmpty >= 0.6,
      };
    });

    const labelCol = colStats.find((c) => !c.isNumeric) ?? colStats[0];
    const numericCols = colStats.filter((c) => c.idx !== labelCol.idx && c.isNumeric).slice(0, 4);

    if (numericCols.length === 0) continue;

    const headerLabelCandidates = new Set(["bulan", "tahun", "periode", "wilayah", "provinsi", "kabupaten/kota"]);
    let extractedSubHeaders: string[] | null = null;

    const dataPoints: Record<string, string | number | null>[] = [];
    for (let rowIdx = 0; rowIdx < Math.min(table.rows.length, 50); rowIdx += 1) {
      const row = table.rows[rowIdx];
      const rawLabel = cleanBpsText(String(row[labelCol.idx] ?? "")).trim();
      const lowerLabel = rawLabel.toLowerCase();
      if (!rawLabel || lowerLabel.startsWith("sumber") || lowerLabel.startsWith("catatan") || /^sejak\s/i.test(rawLabel)) {
        continue;
      }

      const nums = numericCols.map((col) => parseBpsNumericValue(row[col.idx]));
      const hasAnyNum = nums.some((n) => n !== null);
      if (!hasAnyNum) continue;

      if (
        rowIdx === 0 &&
        headerLabelCandidates.has(lowerLabel) &&
        nums.every((n) => n === null || (Number.isInteger(n) && n >= 1980 && n <= 2040))
      ) {
        extractedSubHeaders = numericCols.map((col, idx) => {
          const val = row[col.idx];
          return val !== null && val !== undefined && String(val).trim() !== ""
            ? String(val).trim()
            : `Seri ${idx + 1}`;
        });
        continue;
      }

      const point: Record<string, string | number | null> = {
        label: rawLabel.slice(0, 26),
      };
      nums.forEach((val, sIdx) => {
        point[`series_${sIdx}`] = val;
      });
      dataPoints.push(point);
    }

    if (dataPoints.length < 2) continue;

    const isTimeSeries =
      TIME_SERIES_HEADER_RE.test(labelCol.header) ||
      dataPoints.filter((d) => TIME_SERIES_VALUE_RE.test(String(d.label ?? ""))).length /
        dataPoints.length >=
        0.6;

    derived.push({
      id: `derived-${table.id}`,
      title: cleanBpsText(table.title),
      subtitle: "Visualisasi dari kolom numerik tabel BPS",
      unit: table.unit,
      xAxisKey: "label",
      chartType: isTimeSeries ? "line" : "bar",
      seriesKeys: numericCols.map((col, sIdx) => ({
        key: `series_${sIdx}`,
        label: extractedSubHeaders?.[sIdx] ?? cleanSeriesLabel(col.header, table.title, sIdx),
        color: BPS_SERIES_VARS[sIdx % BPS_SERIES_VARS.length],
      })),
      data: dataPoints,
    });
  }

  return derived;
}
