"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  FileText,
  Image as ImageIcon,
  Loader2,
  Newspaper,
  Presentation,
  Search,
  Sparkles,
  Table2,
  TrendingUp,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { buildBpsCoverProxyUrl } from "@/lib/bps/publication-match";
import { formatRegionLabel } from "@/lib/bps/region-label";
import { cleanBpsText } from "@/lib/bps/text";
import type {
  BpsPdfTableCatalogItem,
  BpsResourceItem,
  BpsTableResult,
} from "@/lib/bps/types";
import {
  sanitizeBpsHref,
  sanitizeClientImageUrl,
} from "@/lib/security/client-url";
import {
  BTN_NEUTRAL,
  BTN_PRIMARY,
  CHIP,
  CHIP_OFF,
  CHIP_ON,
  FLOATING,
  FOCUS,
  INPUT,
} from "@/lib/ui/styles";

interface ResourceCardsProps {
  resources: BpsResourceItem[];
}

type KindFilter = "all" | BpsResourceItem["kind"];

function ResourceCover({
  coverUrl,
  pubId,
  domain,
  title,
  kind,
  onPreviewClick,
}: {
  coverUrl?: string;
  pubId?: string;
  domain?: string;
  title: string;
  kind: BpsResourceItem["kind"];
  onPreviewClick?: () => void;
}) {
  const [hasError, setHasError] = useState(false);
  const safeCoverUrl = buildBpsCoverProxyUrl({
    coverUrl,
    pubId,
    domain,
    title,
    kind,
  });

  useEffect(() => {
    setHasError(false);
  }, [safeCoverUrl]);

  if (safeCoverUrl && !hasError) {
    const isInfographic = kind === "infographic";
    const imageNode = (
      <div
        className={`relative w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] ${
          isInfographic
            ? "aspect-[4/3] sm:h-72 sm:aspect-auto"
            : "flex h-56 items-center justify-center p-3 sm:h-64"
        }`}
      >
        <img
          src={safeCoverUrl}
          alt={isInfographic ? `Infografis ${title}` : `Sampul ${title}`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setHasError(true)}
          onLoad={(event) => {
            if (event.currentTarget.naturalWidth === 0) {
              setHasError(true);
            }
          }}
          className={
            isInfographic
              ? "h-full w-full object-contain p-2 transition-transform duration-200 group-hover:scale-[1.02]"
              : "h-full w-auto max-w-full rounded-[6px] object-contain shadow-md transition-transform duration-200 group-hover:scale-[1.03]"
          }
        />
      </div>
    );

    if (onPreviewClick) {
      return (
        <button
          type="button"
          onClick={onPreviewClick}
          aria-label={isInfographic ? `Perbesar infografis ${title}` : `Buka pratinjau ${title}`}
          className="mb-4 block w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] rounded-[12px]"
        >
          {imageNode}
        </button>
      );
    }

    return <div className="mb-4">{imageNode}</div>;
  }

  if (kind !== "publication") {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="mb-4 flex h-36 w-full flex-col items-center justify-center gap-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 text-center"
    >
      <BookOpen className="h-7 w-7 text-[#003c80] opacity-75 dark:text-sky-300" />
      <span className="text-xs font-medium text-[var(--text-secondary)]">
        Sampul Publikasi BPS
      </span>
    </div>
  );
}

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
  infographic: {
    label: "Infografis",
    iconClass: "text-[#6d28d9] dark:text-violet-300",
    icon: ImageIcon,
  },
  search: {
    label: "Pencarian",
    iconClass: "text-[#00669e] dark:text-sky-300",
    icon: Search,
  },
};

interface ExtractedPdfPage {
  page: number;
  text: string;
}

export type PdfReaderMode = "preview" | "text" | "tables";

function formatShortExtractedTableLabel(tableTitle: string, idx: number): string {
  const numMatch = /\b(?:Tabel|Table)\s+([0-9]+(?:\.[0-9]+)*[a-zA-Z]?)\b/i.exec(tableTitle);
  return numMatch ? `Tabel ${numMatch[1]}` : `Tabel ${idx + 1}`;
}

function buildUniqueExportHeaders(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((raw, idx) => {
    const base = cleanBpsText(raw) || `Kolom ${idx + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

export function PdfReaderModal({
  title,
  pdfUrl,
  pubId,
  domain,
  officialUrl,
  initialMode = "preview",
  onClose,
}: {
  title: string;
  pdfUrl: string;
  pubId?: string;
  domain?: string;
  officialUrl?: string;
  initialMode?: PdfReaderMode;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<PdfReaderMode>(initialMode);
  const [isPreviewLoading, setIsPreviewLoading] = useState(initialMode === "preview");
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<ExtractedPdfPage[]>([]);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [isLoadingText, setIsLoadingText] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);

  // Table extraction state
  const [tableQuery, setTableQuery] = useState("");
  const [extractedTables, setExtractedTables] = useState<BpsTableResult[]>([]);
  const [tableCatalog, setTableCatalog] = useState<BpsPdfTableCatalogItem[]>([]);
  const [tableSummary, setTableSummary] = useState<string | null>(null);
  const [tableTotalPages, setTableTotalPages] = useState<number | null>(null);
  const [tableQualityById, setTableQualityById] = useState<
    Record<string, { score: number; isLowConfidence: boolean; issues: string[] }>
  >({});
  const [isScannedPdf, setIsScannedPdf] = useState(false);
  const [isReextractingAi, setIsReextractingAi] = useState(false);
  const [selectedTableIdx, setSelectedTableIdx] = useState(0);
  const [isLoadingTables, setIsLoadingTables] = useState(false);
  const [extractingCatalogPage, setExtractingCatalogPage] = useState<number | null>(null);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [hasLoadedTablesOnce, setHasLoadedTablesOnce] = useState(false);
  const [tableIndexStatus, setTableIndexStatus] = useState<
    "idle" | "indexing" | "indexed" | "failed"
  >("idle");
  const [tablesFromIndex, setTablesFromIndex] = useState(false);
  const [pollCount, setPollCount] = useState(0);
  const [pollStoppedReason, setPollStoppedReason] = useState<"limit" | "rate_limit" | null>(null);
  const [copiedTableId, setCopiedTableId] = useState<string | null>(null);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const previewBlobRef = useRef<string | null>(null);
  const tablesAbortRef = useRef<AbortController | null>(null);
  const tablesRequestIdRef = useRef(0);

  const safePdfUrl = sanitizeBpsHref(pdfUrl);
  const safeOfficialUrl = sanitizeBpsHref(officialUrl);

  const buildPdfApiUrl = (
    targetMode: PdfReaderMode,
    options?: { searchQuery?: string; pageNumbers?: number[]; force?: boolean; ai?: boolean },
  ) => {
    const params = new URLSearchParams();
    if (safePdfUrl) params.set("url", safePdfUrl);
    params.set("mode", targetMode);
    if (options?.searchQuery) params.set("q", options.searchQuery);
    if (options?.pageNumbers?.length) params.set("pages", options.pageNumbers.join(","));
    if (options?.force) params.set("force", "1");
    if (options?.ai) params.set("ai", "1");
    if (pubId) params.set("pubId", pubId);
    if (domain) params.set("domain", domain);
    if (title) params.set("title", title.slice(0, 260));
    if (safeOfficialUrl) params.set("officialUrl", safeOfficialUrl);
    return `/api/bps/pdf?${params.toString()}`;
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isExportMenuOpen) setIsExportMenuOpen(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, isExportMenuOpen]);

  useEffect(() => {
    if (!isExportMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setIsExportMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [isExportMenuOpen]);

  useEffect(() => {
    return () => {
      tablesAbortRef.current?.abort();
      tablesAbortRef.current = null;
      if (previewBlobRef.current) {
        URL.revokeObjectURL(previewBlobRef.current);
        previewBlobRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (mode !== "preview" || !safePdfUrl) return;
    if (previewBlobRef.current && previewAttempt === 0) {
      setIsPreviewLoading(false);
      return;
    }
    const controller = new AbortController();
    let active = true;

    setIsPreviewLoading(true);
    setPreviewError(null);

    const previewUrl = (() => {
      const params = new URLSearchParams();
      params.set("url", safePdfUrl);
      params.set("mode", "preview");
      if (pubId) params.set("pubId", pubId);
      if (domain) params.set("domain", domain);
      if (title) params.set("title", title.slice(0, 260));
      if (safeOfficialUrl) params.set("officialUrl", safeOfficialUrl);
      return `/api/bps/pdf?${params.toString()}`;
    })();

    fetch(previewUrl, { signal: controller.signal })
      .then(async (res) => {
        const contentType = res.headers.get("content-type") ?? "";
        if (!res.ok || !contentType.toLowerCase().includes("pdf")) {
          let message = "Gagal memuat pratinjau PDF publikasi BPS.";
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) message = errJson.error;
          } catch {
            // Keep default Indonesian error message
          }
          throw new Error(message);
        }
        const blob = await res.blob();
        if (!active) return;
        const createdUrl = URL.createObjectURL(blob);
        if (previewBlobRef.current) {
          URL.revokeObjectURL(previewBlobRef.current);
        }
        previewBlobRef.current = createdUrl;
        setPreviewBlobUrl(createdUrl);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        setPreviewError(
          err instanceof Error ? err.message : "Gagal memuat pratinjau PDF publikasi BPS.",
        );
      })
      .finally(() => {
        if (active && !controller.signal.aborted) {
          setIsPreviewLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [mode, safePdfUrl, pubId, domain, title, safeOfficialUrl, previewAttempt]);

  const loadExtractedText = async (searchQuery: string) => {
    if (!safePdfUrl) return;
    setIsLoadingText(true);
    setTextError(null);
    try {
      const res = await fetch(buildPdfApiUrl("text", { searchQuery }));
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal membaca teks PDF.");
      }
      setTotalPages(data.totalPages ?? null);
      setPages(Array.isArray(data.pages) ? data.pages : []);
    } catch (err) {
      setTextError(err instanceof Error ? err.message : "Gagal membaca teks PDF.");
    } finally {
      setIsLoadingText(false);
    }
  };

  const loadExtractedTables = async (
    searchQuery: string,
    options?: { force?: boolean; silent?: boolean },
  ) => {
    if (!safePdfUrl) return;
    tablesAbortRef.current?.abort();
    const controller = new AbortController();
    tablesAbortRef.current = controller;
    const requestId = ++tablesRequestIdRef.current;

    if (!options?.silent) {
      setIsLoadingTables(true);
      setPollCount(0);
      setPollStoppedReason(null);
    }
    setTablesError(null);
    setHasLoadedTablesOnce(true);
    try {
      const res = await fetch(
        buildPdfApiUrl("tables", { searchQuery, force: options?.force }),
        { signal: controller.signal },
      );
      const data = await res.json();
      if (controller.signal.aborted || requestId !== tablesRequestIdRef.current) {
        return;
      }
      if (!res.ok) {
        if (options?.silent && res.status === 429) {
          setPollCount(6);
          setPollStoppedReason("rate_limit");
          return;
        }
        throw new Error(data.error || "Gagal mengekstrak tabel dari publikasi PDF.");
      }
      const nextStatus: "idle" | "indexing" | "indexed" | "failed" =
        data.status === "indexing" || data.status === "failed" || data.status === "indexed"
          ? data.status
          : data.indexed === false
            ? "indexing"
            : "indexed";
      setTableIndexStatus(nextStatus);
      setTablesFromIndex(Boolean(data.fromIndex));
      const nextTables: BpsTableResult[] = Array.isArray(data.tables) ? data.tables : [];
      setExtractedTables(nextTables);
      if (Array.isArray(data.quality)) {
        const nextQuality: Record<string, { score: number; isLowConfidence: boolean; issues: string[] }> = {};
        nextTables.forEach((tbl, idx) => {
          const q = data.quality[idx];
          if (q && typeof q.score === "number") {
            nextQuality[tbl.id] = {
              score: q.score,
              isLowConfidence: Boolean(q.isLowConfidence),
              issues: Array.isArray(q.issues) ? q.issues : [],
            };
          }
        });
        setTableQualityById(nextQuality);
      } else {
        setTableQualityById({});
      }
      setIsScannedPdf(Boolean(data.scannedPdf));
      if (nextTables.length > 0) setSelectedTableIdx(0);
      if (Array.isArray(data.catalog)) {
        setTableCatalog(data.catalog);
      }
      setTableSummary(typeof data.summary === "string" ? data.summary : null);
      setTableTotalPages(typeof data.totalPages === "number" ? data.totalPages : null);
      if (nextStatus !== "indexing") {
        setPollCount(0);
        setPollStoppedReason(null);
      }
    } catch (err) {
      if (controller.signal.aborted || requestId !== tablesRequestIdRef.current) {
        return;
      }
      setTablesError(
        err instanceof Error ? err.message : "Gagal mengekstrak tabel dari publikasi PDF.",
      );
    } finally {
      if (tablesAbortRef.current === controller) {
        tablesAbortRef.current = null;
      }
      if (!options?.silent && requestId === tablesRequestIdRef.current) {
        setIsLoadingTables(false);
      }
    }
  };

  useEffect(() => {
    if (mode !== "tables" || tableIndexStatus !== "indexing" || isLoadingTables) {
      return;
    }
    if (pollCount >= 6) {
      setPollStoppedReason((prev) => prev ?? "limit");
      return;
    }
    const timer = setTimeout(() => {
      setPollCount((c) => c + 1);
      void loadExtractedTables(tableQuery, { silent: true });
    }, 10_000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, tableIndexStatus, isLoadingTables, pollCount, tableQuery]);

  const handleExtractCatalogItem = async (entry: BpsPdfTableCatalogItem) => {
    if (!safePdfUrl || extractingCatalogPage !== null) return;
    setExtractingCatalogPage(entry.pdfPage);
    setTablesError(null);
    try {
      const res = await fetch(
        buildPdfApiUrl("tables", {
          searchQuery: entry.title,
          pageNumbers: [entry.pdfPage],
        }),
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal mengekstrak tabel dari halaman tersebut.");
      }
      const incoming: BpsTableResult[] = Array.isArray(data.tables) ? data.tables : [];
      if (incoming.length === 0) {
        toast.info(`Tidak ditemukan tabel terstruktur di halaman ${entry.pdfPage}.`);
        return;
      }
      const merged = [...extractedTables];
      let focusIdx = extractedTables.length;
      for (const tbl of incoming) {
        const existingIdx = merged.findIndex(
          (existing) => existing.title.toLowerCase() === tbl.title.toLowerCase(),
        );
        if (existingIdx >= 0) {
          merged[existingIdx] = tbl;
          focusIdx = existingIdx;
        } else {
          focusIdx = merged.length;
          merged.push(tbl);
        }
      }
      setExtractedTables(merged);
      setSelectedTableIdx(focusIdx);
      setTableCatalog((prev) =>
        prev.map((item) =>
          item.pdfPage === entry.pdfPage ? { ...item, extracted: true } : item,
        ),
      );
      toast.success(`Tabel halaman ${entry.pdfPage} berhasil diekstrak`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal mengekstrak tabel halaman tersebut.",
      );
    } finally {
      setExtractingCatalogPage(null);
    }
  };

  useEffect(() => {
    if (mode === "tables" && !hasLoadedTablesOnce && !isLoadingTables && safePdfUrl) {
      void loadExtractedTables(tableQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, hasLoadedTablesOnce, safePdfUrl]);

  if (!safePdfUrl) {
    return null;
  }

  const handleSwitchMode = (nextMode: PdfReaderMode) => {
    setMode(nextMode);
    setIsExportMenuOpen(false);
    if (nextMode === "text" && pages.length === 0 && !isLoadingText) {
      void loadExtractedText(query);
    } else if (nextMode === "tables" && !hasLoadedTablesOnce && !isLoadingTables) {
      void loadExtractedTables(tableQuery);
    }
  };

  const activeExtractedTable =
    extractedTables.length > 0
      ? extractedTables[Math.min(selectedTableIdx, extractedTables.length - 1)]
      : null;

  const activeTableQuality = activeExtractedTable
    ? tableQualityById[activeExtractedTable.id] ?? null
    : null;

  const parseTablePdfPages = (tbl: BpsTableResult): number[] => {
    const m = /\(Hal\.\s*PDF\s+(\d+)(?:\s*[-–,]\s*(\d+))?/i.exec(tbl.title);
    if (!m) return [];
    const start = Number.parseInt(m[1], 10);
    const end = m[2] ? Number.parseInt(m[2], 10) : start;
    if (!Number.isFinite(start) || start < 1) return [];
    const pagesOut: number[] = [];
    for (let p = start; p <= Math.min(end, start + 3); p++) {
      pagesOut.push(p);
    }
    return pagesOut;
  };

  const handleReextractTableWithAi = async (tbl: BpsTableResult) => {
    if (!safePdfUrl || isReextractingAi) return;
    const pageNumbers = parseTablePdfPages(tbl);
    if (pageNumbers.length === 0) {
      toast.info("Nomor halaman PDF tidak ditemukan pada judul tabel ini.");
      return;
    }
    setIsReextractingAi(true);
    try {
      const res = await fetch(
        buildPdfApiUrl("tables", {
          searchQuery: tbl.title.replace(/\s*\(Hal\.\s*PDF[^)]*\)\s*$/i, "").trim(),
          pageNumbers,
          ai: true,
        }),
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal mengekstrak ulang tabel dengan AI.");
      }
      const incoming: BpsTableResult[] = Array.isArray(data.tables) ? data.tables : [];
      if (incoming.length === 0) {
        toast.info("AI belum menemukan tabel yang lebih baik pada halaman ini.");
        return;
      }
      const replacement = incoming[0];
      const replacementQuality = Array.isArray(data.quality) ? data.quality[0] : null;
      setExtractedTables((prev) =>
        prev.map((item) => (item.id === tbl.id ? replacement : item)),
      );
      if (replacementQuality && typeof replacementQuality.score === "number") {
        setTableQualityById((prev) => ({
          ...prev,
          [replacement.id]: {
            score: replacementQuality.score,
            isLowConfidence: Boolean(replacementQuality.isLowConfidence),
            issues: Array.isArray(replacementQuality.issues) ? replacementQuality.issues : [],
          },
        }));
      }
      toast.success("Tabel berhasil diekstrak ulang dengan AI");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal mengekstrak ulang tabel dengan AI.",
      );
    } finally {
      setIsReextractingAi(false);
    }
  };

  const handleCopyExtractedTable = async (tbl: BpsTableResult) => {
    const cleanHeaders = buildUniqueExportHeaders(tbl.headers);
    const tsv = [
      cleanHeaders.join("\t"),
      ...tbl.rows.map((row) =>
        cleanHeaders
          .map((_, idx) => {
            const val = row[idx];
            return val === null || val === undefined ? "" : String(val).replace(/[\t\r\n]+/g, " ");
          })
          .join("\t"),
      ),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiedTableId(tbl.id);
      toast.success("Tabel disalin (siap tempel ke Excel / Sheets)");
      setTimeout(() => setCopiedTableId((prev) => (prev === tbl.id ? null : prev)), 1800);
    } catch {
      toast.error("Tidak dapat menyalin tabel ke papan klip.");
    }
  };

  const handleExportExtractedTable = async (
    tbl: BpsTableResult,
    format: "csv" | "xlsx" | "json",
  ) => {
    setIsExportMenuOpen(false);
    setExportingFormat(format);
    try {
      const cleanHeaders = buildUniqueExportHeaders(tbl.headers);
      const exportTitle = cleanBpsText(tbl.title) || tbl.title || title;
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format,
          title: exportTitle,
          headers: cleanHeaders,
          rows: tbl.rows,
          metadata: {
            source: "Ekstraksi Publikasi PDF BPS",
            ...(tbl.unit ? { unit: tbl.unit } : {}),
            ...(tbl.notes ? { notes: tbl.notes } : {}),
            ...(safeOfficialUrl ? { officialUrl: safeOfficialUrl } : {}),
          },
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error || `Gagal mengekspor tabel (${res.status})`);
      }
      const blob = await res.blob();
      const slug = exportTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${slug || "tabel-publikasi-bps"}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success(`Tabel ${format.toUpperCase()} berhasil diunduh`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengunduh tabel.");
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Pembaca PDF: ${title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/70 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-[16px] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-2.5 border-b border-[var(--border-subtle)] px-4 py-3 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="min-w-0 flex-1 truncate text-sm font-bold text-[var(--text-primary)] sm:text-base">
              {title}
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pembaca PDF"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[10px] bg-[var(--bg-elevated)] text-[var(--text-primary)] transition hover:bg-[var(--bg-app)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="Mode pembaca PDF" className="inline-flex rounded-[10px] bg-[var(--bg-elevated)] p-1">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "preview"}
                onClick={() => handleSwitchMode("preview")}
                className={`min-h-[44px] cursor-pointer rounded-[8px] px-3 text-xs font-semibold transition ${FOCUS} ${
                  mode === "preview"
                    ? "bg-[#003c80] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Pratinjau PDF
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "text"}
                onClick={() => handleSwitchMode("text")}
                className={`min-h-[44px] cursor-pointer rounded-[8px] px-3 text-xs font-semibold transition ${FOCUS} ${
                  mode === "text"
                    ? "bg-[#003c80] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Baca Teks
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "tables"}
                onClick={() => handleSwitchMode("tables")}
                className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-xs font-semibold transition ${FOCUS} ${
                  mode === "tables"
                    ? "bg-[#003c80] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Ekstrak Tabel{extractedTables.length > 0 ? ` (${extractedTables.length})` : ""}
                </span>
              </button>
            </div>
            <a
              href={safePdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)]"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              Unduh
            </a>
          </div>
        </div>

        {mode === "preview" ? (
          <div className="relative min-h-0 flex-1 bg-[var(--bg-app)] p-2 sm:p-4">
            {isPreviewLoading && (
              <div className="pointer-events-none absolute inset-2 z-10 flex flex-col items-center justify-center gap-2 rounded-[10px] bg-[var(--bg-surface)]/95 text-xs text-[var(--text-secondary)] sm:inset-4">
                <Loader2 className="h-5 w-5 animate-spin text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                <span>Memuat pratinjau PDF publikasi BPS...</span>
              </div>
            )}
            {previewError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center">
                <p className="max-w-md text-sm font-semibold text-[var(--text-primary)]">
                  Pratinjau PDF tidak dapat dimuat
                </p>
                <p className="max-w-md text-xs text-[var(--text-secondary)]">
                  {previewError}
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewAttempt((n) => n + 1)}
                    className={BTN_PRIMARY}
                  >
                    Coba Lagi
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchMode("tables")}
                    className={BTN_NEUTRAL}
                  >
                    <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Ekstrak Tabel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchMode("text")}
                    className={BTN_NEUTRAL}
                  >
                    Coba Mode Baca Teks
                  </button>
                  {safeOfficialUrl && (
                    <a
                      href={safeOfficialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={BTN_NEUTRAL}
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      Buka Halaman BPS
                    </a>
                  )}
                </div>
              </div>
            ) : previewBlobUrl ? (
              <iframe
                src={previewBlobUrl}
                title={title}
                className="h-full w-full rounded-[10px] border border-[var(--border-subtle)] bg-white"
              />
            ) : null}
          </div>
        ) : mode === "text" ? (
          <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-app)] p-4 sm:p-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadExtractedText(query);
              }}
              className="mb-4 flex gap-2"
            >
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari kata kunci atau angka di dalam PDF..."
                className={`${INPUT} flex-1`}
              />
              <button
                type="submit"
                disabled={isLoadingText}
                className={BTN_PRIMARY}
              >
                {isLoadingText ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Cari
              </button>
            </form>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
              {totalPages !== null && !isLoadingText && !textError && (
                <p className="text-xs text-[var(--text-secondary)]">
                  Menampilkan {pages.length} halaman paling relevan dari total {totalPages} halaman.
                </p>
              )}
              {isLoadingText && (
                <div className="flex items-center gap-2 rounded-[12px] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#003c80]" aria-hidden="true" />
                  Mengekstrak teks dokumen PDF...
                </div>
              )}
              {textError && (
                <div className="rounded-[12px] bg-red-500/10 p-4 text-xs text-red-700 dark:text-red-300">
                  {textError}
                </div>
              )}
              {!isLoadingText &&
                !textError &&
                pages.map((p) => (
                  <div
                    key={p.page}
                    className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                  >
                    <p className="mb-2 text-xs font-bold text-[#003c80] dark:text-sky-300">
                      Halaman {p.page}
                    </p>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-primary)]">
                      {p.text}
                    </p>
                  </div>
                ))}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-app)] p-4 sm:p-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadExtractedTables(tableQuery);
              }}
              className="mb-4 flex gap-2"
            >
              <input
                type="text"
                value={tableQuery}
                onChange={(e) => setTableQuery(e.target.value)}
                placeholder="Cari topik atau nomor tabel dalam publikasi (mis. IPM, kemiskinan, Tabel 2.1)..."
                aria-label="Kata kunci ekstraksi tabel publikasi"
                className={`${INPUT} flex-1`}
              />
              <button
                type="submit"
                disabled={isLoadingTables}
                className={BTN_PRIMARY}
              >
                {isLoadingTables ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Ekstrak
              </button>
            </form>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
              {isLoadingTables && (
                <div className="flex items-center gap-2.5 rounded-[12px] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                  <span>Memindai daftar tabel dan mengekstrak data dari publikasi PDF...</span>
                </div>
              )}

              {tablesError && !isLoadingTables && (
                <div className="space-y-3 rounded-[12px] bg-red-500/10 p-4 text-xs text-red-700 dark:text-red-300">
                  <p>{tablesError}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void loadExtractedTables(tableQuery)}
                      className={BTN_PRIMARY}
                    >
                      Coba Lagi
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchMode("text")}
                      className={BTN_NEUTRAL}
                    >
                      Lihat di Baca Teks
                    </button>
                  </div>
                </div>
              )}

              {!isLoadingTables && !tablesError && (tableSummary || tableTotalPages !== null) && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                  <span>
                    {tableSummary ||
                      `Ditemukan ${extractedTables.length} tabel dari ${tableTotalPages ?? 0} halaman publikasi.`}
                    {tablesFromIndex ? " · dari pra-indeks" : ""}
                  </span>
                  {tableIndexStatus === "indexed" && (
                    <button
                      type="button"
                      onClick={() => void loadExtractedTables(tableQuery, { force: true })}
                      className="cursor-pointer font-semibold text-[#003c80] underline-offset-2 hover:underline dark:text-sky-300"
                    >
                      Perbarui indeks
                    </button>
                  )}
                </div>
              )}

              {!isLoadingTables && !tablesError && tableIndexStatus === "indexing" && (
                <div className="flex flex-col items-center gap-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-center text-xs text-[var(--text-secondary)]">
                  {pollStoppedReason ? (
                    <Clock className="h-5 w-5 text-[#c25700] dark:text-amber-300" aria-hidden="true" />
                  ) : (
                    <Loader2 className="h-5 w-5 animate-spin text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                  )}
                  <div className="space-y-1">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {pollStoppedReason === "rate_limit"
                        ? "Pemeriksaan otomatis dijeda sementara (batas permintaan tercapai)"
                        : pollStoppedReason === "limit"
                          ? "Pemeriksaan otomatis dihentikan setelah 6 kali percobaan"
                          : "Pra-indeks tabel sedang disiapkan di latar belakang"}
                    </p>
                    <p className="max-w-md">
                      {pollStoppedReason
                        ? "Indeks mungkin masih berjalan di latar belakang. Tekan \"Cek Status\" untuk memeriksa ulang, atau \"Ekstrak Sekarang\" untuk memproses langsung."
                        : "Proses utama chat tetap berjalan cepat tanpa menunggu unduhan PDF. Anda dapat menutup tab ini, atau menekan tombol di bawah untuk mengekstrak sekarang."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void loadExtractedTables(tableQuery, { force: true })}
                      className={BTN_PRIMARY}
                    >
                      <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Ekstrak Sekarang
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadExtractedTables(tableQuery)}
                      className={BTN_NEUTRAL}
                    >
                      Cek Status
                    </button>
                  </div>
                </div>
              )}

              {!isLoadingTables && !tablesError && tableIndexStatus === "failed" && (
                <div className="flex flex-col items-center gap-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-center text-xs text-[var(--text-secondary)]">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Pra-indeks otomatis belum tersedia untuk publikasi ini.
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadExtractedTables(tableQuery, { force: true })}
                    className={BTN_PRIMARY}
                  >
                    <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Ekstrak Sekarang
                  </button>
                </div>
              )}

              {/* Daftar Tabel Publikasi (untuk memilih & mengekstrak tabel lain berdasarkan halaman) */}
              {!isLoadingTables && tableCatalog.length > 0 && (
                <details className="group rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1 text-xs">
                  <summary
                    className={`flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 font-semibold text-[var(--text-primary)] [&::-webkit-details-marker]:hidden ${FOCUS}`}
                  >
                    <span>Daftar Tabel dalam Publikasi ({tableCatalog.length})</span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-200 group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <ul className="mt-1 mb-3 max-h-56 space-y-1.5 overflow-y-auto border-t border-[var(--border-subtle)] pt-2.5 pr-1">
                    {tableCatalog.map((entry, idx) => {
                      const isExtractingThis = extractingCatalogPage === entry.pdfPage;
                      return (
                        <li
                          key={`${entry.number ?? idx}-${entry.pdfPage}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--bg-app)] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="leading-snug text-[var(--text-primary)]">
                              {entry.number && (
                                <span className="font-semibold">Tabel {entry.number} </span>
                              )}
                              <span>{entry.title}</span>
                            </p>
                            <p className="mt-0.5 text-[11px] tabular-nums text-[var(--text-secondary)]">
                              Hal. PDF {entry.pdfPage}
                              {entry.section ? ` · ${entry.section}` : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={extractingCatalogPage !== null}
                            onClick={() => void handleExtractCatalogItem(entry)}
                            className={`${entry.extracted ? BTN_NEUTRAL : BTN_PRIMARY} shrink-0`}
                          >
                            {isExtractingThis ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{entry.extracted ? "Ekstrak Ulang" : "Ekstrak"}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}

              {/* Selector chip jika lebih dari 1 tabel terekstrak */}
              {!isLoadingTables && extractedTables.length > 1 && (
                <div
                  role="tablist"
                  aria-label="Pilih tabel terekstrak"
                  className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5 sm:flex-wrap"
                >
                  {extractedTables.map((tbl, idx) => {
                    const isSelected = idx === Math.min(selectedTableIdx, extractedTables.length - 1);
                    return (
                      <button
                        key={tbl.id || idx}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setSelectedTableIdx(idx)}
                        className={`${CHIP} ${isSelected ? CHIP_ON : CHIP_OFF}`}
                      >
                        {formatShortExtractedTableLabel(tbl.title, idx)}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Pratinjau tabel aktif lengkap + salin TSV + menu Unduh CSV/Excel/JSON */}
              {!isLoadingTables && activeExtractedTable && (
                <section
                  aria-label="Tabel hasil ekstraksi publikasi PDF"
                  className="space-y-3 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5"
                >
                  <div>
                    <h4 className="text-sm font-semibold leading-snug text-[var(--text-primary)]">
                      {cleanBpsText(activeExtractedTable.title) || activeExtractedTable.title}
                    </h4>
                    <p className="mt-1 text-xs tabular-nums text-[var(--text-secondary)]">
                      {[
                        activeExtractedTable.unit ? `Satuan: ${activeExtractedTable.unit}` : null,
                        `${activeExtractedTable.rows.length} baris`,
                        `${activeExtractedTable.headers.length} kolom`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>

                  {(activeTableQuality?.isLowConfidence || isScannedPdf) && (
                    <p className="rounded-[10px] bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                      {isScannedPdf
                        ? "PDF ini terindikasi hasil scan (teks minim). Gunakan Ekstrak Ulang AI jika angka kurang lengkap."
                        : `Perlu dicek (${Math.round((activeTableQuality?.score ?? 0) * 100)}%): ${
                            activeTableQuality?.issues.join(" ") || "struktur tabel mungkin kurang rapi."
                          }`}
                    </p>
                  )}

                  {/* Baris aksi terpisah agar tidak menimpa judul */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyExtractedTable(activeExtractedTable)}
                      className={BTN_NEUTRAL}
                    >
                      {copiedTableId === activeExtractedTable.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {copiedTableId === activeExtractedTable.id ? "Tersalin" : "Salin Tabel"}
                      </span>
                    </button>

                    {parseTablePdfPages(activeExtractedTable).length > 0 && (
                      <button
                        type="button"
                        disabled={isReextractingAi}
                        onClick={() => void handleReextractTableWithAi(activeExtractedTable)}
                        className={BTN_NEUTRAL}
                      >
                        {isReextractingAi ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                        )}
                        <span>{isReextractingAi ? "Memproses..." : "Ekstrak Ulang AI"}</span>
                      </button>
                    )}

                    <div ref={exportMenuRef} className="relative">
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={isExportMenuOpen}
                        disabled={exportingFormat !== null}
                        onClick={() => setIsExportMenuOpen((v) => !v)}
                        className={BTN_NEUTRAL}
                      >
                        {exportingFormat ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Unduh</span>
                        <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
                      </button>

                      {isExportMenuOpen && (
                        <div
                          role="menu"
                          aria-label="Format unduhan tabel PDF"
                          className={`${FLOATING} absolute left-0 z-20 mt-1.5 w-44 p-1.5`}
                        >
                          {(
                            [
                              { fmt: "csv", label: "CSV (.csv)" },
                              { fmt: "xlsx", label: "Excel (.xlsx)" },
                              { fmt: "json", label: "JSON (.json)" },
                            ] as const
                          ).map(({ fmt, label }) => (
                            <button
                              key={fmt}
                              type="button"
                              role="menuitem"
                              onClick={() =>
                                void handleExportExtractedTable(activeExtractedTable, fmt)
                              }
                              className={`flex min-h-[44px] w-full cursor-pointer items-center rounded-[10px] px-3 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] ${FOCUS}`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="max-h-[46vh] overflow-auto rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-app)]">
                    <table className="w-full border-collapse text-left text-xs tabular-nums">
                      <thead className="sticky top-0 z-10 bg-[var(--bg-elevated)] font-semibold text-[var(--text-primary)]">
                        <tr>
                          {activeExtractedTable.headers.map((header, hIdx) => (
                            <th
                              key={hIdx}
                              className={`border-b border-[var(--border-subtle)] px-3 py-2.5 whitespace-nowrap ${
                                hIdx === 0 ? "text-left" : "text-right"
                              }`}
                            >
                              {cleanBpsText(header) || header}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeExtractedTable.rows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className="border-t border-[var(--border-subtle)] odd:bg-[var(--bg-surface)] even:bg-[var(--bg-elevated)]/40"
                          >
                            {activeExtractedTable.headers.map((_, cIdx) => {
                              const cell = row[cIdx];
                              const display =
                                cell === null || cell === undefined || cell === ""
                                  ? "-"
                                  : String(cell);
                              return (
                                <td
                                  key={cIdx}
                                  className={`px-3 py-2 text-[var(--text-primary)] ${
                                    cIdx === 0 ? "font-medium" : "text-right"
                                  }`}
                                >
                                  {display}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {activeExtractedTable.notes && (
                    <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                      {activeExtractedTable.notes}
                    </p>
                  )}
                </section>
              )}

              {!isLoadingTables &&
                !tablesError &&
                hasLoadedTablesOnce &&
                tableIndexStatus === "indexed" &&
                !activeExtractedTable && (
                <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-center text-xs text-[var(--text-secondary)]">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Belum ada tabel terstruktur yang cocok dengan kata kunci tersebut.
                  </p>
                  <p className="mt-1">
                    Coba kata kunci lain, pilih salah satu entri di Daftar Tabel, atau periksa tab Baca Teks.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function InfographicLightboxModal({
  title,
  imageUrl,
  officialUrl,
  ariaPrefix = "Infografis",
  onClose,
}: {
  title: string;
  imageUrl: string;
  officialUrl?: string;
  ariaPrefix?: string;
  onClose: () => void;
}) {
  const safeImageUrl = sanitizeClientImageUrl(imageUrl);
  const safeOfficialUrl = sanitizeBpsHref(officialUrl);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (!safeImageUrl) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${ariaPrefix}: ${title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/75 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[16px] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3 sm:px-6">
          <h3 className="min-w-0 flex-1 truncate text-sm font-bold text-[var(--text-primary)] sm:text-base">
            {title}
          </h3>
          <div className="flex items-center gap-2">
            {safeOfficialUrl && (
              <a
                href={safeOfficialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Halaman Konten
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup infografis"
              className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-[10px] bg-[var(--bg-elevated)] text-[var(--text-primary)] transition hover:bg-[var(--bg-app)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[var(--bg-app)] p-4 sm:p-6">
          <img
            src={safeImageUrl}
            alt={title}
            referrerPolicy="no-referrer"
            className="max-h-[74vh] w-auto max-w-full rounded-[12px] object-contain shadow-md"
          />
        </div>
      </div>
    </div>
  );
}

export function ResourceCards({ resources }: ResourceCardsProps) {
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [activePdf, setActivePdf] = useState<{
    title: string;
    pdfUrl: string;
    pubId?: string;
    domain?: string;
    officialUrl?: string;
    initialMode?: PdfReaderMode;
  } | null>(null);
  const [activeInfographic, setActiveInfographic] = useState<{
    title: string;
    imageUrl: string;
    officialUrl?: string;
  } | null>(null);

  useEffect(() => {
    setKindFilter("all");
  }, [resources]);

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
          indikator makro untuk menampilkan daftar dokumen BPS di sini.
        </p>
      </div>
    );
  }

  const showFilterBar = availableKinds.size > 1;

  return (
    <div className="space-y-5">
      {showFilterBar && (
        <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5 sm:flex-wrap sm:gap-2.5">
          <button
            type="button"
            onClick={() => setKindFilter("all")}
            className={`inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-[10px] px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] sm:px-4 ${
              kindFilter === "all"
                ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                : "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--surface-shadow)] hover:bg-[var(--bg-elevated)]"
            }`}
          >
            Semua ({resources.length})
          </button>
          {(["publication", "pressrelease", "infographic", "indicator", "search"] as const).map((kind) => {
            const count = availableKinds.get(kind);
            if (!count) return null;
            const meta = KIND_META[kind];
            return (
              <button
                key={kind}
                type="button"
                onClick={() => setKindFilter(kind)}
                className={`inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-[10px] px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] sm:px-4 ${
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

      <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2">
        {filtered.map((item, idx) => {
          const meta = KIND_META[item.kind] ?? KIND_META.search;
          const Icon = meta.icon;
          const displayTitle = cleanBpsText(item.title) || item.title;
          const displayAbstract = item.abstract ? cleanBpsText(item.abstract) : "";
          const safeCoverUrl = buildBpsCoverProxyUrl({
            coverUrl: item.coverUrl,
            pubId: item.id,
            domain: item.domain,
            title: displayTitle,
            kind: item.kind,
          });
          const safePdfUrl = sanitizeBpsHref(item.pdfUrl);
          const safeSlideUrl = sanitizeBpsHref(item.slideUrl);
          const safeOfficialUrl = sanitizeBpsHref(item.officialUrl);

          return (
            <article
              key={`${item.kind}-${item.id}-${idx}`}
              className="group flex flex-col justify-between rounded-[16px] bg-[var(--bg-surface)] p-4 shadow-[var(--surface-shadow)] transition hover:shadow-md sm:p-6"
            >
              <div>
                <ResourceCover
                  coverUrl={item.coverUrl}
                  pubId={item.id}
                  domain={item.domain}
                  title={displayTitle}
                  kind={item.kind}
                  onPreviewClick={
                    item.kind === "infographic" && safeCoverUrl
                      ? () =>
                          setActiveInfographic({
                            title: displayTitle,
                            imageUrl: safeCoverUrl,
                            officialUrl: safeOfficialUrl,
                          })
                      : safePdfUrl
                        ? () =>
                            setActivePdf({
                              title: displayTitle,
                              pdfUrl: safePdfUrl,
                              pubId: item.id,
                              domain: item.domain,
                              officialUrl: safeOfficialUrl,
                            })
                        : safeCoverUrl
                          ? () =>
                              setActiveInfographic({
                                title: displayTitle,
                                imageUrl: safeCoverUrl,
                                officialUrl: safeOfficialUrl,
                              })
                          : undefined
                  }
                />

                <div className="min-w-0">
                  <h3 className="text-sm font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[#003c80] dark:group-hover:text-sky-300">
                    {displayTitle}
                  </h3>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[13.5px] text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-primary)]">
                      <Icon className={`h-3.5 w-3.5 ${meta.iconClass}`} aria-hidden="true" />
                      {meta.label}
                    </span>
                    {(item.domainName || item.domain) && (
                      <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-medium text-[var(--text-secondary)]">
                        Wilayah: {formatRegionLabel(item.domain, item.domainName)}
                      </span>
                    )}
                    {item.size && (
                      <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 text-[13px] tabular-nums text-[var(--text-secondary)]">
                        {item.size}
                      </span>
                    )}
                  </div>
                </div>

                {item.kind === "indicator" &&
                  item.value !== undefined &&
                  item.value !== null &&
                  String(item.value).trim() !== "" && (
                    <div className="mt-4 flex items-baseline gap-2.5 rounded-[10px] bg-[var(--bg-elevated)] px-4 py-3">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-[#5dab2c]"
                        aria-hidden="true"
                      />
                      <span className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
                        {item.value}
                      </span>
                      {item.unit && (
                        <span className="text-xs font-medium text-[var(--text-secondary)]">
                          {item.unit}
                        </span>
                      )}
                    </div>
                  )}

                {displayAbstract && (
                  <p className="mt-3.5 line-clamp-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {displayAbstract}
                  </p>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pt-3">
                <div className="flex flex-wrap items-center gap-3 text-[13.5px] text-[var(--text-secondary)]">
                  {item.date && (
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                      {item.date}
                    </span>
                  )}
                  {item.issn && <span className="tabular-nums">ISSN {item.issn}</span>}
                  {!item.issn && item.katNo && (
                    <span className="tabular-nums">Kat. {item.katNo}</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {item.kind === "infographic" && safeCoverUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveInfographic({
                          title: displayTitle,
                          imageUrl: safeCoverUrl,
                          officialUrl: safeOfficialUrl,
                        })
                      }
                      className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[#6d28d9] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#5b21b6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Lihat Gambar
                    </button>
                  )}
                  {safePdfUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setActivePdf({
                          title: displayTitle,
                          pdfUrl: safePdfUrl,
                          pubId: item.id,
                          domain: item.domain,
                          officialUrl: safeOfficialUrl,
                          initialMode: "preview",
                        })
                      }
                      className={BTN_PRIMARY}
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Baca PDF
                    </button>
                  )}
                  {safePdfUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setActivePdf({
                          title: displayTitle,
                          pdfUrl: safePdfUrl,
                          pubId: item.id,
                          domain: item.domain,
                          officialUrl: safeOfficialUrl,
                          initialMode: "tables",
                        })
                      }
                      className={BTN_NEUTRAL}
                    >
                      <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Ekstrak Tabel
                    </button>
                  )}
                  {safePdfUrl && (
                    <a
                      href={safePdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                    >
                      <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                      Unduh PDF
                    </a>
                  )}
                  {safeSlideUrl && (
                    <a
                      href={safeSlideUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                    >
                      <Presentation className="h-3.5 w-3.5 text-[#c25700] dark:text-orange-300" aria-hidden="true" />
                      Slide
                    </a>
                  )}
                  {safeOfficialUrl && (
                    <a
                      href={safeOfficialUrl}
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

      {activePdf && (
        <PdfReaderModal
          title={activePdf.title}
          pdfUrl={activePdf.pdfUrl}
          pubId={activePdf.pubId}
          domain={activePdf.domain}
          officialUrl={activePdf.officialUrl}
          initialMode={activePdf.initialMode}
          onClose={() => setActivePdf(null)}
        />
      )}

      {activeInfographic && (
        <InfographicLightboxModal
          title={activeInfographic.title}
          imageUrl={activeInfographic.imageUrl}
          officialUrl={activeInfographic.officialUrl}
          onClose={() => setActiveInfographic(null)}
        />
      )}
    </div>
  );
}
