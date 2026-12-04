"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowLeftRight,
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
import { formatRegionLabel } from "@/lib/bps/region-label";
import { cleanBpsText } from "@/lib/bps/text";
import type { BpsTableResult } from "@/lib/bps/types";

interface DataTableViewProps {
  tables: BpsTableResult[];
}

type SortDirection = "asc" | "desc" | null;

interface SortState {
  columnIndex: number;
  direction: SortDirection;
}

const SOURCE_LABELS: Partial<Record<BpsTableResult["source"], string>> = {
  dynamic: "Tabel Dinamis BPS",
  scraper: "Portal bps.go.id",
  "publication-pdf": "Dari Publikasi PDF",
  yearbook: "Buku Tahunan BPS",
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

type PeriodCountOption = "3" | "5" | "all";

function stripHtmlTags(text: string): string {
  return cleanBpsText(text);
}

export function isSerialStubColumn(header: string): boolean {
  return /^(?:no\.?|nomor|kode|code|kd\.?)$/i.test(cleanBpsText(header));
}

export function isSummaryTotalRow(
  row: (string | number | null)[],
  labelColIndices: number[],
): boolean {
  const candidates = labelColIndices.length > 0 ? labelColIndices : [0];
  for (const idx of candidates) {
    const label = cleanBpsText(row[idx] ?? "").toLowerCase();
    if (!label) continue;
    if (
      /^(?:jumlah|total|jumlah\s*\/\s*total|total\s*\/\s*jumlah|jumlah\s+keseluruhan|total\s+keseluruhan|grand\s+total|rata[- ]?rata|average|indonesia|seluruh\s+indonesia|nasional)\b/i.test(
        label,
      )
    ) {
      return true;
    }
  }
  return false;
}

export function isSectionDividerRow(
  row: (string | number | null)[],
  numericColumns: boolean[],
  labelColIndices: number[],
): boolean {
  const hasAnyNumericCol = numericColumns.some(Boolean);
  if (!hasAnyNumericCol) return false;

  const hasLabel = (labelColIndices.length > 0 ? labelColIndices : [0]).some(
    (idx) => cleanBpsText(row[idx] ?? "").length > 0,
  );
  if (!hasLabel) return false;

  for (let c = 0; c < numericColumns.length; c++) {
    if (!numericColumns[c]) continue;
    const val = row[c];
    if (val !== null && val !== undefined && String(val).trim() !== "") {
      return false;
    }
  }
  return true;
}

function splitHeaderHierarchy(header: string): { group?: string; leaf: string } {
  const clean = stripHtmlTags(header);
  const sepIdx = clean.lastIndexOf(" - ");
  if (sepIdx > 0 && sepIdx < clean.length - 3) {
    return {
      group: clean.slice(0, sepIdx).trim(),
      leaf: clean.slice(sepIdx + 3).trim(),
    };
  }
  return { leaf: clean };
}

function isTrivialDimensionLabel(label: string, trivialWords: string[]): boolean {
  const norm = stripHtmlTags(label).toLowerCase();
  return !norm || trivialWords.includes(norm);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildSpreadsheetMlXml(
  title: string,
  headers: string[],
  rows: (string | number | null)[][],
): string {
  const safeSheetTitle = escapeXml(stripHtmlTags(title).slice(0, 31) || "Data BPS").replace(
    /[:\\/?*\[\]]/g,
    " ",
  );

  const renderCell = (cell: string | number | null | undefined, isHeader = false) => {
    if (isHeader) {
      return `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(String(cell ?? ""))}</Data></Cell>`;
    }
    if (cell === null || cell === undefined || String(cell).trim() === "") {
      return `<Cell><Data ss:Type="String"></Data></Cell>`;
    }
    const numVal = typeof cell === "number" ? (Number.isFinite(cell) ? cell : null) : parseNumericValue(cell);
    if (numVal !== null) {
      return `<Cell><Data ss:Type="Number">${numVal}</Data></Cell>`;
    }
    return `<Cell><Data ss:Type="String">${escapeXml(String(cell))}</Data></Cell>`;
  };

  const headerRowXml = `<Row>${headers.map((h) => renderCell(h, true)).join("")}</Row>`;
  const bodyRowsXml = rows
    .map((row) => `<Row>${headers.map((_, idx) => renderCell(row[idx])).join("")}</Row>`)
    .join("");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<?mso-application progid="Excel.Sheet"?>`,
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`,
    `<Styles><Style ss:ID="Header"><Font ss:Bold="1"/></Style></Styles>`,
    `<Worksheet ss:Name="${safeSheetTitle}">`,
    `<Table>${headerRowXml}${bodyRowsXml}</Table>`,
    `</Worksheet>`,
    `</Workbook>`,
  ].join("");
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
  const [sortState, setSortState] = useState<SortState>({ columnIndex: -1, direction: null });
  const [rowFilter, setRowFilter] = useState("");
  const [selectedTurvar, setSelectedTurvar] = useState<string>("all");
  const [periodCount, setPeriodCount] = useState<PeriodCountOption>("all");
  const [isTransposed, setIsTransposed] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<"csv" | "json" | "excel" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  const resetDynamicControls = () => {
    setRowFilter("");
    setSelectedTurvar("all");
    setPeriodCount("all");
    setIsTransposed(false);
  };

  useEffect(() => {
    setSelectedIndex(0);
    setSortState({ columnIndex: -1, direction: null });
    resetDynamicControls();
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
  const dynamicMeta = activeTable?.dynamicMeta;

  const { viewHeaders, viewRows, totalBaseRows, exportTitle } = useMemo(() => {
    if (!activeTable) {
      return {
        viewHeaders: [] as string[],
        viewRows: [] as (string | number | null)[][],
        totalBaseRows: 0,
        exportTitle: "data-bps",
      };
    }

    let baseHeaders = activeTable.headers;
    let baseRows = activeTable.rows;
    let resolvedTitle = stripHtmlTags(activeTable.title);

    if (
      dynamicMeta &&
      dynamicMeta.vervar.length > 0 &&
      (selectedTurvar !== "all" || periodCount !== "all")
    ) {
      const varIdStr = String(dynamicMeta.varId);
      const turvarList =
        dynamicMeta.turvar.length > 0 ? dynamicMeta.turvar : [{ val: 0, label: "" }];
      const tahunList =
        dynamicMeta.tahun.length > 0 ? dynamicMeta.tahun : [{ val: "", label: "Nilai" }];
      const turtahunList =
        dynamicMeta.turtahun.length > 0 ? dynamicMeta.turtahun : [{ val: 0, label: "" }];

      const matchedTurvar =
        selectedTurvar === "all"
          ? null
          : turvarList.find((tv) => String(tv.val) === selectedTurvar) ?? null;
      const activeTurvars = matchedTurvar ? [matchedTurvar] : turvarList;

      if (matchedTurvar && stripHtmlTags(String(matchedTurvar.label))) {
        resolvedTitle = `${resolvedTitle} - ${stripHtmlTags(String(matchedTurvar.label))}`;
      }

      let activeTahuns = tahunList;
      if (periodCount !== "all") {
        const limit = periodCount === "3" ? 3 : 5;
        if (tahunList.length > limit) {
          const indexed = tahunList.map((th, idx) => {
            const numericLabel = Number(
              stripHtmlTags(String(th.label)).replace(/[^\d.-]/g, ""),
            );
            const numericVal = Number(th.val);
            const sortKey =
              Number.isFinite(numericLabel) && numericLabel > 0
                ? numericLabel
                : Number.isFinite(numericVal)
                  ? numericVal
                  : idx;
            return { idx, sortKey };
          });
          const newestIndices = new Set(
            [...indexed]
              .sort((a, b) => b.sortKey - a.sortKey)
              .slice(0, limit)
              .map((item) => item.idx),
          );
          activeTahuns = tahunList.filter((_, idx) => newestIndices.has(idx));
        }
      }

      const includeTurvar =
        selectedTurvar === "all" &&
        (turvarList.length > 1 ||
          !isTrivialDimensionLabel(turvarList[0]?.label ?? "", ["tidak ada", "none"]));
      const includeTurtahun =
        turtahunList.length > 1 ||
        !isTrivialDimensionLabel(turtahunList[0]?.label ?? "", ["tahun", "tahunan", "annual"]);

      const columns: Array<{
        header: string;
        turvarVal: string | number;
        thVal: string | number;
        turthVal: string | number;
      }> = [];

      for (const tv of activeTurvars) {
        for (const th of activeTahuns) {
          for (const tth of turtahunList) {
            const periodParts: string[] = [];
            if (includeTurtahun && tth.label) periodParts.push(stripHtmlTags(String(tth.label)));
            if (th.label) periodParts.push(stripHtmlTags(String(th.label)));
            const periodLabel = periodParts.join(" ") || String(th.val);

            const headerParts: string[] = [];
            if (includeTurvar && tv.label) headerParts.push(stripHtmlTags(String(tv.label)));
            headerParts.push(periodLabel);

            columns.push({
              header: headerParts.join(" - "),
              turvarVal: tv.val,
              thVal: th.val,
              turthVal: tth.val,
            });
          }
        }
      }

      baseHeaders = ["Wilayah / Kategori", ...columns.map((c) => c.header)];
      baseRows = dynamicMeta.vervar.map((vv) => {
        const row: (string | number | null)[] = [stripHtmlTags(String(vv.label))];
        for (const col of columns) {
          const compositeKey = `${vv.val}${varIdStr}${col.turvarVal}${col.thVal}${col.turthVal}`;
          const val = dynamicMeta.datacontent[compositeKey];
          row.push(val !== undefined ? val : null);
        }
        return row;
      });
    }

    const basePrimaryLabelColIdx =
      baseHeaders.length >= 2 && isSerialStubColumn(baseHeaders[0]) ? 1 : 0;
    const baseFilterColIndices =
      basePrimaryLabelColIdx === 1 ? [0, 1] : [0];

    const filterQuery = rowFilter.trim().toLowerCase();
    const filteredRows = filterQuery
      ? baseRows.filter((row) =>
          baseFilterColIndices.some((idx) =>
            stripHtmlTags(String(row[idx] ?? "")).toLowerCase().includes(filterQuery),
          ),
        )
      : baseRows;

    if (!isTransposed) {
      return {
        viewHeaders: baseHeaders,
        viewRows: filteredRows,
        totalBaseRows: baseRows.length,
        exportTitle: resolvedTitle,
      };
    }

    if (filteredRows.length === 0) {
      return {
        viewHeaders: ["Periode / Kategori"],
        viewRows: [] as (string | number | null)[][],
        totalBaseRows: baseRows.length,
        exportTitle: resolvedTitle,
      };
    }

    const transposedHeaders = [
      "Periode / Kategori",
      ...filteredRows.map(
        (row) => stripHtmlTags(String(row[basePrimaryLabelColIdx] ?? "-")) || "-",
      ),
    ];
    const dataHeaderStart = basePrimaryLabelColIdx + 1;
    const transposedRows = baseHeaders.slice(dataHeaderStart).map((colHeader, colOffset) => {
      const origColIdx = colOffset + dataHeaderStart;
      return [
        stripHtmlTags(colHeader),
        ...filteredRows.map((row) => row[origColIdx] ?? null),
      ];
    });

    return {
      viewHeaders: transposedHeaders,
      viewRows: transposedRows,
      totalBaseRows: baseRows.length,
      exportTitle: resolvedTitle,
    };
  }, [activeTable, dynamicMeta, selectedTurvar, periodCount, rowFilter, isTransposed]);

  const serialColumns = useMemo(
    () => viewHeaders.map((h) => isSerialStubColumn(h)),
    [viewHeaders],
  );

  const numericColumns = useMemo(() => {
    if (!activeTable) return [] as boolean[];
    return viewHeaders.map((_, colIdx) => {
      if (serialColumns[colIdx]) return false;
      let nonEmpty = 0;
      let numericCount = 0;
      for (const row of viewRows) {
        const val = row[colIdx];
        if (val === null || val === undefined || String(val).trim() === "") continue;
        nonEmpty += 1;
        if (parseNumericValue(val) !== null) {
          numericCount += 1;
        }
      }
      return nonEmpty > 0 && numericCount / nonEmpty >= 0.6;
    });
  }, [activeTable, viewHeaders, viewRows, serialColumns]);

  const labelColIndices = useMemo(() => {
    const indices: number[] = [];
    for (let i = 0; i < viewHeaders.length; i++) {
      if (!numericColumns[i]) {
        indices.push(i);
      } else {
        break;
      }
    }
    return indices.length > 0 ? indices : [0];
  }, [viewHeaders, numericColumns]);

  const primaryLabelColIdx = useMemo(() => {
    if (viewHeaders.length >= 2 && serialColumns[0]) return 1;
    return 0;
  }, [viewHeaders, serialColumns]);

  const sortedRows = useMemo(() => {
    if (!activeTable) return [];

    if (sortState.columnIndex < 0 || !sortState.direction) {
      return viewRows;
    }

    const colIdx = sortState.columnIndex;
    const dir = sortState.direction === "asc" ? 1 : -1;
    const isNumCol = numericColumns[colIdx] ?? false;

    const regularRows: (string | number | null)[][] = [];
    const pinnedSummaryRows: (string | number | null)[][] = [];

    for (const row of viewRows) {
      if (isSectionDividerRow(row, numericColumns, labelColIndices)) {
        // Hide pure empty section headings during flat cross-section numeric sorting
        continue;
      }
      if (isSummaryTotalRow(row, labelColIndices)) {
        pinnedSummaryRows.push(row);
      } else {
        regularRows.push(row);
      }
    }

    regularRows.sort((rowA, rowB) => {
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

    return [...regularRows, ...pinnedSummaryRows];
  }, [activeTable, viewRows, sortState, numericColumns, labelColIndices]);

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

  const handleExport = async (format: "csv" | "json" | "excel") => {
    if (!activeTable || sortedRows.length === 0) return;
    setExportingFormat(format);
    setExportError(null);

    try {
      const uniqueHeaders = makeUniqueHeaderKeys(viewHeaders);

      if (format === "excel") {
        const xmlContent = buildSpreadsheetMlXml(exportTitle, uniqueHeaders, sortedRows);
        const blob = new Blob([xmlContent], {
          type: "application/vnd.ms-excel;charset=utf-8",
        });
        const filename = `${slugifyFilename(exportTitle)}.xls`;
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        toast.success("Berkas Excel siap diunduh", {
          description: filename,
        });
        return;
      }

      const rowRecords: Record<string, string | number | null>[] = sortedRows.map(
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
          title: exportTitle,
          headers: uniqueHeaders,
          rows: rowRecords,
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error || `Gagal mengekspor data (${res.status})`);
      }

      const blob = await res.blob();
      const fallbackName = `${slugifyFilename(exportTitle)}.${format}`;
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
    const sourceLabel = SOURCE_LABELS[activeTable.source];
    const shareText = sourceLabel ? `${shareTitle} (${sourceLabel})` : shareTitle;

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
    <div className="space-y-5">
      {tables.length > 1 && (
        <div className="flex flex-wrap gap-2.5" role="tablist" aria-label="Pilih tabel statistik">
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
                  setSortState({ columnIndex: -1, direction: null });
                  resetDynamicControls();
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
                  className={`rounded-full px-2 py-0.5 text-[13.5px] tabular-nums ${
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

      <div className="rounded-[16px] bg-[var(--bg-surface)] p-3.5 shadow-[var(--surface-shadow)] sm:p-7">
        {/* Official BPS Table Header & Simplified Action Toolbar */}
        <div className="flex flex-col gap-4">
          <div className="space-y-2.5">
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

            <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
              {SOURCE_LABELS[activeTable.source] && (
                <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-primary)]">
                  <span
                    className="h-2 w-2 rounded-full bg-[#1f630e] dark:bg-lime-400"
                    aria-hidden="true"
                  />
                  {SOURCE_LABELS[activeTable.source]}
                </span>
              )}
              {(activeTable.domainName || activeTable.domain) && (
                <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                  Wilayah: {formatRegionLabel(activeTable.domain, activeTable.domainName)}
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
          </div>

          {/* Simplified Action Toolbar: Unduh (CSV/JSON/Excel), Bagikan, Halaman Konten */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <div ref={downloadMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={downloadMenuOpen}
                onClick={() => setDownloadMenuOpen((prev) => !prev)}
                disabled={exportingFormat !== null || sortedRows.length === 0}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[10px] bg-[#eb891b] px-4 py-2 text-xs font-bold text-[#111111] shadow-sm transition hover:bg-[#d97b12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#135208] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700 dark:disabled:bg-slate-700 dark:disabled:text-slate-200"
              >
                {exportingFormat !== null ? (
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
                    className="absolute left-0 z-40 mt-2 w-52 max-w-[calc(100vw-2rem)] overflow-hidden rounded-[12px] bg-[var(--bg-surface)] p-1.5 shadow-[var(--surface-shadow)] ring-1 ring-black/10 dark:ring-white/15 sm:w-56"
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
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExport("json")}
                    className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                  >
                    <Code2 className="h-4 w-4 text-[#0077b6] dark:text-sky-300" aria-hidden="true" />
                    <span>Unduh JSON</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExport("excel")}
                    className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-[#1f630e] dark:text-lime-300" aria-hidden="true" />
                    <span>Unduh Excel (.xls)</span>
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
                      <ExternalLink className="h-4 w-4 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                      <span>Excel Resmi BPS</span>
                    </a>
                  )}
                </div>
              )}
            </div>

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

          {(dynamicMeta || totalBaseRows > 5) && (
            <div
              className="flex flex-wrap items-center gap-2.5 border-t border-[var(--border-subtle)] pt-3.5"
              role="region"
              aria-label="Kontrol interaktif tabel statistik"
            >
              <div className="relative flex min-h-[44px] w-full min-w-0 flex-1 items-center sm:min-w-[200px] sm:max-w-[260px]">
                <Search
                  className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={rowFilter}
                  onChange={(e) => setRowFilter(e.target.value)}
                  placeholder="Filter wilayah/kategori..."
                  aria-label="Filter wilayah atau kategori"
                  className="min-h-[44px] w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-app)] py-2 pl-9 pr-9 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#003c80] focus:outline-none focus:ring-2 focus:ring-[#003c80]/20 dark:focus:border-sky-400"
                />
                {rowFilter && (
                  <button
                    type="button"
                    onClick={() => setRowFilter("")}
                    aria-label="Hapus filter wilayah"
                    className="absolute right-1 inline-flex h-[36px] w-[36px] cursor-pointer items-center justify-center rounded-[8px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {rowFilter.trim() && (
                <span className="text-xs font-medium tabular-nums text-[var(--text-secondary)]">
                  Menampilkan {sortedRows.length} dari {totalBaseRows} baris
                </span>
              )}

              {dynamicMeta && dynamicMeta.turvar.length > 1 && (
                <select
                  value={selectedTurvar}
                  onChange={(e) => {
                    setSelectedTurvar(e.target.value);
                    setSortState({ columnIndex: -1, direction: null });
                  }}
                  aria-label="Pilih sub-variabel"
                  className="min-h-[44px] max-w-full cursor-pointer rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] focus:border-[#003c80] focus:outline-none focus:ring-2 focus:ring-[#003c80]/20 sm:max-w-[230px] dark:focus:border-sky-400"
                >
                  <option value="all">Semua Sub-variabel</option>
                  {dynamicMeta.turvar.map((tv) => (
                    <option key={String(tv.val)} value={String(tv.val)}>
                      {stripHtmlTags(String(tv.label)) || String(tv.val)}
                    </option>
                  ))}
                </select>
              )}

              {dynamicMeta && dynamicMeta.tahun.length > 1 && (
                <div
                  role="group"
                  aria-label="Jumlah periode"
                  className="inline-flex min-h-[44px] flex-wrap items-center rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-app)] p-1"
                >
                  {(
                    [
                      { value: "3", label: "3 Periode" },
                      { value: "5", label: "5 Periode" },
                      { value: "all", label: "Semua" },
                    ] as const
                  ).map((opt) => {
                    const isActive = periodCount === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => {
                          setPeriodCount(opt.value);
                          setSortState({ columnIndex: -1, direction: null });
                        }}
                        className={`min-h-[36px] cursor-pointer rounded-[7px] px-2.5 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                          isActive
                            ? "bg-[#003c80] text-white shadow-xs dark:bg-[#00669e]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {dynamicMeta && (
                <button
                  type="button"
                  aria-pressed={isTransposed}
                  onClick={() => {
                    setIsTransposed((prev) => !prev);
                    setSortState({ columnIndex: -1, direction: null });
                  }}
                  className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                    isTransposed
                      ? "bg-[#003c80] text-white shadow-sm dark:bg-[#00669e]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-app)]"
                  }`}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Putar Tabel</span>
                </button>
              )}
            </div>
          )}
        </div>

        {exportError && (
          <p className="mt-4 rounded-[10px] bg-red-600 px-4 py-3 text-xs font-semibold text-white">
            {exportError}
          </p>
        )}

        {/* Scrollable Official BPS Green Data Table */}
        <div className="mt-4 max-h-[520px] overflow-auto rounded-[12px] border border-[var(--border-subtle)] sm:mt-6">
          <table id="data-table" className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-20 bg-[#135208] text-white">
              <tr>
                {viewHeaders.map((header, colIdx) => {
                  const isNumeric = numericColumns[colIdx];
                  const isSerial = serialColumns[colIdx];
                  const isStickyStub = colIdx === primaryLabelColIdx && viewHeaders.length >= 4 && !serialColumns[0];
                  const isSorted = sortState.columnIndex === colIdx;
                  const SortIcon =
                    isSorted && sortState.direction === "asc"
                      ? ArrowUp
                      : isSorted && sortState.direction === "desc"
                        ? ArrowDown
                        : ArrowUpDown;

                  const { group, leaf } = splitHeaderHierarchy(header);
                  return (
                    <th
                      key={`${stripHtmlTags(header)}-${colIdx}`}
                      scope="col"
                      className={`whitespace-normal bg-[#135208] px-2.5 py-2.5 align-bottom font-semibold leading-snug sm:px-4 sm:py-3 ${
                        isSerial
                          ? "w-12 min-w-[48px] text-center sm:w-14 sm:min-w-[56px]"
                          : isNumeric
                            ? "min-w-[88px] max-w-[160px] text-right sm:min-w-[110px] sm:max-w-[200px]"
                            : "min-w-[116px] max-w-[160px] text-left sm:min-w-[150px] sm:max-w-[240px]"
                      } ${isStickyStub ? "sticky left-0 z-30 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.25)]" : ""}`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSort(colIdx)}
                        className={`inline-flex min-h-[44px] w-full cursor-pointer items-center gap-1.5 rounded px-1 py-1 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#eb891b] ${
                          isSerial
                            ? "justify-center text-center"
                            : isNumeric
                              ? "flex-row-reverse justify-start text-right"
                              : "text-left"
                        }`}
                      >
                        <span className="flex flex-col break-words">
                          {group && (
                            <span className="text-[11px] font-medium leading-tight text-white/75">
                              {group}
                            </span>
                          )}
                          <span>{leaf}</span>
                        </span>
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
              {sortedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={Math.max(viewHeaders.length, 1)}
                    className="bg-[var(--bg-surface)] px-5 py-10 text-center text-xs text-[var(--text-secondary)]"
                  >
                    {rowFilter.trim()
                      ? "Tidak ada wilayah atau kategori yang sesuai dengan filter."
                      : "Belum ada baris data pada tabel ini."}
                  </td>
                </tr>
              ) : (
                sortedRows.map((row, rowIdx) => {
                  const isSection = isSectionDividerRow(row, numericColumns, labelColIndices);
                  if (isSection) {
                    const sectionLabel =
                      labelColIndices
                        .map((idx) => stripHtmlTags(String(row[idx] ?? "")))
                        .filter(Boolean)
                        .join(" ") || "-";
                    return (
                      <tr
                        key={rowIdx}
                        className="border-y border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
                      >
                        <td
                          colSpan={Math.max(viewHeaders.length, 1)}
                          className="px-4 py-2.5 text-xs font-bold tracking-wide text-[#003c80] dark:text-sky-300"
                        >
                          {sectionLabel}
                        </td>
                      </tr>
                    );
                  }

                  const isSummary = isSummaryTotalRow(row, labelColIndices);
                  const rowBgClass = isSummary
                    ? "border-t-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-bold"
                    : "odd:bg-[var(--bg-surface)] even:bg-[var(--bg-elevated)]";
                  const stickyCellBg = isSummary
                    ? "bg-[var(--bg-elevated)]"
                    : rowIdx % 2 === 0
                      ? "bg-[var(--bg-surface)]"
                      : "bg-[var(--bg-elevated)]";

                  return (
                    <tr
                      key={rowIdx}
                      className={`group transition-colors hover:bg-[#e2e8f0] dark:hover:bg-[#24324a] ${rowBgClass}`}
                    >
                      {viewHeaders.map((_, colIdx) => {
                        const cell = row[colIdx];
                        const isNumeric = numericColumns[colIdx];
                        const isSerial = serialColumns[colIdx];
                        const isStickyStub =
                          colIdx === primaryLabelColIdx && viewHeaders.length >= 4 && !serialColumns[0];
                        const displayVal =
                          cell === null || cell === undefined || cell === ""
                            ? "-"
                            : typeof cell === "number"
                              ? String(cell)
                              : stripHtmlTags(String(cell)) || "-";

                        return (
                          <td
                            key={colIdx}
                            className={`px-2.5 py-2.5 align-top text-[var(--text-primary)] sm:px-4 sm:py-3.5 ${
                              isSerial
                                ? "w-12 whitespace-nowrap text-center tabular-nums text-[var(--text-secondary)] sm:w-14"
                                : isNumeric
                                  ? `whitespace-nowrap text-right tabular-nums ${isSummary ? "font-bold" : ""}`
                                  : `min-w-[116px] max-w-[160px] break-words sm:min-w-[150px] sm:max-w-none ${isSummary ? "font-bold" : "font-medium"}`
                            } ${
                              isStickyStub
                                ? `sticky left-0 z-10 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)] group-hover:bg-[#e2e8f0] dark:group-hover:bg-[#24324a] ${stickyCellBg}`
                                : ""
                            }`}
                          >
                            {displayVal}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {activeTable.notes && (
          <div className="mt-5 rounded-[12px] bg-[var(--bg-elevated)] p-4 text-xs leading-relaxed text-[var(--text-secondary)] sm:p-5">
            <h4 className="font-bold text-[var(--text-primary)]">Keterangan Data :</h4>
            <p className="mt-1.5">{stripHtmlTags(activeTable.notes)}</p>
          </div>
        )}
      </div>
    </div>
  );
}
