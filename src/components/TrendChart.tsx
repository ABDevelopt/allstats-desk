"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaChart as AreaChartIcon,
  BarChart3,
  BarChartHorizontal,
  ChevronDown,
  Download,
  Layers,
  LineChart as LineChartIcon,
  Map as MapIcon,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BpsChartSeries, BpsTableResult } from "@/lib/bps/types";
import {
  BTN_NEUTRAL,
  CHIP,
  CHIP_OFF,
  CHIP_ON,
  FLOATING,
  FOCUS,
  PANEL,
} from "@/lib/ui/styles";
import { parseNumericValue } from "./DataTableView";
import {
  extractProvinceMapData,
  extractProvinceMapDataFromTable,
  extractProvinceMapOptionsFromTable,
  getChoroplethPalette,
  IndonesiaChoroplethMap,
} from "./IndonesiaChoroplethMap";
import {
  BPS_SERIES_VARS,
  formatAxisTickValue,
  formatChartCsv,
  getChartSeriesColorVar,
  transformChartData,
  type ChartLimitOption,
  type ChartSortOrder,
  type ChartViewType,
  type ChartYScaleMode,
} from "./TrendChart.helpers";

interface TrendChartProps {
  charts: BpsChartSeries[];
  tables?: BpsTableResult[];
}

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
    for (let rowIdx = 0; rowIdx < Math.min(table.rows.length, 50); rowIdx += 1) {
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
      title: stripHtmlTags(table.title),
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
              {entry.value !== null && entry.value !== undefined
                ? typeof entry.value === "number"
                  ? entry.value.toLocaleString("id-ID", { maximumFractionDigits: 4 })
                  : entry.value
                : "-"}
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
  const [chartType, setChartType] = useState<ChartViewType>("line");
  const [sortOrder, setSortOrder] = useState<ChartSortOrder>("default");
  const [limitOption, setLimitOption] = useState<ChartLimitOption>("all");
  const [yScaleMode, setYScaleMode] = useState<ChartYScaleMode>("auto");
  const [stacked, setStacked] = useState(false);
  const [showValues, setShowValues] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [hiddenSeries, setHiddenSeries] = useState<Set<string>>(() => new Set());
  const [mapPeriodChoice, setMapPeriodChoice] = useState("");

  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(target)) {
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

  // Reset per-chart control state when switching between charts
  useEffect(() => {
    if (!activeChart) return;
    if (!isTimeSeries) {
      setChartType(activeChart.data.length > 10 ? "horizontal" : "bar");
    } else if (activeChart.chartType === "bar") {
      setChartType("bar");
    } else {
      setChartType("line");
    }
    setSortOrder("default");
    setLimitOption("all");
    setYScaleMode("auto");
    setStacked(false);
    setShowValues(false);
    setShowGrid(true);
    setHiddenSeries(new Set());
    setMapPeriodChoice("");
  }, [activeChart, isTimeSeries]);

  const visibleSeries = useMemo(() => {
    if (!activeChart) return [];
    const filtered = activeChart.seriesKeys.filter((s) => !hiddenSeries.has(s.key));
    return filtered.length > 0 ? filtered : activeChart.seriesKeys.slice(0, 1);
  }, [activeChart, hiddenSeries]);

  const displayData = useMemo(() => {
    if (!activeChart) return [];
    return transformChartData(activeChart, {
      activeSeriesKeys: visibleSeries.map((s) => s.key),
      sortOrder,
      limit: limitOption,
      isTimeSeries,
    });
  }, [activeChart, visibleSeries, sortOrder, limitOption, isTimeSeries]);

  const primarySeries = visibleSeries[0] ?? activeChart?.seriesKeys[0];

  const matchingTable = useMemo(() => {
    if (!activeChart || tables.length === 0) return null;
    const rawId = activeChart.id.replace(/^(?:chart|derived)-/, "");
    return tables.find((t) => t.id === rawId) ?? null;
  }, [activeChart, tables]);

  const tableProvinceMeta = useMemo(
    () => (matchingTable ? extractProvinceMapOptionsFromTable(matchingTable) : null),
    [matchingTable],
  );

  const chartSeriesHasProvinces = useMemo(() => {
    if (!activeChart || !primarySeries) return false;
    return extractProvinceMapData(activeChart.data, activeChart.xAxisKey, primarySeries.key).size >= 4;
  }, [activeChart, primarySeries]);

  const mapMode: "chart" | "table" | "none" = chartSeriesHasProvinces
    ? "chart"
    : tableProvinceMeta && matchingTable
      ? "table"
      : "none";

  const mapPeriodOptions = useMemo(() => {
    if (mapMode === "chart" && activeChart) {
      return activeChart.seriesKeys.map((s) => ({ value: s.key, label: s.label }));
    }
    if (mapMode === "table" && tableProvinceMeta) {
      return tableProvinceMeta.periods.map((p) => ({
        value: String(p.colIndex),
        label: p.label,
      }));
    }
    return [];
  }, [mapMode, activeChart, tableProvinceMeta]);

  const selectedMapPeriod = useMemo(() => {
    if (mapPeriodOptions.some((o) => o.value === mapPeriodChoice)) {
      return mapPeriodChoice;
    }
    if (mapMode === "chart") {
      return primarySeries?.key ?? mapPeriodOptions[0]?.value ?? "";
    }
    if (mapMode === "table" && tableProvinceMeta) {
      return String(tableProvinceMeta.defaultColIndex);
    }
    return "";
  }, [mapPeriodOptions, mapPeriodChoice, mapMode, primarySeries, tableProvinceMeta]);

  const provinceMapData = useMemo(() => {
    if (mapMode === "chart" && activeChart && selectedMapPeriod) {
      return extractProvinceMapData(activeChart.data, activeChart.xAxisKey, selectedMapPeriod);
    }
    if (mapMode === "table" && matchingTable && tableProvinceMeta) {
      const colIdx = Number(selectedMapPeriod);
      const validCol = Number.isInteger(colIdx) ? colIdx : tableProvinceMeta.defaultColIndex;
      return extractProvinceMapDataFromTable(matchingTable, tableProvinceMeta.labelColIndex, validCol);
    }
    return new Map();
  }, [mapMode, activeChart, matchingTable, tableProvinceMeta, selectedMapPeriod]);

  const activeMapSeriesLabel =
    mapPeriodOptions.find((o) => o.value === selectedMapPeriod)?.label ??
    primarySeries?.label ??
    activeChart?.title ??
    "";

  const supportsProvinceMap = provinceMapData.size >= 4;

  const hasCustomOptions =
    sortOrder !== "default" ||
    limitOption !== "all" ||
    yScaleMode !== "auto" ||
    stacked ||
    showValues ||
    !showGrid ||
    hiddenSeries.size > 0;

  if (!activeChart || activeChart.data.length === 0 || activeChart.seriesKeys.length === 0) {
    return (
      <div className={`${PANEL} flex flex-col items-center justify-center px-7 py-16 text-center`}>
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

  const toggleSeriesVisibility = (seriesKey: string) => {
    if (activeChart.seriesKeys.length <= 1) return;
    setHiddenSeries((prev) => {
      const next = new Set(prev);
      if (next.has(seriesKey)) {
        next.delete(seriesKey);
      } else if (activeChart.seriesKeys.length - next.size > 1) {
        next.add(seriesKey);
      } else {
        toast.info("Minimal satu seri harus tetap tampil pada grafik.");
      }
      return next;
    });
  };

  const resetChartControls = () => {
    setSortOrder("default");
    setLimitOption("all");
    setYScaleMode("auto");
    setStacked(false);
    setShowValues(false);
    setShowGrid(true);
    setHiddenSeries(new Set());
  };

  const manyPoints = displayData.length > 8;
  const effectiveChartType: ChartViewType =
    chartType === "map" && !supportsProvinceMap ? "bar" : chartType;
  const supportsStacking =
    visibleSeries.length >= 2 &&
    effectiveChartType !== "line" &&
    effectiveChartType !== "map";
  const yAxisDomain: [number | "auto", number | "auto"] =
    yScaleMode === "zero" ? [0, "auto"] : ["auto", "auto"];
  const horizontalHeight =
    effectiveChartType === "horizontal"
      ? Math.min(820, Math.max(300, displayData.length * 26 + 78))
      : undefined;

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
    const isMapExport = effectiveChartType === "map";
    const legendRows = isMapExport ? 1 : Math.max(1, Math.ceil(visibleSeries.length / 3));
    const legendHeight = isMapExport
      ? 44
      : visibleSeries.length > 0
        ? legendRows * 22 + 20
        : 16;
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

    const subtitleParts: string[] = [];
    if (isMapExport && activeMapSeriesLabel) {
      subtitleParts.push(activeMapSeriesLabel);
    }
    if (activeChart.unit) {
      subtitleParts.push(`Satuan: ${activeChart.unit}`);
    }
    if (subtitleParts.length > 0) {
      const unitText = document.createElementNS(ns, "text");
      unitText.setAttribute("x", String(padLeft));
      unitText.setAttribute("y", "46");
      unitText.setAttribute("fill", textSecondary);
      unitText.setAttribute("font-size", "12");
      unitText.textContent = subtitleParts.join(" · ");
      wrapper.appendChild(unitText);
    }

    if (isMapExport) {
      // Preserve map SVG viewBox so scaled tile coordinates never clip on export
      clone.setAttribute("x", String(padLeft));
      clone.setAttribute("y", String(headerHeight));
      clone.setAttribute("width", String(chartWidth));
      clone.setAttribute("height", String(chartHeight));
      clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
      wrapper.appendChild(clone);

      const isDarkNow =
        document.documentElement.classList.contains("dark") ||
        document.documentElement.getAttribute("data-theme") === "dark";
      const mapPalette = getChoroplethPalette(isDarkNow);
      const minAttr = Number(svgEl.getAttribute("data-map-min") ?? 0);
      const maxAttr = Number(svgEl.getAttribute("data-map-max") ?? 0);
      const ly = headerHeight + chartHeight + 18;

      const caption = document.createElementNS(ns, "text");
      caption.setAttribute("x", String(padLeft));
      caption.setAttribute("y", String(ly));
      caption.setAttribute("fill", textSecondary);
      caption.setAttribute("font-size", "11");
      caption.textContent = `Peta 38 Provinsi Indonesia (${provinceMapData.size} terisi)`;
      wrapper.appendChild(caption);

      const swatchW = 22;
      const scaleX = padLeft + chartWidth - (swatchW * 5 + 88);
      const minLabel = document.createElementNS(ns, "text");
      minLabel.setAttribute("x", String(scaleX - 6));
      minLabel.setAttribute("y", String(ly));
      minLabel.setAttribute("text-anchor", "end");
      minLabel.setAttribute("fill", textSecondary);
      minLabel.setAttribute("font-size", "11");
      minLabel.textContent = formatAxisTickValue(minAttr);
      wrapper.appendChild(minLabel);

      mapPalette.fills.forEach((fillHex, idx) => {
        const sw = document.createElementNS(ns, "rect");
        sw.setAttribute("x", String(scaleX + idx * (swatchW + 2)));
        sw.setAttribute("y", String(ly - 10));
        sw.setAttribute("width", String(swatchW));
        sw.setAttribute("height", "12");
        sw.setAttribute("rx", "2");
        sw.setAttribute("fill", fillHex);
        wrapper.appendChild(sw);
      });

      const maxLabel = document.createElementNS(ns, "text");
      maxLabel.setAttribute("x", String(scaleX + 5 * (swatchW + 2) + 4));
      maxLabel.setAttribute("y", String(ly));
      maxLabel.setAttribute("fill", textSecondary);
      maxLabel.setAttribute("font-size", "11");
      maxLabel.textContent = formatAxisTickValue(maxAttr);
      wrapper.appendChild(maxLabel);
    } else {
      // Group containing cloned Recharts SVG content
      const chartGroup = document.createElementNS(ns, "g");
      chartGroup.setAttribute("transform", `translate(${padLeft}, ${headerHeight})`);
      while (clone.firstChild) {
        chartGroup.appendChild(clone.firstChild);
      }
      wrapper.appendChild(chartGroup);

      // Render crisp legend below chart for currently active series
      const colWidth = Math.floor(chartWidth / Math.min(3, Math.max(1, visibleSeries.length)));
      visibleSeries.forEach((series, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const lx = padLeft + col * colWidth;
        const ly = headerHeight + chartHeight + 16 + row * 22;
        const color = resolveCssVar(getSeriesColor(series.key, idx));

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
    }

    const svgString = new XMLSerializer().serializeToString(wrapper);
    return { svgString, width: totalWidth, height: totalHeight, bgColor };
  };

  const getChartFilename = (ext: "png" | "svg" | "csv") => {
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

  const handleDownloadCsv = () => {
    setDownloadMenuOpen(false);
    const csvContent =
      effectiveChartType === "map" && supportsProvinceMap
        ? formatChartCsv(
            "provinsi",
            Array.from(provinceMapData.values())
              .sort((a, b) => a.rank - b.rank)
              .map((d) => ({ provinsi: d.label, nilai: d.value })),
            [{ key: "nilai", label: activeMapSeriesLabel || "Nilai" }],
            "Provinsi",
          )
        : formatChartCsv(
            activeChart.xAxisKey,
            displayData,
            visibleSeries,
            isTimeSeries ? "Periode" : "Kategori",
          );
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = getChartFilename("csv");
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Data grafik CSV berhasil diunduh.");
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

  const chartTypeOptions: Array<{
    id: ChartViewType;
    label: string;
    Icon: typeof LineChartIcon;
  }> = [
    { id: "line", label: "Garis", Icon: LineChartIcon },
    { id: "area", label: "Area", Icon: AreaChartIcon },
    { id: "bar", label: "Batang", Icon: BarChart3 },
    { id: "horizontal", label: "Horizontal", Icon: BarChartHorizontal },
    ...(supportsProvinceMap ? [{ id: "map" as const, label: "Peta", Icon: MapIcon }] : []),
  ];

  const getSeriesColor = (seriesKey: string, fallbackIdx: number) =>
    getChartSeriesColorVar(activeChart.seriesKeys, seriesKey, fallbackIdx);

  const renderInteractiveLegend = () => {
    if (effectiveChartType === "map" || activeChart.seriesKeys.length === 0) return null;
    const canToggle = activeChart.seriesKeys.length > 1;
    return (
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-1 text-xs">
        {activeChart.seriesKeys.map((series, idx) => {
          const isHidden = hiddenSeries.has(series.key);
          const color = getSeriesColor(series.key, idx);
          return (
            <button
              key={series.key}
              type="button"
              disabled={!canToggle}
              onClick={() => toggleSeriesVisibility(series.key)}
              aria-pressed={!isHidden}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-xs transition ${
                canToggle
                  ? `cursor-pointer hover:bg-[var(--bg-elevated)] ${FOCUS}`
                  : "cursor-default"
              } ${isHidden ? "line-through opacity-45" : "text-[var(--text-primary)]"}`}
            >
              <span
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]"
                style={{ backgroundColor: color }}
                aria-hidden="true"
              />
              <span>{series.label}</span>
            </button>
          );
        })}
      </div>
    );
  };

  const showInlineValueLabels = showValues && displayData.length <= 20;

  return (
    <div className="space-y-4 sm:space-y-5">
      {effectiveCharts.length > 1 && (
        <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-0.5 sm:flex-wrap sm:gap-2.5 sm:overflow-visible sm:pb-0">
          {effectiveCharts.map((c, idx) => (
            <button
              key={`${c.id}-${idx}`}
              type="button"
              onClick={() => setSelectedIndex(idx)}
              className={`${CHIP} max-w-[240px] sm:max-w-[260px] ${
                idx === selectedIndex ? CHIP_ON : CHIP_OFF
              }`}
            >
              <span className="truncate">{c.title}</span>
            </button>
          ))}
        </div>
      )}

      <div className={`${PANEL} p-4 sm:p-6`}>
        {/* Baris 1: Judul & Satuan */}
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
            {stripHtmlTags(activeChart.title)}
          </h3>
          {(activeChart.subtitle || activeChart.unit) && (
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              {activeChart.subtitle && (
                <p className="text-xs text-[var(--text-secondary)]">{activeChart.subtitle}</p>
              )}
              {activeChart.unit && (
                <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]">
                  Satuan: {activeChart.unit}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Baris 2: Toolbar Kontrol Terpisah (bebas overlap di mobile & desktop sempit) */}
        <div className="mt-4 mb-5 flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] pb-4">
          <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0">
            <div
              role="group"
              aria-label="Pilih tipe grafik"
              className="inline-flex gap-1 rounded-[12px] bg-[var(--bg-elevated)] p-1"
            >
              {chartTypeOptions.map(({ id, label, Icon }) => {
                const active = effectiveChartType === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setChartType(id)}
                    aria-pressed={active}
                    className={`${CHIP} px-3 ${active ? CHIP_ON : "text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"}`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {supportsStacking && (
              <button
                type="button"
                onClick={() => setStacked((prev) => !prev)}
                aria-pressed={stacked}
                className={`${CHIP} ${stacked ? CHIP_ON : CHIP_OFF}`}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tumpuk</span>
              </button>
            )}
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {/* Tombol panel pengaturan in-flow (bebas terpotong tepi pane atau panel chat) */}
            <button
              type="button"
              onClick={() => {
                setDownloadMenuOpen(false);
                setSettingsMenuOpen((prev) => !prev);
              }}
              aria-expanded={settingsMenuOpen}
              aria-controls="chart-settings-panel"
              className={BTN_NEUTRAL}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
              <span>Atur</span>
              {hasCustomOptions && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#e27303]"
                  aria-label="Pengaturan aktif"
                />
              )}
            </button>

            {/* Menu Unduh Terpadu */}
            <div className="relative" ref={downloadMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setDownloadMenuOpen((prev) => !prev);
                }}
                aria-expanded={downloadMenuOpen}
                aria-haspopup="menu"
                className={BTN_NEUTRAL}
              >
                <Download className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                <span>Unduh</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
              </button>
              {downloadMenuOpen && (
                <div
                  role="menu"
                  className={`${FLOATING} absolute right-0 z-30 mt-1.5 w-40 overflow-hidden p-1`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleDownloadPng}
                    className={`flex min-h-[44px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] ${FOCUS}`}
                  >
                    Gambar PNG
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleDownloadSvg}
                    className={`flex min-h-[44px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] ${FOCUS}`}
                  >
                    Vektor SVG
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleDownloadCsv}
                    className={`flex min-h-[44px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] ${FOCUS}`}
                  >
                    Data CSV
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {settingsMenuOpen && (
          <section
            id="chart-settings-panel"
            aria-label="Pengaturan tampilan grafik"
            className="mb-5 space-y-3.5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5 sm:p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Kontrol Grafik
              </span>
              {hasCustomOptions && (
                <button
                  type="button"
                  onClick={resetChartControls}
                  className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-[8px] px-2.5 text-xs font-medium text-[#003c80] hover:bg-[var(--bg-elevated)] dark:text-sky-300 ${FOCUS}`}
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <p className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  Urutan Data
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "default", label: "Asli" },
                      { id: "desc", label: "Tertinggi" },
                      { id: "asc", label: "Terendah" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSortOrder(opt.id)}
                      aria-pressed={sortOrder === opt.id}
                      className={`min-h-[44px] cursor-pointer rounded-[8px] px-2 text-xs font-medium transition ${FOCUS} ${
                        sortOrder === opt.id ? CHIP_ON : CHIP_OFF
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  Jumlah Data Tampil
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "all", label: "Semua" },
                      {
                        id: 5,
                        label: isTimeSeries && sortOrder === "default" ? "5 Terbaru" : "Top 5",
                      },
                      {
                        id: 10,
                        label: isTimeSeries && sortOrder === "default" ? "10 Terbaru" : "Top 10",
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={String(opt.id)}
                      type="button"
                      onClick={() => setLimitOption(opt.id)}
                      aria-pressed={limitOption === opt.id}
                      className={`min-h-[44px] cursor-pointer rounded-[8px] px-2 text-xs font-medium transition ${FOCUS} ${
                        limitOption === opt.id ? CHIP_ON : CHIP_OFF
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  Skala Nilai Sumbu
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: "auto", label: "Otomatis" },
                      { id: "zero", label: "Mulai dari 0" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setYScaleMode(opt.id)}
                      aria-pressed={yScaleMode === opt.id}
                      className={`min-h-[44px] cursor-pointer rounded-[8px] px-2 text-xs font-medium transition ${FOCUS} ${
                        yScaleMode === opt.id ? CHIP_ON : CHIP_OFF
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-[var(--border-subtle)] pt-2">
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-xs text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={showValues}
                  onChange={(e) => setShowValues(e.target.checked)}
                  className="h-4 w-4 accent-[#003c80]"
                />
                <span>Tampilkan angka nilai</span>
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-xs text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(e) => setShowGrid(e.target.checked)}
                  className="h-4 w-4 accent-[#003c80]"
                />
                <span>Garis kisi bantu</span>
              </label>
            </div>
          </section>
        )}

        <div
          ref={chartContainerRef}
          className={
            effectiveChartType === "map"
              ? "w-full"
              : horizontalHeight
                ? "w-full"
                : "h-[290px] w-full sm:h-[360px]"
          }
          style={
            effectiveChartType !== "map" && horizontalHeight
              ? { height: `${horizontalHeight}px` }
              : undefined
          }
        >
          {effectiveChartType === "map" && supportsProvinceMap ? (
            <IndonesiaChoroplethMap
              dataByCode={provinceMapData}
              seriesLabel={activeMapSeriesLabel}
              unit={activeChart.unit}
              periodOptions={mapPeriodOptions}
              selectedPeriod={selectedMapPeriod}
              onSelectPeriod={setMapPeriodChoice}
            />
          ) : (
          <ResponsiveContainer width="100%" height="100%" debounce={120}>
            {effectiveChartType === "line" ? (
              <LineChart
                data={displayData}
                margin={{ top: showInlineValueLabels ? 20 : 10, right: 14, left: 0, bottom: manyPoints ? 28 : 8 }}
              >
                {showGrid && (
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                )}
                <XAxis
                  dataKey={activeChart.xAxisKey}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  angle={manyPoints ? -25 : 0}
                  textAnchor={manyPoints ? "end" : "middle"}
                  height={manyPoints ? 56 : 30}
                  interval="preserveStartEnd"
                />
                <YAxis
                  domain={yAxisDomain}
                  tickFormatter={(v) => formatAxisTickValue(v)}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  width={62}
                />
                <Tooltip content={<ChartTooltip unit={activeChart.unit} />} />
                {activeChart.seriesKeys.length === 1 && (
                  <Legend wrapperStyle={{ display: "none" }} />
                )}
                {visibleSeries.map((series, idx) => (
                  <Line
                    key={series.key}
                    type="monotone"
                    dataKey={series.key}
                    name={series.label}
                    stroke={getSeriesColor(series.key, idx)}
                    strokeWidth={2.5}
                    dot={{ r: 3.5 }}
                    activeDot={{ r: 5.5 }}
                    connectNulls
                    isAnimationActive={false}
                  >
                    {showInlineValueLabels && (
                      <LabelList
                        dataKey={series.key}
                        position="top"
                        formatter={(v) => formatAxisTickValue(typeof v === "number" || typeof v === "string" ? v : "")}
                        style={{ fill: "var(--text-secondary)", fontSize: 11, fontFamily: "var(--font-sans)" }}
                      />
                    )}
                  </Line>
                ))}
              </LineChart>
            ) : effectiveChartType === "area" ? (
              <AreaChart
                data={displayData}
                margin={{ top: showInlineValueLabels ? 20 : 10, right: 14, left: 0, bottom: manyPoints ? 28 : 8 }}
              >
                {showGrid && (
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                )}
                <XAxis
                  dataKey={activeChart.xAxisKey}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  angle={manyPoints ? -25 : 0}
                  textAnchor={manyPoints ? "end" : "middle"}
                  height={manyPoints ? 56 : 30}
                  interval="preserveStartEnd"
                />
                <YAxis
                  domain={yAxisDomain}
                  tickFormatter={(v) => formatAxisTickValue(v)}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  width={62}
                />
                <Tooltip content={<ChartTooltip unit={activeChart.unit} />} />
                {visibleSeries.map((series, idx) => {
                  const color = getSeriesColor(series.key, idx);
                  return (
                    <Area
                      key={series.key}
                      type="monotone"
                      dataKey={series.key}
                      name={series.label}
                      stroke={color}
                      fill={color}
                      fillOpacity={0.22}
                      strokeWidth={2.25}
                      stackId={stacked ? "stack" : undefined}
                      connectNulls
                      isAnimationActive={false}
                    >
                      {showInlineValueLabels && (
                        <LabelList
                          dataKey={series.key}
                          position="top"
                          formatter={(v) => formatAxisTickValue(typeof v === "number" || typeof v === "string" ? v : "")}
                          style={{ fill: "var(--text-secondary)", fontSize: 11, fontFamily: "var(--font-sans)" }}
                        />
                      )}
                    </Area>
                  );
                })}
              </AreaChart>
            ) : effectiveChartType === "horizontal" ? (
              <BarChart
                data={displayData}
                layout="vertical"
                margin={{ top: 6, right: showInlineValueLabels ? 44 : 18, left: 4, bottom: 6 }}
              >
                {showGrid && (
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                )}
                <XAxis
                  type="number"
                  domain={yAxisDomain}
                  tickFormatter={(v) => formatAxisTickValue(v)}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                />
                <YAxis
                  type="category"
                  dataKey={activeChart.xAxisKey}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  width={132}
                />
                <Tooltip content={<ChartTooltip unit={activeChart.unit} />} />
                {visibleSeries.map((series, idx) => (
                  <Bar
                    key={series.key}
                    dataKey={series.key}
                    name={series.label}
                    fill={getSeriesColor(series.key, idx)}
                    stackId={stacked ? "stack" : undefined}
                    radius={stacked ? [0, 0, 0, 0] : [0, 4, 4, 0]}
                    maxBarSize={30}
                    isAnimationActive={false}
                  >
                    {showInlineValueLabels && (
                      <LabelList
                        dataKey={series.key}
                        position="right"
                        formatter={(v) => formatAxisTickValue(typeof v === "number" || typeof v === "string" ? v : "")}
                        style={{ fill: "var(--text-secondary)", fontSize: 11, fontFamily: "var(--font-sans)" }}
                      />
                    )}
                  </Bar>
                ))}
              </BarChart>
            ) : (
              <BarChart
                data={displayData}
                margin={{ top: showInlineValueLabels ? 20 : 10, right: 14, left: 0, bottom: manyPoints ? 28 : 8 }}
              >
                {showGrid && (
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
                )}
                <XAxis
                  dataKey={activeChart.xAxisKey}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  angle={manyPoints ? -25 : 0}
                  textAnchor={manyPoints ? "end" : "middle"}
                  height={manyPoints ? 56 : 30}
                  interval="preserveStartEnd"
                />
                <YAxis
                  domain={yAxisDomain}
                  tickFormatter={(v) => formatAxisTickValue(v)}
                  tick={{ fill: "var(--text-secondary)", fontSize: 12, fontFamily: "var(--font-sans)" }}
                  width={62}
                />
                <Tooltip content={<ChartTooltip unit={activeChart.unit} />} />
                {visibleSeries.map((series, idx) => (
                  <Bar
                    key={series.key}
                    dataKey={series.key}
                    name={series.label}
                    fill={getSeriesColor(series.key, idx)}
                    stackId={stacked ? "stack" : undefined}
                    radius={stacked ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    maxBarSize={48}
                    isAnimationActive={false}
                  >
                    {showInlineValueLabels && (
                      <LabelList
                        dataKey={series.key}
                        position="top"
                        formatter={(v) => formatAxisTickValue(typeof v === "number" || typeof v === "string" ? v : "")}
                        style={{ fill: "var(--text-secondary)", fontSize: 11, fontFamily: "var(--font-sans)" }}
                      />
                    )}
                  </Bar>
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
          )}
        </div>

        {renderInteractiveLegend()}
      </div>
    </div>
  );
}
