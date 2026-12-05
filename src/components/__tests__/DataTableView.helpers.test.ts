import { describe, expect, it } from "vitest";
import {
  buildChartFromDynamicTableSlice,
  buildMultiLevelHeaderRows,
  formatTableNumberId,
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

  it("formats numeric values in Indonesian locale without altering raw values", () => {
    expect(formatTableNumberId(15900)).toBe("15.900");
    expect(formatTableNumberId(1.99)).toBe("1,99");
    expect(formatTableNumberId(-2.75)).toBe("-2,75");
    expect(formatTableNumberId(-0)).toBe("0");
    expect(formatTableNumberId(Number.NaN)).toBe("-");
  });

  it("builds 2-level grouped thead layout when columns share a group prefix", () => {
    const flat = buildMultiLevelHeaderRows(["38 Provinsi", "2023", "2024"]);
    expect(flat.hasGroups).toBe(false);

    const grouped = buildMultiLevelHeaderRows([
      "38 Provinsi",
      "2022 - Januari",
      "2022 - Februari",
      "2023 - Januari",
      "2023 - Februari",
    ]);
    expect(grouped.hasGroups).toBe(true);
    expect(grouped.topRow).toEqual([
      { label: "38 Provinsi", colSpan: 1, rowSpan: 2, colIdx: 0 },
      { label: "2022", colSpan: 2, rowSpan: 1 },
      { label: "2023", colSpan: 2, rowSpan: 1 },
    ]);
    expect(grouped.bottomRow).toEqual([
      { label: "Januari", colIdx: 1 },
      { label: "Februari", colIdx: 2 },
      { label: "Januari", colIdx: 3 },
      { label: "Februari", colIdx: 4 },
    ]);
  });

  it("derives synchronized line and bar charts from sliced dynamic table views", () => {
    const lineChart = buildChartFromDynamicTableSlice(
      { id: "70", title: "Inflasi - Makanan", unit: "Persen" },
      ["38 Provinsi", "2023", "2024"],
      [
        ["Aceh", 1.2, 1.5],
        ["Kalimantan Timur", 2.1, 1.9],
      ],
      false,
    );
    expect(lineChart).toMatchObject({
      id: "chart-70",
      title: "Inflasi - Makanan",
      unit: "Persen",
      xAxisKey: "period",
      chartType: "line",
    });
    expect(lineChart?.data).toEqual([
      { period: "2023", s_0: 1.2, s_1: 2.1 },
      { period: "2024", s_0: 1.5, s_1: 1.9 },
    ]);

    const barChart = buildChartFromDynamicTableSlice(
      { id: "70", title: "Inflasi - Makanan", unit: "Persen" },
      ["38 Provinsi", "2024"],
      [
        ["Aceh", 1.5],
        ["Kalimantan Timur", 1.9],
      ],
      false,
    );
    expect(barChart?.chartType).toBe("bar");
    expect(barChart?.xAxisKey).toBe("label");
    expect(barChart?.data).toEqual([
      { label: "Aceh", value: 1.5 },
      { label: "Kalimantan Timur", value: 1.9 },
    ]);
  });
});
