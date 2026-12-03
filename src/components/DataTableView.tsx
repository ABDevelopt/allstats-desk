"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Code2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Search,
  Share2,
  Table2,
  X,
} from "lucide-react";
import type { BpsTableResult } from "@/lib/bps/types";

interface DataTableViewProps {
  tables: BpsTableResult[];
}

type SortDirection = "asc" | "desc" | null;

interface SortState {
  columnIndex: number;
  direction: SortDirection;
}

const SOURCE_LABELS: Record<BpsTableResult["source"], string> = {
  webapi: "Web API BPS",
  dynamic: "Web API BPS (Dinamis)",
  scraper: "Portal bps.go.id",
  "publication-pdf": "Dari Publikasi PDF",
  yearbook: "Web API BPS (Buku Tahunan)",
};

/**
 * Parses numeric strings (including Indonesian/international thousands/decimal
 * formatting such as "1.234,56" or "1,234.56") while ignoring non-numeric text.
 */
export function parseNumericValue(cell: string | number | null | undefined): number | null {
  if (typeof cell === "number") {
    return Number.isFinite(cell) ? cell : null;
  }
  if (cell === null || cell === undefined) return null;

  const trimmed = String(cell).trim();
  if (!trimmed || trimmed === "-" || trimmed === "–" || trimmed.toLowerCase() === "n/a") {
    return null;
  }

  // Strip optional trailing percent sign and spaces
  const cleaned = trimmed.replace(/\s*%$/, "").trim();
  if (!/^-?[\d.,]+$/.test(cleaned)) {
    return null;
  }

  // Detect Indonesian vs English separators
  const hasDot = cleaned.includes(".");
  const hasComma = cleaned.includes(",");

  let normalized = cleaned;
  if (hasDot && hasComma) {
    // Whichever appears last is the decimal separator
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = cleaned.split(",");
    // e.g. "9,03" -> decimal; "1,234,567" -> thousands
    if (parts.length === 2 && parts[1].length !== 3) {
      normalized = cleaned.replace(",", ".");
    } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3) {
      // Ambiguous like "1,234": treat as thousands unless leading zero "0,123"
      normalized = parts[0] === "0" ? cleaned.replace(",", ".") : cleaned.replace(",", "");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (hasDot) {
    const parts = cleaned.split(".");
    if (parts.length > 2) {
      normalized = cleaned.replace(/\./g, "");
    }
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function makeUniqueHeaderKeys(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((header, idx) => {
    const base = header.trim() || `Kolom_${idx + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });
}

function stripHtmlTags(text: string): string {
  return text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function slugifyFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "data-bps";
}

function extractFilenameFromHeader(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(header);
  return plainMatch?.[1]?.trim() || fallback;
}

export function DataTableView({ tables }: DataTableViewProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortState, setSortState] = useState<SortState>({ columnIndex: -1, direction: null });
  const [exportingFormat, setExportingFormat] = useState<"csv" | "json" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [freezeColumns, setFreezeColumns] = useState(true);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedIndex(0);
    setSearchQuery("");
    setSortState({ columnIndex: -1, direction: null });
    setExportError(null);
    setDownloadMenuOpen(false);
  }, [tables]);

  useEffect(() => {
    if (!downloadMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(event.target as Node)) {
        setDownloadMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDownloadMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [downloadMenuOpen]);

  const activeTable = tables[selectedIndex] ?? tables[0];

  const numericColumns = useMemo(() => {
    if (!activeTable) return [] as boolean[];
    return activeTable.headers.map((_, colIdx) => {
      let nonEmpty = 0;
      let numericCount = 0;
      for (const row of activeTable.rows) {
        const val = row[colIdx];
        if (val === null || val === undefined || String(val).trim() === "") continue;
        nonEmpty += 1;
        if (parseNumericValue(val) !== null) {
          numericCount += 1;
        }
      }
      return nonEmpty > 0 && numericCount / nonEmpty >= 0.6;
    });
  }, [activeTable]);

  const filteredAndSortedRows = useMemo(() => {
    if (!activeTable) return [];

    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? activeTable.rows.filter((row) =>
          row.some((cell) =>
            cell !== null && cell !== undefined && String(cell).toLowerCase().includes(q)
          )
        )
      : activeTable.rows;

    if (sortState.columnIndex < 0 || !sortState.direction) {
      return filtered;
    }

    const colIdx = sortState.columnIndex;
    const dir = sortState.direction === "asc" ? 1 : -1;
    const isNumCol = numericColumns[colIdx] ?? false;

    return [...filtered].sort((rowA, rowB) => {
      const a = rowA[colIdx];
      const b = rowB[colIdx];

      const aEmpty = a === null || a === undefined || String(a).trim() === "";
      const bEmpty = b === null || b === undefined || String(b).trim() === "";
      if (aEmpty && bEmpty) return 0;
      if (aEmpty) return 1;
      if (bEmpty) return -1;

      if (isNumCol) {
        const numA = parseNumericValue(a);
        const numB = parseNumericValue(b);
        if (numA !== null && numB !== null) {
          return (numA - numB) * dir;
        }
      }

      return (
        String(a).localeCompare(String(b), "id", {
          numeric: true,
          sensitivity: "base",
        }) * dir
      );
    });
  }, [activeTable, searchQuery, sortState, numericColumns]);

  const handleToggleSort = (colIdx: number) => {
    setSortState((prev) => {
      if (prev.columnIndex !== colIdx) {
        return { columnIndex: colIdx, direction: "asc" };
      }
      if (prev.direction === "asc") {
        return { columnIndex: colIdx, direction: "desc" };
      }
      return { columnIndex: -1, direction: null };
    });
  };

  const handleExport = async (format: "csv" | "json") => {
    if (!activeTable) return;
    setExportingFormat(format);
    setExportError(null);

    try {
      const uniqueHeaders = makeUniqueHeaderKeys(activeTable.headers);
      const rowRecords: Record<string, string | number | null>[] = filteredAndSortedRows.map(
        (row) => {
          const record: Record<string, string | number | null> = {};
          uniqueHeaders.forEach((header, idx) => {
            record[header] = row[idx] ?? null;
          });
          return record;
        }
      );

      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format,
          title: activeTable.title,
          headers: uniqueHeaders,
          rows: rowRecords,
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error || `Gagal mengekspor data (${res.status})`);
      }

      const blob = await res.blob();
      const fallbackName = `${slugifyFilename(activeTable.title)}.${format}`;
      const filename = extractFilenameFromHeader(
        res.headers.get("Content-Disposition"),
        fallbackName
      );

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berkas ${format.toUpperCase()} siap diunduh`, {
        description: filename,
      });
    } catch (error) {
      const errMsg =
        error instanceof Error ? error.message : "Terjadi kesalahan saat mengekspor data.";
      setExportError(errMsg);
      toast.error("Gagal mengekspor tabel", { description: errMsg });
    } finally {
      setExportingFormat(null);
      setDownloadMenuOpen(false);
    }
  };

  const handleShare = async () => {
    if (!activeTable) return;
    const shareTitle = stripHtmlTags(activeTable.title);
    const shareUrl =
      activeTable.officialUrl || (typeof window !== "undefined" ? window.location.href : "");
    const shareText = `${shareTitle} (${SOURCE_LABELS[activeTable.source]})`;

    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        toast.success("Tautan tabel berhasil dibagikan");
        return;
      }

      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl ? `${shareTitle}\n${shareUrl}` : shareTitle);
        toast.success("Tautan tabel disalin ke papan klip", {
          description: shareTitle,
        });
        return;
      }

      toast.info("Salin tautan dari bilah alamat peramban untuk membagikan tabel.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      toast.error("Gagal membagikan tautan tabel");
    }
  };

  if (tables.length === 0 || !activeTable) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[16px] bg-[var(--bg-surface)] px-6 py-14 text-center shadow-[var(--surface-shadow)]">
        <Table2 className="mb-3 h-9 w-9 text-[var(--text-secondary)] opacity-60" aria-hidden="true" />
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Belum ada tabel statistik untuk ditampilkan
        </p>
        <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
          Tanyakan data angka atau indikator statistik kepada Allstats Desk untuk menampilkan
          tabel interaktif, penyaringan, pengurutan, dan ekspor CSV/JSON.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {tables.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Pilih tabel statistik">
          {tables.map((tbl, idx) => {
            const isSelected = idx === selectedIndex;
            return (
              <button
                key={`${tbl.id}-${idx}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setSelectedIndex(idx);
                  setSearchQuery("");
                  setSortState({ columnIndex: -1, direction: null });
                  setExportError(null);
                  setDownloadMenuOpen(false);
                }}
                className={`inline-flex min-h-[44px] max-w-full cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-left text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f630e] ${
                  isSelected
                    ? "bg-[#1f630e] text-white shadow-sm"
                    : "bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-surface)] hover:shadow-[var(--surface-shadow)]"
                }`}
              >
                <span className="max-w-[240px] truncate">{stripHtmlTags(tbl.title)}</span>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[11px] ${
                    isSelected
                      ? "bg-white/20 text-white"
                      : "bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                  }`}
                >
                  {tbl.rows.length}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="rounded-[16px] bg-[var(--bg-surface)] p-4 shadow-[var(--surface-shadow)] sm:p-6">
        {/* Official BPS Table Header & Action Toolbar */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <h3 className="text-base font-bold leading-snug text-[#1f630e] dark:text-lime-300 sm:text-xl">
              {stripHtmlTags(activeTable.title)}
            </h3>

            {activeTable.updatedAt && (
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Terakhir Diperbarui :{" "}
                <span className="font-semibold text-[var(--text-primary)]">
                  {activeTable.updatedAt}
                </span>
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-primary)]">
                <span
                  className="h-2 w-2 rounded-full bg-[#1f630e] dark:bg-lime-400"
                  aria-hidden="true"
                />
                {SOURCE_LABELS[activeTable.source]}
              </span>
              {(activeTable.domainName || activeTable.domain) && (
                <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                  {activeTable.domainName ??
                    (activeTable.domain === "all"
                      ? "Semua Domain BPS"
                      : `Domain ${activeTable.domain}`)}
                </span>
              )}
              {activeTable.subject && (
                <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 text-[var(--text-secondary)]">
                  {activeTable.subject}
                </span>
              )}
              {activeTable.unit && (
                <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                  <span
                    className="h-2 w-2 rounded-full bg-[#eb891b]"
                    aria-hidden="true"
                  />
                  Satuan: {activeTable.unit}
                </span>
              )}
            </div>

            {activeTable.apiEndpoint && (
              <p className="break-all font-mono text-[11px] text-[var(--text-secondary)]">
                Endpoint Web API: {activeTable.apiEndpoint}
              </p>
            )}
          </div>

          {/* BPS Action Buttons: Unduh (Orange Pull-down), JSON (Sky Blue), Bagikan, Halaman Konten */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div ref={downloadMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={downloadMenuOpen}
                onClick={() => setDownloadMenuOpen((prev) => !prev)}
                disabled={exportingFormat !== null || filteredAndSortedRows.length === 0}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[10px] bg-[#eb891b] px-4 py-2 text-xs font-bold text-[#111111] shadow-sm transition hover:bg-[#d97b12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#135208] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700 dark:disabled:bg-slate-700 dark:disabled:text-slate-200"
              >
                {exportingFormat === "csv" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Unduh</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                    downloadMenuOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {downloadMenuOpen && (
                <div
                  role="menu"
                  aria-label="Opsi unduhan tabel"
                  className="absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-[12px] bg-[var(--bg-surface)] p-1.5 shadow-[var(--surface-shadow)] ring-1 ring-black/10 dark:ring-white/15"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExport("csv")}
                    className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                  >
                    <Download className="h-4 w-4 text-[#1f630e] dark:text-lime-300" aria-hidden="true" />
                    <span>Unduh CSV (UTF-8)</span>
                  </button>
                  {activeTable.excelUrl && (
                    <a
                      role="menuitem"
                      href={activeTable.excelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setDownloadMenuOpen(false)}
                      className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-[#1f630e] dark:text-lime-300" aria-hidden="true" />
                      <span>Excel Resmi BPS</span>
                    </a>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleExport("json")}
              disabled={exportingFormat !== null || filteredAndSortedRows.length === 0}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[#0077b6] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#005f92] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700 dark:disabled:bg-slate-700 dark:disabled:text-slate-200"
            >
              {exportingFormat === "json" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Code2 className="h-4 w-4" aria-hidden="true" />
              )}
              <span>JSON</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f630e]"
            >
              <Share2 className="h-3.5 w-3.5 text-[#1f630e] dark:text-lime-300" aria-hidden="true" />
              <span>Bagikan</span>
            </button>

            {activeTable.officialUrl && (
              <a
                href={activeTable.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                <span>Halaman Konten</span>
              </a>
            )}
          </div>
        </div>

        {/* Search & Freeze Column Switch Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex min-w-[220px] flex-1 flex-wrap items-center gap-3">
            <div className="relative min-w-[200px] max-w-sm flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari baris, wilayah, atau nilai..."
                aria-label="Filter baris tabel"
                className="min-h-[44px] w-full rounded-[10px] bg-[var(--bg-elevated)] py-2 pl-9 pr-11 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[#1f630e]/40 dark:focus:ring-lime-400/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Bersihkan pencarian"
                  className="absolute right-0.5 top-1/2 flex h-[44px] w-[44px] -translate-y-1/2 cursor-pointer items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
              Menampilkan {filteredAndSortedRows.length} dari {activeTable.rows.length} baris
            </span>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={freezeColumns}
            onClick={() => setFreezeColumns((prev) => !prev)}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[10px] px-2 py-1 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f630e]"
          >
            <span
              className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors duration-200 ${
                freezeColumns ? "bg-[#1f630e]" : "bg-slate-400 dark:bg-slate-600"
              }`}
              aria-hidden="true"
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ${
                  freezeColumns ? "translate-x-5" : "translate-x-1"
                }`}
              />
            </span>
            <span>Freeze judul kolom</span>
          </button>
        </div>

        {exportError && (
          <p className="mt-3 rounded-[10px] bg-red-600 px-3.5 py-2.5 text-xs font-semibold text-white">
            {exportError}
          </p>
        )}

        {/* Scrollable Official BPS Green Data Table */}
        <div className="mt-3 max-h-[460px] overflow-auto rounded-[12px]">
          <table id="data-table" className="w-full border-collapse text-left text-xs">
            <thead
              className={`${
                freezeColumns ? "sticky top-0 z-20" : ""
              } bg-[#135208] text-white`}
            >
              <tr>
                {activeTable.headers.map((header, colIdx) => {
                  const isNumeric = numericColumns[colIdx];
                  const isSorted = sortState.columnIndex === colIdx;
                  const isFrozenCol = freezeColumns && colIdx === 0;
                  const SortIcon =
                    isSorted && sortState.direction === "asc"
                      ? ArrowUp
                      : isSorted && sortState.direction === "desc"
                        ? ArrowDown
                        : ArrowUpDown;

                  const cleanHeader = stripHtmlTags(header);
                  return (
                    <th
                      key={`${cleanHeader}-${colIdx}`}
                      scope="col"
                      className={`min-w-[110px] max-w-[200px] whitespace-normal bg-[#135208] px-3 py-2 align-bottom font-semibold leading-snug ${
                        isNumeric ? "text-right" : "text-left"
                      } ${isFrozenCol ? "sticky left-0 z-30" : ""}`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSort(colIdx)}
                        className={`inline-flex min-h-[44px] w-full max-w-[190px] cursor-pointer items-center gap-1.5 rounded px-1 py-1 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#eb891b] ${
                          isNumeric ? "flex-row-reverse justify-start text-right" : "text-left"
                        }`}
                      >
                        <span className="break-words">{cleanHeader}</span>
                        <SortIcon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isSorted ? "text-[#eb891b]" : "opacity-75"
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {filteredAndSortedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={Math.max(activeTable.headers.length, 1)}
                    className="bg-[var(--bg-surface)] px-4 py-8 text-center text-xs text-[var(--text-secondary)]"
                  >
                    Tidak ada baris yang cocok dengan kata kunci &ldquo;{searchQuery}&rdquo;.
                  </td>
                </tr>
              ) : (
                filteredAndSortedRows.map((row, rowIdx) => (
                  <tr
                    key={rowIdx}
                    className="group transition-colors odd:bg-[var(--bg-surface)] even:bg-[var(--bg-elevated)] hover:bg-[#e2e8f0] dark:hover:bg-[#24324a]"
                  >
                    {activeTable.headers.map((_, colIdx) => {
                      const cell = row[colIdx];
                      const isNumeric = numericColumns[colIdx];
                      const isFrozenCol = freezeColumns && colIdx === 0;
                      const displayVal =
                        cell === null || cell === undefined || cell === "" ? "-" : String(cell);

                      return (
                        <td
                          key={colIdx}
                          className={`px-3.5 py-2.5 align-top text-[var(--text-primary)] ${
                            isNumeric
                              ? "whitespace-nowrap text-right font-mono tabular-nums"
                              : "min-w-[140px] font-medium"
                          } ${
                            isFrozenCol
                              ? "sticky left-0 z-10 group-odd:bg-[var(--bg-surface)] group-even:bg-[var(--bg-elevated)] group-hover:bg-[#e2e8f0] dark:group-hover:bg-[#24324a]"
                              : ""
                          }`}
                        >
                          {displayVal}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {activeTable.notes && (
          <div className="mt-4 rounded-[12px] bg-[var(--bg-elevated)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            <h4 className="font-bold text-[var(--text-primary)]">Keterangan Data :</h4>
            <p className="mt-1">{activeTable.notes}</p>
          </div>
        )}
      </div>
    </div>
  );
}
