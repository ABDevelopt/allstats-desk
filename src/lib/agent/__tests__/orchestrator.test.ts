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
const mockGetDynamicData = vi.fn();
const mockDynamicDataToTableAndChart = vi.fn();
const mockListPublications = vi.fn();
const mockGetPublicationDetail = vi.fn();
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
    getDynamicData: (...args: unknown[]) => mockGetDynamicData(...args),
    dynamicDataToTableAndChart: (...args: unknown[]) =>
      mockDynamicDataToTableAndChart(...args),
    listPublications: (...args: unknown[]) => mockListPublications(...args),
    getPublicationDetail: (...args: unknown[]) =>
      mockGetPublicationDetail(...args),
    listPressReleases: (...args: unknown[]) => mockListPressReleases(...args),
    getStrategicIndicators: (...args: unknown[]) =>
      mockGetStrategicIndicators(...args),
    searchBpsContent: (...args: unknown[]) => mockSearchBpsContent(...args),
    listCsaTables: (...args: unknown[]) => mockListCsaTables(...args),
    getCsaTableDetail: (...args: unknown[]) => mockGetCsaTableDetail(...args),
  };
});

const mockExtractTableFromPublicationPdf = vi.fn();
vi.mock("@/lib/bps/pdf-extractor", () => ({
  extractTableFromPublicationPdf: (...args: unknown[]) =>
    mockExtractTableFromPublicationPdf(...args),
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
  extractSearchKeyword,
  runBpsDataAgent,
  sanitizeErrorMessage,
} from "@/lib/agent/orchestrator";
import { createAgentAccumulator, executeAgentTool } from "@/lib/agent/tools";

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
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    process.env.BPS_API_KEY = "test-bps-key";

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
    mockGetDynamicData.mockResolvedValue(SAMPLE_DYNAMIC_DATA);
    mockDynamicDataToTableAndChart.mockReturnValue({
      table: SAMPLE_DYNAMIC_TABLE,
      chart: SAMPLE_CHART,
    });
    mockListPublications.mockResolvedValue([SAMPLE_PUBLICATION]);
    mockGetPublicationDetail.mockResolvedValue(SAMPLE_PUBLICATION);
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
    mockGlobalSearchBps.mockResolvedValue([SAMPLE_SEARCH_HIT]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);
  });

  afterEach(() => {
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
    expect(result.answer).toContain("| Indikator | Nilai | Satuan | Periode |");
    expect(result.answer).toContain("Web API BPS");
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
    process.env.GEMINI_API_KEY = "AIzaSecretGeminiKey12345";
    process.env.BPS_API_KEY = "SecretBpsToken999";
    const msg = sanitizeErrorMessage(
      new Error(
        "Request failed for https://webapi.bps.go.id/v1/api/list/key/SecretBpsToken999/ with AIzaSecretGeminiKey12345",
      ),
    );
    expect(msg).not.toContain("SecretBpsToken999");
    expect(msg).not.toContain("AIzaSecretGeminiKey12345");
    expect(msg).toContain("[REDACTED]");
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
    expect(result.answer).toContain("6400");
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("runs Gemini tool-calling loop when GEMINI_API_KEY is set", async () => {
    process.env.GEMINI_API_KEY = "AIzaFakeTestKeyForUnitTest";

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
    process.env.GEMINI_API_KEY = "AIzaSuperSecretGeminiKey987";
    mockGenerateContent.mockRejectedValueOnce(
      new Error("401 Invalid API key AIzaSuperSecretGeminiKey987"),
    );

    const result = await runBpsDataAgent("Data inflasi Kalimantan Timur");

    expect(result.mode).toBe("fallback");
    expect(result.warnings?.length).toBeGreaterThan(0);
    expect(result.warnings?.join(" ")).not.toContain("AIzaSuperSecretGeminiKey987");
    expect(result.tables.length).toBeGreaterThan(0);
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
});

describe("Next.js API Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
    process.env.BPS_API_KEY = "test-bps-key";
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
    mockListPublications.mockResolvedValue([]);
    mockListPressReleases.mockResolvedValue([]);
    mockGetStrategicIndicators.mockResolvedValue([]);
    mockGlobalSearchBps.mockResolvedValue([]);
    mockScrapeStatisticsTables.mockResolvedValue([]);
    mockScrapePublications.mockResolvedValue([]);
    mockScrapePressReleases.mockResolvedValue([]);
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
