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
vi.mock("@/lib/bps/pdf-extractor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/bps/pdf-extractor")>();
  return {
    ...actual,
    extractTableFromPublicationPdf: (...args: unknown[]) =>
      mockExtractTableFromPublicationPdf(...args),
    extractPublicationCatalogAndPrimaryTables: (...args: unknown[]) =>
      mockExtractPublicationCatalogAndPrimaryTables(...args),
  };
});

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
  resolveCanonicalSearchKeyword,
  resolveConversationContext,
  runBpsDataAgent,
  sanitizeErrorMessage,
  scoreTableRelevance,
  shouldSkipBpsSearch,
  stripGenericBpsLinks,
  stripGenericResmiWord,
  syncAnswerAndResultPanel,
} from "@/lib/agent/orchestrator";
import { createAgentAccumulator, executeAgentTool } from "@/lib/agent/tools";
import { ALL_DOMAIN } from "@/lib/bps/domain-resolver";
import { resolveBpsOntology } from "@/lib/bps/ontology";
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

  it("replays a same-period correction through signed chat, without a generic search", async () => {
    const question = "inflasi terbaru kaltim 2026 bandingkan dengan kalsel";
    const correct = "gunakan referensi waktu yang sama";
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockSearchStaticTables.mockImplementation(async domain => ({
      items: domain === "0000" ? [] : [{ table_id: "inflasi", title: "Inflasi Bulanan" }],
    }));
    let shared = true;
    let novemberAvailable = false;
    mockGetStaticTableDetail.mockImplementation(async domain => ({
      id: "inflasi", domain, source: "webapi", title: "Inflasi Bulanan (m-to-m)", unit: "Persen",
      headers: ["Wilayah", "Oktober 2026", "November 2026"],
      rows: domain === "6400" ? [["Kalimantan Timur", 0.07, novemberAvailable ? -0.04 : null]]
        : [["Kalimantan Selatan", shared ? 0.62 : null, 0.02]],
    }));
    const send = async (message: string, historyToken?: string) => {
      const result = await chatPost(new Request("http://localhost/api/chat", {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({message,historyToken}),
      }));
      expect(result.status).toBe(200);
      return result.json();
    };
    const first = await send(question);
    expect(first.comparisonRegions).toEqual(["Kalimantan Timur","Kalimantan Selatan"]);
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = createEphemeralTestCredential();
    const amended = await send(correct, first.historyToken);
    expect(mockGenerateContent).not.toHaveBeenCalled();
    expect(mockListPublications).not.toHaveBeenCalled();
    expect(amended.answer).toContain("Oktober 2026");
    expect(amended.answer).not.toMatch(/November|Semua Wilayah|survei konstruksi/i);
    expect(amended.tables).toHaveLength(1);
    expect(amended.tables[0].rows.map((r: unknown[]) => r.slice(2,4))).toEqual([
      ["Oktober 2026",0.07], ["Oktober 2026",0.62],
    ]);
    expect(amended.charts[0].data.map((r: {nilai:number}) => r.nilai)).toEqual([0.07,0.62]);
    expect(amended.sources.map((s: {domain:string})=>s.domain)).toEqual(["6400","6300"]);
    shared = false;
    const missing = await send("tolong samakan periodenya", amended.historyToken);
    expect(missing.answer).toContain("Belum ada periode");
    expect(missing.answer).toContain("Kalimantan Selatan");
    expect(missing.tables).toEqual([]);
    expect(missing.charts).toEqual([]);
    novemberAvailable = true;
    const latest = await send("Pakai bulan yang sama", missing.historyToken);
    expect(latest.answer).toContain("November 2026");
    expect(latest.answer).not.toContain("Oktober 2026");
    expect(latest.charts[0].data.map((r: {nilai:number})=>r.nilai)).toEqual([-0.04,0.02]);
    const repeated = await send(correct, latest.historyToken);
    expect(repeated.comparisonRegions).toEqual(first.comparisonRegions);
    expect(repeated.answer).toContain("November 2026");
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
    expect(result.answer).toContain("Portal BPS");
    expect(result.answer).not.toMatch(/\bresmi\b/i);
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

    // Unindexed PDF must NOT block main chat; pre-indexed PDF returns instantaneously
    const coldRes = await runBpsDataAgent("Data kemiskinan Kalimantan Timur 2025");
    expect(coldRes.toolsCalled).toContain("search_bps_deep");
    expect(mockExtractTableFromPublicationPdf).not.toHaveBeenCalled();

    const { buildPdfIndexKey, saveIndexedPdfTables, resetPdfTableIndexForTest } = await import(
      "@/lib/bps/pdf-table-index"
    );
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const prevIdxDir = process.env.PDF_TABLE_INDEX_DIR;
    const tmpIdxDir = fs.mkdtempSync(path.join(os.tmpdir(), "allstats-orch-pdf-1-"));
    process.env.PDF_TABLE_INDEX_DIR = tmpIdxDir;
    resetPdfTableIndexForTest();
    try {
      await saveIndexedPdfTables({
        key: buildPdfIndexKey({
          officialUrl: SAMPLE_PUBLICATION.officialUrl,
          pubId: SAMPLE_PUBLICATION.pub_id,
          pdfUrl: SAMPLE_PUBLICATION.pdf,
        }),
        pubTitle: SAMPLE_PUBLICATION.title,
        domain: "6400",
        officialUrl: SAMPLE_PUBLICATION.pdf,
        totalPages: 210,
        summary: "Diekstrak dari PDF halaman 48.",
        catalog: [],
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
        indexedAt: new Date().toISOString(),
      });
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
      mockResolvePublicationMetadata.mockResolvedValueOnce(SAMPLE_PUBLICATION);

      const result = await runBpsDataAgent("Data kemiskinan Kalimantan Timur 2025");

      expect(result.toolsCalled).toContain("search_bps_deep");
      expect(result.toolsCalled).toContain("read_publication_pdf");
      expect(result.tables).toHaveLength(1);
      expect(result.tables[0].source).toBe("publication-pdf");
      expect(mockExtractTableFromPublicationPdf).not.toHaveBeenCalled();
    } finally {
      resetPdfTableIndexForTest();
      if (prevIdxDir === undefined) delete process.env.PDF_TABLE_INDEX_DIR;
      else process.env.PDF_TABLE_INDEX_DIR = prevIdxDir;
      fs.rmSync(tmpIdxDir, { recursive: true, force: true });
    }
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
    expect(q2.answer).not.toContain("konteks percakapan sebelumnya");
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
    expect(q3.answer).not.toContain("konteks percakapan sebelumnya");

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
    expect(
      compactAssistantHistoryText(
        "Inflasi Kaltim Oktober 2026 sebesar 0,07%.\n\nSumber: BPS Kaltim.\n\nCatatan penting: inflasi kalsel 0,15%.",
      ),
    ).toBe(
      "Inflasi Kaltim Oktober 2026 sebesar 0,07%.\n\nCatatan penting: inflasi kalsel 0,15%.",
    );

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

  it("strips generic 'resmi' word edge cases while preserving URLs and Berita Resmi Statistik", () => {
    expect(stripGenericResmiWord("Portal BPS resmi (resmi) merilis data.")).toBe(
      "Portal BPS merilis data.",
    );
    expect(stripGenericResmiWord("Resmi dari BPS: nilai 5,1%.")).toBe(
      "dari BPS: nilai 5,1%.",
    );
    expect(stripGenericResmiWord("Ini bukan resmi.\nResmi dirilis BPS.")).toBe(
      "Ini bukan.\ndirilis BPS.",
    );
    expect(stripGenericResmiWord("Siaran berita resmi BPS tersedia.")).toBe(
      "Siaran berita BPS tersedia.",
    );
    expect(
      stripGenericResmiWord(
        "Berita Resmi Statistik inflasi resmi: https://www.bps.go.id/resmi/data.html",
      ),
    ).toBe("Berita Resmi Statistik inflasi: https://www.bps.go.id/resmi/data.html");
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
    expect(mockExtractTableFromPublicationPdf).not.toHaveBeenCalled();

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

    const { buildPdfIndexKey, saveIndexedPdfTables, resetPdfTableIndexForTest } = await import(
      "@/lib/bps/pdf-table-index"
    );
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const prevIdxDir = process.env.PDF_TABLE_INDEX_DIR;
    const tmpIdxDir = fs.mkdtempSync(path.join(os.tmpdir(), "allstats-orch-pdf-2-"));
    process.env.PDF_TABLE_INDEX_DIR = tmpIdxDir;
    resetPdfTableIndexForTest();
    try {
      await saveIndexedPdfTables({
        key: buildPdfIndexKey({
          officialUrl: newerPub.officialUrl,
          pubId: newerPub.pub_id,
          pdfUrl: newerPub.pdf,
        }),
        pubTitle: newerPub.title,
        domain: "6400",
        officialUrl: newerPub.pdf,
        totalPages: 320,
        summary: "Diekstrak dari Publikasi 2025.",
        catalog: [],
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
        indexedAt: new Date().toISOString(),
      });
      await saveIndexedPdfTables({
        key: buildPdfIndexKey({
          officialUrl: relevantBrs.officialUrl,
          pubId: relevantBrs.brs_id,
          pdfUrl: relevantBrs.pdf,
        }),
        pubTitle: relevantBrs.title,
        domain: "6400",
        officialUrl: relevantBrs.pdf,
        totalPages: 12,
        summary: "Diekstrak dari BRS 2025.",
        catalog: [],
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
        indexedAt: new Date().toISOString(),
      });

      const result = await runBpsDataAgent("Jumlah penduduk usia produktif Kalimantan Timur 2025");

      expect(result.toolsCalled).toContain("read_publication_pdf");
      expect(mockExtractTableFromPublicationPdf).not.toHaveBeenCalled();
      expect(result.tables.some((t) => t.id === "pdf-pub-usia")).toBe(true);
      expect(result.tables.some((t) => t.id === "pdf-brs-usia")).toBe(true);
      expect(result.tables[0]?.source).toBe("publication-pdf");
    } finally {
      resetPdfTableIndexForTest();
      if (prevIdxDir === undefined) delete process.env.PDF_TABLE_INDEX_DIR;
      else process.env.PDF_TABLE_INDEX_DIR = prevIdxDir;
      fs.rmSync(tmpIdxDir, { recursive: true, force: true });
    }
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

    const pdfToolOut = await executeAgentTool(
      "read_publication_pdf",
      {
        pdfUrl: "https://kaltim.bps.go.id/pub/101.pdf",
        query: "penduduk miskin",
        maxPages: 25,
      },
      acc,
    );
    expect(pdfToolOut.found).toBe(false);
    expect(pdfToolOut.indexing).toBe(true);
    expect(mockExtractTableFromPublicationPdf).not.toHaveBeenCalled();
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

  it("maps PMTB typo/layman phrasing via ontology, canonical search keyword, and row-level table relevance", () => {
    const ontoWithParen = resolveBpsOntology("PMTB (penyertaan modal tambah bruto)");
    expect(ontoWithParen.matches[0]?.concept.id).toBe("bps:pmtb");

    const ontoLaymanOnly = resolveBpsOntology("penyertaan modal tambah bruto");
    expect(ontoLaymanOnly.matches[0]?.concept.id).toBe("bps:pmtb");

    expect(
      resolveCanonicalSearchKeyword("pmtb penyertaan modal tambah bruto", ontoWithParen),
    ).toBe("pmtb");

    const pmtbTableScore = scoreTableRelevance(
      {
        ...SAMPLE_STATIC_TABLE,
        id: "stat-pdrb-pengeluaran",
        title: "Produk Domestik Regional Bruto Menurut Pengeluaran",
        subject: "Neraca Ekonomi",
        headers: ["Komponen", "2024"],
        rows: [["Pembentukan Modal Tetap Bruto", "120000"]],
      },
      "pmtb penyertaan modal tambah bruto",
    );
    const inflasiTableScore = scoreTableRelevance(
      {
        ...SAMPLE_STATIC_TABLE,
        id: "stat-inflasi",
        title: "Indeks Harga Konsumen dan Inflasi Bulanan",
        subject: "Inflasi",
        headers: ["Kelompok", "2025"],
        rows: [["Inflasi Umum", "2.15"]],
      },
      "pmtb penyertaan modal tambah bruto",
    );

    expect(pmtbTableScore).toBeGreaterThan(inflasiTableScore);
    expect(pmtbTableScore).toBeGreaterThan(0);
  });

  it("isolates standalone topic switch from inflasi to PMTB in fallback mode and resets working memory", async () => {
    const inflasiMemory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "inflasi",
      activeIndicators: ["Inflasi Tahunan (y-on-y)"],
      recentTableIds: ["stat-inflasi-6400", "indicators-6400"],
      topicSummary: "inflasi | Kalimantan Timur | 2025",
    };
    const history = [
      {
        id: "u1",
        role: "user" as const,
        content: "inflasi Kalimantan Timur 2025",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant" as const,
        content: "Inflasi Kalimantan Timur tahun 2025 tercatat sebesar 2,15%.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ];

    mockResolveDomainFromQuery.mockReset();
    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    const ctx = await resolveConversationContext(
      "PMTB (penyertaan modal tambah bruto)",
      history,
      inflasiMemory,
      { localOnly: true },
    );
    expect(ctx.topicSwitched).toBe(true);
    expect(ctx.previousTopic).toBe("inflasi");
    expect(ctx.inheritedTopic).toBe(false);
    expect(ctx.inheritedRegion).toBe(false);
    expect(ctx.isFollowUp).toBe(false);
    expect(ctx.domain.domain_id).toBe("all");

    const pmtbTable: BpsTableResult = {
      ...SAMPLE_STATIC_TABLE,
      id: "stat-pmtb-0000",
      domain: "0000",
      domainName: "Indonesia",
      title: "Pembentukan Modal Tetap Bruto (PMTB) Atas Dasar Harga Berlaku",
      subject: "Produk Domestik Bruto (Pengeluaran)",
      officialUrl: "https://www.bps.go.id/id/statistics-table/1/pmtb.html",
    };

    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    mockSearchStaticTables.mockResolvedValue({
      items: [{ table_id: pmtbTable.id, title: pmtbTable.title }],
      total: 1,
    });
    mockGetStaticTableDetail.mockResolvedValue(pmtbTable);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockGetStrategicIndicators.mockResolvedValue([
      {
        ...SAMPLE_INDICATOR,
        id: "ind-inflasi-2025",
        title: "Inflasi Tahunan (y-on-y)",
        category: "Inflasi",
        value: "2.15",
        unit: "%",
        period: "2025",
      },
    ]);
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);

    const out = await runBpsDataAgent("PMTB (penyertaan modal tambah bruto)", history, {
      memory: inflasiMemory,
    });

    expect(mockSearchStaticTables).toHaveBeenCalled();
    const searchKeywords = mockSearchStaticTables.mock.calls.map((c) => String(c[1] ?? ""));
    expect(searchKeywords.some((k) => k === "pmtb")).toBe(true);
    expect(searchKeywords.some((k) => /inflasi/i.test(k))).toBe(false);
    expect(out.tables.some((t) => /pmtb|pembentukan modal/i.test(t.title))).toBe(true);
    expect(out.tables.some((t) => /inflasi/i.test(t.title) || t.id.startsWith("indicators-"))).toBe(
      false,
    );
    expect(out.answer).not.toMatch(/inflasi/i);
    expect(out.workingMemory?.activeTopic).toBe("pmtb");
    expect(out.workingMemory?.activeDomainId).toBeUndefined();
    expect(out.workingMemory?.activeYears).toBeUndefined();
    expect(out.workingMemory?.activeIndicators).not.toContain("Inflasi Tahunan (y-on-y)");
    expect(out.workingMemory?.recentTableIds).not.toContain("stat-inflasi-6400");
  });

  it("handles region-preserving follow-up topic switch without leaking prior inflasi topic in fallback and Gemini modes", async () => {
    const inflasiMemory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "inflasi",
      activeIndicators: ["Inflasi Tahunan (y-on-y)"],
      recentTableIds: ["stat-inflasi-6400", "indicators-6400"],
      topicSummary: "inflasi | Kalimantan Timur | 2025",
    };
    const history = [
      {
        id: "u1",
        role: "user" as const,
        content: "inflasi Kalimantan Timur 2025",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant" as const,
        content: "Inflasi Kalimantan Timur tahun 2025 adalah 2,15%.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ];

    const followUpMsg = "Bagaimana dengan PMTB (penyertaan modal tambah bruto)?";
    expect(isFollowUpQuery(followUpMsg, extractExplicitTopicKeyword(followUpMsg))).toBe(true);

    const ctx = await resolveConversationContext(followUpMsg, history, inflasiMemory, {
      localOnly: true,
    });
    expect(ctx.isFollowUp).toBe(true);
    expect(ctx.topicSwitched).toBe(true);
    expect(ctx.previousTopic).toBe("inflasi");
    expect(ctx.inheritedTopic).toBe(false);
    expect(ctx.inheritedRegion).toBe(true);
    expect(ctx.domain.domain_id).toBe("6400");

    const pmtbKaltimTable: BpsTableResult = {
      ...SAMPLE_STATIC_TABLE,
      id: "stat-pmtb-6400",
      title: "Pembentukan Modal Tetap Bruto (PMTB) Kalimantan Timur",
      subject: "Produk Domestik Regional Bruto (Pengeluaran)",
      officialUrl: "https://kaltim.bps.go.id/id/statistics-table/1/pmtb.html",
    };

    // 1. Fallback mode preserves region 6400 while searching PMTB and dropping inflasi
    mockResolveDomainFromQuery.mockReset();
    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    mockSearchStaticTables.mockResolvedValue({
      items: [{ table_id: pmtbKaltimTable.id, title: pmtbKaltimTable.title }],
      total: 1,
    });
    mockGetStaticTableDetail.mockResolvedValue(pmtbKaltimTable);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockGetStrategicIndicators.mockResolvedValue([
      {
        ...SAMPLE_INDICATOR,
        id: "ind-inflasi-6400",
        title: "Inflasi Tahunan Kalimantan Timur",
        category: "Inflasi",
        value: "2.15",
        unit: "%",
        period: "2025",
      },
    ]);
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);

    const fallbackOut = await runBpsDataAgent(followUpMsg, history, {
      memory: inflasiMemory,
    });
    expect(fallbackOut.workingMemory?.activeDomainId).toBe("6400");
    expect(fallbackOut.workingMemory?.activeTopic).toBe("pmtb");
    expect(fallbackOut.workingMemory?.activeYears).toBeUndefined();
    expect(fallbackOut.workingMemory?.activeIndicators).not.toContain("Inflasi Tahunan (y-on-y)");
    expect(fallbackOut.workingMemory?.recentTableIds).not.toContain("stat-inflasi-6400");
    expect(fallbackOut.tables.some((t) => /inflasi/i.test(t.title))).toBe(false);

    // 2. Gemini mode scrubs inflasi working memory/history noise while preserving alternating roles
    const capturedFollowUpCalls: Array<{
      systemInstruction: string;
      contents: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
    }> = [];
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockGenerateContent.mockReset();
    mockGenerateContent
      .mockImplementationOnce(async (args: {
        config?: { systemInstruction?: string };
        contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
      }) => {
        capturedFollowUpCalls.push({
          systemInstruction: args.config?.systemInstruction ?? "",
          contents: structuredClone(args.contents ?? []),
        });
        return {
          functionCalls: [
            {
              id: "call-pmtb-static",
              name: "get_static_tables",
              args: { domain: "6400", keyword: "pmtb" },
            },
          ],
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    functionCall: {
                      id: "call-pmtb-static",
                      name: "get_static_tables",
                      args: { domain: "6400", keyword: "pmtb" },
                    },
                  },
                ],
              },
            },
          ],
        };
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "PMTB Kalimantan Timur tersedia pada tabel Pembentukan Modal Tetap Bruto (PMTB) Kalimantan Timur.",
      });

    const geminiOut = await runBpsDataAgent(followUpMsg, history, {
      memory: inflasiMemory,
    });

    const firstCallArgs = capturedFollowUpCalls[0];
    const sysInstruction = firstCallArgs?.systemInstruction ?? "";
    expect(sysInstruction).not.toContain('Topik aktif sebelumnya: "inflasi"');
    expect(sysInstruction).not.toContain("Tahun terakhir dibahas: 2025");
    expect(sysInstruction).toContain("PERGANTIAN TOPIK TERDETEKSI");
    expect(firstCallArgs?.contents.map((c) => c.role)).toEqual(["user", "model", "user"]);
    expect(JSON.stringify(firstCallArgs?.contents ?? [])).not.toMatch(/inflasi|2025/i);

    expect(geminiOut.answer).toMatch(/PMTB|Pembentukan Modal Tetap Bruto/i);
    expect(geminiOut.answer).not.toMatch(/inflasi/i);
    expect(geminiOut.workingMemory?.activeTopic).toBe("pmtb");
    expect(geminiOut.workingMemory?.activeDomainId).toBe("6400");
    expect(geminiOut.workingMemory?.activeIndicators).not.toContain("Inflasi Tahunan (y-on-y)");

    // 3. Topic switch with explicit NEW region omits stale prior history completely in Gemini mode
    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Data PMTB Jawa Barat tersedia di katalog BPS.",
    });
    await runBpsDataAgent("Kalau PMTB di Jawa Barat?", history, {
      memory: inflasiMemory,
    });
    const newRegionArgs = mockGenerateContent.mock.calls[0]?.[0] as {
      contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
    };
    expect(newRegionArgs.contents).toHaveLength(1);
    expect(JSON.stringify(newRegionArgs.contents)).not.toMatch(/inflasi|kalimantan timur/i);
  });

  it("strips negated prior topic, separates shared-word ontology concepts, and recovers if Gemini tries to return inflasi on a PMTB switch", async () => {
    const inflasiMemory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "inflasi",
      activeIndicators: ["Inflasi Bulanan"],
      recentTableIds: ["stat-inflasi-6400"],
      topicSummary: "inflasi | Kalimantan Timur | 2025",
    };
    const history = [
      {
        id: "u1",
        role: "user" as const,
        content: "inflasi Kalimantan Timur 2025",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant" as const,
        content: "Inflasi Kalimantan Timur tahun 2025 sebesar 2,15%.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ];

    // 1. Negation phrasing drops prior inflasi topic and filler words cleanly
    const negatedCtx = await resolveConversationContext(
      "bukan inflasi, saya tanya PMTB (penyertaan modal tambah bruto)",
      history,
      inflasiMemory,
      { localOnly: true },
    );
    expect(negatedCtx.keyword).not.toMatch(/inflasi|bukan|saya|tanya/i);
    expect(negatedCtx.keyword).toContain("pmtb");
    expect(
      resolveCanonicalSearchKeyword(
        negatedCtx.keyword,
        resolveBpsOntology(negatedCtx.keyword),
      ),
    ).toBe("pmtb");
    expect(negatedCtx.topicSwitched).toBe(true);
    expect(negatedCtx.inheritedTopic).toBe(false);

    const negatedAcronymCtx = await resolveConversationContext(
      "bukan inflasi, saya tanya PMTB",
      history,
      inflasiMemory,
      { localOnly: true },
    );
    expect(negatedAcronymCtx.keyword).toBe("pmtb");
    expect(negatedAcronymCtx.topicSwitched).toBe(true);

    // Distinct ontology concepts sharing a generic token ("bruto") still switch topic
    const pdrbToPmtbCtx = await resolveConversationContext(
      "Pembentukan Modal Tetap Bruto",
      [
        {
          id: "u-pdrb",
          role: "user",
          content: "Produk Domestik Regional Bruto Kalimantan Timur",
          createdAt: "2026-12-03T00:00:00Z",
        },
        {
          id: "a-pdrb",
          role: "assistant",
          content: "PDRB Kaltim tersedia.",
          createdAt: "2026-12-03T00:00:05Z",
        },
      ],
      undefined,
      { localOnly: true },
    );
    expect(pdrbToPmtbCtx.topicSwitched).toBe(true);

    // 2. Standalone Gemini topic switch omits prior inflasi history completely
    const pmtbNationalTable: BpsTableResult = {
      ...SAMPLE_STATIC_TABLE,
      id: "stat-pmtb-0000",
      domain: "0000",
      domainName: "Indonesia",
      title: "Pembentukan Modal Tetap Bruto (PMTB) Atas Dasar Harga Berlaku",
      officialUrl: "https://www.bps.go.id/id/statistics-table/1/pmtb.html",
    };

    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockSearchStaticTables.mockResolvedValue({
      items: [{ table_id: pmtbNationalTable.id, title: pmtbNationalTable.title }],
      total: 1,
    });
    mockGetStaticTableDetail.mockResolvedValue(pmtbNationalTable);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockGetStrategicIndicators.mockResolvedValue([
      {
        ...SAMPLE_INDICATOR,
        id: "ind-inflasi-0000",
        title: "Inflasi Tahunan Nasional",
        category: "Inflasi",
        value: "2.40",
        unit: "%",
        period: "2025",
      },
    ]);
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);

    const capturedStandaloneContents: Array<
      Array<{ role?: string; parts?: Array<{ text?: string }> }>
    > = [];
    mockGenerateContent.mockReset();
    mockGenerateContent
      .mockImplementationOnce(async (args: {
        contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
      }) => {
        capturedStandaloneContents.push(structuredClone(args.contents ?? []));
        return {
          functionCalls: [
            {
              id: "call-pmtb-alone",
              name: "get_static_tables",
              args: { domain: "0000", keyword: "pmtb" },
            },
          ],
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    functionCall: {
                      id: "call-pmtb-alone",
                      name: "get_static_tables",
                      args: { domain: "0000", keyword: "pmtb" },
                    },
                  },
                ],
              },
            },
          ],
        };
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "Data PMTB (Pembentukan Modal Tetap Bruto) ditemukan pada tabel nasional.",
      });

    const standaloneGeminiOut = await runBpsDataAgent(
      "PMTB (penyertaan modal tambah bruto)",
      history,
      { memory: inflasiMemory },
    );
    expect(capturedStandaloneContents[0]).toHaveLength(1);
    expect(JSON.stringify(capturedStandaloneContents[0])).not.toMatch(/inflasi/i);
    expect(standaloneGeminiOut.answer).not.toMatch(/inflasi/i);

    // 3. Guardrail catches Gemini returning stale inflasi indicator/prose on "Kalau PMTB?"
    mockGenerateContent.mockReset();
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "call-wrong-ind",
            name: "get_strategic_indicators",
            args: { domain: "6400" },
          },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    id: "call-wrong-ind",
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
        text: "Inflasi Kalimantan Timur tahun 2025 adalah 2,15%.",
      });

    const guardrailOut = await runBpsDataAgent("Kalau PMTB?", history, {
      memory: inflasiMemory,
    });
    expect(guardrailOut.tables.some((t) => /inflasi/i.test(t.title))).toBe(false);
    expect(guardrailOut.resources.some((r) => r.kind === "indicator")).toBe(false);
    expect(guardrailOut.answer).not.toMatch(/2,15%/);
    expect(guardrailOut.answer).toMatch(/PMTB|Pembentukan Modal Tetap Bruto/i);
  });

  it("preserves refinement-only follow-ups and blocks stale region leak past a standalone national turn", async () => {
    const inflasiMemory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "inflasi",
      activeIndicators: ["Inflasi Bulanan"],
      recentTableIds: ["stat-inflasi-6400"],
      topicSummary: "inflasi | Kalimantan Timur | 2025",
    };
    const historyInflasi = [
      {
        id: "u1",
        role: "user" as const,
        content: "inflasi Kalimantan Timur 2025",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant" as const,
        content: "Inflasi Kalimantan Timur 2,15%.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ];

    for (const refinementPrompt of [
      "Bagaimana tahun 2024?",
      "Berapa nilainya?",
      "Bagaimana grafiknya?",
      "Kalau bulan Oktober?",
    ]) {
      const ctx = await resolveConversationContext(refinementPrompt, historyInflasi, inflasiMemory, {
        localOnly: true,
      });
      expect(ctx.topicSwitched).toBe(false);
      expect(ctx.inheritedTopic).toBe(true);
      expect(ctx.keyword).toBe("inflasi");
      expect(ctx.domain.domain_id).toBe("6400");
    }

    // After switching standalone to PMTB (no explicit region), a year-only follow-up stays "all" (not 6400)
    const afterStandalonePmtbHistory = [
      ...historyInflasi,
      {
        id: "u2",
        role: "user" as const,
        content: "PMTB (penyertaan modal tambah bruto)",
        createdAt: "2026-12-03T00:01:00Z",
      },
      {
        id: "a2",
        role: "assistant" as const,
        content: "PMTB Nasional adalah Rp 6.000 triliun.",
        createdAt: "2026-12-03T00:01:05Z",
      },
    ];
    const pmtbMemory = {
      activeTopic: "pmtb",
      recentTableIds: ["stat-pmtb-0000"],
      topicSummary: "Topik: pmtb",
    };

    const yearFollowUp = await resolveConversationContext(
      "Bagaimana tahun 2024?",
      afterStandalonePmtbHistory,
      pmtbMemory,
      { localOnly: true },
    );
    expect(yearFollowUp.domain.domain_id).toBe("all");
    expect(yearFollowUp.inheritedRegion).toBe(false);
    expect(yearFollowUp.inheritedTopic).toBe(true);
    expect(yearFollowUp.keyword).toContain("pmtb");
    expect(yearFollowUp.topicSwitched).toBe(false);
  });

  it("maintains topic isolation across multi-turn POST /api/chat calls with signed historyToken", async () => {
    const inflasiTable: BpsTableResult = {
      ...SAMPLE_STATIC_TABLE,
      id: "stat-inflasi-6400",
      title: "Inflasi Bulanan Provinsi Kalimantan Timur",
      subject: "Inflasi",
      officialUrl: "https://kaltim.bps.go.id/id/statistics-table/1/inflasi.html",
    };
    const pmtbTable: BpsTableResult = {
      ...SAMPLE_STATIC_TABLE,
      id: "stat-pmtb-0000",
      domain: "0000",
      domainName: "Indonesia",
      title: "Pembentukan Modal Tetap Bruto (PMTB) Indonesia",
      subject: "Produk Domestik Bruto (Pengeluaran)",
      officialUrl: "https://www.bps.go.id/id/statistics-table/1/pmtb.html",
    };

    // Turn 1: inflasi Kalimantan Timur 2025
    mockResolveDomainFromQuery.mockReset();
    mockResolveDomainFromQuery.mockResolvedValue({
      domain: KALTIM_DOMAIN,
      matchedTerm: "kalimantan timur",
    });
    mockSearchStaticTables.mockResolvedValue({
      items: [{ table_id: inflasiTable.id, title: inflasiTable.title }],
      total: 1,
    });
    mockGetStaticTableDetail.mockResolvedValue(inflasiTable);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);

    const req1 = new Request("http://localhost:3000/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "inflasi Kalimantan Timur 2025" }),
    });
    const res1 = await chatPost(req1);
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as {
      answer: string;
      historyToken?: string;
      workingMemory?: unknown;
      tables?: Array<{ title: string }>;
    };
    expect(body1.historyToken).toBeTruthy();
    expect(body1.workingMemory).toBeUndefined();
    expect(body1.tables?.some((t) => /inflasi/i.test(t.title))).toBe(true);

    // Turn 2: switch to standalone PMTB (penyertaan modal tambah bruto) with Turn 1 token
    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    mockSearchStaticTables.mockResolvedValue({
      items: [{ table_id: pmtbTable.id, title: pmtbTable.title }],
      total: 1,
    });
    mockGetStaticTableDetail.mockResolvedValue(pmtbTable);

    const req2 = new Request("http://localhost:3000/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "PMTB (penyertaan modal tambah bruto)",
        historyToken: body1.historyToken,
      }),
    });
    const res2 = await chatPost(req2);
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as {
      answer: string;
      tables?: Array<{ title: string }>;
      sources?: Array<{ title: string }>;
    };
    expect(body2.tables?.some((t) => /pmtb|pembentukan modal/i.test(t.title))).toBe(true);
    expect(body2.tables?.some((t) => /inflasi/i.test(t.title))).toBe(false);
    expect(body2.sources?.some((s) => /inflasi/i.test(s.title))).toBe(false);
    expect(body2.answer).not.toMatch(/inflasi/i);
  });

  it("handles multi-word and alternate Indonesian negations while preserving 'Bukan Angkatan Kerja'", async () => {
    const mkHist = (userText: string, assistantText = "Data sebelumnya tersedia.") => [
      {
        id: "u1",
        role: "user" as const,
        content: userText,
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant" as const,
        content: assistantText,
        createdAt: "2026-12-03T00:00:05Z",
      },
    ];

    const multiWordNeg = await resolveConversationContext(
      "bukan inflasi, saya tanya PMTB",
      mkHist("laju inflasi Kalimantan Timur 2025"),
      undefined,
      { localOnly: true },
    );
    expect(multiWordNeg.keyword).toBe("pmtb");
    expect(multiWordNeg.topicSwitched).toBe(true);

    const altNegations: Array<[string, RegExp]> = [
      ["jangan tampilkan inflasi, saya mau PMTB", /^pmtb$/i],
      ["tidak perlu inflasi, tampilkan PMTB", /^pmtb$/i],
      ["tidak mau inflasi, cari PMTB", /^pmtb$/i],
      ["alih-alih inflasi, PMTB", /^pmtb$/i],
      ["selain inflasi, bagaimana PMTB?", /^pmtb$/i],
      ["jangan bahas inflasi lagi, cari TPT", /^tpt$/i],
    ];
    for (const [prompt, expectedKwRe] of altNegations) {
      const ctx = await resolveConversationContext(
        prompt,
        mkHist("inflasi Kalimantan Timur 2025"),
        undefined,
        { localOnly: true },
      );
      expect(ctx.topicSwitched).toBe(true);
      expect(ctx.keyword).not.toMatch(/inflasi|lagi/i);
      expect(ctx.keyword).toMatch(expectedKwRe);
    }

    const nonOntologyDesireCases: Array<[string, string]> = [
      ["jangan tampilkan inflasi, saya mau komoditas xyz", "komoditas xyz"],
      ["tidak perlu inflasi, saya butuh komoditas xyz", "komoditas xyz"],
      ["bukan inflasi, saya ingin komoditas xyz", "komoditas xyz"],
    ];
    for (const [prompt, expectedKw] of nonOntologyDesireCases) {
      const ctx = await resolveConversationContext(
        prompt,
        mkHist("inflasi Kalimantan Timur 2025"),
        undefined,
        { localOnly: true },
      );
      expect(ctx.topicSwitched).toBe(true);
      expect(ctx.keyword).toBe(expectedKw);
    }

    const negOnlyNoReplacement = await resolveConversationContext(
      "bukan inflasi, tahun 2024",
      mkHist("inflasi Kalimantan Timur 2025"),
      undefined,
      { localOnly: true },
    );
    expect(negOnlyNoReplacement.topicSwitched).toBe(true);
    expect(negOnlyNoReplacement.inheritedTopic).toBe(false);
    expect(negOnlyNoReplacement.keyword).toBe("");

    // Preserve official BPS concept whose prefLabel starts with "Bukan"
    const bakWithRegion = await resolveConversationContext(
      "bukan angkatan kerja di Jawa Barat",
      mkHist("angkatan kerja Kalimantan Timur"),
      undefined,
      { localOnly: true },
    );
    expect(bakWithRegion.keyword).toMatch(/bukan angkatan kerja/i);

    const bakStandalone = await resolveConversationContext(
      "bukan angkatan kerja",
      mkHist("angkatan kerja Kalimantan Timur"),
      undefined,
      { localOnly: true },
    );
    expect(bakStandalone.keyword).toMatch(/bukan angkatan kerja/i);
  });

  it("separates distinct topics sharing generic heads/coarse concepts while keeping genuine continuations related", async () => {
    const mkHist = (userText: string) => [
      {
        id: "u1",
        role: "user" as const,
        content: userText,
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant" as const,
        content: "Data sebelumnya tersedia.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ];

    for (const [prev, curr] of [
      ["pertumbuhan ekonomi Kalimantan Timur", "pertumbuhan penduduk"],
      ["harga beras Kalimantan Timur", "harga cabai"],
      ["ekspor batu bara Kalimantan Timur", "ekspor sawit"],
      ["produksi padi Kalimantan Timur", "produksi jagung"],
    ]) {
      const ctx = await resolveConversationContext(curr, mkHist(prev), undefined, {
        localOnly: true,
      });
      expect(ctx.topicSwitched).toBe(true);
    }

    for (const [prev, curr] of [
      ["inflasi Kalimantan Timur", "inflasi inti"],
      ["inflasi Kalimantan Timur", "kenaikan harga barang"],
      ["harga beras Kalimantan Timur", "harga beras medium"],
      ["ekspor Kalimantan Timur", "ekspor sawit"],
      ["pdrb Kalimantan Timur", "pdrb harga berlaku"],
      ["inflasi Kalimantan Timur", "Sekarang bandingkan dengan PMTB"],
    ]) {
      const ctx = await resolveConversationContext(curr, mkHist(prev), undefined, {
        localOnly: true,
      });
      expect(ctx.topicSwitched, `"${prev}" -> "${curr}"`).toBe(false);
    }

    // 3-turn chain: inflasi Kaltim -> Kalau PMTB? -> Bagaimana tahun 2024?
    const threeTurnHist = [
      ...mkHist("inflasi Kalimantan Timur 2025"),
      {
        id: "u2",
        role: "user" as const,
        content: "Bagaimana dengan PMTB?",
        createdAt: "2026-12-03T00:01:00Z",
      },
      {
        id: "a2",
        role: "assistant" as const,
        content: "PMTB Kalimantan Timur tersedia.",
        createdAt: "2026-12-03T00:01:05Z",
      },
    ];
    const turn3 = await resolveConversationContext(
      "Bagaimana tahun 2024?",
      threeTurnHist,
      { activeDomainId: "6400", activeDomainName: "Kalimantan Timur", activeTopic: "pmtb" },
      { localOnly: true },
    );
    expect(turn3.topicSwitched).toBe(false);
    expect(turn3.inheritedTopic).toBe(true);
    expect(turn3.keyword).toContain("pmtb");
    expect(turn3.domain.domain_id).toBe("6400");
  });

  it("blocks negated-clause year/indicator leaks in fallback mode and strips mixed stale prose in Gemini mode", async () => {
    const inflasiMemory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "inflasi",
      activeIndicators: ["Inflasi Tahunan (y-on-y)"],
      recentTableIds: ["indicators-6400"],
      topicSummary: "inflasi | Kalimantan Timur | 2025",
    };
    const history = [
      {
        id: "u1",
        role: "user" as const,
        content: "inflasi Kalimantan Timur 2025",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant" as const,
        content: "Inflasi Kalimantan Timur tahun 2025 sebesar 2,15%.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ];

    mockResolveDomainFromQuery.mockReset();
    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockGetStaticTableDetail.mockResolvedValue(null);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);

    // 1. Fallback negated switch with only inflasi indicator drops inflasi completely and drops negated year 2025
    mockGetStrategicIndicators.mockResolvedValue([
      {
        ...SAMPLE_INDICATOR,
        id: "ind-inflasi-only",
        title: "Inflasi Tahunan (y-on-y)",
        category: "Inflasi",
        value: "2.15",
        unit: "%",
        period: "2025",
        domain: "6400",
      },
    ]);
    const negFallbackOnly = await runBpsDataAgent(
      "bukan inflasi 2025, saya tanya PMTB",
      history,
      { memory: inflasiMemory },
    );
    expect(negFallbackOnly.tables).toHaveLength(0);
    expect(negFallbackOnly.resources).toHaveLength(0);
    expect(negFallbackOnly.answer).not.toMatch(/inflasi/i);
    expect(negFallbackOnly.answer).toMatch(/kemiskinan/i);
    expect(negFallbackOnly.workingMemory?.activeTopic).toBe("pmtb");
    expect(negFallbackOnly.workingMemory?.activeYears).toBeUndefined();

    // 2. Fallback negated switch with mixed indicators keeps only PMTB and never leaks inflasi or year 2025
    const mixedIndicators = [
      {
        ...SAMPLE_INDICATOR,
        id: "ind-inflasi-mix",
        title: "Inflasi Tahunan (y-on-y)",
        category: "Inflasi",
        value: "2.15",
        unit: "%",
        period: "2025",
        domain: "6400",
      },
      {
        ...SAMPLE_INDICATOR,
        id: "ind-pmtb-mix",
        title: "Pembentukan Modal Tetap Bruto",
        category: "PDRB Pengeluaran",
        value: "120000",
        unit: "Miliar Rupiah",
        period: "2025",
        domain: "6400",
      },
    ];
    mockGetStrategicIndicators.mockResolvedValue(mixedIndicators);
    const negFallbackMixed = await runBpsDataAgent(
      "bukan inflasi 2025, saya tanya PMTB",
      history,
      { memory: inflasiMemory },
    );
    expect(negFallbackMixed.tables).toHaveLength(1);
    expect(negFallbackMixed.tables[0]?.rows).toHaveLength(1);
    expect(negFallbackMixed.tables[0]?.rows[0]?.[0]).toBe("Pembentukan Modal Tetap Bruto");
    expect(negFallbackMixed.tables[0]?.title).not.toMatch(/inflasi/i);
    expect(negFallbackMixed.answer).not.toMatch(/2\.15|2,15|inflasi/i);
    expect(negFallbackMixed.workingMemory?.activeYears).toBeUndefined();

    // 3. Gemini mixed false-negative answer + mixed indicators table on "Kalau PMTB?"
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockResolveDomainFromQuery.mockResolvedValue({
      domain: KALTIM_DOMAIN,
      matchedTerm: "kalimantan timur",
    });
    const capturedContents: Array<Array<{ role?: string; parts?: Array<{ text?: string }> }>> = [];
    mockGenerateContent.mockReset();
    mockGenerateContent
      .mockImplementationOnce(async (args: {
        contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
      }) => {
        capturedContents.push(structuredClone(args.contents ?? []));
        return {
          functionCalls: [
            { id: "c-mix-1", name: "get_strategic_indicators", args: { domain: "6400" } },
          ],
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    functionCall: {
                      id: "c-mix-1",
                      name: "get_strategic_indicators",
                      args: { domain: "6400" },
                    },
                  },
                ],
              },
            },
          ],
        };
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "Data PMTB belum tersedia secara langsung. Sebagai referensi, inflasi Kalimantan Timur tahun 2025 sebesar 2,15%.",
      });
    const geminiFalseNeg = await runBpsDataAgent("Kalau PMTB?", history, {
      memory: inflasiMemory,
    });
    expect(capturedContents[0]?.map((c) => c.role)).toEqual(["user", "model", "user"]);
    expect(JSON.stringify(capturedContents[0])).not.toMatch(/inflasi|2025/i);
    expect(geminiFalseNeg.tables).toHaveLength(1);
    expect(geminiFalseNeg.tables[0]?.rows[0]?.[0]).toBe("Pembentukan Modal Tetap Bruto");
    expect(geminiFalseNeg.answer).toMatch(/Pembentukan Modal Tetap Bruto/i);
    expect(geminiFalseNeg.answer).not.toMatch(/inflasi|2,15%/i);

    // 4. Gemini prose-preserving mixed answer strips only the stale inflasi sentence
    mockGenerateContent.mockReset();
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: [
          { id: "c-mix-2", name: "get_strategic_indicators", args: { domain: "6400" } },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    id: "c-mix-2",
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
        text: "PMTB Kalimantan Timur tercatat 120000 Miliar Rupiah. Sebagai referensi, inflasi Kalimantan Timur tahun 2025 sebesar 2,15%.",
      });
    const geminiProseMixed = await runBpsDataAgent("Kalau PMTB?", history, {
      memory: inflasiMemory,
    });
    expect(geminiProseMixed.answer).toContain("PMTB Kalimantan Timur tercatat 120000 Miliar Rupiah.");
    expect(geminiProseMixed.answer).not.toMatch(/inflasi|2,15%/i);

    // 5. Gemini negated switch strips negated clause and year from user turn sent to model & workingMemory
    const capturedNegContents: Array<Array<{ role?: string; parts?: Array<{ text?: string }> }>> = [];
    mockGenerateContent.mockReset();
    mockGenerateContent.mockImplementationOnce(async (args: {
      contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
    }) => {
      capturedNegContents.push(structuredClone(args.contents ?? []));
      return {
        functionCalls: undefined,
        text: "Data PMTB sedang ditelusuri pada katalog nasional.",
      };
    });
    const geminiNeg = await runBpsDataAgent(
      "bukan inflasi 2025, saya tanya PMTB",
      history,
      { memory: inflasiMemory },
    );
    expect(capturedNegContents[0]).toHaveLength(1);
    expect(JSON.stringify(capturedNegContents[0])).not.toMatch(/inflasi|2025/i);
    expect(geminiNeg.workingMemory?.activeTopic).toBe("pmtb");
    expect(geminiNeg.workingMemory?.activeYears).toBeUndefined();
  });

  it("strips single-sentence mixed stale clauses while preserving valid new-topic clauses and parentheticals", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    const inflasiMemory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "inflasi",
      topicSummary: "inflasi | Kalimantan Timur | 2025",
    };
    const history = [
      {
        id: "u1",
        role: "user" as const,
        content: "inflasi Kalimantan Timur 2025",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant" as const,
        content: "Inflasi Kalimantan Timur tahun 2025 sebesar 2,15%.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ];

    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockGetStaticTableDetail.mockResolvedValue(null);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);

    const inflasiOnlyToolResp = {
      functionCalls: [
        { id: "c-stale-1", name: "get_strategic_indicators", args: { domain: "6400" } },
      ],
      candidates: [
        {
          content: {
            role: "model",
            parts: [
              {
                functionCall: {
                  id: "c-stale-1",
                  name: "get_strategic_indicators",
                  args: { domain: "6400" },
                },
              },
            ],
          },
        },
      ],
    };
    const inflasiOnlyIndicator = [
      {
        ...SAMPLE_INDICATOR,
        id: "ind-inflasi-clause",
        title: "Inflasi Tahunan (y-on-y)",
        category: "Inflasi",
        value: "2.15",
        unit: "%",
        period: "2025",
        domain: "6400",
      },
    ];
    const mixedClauseIndicators = [
      ...inflasiOnlyIndicator,
      {
        ...SAMPLE_INDICATOR,
        id: "ind-pmtb-clause",
        title: "Pembentukan Modal Tetap Bruto",
        category: "PDRB Pengeluaran",
        value: "120000.50",
        unit: "Miliar Rupiah",
        period: "2025",
        domain: "6400",
      },
      {
        ...SAMPLE_INDICATOR,
        id: "ind-inflasi-clause-2",
        title: "Inflasi Inti",
        category: "Inflasi",
        value: "3.10",
        unit: "%",
        period: "2025",
        domain: "6400",
      },
    ];

    const mixedCases: Array<{
      draft: string;
      indicators: typeof mixedClauseIndicators;
      expectContain: string[];
      expectNotMatch: RegExp;
    }> = [
      {
        draft: "PMTB tidak ada, inflasi 2,15%.",
        indicators: inflasiOnlyIndicator,
        expectContain: ["PMTB tidak ada."],
        expectNotMatch: /inflasi|2,15%/i,
      },
      {
        draft: "Data PMTB belum tersedia, sedangkan inflasi Kalimantan Timur 2025 sebesar 2,15%.",
        indicators: inflasiOnlyIndicator,
        expectContain: ["Data PMTB belum tersedia."],
        expectNotMatch: /inflasi|2,15%/i,
      },
      {
        draft: "Data PMTB belum tersedia, sedangkan inflasi Kalimantan Timur 2025 sebesar 2,15%.",
        indicators: mixedClauseIndicators,
        expectContain: ["Pembentukan Modal Tetap Bruto"],
        expectNotMatch: /inflasi|2,15%/i,
      },
      {
        draft: "PMTB Kalimantan Timur tercatat 120.000,50 Miliar Rupiah (sumber: BPS, 2025), sedangkan inflasi 2025 sebesar 2,15% dan 3,10%.",
        indicators: mixedClauseIndicators,
        expectContain: ["120.000,50 Miliar Rupiah", "(sumber: BPS, 2025)"],
        expectNotMatch: /inflasi|2,15%|3,10%/i,
      },
      {
        draft: "Inflasi 2,15%, sedangkan PMTB Kalimantan Timur tercatat 120.000,50 Miliar Rupiah.",
        indicators: mixedClauseIndicators,
        expectContain: ["PMTB Kalimantan Timur tercatat 120.000,50 Miliar Rupiah."],
        expectNotMatch: /inflasi|2,15%|sedangkan/i,
      },
      {
        draft: "PMTB tidak ada. Sebagai referensi, inflasi Kalimantan Timur 2025 sebesar 2,15%.",
        indicators: inflasiOnlyIndicator,
        expectContain: ["PMTB tidak ada."],
        expectNotMatch: /sebagai referensi|inflasi|2,15%/i,
      },
      {
        draft: "PMTB belum tersedia; inflasi 2,15%.",
        indicators: inflasiOnlyIndicator,
        expectContain: ["PMTB belum tersedia."],
        expectNotMatch: /inflasi|2,15%/i,
      },
    ];

    for (const tc of mixedCases) {
      mockGetStrategicIndicators.mockResolvedValue(tc.indicators);
      mockGenerateContent.mockReset();
      mockGenerateContent
        .mockResolvedValueOnce(inflasiOnlyToolResp)
        .mockResolvedValueOnce({
          functionCalls: undefined,
          text: tc.draft,
        });
      const res = await runBpsDataAgent("Kalau PMTB?", history, {
        memory: inflasiMemory,
      });
      for (const expected of tc.expectContain) {
        expect(res.answer).toContain(expected);
      }
      expect(res.answer).not.toMatch(tc.expectNotMatch);
    }

    // Also verifies Gemini empty-result fallback after stale rejection hides the old topic example
    mockGetStrategicIndicators.mockResolvedValue(inflasiOnlyIndicator);
    mockGenerateContent.mockReset();
    mockGenerateContent
      .mockResolvedValueOnce(inflasiOnlyToolResp)
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "Inflasi Kalimantan Timur tahun 2025 sebesar 2,15%.",
      });
    const staleRejectedEmpty = await runBpsDataAgent("Kalau PMTB?", history, {
      memory: inflasiMemory,
    });
    expect(staleRejectedEmpty.answer).not.toMatch(/inflasi|2,15%/i);
    expect(staleRejectedEmpty.answer).toMatch(/kemiskinan/i);
  });

  it("drops dangling user turns and post-isError user turns in safeHistory during topic switches", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    const inflasiMemory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "inflasi",
      topicSummary: "inflasi | Kalimantan Timur | 2025",
    };
    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockGetStaticTableDetail.mockResolvedValue(null);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);

    // 1. Dangling user turn immediately followed by an assistant isError message
    const capturedWithError: Array<Array<{ role?: string; parts?: Array<{ text?: string }> }>> = [];
    mockGenerateContent.mockReset();
    mockGenerateContent.mockImplementationOnce(async (args: {
      contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
    }) => {
      capturedWithError.push(structuredClone(args.contents ?? []));
      return { functionCalls: undefined, text: "Data PMTB sedang ditelusuri." };
    });
    await runBpsDataAgent(
      "Kalau PMTB?",
      [
        { id: "u1", role: "user", content: "inflasi Kalimantan Timur 2025", createdAt: "2026-12-03T00:00:00Z" },
        { id: "a1", role: "assistant", content: "Inflasi 2,15%.", createdAt: "2026-12-03T00:00:05Z" },
        { id: "u2", role: "user", content: "inflasi Kalimantan Timur 2024", createdAt: "2026-12-03T00:01:00Z" },
        { id: "a2", role: "assistant", content: "Terjadi gangguan jaringan", createdAt: "2026-12-03T00:01:05Z", isError: true },
      ],
      { memory: inflasiMemory },
    );
    expect(capturedWithError[0]?.map((c) => c.role)).toEqual(["user", "model", "user"]);
    expect(capturedWithError[0]?.[2]?.parts?.[0]?.text).toBe("Kalau PMTB?");
    expect(JSON.stringify(capturedWithError[0])).not.toMatch(/inflasi|2024|2025/i);

    // 2. Single turn ending in isError leaves only the current clean prompt
    const capturedOnlyError: Array<Array<{ role?: string; parts?: Array<{ text?: string }> }>> = [];
    mockGenerateContent.mockReset();
    mockGenerateContent.mockImplementationOnce(async (args: {
      contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
    }) => {
      capturedOnlyError.push(structuredClone(args.contents ?? []));
      return { functionCalls: undefined, text: "Data PMTB sedang ditelusuri." };
    });
    await runBpsDataAgent(
      "Kalau PMTB?",
      [
        { id: "u1", role: "user", content: "inflasi Kalimantan Timur 2025", createdAt: "2026-12-03T00:00:00Z" },
        { id: "a1", role: "assistant", content: "Gagal memuat", createdAt: "2026-12-03T00:00:05Z", isError: true },
      ],
      { memory: inflasiMemory },
    );
    expect(capturedOnlyError[0]).toHaveLength(1);
    expect(capturedOnlyError[0]?.[0]?.role).toBe("user");
    expect(capturedOnlyError[0]?.[0]?.parts?.[0]?.text).toBe("Kalau PMTB?");
    expect(JSON.stringify(capturedOnlyError[0])).not.toMatch(/inflasi|2025/i);

    // 3. Raw dangling user turn at tail (without trailing assistant message) is also popped
    const capturedDangling: Array<Array<{ role?: string; parts?: Array<{ text?: string }> }>> = [];
    mockGenerateContent.mockReset();
    mockGenerateContent.mockImplementationOnce(async (args: {
      contents?: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
    }) => {
      capturedDangling.push(structuredClone(args.contents ?? []));
      return { functionCalls: undefined, text: "Data PMTB sedang ditelusuri." };
    });
    await runBpsDataAgent(
      "Kalau PMTB?",
      [
        { id: "u1", role: "user", content: "inflasi Kalimantan Timur 2025", createdAt: "2026-12-03T00:00:00Z" },
        { id: "a1", role: "assistant", content: "Inflasi 2,15%.", createdAt: "2026-12-03T00:00:05Z" },
        { id: "u2", role: "user", content: "inflasi Samarinda 2023", createdAt: "2026-12-03T00:01:00Z" },
      ],
      { memory: inflasiMemory },
    );
    expect(capturedDangling[0]?.map((c) => c.role)).toEqual(["user", "model", "user"]);
    expect(capturedDangling[0]?.[2]?.parts?.[0]?.text).toBe("Kalau PMTB?");
    expect(JSON.stringify(capturedDangling[0])).not.toMatch(/inflasi|samarinda|2023|2025/i);
  });

  it("sanitizes negation and forwards working memory in slash-skill safety net", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    const inflasiMemory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "inflasi",
      topicSummary: "inflasi | Kalimantan Timur | 2025",
    };

    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockGetStaticTableDetail.mockResolvedValue(null);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockClear();
    mockListPublications.mockResolvedValue([]);
    mockSearchBpsContent.mockClear();
    mockSearchBpsContent.mockResolvedValue([]);
    mockScrapePublications.mockClear();
    mockScrapePublications.mockResolvedValue([]);

    // 1. Standalone negated topic switch uses sanitized keyword "pmtb" without inheriting stale region "6400"
    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Menelusuri publikasi PMTB.",
    });
    await runBpsDataAgent(
      "/publikasi bukan inflasi 2025, saya mau PMTB",
      [],
      { memory: inflasiMemory },
    );
    expect(mockListPublications).toHaveBeenCalledWith("0000", "pmtb", 1);
    expect(mockSearchBpsContent).toHaveBeenCalledWith(
      "all",
      "publication",
      "pmtb",
      expect.anything(),
    );
    expect(JSON.stringify(mockListPublications.mock.calls)).not.toMatch(/inflasi|2025|mau/i);
    expect(JSON.stringify(mockSearchBpsContent.mock.calls)).not.toMatch(/inflasi|2025|mau/i);

    // 1b. Follow-up negated topic switch forwards working memory domain "6400" and sanitized keyword "pmtb"
    mockListPublications.mockClear();
    mockSearchBpsContent.mockClear();
    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Menelusuri publikasi PMTB.",
    });
    await runBpsDataAgent(
      "/publikasi bukan inflasi 2025, kalau mau PMTB?",
      [],
      { memory: inflasiMemory },
    );
    expect(mockListPublications).toHaveBeenCalledWith("6400", "pmtb", 1);
    expect(mockSearchBpsContent).toHaveBeenCalledWith(
      "6400",
      "publication",
      "pmtb",
      expect.anything(),
    );
    expect(JSON.stringify(mockListPublications.mock.calls)).not.toMatch(/inflasi|2025|mau/i);
    expect(JSON.stringify(mockSearchBpsContent.mock.calls)).not.toMatch(/inflasi|2025|mau/i);

    // 2. Pure negation without replacement skips slash-skill safety net searches completely
    mockListPublications.mockClear();
    mockSearchBpsContent.mockClear();
    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Silakan sebutkan topik pengganti.",
    });
    await runBpsDataAgent(
      "/publikasi bukan inflasi 2025",
      [],
      { memory: inflasiMemory },
    );
    expect(mockListPublications).not.toHaveBeenCalled();
    expect(mockSearchBpsContent).not.toHaveBeenCalled();

    // 3. Domain-less memory still reaches resolveConversationContext(topicQuery, history, memory) inside safety net
    mockListPublications.mockClear();
    mockSearchBpsContent.mockClear();
    mockResolveDomainFromQuery.mockResolvedValue({ domain: KALTIM_DOMAIN });
    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Menelusuri publikasi PMTB.",
    });
    await runBpsDataAgent(
      "/publikasi bukan inflasi 2025, saya mau PMTB",
      [],
      { memory: { activeTopic: "inflasi" } },
    );
    expect(mockListPublications).toHaveBeenCalledWith("6400", "pmtb", 1);
    expect(mockSearchBpsContent).toHaveBeenCalledWith(
      "6400",
      "publication",
      "pmtb",
      expect.anything(),
    );
    expect(JSON.stringify(mockListPublications.mock.calls)).not.toMatch(/inflasi|2025|mau/i);
    expect(JSON.stringify(mockSearchBpsContent.mock.calls)).not.toMatch(/inflasi|2025|mau/i);
  });

  it("handles parenthetical leaks, dangling intros, orphan list numbers, unmodeled dan-clauses, colloquial negations, and pure-negation fallback short-circuit", async () => {
    const inflasiMemory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2025"],
      activeTopic: "inflasi",
      topicSummary: "inflasi | Kalimantan Timur | 2025",
    };
    const history = [
      {
        id: "u1",
        role: "user" as const,
        content: "inflasi Kalimantan Timur 2025",
        createdAt: "2026-12-03T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant" as const,
        content: "Inflasi Kalimantan Timur tahun 2025 sebesar 2,15%.",
        createdAt: "2026-12-03T00:00:05Z",
      },
    ];

    // 1. Additional negation forms ("tidak butuh", "gak mau", "nggak usah", chained negated years)
    for (const [prompt, expectedKw] of [
      ["tidak butuh inflasi, saya butuh PMTB", "pmtb"],
      ["tidak menginginkan inflasi, saya mau komoditas xyz", "komoditas xyz"],
      ["gak mau inflasi, saya mau PMTB", "pmtb"],
      ["nggak usah inflasi, cari komoditas xyz", "komoditas xyz"],
      ["jangan tampilkan inflasi 2024 dan 2025, saya mau PMTB", "pmtb"],
    ] as const) {
      const ctx = await resolveConversationContext(prompt, history, inflasiMemory, {
        localOnly: true,
      });
      expect(ctx.topicSwitched, prompt).toBe(true);
      expect(ctx.keyword, prompt).toBe(expectedKw);
    }

    // 2. Fallback pure negation short-circuits without calling BPS APIs or printing empty keyword
    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    mockSearchStaticTables.mockClear();
    mockListDynamicVars.mockClear();
    mockListPublications.mockClear();
    mockListPressReleases.mockClear();
    mockGlobalSearchBps.mockClear();
    mockSearchBpsContent.mockClear();
    mockScrapeStatisticsTables.mockClear();
    mockScrapePublications.mockClear();
    mockScrapePressReleases.mockClear();
    mockGetStrategicIndicators.mockClear();

    const pureNegFallback = await runBpsDataAgent("bukan inflasi 2025", history, {
      memory: inflasiMemory,
    });
    expect(mockSearchStaticTables).not.toHaveBeenCalled();
    expect(mockListDynamicVars).not.toHaveBeenCalled();
    expect(mockListPublications).not.toHaveBeenCalled();
    expect(mockListPressReleases).not.toHaveBeenCalled();
    expect(mockGlobalSearchBps).not.toHaveBeenCalled();
    expect(mockSearchBpsContent).not.toHaveBeenCalled();
    expect(mockScrapeStatisticsTables).not.toHaveBeenCalled();
    expect(mockScrapePublications).not.toHaveBeenCalled();
    expect(mockScrapePressReleases).not.toHaveBeenCalled();
    expect(pureNegFallback.answer).not.toMatch(/inflasi|""/i);
    expect(pureNegFallback.answer).toMatch(/sebutkan topik/i);
    expect(pureNegFallback.workingMemory?.activeTopic).toBeUndefined();
    expect(pureNegFallback.workingMemory?.activeYears).toBeUndefined();

    const pureNegFollowUpFallback = await (async () => {
      mockResolveDomainFromQuery.mockImplementation(async (q: string) =>
        /kalimantan timur|6400/i.test(q)
          ? { domain: KALTIM_DOMAIN, matchedTerm: "kalimantan timur" }
          : { domain: ALL_DOMAIN },
      );
      return runBpsDataAgent("kalau bukan inflasi 2025", history, {
        memory: inflasiMemory,
      });
    })();
    mockResolveDomainFromQuery.mockResolvedValue({ domain: ALL_DOMAIN });
    expect(mockSearchStaticTables).not.toHaveBeenCalled();
    expect(pureNegFollowUpFallback.resolvedDomain?.domain_id).toBe("6400");
    expect(pureNegFollowUpFallback.answer).toMatch(/Kalimantan Timur/i);
    expect(pureNegFollowUpFallback.answer).not.toMatch(/inflasi|""/i);
    expect(pureNegFollowUpFallback.workingMemory?.activeTopic).toBeUndefined();
    expect(pureNegFollowUpFallback.workingMemory?.activeYears).toBeUndefined();

    // 3. Gemini mixed-sentence edge cases (parentheticals, dangling intro, orphan numbering, unmodeled dan-clause, markdown link comma, false-negative with real figure)
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockSearchStaticTables.mockResolvedValue({ items: [], total: 0 });
    mockGetStaticTableDetail.mockResolvedValue(null);
    mockListDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockSearchRankedDynamicVars.mockResolvedValue({ items: [], total: 0 });
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockSearchBpsContent.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);

    const mixedIndicators = [
      {
        ...SAMPLE_INDICATOR,
        id: "ind-inflasi-e",
        title: "Inflasi Tahunan (y-on-y)",
        category: "Inflasi",
        value: "2.15",
        unit: "%",
        period: "2025",
        domain: "6400",
      },
      {
        ...SAMPLE_INDICATOR,
        id: "ind-pmtb-e",
        title: "Pembentukan Modal Tetap Bruto",
        category: "PDRB Pengeluaran",
        value: "120000.50",
        unit: "Miliar Rupiah",
        period: "2025",
        domain: "6400",
      },
      {
        ...SAMPLE_INDICATOR,
        id: "ind-xyz-e",
        title: "Komoditas XYZ",
        category: "Lainnya",
        value: "5",
        unit: "%",
        period: "2025",
        domain: "6400",
      },
      {
        ...SAMPLE_INDICATOR,
        id: "ind-pmtb-share-e",
        title: "Porsi PMTB terhadap PDRB",
        category: "PDRB Pengeluaran",
        value: "10.5",
        unit: "%",
        period: "2025",
        domain: "6400",
      },
    ];
    const toolCallResp = {
      functionCalls: [
        { id: "c-edge-1", name: "get_strategic_indicators", args: { domain: "6400" } },
      ],
      candidates: [
        {
          content: {
            role: "model",
            parts: [
              {
                functionCall: {
                  id: "c-edge-1",
                  name: "get_strategic_indicators",
                  args: { domain: "6400" },
                },
              },
            ],
          },
        },
      ],
    };

    const edgeCases: Array<{
      draft: string;
      indicators: typeof mixedIndicators;
      expectContain: string[];
      expectNotMatch: RegExp;
    }> = [
      {
        draft: "PMTB tercatat 120.000,50 Miliar Rupiah (inflasi 2,15%).",
        indicators: mixedIndicators,
        expectContain: ["PMTB tercatat 120.000,50 Miliar Rupiah."],
        expectNotMatch: /inflasi|2,15%/i,
      },
      {
        draft: "PMTB tercatat 120.000,50 Miliar Rupiah (10,5% dari PDRB, inflasi 2,15%).",
        indicators: mixedIndicators,
        expectContain: ["PMTB tercatat 120.000,50 Miliar Rupiah (10,5% dari PDRB)."],
        expectNotMatch: /inflasi|2,15%/i,
      },
      {
        draft: "PMTB tidak ada (sumber: BPS, 2025; inflasi 2,15%).",
        indicators: [mixedIndicators[0]!],
        expectContain: ["PMTB tidak ada (sumber: BPS, 2025)."],
        expectNotMatch: /inflasi|2,15%/i,
      },
      {
        draft: "PMTB tidak ada (sebagai referensi, inflasi 2,15%).",
        indicators: [mixedIndicators[0]!],
        expectContain: ["PMTB tidak ada."],
        expectNotMatch: /sebagai referensi|inflasi|2,15%/i,
      },
      {
        draft: "PMTB tidak ada, tetapi sebagai referensi, inflasi 2,15%.",
        indicators: [mixedIndicators[0]!],
        expectContain: ["PMTB tidak ada."],
        expectNotMatch: /sebagai referensi|tetapi|inflasi|2,15%/i,
      },
      {
        draft: "PMTB tidak ada, sementara itu, inflasi 2,15%.",
        indicators: [mixedIndicators[0]!],
        expectContain: ["PMTB tidak ada."],
        expectNotMatch: /sementara itu|inflasi|2,15%/i,
      },
      {
        draft: "1. Inflasi 2,15%.\n2. PMTB tercatat 120.000,50 Miliar Rupiah.",
        indicators: mixedIndicators,
        expectContain: ["2. PMTB tercatat 120.000,50 Miliar Rupiah."],
        expectNotMatch: /(^|\n)1\.\s*($|\n)|inflasi|2,15%/i,
      },
      {
        draft: "Data PMTB tidak ditemukan, inflasi Kalimantan Timur 2025 sebesar 2,15% dan komoditas xyz naik 5%.",
        indicators: [mixedIndicators[0]!, mixedIndicators[2]!],
        expectContain: ["Data PMTB tidak ditemukan", "komoditas xyz naik 5%."],
        expectNotMatch: /inflasi|2,15%/i,
      },
      {
        draft: "PMTB kabupaten belum tersedia, tetapi PMTB Provinsi Kalimantan Timur tercatat 120.000,50 Miliar Rupiah. Inflasi 2,15%.",
        indicators: mixedIndicators,
        expectContain: ["120.000,50 Miliar Rupiah."],
        expectNotMatch: /inflasi|2,15%/i,
      },
      {
        draft: "PMTB tercatat 120.000,50 Miliar Rupiah ([sumber](https://www.bps.go.id/id/table/1,2)), inflasi 2,15%.",
        indicators: mixedIndicators,
        expectContain: ["[sumber](https://www.bps.go.id/id/table/1,2)"],
        expectNotMatch: /inflasi|2,15%/i,
      },
    ];

    for (const tc of edgeCases) {
      mockGetStrategicIndicators.mockResolvedValue(tc.indicators);
      mockGenerateContent.mockReset();
      mockGenerateContent
        .mockResolvedValueOnce(toolCallResp)
        .mockResolvedValueOnce({
          functionCalls: undefined,
          text: tc.draft,
        });
      const res = await runBpsDataAgent("Kalau PMTB?", history, {
        memory: inflasiMemory,
      });
      for (const expected of tc.expectContain) {
        expect(res.answer, tc.draft).toContain(expected);
      }
      expect(res.answer, tc.draft).not.toMatch(tc.expectNotMatch);
    }

    // 4. Negated year in prompt ("bukan inflasi 2025, saya mau PMTB") must NOT ground "2025" in Gemini prose
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockGenerateContent.mockReset();
    mockGenerateContent
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "PMTB tahun 2025 belum ditemukan di katalog nasional.",
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: "Data PMTB belum ditemukan di katalog nasional.",
      });
    const ungroundedNegYear = await runBpsDataAgent(
      "bukan inflasi 2025, saya mau PMTB",
      history,
      { memory: inflasiMemory },
    );
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(ungroundedNegYear.answer).not.toMatch(/2025|inflasi/i);
    expect(ungroundedNegYear.workingMemory?.activeYears).toBeUndefined();
  });

  it("classifies general statistics and formula queries to skip BPS search while keeping data queries routed to search", () => {
    // Should skip search (pure formula / methodology / concept questions)
    expect(shouldSkipBpsSearch("rumus simpangan rata-raa")).toBe(true);
    expect(shouldSkipBpsSearch("rumus rata-rata")).toBe(true);
    expect(shouldSkipBpsSearch("rumus rata-rata data kelompok")).toBe(true);
    expect(shouldSkipBpsSearch("rumus simpangan rata-rata data tunggal")).toBe(true);
    expect(shouldSkipBpsSearch("cara menghitung standar deviasi sampel")).toBe(true);
    expect(shouldSkipBpsSearch("perbedaan antara mean median dan modus")).toBe(true);
    expect(shouldSkipBpsSearch("apa itu distribusi Poisson")).toBe(true);
    expect(shouldSkipBpsSearch("jelaskan asumsi homoskedastisitas pada regresi OLS")).toBe(true);

    // Must still search BPS / curated BPS ontology (explicit data/region/year/slash/publication/BPS methodology/follow-ups)
    expect(shouldSkipBpsSearch("/table inflasi 2025")).toBe(false);
    expect(shouldSkipBpsSearch("data rata-rata lama sekolah 2025")).toBe(false);
    expect(shouldSkipBpsSearch("rata-rata lama sekolah Kalimantan Timur")).toBe(false);
    expect(shouldSkipBpsSearch("tabel kemiskinan Indonesia 2024")).toBe(false);
    expect(shouldSkipBpsSearch("berapa inflasi tahun 2025")).toBe(false);
    expect(shouldSkipBpsSearch("rumus inflasi dari publikasi BPS")).toBe(false);
    expect(shouldSkipBpsSearch("cara menghitung IPM")).toBe(false);
    expect(shouldSkipBpsSearch("bagaimana cara menghitungnya?", { activeTopic: "Indeks Pembangunan Manusia" })).toBe(false);

    // Conceptual threshold/criteria questions skip BPS table search even with "berapa" or ontology keywords
    expect(
      shouldSkipBpsSearch(
        "berapa minimal jam bekerja dalam seminggu hingga dikatakan bukan pengangguran?",
      ),
    ).toBe(true);
    expect(shouldSkipBpsSearch("minimal berapa jam dalam seminggu?")).toBe(true);
    expect(
      shouldSkipBpsSearch("minimal berapa jam?", { activeTopic: "Tingkat Pengangguran Terbuka" }),
    ).toBe(true);
    expect(shouldSkipBpsSearch("batas umur usia kerja menurut BPS?")).toBe(true);
    expect(shouldSkipBpsSearch("apa yang dimaksud pengangguran?")).toBe(true);
    expect(shouldSkipBpsSearch("apa yang dimaksud dengan TPT?")).toBe(true);
  });

  it("answers 'apa yang dimaksud pengangguran?' directly with all 4 BPS/Sakernas criteria and zero stale tables", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevKey2 = process.env.GEMINI_API_KEY_2;
    const prevKeys = process.env.GEMINI_API_KEYS;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GEMINI_API_KEYS;

    try {
      const res = await runBpsDataAgent("apa yang dimaksud pengangguran?");
      expect(res.tables).toEqual([]);
      expect(res.charts).toEqual([]);
      expect(res.toolsCalled).toEqual([]);
      expect(res.answer).toContain("mencari pekerjaan");
      expect(res.answer).toContain("mempersiapkan usaha");
      expect(res.answer).toContain("putus asa");
      expect(res.answer).toContain("belum mulai bekerja");
      expect(mockSearchStaticTables).not.toHaveBeenCalled();
      expect(mockGlobalSearchBps).not.toHaveBeenCalled();
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      if (prevKey2 !== undefined) process.env.GEMINI_API_KEY_2 = prevKey2;
      if (prevKeys !== undefined) process.env.GEMINI_API_KEYS = prevKeys;
    }
  });

  it("answers Sakernas minimum working-hour threshold questions accurately without searching BPS tables", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevKey2 = process.env.GEMINI_API_KEY_2;
    const prevKeys = process.env.GEMINI_API_KEYS;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GEMINI_API_KEYS;

    try {
      const turn1 = await runBpsDataAgent(
        "berapa minimal jam bekerja dalam seminggu hingga dikatakan bukan pengangguran?",
      );
      expect(turn1.tables).toEqual([]);
      expect(turn1.toolsCalled).toEqual([]);
      expect(turn1.answer).toContain("1 jam tidak terputus");
      expect(turn1.answer).toContain("35 jam");
      expect(mockSearchStaticTables).not.toHaveBeenCalled();
      expect(mockGlobalSearchBps).not.toHaveBeenCalled();

      // Short follow-up inherits labor context and answers cleanly with zero table search
      const turn2 = await runBpsDataAgent("minimal berapa jam dalam seminggu?", [], {
        memory: turn1.workingMemory,
      });
      expect(turn2.tables).toEqual([]);
      expect(turn2.toolsCalled).toEqual([]);
      expect(turn2.answer).toContain("1 jam tidak terputus");
      expect(mockSearchStaticTables).not.toHaveBeenCalled();
      expect(mockGlobalSearchBps).not.toHaveBeenCalled();
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      if (prevKey2 !== undefined) process.env.GEMINI_API_KEY_2 = prevKey2;
      if (prevKeys !== undefined) process.env.GEMINI_API_KEYS = prevKeys;
    }
  });

  it("answers general formula queries directly via Gemini without tool declarations or BPS API calls", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Rumus rata-rata hitung:\n\n$$\\bar{x} = \\frac{\\sum_{i=1}^{n} x_i}{n}$$",
    });

    try {
      const res = await runBpsDataAgent("rumus rata-rata data kelompok");
      expect(res.mode).toBe("gemini");
      expect(res.answer).toContain("$$\\bar{x} =");
      expect(res.tables).toEqual([]);
      expect(res.resources).toEqual([]);
      expect(res.sources).toEqual([]);
      expect(res.toolsCalled).toEqual([]);

      expect(mockGenerateContent).toHaveBeenCalledTimes(1);
      const callArg = mockGenerateContent.mock.calls[0]?.[0] as {
        config?: { tools?: unknown };
      };
      expect(callArg?.config?.tools).toBeUndefined();

      expect(mockSearchStaticTables).not.toHaveBeenCalled();
      expect(mockSearchRankedDynamicVars).not.toHaveBeenCalled();
      expect(mockGetStrategicIndicators).not.toHaveBeenCalled();
      expect(mockListPublications).not.toHaveBeenCalled();
      expect(mockListPressReleases).not.toHaveBeenCalled();
      expect(mockGlobalSearchBps).not.toHaveBeenCalled();
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      else delete process.env.GEMINI_API_KEY;
    }
  });

  it("returns a clean no-search fallback when Gemini keys are missing for general formula queries", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevKey2 = process.env.GEMINI_API_KEY_2;
    const prevKeys = process.env.GEMINI_API_KEYS;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GEMINI_API_KEYS;
    mockGenerateContent.mockReset();

    try {
      const res = await runBpsDataAgent("rumus simpangan rata-raa");
      expect(res.mode).toBe("fallback");
      expect(res.tables).toEqual([]);
      expect(res.toolsCalled).toEqual([]);
      expect(res.answer).toMatch(/tidak memerlukan pencarian tabel BPS/i);
      expect(mockGenerateContent).not.toHaveBeenCalled();
      expect(mockSearchStaticTables).not.toHaveBeenCalled();
      expect(mockGlobalSearchBps).not.toHaveBeenCalled();
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      if (prevKey2 !== undefined) process.env.GEMINI_API_KEY_2 = prevKey2;
      if (prevKeys !== undefined) process.env.GEMINI_API_KEYS = prevKeys;
    }
  });

  it("does not leak stale relatedConcepts (e.g. Konsep: Inflasi) into an unrelated concept query like 'apa itu transmigrasi?'", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValueOnce({
      functionCalls: undefined,
      text: "Transmigrasi adalah perpindahan penduduk secara sukarela dari wilayah padat ke wilayah kurang padat.",
    });

    try {
      const res = await runBpsDataAgent(
        "apa itu transmigrasi?",
        [{ id: "u1", role: "user", content: "apa itu inflasi?", createdAt: "2026-12-29T00:00:00Z" }],
        { memory: { activeTopic: "Inflasi" } },
      );
      expect(res.mode).toBe("gemini");
      expect(res.relatedConcepts).toBeUndefined();
      expect(res.workingMemory?.activeTopic).toBeUndefined();
      const callArg = mockGenerateContent.mock.calls[0]?.[0] as {
        config?: { systemInstruction?: string };
        contents?: unknown[];
      };
      expect(callArg?.config?.systemInstruction ?? "").not.toContain("Indeks Harga Konsumen");
      expect(callArg?.contents).toHaveLength(1);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      else delete process.env.GEMINI_API_KEY;
    }
  });
});
