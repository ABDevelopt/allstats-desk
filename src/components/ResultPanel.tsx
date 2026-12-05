"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { toast } from "sonner";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  MapPin,
  Table2,
  Wrench,
} from "lucide-react";
import { formatRegionLabel } from "@/lib/bps/region-label";
import type { AgentResponsePayload, AgentSourceCitation, BpsChartSeries } from "@/lib/bps/types";
import { EMIL_SPRING, EMIL_STAGE_TRANSITION } from "@/lib/motion";
import { sanitizeBpsHref } from "@/lib/security/client-url";
import { DataTableView, type DynamicTableSliceUpdate } from "./DataTableView";
import { ResourceCards } from "./ResourceCards";
import { deriveChartsFromTables, TrendChart } from "./TrendChart";
import { AgentThinkingLoader } from "./AgentThinkingLoader";

export type ResultTab = "tables" | "charts" | "resources" | "sources";

interface ResultPanelProps {
  payload: AgentResponsePayload | null;
  isLoading: boolean;
  activeTab?: ResultTab;
  onTabChange?: (tab: ResultTab) => void;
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

export function ResultPanel({
  payload,
  isLoading,
  activeTab: controlledTab,
  onTabChange,
}: ResultPanelProps) {
  const [internalTab, setInternalTab] = useState<ResultTab>("tables");
  const [citationMenuOpen, setCitationMenuOpen] = useState(false);
  const [slicedChartsByTableId, setSlicedChartsByTableId] = useState<
    Record<string, BpsChartSeries>
  >({});
  const citationMenuRef = useRef<HTMLDivElement>(null);
  const activeTab = controlledTab ?? internalTab;

  useEffect(() => {
    setSlicedChartsByTableId({});
  }, [payload]);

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
      if (citationMenuRef.current && !citationMenuRef.current.contains(e.target as Node)) {
        setCitationMenuOpen(false);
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
    if (!payload || payload.sources.length === 0) return;
    setCitationMenuOpen(false);

    if (format === "txt") {
      triggerDownloadText(buildCitationsText(payload.sources), "sitasi-bps.txt", "text/plain");
      toast.success("Daftar sitasi (.txt) berhasil diunduh.");
      return;
    }

    if (format === "bib") {
      triggerDownloadText(buildCitationsBibtex(payload.sources), "sitasi-bps.bib", "application/x-bibtex");
      toast.success("Daftar sitasi BibTeX (.bib) berhasil diunduh.");
      return;
    }

    const cleanSources = payload.sources.map((src) => {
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
    if (!payload || payload.sources.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildCitationsText(payload.sources));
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

  // Honor preferredTab when non-empty, otherwise pick the most useful non-empty tab
  useEffect(() => {
    if (!payload) return;

    const tabHasItems: Record<ResultTab, boolean> = {
      tables: payload.tables.length > 0,
      charts: effectiveChartCount > 0,
      resources: payload.resources.length > 0,
      sources: payload.sources.length > 0,
    };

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
    { id: "tables", label: "Tabel Data", count: counts.tables, icon: Table2 },
    { id: "charts", label: "Grafik Tren", count: counts.charts, icon: BarChart3 },
    { id: "resources", label: "Publikasi & BRS", count: counts.resources, icon: BookOpen },
    { id: "sources", label: "Sumber & Sitasi", count: counts.sources, icon: Link2 },
  ];

  return (
    <section
      aria-label="Panel Hasil Analisis Statistik BPS"
      className="flex h-full min-h-0 flex-col bg-[var(--bg-app)]"
    >
      {/* Compact single-row horizontal swipeable underline tabs on mobile, wrapped row on desktop */}
      <div className="bg-[var(--bg-surface)] px-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:px-7">
        <div
          role="tablist"
          aria-label="Kategori hasil analisis"
          className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto sm:flex-wrap sm:gap-x-6 sm:gap-y-1.5"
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
                className={`relative inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-2 py-2.5 text-xs font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#003c80] sm:justify-start sm:gap-2 sm:px-1 sm:py-3 sm:text-[15.5px] ${
                  isSelected
                    ? "text-[#003c80] dark:text-sky-300"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${isSelected ? "text-[#003c80] dark:text-sky-300" : "opacity-75"}`}
                  aria-hidden="true"
                />
                <span className="truncate">{tab.label}</span>
                <span
                  className={`rounded-[6px] px-2 py-0.5 text-[13px] tabular-nums ${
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
              grafik tren, kartu publikasi atau BRS, serta tautan sitasi resmi ke bps.go.id.
            </p>
          </div>
        ) : (
          <motion.div
            key={activeTab}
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
                      Tidak ada daftar sitasi sumber
                    </p>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                      Ajukan pertanyaan statistik baru untuk melihat daftar sumber resmi yang digunakan.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-[var(--bg-surface)] px-4 py-3 shadow-[var(--surface-shadow)] sm:px-5">
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {payload.sources.length} Sumber Resmi BPS
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCopyCitations}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                        >
                          <Copy className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                          Salin
                        </button>
                        <div className="relative" ref={citationMenuRef}>
                          <button
                            type="button"
                            onClick={() => setCitationMenuOpen((prev) => !prev)}
                            aria-expanded={citationMenuOpen}
                            aria-haspopup="menu"
                            className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[#003c80] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#002b6a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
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
                                className="flex min-h-[40px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                              >
                                Teks (.txt)
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleDownloadCitations("bib")}
                                className="flex min-h-[40px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                              >
                                BibTeX (.bib)
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleDownloadCitations("json")}
                                className="flex min-h-[40px] w-full cursor-pointer items-center rounded-[8px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                              >
                                JSON (.json)
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {payload.sources.map((src, idx) => {
                      const isPortal = src.sourceType !== "webapi";
                      const safeUrl = sanitizeBpsHref(src.url);
                      return (
                        <div
                          key={`${src.id ?? src.title}-${idx}`}
                          className="flex flex-wrap items-start justify-between gap-4 rounded-[16px] bg-[var(--bg-surface)] p-5 shadow-[var(--surface-shadow)] sm:p-6"
                        >
                          <div className="min-w-0 flex-1 space-y-2.5">
                            <h3 className="text-xs font-semibold leading-snug text-[var(--text-primary)] sm:text-sm">
                              {src.title}
                            </h3>

                            <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
                              {isPortal && (
                                <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-primary)]">
                                  <Globe className="h-3.5 w-3.5 text-[#27630a] dark:text-lime-300" aria-hidden="true" />
                                  Portal bps.go.id
                                </span>
                              )}

                              <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                                {RESOURCE_TYPE_LABELS[src.resourceType] ?? src.resourceType}
                              </span>

                              {(src.domainName || src.domain) && (
                                <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 text-[var(--text-secondary)]">
                                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                  Wilayah: {formatRegionLabel(src.domain, src.domainName)}
                                </span>
                              )}

                              {src.period && (
                                <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[#e27303]" aria-hidden="true" />
                                  Periode: {src.period}
                                </span>
                              )}
                            </div>
                          </div>

                          {safeUrl && (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                            >
                              <ExternalLink className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                              Halaman Konten
                            </a>
                          )}
                        </div>
                      );
                    })}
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
