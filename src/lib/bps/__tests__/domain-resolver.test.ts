import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDomainCache,
  FALLBACK_DOMAINS,
  getAllDomains,
  resolveAllLocalDomainsFromQuery,
  resolveDomainFromQuery,
  resolveLocalDomainFromQuery,
} from "../domain-resolver";

describe("domain-resolver", () => {
  const originalApiKey = process.env.BPS_API_KEY;

  beforeEach(() => {
    clearDomainCache();
    delete process.env.BPS_API_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearDomainCache();
    if (originalApiKey !== undefined) {
      process.env.BPS_API_KEY = originalApiKey;
    } else {
      delete process.env.BPS_API_KEY;
    }
  });

  it("returns fallback domains including 0000, provinces, and PPU 6409 when API key is missing", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const domains = await getAllDomains();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(domains.length).toBeGreaterThanOrEqual(FALLBACK_DOMAINS.length);
    expect(domains.find((d) => d.domain_id === "0000")?.domain_name).toBe("Indonesia");
    expect(domains.find((d) => d.domain_id === "6400")?.domain_name).toBe("Kalimantan Timur");
    expect(domains.find((d) => d.domain_id === "6409")?.domain_name).toBe(
      "Kabupaten Penajam Paser Utara"
    );
  });

  it("fetches and caches domains in-memory when API key is provided", async () => {
    const mockDomains = [
      { domain_id: "0000", domain_name: "Indonesia", domain_url: "https://www.bps.go.id" },
      { domain_id: "6400", domain_name: "Kalimantan Timur", domain_url: "kaltim.bps.go.id" },
      {
        domain_id: "6409",
        domain_name: "Penajam Paser Utara",
        domain_url: "https://ppukab.bps.go.id",
      },
    ];

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "OK",
        "data-availability": "available",
        data: [{ total: 3, count: 3 }, mockDomains],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = await getAllDomains("test-api-key");
    const second = await getAllDomains("test-api-key");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://webapi.bps.go.id/v1/api/domain/type/all/key/test-api-key/"
    );
    expect(first).toHaveLength(3);
    expect(first[1].domain_url).toBe("https://kaltim.bps.go.id");
    expect(first[1].level).toBe("province");
    expect(first[2].level).toBe("regency");
    expect(first[2].province_id).toBe("6400");
    expect(second).toEqual(first);
  });

  it("falls back gracefully when Web API request fails or returns non-OK", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network error"))
    );

    const domains = await getAllDomains("test-api-key");
    expect(domains.some((d) => d.domain_id === "0000")).toBe(true);
    expect(domains.some((d) => d.domain_id === "6409")).toBe(true);
  });

  it("resolves common regional aliases accurately", async () => {
    const cases: Array<[string, string]> = [
      ["Persentase penduduk miskin Indonesia terbaru", "0000"],
      ["Data inflasi nasional 2026", "0000"],
      ["Pertumbuhan ekonomi Jabar triwulan II", "3200"],
      ["Jumlah penduduk Jawa Barat", "3200"],
      ["Tingkat pengangguran Jatim", "3500"],
      ["PDRB Jateng 2025", "3300"],
      ["UMP DKI Jakarta terbaru", "3100"],
      ["Tingkat pengangguran Kalimantan Timur", "6400"],
      ["Data kemiskinan Kaltim", "6400"],
      ["Inflasi PPU bulan Oktober", "6409"],
      ["Jumlah penduduk Penajam Paser Utara", "6409"],
    ];

    for (const [query, expectedId] of cases) {
      const result = await resolveDomainFromQuery(query);
      expect(result.domain.domain_id).toBe(expectedId);
      expect(result.matchedTerm).toBeTruthy();
    }
  });

  it("prefers regency match over province or national when both appear in query", async () => {
    const res = await resolveDomainFromQuery(
      "Statistik ketenagakerjaan Penajam Paser Utara Kalimantan Timur Indonesia"
    );
    expect(res.domain.domain_id).toBe("6409");
  });

  it("performs fuzzy matching against dynamically fetched domains", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "OK",
          "data-availability": "available",
          data: [
            { total: 2 },
            [
              { domain_id: "0000", domain_name: "Indonesia", domain_url: "https://www.bps.go.id" },
              {
                domain_id: "5103",
                domain_name: "Kabupaten Badung",
                domain_url: "https://badungkab.bps.go.id",
              },
            ],
          ],
        }),
      })
    );

    const res = await resolveDomainFromQuery("Wisatawan mancanegara di Badung 2025", "my-key");
    expect(res.domain.domain_id).toBe("5103");
    expect(res.domain.domain_name).toBe("Kabupaten Badung");
  });

  it("defaults to 'all' (Semua Domain BPS) with undefined matchedTerm when no region is specified", async () => {
    const res = await resolveDomainFromQuery("Berita resmi statistik inflasi tahun 2026");
    expect(res.domain.domain_id).toBe("all");
    expect(res.domain.domain_name).toBe("Semua Domain BPS");
    expect(res.matchedTerm).toBeUndefined();

    const explicitAll = await resolveDomainFromQuery("Cari semua domain kemiskinan");
    expect(explicitAll.domain.domain_id).toBe("all");
  });

  it("extracts multiple distinct regions in order for /banding comparisons", () => {
    const regions = resolveAllLocalDomainsFromQuery(
      "/banding kemiskinan Kalimantan Timur dan Indonesia serta Jawa Barat",
    );
    expect(regions.map((r) => r.domain.domain_id)).toEqual(["6400", "0000", "3200"]);
  });

  it("resolves minor typos in multi-word province names locally without false positives", () => {
    const typo = resolveLocalDomainFromQuery("inflasi kamantan timur");
    expect(typo.domain.domain_id).toBe("6400");
    expect(typo.domain.domain_name).toBe("Kalimantan Timur");

    const unrelated = resolveLocalDomainFromQuery("kemiskinan terbaru nasional");
    expect(unrelated.domain.domain_id).toBe("0000");
  });
});
