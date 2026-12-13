import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BpsDynamicData, BpsTableResult } from "@/lib/bps/types";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";

const mockGenerateContent = vi.fn();

vi.mock("@google/genai", async () => {
  const actual = await vi.importActual<typeof import("@google/genai")>("@google/genai");
  return {
    ...actual,
    GoogleGenAI: vi.fn().mockImplementation(function MockGoogleGenAI() {
      return {
        models: {
          generateContent: mockGenerateContent,
        },
      };
    }),
  };
});

const mockSearchStaticTables = vi.fn();
const mockGetStaticTableDetail = vi.fn();
const mockListDynamicVars = vi.fn();
const mockSearchRankedDynamicVars = vi.fn();
const mockGetDynamicData = vi.fn();
const mockGetDynamicDimensions = vi.fn();
const mockDynamicDataToTableAndChart = vi.fn();
const mockListPublications = vi.fn();
const mockGetPublicationDetail = vi.fn();
const mockResolvePublicationMetadata = vi.fn();
const mockListPressReleases = vi.fn();
const mockGetStrategicIndicators = vi.fn();
const mockSearchBpsContent = vi.fn();
const mockListCsaTables = vi.fn();
const mockGetCsaTableDetail = vi.fn();

vi.mock("@/lib/bps/domain-resolver", async () => {
  const actual = await vi.importActual<typeof import("@/lib/bps/domain-resolver")>(
    "@/lib/bps/domain-resolver",
  );
  return {
    ...actual,
    getAllDomains: vi.fn(async () => actual.FALLBACK_DOMAINS),
    resolveDomainFromQuery: async (query: string) =>
      actual.resolveLocalDomainFromQuery(query),
  };
});

vi.mock("@/lib/bps/webapi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/bps/webapi")>("@/lib/bps/webapi");
  return {
    ...actual,
    searchStaticTables: (...args: unknown[]) => mockSearchStaticTables(...args),
    getStaticTableDetail: (...args: unknown[]) => mockGetStaticTableDetail(...args),
    listDynamicVars: (...args: unknown[]) => mockListDynamicVars(...args),
    searchRankedDynamicVars: (...args: unknown[]) => mockSearchRankedDynamicVars(...args),
    getDynamicData: (...args: unknown[]) => mockGetDynamicData(...args),
    getDynamicDimensions: (...args: unknown[]) => mockGetDynamicDimensions(...args),
    dynamicDataToTableAndChart: (...args: unknown[]) =>
      mockDynamicDataToTableAndChart(...args),
    listPublications: (...args: unknown[]) => mockListPublications(...args),
    getPublicationDetail: (...args: unknown[]) => mockGetPublicationDetail(...args),
    resolvePublicationMetadata: (...args: unknown[]) =>
      mockResolvePublicationMetadata(...args),
    listPressReleases: (...args: unknown[]) => mockListPressReleases(...args),
    getStrategicIndicators: (...args: unknown[]) => mockGetStrategicIndicators(...args),
    searchBpsContent: (...args: unknown[]) => mockSearchBpsContent(...args),
    listCsaTables: (...args: unknown[]) => mockListCsaTables(...args),
    getCsaTableDetail: (...args: unknown[]) => mockGetCsaTableDetail(...args),
  };
});

vi.mock("@/lib/bps/pdf-extractor", () => ({
  extractTableFromPublicationPdf: vi.fn().mockResolvedValue({
    summary: "",
    tables: [],
    matchedPageNumbers: [],
    totalPages: 0,
    excerpts: [],
  }),
  extractPublicationCatalogAndPrimaryTables: vi.fn().mockResolvedValue({
    catalog: [],
    tables: [],
    matchedPageNumbers: [],
    totalPages: 0,
  }),
}));

vi.mock("@/lib/bps/scraper", async () => {
  const actual = await vi.importActual<typeof import("@/lib/bps/scraper")>("@/lib/bps/scraper");
  return {
    ...actual,
    globalSearchBps: vi.fn().mockResolvedValue([]),
    scrapeStatisticsTables: vi.fn().mockResolvedValue([]),
    scrapePublications: vi.fn().mockResolvedValue([]),
    scrapePressReleases: vi.fn().mockResolvedValue([]),
  };
});

import { resetGeminiKeyCooldowns, runBpsDataAgent } from "../orchestrator";

describe("/banding end-to-end orchestrator flows", () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    resetGeminiKeyCooldowns();
    process.env = { ...origEnv };
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GEMINI_API_KEYS;
    process.env.BPS_API_KEY = createEphemeralTestCredential("bps");

    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockGetStaticTableDetail.mockResolvedValue(null);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockGetDynamicData.mockResolvedValue(null);
    mockGetDynamicDimensions.mockResolvedValue({ vervar: [], turvar: [], th: [], turtahun: [] });
    mockListPublications.mockResolvedValue([]);
    mockGetPublicationDetail.mockResolvedValue(null);
    mockResolvePublicationMetadata.mockResolvedValue(null);
    mockListPressReleases.mockResolvedValue([]);
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockListCsaTables.mockResolvedValue([]);
    mockGetCsaTableDetail.mockResolvedValue(null);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network fetch disabled in unit test")),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...origEnv };
  });

  it("extracts exact 2025 comparison table and bar chart for Jawa Barat vs Jawa Tengah via national province data", async () => {
    mockSearchRankedDynamicVars.mockImplementation(async (domain: string) => {
      if (domain === "0000") {
        return {
          items: [
            {
              var_id: 192,
              title: "Persentase Penduduk Miskin Menurut Provinsi",
              unit: "Persen",
              score: 98,
            },
          ],
          total: 1,
        };
      }
      return { items: [], total: 0 };
    });

    const mockDynData: BpsDynamicData = {
      varId: "192",
      title: "Persentase Penduduk Miskin Menurut Provinsi",
      unit: "Persen",
      labelvervar: "Provinsi",
      domain: "0000",
      vervar: [],
      turvar: [],
      tahun: [],
      turtahun: [],
      datacontent: {},
    };
    mockGetDynamicData.mockResolvedValue(mockDynData);

    const nationalTable: BpsTableResult = {
      id: "dyn-192",
      title: "Persentase Penduduk Miskin Menurut Provinsi",
      domain: "0000",
      source: "dynamic",
      unit: "Persen",
      headers: ["Provinsi", "2024", "2025", "2026"],
      rows: [
        ["Jawa Barat", 7.46, 7.12, 6.95],
        ["Jawa Tengah", 10.47, 9.98, 9.75],
      ],
      officialUrl: "https://www.bps.go.id/id/statistics-table/2/MTkyIzI=/miskin-provinsi.html",
    };
    mockDynamicDataToTableAndChart.mockReturnValue({
      table: nationalTable,
      chart: null,
    });

    const res = await runBpsDataAgent(
      "/banding kemiskinan jawa barat dan jawa tengah tahun 2025",
    );

    expect(res.activeSkill).toBe("/banding");
    expect(res.tables.length).toBeGreaterThan(0);
    expect(res.tables[0]?.id.startsWith("banding-")).toBe(true);
    expect(res.tables[0]?.rows).toEqual([
      ["Jawa Barat", "Persentase Penduduk Miskin Menurut Provinsi", "2025", 7.12, "Persen"],
      ["Jawa Tengah", "Persentase Penduduk Miskin Menurut Provinsi", "2025", 9.98, "Persen"],
    ]);
    expect(res.charts[0]?.data).toEqual([
      { wilayah: "Jawa Barat", nilai: 7.12 },
      { wilayah: "Jawa Tengah", nilai: 9.98 },
    ]);
    expect(res.answer).toContain("7.12");
    expect(res.answer).toContain("9.98");
  });

  it("recovers multi-region comparison artifacts automatically in Gemini mode when Gemini misses side-by-side table", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");

    // Gemini skips tools or only gives prose without synthesizing a banding- table
    mockGenerateContent.mockResolvedValueOnce({
      text: "Berikut perbandingan tingkat kemiskinan Jawa Barat dan Jawa Tengah tahun 2025.",
      functionCalls: [],
    });

    mockSearchRankedDynamicVars.mockImplementation(async (domain: string) => {
      if (domain === "0000") {
        return {
          items: [
            {
              var_id: 192,
              title: "Persentase Penduduk Miskin Menurut Provinsi",
              unit: "Persen",
              score: 98,
            },
          ],
          total: 1,
        };
      }
      return { items: [], total: 0 };
    });

    mockGetDynamicData.mockResolvedValue({
      varId: "192",
      title: "Persentase Penduduk Miskin Menurut Provinsi",
      unit: "Persen",
      labelvervar: "Provinsi",
      domain: "0000",
      vervar: [],
      turvar: [],
      tahun: [],
      turtahun: [],
      datacontent: {},
    });

    mockDynamicDataToTableAndChart.mockReturnValue({
      table: {
        id: "dyn-192",
        title: "Persentase Penduduk Miskin Menurut Provinsi",
        domain: "0000",
        source: "dynamic",
        unit: "Persen",
        headers: ["Provinsi", "2025"],
        rows: [
          ["Jawa Barat", "7,12"],
          ["Jawa Tengah", "9,98"],
        ],
        officialUrl: "https://www.bps.go.id/id/statistics-table/2/MTkyIzI=/miskin-provinsi.html",
      },
      chart: null,
    });

    const res = await runBpsDataAgent(
      "/banding kemiskinan jawa barat dan jawa tengah tahun 2025",
    );

    expect(res.mode).toBe("gemini");
    expect(res.tables[0]?.id.startsWith("banding-")).toBe(true);
    expect(res.charts[0]?.data).toEqual([
      { wilayah: "Jawa Barat", nilai: 7.12 },
      { wilayah: "Jawa Tengah", nilai: 9.98 },
    ]);
    // Verify Gemini received multi-region system guidance rather than a single-province restriction
    const firstCallConfig = mockGenerateContent.mock.calls[0]?.[0]?.config as {
      systemInstruction?: string;
    };
    expect(firstCallConfig?.systemInstruction).toContain("PERBANDINGAN LINTAS WILAYAH TERDETEKSI");
    expect(firstCallConfig?.systemInstruction).toContain('domain="3200"');
    expect(firstCallConfig?.systemInstruction).toContain('domain="3300"');
  });
});
