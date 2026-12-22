import { neutralizeSpreadsheetFormula } from "@/lib/security/export-guard";

export type ExportCell = string | number | null | undefined;

/**
 * Escapes a single cell according to RFC-4180 CSV rules and neutralizes
 * spreadsheet formula injection (CWE-1236) while preserving finite negative numbers.
 */
export function escapeCsvCell(value: ExportCell): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  const str = typeof value === "number" ? raw : neutralizeSpreadsheetFormula(raw);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
