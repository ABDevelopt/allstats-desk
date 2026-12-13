import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BpsChartSeries,
  BpsDomain,
  BpsDynamicData,
  BpsPressRelease,
  BpsPublication,
  BpsSearchResult,
  BpsStrategicIndicator,
  BpsTableResult,
} from "@/lib/bps/types";

const mockGenerateContent = vi.fn();

vi.mock("@google/genai", async () => {
  const actual = await vi.importActual<typeof import("@google/genai")>(
    "@google/genai",
  );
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

const mockResolveDomainFromQuery = vi.fn();
vi.mock("@/lib/bps/domain-resolver", async () => {
  const actual = await vi.importActual<typeof import("@/lib/bps/domain-resolver")>(
    "@/lib/bps/domain-resolver",
  );
  return {
    ...actual,
    resolveDomainFromQuery: (...args: unknown[]) =>
      mockResolveDomainFromQuery(...args),
  };
});

const mockSearchStaticTables = vi.fn();
const mockGetStaticTableDetail = vi.fn();
const mockListDynamicVars = vi.fn();
const mockSearchRankedDynamicVars = vi.fn();
const mockGetDynamicDimensions = vi.fn();
const mockGetDynamicData = vi.fn();
const mockDynamicDataToTableAndChart = vi.fn();
const mockListPublications = vi.fn();
const mockGetPublicationDetail = vi.fn();
const mockResolvePublicationMetadata = vi.fn();
const mockListPressReleases = vi.fn();
const mockGetStrategicIndicators = vi.fn();
const mockSearchBpsContent = vi.fn();
const mockListCsaTables = vi.fn();
const mockGetCsaTableDetail = vi.fn();

vi.mock("@/lib/bps/webapi", async () => {
  const actual = await vi.importActual<typeof import("@/lib/bps/webapi")>(
    "@/lib/bps/webapi",
  );
  return {
    ...actual,
    searchStaticTables: (...args: unknown[]) => mockSearchStaticTables(...args),
    getStaticTableDetail: (...args: unknown[]) =>
      mockGetStaticTableDetail(...args),
    listDynamicVars: (...args: unknown[]) => mockListDynamicVars(...args),
    searchRankedDynamicVars: (...args: unknown[]) =>
      mockSearchRankedDynamicVars(...args),
    getDynamicDimensions: (...args: unknown[]) =>
      mockGetDynamicDimensions(...args),
    getDynamicData: (...args: unknown[]) => mockGetDynamicData(...args),
    dynamicDataToTableAndChart: (...args: unknown[]) =>
      mockDynamicDataToTableAndChart(...args),
    listPublications: (...args: unknown[]) => mockListPublications(...args),
    getPublicationDetail: (...args: unknown[]) =>
      mockGetPublicationDetail(...args),
    resolvePublicationMetadata: (...args: unknown[]) =>
      mockResolvePublicationMetadata(...args),
    listPressReleases: (...args: unknown[]) => mockListPressReleases(...args),
    getStrategicIndicators: (...args: unknown[]) =>
      mockGetStrategicIndicators(...args),
    searchBpsContent: (...args: unknown[]) => mockSearchBpsContent(...args),
    listCsaTables: (...args: unknown[]) => mockListCsaTables(...args),
    getCsaTableDetail: (...args: unknown[]) => mockGetCsaTableDetail(...args),
  };
});

const mockExtractTableFromPublicationPdf = vi.fn();
const mockExtractPublicationCatalogAndPrimaryTables = vi.fn();
vi.mock("@/lib/bps/pdf-extractor", () => ({
  extractTableFromPublicationPdf: (...args: unknown[]) =>
    mockExtractTableFromPublicationPdf(...args),
  extractPublicationCatalogAndPrimaryTables: (...args: unknown[]) =>
    mockExtractPublicationCatalogAndPrimaryTables(...args),
}));

const mockGlobalSearchBps = vi.fn();
const mockScrapeStatisticsTables = vi.fn();
const mockScrapePublications = vi.fn();
const mockScrapePressReleases = vi.fn();

vi.mock("@/lib/bps/scraper", () => ({
  globalSearchBps: (...args: unknown[]) => mockGlobalSearchBps(...args),
  scrapeStatisticsTables: (...args: unknown[]) =>
    mockScrapeStatisticsTables(...args),
  scrapePublications: (...args: unknown[]) => mockScrapePublications(...args),
  scrapePressReleases: (...args: unknown[]) => mockScrapePressReleases(...args),
}));

import { POST as chatPost } from "@/app/api/chat/route";
import { POST as exportPost } from "@/app/api/export/route";
import {
  buildGeminiContents,
  buildNextWorkingMemory,
  compactAssistantHistoryText,
  extractExplicitTopicKeyword,
  extractSearchKeyword,
  finalizeRelevantSources,
  findUngroundedNumbers,
  getGeminiApiKeys,
  isAbortError,
  isFollowUpQuery,
  resetGeminiKeyCooldowns,
  resolveConversationContext,
  runBpsDataAgent,
  sanitizeErrorMessage,
  scoreTableRelevance,
  stripGenericBpsLinks,
  syncAnswerAndResultPanel,
} from "@/lib/agent/orchestrator";
import { createAgentAccumulator, executeAgentTool } from "@/lib/agent/tools";
import {
  createEphemeralPrefixedSample,
  createEphemeralTestCredential,
} from "@/lib/test-utils/ephemeral-keys";

const KALTIM_DOMAIN: BpsDomain = {
  domain_id: "6400",
  domain_name: "Kalimantan Timur",
  domain_url: "https://kaltim.bps.go.id",
  level: "province",
};

const SAMPLE_STATIC_TABLE: BpsTableResult = {
  id: "tbl-kemiskinan-6400",
  title: "Persentase Penduduk Miskin Kalimantan Timur Menurut Kabupaten/Kota",
  domain: "6400",
  domainName: "Kalimantan Timur",
  source: "webapi",
  unit: "Persen",
  updatedAt: "2025-07-15",
  headers: ["Kabupaten/Kota", "2024", "2025"],
  rows: [
    ["Penajam Paser Utara", 6.81, 6.45],
    ["Balikpapan", 2.31, 2.18],
  ],
  officialUrl: "https://kaltim.bps.go.id/statictable/kemiskinan",
};

const SAMPLE_DYNAMIC_DATA: BpsDynamicData = {
  varId: 192,
  title: "Persentase Penduduk Miskin (Persen)",
  domain: "6400",
  domainName: "Kalimantan Timur",
  unit: "Persen",
  vervar: [{ val: 6409, label: "Penajam Paser Utara" }],
  turvar: [{ val: 0, label: "Total" }],
  tahun: [
    { val: 124, label: "2024" },
    { val: 125, label: "2025" },
  ],
  turtahun: [{ val: 0, label: "Tahunan" }],
  datacontent: {
    "640919201240": 6.81,
    "640919201250": 6.45,
  },
};

const SAMPLE_DYNAMIC_TABLE: BpsTableResult = {
  id: "dyn-192",
  title: "Persentase Penduduk Miskin (Persen)",
  domain: "6400",
  domainName: "Kalimantan Timur",
  source: "dynamic",
  unit: "Persen",
  headers: ["Wilayah", "2024", "2025"],
  rows: [["Penajam Paser Utara", 6.81, 6.45]],
  officialUrl: "https://kaltim.bps.go.id",
};

const SAMPLE_CHART: BpsChartSeries = {
  id: "chart-192",
  title: "Tren Persentase Penduduk Miskin",
  unit: "Persen",
  xAxisKey: "period",
  seriesKeys: [{ key: "6409", label: "Penajam Paser Utara" }],
  data: [
    { period: "2024", "6409": 6.81 },
    { period: "2025", "6409": 6.45 },
  ],
  chartType: "line",
};

const SAMPLE_PUBLICATION: BpsPublication = {
  pub_id: "pub-101",
  title: "Profil Kemiskinan Kalimantan Timur 2025",
  domain: "6400",
  domainName: "Kalimantan Timur",
  abstract: "Ringkasan profil kemiskinan.",
  rl_date: "2025-08-01",
  size: "2.4 MB",
  pdf: "https://kaltim.bps.go.id/pub/101.pdf",
  officialUrl: "https://kaltim.bps.go.id/publication/101",
};

const SAMPLE_BRS: BpsPressRelease = {
  brs_id: "brs-202",
  title: "Berita Resmi Statistik: Profil Kemiskinan Maret 2025",
  domain: "6400",
  domainName: "Kalimantan Timur",
  abstract: "Persentase penduduk miskin turun menjadi 6,45 persen.",
  rl_date: "2025-07-15",
  pdf: "https://kaltim.bps.go.id/brs/202.pdf",
  officialUrl: "https://kaltim.bps.go.id/pressrelease/202",
};

const SAMPLE_INDICATOR: BpsStrategicIndicator = {
  id: "ind-1",
  title: "Persentase Penduduk Miskin",
  value: 5.78,
  unit: "Persen",
  period: "Maret 2025",
  domain: "6400",
  domainName: "Kalimantan Timur",
  officialUrl: "https://kaltim.bps.go.id",
};

const SAMPLE_SEARCH_HIT: BpsSearchResult = {
  id: "search-1",
  title: "Kemiskinan di Kalimantan Timur 2025",
  snippet: "Data kemiskinan terbaru BPS.",
  domain: "6400",
  domainName: "Kalimantan Timur",
  date: "2025-07-15",
  url: "https://www.bps.go.id/id/pressrelease/2025/07/15/kemiskinan.html",
  source: "scraper",
};

describe("BPS Agent Orchestrator & Tools", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    resetGeminiKeyCooldowns();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GEMINI_API_KEY_3;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.GEMINI_MODEL;
    process.env.BPS_API_KEY = createEphemeralTestCredential("bps");

    mockResolveDomainFromQuery.mockResolvedValue({
      domain: KALTIM_DOMAIN,
      matchedTerm: "kalimantan timur",
    });
    mockSearchStaticTables.mockResolvedValue({
      items: [{ table_id: "tbl-kemiskinan-6400", title: SAMPLE_STATIC_TABLE.title }],
      total: 1,
    });
    mockGetStaticTableDetail.mockResolvedValue(SAMPLE_STATIC_TABLE);
    mockListDynamicVars.mockResolvedValue({
      items: [{ var_id: 192, title: "Persentase Penduduk Miskin", unit: "Persen" }],
      total: 1,
    });
    mockSearchRankedDynamicVars.mockResolvedValue({
      items: [
        {
          var_id: 192,
          title: "Persentase Penduduk Miskin",
          unit: "Persen",
          sub_name: "Kemiskinan dan Ketimpangan",
          score: 120,
        },
      ],
      total: 1,
    });
    mockGetDynamicData.mockResolvedValue(SAMPLE_DYNAMIC_DATA);
    mockGetDynamicDimensions.mockResolvedValue({
      vervar: [],
      turvar: [],
      th: [],
      turtahun: [],
    });
    mockDynamicDataToTableAndChart.mockReturnValue({
      table: SAMPLE_DYNAMIC_TABLE,
      chart: SAMPLE_CHART,
    });
    mockListPublications.mockResolvedValue([SAMPLE_PUBLICATION]);
    mockGetPublicationDetail.mockResolvedValue(SAMPLE_PUBLICATION);
    mockResolvePublicationMetadata.mockImplementation(
      async (domain: string, options?: { pubId?: string }) => {
        if (options?.pubId) {
          return mockGetPublicationDetail(domain, options.pubId);
        }
        return null;
      },
    );
    mockListPressReleases.mockResolvedValue([SAMPLE_BRS]);
    mockGetStrategicIndicators.mockResolvedValue([SAMPLE_INDICATOR]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockListCsaTables.mockResolvedValue([]);
    mockGetCsaTableDetail.mockResolvedValue(null);
    mockExtractTableFromPublicationPdf.mockResolvedValue({
      summary: "Diekstrak dari PDF.",
      tables: [],
      matchedPageNumbers: [12],
      totalPages: 120,
      excerpts: [{ page: 12, excerpt: "Tabel 4.1 Kemiskinan 2025: 6,45%" }],
    });
    mockExtractPublicationCatalogAndPrimaryTables.mockResolvedValue({
      catalog: [],
      tables: [],
      matchedPageNumbers: [],
      totalPages: 0,
    });
    mockGlobalSearchBps.mockResolvedValue([SAMPLE_SEARCH_HIT]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network fetch disabled in unit test")),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...originalEnv };
  });

  it("cleans Indonesian stopwords, artifact words, and matched region names from search keywords", () => {
    const kw = extractSearchKeyword(
      "Tolong cari data BPS terbaru tentang penduduk miskin di Kalimantan Timur tahun 2025",
      KALTIM_DOMAIN,
      "kalimantan timur",
    );
    expect(kw).toBe("penduduk miskin");

    expect(extractSearchKeyword("Publikasi ekspor impor 2026")).toBe(
      "ekspor impor",
    );
    expect(
      extractSearchKeyword("Berita resmi statistik inflasi terbaru"),
    ).toBe("inflasi");
  });

  it("uses scraped table url or constructs canonical table url without generic keyword links in fallback mode", async () => {
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([
      {
        id: "1234",
        title: "Ekspor Impor Indonesia",
        url: "https://www.bps.go.id/id/statistics-table/1/MTIzNCMx/ekspor-impor-indonesia.html",
      },
      {
        id: "5678",
        title: "Nilai Ekspor Nonmigas",
      },
    ]);

    const result = await runBpsDataAgent("Publikasi ekspor impor 2026");
    expect(mockGlobalSearchBps).toHaveBeenCalledWith(
      "ekspor impor Kalimantan Timur",
      "all",
      1,
      "6400",
      false,
    );
    expect(result.resources[0]?.officialUrl).toBe(
      "https://www.bps.go.id/id/statistics-table/1/MTIzNCMx/ekspor-impor-indonesia.html",
    );
    expect(result.resources[1]?.officialUrl).toBe(
      "https://www.bps.go.id/id/statistics-table/1/NTY3OCMx/nilai-ekspor-nonmigas.html",
    );
    expect(result.sources[0]?.url).not.toContain("?subject=");
    expect(result.sources[1]?.url).not.toContain("?keyword=");
  });

  it("materializes Web API strategic indicators as a structured table with explicit Web API provenance and no generic bps.go.id URLs", async () => {
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockGetStrategicIndicators.mockResolvedValue([
      {
        id: "14",
        title: "Persentase Penduduk Miskin, Maret 2026",
        value: 8.07,
        unit: "Persen",
        period: "Maret 2026",
        domain: "0000",
        varId: 192,
        hashId: "MTkyIzI=",
        officialUrl:
          "https://www.bps.go.id/id/statistics-table/2/MTkyIzI=/persentase-penduduk-miskin-maret-2026.html",
        apiEndpoint:
          "https://webapi.bps.go.id/v1/api/list/model/indicators/domain/0000/lang/ind/",
      },
    ]);
    mockResolveDomainFromQuery.mockResolvedValueOnce({
      domain: {
        domain_id: "0000",
        domain_name: "Indonesia",
        domain_url: "https://www.bps.go.id",
        level: "national",
      },
    });

    const result = await runBpsDataAgent("Persentase penduduk miskin Indonesia terbaru");
    expect(result.tables).toHaveLength(1);
    expect(result.tables[0]?.source).toBe("webapi");
    expect(result.tables[0]?.apiEndpoint).toContain("/list/model/indicators/domain/0000/");
    expect(result.tables[0]?.rows[0]).toContain("Persentase Penduduk Miskin, Maret 2026");
    expect(result.tables[0]?.notes).not.toContain("webapi.bps.go.id/v1/api");
    expect(result.tables[0]?.notes).not.toContain("Web API BPS");
    expect(result.answer).toContain("| Indikator | Nilai | Satuan | Periode |");
    expect(result.answer).toContain("Portal Resmi BPS");
    expect(result.answer).not.toContain("Web API BPS");
    expect(result.answer).not.toContain("webapi.bps.go.id/v1/api");
    expect(result.sources[0]?.url).toBe(
      "https://www.bps.go.id/id/statistics-table/2/MTkyIzI=/persentase-penduduk-miskin-maret-2026.html",
    );
  });

  it("queries searchBpsContent and globalSearchBps with 'all' while normalizing Web API v1 calls to '0000'", async () => {
    mockResolveDomainFromQuery.mockResolvedValueOnce({
      domain: {
        domain_id: "all",
        domain_name: "Semua Domain BPS",
        domain_url: "https://www.bps.go.id",
        level: "all",
      },
    });
    mockSearchStaticTables.mockResolvedValueOnce({ items: [], total: 0 });
    mockListDynamicVars.mockResolvedValueOnce({ items: [], total: 0 });
    mockListPublications.mockResolvedValueOnce([]);
    mockListPressReleases.mockResolvedValueOnce([]);
    mockGetStrategicIndicators.mockResolvedValueOnce([]);
    mockGlobalSearchBps.mockResolvedValueOnce([]);

    const result = await runBpsDataAgent("Ekspor impor terbaru");
    expect(result.resolvedDomain?.domain_id).toBe("all");
    expect(mockSearchStaticTables).toHaveBeenCalledWith("0000", "ekspor impor", 1);
    expect(mockGlobalSearchBps).toHaveBeenCalledWith(
      "ekspor impor",
      "all",
      1,
      "all",
      false,
    );
    expect(mockSearchBpsContent).toHaveBeenCalledWith(
      "all",
      "tablestatistic",
      "ekspor impor",
      { page: 1, perpage: 6 },
    );
  });

  it("scrubs secrets from error messages", () => {
    const geminiKey = createEphemeralPrefixedSample([65, 73, 122, 97]);
    const bpsKey = createEphemeralTestCredential("SecretBpsToken");
    process.env.GEMINI_API_KEY = geminiKey;
    process.env.BPS_API_KEY = bpsKey;
    const msg = sanitizeErrorMessage(
      new Error(
        `Request failed for https://webapi.bps.go.id/v1/api/list/key/${bpsKey}/ with ${geminiKey}`,
      ),
    );
    expect(msg).not.toContain(bpsKey);
    expect(msg).not.toContain(geminiKey);
    expect(msg).toContain("[REDACTED]");
  });

  it("includes network cause code in sanitizeErrorMessage without leaking secrets", () => {
    const causeKey = createEphemeralPrefixedSample([65, 73, 122, 97]);
    process.env.GEMINI_API_KEY = causeKey;
    const cause = Object.assign(
      new Error(`connect ETIMEDOUT 142.250.4.95:443?key=${causeKey}`),
      { code: "ETIMEDOUT" },
    );
    const err = new TypeError("fetch failed", { cause });
    const msg = sanitizeErrorMessage(err);
    expect(msg).toContain("fetch failed");
    expect(msg).toContain("ETIMEDOUT");
    expect(msg).not.toContain(causeKey);
  });

  it("dispatches tools and accumulates tables, charts, resources, and citations", async () => {
    const acc = createAgentAccumulator();

    const reg = await executeAgentTool("resolve_region", { query: "Kaltim" }, acc);
    expect(reg.domain).toEqual(KALTIM_DOMAIN);
    expect(acc.resolvedDomain).toEqual(KALTIM_DOMAIN);

    await executeAgentTool(
      "get_static_table_detail",
      { domain: "6400", tableId: "tbl-kemiskinan-6400" },
      acc,
    );
    await executeAgentTool("get_dynamic_data", { varId: "192" }, acc);
    await executeAgentTool("get_publications", { keyword: "kemiskinan" }, acc);

    expect(acc.tables).toHaveLength(2);
    expect(acc.charts).toHaveLength(1);
    expect(acc.resources).toHaveLength(1);
    expect(acc.sources).toHaveLength(3);
    expect(acc.toolsCalled).toEqual([
      "resolve_region",
      "get_static_table_detail",
      "get_dynamic_data",
      "get_publications",
    ]);
  });

  it("runs deterministic fallback mode when GEMINI_API_KEY is unset", async () => {
    const result = await runBpsDataAgent(
      "Cari data penduduk miskin Kalimantan Timur terbaru",
    );

    expect(result.mode).toBe("fallback");
    expect(result.resolvedDomain).toEqual(KALTIM_DOMAIN);
    expect(result.tables.length).toBeGreaterThanOrEqual(2);
    expect(result.charts).toHaveLength(1);
    expect(result.resources.length).toBeGreaterThanOrEqual(3);
    expect(result.sources.length).toBeGreaterThanOrEqual(4);
    expect(result.answer).toContain("Kalimantan Timur");
    expect(result.answer).toContain("Wilayah Kalimantan Timur");
    expect(result.answer).not.toContain("Domain `6400`");
    expect(result.answer).not.toContain("(6400)");
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("runs Gemini tool-calling loop when GEMINI_API_KEY is set", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "call-1",
            name: "resolve_region",
            args: { query: "Kalimantan Timur" },
          },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    id: "call-1",
                    name: "resolve_region",
                    args: { query: "Kalimantan Timur" },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "call-2",
            name: "get_static_table_detail",
            args: { domain: "6400", tableId: "tbl-kemiskinan-6400" },
          },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    id: "call-2",
                    name: "get_static_table_detail",
                    args: { domain: "6400", tableId: "tbl-kemiskinan-6400" },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "Persentase penduduk miskin di Kalimantan Timur tahun 2025 pada Penajam Paser Utara adalah 6,45 persen.",
      });

    const result = await runBpsDataAgent(
      "Berapa persentase penduduk miskin Kalimantan Timur?",
      [
        {
          id: "h1",
          role: "user",
          content: "Halo",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    );

    expect(mockGenerateContent).toHaveBeenCalledTimes(3);
    expect(result.mode).toBe("gemini");
    expect(result.resolvedDomain).toEqual(KALTIM_DOMAIN);
    expect(result.tables).toHaveLength(1);
    expect(result.sources).toHaveLength(1);
    expect(result.toolsCalled).toEqual([
      "resolve_region",
      "get_static_table_detail",
    ]);
    expect(result.answer).toContain("6,45 persen");
  });

  it("falls back gracefully without leaking keys when Gemini throws", async () => {
    const primaryKey = createEphemeralPrefixedSample([65, 73, 122, 97]);
    const secondaryKey = createEphemeralPrefixedSample([65, 81, 46]);
    process.env.GEMINI_API_KEY = primaryKey;
    process.env.GEMINI_API_KEY_2 = secondaryKey;
    mockGenerateContent
      .mockRejectedValueOnce(new Error(`401 Invalid API key ${primaryKey}`))
      .mockRejectedValueOnce(new Error(`429 Quota exhausted for ${secondaryKey}`));

    const result = await runBpsDataAgent("Data inflasi Kalimantan Timur");

    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(result.mode).toBe("fallback");
    expect(result.warnings?.length).toBeGreaterThan(0);
    expect(result.warnings?.join(" ")).not.toContain(primaryKey);
    expect(result.warnings?.join(" ")).not.toContain(secondaryKey);
    expect(result.tables.length).toBeGreaterThan(0);
  });

  it("fails over automatically to secondary Gemini key on 429 quota exhaustion", async () => {
    const primaryKey = createEphemeralPrefixedSample([65, 73, 122, 97]);
    const secondaryKey = createEphemeralPrefixedSample([65, 81, 46]);
    process.env.GEMINI_API_KEY = primaryKey;
    process.env.GEMINI_API_KEY_2 = secondaryKey;
    expect(getGeminiApiKeys()).toEqual([primaryKey, secondaryKey]);

    mockGenerateContent
      .mockRejectedValueOnce(
        new Error("429 You exceeded your current quota"),
      )
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "Inflasi tahunan Kalimantan Timur tercatat stabil berdasarkan data resmi BPS.",
      });

    const first = await runBpsDataAgent("Data inflasi Kalimantan Timur");
    expect(first.mode).toBe("gemini");
    expect(first.answer).toContain("Inflasi tahunan Kalimantan Timur");
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);

    // Subsequent call skips cooled-down primary key and succeeds in 1 call
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Pertumbuhan ekonomi Kalimantan Timur positif.",
    });
    const second = await runBpsDataAgent("Pertumbuhan ekonomi Kalimantan Timur");
    expect(second.mode).toBe("gemini");
    expect(mockGenerateContent).toHaveBeenCalledTimes(3);
  });

  it("escalates to deepsearch and publication PDF extraction when statistical tables are empty", async () => {
    mockSearchStaticTables.mockResolvedValueOnce({ items: [], total: 0 });
    mockListDynamicVars.mockResolvedValueOnce({ items: [], total: 0 });
    mockListPublications.mockResolvedValueOnce([]);
    mockSearchBpsContent
      .mockResolvedValueOnce([]) // tablestatistic
      .mockResolvedValueOnce([
        {
          id: "pub-101",
          title: "Kalimantan Timur Dalam Angka 2025",
          domain: "6400",
          url: "https://kaltim.bps.go.id/id/publication/pub-101",
          source: "webapi",
        },
      ]);
    mockGetPublicationDetail.mockResolvedValueOnce(SAMPLE_PUBLICATION);
    mockExtractTableFromPublicationPdf.mockResolvedValueOnce({
      summary: "Diekstrak dari PDF halaman 48.",
      tables: [
        {
          id: "pdf-pub-1",
          title: "Penduduk Miskin (Hal. PDF 48)",
          domain: "6400",
          source: "publication-pdf",
          headers: ["Kabupaten/Kota", "2025"],
          rows: [["Penajam Paser Utara", 6.45]],
          officialUrl: SAMPLE_PUBLICATION.pdf,
        },
      ],
      matchedPageNumbers: [48],
      totalPages: 210,
      excerpts: [],
    });

    const result = await runBpsDataAgent("Data kemiskinan Kalimantan Timur 2025");

    expect(result.toolsCalled).toContain("search_bps_deep");
    expect(result.toolsCalled).toContain("read_publication_pdf");
    expect(result.tables).toHaveLength(1);
    expect(result.tables[0].source).toBe("publication-pdf");
  });

  it("inherits topic and region across 3 prior user turns in fallback mode", async () => {
    const ALL_DOMAIN: BpsDomain = {
      domain_id: "all",
      domain_name: "Semua Domain BPS",
      domain_url: "https://www.bps.go.id",
      level: "all",
    };
    const INDONESIA_DOMAIN: BpsDomain = {
      domain_id: "0000",
      domain_name: "Indonesia",
      domain_url: "https://www.bps.go.id",
      level: "national",
    };
    const JABAR_DOMAIN: BpsDomain = {
      domain_id: "3200",
      domain_name: "Jawa Barat",
      domain_url: "https://jabar.bps.go.id",
      level: "province",
    };

    mockResolveDomainFromQuery.mockImplementation(async (q: string) => {
      const lower = q.toLowerCase();
      if (lower.includes("kalimantan timur")) {
        return { domain: KALTIM_DOMAIN, matchedTerm: "kalimantan timur" };
      }
      if (lower.includes("jawa barat")) {
        return { domain: JABAR_DOMAIN, matchedTerm: "jawa barat" };
      }
      if (lower.includes("indonesia") || lower.includes("nasional")) {
        return { domain: INDONESIA_DOMAIN, matchedTerm: "indonesia" };
      }
      if (lower.includes("semua domain")) {
        return { domain: ALL_DOMAIN, matchedTerm: "semua domain" };
      }
      return { domain: ALL_DOMAIN };
    });

    // Q2: explicit new region ("Kalimantan Timur"), inherits topic ("penduduk miskin") from Q1
    const q2 = await runBpsDataAgent("Bagaimana kalau Kalimantan Timur?", [
      {
        id: "u1",
        role: "user",
        content: "Persentase penduduk miskin Indonesia terbaru",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant",
        content: "Berikut data penduduk miskin Indonesia.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ]);
    expect(q2.resolvedDomain?.domain_id).toBe("6400");
    expect(mockSearchStaticTables).toHaveBeenCalledWith("6400", "penduduk miskin", 1);
    expect(q2.answer).toContain("konteks percakapan sebelumnya");
    expect(q2.answer).toContain("penduduk miskin");
    expect(q2.answer).not.toContain("webapi.bps.go.id/v1/api");

    // Q3: explicit new topic ("pengangguran"), inherits region ("6400" Kalimantan Timur) from Q2
    vi.clearAllMocks();
    const q3 = await runBpsDataAgent("Bagaimana tingkat penganggurannya?", [
      {
        id: "u1",
        role: "user",
        content: "Persentase penduduk miskin Indonesia terbaru",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant",
        content: "Berikut data penduduk miskin Indonesia.",
        createdAt: "2026-12-03T00:00:05Z",
      },
      {
        id: "u2",
        role: "user",
        content: "Bagaimana kalau Kalimantan Timur?",
        createdAt: "2026-12-03T00:01:00Z",
      },
      {
        id: "a2",
        role: "assistant",
        content: "Berikut data penduduk miskin Kalimantan Timur.",
        createdAt: "2026-12-03T00:01:05Z",
      },
    ]);
    expect(q3.resolvedDomain?.domain_id).toBe("6400");
    expect(mockSearchStaticTables).toHaveBeenCalledWith("6400", "pengangguran", 1);
    expect(q3.answer).toContain("Kalimantan Timur");
    expect(q3.answer).toContain("konteks percakapan sebelumnya");

    // Q4: follow-up without topic or region -> looks back up to 3 prior user prompts (Q3 topic + Q2 region)
    vi.clearAllMocks();
    const q4 = await runBpsDataAgent("Bagaimana kalau datanya 2025?", [
      {
        id: "u1",
        role: "user",
        content: "Persentase penduduk miskin Indonesia terbaru",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant",
        content: "Berikut data penduduk miskin Indonesia.",
        createdAt: "2026-12-03T00:00:05Z",
      },
      {
        id: "u2",
        role: "user",
        content: "Bagaimana kalau Kalimantan Timur?",
        createdAt: "2026-12-03T00:01:00Z",
      },
      {
        id: "a2",
        role: "assistant",
        content: "Berikut data penduduk miskin Kalimantan Timur.",
        createdAt: "2026-12-03T00:01:05Z",
      },
      {
        id: "u3",
        role: "user",
        content: "Bagaimana tingkat penganggurannya?",
        createdAt: "2026-12-03T00:02:00Z",
      },
      {
        id: "a3",
        role: "assistant",
        content: "Berikut data pengangguran Kalimantan Timur.",
        createdAt: "2026-12-03T00:02:05Z",
      },
    ]);
    expect(q4.resolvedDomain?.domain_id).toBe("6400");
    expect(mockSearchStaticTables).toHaveBeenCalledWith("6400", "pengangguran", 1);

    // Explicit region override ("Indonesia" / "Jawa Barat" / "semua domain") does not drag prior province
    vi.clearAllMocks();
    const qOverrideNational = await runBpsDataAgent("Bagaimana kalau Indonesia?", [
      {
        id: "u1",
        role: "user",
        content: "Persentase penduduk miskin Kalimantan Timur",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant",
        content: "Data Kaltim.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ]);
    expect(qOverrideNational.resolvedDomain?.domain_id).toBe("0000");
    expect(mockSearchStaticTables).toHaveBeenCalledWith("0000", "penduduk miskin", 1);

    vi.clearAllMocks();
    const qOverrideAll = await runBpsDataAgent("Bagaimana kalau semua domain?", [
      {
        id: "u1",
        role: "user",
        content: "Persentase penduduk miskin Kalimantan Timur",
        createdAt: "2026-12-03T00:00:00Z",
      },
    ]);
    expect(qOverrideAll.resolvedDomain?.domain_id).toBe("all");
    expect(mockSearchStaticTables).toHaveBeenCalledWith("0000", "penduduk miskin", 1);
    expect(mockSearchBpsContent).toHaveBeenCalledWith(
      "all",
      "tablestatistic",
      "penduduk miskin",
      { page: 1, perpage: 6 },
    );

    expect(extractExplicitTopicKeyword("Bagaimana kalau Kalimantan Timur?", KALTIM_DOMAIN, "kalimantan timur")).toBe("");
    expect(extractExplicitTopicKeyword("Bagaimana tingkat penganggurannya?")).toBe("pengangguran");

    // Standalone fresh topic without referential follow-up cues must NOT inherit prior province
    vi.clearAllMocks();
    const qStandalone = await runBpsDataAgent("Publikasi ekspor impor BPS 2026", [
      {
        id: "u1",
        role: "user",
        content: "Persentase penduduk miskin Kalimantan Timur",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant",
        content: "Data kemiskinan Kalimantan Timur.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ]);
    expect(qStandalone.resolvedDomain?.domain_id).toBe("all");
    expect(qStandalone.answer).not.toContain("konteks percakapan sebelumnya");
    expect(qStandalone.answer).not.toContain("Web API BPS");

    const ctxStandalone = await resolveConversationContext("Inflasi nasional 2026", [
      { id: "u1", role: "user", content: "Kemiskinan Kalimantan Timur", createdAt: "2026-12-03T00:00:00Z" },
    ]);
    expect(ctxStandalone.domain.domain_id).toBe("0000");
    expect(ctxStandalone.inheritedRegion).toBe(false);
    expect(isFollowUpQuery("Publikasi ekspor impor BPS 2026", "ekspor impor")).toBe(false);
    expect(isFollowUpQuery("Bagaimana tingkat penganggurannya?", "pengangguran")).toBe(true);
    expect(isFollowUpQuery("Bandingkan dengan inflasi", "inflasi")).toBe(true);
  });

  it("preserves conversation history when Gemini throws 429 and falls back, and normalizes alternating roles for Gemini", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockResolveDomainFromQuery.mockImplementation(async (q: string) => {
      if (q.toLowerCase().includes("kalimantan timur")) {
        return { domain: KALTIM_DOMAIN, matchedTerm: "kalimantan timur" };
      }
      return {
        domain: {
          domain_id: "0000",
          domain_name: "Indonesia",
          domain_url: "https://www.bps.go.id",
          level: "national",
        },
        matchedTerm: "indonesia",
      };
    });

    // 1. Gemini throws 429 -> fallback inherits topic from history
    mockGenerateContent.mockRejectedValueOnce(new Error("429 RESOURCE_EXHAUSTED"));
    const fallbackRes = await runBpsDataAgent("Bagaimana kalau Kalimantan Timur?", [
      {
        id: "u1",
        role: "user",
        content: "Persentase penduduk miskin Indonesia terbaru",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant",
        content: "Berikut data kemiskinan nasional.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ]);
    expect(fallbackRes.mode).toBe("fallback");
    expect(fallbackRes.resolvedDomain?.domain_id).toBe("6400");
    expect(mockSearchStaticTables).toHaveBeenCalledWith("6400", "penduduk miskin", 1);

    // 2. Gemini succeeds and receives clean alternating user/model turns (excluding isError, compacted, max 6 history items = 3 turns)
    const normalized = buildGeminiContents("Bagaimana tingkat penganggurannya?", [
      { id: "a0", role: "assistant", content: "Halo", createdAt: "2026-12-03T00:00:00Z" },
      { id: "u1", role: "user", content: "Kemiskinan Indonesia", createdAt: "2026-12-03T00:01:00Z" },
      { id: "a1", role: "assistant", content: "Error sebelumnya", createdAt: "2026-12-03T00:01:05Z", isError: true },
      { id: "u2", role: "user", content: "Bagaimana kalau Kalimantan Timur?", createdAt: "2026-12-03T00:02:00Z" },
      {
        id: "a2",
        role: "assistant",
        content: "Kemiskinan Kaltim 5,78%.\n\n### Sumber Resmi BPS\n- Tabel BPS | [Halaman Konten Asli](https://kaltim.bps.go.id/id/statistics-table/1/MQ==/x.html)",
        createdAt: "2026-12-03T00:02:05Z",
      },
    ]);
    expect(normalized.map((c) => c.role)).toEqual(["user", "model", "user"]);
    expect(normalized[0]?.parts?.[0]?.text).toContain("Kemiskinan Indonesia");
    expect(normalized[0]?.parts?.[0]?.text).toContain("Kalimantan Timur");
    expect(normalized[1]?.parts?.[0]?.text).toBe("Kemiskinan Kaltim 5,78%.");
    expect(normalized[2]?.parts?.[0]?.text).toBe("Bagaimana tingkat penganggurannya?");

    // 3-turn sliding window slices 4+ turns to last 6 alternating messages (3 turns) + current message
    const longTurnHistory = Array.from({ length: 10 }, (_, idx) => ({
      id: `m-${idx}`,
      role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: idx % 2 === 0 ? `Pertanyaan ${idx}` : `Jawaban ${idx} ${"x".repeat(1200)}`,
      createdAt: "2026-12-03T00:00:00Z",
    }));
    const windowed = buildGeminiContents("Pertanyaan terbaru", longTurnHistory);
    expect(windowed).toHaveLength(7);
    expect(windowed[0]?.parts?.[0]?.text).toBe("Pertanyaan 4");
    expect((windowed[1]?.parts?.[0]?.text ?? "").length).toBeLessThanOrEqual(1000);
    expect(compactAssistantHistoryText("Ringkasan.\n\n### Sumber Resmi BPS\n- Detail")).toBe("Ringkasan.");

    mockGenerateContent.mockClear();
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Tingkat pengangguran Kalimantan Timur adalah 5,14 persen (Badan Pusat Statistik).",
    });
    await runBpsDataAgent("Bagaimana tingkat penganggurannya?", [
      { id: "u1", role: "user", content: "Kemiskinan Indonesia", createdAt: "2026-12-03T00:01:00Z" },
      { id: "a1", role: "assistant", content: "Data nasional.", createdAt: "2026-12-03T00:01:05Z" },
      { id: "u2", role: "user", content: "Bagaimana kalau Kalimantan Timur?", createdAt: "2026-12-03T00:02:00Z" },
      { id: "a2", role: "assistant", content: "Data Kaltim.", createdAt: "2026-12-03T00:02:05Z" },
    ]);
    const geminiCallArgs = mockGenerateContent.mock.calls[0]?.[0] as {
      contents: Array<{ role: string; parts: Array<{ text?: string }> }>;
      config: { systemInstruction: string };
    };
    expect(geminiCallArgs.contents.map((c) => c.role)).toEqual([
      "user",
      "model",
      "user",
      "model",
      "user",
    ]);
    expect(geminiCallArgs.config.systemInstruction).toContain("3 giliran percakapan");
    expect(geminiCallArgs.config.systemInstruction).toContain("JANGAN PERNAH menyebut \"Web API BPS\"");
  });
});

describe("Next.js API Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
    process.env.BPS_API_KEY = createEphemeralTestCredential("bps");
    mockResolveDomainFromQuery.mockResolvedValue({
      domain: {
        domain_id: "0000",
        domain_name: "Indonesia",
        domain_url: "https://www.bps.go.id",
        level: "national",
      },
    });
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockGetDynamicDimensions.mockResolvedValue({
      vervar: [],
      turvar: [],
      th: [],
      turtahun: [],
    });
    mockListPublications.mockResolvedValue([]);
    mockGetPublicationDetail.mockResolvedValue(null);
    mockResolvePublicationMetadata.mockResolvedValue(null);
    mockListPressReleases.mockResolvedValue([]);
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockListCsaTables.mockResolvedValue([]);
    mockGetCsaTableDetail.mockResolvedValue(null);
    mockExtractPublicationCatalogAndPrimaryTables.mockResolvedValue({
      catalog: [],
      tables: [],
      matchedPageNumbers: [],
      totalPages: 0,
    });
    mockGlobalSearchBps.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network fetch disabled in unit test")),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POST /api/chat validates input and returns 200 payload", async () => {
    const badReq = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "   " }),
    });
    const badRes = await chatPost(badReq);
    expect(badRes.status).toBe(400);

    const goodReq = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Inflasi Indonesia terbaru" }),
    });
    const goodRes = await chatPost(goodReq);
    expect(goodRes.status).toBe(200);
    const json = await goodRes.json();
    expect(json.mode).toBe("fallback");
    expect(typeof json.answer).toBe("string");
  });

  it("POST /api/export returns RFC-4180 CSV with UTF-8 BOM and JSON", async () => {
    const csvReq = new Request("http://localhost/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format: "csv",
        title: "Kemiskinan Kaltim 2025",
        headers: ["Wilayah", "Nilai", "Catatan"],
        rows: [
          {
            Wilayah: "Kab. Penajam, Paser",
            Nilai: 6.45,
            Catatan: 'Menggunakan "garis baru"\nbaris 2',
          },
        ],
      }),
    });

    const csvRes = await exportPost(csvReq);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toContain("text/csv; charset=utf-8");
    expect(csvRes.headers.get("Content-Disposition")).toContain(
      'filename="kemiskinan-kaltim-2025.csv"',
    );
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    expect(Array.from(csvBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      csvBytes,
    );
    expect(csvText.startsWith("\uFEFF")).toBe(true);
    expect(csvText).toContain('"Kab. Penajam, Paser"');
    expect(csvText).toContain('"Menggunakan ""garis baru""\nbaris 2"');

    const jsonReq = new Request("http://localhost/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format: "json",
        title: "Ekspor JSON",
        headers: ["Wilayah", "Nilai"],
        rows: [{ Wilayah: "Indonesia", Nilai: 9.03 }],
      }),
    });
    const jsonRes = await exportPost(jsonReq);
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get("Content-Type")).toContain("application/json");
    const jsonBody = JSON.parse(await jsonRes.text());
    expect(jsonBody.rows).toEqual([{ Wilayah: "Indonesia", Nilai: 9.03 }]);
  });
});

describe("Anti-hallucination answer verification", () => {
  it("flags ungrounded memory statistics like 69,3% and dependency ratio 44", () => {
    const hallucinated =
      "Penduduk usia produktif (15-64 tahun) mencapai sekitar 69,3 persen, non-produktif 30,7 persen, dengan Dependency Ratio 44.";
    const groundedCorpus = JSON.stringify({
      results: [{ title: "Inflasi November 2026", value: 2.5 }],
    });

    const ungrounded = findUngroundedNumbers(
      hallucinated,
      groundedCorpus,
      "proporsi penduduk produktif terhadap jumlah penduduk",
    );

    expect(ungrounded).toContain("69,3");
    expect(ungrounded).toContain("30,7");
    expect(ungrounded).toContain("44");
    expect(ungrounded).not.toContain("15");
    expect(ungrounded).not.toContain("64");
  });

  it("allows numbers that exist in tool outputs across Indonesian/English decimal formats", () => {
    const groundedAnswer = "IHK Januari 2019 tercatat sebesar 136,93 dan Februari 136,61.";
    const groundedCorpus = "Umum / General | 136.93 | 136.61 | Januari 2019";

    const ungrounded = findUngroundedNumbers(groundedAnswer, groundedCorpus, "IHK 2019");
    expect(ungrounded).toEqual([]);
  });

  it("strips generic bps.go.id homepage links while keeping specific article links", () => {
    const text =
      "Sumber: [Portal Resmi BPS](https://www.bps.go.id/) dan [Publikasi](https://www.bps.go.id/id/publication/2020/04/27/abc.html).";
    const cleaned = stripGenericBpsLinks(text);
    expect(cleaned).not.toContain("](https://www.bps.go.id/)");
    expect(cleaned).toContain("https://www.bps.go.id/id/publication/2020/04/27/abc.html");
  });
});

describe("Slash-command routing, table relevance, and multi-PDF escalation", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    resetGeminiKeyCooldowns();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GEMINI_API_KEY_3;
    delete process.env.GEMINI_API_KEYS;
    delete process.env.GEMINI_MODEL;
    process.env.BPS_API_KEY = createEphemeralTestCredential("bps");

    mockResolveDomainFromQuery.mockResolvedValue({
      domain: KALTIM_DOMAIN,
      matchedTerm: "kalimantan timur",
    });
    mockSearchStaticTables.mockResolvedValue({
      items: [{ table_id: "tbl-kemiskinan-6400", title: SAMPLE_STATIC_TABLE.title }],
      total: 1,
    });
    mockGetStaticTableDetail.mockResolvedValue(SAMPLE_STATIC_TABLE);
    mockListDynamicVars.mockResolvedValue({
      items: [{ var_id: 192, title: "Persentase Penduduk Miskin", unit: "Persen" }],
      total: 1,
    });
    mockSearchRankedDynamicVars.mockResolvedValue({
      items: [
        {
          var_id: 192,
          title: "Persentase Penduduk Miskin",
          unit: "Persen",
          sub_name: "Kemiskinan",
          score: 125,
        },
      ],
      total: 1,
    });
    mockGetDynamicData.mockResolvedValue(SAMPLE_DYNAMIC_DATA);
    mockGetDynamicDimensions.mockResolvedValue({
      vervar: [],
      turvar: [],
      th: [],
      turtahun: [],
    });
    mockDynamicDataToTableAndChart.mockReturnValue({
      table: SAMPLE_DYNAMIC_TABLE,
      chart: SAMPLE_CHART,
    });
    mockListPublications.mockResolvedValue([SAMPLE_PUBLICATION]);
    mockGetPublicationDetail.mockResolvedValue(SAMPLE_PUBLICATION);
    mockResolvePublicationMetadata.mockImplementation(
      async (domain: string, options?: { pubId?: string }) => {
        if (options?.pubId) {
          return mockGetPublicationDetail(domain, options.pubId);
        }
        return null;
      },
    );
    mockListPressReleases.mockResolvedValue([SAMPLE_BRS]);
    mockGetStrategicIndicators.mockResolvedValue([SAMPLE_INDICATOR]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockListCsaTables.mockResolvedValue([]);
    mockGetCsaTableDetail.mockResolvedValue(null);
    mockExtractTableFromPublicationPdf.mockResolvedValue({
      summary: "Diekstrak dari PDF.",
      tables: [],
      matchedPageNumbers: [12],
      totalPages: 120,
      excerpts: [],
    });
    mockExtractPublicationCatalogAndPrimaryTables.mockResolvedValue({
      catalog: [],
      tables: [],
      matchedPageNumbers: [],
      totalPages: 0,
    });
    mockGlobalSearchBps.mockResolvedValue([SAMPLE_SEARCH_HIT]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network fetch disabled in unit test")),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...originalEnv };
  });

  it("scores table relevance high on title/header/row overlap and low on off-topic tables", () => {
    const povertyScore = scoreTableRelevance(
      SAMPLE_STATIC_TABLE,
      "persentase penduduk miskin kalimantan timur",
      "penduduk miskin",
    );
    expect(povertyScore).toBeGreaterThanOrEqual(0.8);

    const rowMatchTable: BpsTableResult = {
      id: "tbl-kesejahteraan",
      title: "Indikator Kesejahteraan Rakyat",
      domain: "6400",
      source: "webapi",
      headers: ["Komponen", "2024", "2025"],
      rows: [["Penduduk Usia Produktif (15-64)", 68.5, 69.1]],
    };
    expect(
      scoreTableRelevance(rowMatchTable, "penduduk usia produktif", "penduduk usia produktif"),
    ).toBeGreaterThanOrEqual(0.55);

    const offTopicTable: BpsTableResult = {
      id: "tbl-sawit",
      title: "Luas Areal Tanaman Kelapa Sawit Kalimantan Timur",
      domain: "6400",
      source: "webapi",
      headers: ["Kabupaten/Kota", "2024"],
      rows: [["Penajam Paser Utara", 45000]],
    };
    expect(
      scoreTableRelevance(
        offTopicTable,
        "jumlah penduduk usia produktif kalimantan timur",
        "penduduk usia produktif",
      ),
    ).toBeLessThan(0.3);
  });

  it("routes /publikasi, /infographic, /pdf, /table, /indikator, and /dinamis cleanly in fallback mode", async () => {
    const pubRes = await runBpsDataAgent("/publikasi Kemiskinan Kalimantan Timur 2025");
    expect(pubRes.activeSkill).toBe("/publikasi");
    expect(pubRes.preferredTab).toBe("resources");
    expect(pubRes.resources[0]?.kind).toBe("publication");
    expect(mockGlobalSearchBps).toHaveBeenCalledWith(
      "kemiskinan Kalimantan Timur",
      "publication",
      1,
      "6400",
      false,
    );

    vi.clearAllMocks();
    mockResolveDomainFromQuery.mockResolvedValue({
      domain: KALTIM_DOMAIN,
      matchedTerm: "kalimantan timur",
    });
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent
      .mockResolvedValueOnce([]) // tablestatistic
      .mockResolvedValueOnce([]) // publication
      .mockResolvedValueOnce([
        {
          id: "info-1",
          title: "Infografis Kemiskinan Kalimantan Timur 2025",
          domain: "6400",
          date: "2025-07-15",
          url: "https://kaltim.bps.go.id/id/infographic/2025/07/15/1/kemiskinan.html",
          source: "webapi",
        },
      ]);

    const infoRes = await runBpsDataAgent("/infographic Kemiskinan Kalimantan Timur");
    expect(infoRes.activeSkill).toBe("/infographic");
    expect(infoRes.preferredTab).toBe("resources");
    expect(infoRes.resources[0]?.kind).toBe("infographic");
    expect(infoRes.answer).toContain("Infografis BPS");
    expect(mockSearchBpsContent).toHaveBeenCalledWith(
      "6400",
      "infographic",
      "kemiskinan",
      { page: 1, perpage: 6 },
    );

    vi.clearAllMocks();
    mockResolveDomainFromQuery.mockResolvedValue({
      domain: KALTIM_DOMAIN,
      matchedTerm: "kalimantan timur",
    });
    mockSearchStaticTables.mockResolvedValue({
      items: [{ table_id: "tbl-kemiskinan-6400", title: SAMPLE_STATIC_TABLE.title }],
      total: 1,
    });
    mockGetStaticTableDetail.mockResolvedValue(SAMPLE_STATIC_TABLE);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockResolvedValue([SAMPLE_PUBLICATION]);
    mockListPressReleases.mockResolvedValue([SAMPLE_BRS]);
    mockExtractTableFromPublicationPdf.mockResolvedValueOnce({
      summary: "Tabel PDF berhasil diekstrak.",
      tables: [
        {
          id: "pdf-tbl-1",
          title: "Tabel 3.1 Penduduk Miskin PDF",
          domain: "6400",
          source: "publication-pdf",
          headers: ["Kabupaten", "2025"],
          rows: [["Penajam Paser Utara", 6.45]],
          officialUrl: SAMPLE_PUBLICATION.pdf,
        },
      ],
      matchedPageNumbers: [31],
      totalPages: 120,
      excerpts: [],
    });

    const pdfRes = await runBpsDataAgent("/pdf penduduk miskin Kalimantan Timur");
    expect(pdfRes.activeSkill).toBe("/pdf");
    expect(pdfRes.preferredTab).toBe("tables");
    expect(pdfRes.toolsCalled).toContain("read_publication_pdf");
    expect(mockExtractTableFromPublicationPdf).toHaveBeenCalledWith(
      expect.objectContaining({ maxPages: 6 }),
    );
    expect(pdfRes.tables[0]?.source).toBe("publication-pdf");

    const tableRes = await runBpsDataAgent("/table penduduk miskin Kalimantan Timur");
    expect(tableRes.activeSkill).toBe("/table");
    expect(tableRes.preferredTab).toBe("tables");
    expect(mockGlobalSearchBps).toHaveBeenCalledWith(
      "penduduk miskin Kalimantan Timur",
      "table",
      1,
      "6400",
      false,
    );

    const indRes = await runBpsDataAgent("/indikator");
    expect(indRes.activeSkill).toBe("/indikator");
    expect(indRes.preferredTab).toBe("resources");
    expect(indRes.toolsCalled).toContain("get_strategic_indicators");
  });

  it("injects slash skill systemDirective and sets preferredTab/activeSkill in Gemini mode", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Publikasi Penajam Paser Utara Dalam Angka 2025 tersedia di portal resmi BPS.",
    });

    const res = await runBpsDataAgent("/publikasi Penajam Paser Utara Dalam Angka 2025");
    expect(res.mode).toBe("gemini");
    expect(res.activeSkill).toBe("/publikasi");
    expect(res.preferredTab).toBe("resources");

    const callArgs = mockGenerateContent.mock.calls[0]?.[0] as {
      contents: Array<{ role: string; parts: Array<{ text?: string }> }>;
      config: { systemInstruction: string };
    };
    expect(callArgs.config.systemInstruction).toContain("/publikasi");
    expect(callArgs.config.systemInstruction).toContain("get_publications");
    expect(callArgs.contents[0]?.parts?.[0]?.text).toBe(
      "Penajam Paser Utara Dalam Angka 2025",
    );
  });

  it("escalates to multi-PDF extraction in parallel when retrieved tables have low relevance", async () => {
    const irrelevantStatic: BpsTableResult = {
      id: "tbl-kelapa-sawit",
      title: "Luas Tanaman Kelapa Sawit Kalimantan Timur",
      domain: "6400",
      source: "webapi",
      headers: ["Kabupaten", "2024"],
      rows: [["Paser", 12000]],
    };
    const irrelevantDynamic: BpsTableResult = {
      id: "dyn-sawit",
      title: "Produksi Pertumbuhan Industri IBS",
      domain: "6400",
      source: "dynamic",
      headers: ["Wilayah", "2024"],
      rows: [["Kaltim", 4.2]],
    };

    mockSearchStaticTables.mockResolvedValueOnce({
      items: [{ table_id: "tbl-kelapa-sawit", title: irrelevantStatic.title }],
      total: 1,
    });
    mockGetStaticTableDetail.mockResolvedValueOnce(irrelevantStatic);
    mockListDynamicVars.mockResolvedValueOnce({
      items: [{ var_id: 999, title: irrelevantDynamic.title }],
      total: 1,
    });
    mockDynamicDataToTableAndChart.mockReturnValueOnce({
      table: irrelevantDynamic,
      chart: undefined,
    });

    const olderPub: BpsPublication = {
      pub_id: "pub-2023",
      title: "Kependudukan Kalimantan Timur 2023",
      domain: "6400",
      rl_date: "2023-09-01",
      pdf: "https://kaltim.bps.go.id/pub/2023.pdf",
    };
    const newerPub: BpsPublication = {
      pub_id: "pub-2025",
      title: "Kalimantan Timur Dalam Angka 2025",
      domain: "6400",
      rl_date: "2025-02-28",
      pdf: "https://kaltim.bps.go.id/pub/2025.pdf",
    };
    const relevantBrs: BpsPressRelease = {
      brs_id: "brs-2025",
      title: "Profil Penduduk Usia Produktif Kalimantan Timur 2025",
      domain: "6400",
      rl_date: "2025-05-05",
      abstract: "Proporsi penduduk usia produktif 15-64 tahun.",
      pdf: "https://kaltim.bps.go.id/brs/usia-produktif-2025.pdf",
    };

    mockListPublications.mockResolvedValueOnce([olderPub, newerPub]);
    mockListPressReleases.mockResolvedValueOnce([relevantBrs]);

    mockExtractTableFromPublicationPdf
      .mockResolvedValueOnce({
        summary: "Diekstrak dari Publikasi 2025.",
        tables: [
          {
            id: "pdf-pub-usia",
            title: "Penduduk Usia Produktif Menurut Kelompok Umur",
            domain: "6400",
            source: "publication-pdf",
            headers: ["Kelompok Umur", "2025"],
            rows: [["15-64 (Usia Produktif)", 2650000]],
            officialUrl: newerPub.pdf,
          },
        ],
        matchedPageNumbers: [52, 53],
        totalPages: 320,
        excerpts: [],
      })
      .mockResolvedValueOnce({
        summary: "Diekstrak dari BRS 2025.",
        tables: [
          {
            id: "pdf-brs-usia",
            title: "Ringkasan Penduduk Usia Produktif 2025",
            domain: "6400",
            source: "publication-pdf",
            headers: ["Indikator", "2025"],
            rows: [["Proporsi Usia Produktif", "69,1%"]],
            officialUrl: relevantBrs.pdf,
          },
        ],
        matchedPageNumbers: [3],
        totalPages: 12,
        excerpts: [],
      });

    const result = await runBpsDataAgent("Jumlah penduduk usia produktif Kalimantan Timur 2025");

    expect(result.toolsCalled).toContain("read_publication_pdf");
    expect(mockExtractTableFromPublicationPdf).toHaveBeenCalledTimes(2);
    expect(mockExtractTableFromPublicationPdf).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        pdfUrl: newerPub.pdf,
        maxPages: 6,
      }),
    );
    expect(mockExtractTableFromPublicationPdf).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        pdfUrl: relevantBrs.pdf,
        maxPages: 6,
      }),
    );
    expect(result.tables.some((t) => t.id === "pdf-pub-usia")).toBe(true);
    expect(result.tables.some((t) => t.id === "pdf-brs-usia")).toBe(true);
    expect(result.tables[0]?.source).toBe("publication-pdf");
  });

  it("uses searchRankedDynamicVars, dynamic dimension filters, and maxPages clamping in agent tools", async () => {
    const acc = createAgentAccumulator();

    const varsOut = await executeAgentTool(
      "get_dynamic_variables",
      { domain: "6400", keyword: "penduduk miskin" },
      acc,
    );
    expect(mockSearchRankedDynamicVars).toHaveBeenCalledWith("6400", "penduduk miskin", 1);
    expect((varsOut.items as Array<{ score: number }>)[0]?.score).toBe(125);

    const dynOut = await executeAgentTool(
      "get_dynamic_data",
      {
        domain: "6400",
        varId: "192",
        vervar: "6409",
        turvar: "0",
        turtahun: "0",
        yearCount: 99,
      },
      acc,
    );
    expect(mockGetDynamicData).toHaveBeenCalledWith("6400", "192", {
      vervar: "6409",
      turvar: "0",
      turtahun: "0",
      yearCount: 10,
    });
    expect(dynOut.availableTurvar).toEqual(SAMPLE_DYNAMIC_DATA.turvar);
    expect(dynOut.availableTahun).toEqual(SAMPLE_DYNAMIC_DATA.tahun);
    expect(dynOut.availableTurtahun).toEqual(SAMPLE_DYNAMIC_DATA.turtahun);

    await executeAgentTool(
      "read_publication_pdf",
      {
        pdfUrl: "https://kaltim.bps.go.id/pub/101.pdf",
        query: "penduduk miskin",
        maxPages: 25,
      },
      acc,
    );
    expect(mockExtractTableFromPublicationPdf).toHaveBeenLastCalledWith(
      expect.objectContaining({ maxPages: 10 }),
    );
  });

  it("guarantees publication resources for /publikasi inflasi 2026 even when Gemini skips get_publications", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockResolveDomainFromQuery.mockResolvedValue({
      domain: {
        domain_id: "all",
        domain_name: "Semua Domain BPS",
        domain_url: "https://www.bps.go.id",
        level: "all",
      },
    });
    mockListPublications.mockResolvedValueOnce([
      {
        pub_id: "pub-inflasi-2024",
        title: "Statistik Harga Konsumen dan Inflasi Indonesia 2024",
        domain: "0000",
        rl_date: "2024-11-01",
        pdf: "https://www.bps.go.id/pub/inflasi-2024.pdf",
        officialUrl: "https://www.bps.go.id/id/publication/2024/11/01/inflasi-2024.html",
      },
      {
        pub_id: "pub-inflasi-2026",
        title: "Statistik Inflasi Indonesia 2026",
        domain: "0000",
        rl_date: "2026-03-15",
        pdf: "https://www.bps.go.id/pub/inflasi-2026.pdf",
        officialUrl: "https://www.bps.go.id/id/publication/2026/03/15/inflasi-2026.html",
      },
    ]);

    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "call-ind",
            name: "get_strategic_indicators",
            args: { domain: "0000" },
          },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    id: "call-ind",
                    name: "get_strategic_indicators",
                    args: { domain: "0000" },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "Berikut ringkasan indikator inflasi BPS.",
      });

    const res = await runBpsDataAgent("/publikasi inflasi 2026");

    expect(res.mode).toBe("gemini");
    expect(res.activeSkill).toBe("/publikasi");
    expect(res.preferredTab).toBe("resources");
    expect(res.toolsCalled).toContain("get_publications");

    const pubResources = res.resources.filter((r) => r.kind === "publication");
    expect(pubResources.length).toBeGreaterThanOrEqual(2);
    expect(pubResources[0]?.id).toBe("pub-inflasi-2026");
    expect(res.resources[0]?.kind).toBe("publication");
    expect(res.answer).toContain("Statistik Inflasi Indonesia 2026");

    const callArgs = mockGenerateContent.mock.calls[0]?.[0] as {
      config: { systemInstruction: string };
    };
    expect(callArgs.config.systemInstruction).toContain("Do NOT call get_strategic_indicators");
    expect(callArgs.config.systemInstruction).toContain("get_publications");
  });

  it("replaces contradictory refusal in chat when acc.tables already has real data", () => {
    const acc = createAgentAccumulator();
    acc.resolvedDomain = KALTIM_DOMAIN;
    acc.tables.push(SAMPLE_STATIC_TABLE);

    const synced = syncAnswerAndResultPanel(
      "Variabel tersedia, namun rincian angka spesifik per sel dalam format teks ringkas belum dapat ditampilkan tanpa ekstrapolasi.",
      acc,
      "Kemiskinan Kalimantan Timur",
      "kemiskinan",
    );

    expect(synced).toContain("Penajam Paser Utara");
    expect(synced).toContain("6.45");
    expect(synced).toContain("|");
  });

  it("aligns acc.tables[0] and acc.charts[0] to match the table cited in chat", () => {
    const acc = createAgentAccumulator();
    acc.tables.push(
      {
        id: "old-other",
        title: "Jumlah Hotel dan Akomodasi",
        domain: "6400",
        source: "webapi",
        headers: ["Wilayah", "2024"],
        rows: [["Samarinda", 50]],
      },
      {
        id: "185",
        title: "Jumlah Penduduk Miskin Menurut Provinsi",
        domain: "0000",
        source: "dynamic",
        headers: ["Wilayah", "2025"],
        rows: [["ACEH", 174.18]],
      },
    );
    acc.charts.push(
      {
        id: "chart-old-other",
        title: "Hotel",
        xAxisKey: "period",
        seriesKeys: [{ key: "s1", label: "Samarinda" }],
        data: [{ period: "2024", s1: 50 }],
      },
      {
        id: "chart-185",
        title: "Kemiskinan",
        xAxisKey: "period",
        seriesKeys: [{ key: "s1", label: "ACEH" }],
        data: [{ period: "2025", s1: 174.18 }],
      },
    );

    syncAnswerAndResultPanel(
      "Jumlah Penduduk Miskin di Aceh pada 2025 adalah 174,18 ribu jiwa.",
      acc,
      "Jumlah penduduk miskin menurut provinsi",
      "penduduk miskin",
    );

    expect(acc.tables[0]?.id).toBe("185");
    expect(acc.charts[0]?.id).toBe("chart-185");
  });

  it("captures all relevant list results into accumulator.sources for get_static_tables, get_dynamic_variables, and get_yearbook_tables", async () => {
    const acc = createAgentAccumulator();
    acc.resolvedDomain = KALTIM_DOMAIN;

    mockSearchStaticTables.mockResolvedValueOnce({
      total: 3,
      items: [
        { table_id: "st-1", title: "Persentase Penduduk Miskin Kaltim 2025", updt_date: "2025-07-15", subj: "Kemiskinan" },
        { table_id: "st-2", title: "Garis Kemiskinan Kalimantan Timur 2024", updt_date: "2024-08-01", subj: "Kemiskinan" },
        { table_id: "st-3", title: "Indeks Kedalaman Kemiskinan Kaltim 2025", updt_date: "2025-07-15", subj: "Kemiskinan" },
      ],
    });
    await executeAgentTool(
      "get_static_tables",
      { domain: "6400", keyword: "kemiskinan" },
      acc,
    );

    mockSearchRankedDynamicVars.mockResolvedValueOnce({
      total: 2,
      items: [
        { var_id: 701, title: "Persentase Penduduk Miskin Menurut Kabupaten/Kota", subj_name: "Kemiskinan", unit: "Persen", score: 12 },
        { var_id: 702, title: "Jumlah Penduduk Miskin Menurut Kabupaten/Kota", subj_name: "Kemiskinan", unit: "Ribu Jiwa", score: 10 },
      ],
    });
    await executeAgentTool(
      "get_dynamic_variables",
      { domain: "6400", keyword: "kemiskinan" },
      acc,
    );

    mockListCsaTables.mockResolvedValueOnce([
      { id: "csa-1", title: "Persentase Penduduk Miskin Menurut Daerah Perkotaan dan Perdesaan", tablesource: "3", subject: "Kemiskinan", updatedAt: "2025-09-01" },
      { id: "csa-2", title: "Indeks Keparahan Kemiskinan Menurut Wilayah", tablesource: "1", subject: "Kemiskinan", updatedAt: "2025-09-01" },
    ]);
    await executeAgentTool(
      "get_yearbook_tables",
      { domain: "6400", page: 1 },
      acc,
    );

    const ids = acc.sources.map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining(["st-1", "st-2", "st-3", "701", "702", "csa-1", "csa-2"]),
    );
    expect(acc.sources.every((s) => Boolean(s.url?.startsWith("https://")))).toBe(true);
    expect(acc.sources.some((s) => s.resourceType === "table")).toBe(true);
    expect(acc.sources.some((s) => s.resourceType === "dynamic")).toBe(true);
  });

  it("finalizeRelevantSources prioritizes primary fetched items, enriches duplicates, and drops unrelated search noise", () => {
    const acc = createAgentAccumulator();
    acc.resolvedDomain = KALTIM_DOMAIN;
    acc.tables.push(SAMPLE_STATIC_TABLE);
    acc.sources.push(
      {
        id: "noise-1",
        title: "Jumlah Menara BTS dan Layanan Pos 2024",
        sourceType: "webapi",
        resourceType: "table",
        domain: "6400",
        domainName: "Kalimantan Timur",
        url: "https://kaltim.bps.go.id/id/statistics-table/1/noise",
        toolUsed: "get_static_tables",
      },
      {
        id: "st-list-2",
        title: "Garis Kemiskinan Kalimantan Timur 2025",
        sourceType: "webapi",
        resourceType: "table",
        domain: "6400",
        domainName: "Kalimantan Timur",
        period: "2025",
        url: "https://kaltim.bps.go.id/id/statistics-table/1/st-list-2",
        toolUsed: "get_static_tables",
      },
      {
        id: "tbl-kemiskinan-6400",
        title: SAMPLE_STATIC_TABLE.title,
        sourceType: "webapi",
        resourceType: "table",
        domain: "6400",
        url: "https://kaltim.bps.go.id/id/statistics-table/1/tbl-kemiskinan-6400",
        toolUsed: "get_static_table_detail",
      },
    );

    finalizeRelevantSources(
      acc,
      "Persentase penduduk miskin Kalimantan Timur 2025",
      "penduduk miskin",
    );

    // Primary fetched table stays first (for ChatPanel top-2 inline preview)
    expect(acc.sources[0]?.id).toBe("tbl-kemiskinan-6400");
    // Enriched with domainName and period from acc.tables without duplicating
    expect(acc.sources.filter((s) => s.id === "tbl-kemiskinan-6400")).toHaveLength(1);
    expect(acc.sources[0]?.domainName).toBe("Kalimantan Timur");
    expect(acc.sources[0]?.period).toBe("2025-07-15");
    // Relevant search result is retained
    expect(acc.sources.map((s) => s.id)).toContain("st-list-2");
    // Zero-relevance search noise is filtered out
    expect(acc.sources.map((s) => s.id)).not.toContain("noise-1");
  });

  it("includes full relevant list results across static tables, dynamic variables, publications, and BRS in payload.sources during fallback", async () => {
    delete process.env.GEMINI_API_KEY;
    mockResolveDomainFromQuery.mockResolvedValue({
      domain: KALTIM_DOMAIN,
      matchedTerm: "kalimantan timur",
    });
    mockSearchStaticTables.mockResolvedValue({
      total: 3,
      items: [
        { table_id: "tbl-kemiskinan-6400", title: SAMPLE_STATIC_TABLE.title, updt_date: "2025-07-15" },
        { table_id: "tbl-gk-6400", title: "Garis Kemiskinan Kalimantan Timur 2025", updt_date: "2025-07-15" },
        { table_id: "tbl-p1-6400", title: "Indeks Kedalaman Kemiskinan Kalimantan Timur 2025", updt_date: "2025-07-15" },
      ],
    });
    mockListDynamicVars.mockResolvedValue({
      total: 2,
      items: [
        { var_id: 99, title: "Persentase Penduduk Miskin Kalimantan Timur (Persen)" },
        { var_id: 100, title: "Jumlah Penduduk Miskin Kalimantan Timur (Ribu Jiwa)" },
      ],
    });
    mockListPublications.mockResolvedValue([
      {
        pub_id: "pub-1",
        title: "Profil Kemiskinan Kalimantan Timur 2025",
        rl_date: "2025-08-01",
        pdf: "https://kaltim.bps.go.id/publication/download/pub-1.pdf",
      },
      {
        pub_id: "pub-2",
        title: "Penghitungan dan Analisis Kemiskinan Makro Kalimantan Timur 2025",
        rl_date: "2025-09-01",
        pdf: "https://kaltim.bps.go.id/publication/download/pub-2.pdf",
      },
    ]);
    mockListPressReleases.mockResolvedValue([
      {
        brs_id: 501,
        title: "Profil Kemiskinan di Kalimantan Timur Maret 2025",
        rl_date: "2025-07-15",
        pdf: "https://kaltim.bps.go.id/pressrelease/download/501.pdf",
      },
      {
        brs_id: 502,
        title: "Profil Kemiskinan di Kalimantan Timur September 2024",
        rl_date: "2025-01-15",
        pdf: "https://kaltim.bps.go.id/pressrelease/download/502.pdf",
      },
    ]);

    const res = await runBpsDataAgent("Data kemiskinan Kalimantan Timur 2025");

    const sourceIds = res.sources.map((s) => s.id);
    expect(sourceIds).toEqual(
      expect.arrayContaining([
        "tbl-kemiskinan-6400",
        "tbl-gk-6400",
        "tbl-p1-6400",
        "99",
        "100",
        "pub-1",
        "pub-2",
        "501",
        "502",
      ]),
    );
  });

  it("inherits region and topic from structured workingMemory on follow-up turns beyond 3 turns while isolating fresh topics", async () => {
    mockResolveDomainFromQuery.mockImplementation(async (q: string) => {
      if (q === "6400" || q.toLowerCase().includes("kalimantan timur")) {
        return { domain: KALTIM_DOMAIN, matchedTerm: "kalimantan timur" };
      }
      return {
        domain: {
          domain_id: "all",
          domain_name: "Semua Domain BPS",
          domain_url: "https://www.bps.go.id",
          level: "all",
        },
        matchedTerm: undefined,
      };
    });

    const memory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "penduduk miskin",
    };

    // Follow-up without recent prompts -> inherits both region and topic from workingMemory
    const followUpCtx = await resolveConversationContext("Bagaimana tahun 2024?", [], memory);
    expect(followUpCtx.domain.domain_id).toBe("6400");
    expect(followUpCtx.keyword).toBe("penduduk miskin");
    expect(followUpCtx.inheritedRegion).toBe(true);
    expect(followUpCtx.inheritedTopic).toBe(true);

    // Standalone fresh topic -> does NOT inherit stale region from workingMemory
    const standaloneCtx = await resolveConversationContext(
      "Publikasi ekspor impor BPS 2026",
      [],
      memory,
    );
    expect(standaloneCtx.domain.domain_id).toBe("all");
    expect(standaloneCtx.inheritedRegion).toBe(false);

    // buildNextWorkingMemory preserves domain/years/topic deterministically
    const acc = createAgentAccumulator();
    acc.resolvedDomain = KALTIM_DOMAIN;
    acc.tables.push(SAMPLE_STATIC_TABLE);
    const nextMem = buildNextWorkingMemory(memory, "Bagaimana tahun 2024?", acc, {
      keyword: "penduduk miskin",
      isFollowUp: true,
    });
    expect(nextMem?.activeDomainId).toBe("6400");
    expect(nextMem?.activeYears).toEqual(["2024"]);
    expect(nextMem?.recentTableIds).toContain("tbl-kemiskinan-6400");
  });

  it("immediately throws AbortError when AbortSignal is aborted before execution", async () => {
    const controller = new AbortController();
    controller.abort();

    let caught: unknown;
    try {
      await runBpsDataAgent("Kemiskinan Indonesia", [], { signal: controller.signal });
    } catch (err) {
      caught = err;
    }

    expect(isAbortError(caught)).toBe(true);
    expect(mockSearchStaticTables).not.toHaveBeenCalled();
  });

  it("drops unrequested 'Indikator Strategis BPS' dumps in both Gemini and fallback modes when irrelevant", async () => {
    mockResolveDomainFromQuery.mockResolvedValueOnce({ domain: KALTIM_DOMAIN });
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockGetStrategicIndicators.mockResolvedValue([
      {
        id: "ipm-6400",
        title: "Indeks Pembangunan Manusia (IPM)",
        value: 78.2,
        unit: "Poin",
        period: "2025",
        domain: "6400",
        officialUrl: "https://kaltim.bps.go.id/id/statistics-table/2/ipm.html",
      },
      {
        id: "tpt-6400",
        title: "Tingkat Pengangguran Terbuka",
        value: 5.1,
        unit: "Persen",
        period: "2025",
        domain: "6400",
        officialUrl: "https://kaltim.bps.go.id/id/statistics-table/2/tpt.html",
      },
    ]);

    // Case 1: Fallback mode with generic metric modifier ("Tingkat produksi kelapa sawit Kalimantan Timur")
    const fallbackOut = await runBpsDataAgent("Tingkat produksi kelapa sawit Kalimantan Timur");
    expect(fallbackOut.tables.some((t) => t.id.startsWith("indicators-"))).toBe(false);
    expect(fallbackOut.resources.some((r) => r.kind === "indicator")).toBe(false);
    expect(fallbackOut.sources.some((s) => s.toolUsed === "get_strategic_indicators")).toBe(false);

    // Case 2: Gemini mode where Gemini calls get_strategic_indicators anyway on an unrelated topic
    mockResolveDomainFromQuery.mockResolvedValueOnce({ domain: KALTIM_DOMAIN });
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          { id: "call-ind", name: "get_strategic_indicators", args: { domain: "6400" } },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    id: "call-ind",
                    name: "get_strategic_indicators",
                    args: { domain: "6400" },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "Data produksi kelapa sawit belum ditemukan secara langsung di hasil tool.",
      });

    const geminiOut = await runBpsDataAgent("Produksi kelapa sawit Kalimantan Timur");
    expect(geminiOut.tables.some((t) => t.id.startsWith("indicators-"))).toBe(false);
    expect(geminiOut.resources.some((r) => r.kind === "indicator")).toBe(false);
    expect(geminiOut.sources.some((s) => s.toolUsed === "get_strategic_indicators")).toBe(false);
  });
});
