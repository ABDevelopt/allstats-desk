import { describe, expect, it } from "vitest";
import { resolveBpsOntology } from "@/lib/bps/ontology";
import { parseBpsNumericValue } from "@/lib/bps/text";
import type { BpsTableResult } from "@/lib/bps/types";
import {
  buildPeriodComparisonArtifacts,
  buildRegionComparisonArtifacts,
  extractComparisonSpec,
  extractMultiRegionFromTable,
  findMatchingRowForRegion,
  harmonizeRegionCandidates,
  pickComparisonValueColumns,
} from "../comparison";

describe("Comparison helpers for /banding", () => {
  it("parses Indonesian comma decimals and dot decimals without corrupting values like 8.45", () => {
    expect(parseBpsNumericValue("8.45")).toBe(8.45);
    expect(parseBpsNumericValue("8,45")).toBe(8.45);
    expect(parseBpsNumericValue("8,45%")).toBe(8.45);
    expect(parseBpsNumericValue("1.234,56")).toBe(1234.56);
    expect(parseBpsNumericValue("1,234.56")).toBe(1234.56);
    expect(parseBpsNumericValue("-")).toBeNull();
  });

  it("extracts explicit year, multiple regions, and clean topic from /banding prompts", () => {
    const query = "kemiskinan jawa barat dan jawa tengah tahun 2025";
    const ontologyRes = resolveBpsOntology(query);
    const spec = extractComparisonSpec(query, ontologyRes);

    expect(spec.explicitYears).toEqual([2025]);
    expect(spec.regions.map((r) => r.domain.domain_id)).toEqual(["3200", "3300"]);
    expect(spec.cleanTopic).toBe("kemiskinan");
    expect(spec.searchKeywords.length).toBeGreaterThan(0);
    expect(spec.searchKeywords.join(" ")).not.toContain("2025");
  });

  it("selects requested year columns accurately even when newer periods exist", () => {
    const headers = ["Provinsi", "2023", "2024", "Maret 2025", "September 2025", "2026"];
    const rows = [
      ["Jawa Barat", 7.62, 7.46, 7.21, "7.08", 6.95],
      ["Jawa Tengah", 10.77, 10.47, 10.12, "9.95", 9.81],
    ];

    const cols2025 = pickComparisonValueColumns(headers, rows, [2025]);
    expect(cols2025).toHaveLength(1);
    expect(cols2025[0]?.colIdx).toBe(4);
    expect(cols2025[0]?.header).toBe("September 2025");

    const colsMulti = pickComparisonValueColumns(headers, rows, [2023, 2025]);
    expect(colsMulti.map((c) => c.colIdx)).toEqual([1, 4]);
  });

  it("extracts exact target-year values across provinces from a single national comparative table", () => {
    const table: BpsTableResult = {
      id: "dyn-192",
      title: "Persentase Penduduk Miskin Menurut Provinsi",
      domain: "0000",
      source: "dynamic",
      unit: "Persen",
      headers: ["Provinsi", "2024", "2025", "2026"],
      rows: [
        ["Aceh", 14.23, 13.85, 13.5],
        ["Jawa Barat", 7.46, "7.12", 6.95],
        ["Jawa Tengah", 10.47, "9.98", 9.75],
      ],
      officialUrl: "https://www.bps.go.id/id/statistics-table/2/MTkyIzI=/persentase-penduduk-miskin.html",
    };

    const entries = extractMultiRegionFromTable(
      table,
      [
        { domain_id: "3200", domain_name: "Jawa Barat", domain_url: "https://jabar.bps.go.id", level: "province" },
        { domain_id: "3300", domain_name: "Jawa Tengah", domain_url: "https://jateng.bps.go.id", level: "province" },
      ],
      [2025],
    );

    expect(entries).not.toBeNull();
    expect(entries).toHaveLength(2);
    expect(entries?.[0]).toMatchObject({
      region: "Jawa Barat",
      period: "2025",
      numVal: 7.12,
      unit: "Persen",
    });
    expect(entries?.[1]).toMatchObject({
      region: "Jawa Tengah",
      period: "2025",
      numVal: 9.98,
      unit: "Persen",
    });

    const built = buildRegionComparisonArtifacts("kemiskinan", entries!, [2025]);
    expect(built.table.id.startsWith("banding-")).toBe(true);
    expect(built.table.title).toContain("Jawa Barat vs Jawa Tengah (2025)");
    expect(built.chart?.data).toEqual([
      { wilayah: "Jawa Barat", nilai: 7.12 },
      { wilayah: "Jawa Tengah", nilai: 9.98 },
    ]);
  });

  it("does not fall back to a random sub-regency row when a multi-row province table lacks an aggregate row", () => {
    const subRegencyRows = [
      ["Kabupaten Bogor", 7.5],
      ["Kabupaten Sukabumi", 7.1],
    ];
    const jabar = {
      domain_id: "3200",
      domain_name: "Jawa Barat",
      domain_url: "https://jabar.bps.go.id",
      level: "province" as const,
    };

    expect(findMatchingRowForRegion(subRegencyRows, jabar, true)).toBeNull();
    expect(
      findMatchingRowForRegion([...subRegencyRows, ["Jawa Barat", 7.12]], jabar, true),
    ).toEqual(["Jawa Barat", 7.12]);
  });

  it("harmonizes units across regions and builds period comparison artifacts", () => {
    const harmonized = harmonizeRegionCandidates([
      [
        {
          domainId: "3200",
          region: "Jawa Barat",
          title: "Jumlah Penduduk Miskin",
          period: "2025",
          rawVal: 3670,
          numVal: 3670,
          unit: "Ribu Jiwa",
        },
        {
          domainId: "3200",
          region: "Jawa Barat",
          title: "Persentase Penduduk Miskin",
          period: "2025",
          rawVal: 7.12,
          numVal: 7.12,
          unit: "Persen",
        },
      ],
      [
        {
          domainId: "3300",
          region: "Jawa Tengah",
          title: "Persentase Penduduk Miskin",
          period: "2025",
          rawVal: 9.98,
          numVal: 9.98,
          unit: "Persen",
        },
      ],
    ]);

    expect(harmonized.map((h) => h.unit)).toEqual(["Persen", "Persen"]);

    const sourceTable: BpsTableResult = {
      id: "dyn-1",
      title: "Persentase Penduduk Miskin Jawa Barat",
      domain: "3200",
      source: "dynamic",
      unit: "Persen",
      headers: ["Wilayah", "2023", "2024", "2025"],
      rows: [["Jawa Barat", 7.62, 7.46, 7.12]],
    };
    const cols = pickComparisonValueColumns(sourceTable.headers, sourceTable.rows, [2023, 2025]);
    const periodBuilt = buildPeriodComparisonArtifacts(
      "kemiskinan",
      "Jawa Barat",
      "3200",
      sourceTable,
      cols,
      sourceTable.rows[0]!,
    );
    expect(periodBuilt?.table.rows).toEqual([
      ["2023", 7.62, "Persen"],
      ["2025", 7.12, "Persen"],
    ]);
    expect(periodBuilt?.chart?.data).toEqual([
      { period: "2023", nilai: 7.62 },
      { period: "2025", nilai: 7.12 },
    ]);
  });

  it("aligns the latest month across formats, excluding other measures and frequencies", () => {
    const make = (domainId: string, period: string, title: string, unit = "Persen") => ({
      domainId, period, title, unit, region: domainId, numVal: 1, rawVal: 1,
    });
    const a = make("6400", "2026 - November", "Inflasi m-to-m");
    const b = make("6300", "Nov 2026", "Inflasi Bulanan", "%");
    const october = make("6400", "Oktober 2026", "Inflasi bulanan");
    const otherOctober = make("6300", "2026-10", "Inflasi m-to-m");
    const sets = [[a,october], [otherOctober,b]];
    expect(harmonizeRegionCandidates(sets,"inflasi").map(e=>e.period))
      .toEqual(["November 2026","November 2026"]);
    expect(harmonizeRegionCandidates(sets,"inflasi Oktober").map(e=>e.period))
      .toEqual(["Oktober 2026","Oktober 2026"]);
    expect(harmonizeRegionCandidates(sets,"inflasi y-on-y")).toEqual([]);
    for (const mismatch of [
      { ...b, title: "Inflasi year-on-year" }, { ...b, title: "Inflasi y-to-d" },
      { ...b, period: "Triwulan IV 2026" }, { ...b, period: "November 2025" },
      { ...b, unit: "Indeks" }, { ...b, period: "Terbaru" },
    ]) expect(harmonizeRegionCandidates([[a],[mismatch]],"inflasi")).toEqual([]);
    expect(harmonizeRegionCandidates([...sets,[]],"inflasi")).toEqual([]);
  });

  it("never compares October to November even within the same year", () => {
    const harmonized = harmonizeRegionCandidates([
      [
        {
          domainId: "6400",
          region: "Kalimantan Timur",
          title: "Inflasi (Termasuk Tarakan)",
          period: "2015 - Tahunan",
          rawVal: 4.89,
          numVal: 4.89,
          unit: "Persen",
        },
        {
          domainId: "6400",
          region: "Kalimantan Timur",
          title: "Inflasi Bulanan (m-to-m)",
          period: "Oktober 2026",
          rawVal: 0.07,
          numVal: 0.07,
          unit: "Persen",
        },
      ],
      [
        {
          domainId: "6300",
          region: "Kalimantan Selatan",
          title: "Inflasi Month to Month",
          period: "November 2026",
          rawVal: 0.02,
          numVal: 0.02,
          unit: "Persen",
        },
      ],
    ]);
    expect(harmonized).toEqual([]);
  });

  it("drops a stray slash when extractComparisonSpec receives '/banding' directly", () => {
    const q = "/banding bandiingkan dengan inflasi kalsel";
    const spec = extractComparisonSpec(q, resolveBpsOntology(q));
    expect(spec.cleanTopic).toBe("inflasi");
    expect(spec.regions.map((r) => r.domain.domain_id)).toEqual(["6300"]);
  });
});
