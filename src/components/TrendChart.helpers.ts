import type { BpsChartSeries } from "@/lib/bps/types";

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
  chart: Pick<BpsChartSeries, "data" | "seriesKeys">,
  options: TransformChartOptions,
): Array<Record<string, string | number | null>> {
  const source = Array.isArray(chart.data) ? chart.data : [];
  if (source.length === 0) return [];

  const keys =
    options.activeSeriesKeys.length > 0
      ? options.activeSeriesKeys
      : chart.seriesKeys.map((s) => s.key);

  let rows = [...source];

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
