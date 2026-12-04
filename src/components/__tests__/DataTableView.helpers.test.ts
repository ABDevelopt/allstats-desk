import { describe, expect, it } from "vitest";
import {
  isSectionDividerRow,
  isSerialStubColumn,
  isSummaryTotalRow,
  parseNumericValue,
} from "../DataTableView";

describe("DataTableView row and column helpers", () => {
  it("identifies serial stub columns (No, Nomor, Kode)", () => {
    expect(isSerialStubColumn("No")).toBe(true);
    expect(isSerialStubColumn("No.")).toBe(true);
    expect(isSerialStubColumn("Kode")).toBe(true);
    expect(isSerialStubColumn("Provinsi")).toBe(false);
    expect(isSerialStubColumn("2025")).toBe(false);
  });

  it("identifies summary/total rows across primary or dual-stub label columns", () => {
    expect(isSummaryTotalRow(["Jumlah", 100, 200], [0])).toBe(true);
    expect(isSummaryTotalRow(["Indonesia", 5.12, 4.98], [0])).toBe(true);
    expect(isSummaryTotalRow([null, "Total Keseluruhan", 999], [0, 1])).toBe(true);
    expect(isSummaryTotalRow(["Rata-rata", 3.45], [0])).toBe(true);
    expect(isSummaryTotalRow([1, "Kalimantan Timur", 5.78], [0, 1])).toBe(false);
  });

  it("identifies section divider rows cleanly when all numeric columns are empty", () => {
    const numericCols = [false, false, true, true];
    const labelCols = [0, 1];
    expect(
      isSectionDividerRow([null, "A. Pulau Sumatera", null, null], numericCols, labelCols),
    ).toBe(true);
    expect(
      isSectionDividerRow([1, "Aceh", 2650000, 2640000], numericCols, labelCols),
    ).toBe(false);
    expect(
      isSectionDividerRow(["Perkotaan", null], [false, true], [0]),
    ).toBe(true);
  });

  it("parses Indonesian and international numeric formats accurately", () => {
    expect(parseNumericValue("1.234,56")).toBe(1234.56);
    expect(parseNumericValue("9,03%")).toBe(9.03);
    expect(parseNumericValue("-")).toBeNull();
  });
});
