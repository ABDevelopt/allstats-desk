"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Table2 } from "lucide-react";
import { cleanBpsText } from "@/lib/bps/text";
import type { BpsPdfTableCatalogItem, BpsTableResult } from "@/lib/bps/types";
import { BTN_NEUTRAL, CHIP, CHIP_OFF, CHIP_ON, FOCUS, PANEL } from "@/lib/ui/styles";

interface InlinePdfTablesProps {
  tables: BpsTableResult[];
  catalog?: BpsPdfTableCatalogItem[];
  onOpenTablesTab?: () => void;
}

const MAX_INLINE_ROWS = 8;
const MAX_INLINE_COLS = 6;

function formatShortTableLabel(title: string, idx: number): string {
  const numMatch = /\b(?:Tabel|Table)\s+([0-9]+(?:\.[0-9]+)*[a-zA-Z]?)\b/i.exec(title);
  if (numMatch) {
    return `Tabel ${numMatch[1]}`;
  }
  return `Tabel ${idx + 1}`;
}

export function InlinePdfTables({
  tables,
  catalog,
  onOpenTablesTab,
}: InlinePdfTablesProps) {
  const pdfTables = useMemo(
    () =>
      tables.filter(
        (t) =>
          t.source === "publication-pdf" &&
          t.headers.length > 0 &&
          t.rows.length > 0,
      ),
    [tables],
  );

  const [selectedIndex, setSelectedIndex] = useState(0);

  if (pdfTables.length === 0 && (!catalog || catalog.length === 0)) {
    return null;
  }

  const safeIndex =
    pdfTables.length > 0 ? Math.min(selectedIndex, pdfTables.length - 1) : 0;
  const activeTable = pdfTables[safeIndex] ?? null;

  const visibleColCount = activeTable
    ? Math.min(activeTable.headers.length, MAX_INLINE_COLS)
    : 0;
  const visibleHeaders = activeTable
    ? activeTable.headers.slice(0, visibleColCount)
    : [];
  const visibleRows = activeTable
    ? activeTable.rows.slice(0, MAX_INLINE_ROWS)
    : [];

  return (
    <div className="mt-4 space-y-3">
      {activeTable && (
        <section
          aria-label="Tabel yang diekstrak dari PDF publikasi"
          className={`${PANEL} bg-[var(--bg-app)] p-3.5 sm:p-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Table2
                className="h-4 w-4 shrink-0 text-[#003c80] dark:text-sky-300"
                aria-hidden="true"
              />
              <span>
                Tabel dari Publikasi PDF ({pdfTables.length})
              </span>
            </div>
            {onOpenTablesTab && (
              <button
                type="button"
                onClick={onOpenTablesTab}
                className={BTN_NEUTRAL}
              >
                Lihat Lengkap di Tabel Data
              </button>
            )}
          </div>

          {pdfTables.length > 1 && (
            <div
              role="tablist"
              aria-label="Pilih tabel hasil ekstraksi PDF"
              className={`no-scrollbar mt-3 flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5 ${
                pdfTables.length <= 6 ? "sm:flex-wrap" : ""
              }`}
            >
              {pdfTables.map((tbl, idx) => {
                const isSelected = idx === safeIndex;
                return (
                  <button
                    key={tbl.id || idx}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedIndex(idx)}
                    className={`${CHIP} ${isSelected ? CHIP_ON : CHIP_OFF}`}
                  >
                    {formatShortTableLabel(tbl.title, idx)}
                  </button>
                );
              })}
            </div>
          )}

          <div className="mt-3">
            <h4 className="text-xs font-semibold leading-snug text-[var(--text-primary)] sm:text-sm">
              {cleanBpsText(activeTable.title) || activeTable.title}
            </h4>
            <p className="mt-1 text-xs tabular-nums text-[var(--text-secondary)]">
              {[
                activeTable.unit ? `Satuan: ${activeTable.unit}` : null,
                `${activeTable.rows.length} baris`,
                activeTable.headers.length > MAX_INLINE_COLS
                  ? `${visibleColCount} dari ${activeTable.headers.length} kolom`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>

          <div className="mt-3 overflow-x-auto rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead className="bg-[var(--bg-elevated)] font-semibold text-[var(--text-primary)]">
                <tr>
                  {visibleHeaders.map((header, hIdx) => (
                    <th key={hIdx} className="px-3 py-2 whitespace-nowrap">
                      {cleanBpsText(header) || header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className="border-t border-[var(--border-subtle)] odd:bg-[var(--bg-surface)] even:bg-[var(--bg-elevated)]/40"
                  >
                    {visibleHeaders.map((_, cIdx) => {
                      const cell = row[cIdx];
                      const display =
                        cell === null || cell === undefined || cell === ""
                          ? "-"
                          : String(cell);
                      return (
                        <td
                          key={cIdx}
                          className={`px-3 py-1.5 text-[var(--text-primary)] ${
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

          {activeTable.rows.length > MAX_INLINE_ROWS && (
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              Menampilkan {MAX_INLINE_ROWS} dari {activeTable.rows.length} baris.
              Buka tab Tabel Data untuk mencari, mengurutkan, dan mengunduh seluruh baris.
            </p>
          )}
        </section>
      )}

      {catalog && catalog.length > 0 && (
        <details className="group rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1 text-xs">
          <summary
            className={`flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden ${FOCUS}`}
          >
            <span>Daftar Tabel dalam Publikasi ({catalog.length})</span>
            <ChevronDown
              className="h-4 w-4 shrink-0 opacity-70 transition-transform duration-200 group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <ul className="mt-1 mb-2.5 max-h-60 space-y-1.5 overflow-y-auto border-t border-[var(--border-subtle)] pt-2.5 pr-1">
            {catalog.map((entry, idx) => (
              <li
                key={`${entry.number ?? idx}-${entry.pdfPage}`}
                className="flex items-start justify-between gap-3 rounded-[8px] bg-[var(--bg-surface)] px-3 py-2 text-xs"
              >
                <span className="min-w-0 flex-1 leading-snug text-[var(--text-primary)]">
                  {entry.number ? (
                    <span className="font-semibold">Tabel {entry.number} </span>
                  ) : null}
                  <span>{entry.title}</span>
                </span>
                <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                  Hal. {entry.pdfPage}
                  {entry.extracted ? " · Diekstrak" : ""}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
