"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  Calendar,
  ExternalLink,
  FileDown,
  FileText,
  Newspaper,
  Presentation,
  Search,
  TrendingUp,
} from "lucide-react";
import type { BpsResourceItem } from "@/lib/bps/types";

interface ResourceCardsProps {
  resources: BpsResourceItem[];
}

type KindFilter = "all" | BpsResourceItem["kind"];

const KIND_META: Record<
  BpsResourceItem["kind"],
  {
    label: string;
    iconClass: string;
    icon: typeof BookOpen;
  }
> = {
  publication: {
    label: "Publikasi",
    iconClass: "text-[#003c80] dark:text-sky-300",
    icon: BookOpen,
  },
  pressrelease: {
    label: "BRS",
    iconClass: "text-[#c25700] dark:text-orange-300",
    icon: Newspaper,
  },
  indicator: {
    label: "Indikator",
    iconClass: "text-[#27630a] dark:text-lime-300",
    icon: TrendingUp,
  },
  search: {
    label: "Pencarian",
    iconClass: "text-[#00669e] dark:text-sky-300",
    icon: Search,
  },
};

export function ResourceCards({ resources }: ResourceCardsProps) {
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");

  const availableKinds = useMemo(() => {
    const counts = new Map<BpsResourceItem["kind"], number>();
    for (const item of resources) {
      counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    }
    return counts;
  }, [resources]);

  const filtered = useMemo(() => {
    if (kindFilter === "all") return resources;
    return resources.filter((item) => item.kind === kindFilter);
  }, [resources, kindFilter]);

  if (resources.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[16px] bg-[var(--bg-surface)] px-6 py-14 text-center shadow-[var(--surface-shadow)]">
        <FileText className="mb-3 h-9 w-9 text-[var(--text-secondary)] opacity-60" aria-hidden="true" />
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Belum ada publikasi, BRS, atau tautan pencarian
        </p>
        <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
          Ajukan pertanyaan tentang publikasi statistik, Berita Resmi Statistik (BRS), atau
          indikator makro untuk menampilkan daftar dokumen resmi BPS di sini.
        </p>
      </div>
    );
  }

  const showFilterBar = availableKinds.size > 1;

  return (
    <div className="space-y-4">
      {showFilterBar && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setKindFilter("all")}
            className={`inline-flex min-h-[44px] items-center rounded-[10px] px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
              kindFilter === "all"
                ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                : "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--surface-shadow)] hover:bg-[var(--bg-elevated)]"
            }`}
          >
            Semua ({resources.length})
          </button>
          {(["publication", "pressrelease", "indicator", "search"] as const).map((kind) => {
            const count = availableKinds.get(kind);
            if (!count) return null;
            const meta = KIND_META[kind];
            return (
              <button
                key={kind}
                type="button"
                onClick={() => setKindFilter(kind)}
                className={`inline-flex min-h-[44px] items-center rounded-[10px] px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                  kindFilter === kind
                    ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                    : "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--surface-shadow)] hover:bg-[var(--bg-elevated)]"
                }`}
              >
                {meta.label} ({count})
              </button>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {filtered.map((item, idx) => {
          const meta = KIND_META[item.kind] ?? KIND_META.search;
          const Icon = meta.icon;

          return (
            <article
              key={`${item.kind}-${item.id}-${idx}`}
              className="group flex flex-col justify-between rounded-[16px] bg-[var(--bg-surface)] p-4 sm:p-5 shadow-[var(--surface-shadow)] transition hover:shadow-md"
            >
              <div>
                <h3 className="text-sm font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[#003c80] dark:group-hover:text-sky-300">
                  {item.title}
                </h3>

                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 font-semibold text-[var(--text-primary)]">
                    <Icon className={`h-3 w-3 ${meta.iconClass}`} aria-hidden="true" />
                    {meta.label}
                  </span>
                  {(item.domainName || item.domain) && (
                    <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-secondary)]">
                      {item.domainName ??
                        (item.domain === "all"
                          ? "Semua Domain BPS"
                          : `Domain ${item.domain}`)}
                    </span>
                  )}
                  {item.apiEndpoint && (
                    <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-secondary)]">
                      Web API BPS
                    </span>
                  )}
                  {item.size && (
                    <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                      {item.size}
                    </span>
                  )}
                </div>

                {item.kind === "indicator" &&
                  item.value !== undefined &&
                  item.value !== null &&
                  String(item.value).trim() !== "" && (
                    <div className="mt-3 flex items-baseline gap-2 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-[#5dab2c]"
                        aria-hidden="true"
                      />
                      <span className="font-mono text-lg font-bold tabular-nums text-[var(--text-primary)]">
                        {item.value}
                      </span>
                      {item.unit && (
                        <span className="text-xs font-medium text-[var(--text-secondary)]">
                          {item.unit}
                        </span>
                      )}
                    </div>
                  )}

                {item.abstract && (
                  <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {item.abstract}
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                  {item.date && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3 opacity-75" aria-hidden="true" />
                      {item.date}
                    </span>
                  )}
                  {item.issn && <span className="font-mono">ISSN {item.issn}</span>}
                  {!item.issn && item.katNo && (
                    <span className="font-mono">Kat. {item.katNo}</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {item.pdfUrl && (
                    <a
                      href={item.pdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[#003c80] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#002b6a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                    >
                      <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                      Unduh PDF
                    </a>
                  )}
                  {item.slideUrl && (
                    <a
                      href={item.slideUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                    >
                      <Presentation className="h-3.5 w-3.5 text-[#c25700] dark:text-orange-300" aria-hidden="true" />
                      Slide
                    </a>
                  )}
                  {item.officialUrl && (
                    <a
                      href={item.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                      Halaman Konten
                    </a>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
