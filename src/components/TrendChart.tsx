"use client";

import { useEffect, useMemo, useState } from "react";
import { BarChart3, LineChart as LineChartIcon } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BpsChartSeries, BpsTableResult } from "@/lib/bps/types";
import { parseNumericValue } from "./DataTableView";

interface TrendChartProps {
  charts: BpsChartSeries[];
  tables?: BpsTableResult[];
}

const BPS_SERIES_VARS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
];

function stripHtmlTags(text: string): string {
  return text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function cleanSeriesLabel(header: string, tableTitle: string, fallbackIdx: number): string {
  const cleanedHeader = stripHtmlTags(header);
  const cleanedTitle = stripHtmlTags(tableTitle);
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

    // Identify label column (first non-numeric column) and numeric columns
    const colStats = table.headers.map((header, idx) => {
      let nonEmpty = 0;
      let numeric = 0;
      for (const row of table.rows) {
        const val = row[idx];
        if (val === null || val === undefined || String(val).trim() === "") continue;
        nonEmpty += 1;
        if (parseNumericValue(val) !== null) numeric += 1;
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
    for (let rowIdx = 0; rowIdx < Math.min(table.rows.length, 32); rowIdx += 1) {
      const row = table.rows[rowIdx];
      const rawLabel = stripHtmlTags(String(row[labelCol.idx] ?? "")).trim();
      const lowerLabel = rawLabel.toLowerCase();
      if (!rawLabel || lowerLabel.startsWith("sumber") || lowerLabel.startsWith("catatan") || /^sejak\s/i.test(rawLabel)) {
        continue;
      }

      const nums = numericCols.map((col) => parseNumericValue(row[col.idx]));
      const hasAnyNum = nums.some((n) => n !== null);
      if (!hasAnyNum) continue;

      // Detect sub-header rows inside BPS static tables (e.g., "Bulan | 2024 | 2025 | 2026")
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
        label: rawLabel.slice(0, 22),
      };
      nums.forEach((val, sIdx) => {
        point[`series_${sIdx}`] = val;
      });
      dataPoints.push(point);
    }

    if (dataPoints.length < 2) continue;

    derived.push({
      id: `derived-${table.id}`,
      title: stripHtmlTags(table.title),
      subtitle: "Visualisasi dari kolom numerik tabel resmi BPS",
      unit: table.unit,
      xAxisKey: "label",
      chartType: dataPoints.length <= 8 ? "bar" : "line",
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

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number | string | null;
  color?: string;
}

function ChartTooltip({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string | number;
  unit?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs shadow-md">
      <p className="mb-1.5 font-semibold text-[var(--text-primary)]">{String(label ?? "")}</p>
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: entry.color || "var(--chart-1)" }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
              {entry.value !== null && entry.value !== undefined ? entry.value : "-"}
              {unit ? ` ${unit}` : ""}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TrendChart({ charts, tables = [] }: TrendChartProps) {
  const { effectiveCharts } = useMemo(() => {
    if (charts.length > 0) {
      return { effectiveCharts: charts };
    }
    return { effectiveCharts: deriveChartsFromTables(tables) };
  }, [charts, tables]);

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [chartType, setChartType] = useState<"line" | "bar">("line");

  useEffect(() => {
    setSelectedIndex(0);
  }, [effectiveCharts]);

  const activeChart = effectiveCharts[selectedIndex] ?? effectiveCharts[0];

  useEffect(() => {
    if (activeChart?.chartType === "bar") {
      setChartType("bar");
    } else if (activeChart?.chartType === "line" || activeChart?.chartType === "area") {
      setChartType("line");
    }
  }, [activeChart]);

  if (!activeChart || activeChart.data.length === 0 || activeChart.seriesKeys.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[16px] bg-[var(--bg-surface)] px-6 py-14 text-center shadow-[var(--surface-shadow)]">
        <BarChart3 className="mb-3 h-9 w-9 text-[var(--text-secondary)] opacity-60" aria-hidden="true" />
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Belum ada grafik tren yang tersedia
        </p>
        <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
          Grafik dibuat ketika hasil pencarian mengandung data deret waktu atau tabel numerik
          multiperiode dari BPS.
        </p>
      </div>
    );
  }

  const manyPoints = activeChart.data.length > 8;

  return (
    <div className="space-y-3.5">
      {effectiveCharts.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {effectiveCharts.map((c, idx) => (
            <button
              key={`${c.id}-${idx}`}
              type="button"
              onClick={() => setSelectedIndex(idx)}
              className={`inline-flex min-h-[44px] max-w-[260px] items-center truncate rounded-[10px] px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                idx === selectedIndex
                  ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                  : "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--surface-shadow)] hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <span className="truncate">{c.title}</span>
            </button>
          ))}
        </div>
      )}

      <div className="rounded-[16px] bg-[var(--bg-surface)] p-4 sm:p-5 shadow-[var(--surface-shadow)]">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
              {stripHtmlTags(activeChart.title)}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {activeChart.subtitle && (
                <p className="text-xs text-[var(--text-secondary)]">{activeChart.subtitle}</p>
              )}
              {activeChart.unit && (
                <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#5dab2c]" aria-hidden="true" />
                  Satuan: {activeChart.unit}
                </span>
              )}
            </div>
          </div>

          <div
            role="group"
            aria-label="Pilih tipe grafik"
            className="inline-flex rounded-[12px] bg-[var(--bg-elevated)] p-1"
          >
            <button
              type="button"
              onClick={() => setChartType("line")}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                chartType === "line"
                  ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                  : "text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
              }`}
            >
              <LineChartIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Garis
            </button>
            <button
              type="button"
              onClick={() => setChartType("bar")}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                chartType === "bar"
                  ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                  : "text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              Batang
            </button>
          </div>
        </div>

        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === "line" ? (
              <LineChart
                data={activeChart.data}
                margin={{ top: 10, right: 16, left: 4, bottom: manyPoints ? 28 : 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                <XAxis
                  dataKey={activeChart.xAxisKey}
                  tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                  angle={manyPoints ? -25 : 0}
                  textAnchor={manyPoints ? "end" : "middle"}
                  height={manyPoints ? 58 : 30}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                  width={56}
                />
                <Tooltip content={<ChartTooltip unit={activeChart.unit} />} />
                <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "16px", color: "var(--text-primary)" }} />
                {activeChart.seriesKeys.map((series, idx) => (
                  <Line
                    key={series.key}
                    type="monotone"
                    dataKey={series.key}
                    name={series.label}
                    stroke={BPS_SERIES_VARS[idx % BPS_SERIES_VARS.length]}
                    strokeWidth={2.5}
                    dot={{ r: 3.5 }}
                    activeDot={{ r: 5.5 }}
                    connectNulls
                  />
                ))}
              </LineChart>
            ) : (
              <BarChart
                data={activeChart.data}
                margin={{ top: 10, right: 16, left: 4, bottom: manyPoints ? 28 : 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                <XAxis
                  dataKey={activeChart.xAxisKey}
                  tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                  angle={manyPoints ? -25 : 0}
                  textAnchor={manyPoints ? "end" : "middle"}
                  height={manyPoints ? 58 : 30}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                  width={56}
                />
                <Tooltip content={<ChartTooltip unit={activeChart.unit} />} />
                <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "16px", color: "var(--text-primary)" }} />
                {activeChart.seriesKeys.map((series, idx) => (
                  <Bar
                    key={series.key}
                    dataKey={series.key}
                    name={series.label}
                    fill={BPS_SERIES_VARS[idx % BPS_SERIES_VARS.length]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={48}
                  />
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
