"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { toast } from "sonner";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  History,
  Link2,
  MapPin,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelRightClose,
  Search,
  Table2,
  Wrench,
  X,
} from "lucide-react";
import { formatRegionLabel } from "@/lib/bps/region-label";
import type { AgentResponsePayload, AgentSourceCitation, BpsChartSeries } from "@/lib/bps/types";
import { EMIL_SPRING, EMIL_STAGE_TRANSITION } from "@/lib/motion";
import { sanitizeBpsHref } from "@/lib/security/client-url";
import {
  BTN_NEUTRAL,
  BTN_PRIMARY,
  CHIP,
  CHIP_OFF,
  CHIP_ON,
  INPUT,
  PANEL,
  PANEL_LIST,
} from "@/lib/ui/styles";
import dynamic from "next/dynamic";
import { ThemeToggle } from "@/components/ThemeToggle";
import { DataTableView, type DynamicTableSliceUpdate } from "./DataTableView";
import { ResourceCards } from "./ResourceCards";
import { deriveChartsFromTables } from "./TrendChart.helpers";
import { AgentThinkingLoader } from "./AgentThinkingLoader";

const TrendChart = dynamic(() => import("./TrendChart").then((m) => m.TrendChart), {
  loading: () => (
    <div className="allstats-skeleton h-[340px] w-full rounded-[16px]" aria-hidden="true" />
  ),
});

export type ResultTab = "tables" | "charts" | "resources" | "sources";

export interface ResultTurnOption {
  messageId: string;
  turnIndex: number;
  question: string;
  summary: string;
}

interface ResultPanelProps {
  payload: AgentResponsePayload | null;
  isLoading: boolean;
  activeTab?: ResultTab;
  onTabChange?: (tab: ResultTab) => void;
  resultTurns?: ResultTurnOption[];
  activeMessageId?: string | null;
  onSelectResultTurn?: (messageId: string) => void;
  preserveActiveTab?: boolean;
  isSidebarHiddenDesktop?: boolean;
  onToggleSidebarDesktop?: () => void;
  isResultPanelHiddenDesktop?: boolean;
  onToggleResultPanelDesktop?: () => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

const RESOURCE_TYPE_LABELS: Record<AgentSourceCitation["resourceType"], string> = {
  table: "Tabel Statistik",
  dynamic: "Data Multidimensi",
  publication: "Publikasi",
  pressrelease: "Berita Resmi Statistik",
  indicator: "Indikator Strategis",
  infographic: "Infografis",
  search: "Pencarian Portal",
};

const RESOURCE_TYPE_ORDER: AgentSourceCitation["resourceType"][] = [
  "table",
  "dynamic",
  "publication",
  "pressrelease",
  "indicator",
  "infographic",
  "search",
];

export function ResultPanel({
  payload,
  isLoading,
  activeTab: controlledTab,
  onTabChange,
  resultTurns = [],
  activeMessageId = null,
  onSelectResultTurn,
  preserveActiveTab = false,
  isSidebarHiddenDesktop = false,
  onToggleSidebarDesktop,
  isResultPanelHiddenDesktop = false,
  onToggleResultPanelDesktop,
  isMaximized = false,
  onToggleMaximize,
}: ResultPanelProps) {
  const [internalTab, setInternalTab] = useState<ResultTab>("tables");
  const [citationMenuOpen, setCitationMenuOpen] = useState(false);
  const [turnMenuOpen, setTurnMenuOpen] = useState(false);
  const [sourceTypeFilter, setSourceTypeFilter] = useState<
    "all" | AgentSourceCitation["resourceType"]
  >("all");
  const [sourceQuery, setSourceQuery] = useState("");
  const [slicedChartsByTableId, setSlicedChartsByTableId] = useState<
    Record<string, BpsChartSeries>
  >({});
  const citationMenuRef = useRef<HTMLDivElement>(null);
  const turnMenuRef = useRef<HTMLDivElement>(null);
  const activeTab = controlledTab ?? internalTab;

  useEffect(() => {
    setSlicedChartsByTableId({});
    setSourceTypeFilter("all");
    setSourceQuery("");
    setCitationMenuOpen(false);
    setTurnMenuOpen(false);
  }, [payload]);

  const availableSourceTypes = useMemo(() => {
    const sources = payload?.sources ?? [];
    const countsByType = new Map<AgentSourceCitation["resourceType"], number>();
    for (const src of sources) {
      countsByType.set(src.resourceType, (countsByType.get(src.resourceType) ?? 0) + 1);
    }
    return RESOURCE_TYPE_ORDER.filter((type) => (countsByType.get(type) ?? 0) > 0).map((type) => ({
      type,
      label: RESOURCE_TYPE_LABELS[type] ?? type,
      count: countsByType.get(type) ?? 0,
    }));
  }, [payload]);

  const filteredSources = useMemo(() => {
    const sources = payload?.sources ?? [];
    const q = sourceQuery.trim().toLowerCase();
    return sources.filter((src) => {
      if (sourceTypeFilter !== "all" && src.resourceType !== sourceTypeFilter) {
        return false;
      }
      if (!q) return true;
      const typeLabel = RESOURCE_TYPE_LABELS[src.resourceType] ?? src.resourceType;
      const region = formatRegionLabel(src.domain, src.domainName);
      const haystack = [src.title, typeLabel, region, src.domain, src.domainName, src.period]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [payload, sourceTypeFilter, sourceQuery]);

  const isSourceFiltered = sourceTypeFilter !== "all" || sourceQuery.trim().length > 0;

  const handleActiveSliceChange = useCallback((slice: DynamicTableSliceUpdate) => {
    setSlicedChartsByTableId((prev) => {
      if (!slice.isFiltered || !slice.chart) {
        if (!(slice.tableId in prev)) return prev;
        const next = { ...prev };
        delete next[slice.tableId];
        return next;
      }
      return { ...prev, [slice.tableId]: slice.chart };
    });
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (citationMenuRef.current && !citationMenuRef.current.contains(target)) {
        setCitationMenuOpen(false);
      }
      if (turnMenuRef.current && !turnMenuRef.current.contains(target)) {
        setTurnMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const buildCitationsText = (sources: AgentSourceCitation[]) => {
    return sources
      .map((src, idx) => {
        const region = formatRegionLabel(src.domain, src.domainName);
        const typeLabel = RESOURCE_TYPE_LABELS[src.resourceType] ?? src.resourceType;
        const safeUrl = sanitizeBpsHref(src.url);
        const meta = [
          typeLabel,
          region ? `Wilayah: ${region}` : null,
          src.period ? `Periode: ${src.period}` : null,
        ]
          .filter(Boolean)
          .join(" | ");
        return `${idx + 1}. Badan Pusat Statistik (BPS). "${src.title}". (${meta}).${safeUrl ? ` ${safeUrl}` : ""}`;
      })
      .join("\n");
  };

  const buildCitationsBibtex = (sources: AgentSourceCitation[]) => {
    return sources
      .map((src, idx) => {
        const region = formatRegionLabel(src.domain, src.domainName);
        const yearMatch = src.period?.match(/\b(19\d{2}|20\d{2})\b/) ?? src.title.match(/\b(19\d{2}|20\d{2})\b/);
        const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
        const key = `bps_${idx + 1}_${year}`;
        const safeTitle = src.title.replace(/[{}]/g, "");
        const safeUrl = sanitizeBpsHref(src.url);
        const lines = [
          `@misc{${key},`,
          `  author = {{Badan Pusat Statistik}},`,
          `  title = {${safeTitle}},`,
          `  year = {${year}},`,
          `  note = {Wilayah: ${region}${src.period ? `; Periode: ${src.period}` : ""}},`,
          ...(safeUrl ? [`  url = {${safeUrl}}`] : []),
          `}`,
        ];
        return lines.join("\n");
      })
      .join("\n\n");
  };

  const triggerDownloadText = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCitations = (format: "txt" | "bib" | "json") => {
    if (!payload || filteredSources.length === 0) return;
    setCitationMenuOpen(false);

    if (format === "txt") {
      triggerDownloadText(buildCitationsText(filteredSources), "sitasi-bps.txt", "text/plain");
      toast.success("Daftar sitasi (.txt) berhasil diunduh.");
      return;
    }

    if (format === "bib") {
      triggerDownloadText(buildCitationsBibtex(filteredSources), "sitasi-bps.bib", "application/x-bibtex");
      toast.success("Daftar sitasi BibTeX (.bib) berhasil diunduh.");
      return;
    }

    const cleanSources = filteredSources.map((src) => {
      const safeUrl = sanitizeBpsHref(src.url);
      return {
        title: src.title,
        type: RESOURCE_TYPE_LABELS[src.resourceType] ?? src.resourceType,
        region: formatRegionLabel(src.domain, src.domainName),
        ...(src.period ? { period: src.period } : {}),
        ...(safeUrl ? { url: safeUrl } : {}),
      };
    });
    triggerDownloadText(JSON.stringify(cleanSources, null, 2), "sitasi-bps.json", "application/json");
    toast.success("Daftar sitasi JSON berhasil diunduh.");
  };

  const handleCopyCitations = async () => {
    if (!payload || filteredSources.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildCitationsText(filteredSources));
      toast.success("Daftar sitasi berhasil disalin.");
    } catch {
      toast.error("Gagal menyalin daftar sitasi.");
    }
  };

  const setActiveTab = (tab: ResultTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
    }
  };

  const syncedCharts = useMemo(() => {
    if (!payload) return [] as BpsChartSeries[];
    const overrideEntries = Object.entries(slicedChartsByTableId);
    if (overrideEntries.length === 0) {
      return payload.charts;
    }

    const baseCharts =
      payload.charts.length > 0 ? [...payload.charts] : deriveChartsFromTables(payload.tables);
    const updated = [...baseCharts];

    for (const [tableId, overrideChart] of overrideEntries) {
      const targetIdx = updated.findIndex(
        (c) => c.id === `chart-${tableId}` || c.id === `derived-${tableId}`,
      );
      if (targetIdx >= 0) {
        updated[targetIdx] = overrideChart;
      } else {
        updated.unshift(overrideChart);
      }
    }
    return updated;
  }, [payload, slicedChartsByTableId]);

  const effectiveChartCount = useMemo(() => {
    if (!payload) return 0;
    if (syncedCharts.length > 0) return syncedCharts.length;
    return deriveChartsFromTables(payload.tables).length;
  }, [payload, syncedCharts]);

  // Honor restored/explicit tab if non-empty, else preferredTab, else first non-empty tab
  useEffect(() => {
    if (!payload) return;

    const tabHasItems: Record<ResultTab, boolean> = {
      tables: payload.tables.length > 0,
      charts: effectiveChartCount > 0,
      resources: payload.resources.length > 0,
      sources: payload.sources.length > 0,
    };

    if (preserveActiveTab && tabHasItems[activeTab]) {
      return;
    }

    if (payload.preferredTab && tabHasItems[payload.preferredTab]) {
      setActiveTab(payload.preferredTab);
      return;
    }

    if (tabHasItems.tables) {
      setActiveTab("tables");
    } else if (tabHasItems.charts) {
      setActiveTab("charts");
    } else if (tabHasItems.resources) {
      setActiveTab("resources");
    } else {
      setActiveTab("sources");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, effectiveChartCount]);

  const activeTurnIdx = useMemo(() => {
    if (resultTurns.length === 0) return -1;
    if (activeMessageId) {
      const idx = resultTurns.findIndex((t) => t.messageId === activeMessageId);
      if (idx >= 0) return idx;
    }
    return resultTurns.length - 1;
  }, [resultTurns, activeMessageId]);

  const activeTurn = activeTurnIdx >= 0 ? resultTurns[activeTurnIdx] : null;
  const prevTurn = activeTurnIdx > 0 ? resultTurns[activeTurnIdx - 1] : null;
  const nextTurn =
    activeTurnIdx >= 0 && activeTurnIdx < resultTurns.length - 1
      ? resultTurns[activeTurnIdx + 1]
      : null;

  const counts = {
    tables: payload?.tables.length ?? 0,
    charts: effectiveChartCount,
    resources: payload?.resources.length ?? 0,
    sources: payload?.sources.length ?? 0,
  };

  const tabs: Array<{
    id: ResultTab;
    label: string;
    count: number;
    icon: typeof Table2;
  }> = [
    { id: "tables", label: "Tabel", count: counts.tables, icon: Table2 },
    { id: "charts", label: "Grafik", count: counts.charts, icon: BarChart3 },
    { id: "resources", label: "Publikasi", count: counts.resources, icon: BookOpen },
    { id: "sources", label: "Sumber", count: counts.sources, icon: Link2 },
  ];

  return (
    <section
      aria-label="Panel Hasil Analisis Statistik BPS"
      className="flex h-full min-h-0 flex-col bg-[var(--bg-app)]"
    >
      {/* Top Result Control Bar: multi-turn switcher + inline sidebar toggles aligned together */}
      {((resultTurns.length > 1 && activeTurn && onSelectResultTurn) ||
        onToggleSidebarDesktop ||
        onToggleResultPanelDesktop ||
        onToggleMaximize) && (
        <div
          className={`items-center justify-between gap-2 border-b border-neutral-200/80 bg-[var(--bg-surface)] py-1.5 pr-3 pl-3 dark:border-neutral-700/75 sm:pl-7 sm:pr-3 ${
            resultTurns.length > 1 && activeTurn && onSelectResultTurn ? "flex" : "hidden lg:flex"
          }`}
        >
          {resultTurns.length > 1 && activeTurn && onSelectResultTurn ? (
            <div className="relative min-w-0 flex-1" ref={turnMenuRef}>
              <button
                type="button"
                onClick={() => setTurnMenuOpen((prev) => !prev)}
                aria-expanded={turnMenuOpen}
                aria-haspopup="listbox"
                className="inline-flex min-h-[44px] max-w-full cursor-pointer items-center gap-2 rounded-[10px] px-2 py-1.5 text-left text-xs transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
              >
                <History
                  className="h-3.5 w-3.5 shrink-0 text-[#003c80] dark:text-sky-300"
                  aria-hidden="true"
                />
                <span className="shrink-0 font-semibold tabular-nums text-[#003c80] dark:text-sky-300">
                  Hasil #{activeTurn.turnIndex}/{resultTurns.length}
                </span>
                <span className="min-w-0 truncate text-[var(--text-secondary)]">
                  {activeTurn.question}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] transition-transform ${
                    turnMenuOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {turnMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Pilih hasil dari giliran percakapan"
                  className="absolute top-full left-0 z-30 mt-1 max-h-[300px] w-[min(92vw,420px)] overflow-y-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-lg"
                >
                  {resultTurns.map((turn) => {
                    const selected = turn.messageId === activeTurn.messageId;
                    return (
                      <button
                        key={turn.messageId}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          onSelectResultTurn(turn.messageId);
                          setTurnMenuOpen(false);
                        }}
                        className={`flex min-h-[44px] w-full cursor-pointer items-start justify-between gap-2.5 rounded-[8px] px-3 py-2 text-left transition ${
                          selected
                            ? "bg-[#003c80]/10 text-[#003c80] dark:bg-sky-400/15 dark:text-sky-200"
                            : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold">
                            <span className="mr-1.5 tabular-nums opacity-75">
                              {turn.turnIndex}.
                            </span>
                            {turn.question}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-[var(--text-secondary)]">
                            {turn.summary}
                          </span>
                        </span>
                        {selected && (
                          <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <span className="truncate text-xs font-semibold text-[var(--text-secondary)]">
              Panel Hasil
            </span>
          )}

          <div className="flex shrink-0 items-center gap-1">
            {resultTurns.length > 1 && activeTurn && onSelectResultTurn && (
              <>
                <button
                  type="button"
                  disabled={!prevTurn}
                  onClick={() => prevTurn && onSelectResultTurn(prevTurn.messageId)}
                  aria-label="Hasil giliran sebelumnya"
                  title="Hasil sebelumnya"
                  className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={!nextTurn}
                  onClick={() => nextTurn && onSelectResultTurn(nextTurn.messageId)}
                  aria-label="Hasil giliran berikutnya"
                  title="Hasil berikutnya"
                  className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            )}

            {onToggleSidebarDesktop && (
              <button
                type="button"
                onClick={onToggleSidebarDesktop}
                aria-label={
                  isSidebarHiddenDesktop
                    ? "Tampilkan sidebar riwayat"
                    : "Sembunyikan sidebar riwayat"
                }
                aria-expanded={!isSidebarHiddenDesktop}
                title={
                  isSidebarHiddenDesktop
                    ? "Tampilkan sidebar riwayat"
                    : "Sembunyikan sidebar riwayat"
                }
                className="hidden h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] lg:inline-flex"
              >
                {isSidebarHiddenDesktop ? (
                  <PanelLeft className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}

            {onToggleMaximize && (
              <button
                type="button"
                onClick={onToggleMaximize}
                aria-label={
                  isMaximized
                    ? "Kembalikan tampilan terbagi"
                    : "Perluas penuh panel hasil"
                }
                aria-pressed={isMaximized}
                title={
                  isMaximized
                    ? "Kembalikan tampilan terbagi (Esc)"
                    : "Perluas penuh panel hasil"
                }
                className="hidden h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] lg:inline-flex"
              >
                {isMaximized ? (
                  <Minimize2 className="h-4 w-4 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}

            {onToggleResultPanelDesktop && (
              <button
                type="button"
                onClick={onToggleResultPanelDesktop}
                aria-label={
                  isResultPanelHiddenDesktop
                    ? "Tampilkan panel hasil"
                    : "Sembunyikan panel hasil"
                }
                aria-expanded={!isResultPanelHiddenDesktop}
                title={
                  isResultPanelHiddenDesktop
                    ? "Tampilkan panel hasil"
                    : "Sembunyikan panel hasil"
                }
                className="hidden h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] lg:inline-flex"
              >
                {isResultPanelHiddenDesktop ? (
                  <PanelRight className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <PanelRightClose className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}

            <div className="hidden shrink-0 lg:inline-flex">
              <ThemeToggle variant="adaptive" />
            </div>
          </div>
        </div>
      )}

      {/* Compact single-row horizontal tab bar across mobile & split-pane desktop */}
      <div className="bg-[var(--bg-surface)] px-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:px-7">
        <div
          role="tablist"
          aria-label="Kategori hasil analisis"
          className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto sm:gap-4"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={`relative inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-1.5 py-2.5 text-xs font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#003c80] sm:justify-start sm:gap-1.5 sm:px-2 sm:py-3 sm:text-sm ${
                  isSelected
                    ? "text-[#003c80] dark:text-sky-300"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${isSelected ? "text-[#003c80] dark:text-sky-300" : "opacity-75"}`}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
                <span
                  className={`rounded-[6px] px-1.5 py-0.5 text-xs tabular-nums ${
                    isSelected
                      ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                  }`}
                >
                  {tab.count}
                </span>
                {isSelected && (
                  <motion.span
                    layoutId="result-tab-underline"
                    transition={EMIL_SPRING}
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 h-[3px] w-full rounded-full bg-[#0093dd]"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Follow-up Indeterminate Progress Bar when refreshing an existing workspace */}
      {isLoading && payload && (
        <div className="relative overflow-hidden bg-[var(--bg-surface)] px-5 py-3 sm:px-7" role="status" aria-live="polite">
          <p className="text-xs font-medium text-[#003c80] dark:text-sky-300">
            Memperbarui tabel, grafik, dan rujukan untuk pertanyaan terbaru...
          </p>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div className="allstats-progress-bar h-full w-1/3 rounded-full bg-[#0093dd]" />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 space-y-4 overflow-y-auto px-3 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:space-y-6 sm:p-7">
        {payload?.warnings && payload.warnings.length > 0 && (
          <div className="rounded-[16px] bg-[var(--bg-surface)] p-5 text-xs text-[var(--text-primary)] shadow-[var(--surface-shadow)]">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9e4700] dark:text-orange-300" aria-hidden="true" />
              <div className="space-y-1.5">
                {payload.warnings.map((warn, idx) => (
                  <p key={idx}>{warn}</p>
                ))}
              </div>
            </div>
          </div>
        )}

        {isLoading && !payload ? (
          <div className="space-y-5">
            <AgentThinkingLoader compact />
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2" aria-hidden="true">
              <div className="space-y-3.5 rounded-[16px] bg-[var(--bg-surface)] p-6 shadow-[var(--surface-shadow)]">
                <div className="allstats-skeleton h-4 w-3/4 rounded-[6px]" />
                <div className="allstats-skeleton h-10 w-full rounded-[10px]" />
                <div className="allstats-skeleton h-3 w-1/2 rounded-[6px]" />
              </div>
              <div className="space-y-3.5 rounded-[16px] bg-[var(--bg-surface)] p-6 shadow-[var(--surface-shadow)]">
                <div className="allstats-skeleton h-4 w-2/3 rounded-[6px]" />
                <div className="allstats-skeleton h-10 w-full rounded-[10px]" />
                <div className="allstats-skeleton h-3 w-1/3 rounded-[6px]" />
              </div>
            </div>
            <div className="space-y-3 rounded-[16px] bg-[var(--bg-surface)] p-6 shadow-[var(--surface-shadow)]" aria-hidden="true">
              <div className="allstats-skeleton h-8 w-full rounded-[10px]" />
              <div className="allstats-skeleton h-7 w-full rounded-[6px]" />
              <div className="allstats-skeleton h-7 w-5/6 rounded-[6px]" />
              <div className="allstats-skeleton h-7 w-full rounded-[6px]" />
            </div>
          </div>
        ) : !payload ? (
          <div className="flex h-full min-h-[300px] flex-col items-center justify-center rounded-[16px] bg-[var(--bg-surface)] px-7 py-16 text-center shadow-[var(--surface-shadow)]">
            <BarChart3
              className="mb-5 h-11 w-11 text-[#003c80] dark:text-sky-300"
              aria-hidden="true"
            />
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Workspace Data &amp; Analitik Statistik BPS
            </h2>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
              Kirim pertanyaan di panel percakapan untuk menampilkan tabel statistik terstruktur,
              grafik tren, kartu publikasi atau BRS, serta tautan sitasi ke bps.go.id.
            </p>
          </div>
        ) : (
          <motion.div
            key={`${activeMessageId ?? "none"}-${activeTab}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={EMIL_STAGE_TRANSITION}
          >
            {activeTab === "tables" && (
              <DataTableView
                tables={payload.tables}
                onActiveSliceChange={handleActiveSliceChange}
              />
            )}
            {activeTab === "charts" && (
              <TrendChart charts={syncedCharts} tables={payload.tables} />
            )}
            {activeTab === "resources" && <ResourceCards resources={payload.resources} />}
            {activeTab === "sources" && (
              <div className="space-y-4">
                {payload.sources.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-[16px] bg-[var(--bg-surface)] px-7 py-16 text-center shadow-[var(--surface-shadow)]">
                    <Link2 className="mb-3.5 h-9 w-9 text-[var(--text-secondary)] opacity-60" aria-hidden="true" />
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      Tidak ada daftar hasil pencarian atau sitasi
                    </p>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                      Ajukan pertanyaan statistik baru untuk melihat seluruh hasil relevan dan sumber bps.go.id.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className={`${PANEL} space-y-3 p-4 sm:p-5`}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs font-semibold tabular-nums text-[var(--text-primary)] sm:text-sm">
                          {isSourceFiltered
                            ? `${filteredSources.length} dari ${payload.sources.length} Hasil Relevan & Sumber`
                            : `${payload.sources.length} Hasil Relevan & Sumber`}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleCopyCitations}
                            disabled={filteredSources.length === 0}
                            className={BTN_NEUTRAL}
                          >
                            <Copy className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                            Salin
                          </button>
                          <div className="relative" ref={citationMenuRef}>
                            <button
                              type="button"
                              onClick={() => setCitationMenuOpen((prev) => !prev)}
                              disabled={filteredSources.length === 0}
                              aria-expanded={citationMenuOpen}
                              aria-haspopup="menu"
                              className={BTN_PRIMARY}
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Unduh Sitasi</span>
                              <ChevronDown className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                            </button>
                            {citationMenuOpen && (
                              <div
                                role="menu"
                                className="absolute right-0 z-20 mt-1.5 w-40 overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-lg"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => handleDownloadCitations("txt")}
                                  className="flex min-h-[44px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                                >
                                  Teks (.txt)
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => handleDownloadCitations("bib")}
                                  className="flex min-h-[44px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                                >
                                  BibTeX (.bib)
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => handleDownloadCitations("json")}
                                  className="flex min-h-[44px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                                >
                                  JSON (.json)
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {payload.sources.length > 6 && (
                        <div className="relative">
                          <Search
                            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                            aria-hidden="true"
                          />
                          <input
                            type="search"
                            value={sourceQuery}
                            onChange={(e) => setSourceQuery(e.target.value)}
                            placeholder="Saring daftar hasil berdasarkan judul, wilayah, atau periode..."
                            aria-label="Saring daftar hasil relevan dan sumber"
                            className={`${INPUT} pr-10 pl-10`}
                          />
                          {sourceQuery && (
                            <button
                              type="button"
                              onClick={() => setSourceQuery("")}
                              aria-label="Hapus kata kunci filter"
                              className="absolute top-1/2 right-0.5 inline-flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[8px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )}

                      {availableSourceTypes.length >= 2 && (
                        <div
                          role="group"
                          aria-label="Filter jenis sumber"
                          className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5 sm:flex-wrap"
                        >
                          <button
                            type="button"
                            onClick={() => setSourceTypeFilter("all")}
                            aria-pressed={sourceTypeFilter === "all"}
                            className={`${CHIP} ${sourceTypeFilter === "all" ? CHIP_ON : CHIP_OFF}`}
                          >
                            <span>Semua</span>
                            <span className="tabular-nums opacity-80">{payload.sources.length}</span>
                          </button>
                          {availableSourceTypes.map((item) => {
                            const active = sourceTypeFilter === item.type;
                            return (
                              <button
                                key={item.type}
                                type="button"
                                onClick={() => setSourceTypeFilter(item.type)}
                                aria-pressed={active}
                                className={`${CHIP} ${active ? CHIP_ON : CHIP_OFF}`}
                              >
                                <span>{item.label}</span>
                                <span className="tabular-nums opacity-80">{item.count}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {filteredSources.length === 0 ? (
                      <div className={`${PANEL} flex flex-col items-center justify-center px-6 py-12 text-center`}>
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          Tidak ada hasil yang cocok dengan filter
                        </p>
                        <p className="mt-1 text-xs text-[var(--text-secondary)]">
                          Ubah kata kunci atau pilih kategori lain untuk melihat seluruh daftar hasil.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSourceTypeFilter("all");
                            setSourceQuery("");
                          }}
                          className={`${BTN_NEUTRAL} mt-4`}
                        >
                          Reset Filter
                        </button>
                      </div>
                    ) : (
                      <ol className={PANEL_LIST}>
                        {filteredSources.map((src, idx) => {
                          const safeUrl = sanitizeBpsHref(src.url);
                          const regionLabel =
                            src.domainName || src.domain
                              ? formatRegionLabel(src.domain, src.domainName)
                              : "";
                          return (
                            <li
                              key={`${src.resourceType}-${src.id ?? src.title}-${idx}`}
                              className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:flex-nowrap sm:gap-4 sm:px-5"
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <span
                                  aria-hidden="true"
                                  className="mt-0.5 w-6 shrink-0 text-right text-xs font-semibold tabular-nums text-[var(--text-secondary)]"
                                >
                                  {idx + 1}.
                                </span>
                                <div className="min-w-0 flex-1 space-y-2">
                                  <h3 className="text-xs font-semibold leading-snug text-[var(--text-primary)] sm:text-sm">
                                    {src.title}
                                  </h3>

                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                                    <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                                      {RESOURCE_TYPE_LABELS[src.resourceType] ?? src.resourceType}
                                    </span>

                                    {regionLabel && (
                                      <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                        <span>{regionLabel}</span>
                                      </span>
                                    )}

                                    {src.period && (
                                      <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-[var(--text-secondary)]">
                                        <span className="h-1.5 w-1.5 rounded-full bg-[#e27303]" aria-hidden="true" />
                                        <span>{src.period}</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`${BTN_NEUTRAL} shrink-0`}
                                >
                                  <ExternalLink className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                                  <span>Buka</span>
                                </a>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>
                )}

                {payload.toolsCalled && payload.toolsCalled.length > 0 && (
                  <details className="mt-5 rounded-[16px] bg-[var(--bg-surface)] px-5 py-3 text-xs text-[var(--text-secondary)] shadow-[var(--surface-shadow)]">
                    <summary className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <Wrench className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                      Detail Teknis Pengambilan Data
                    </summary>
                    <p className="mt-2 font-mono text-[13.5px]">
                      {payload.toolsCalled.join(", ")}
                    </p>
                  </details>
                )}
              </div>
            )}
          </motion.div>
        )}
      </div>
    </section>
  );
}
