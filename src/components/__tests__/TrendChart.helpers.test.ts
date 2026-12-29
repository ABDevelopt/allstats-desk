import { describe, expect, it } from "vitest";
import {
  extractProvinceMapData,
  matchIndonesianProvinceCode,
} from "../IndonesiaChoroplethMap";
import {
  formatAxisTickValue,
  formatChartCsv,
  getChartSeriesColorVar,
  transformChartData,
} from "../TrendChart.helpers";

describe("TrendChart controls & export helpers", () => {
  const seriesKeys = [
    { key: "s_0", label: "2024", color: "var(--chart-1)" },
    { key: "s_1", label: "2025", color: "var(--chart-2)" },
  ];

  it("sorts categorical rows ascending/descending with nulls last and slices top N", () => {
    const data = [
      { label: "Aceh", s_0: 14.2, s_1: 13.8 },
      { label: "Bali", s_0: 4.1, s_1: 3.9 },
      { label: "Kaltim", s_0: 5.8, s_1: 5.5 },
      { label: "Kosong", s_0: null, s_1: null },
      { label: "Papua", s_0: 26.0, s_1: 25.1 },
    ];

    const descTop2 = transformChartData(
      { data, seriesKeys },
      { activeSeriesKeys: ["s_0"], sortOrder: "desc", limit: 5, isTimeSeries: false },
    );
    expect(descTop2.map((r) => r.label)).toEqual(["Papua", "Aceh", "Kaltim", "Bali", "Kosong"]);

    const ascTop5 = transformChartData(
      { data, seriesKeys },
      { activeSeriesKeys: ["s_1"], sortOrder: "asc", limit: 5, isTimeSeries: false },
    );
    expect(ascTop5.map((r) => r.label)).toEqual(["Bali", "Kaltim", "Aceh", "Papua", "Kosong"]);
  });

  it("keeps the latest N periods when limiting chronological time-series data", () => {
    const data = Array.from({ length: 12 }, (_, idx) => ({
      label: `${2015 + idx}`,
      s_0: idx + 1,
    }));

    const latest5 = transformChartData(
      { data, seriesKeys: [{ key: "s_0", label: "Nilai", color: "var(--chart-1)" }] },
      { activeSeriesKeys: ["s_0"], sortOrder: "default", limit: 5, isTimeSeries: true },
    );
    expect(latest5.map((r) => r.label)).toEqual(["2022", "2023", "2024", "2025", "2026"]);
  });

  it("formats axis tick values concisely in Indonesian units", () => {
    expect(formatAxisTickValue(1500000)).toBe("1,5 jt");
    expect(formatAxisTickValue(25000)).toBe("25 rb");
    expect(formatAxisTickValue(-12.345)).toBe("-12,35");
  });

  it("exports filtered chart rows as UTF-8 CSV with CWE-1236 formula protection", () => {
    const csv = formatChartCsv(
      "label",
      [
        { label: "Provinsi A", s_0: 12.5, s_1: -1.4 },
        { label: "=SUM(1,2)", s_0: 10, s_1: null },
      ],
      seriesKeys,
      "Wilayah",
    );
    const lines = csv.replace(/^\uFEFF/, "").split("\r\n");
    expect(lines[0]).toBe("Wilayah,2024,2025");
    expect(lines[1]).toBe("Provinsi A,12.5,-1.4");
    expect(lines[2]).toBe("\"'=SUM(1,2)\",10,");
  });

  it("maps BPS provincial labels (including DKI, DIY, and newer Papua provinces) for Choropleth", () => {
    expect(matchIndonesianProvinceCode("Provinsi DKI Jakarta")).toBe("31");
    expect(matchIndonesianProvinceCode("D.I. Yogyakarta")).toBe("34");
    expect(matchIndonesianProvinceCode("Papua Barat Daya")).toBe("92");
    expect(matchIndonesianProvinceCode("Indonesia")).toBeNull();

    const map = extractProvinceMapData(
      [
        { label: "Indonesia", val: 8.5 },
        { label: "Aceh", val: 14.2 },
        { label: "DKI Jakarta", val: 4.3 },
        { label: "Kalimantan Timur", val: 5.8 },
        { label: "Papua Pegunungan", val: 29.1 },
      ],
      "label",
      "val",
    );
    expect(map.size).toBe(4);
    expect(map.get("97")?.rank).toBe(1);
    expect(map.get("31")?.rank).toBe(4);
  });

  it("maps plotted series and exported legend to the same adaptive CSS var even with legacy series.color hexes", () => {
    const legacySeriesKeys = [
      { key: "s_1", label: "Kota", color: "#003c80" },
      { key: "s_2", label: "Desa", color: "#e27303" },
      { key: "s_3", label: "Kota+Desa", color: "#5dab2c" },
    ];
    expect(getChartSeriesColorVar(legacySeriesKeys, "s_1", 0)).toBe("var(--chart-1)");
    expect(getChartSeriesColorVar(legacySeriesKeys, "s_2", 1)).toBe("var(--chart-2)");
    expect(getChartSeriesColorVar(legacySeriesKeys, "s_3", 2)).toBe("var(--chart-3)");
    // Preserves original slot color when earlier series are toggled off
    expect(getChartSeriesColorVar(legacySeriesKeys, "s_3", 0)).toBe("var(--chart-3)");
  });
});
