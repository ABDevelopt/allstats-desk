"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, ChevronDown, Download, LineChart as LineChartIcon } from "lucide-react";
import { toast } from "sonner";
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

const TIME_SERIES_HEADER_RE =
  /\b(tahun|bulan|periode|triwulan|semester|kuartal|tanggal|waktu|year|month|period|quarter)\b/i;

const TIME_SERIES_VALUE_RE =
  /^(?:\d{4}(?:[-/]\d{1,2})?|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|jan|feb|mar|apr|jun|jul|agu|aug|sep|okt|oct|nov|des|dec|triwulan\s*[ivx1-4]+|tw\s*[ivx1-4]+|semester\s*[12]|q[1-4](?:\s*\d{4})?|s[12](?:\s*\d{4})?)\b/i;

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

    const isTimeSeries =
      TIME_SERIES_HEADER_RE.test(labelCol.header) ||
      dataPoints.filter((d) => TIME_SERIES_VALUE_RE.test(String(d.label ?? ""))).length /
        dataPoints.length >=
        0.6;

    derived.push({
      id: `derived-${table.id}`,
      title: stripHtmlTags(table.title),
      subtitle: "Visualisasi dari kolom numerik tabel resmi BPS",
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
            <span className="font-semibold tabular-nums text-[var(--text-primary)]">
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
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setDownloadMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    setSelectedIndex(0);
  }, [effectiveCharts]);

  const activeChart = effectiveCharts[selectedIndex] ?? effectiveCharts[0];
  const isTimeSeries = useMemo(
    () => (activeChart ? isTimeSeriesChart(activeChart) : false),
    [activeChart],
  );

  useEffect(() => {
    if (!isTimeSeries) {
      setChartType("bar");
    } else if (activeChart?.chartType === "bar") {
      setChartType("bar");
    } else {
      setChartType("line");
    }
  }, [activeChart, isTimeSeries]);

  if (!activeChart || activeChart.data.length === 0 || activeChart.seriesKeys.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[16px] bg-[var(--bg-surface)] px-7 py-16 text-center shadow-[var(--surface-shadow)]">
        <BarChart3 className="mb-3.5 h-9 w-9 text-[var(--text-secondary)] opacity-60" aria-hidden="true" />
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Belum ada grafik tren yang tersedia
        </p>
        <p className="mt-1.5 max-w-md text-xs text-[var(--text-secondary)]">
          Grafik dibuat ketika hasil pencarian mengandung data deret waktu atau tabel numerik
          multiperiode dari BPS.
        </p>
      </div>
    );
  }

  const manyPoints = activeChart.data.length > 8;

  const buildResolvedSvg = (): { svgString: string; width: number; height: number; bgColor: string } | null => {
    const container = chartContainerRef.current;
    if (!container) return null;

    // Pick the largest <svg> inside the chart container (never a tiny legend icon)
    const allSvgs = Array.from(container.querySelectorAll("svg"));
    let svgEl: SVGSVGElement | null = null;
    let bestArea = 0;
    for (const candidate of allSvgs) {
      const r = candidate.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        svgEl = candidate;
      }
    }
    if (!svgEl) return null;

    const rect = svgEl.getBoundingClientRect();
    const chartWidth = Math.max(Math.round(rect.width), 640);
    const chartHeight = Math.max(Math.round(rect.height), 320);

    const rootStyles = getComputedStyle(document.documentElement);
    const resolveCssVar = (val: string): string => {
      return val.replace(/var\((--[^)]+)\)/g, (_, v) => {
        const resolved = rootStyles.getPropertyValue(v).trim();
        return resolved || "#003c80";
      });
    };

    const bgColor = resolveCssVar("var(--bg-surface)") || "#ffffff";
    const textPrimary = resolveCssVar("var(--text-primary)") || "#0f172a";
    const textSecondary = resolveCssVar("var(--text-secondary)") || "#475569";

    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("width", String(chartWidth));
    clone.setAttribute("height", String(chartHeight));

    // Resolve CSS variables on all cloned SVG nodes
    const allNodes = [clone, ...Array.from(clone.querySelectorAll("*"))];
    for (const node of allNodes) {
      for (const attr of ["stroke", "fill", "color", "stop-color"]) {
        const val = node.getAttribute(attr);
        if (val && val.includes("var(")) {
          node.setAttribute(attr, resolveCssVar(val));
        }
      }
      if (node instanceof SVGElement) {
        const inlineStyle = node.getAttribute("style");
        if (inlineStyle && inlineStyle.includes("var(")) {
          node.setAttribute("style", resolveCssVar(inlineStyle));
        }
      }
    }

    const padLeft = 48;
    const padRight = 24;
    const headerHeight = 56;
    const legendRows = Math.max(1, Math.ceil(activeChart.seriesKeys.length / 3));
    const legendHeight = activeChart.seriesKeys.length > 0 ? legendRows * 22 + 20 : 16;
    const totalWidth = chartWidth + padLeft + padRight;
    const totalHeight = headerHeight + chartHeight + legendHeight;

    const ns = "http://www.w3.org/2000/svg";
    const wrapper = document.createElementNS(ns, "svg");
    wrapper.setAttribute("xmlns", ns);
    wrapper.setAttribute("width", String(totalWidth));
    wrapper.setAttribute("height", String(totalHeight));
    wrapper.setAttribute("viewBox", `0 0 ${totalWidth} ${totalHeight}`);
    wrapper.setAttribute("style", "font-family: Inter, system-ui, -apple-system, sans-serif;");

    const bgRect = document.createElementNS(ns, "rect");
    bgRect.setAttribute("width", String(totalWidth));
    bgRect.setAttribute("height", String(totalHeight));
    bgRect.setAttribute("fill", bgColor);
    wrapper.appendChild(bgRect);

    // Chart Title
    const titleText = document.createElementNS(ns, "text");
    titleText.setAttribute("x", String(padLeft));
    titleText.setAttribute("y", "28");
    titleText.setAttribute("fill", textPrimary);
    titleText.setAttribute("font-size", "15");
    titleText.setAttribute("font-weight", "700");
    titleText.textContent = stripHtmlTags(activeChart.title).slice(0, 95);
    wrapper.appendChild(titleText);

    if (activeChart.unit) {
      const unitText = document.createElementNS(ns, "text");
      unitText.setAttribute("x", String(padLeft));
      unitText.setAttribute("y", "46");
      unitText.setAttribute("fill", textSecondary);
      unitText.setAttribute("font-size", "12");
      unitText.textContent = `Satuan: ${activeChart.unit}`;
      wrapper.appendChild(unitText);
    }

    // Group containing cloned Recharts SVG content
    const chartGroup = document.createElementNS(ns, "g");
    chartGroup.setAttribute("transform", `translate(${padLeft}, ${headerHeight})`);
    while (clone.firstChild) {
      chartGroup.appendChild(clone.firstChild);
    }
    wrapper.appendChild(chartGroup);

    // Render crisp legend below chart
    const colWidth = Math.floor(chartWidth / Math.min(3, Math.max(1, activeChart.seriesKeys.length)));
    activeChart.seriesKeys.forEach((series, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const lx = padLeft + col * colWidth;
      const ly = headerHeight + chartHeight + 16 + row * 22;
      const color = resolveCssVar(series.color || BPS_SERIES_VARS[idx % BPS_SERIES_VARS.length]);

      const dot = document.createElementNS(ns, "rect");
      dot.setAttribute("x", String(lx));
      dot.setAttribute("y", String(ly - 9));
      dot.setAttribute("width", "10");
      dot.setAttribute("height", "10");
      dot.setAttribute("rx", "2");
      dot.setAttribute("fill", color);
      wrapper.appendChild(dot);

      const label = document.createElementNS(ns, "text");
      label.setAttribute("x", String(lx + 16));
      label.setAttribute("y", String(ly));
      label.setAttribute("fill", textSecondary);
      label.setAttribute("font-size", "12");
      label.textContent = series.label.slice(0, 36);
      wrapper.appendChild(label);
    });

    const svgString = new XMLSerializer().serializeToString(wrapper);
    return { svgString, width: totalWidth, height: totalHeight, bgColor };
  };

  const getChartFilename = (ext: "png" | "svg") => {
    const slug = stripHtmlTags(activeChart.title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    return `${slug || "grafik-bps"}.${ext}`;
  };

  const handleDownloadSvg = () => {
    setDownloadMenuOpen(false);
    const resolved = buildResolvedSvg();
    if (!resolved) {
      toast.error("Grafik belum siap diunduh.");
      return;
    }
    const blob = new Blob([resolved.svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = getChartFilename("svg");
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Grafik SVG berhasil diunduh.");
  };

  const handleDownloadPng = () => {
    setDownloadMenuOpen(false);
    const resolved = buildResolvedSvg();
    if (!resolved) {
      toast.error("Grafik belum siap diunduh.");
      return;
    }
    const svgBlob = new Blob([resolved.svgString], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = resolved.width * scale;
      canvas.height = resolved.height * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(svgUrl);
        toast.error("Gagal membuat kanvas gambar PNG.");
        return;
      }
      ctx.fillStyle = resolved.bgColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, resolved.width, resolved.height);
      URL.revokeObjectURL(svgUrl);

      canvas.toBlob((pngBlob) => {
        if (!pngBlob) {
          toast.error("Gagal mengekspor gambar PNG.");
          return;
        }
        const pngUrl = URL.createObjectURL(pngBlob);
        const a = document.createElement("a");
        a.href = pngUrl;
        a.download = getChartFilename("png");
        a.click();
        URL.revokeObjectURL(pngUrl);
        toast.success("Grafik PNG berhasil diunduh.");
      }, "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(svgUrl);
      toast.error("Gagal merender grafik ke PNG.");
    };
    img.src = svgUrl;
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {effectiveCharts.length > 1 && (
        <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-0.5 sm:flex-wrap sm:gap-2.5 sm:overflow-visible sm:pb-0">
          {effectiveCharts.map((c, idx) => (
            <button
              key={`${c.id}-${idx}`}
              type="button"
              onClick={() => setSelectedIndex(idx)}
              className={`inline-flex min-h-[44px] max-w-[240px] shrink-0 items-center truncate rounded-[10px] px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] sm:max-w-[260px] sm:px-4 ${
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

      <div className="rounded-[16px] bg-[var(--bg-surface)] p-3.5 shadow-[var(--surface-shadow)] sm:p-7">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 sm:mb-6 sm:gap-4">
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
              {stripHtmlTags(activeChart.title)}
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              {activeChart.subtitle && (
                <p className="text-xs text-[var(--text-secondary)]">{activeChart.subtitle}</p>
              )}
              {activeChart.unit && (
                <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 text-[13.5px] font-medium text-[var(--text-primary)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#5dab2c]" aria-hidden="true" />
                  Satuan: {activeChart.unit}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isTimeSeries && (
              <div
                role="group"
                aria-label="Pilih tipe grafik"
                className="inline-flex gap-1 rounded-[12px] bg-[var(--bg-elevated)] p-1.5"
              >
                <button
                  type="button"
                  onClick={() => setChartType("line")}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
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
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                    chartType === "bar"
                      ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Batang
                </button>
              </div>
            )}

            <div className="relative" ref={downloadMenuRef}>
              <button
                type="button"
                onClick={() => setDownloadMenuOpen((prev) => !prev)}
                aria-expanded={downloadMenuOpen}
                aria-haspopup="menu"
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
              >
                <Download className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                <span>Unduh</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
              </button>
              {downloadMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 z-20 mt-1.5 w-36 overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleDownloadPng}
                    className="flex min-h-[40px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                  >
                    Gambar PNG
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleDownloadSvg}
                    className="flex min-h-[40px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                  >
                    Vektor SVG
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div ref={chartContainerRef} className="h-[290px] w-full sm:h-[360px]">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === "line" ? (
              <LineChart
                data={activeChart.data}
                margin={{ top: 10, right: 10, left: 0, bottom: manyPoints ? 28 : 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                <XAxis
                  dataKey={activeChart.xAxisKey}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  angle={manyPoints ? -25 : 0}
                  textAnchor={manyPoints ? "end" : "middle"}
                  height={manyPoints ? 56 : 30}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  width={54}
                />
                <Tooltip content={<ChartTooltip unit={activeChart.unit} />} />
                <Legend wrapperStyle={{ fontSize: "13px", fontFamily: "var(--font-sans)", paddingTop: "14px", color: "var(--text-primary)" }} />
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
                margin={{ top: 10, right: 10, left: 0, bottom: manyPoints ? 28 : 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                <XAxis
                  dataKey={activeChart.xAxisKey}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  angle={manyPoints ? -25 : 0}
                  textAnchor={manyPoints ? "end" : "middle"}
                  height={manyPoints ? 56 : 30}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  width={54}
                />
                <Tooltip content={<ChartTooltip unit={activeChart.unit} />} />
                <Legend wrapperStyle={{ fontSize: "13px", fontFamily: "var(--font-sans)", paddingTop: "14px", color: "var(--text-primary)" }} />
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
