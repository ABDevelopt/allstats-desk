import { describe, expect, it } from "vitest";
import { INDONESIA_PROVINCE_PATHS } from "@/lib/bps/indonesia-map-paths";
import {
  extractProvinceMapData,
  extractProvinceMapDataFromTable,
  extractProvinceMapOptionsFromTable,
  INDONESIA_PROVINCE_TILES,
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

    // Out-of-order subperiod time-series (e.g. descending years from Web API) must sort chronologically first
    const scrambled = [
      { period: "Semester 1 (Maret) 2026", s_0: 0.21 },
      { period: "Semester 2 (September) 2024", s_0: 0.22 },
      { period: "Semester 1 (Maret) 2024", s_0: 0.25 },
      { period: "Semester 1 (Maret) 2025", s_0: 0.25 },
      { period: "Semester 2 (September) 2025", s_0: 0.25 },
    ];
    const chronological = transformChartData(
      {
        xAxisKey: "period",
        data: scrambled,
        seriesKeys: [{ key: "s_0", label: "Kota" }],
      },
      { activeSeriesKeys: ["s_0"], sortOrder: "default", limit: "all", isTimeSeries: true },
    );
    expect(chronological.map((r) => r.period)).toEqual([
      "Semester 1 (Maret) 2024",
      "Semester 2 (September) 2024",
      "Semester 1 (Maret) 2025",
      "Semester 2 (September) 2025",
      "Semester 1 (Maret) 2026",
    ]);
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

  it("maps BPS provincial labels (including codes, footnotes, Sumatra spelling) and rejects sub-provincial entities", () => {
    // Verify all 38 provinces have unique BPS codes, unique grid coords, and real SVG paths
    expect(INDONESIA_PROVINCE_TILES).toHaveLength(38);
    expect(new Set(INDONESIA_PROVINCE_TILES.map((t) => t.code)).size).toBe(38);
    expect(new Set(INDONESIA_PROVINCE_TILES.map((t) => `${t.col},${t.row}`)).size).toBe(38);
    expect(Object.keys(INDONESIA_PROVINCE_PATHS)).toHaveLength(38);
    for (const tile of INDONESIA_PROVINCE_TILES) {
      const geo = INDONESIA_PROVINCE_PATHS[tile.code];
      expect(geo, `missing SVG path for ${tile.code} ${tile.name}`).toBeDefined();
      expect(geo.d.startsWith("M")).toBe(true);
      expect(geo.d.endsWith("Z")).toBe(true);
    }

    expect(matchIndonesianProvinceCode("Provinsi DKI Jakarta")).toBe("31");
    expect(matchIndonesianProvinceCode("D.K.I. Jakarta")).toBe("31");
    expect(matchIndonesianProvinceCode("D.I. Yogyakarta")).toBe("34");
    expect(matchIndonesianProvinceCode("11. Aceh*")).toBe("11");
    expect(matchIndonesianProvinceCode("6400 Kalimantan Timur 1)")).toBe("64");
    expect(matchIndonesianProvinceCode("Sumatra Utara")).toBe("12");
    expect(matchIndonesianProvinceCode("Kep. Babel")).toBe("19");
    expect(matchIndonesianProvinceCode("Papua Barat Daya")).toBe("92");

    // Aggregate & sub-provincial labels must not falsely match provinces
    expect(matchIndonesianProvinceCode("Indonesia")).toBeNull();
    expect(matchIndonesianProvinceCode("Seluruh Indonesia")).toBeNull();
    expect(matchIndonesianProvinceCode("Kota Yogyakarta")).toBeNull();
    expect(matchIndonesianProvinceCode("Kab. Aceh Besar")).toBeNull();
    expect(matchIndonesianProvinceCode("Kota Jambi")).toBeNull();
    expect(matchIndonesianProvinceCode("Kabupaten Maluku Tengah")).toBeNull();
    expect(matchIndonesianProvinceCode("Jakarta Pusat")).toBeNull();

    const map = extractProvinceMapData(
      [
        { label: "Indonesia", val: 8.5 },
        { label: "Aceh", val: "14,2" },
        { label: "DKI Jakarta", val: 4.3 },
        { label: "Kalimantan Timur", val: 5.8 },
        { label: "Papua Pegunungan", val: 29.1 },
        { label: "Bali", val: null },
        { label: "Riau", val: "" },
        { label: "Lampung", val: "-" },
      ],
      "label",
      "val",
    );
    expect(map.size).toBe(4);
    expect(map.get("11")?.value).toBeCloseTo(14.2, 4);
    expect(map.get("97")?.rank).toBe(1);
    expect(map.get("31")?.rank).toBe(4);
    expect(map.has("51")).toBe(false);
    expect(map.has("14")).toBe(false);
    expect(map.has("18")).toBe(false);
  });

  it("extracts multi-period province map options from BPS tables (skipping leading No column and empty latest year)", () => {
    const multiPeriodTable = {
      headers: ["No", "Provinsi", "2023", "2024", "2025"],
      rows: [
        [1, "Aceh", "73,4", "74,1", "-"],
        [2, "Sumatera Utara", "74,2", "74,8", ""],
        [3, "Jawa Barat", "74,9", "75,5", null],
        [4, "Kalimantan Timur", "78,2", "78,8", "-"],
        [5, "Papua", "63,1", "63,7", ""],
      ],
    };
    const meta = extractProvinceMapOptionsFromTable(multiPeriodTable);
    expect(meta).not.toBeNull();
    expect(meta?.labelColIndex).toBe(1);
    expect(meta?.periods.map((p) => p.label)).toEqual(["2023", "2024"]);
    expect(meta?.defaultColIndex).toBe(3);

    const data2024 = extractProvinceMapDataFromTable(multiPeriodTable, meta!.labelColIndex, meta!.defaultColIndex);
    expect(data2024.size).toBe(5);
    expect(data2024.get("64")?.rank).toBe(1);
    expect(data2024.get("64")?.value).toBeCloseTo(78.8, 4);

    // Kab/kota table must not trigger province map
    const kabTable = {
      headers: ["Wilayah", "2024"],
      rows: [
        ["Kota Yogyakarta", 88.2],
        ["Kab. Aceh Besar", 74.1],
        ["Kota Jambi", 79.3],
        ["Kab. Maluku Tengah", 72.5],
      ],
    };
    expect(extractProvinceMapOptionsFromTable(kabTable)).toBeNull();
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
