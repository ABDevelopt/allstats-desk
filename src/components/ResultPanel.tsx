"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Database,
  ExternalLink,
  Globe,
  Link2,
  MapPin,
  Table2,
  Wrench,
} from "lucide-react";
import type { AgentResponsePayload, AgentSourceCitation } from "@/lib/bps/types";
import { EMIL_SPRING, EMIL_STAGE_TRANSITION } from "@/lib/motion";
import { DataTableView } from "./DataTableView";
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
  search: "Pencarian Portal",
};

export function ResultPanel({
  payload,
  isLoading,
  activeTab: controlledTab,
  onTabChange,
}: ResultPanelProps) {
  const [internalTab, setInternalTab] = useState<ResultTab>("tables");
  const activeTab = controlledTab ?? internalTab;

  const setActiveTab = (tab: ResultTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
    }
  };

  const effectiveChartCount = useMemo(() => {
    if (!payload) return 0;
    if (payload.charts.length > 0) return payload.charts.length;
    return deriveChartsFromTables(payload.tables).length;
  }, [payload]);

  // Automatically pick the most useful non-empty tab when a new payload loads
  useEffect(() => {
    if (!payload) return;
    if (payload.tables.length > 0) {
      setActiveTab("tables");
    } else if (effectiveChartCount > 0) {
      setActiveTab("charts");
    } else if (payload.resources.length > 0) {
      setActiveTab("resources");
    } else {
      setActiveTab("sources");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload]);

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
      {/* bps.go.id-style Underline Tabs Header (2x2 on mobile so no tab clips) */}
      <div className="bg-[var(--bg-surface)] px-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:px-6">
        <div
          role="tablist"
          aria-label="Kategori hasil analisis"
          className="grid grid-cols-2 gap-1 sm:flex sm:items-center sm:gap-6"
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
                className={`relative inline-flex min-h-[44px] items-center justify-center gap-1.5 px-2 py-2.5 text-xs font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#003c80] sm:justify-start sm:px-1 sm:text-[13px] ${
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
                  className={`rounded-[6px] px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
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
        <div className="relative overflow-hidden bg-[var(--bg-surface)] px-4 py-2 sm:px-6" role="status" aria-live="polite">
          <p className="text-xs font-medium text-[#003c80] dark:text-sky-300">
            Memperbarui tabel, grafik, dan rujukan untuk pertanyaan terbaru...
          </p>
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div className="allstats-progress-bar h-full w-1/3 rounded-full bg-[#0093dd]" />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
        {payload?.warnings && payload.warnings.length > 0 && (
          <div className="rounded-[16px] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-primary)] shadow-[var(--surface-shadow)]">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9e4700] dark:text-orange-300" aria-hidden="true" />
              <div className="space-y-1">
                {payload.warnings.map((warn, idx) => (
                  <p key={idx}>{warn}</p>
                ))}
              </div>
            </div>
          </div>
        )}

        {isLoading && !payload ? (
          <div className="space-y-4">
            <AgentThinkingLoader compact />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" aria-hidden="true">
              <div className="space-y-3 rounded-[16px] bg-[var(--bg-surface)] p-5 shadow-[var(--surface-shadow)]">
                <div className="allstats-skeleton h-4 w-3/4 rounded-[6px]" />
                <div className="allstats-skeleton h-10 w-full rounded-[10px]" />
                <div className="allstats-skeleton h-3 w-1/2 rounded-[6px]" />
              </div>
              <div className="space-y-3 rounded-[16px] bg-[var(--bg-surface)] p-5 shadow-[var(--surface-shadow)]">
                <div className="allstats-skeleton h-4 w-2/3 rounded-[6px]" />
                <div className="allstats-skeleton h-10 w-full rounded-[10px]" />
                <div className="allstats-skeleton h-3 w-1/3 rounded-[6px]" />
              </div>
            </div>
            <div className="space-y-2.5 rounded-[16px] bg-[var(--bg-surface)] p-5 shadow-[var(--surface-shadow)]" aria-hidden="true">
              <div className="allstats-skeleton h-8 w-full rounded-[10px]" />
              <div className="allstats-skeleton h-7 w-full rounded-[6px]" />
              <div className="allstats-skeleton h-7 w-5/6 rounded-[6px]" />
              <div className="allstats-skeleton h-7 w-full rounded-[6px]" />
            </div>
          </div>
        ) : !payload ? (
          <div className="flex h-full min-h-[300px] flex-col items-center justify-center rounded-[16px] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--surface-shadow)]">
            <img
              src="/assets/icons/webapi.svg"
              alt=""
              width={44}
              height={44}
              className="mb-4 h-11 w-11 object-contain"
            />
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Workspace Data &amp; Analitik Statistik BPS
            </h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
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
            {activeTab === "tables" && <DataTableView tables={payload.tables} />}
            {activeTab === "charts" && (
              <TrendChart charts={payload.charts} tables={payload.tables} />
            )}
            {activeTab === "resources" && <ResourceCards resources={payload.resources} />}
            {activeTab === "sources" && (
              <div className="space-y-3">
                {payload.sources.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-[16px] bg-[var(--bg-surface)] px-6 py-14 text-center shadow-[var(--surface-shadow)]">
                    <Link2 className="mb-3 h-9 w-9 text-[var(--text-secondary)] opacity-60" aria-hidden="true" />
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      Tidak ada daftar sitasi sumber
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Ajukan pertanyaan statistik baru untuk melihat daftar sumber resmi yang digunakan.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {payload.sources.map((src, idx) => {
                      const isWebApi = src.sourceType === "webapi";
                      return (
                        <div
                          key={`${src.id ?? src.title}-${idx}`}
                          className="flex flex-wrap items-start justify-between gap-3 rounded-[16px] bg-[var(--bg-surface)] p-4 shadow-[var(--surface-shadow)] sm:p-5"
                        >
                          <div className="min-w-0 flex-1 space-y-2">
                            <h3 className="text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
                              {src.title}
                            </h3>

                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 font-semibold text-[var(--text-primary)]">
                                {isWebApi ? (
                                  <Database className="h-3 w-3 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                                ) : (
                                  <Globe className="h-3 w-3 text-[#27630a] dark:text-lime-300" aria-hidden="true" />
                                )}
                                {isWebApi ? "Web API BPS" : "Portal bps.go.id"}
                              </span>

                              <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                                {RESOURCE_TYPE_LABELS[src.resourceType] ?? src.resourceType}
                              </span>

                              {(src.domainName || src.domain) && (
                                <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 text-[var(--text-secondary)]">
                                  <MapPin className="h-3 w-3" aria-hidden="true" />
                                  {src.domainName ??
                                    (src.domain === "all"
                                      ? "Semua Domain BPS"
                                      : src.domain)}
                                  {src.domain &&
                                  src.domainName &&
                                  src.domain !== "all"
                                    ? ` (${src.domain})`
                                    : ""}
                                </span>
                              )}

                              {src.period && (
                                <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[#e27303]" aria-hidden="true" />
                                  Periode: {src.period}
                                </span>
                              )}
                            </div>

                            {src.apiEndpoint && (
                              <p className="break-all font-mono text-[11px] text-[var(--text-secondary)]">
                                Sumber Web API: {src.apiEndpoint}
                              </p>
                            )}
                          </div>

                          {src.url && (
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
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
                  <details className="rounded-[16px] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-secondary)] shadow-[var(--surface-shadow)]">
                    <summary className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <Wrench className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                      Detail Teknis Pengambilan Data
                    </summary>
                    <p className="mt-2 font-mono text-[11px]">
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
