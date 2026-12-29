import { describe, expect, it, vi } from "vitest";
import {
  cleanSearchResultTitle,
  clearDedupResponseCache,
  extractQueryYearFilter,
  fetchWithDedupAndRetry,
  getInFlightRequestCount,
  normalizeBpsDateParam,
  rankSearchResults,
  scoreSearchResultStage1,
} from "../search-utils";

describe("Layer 1: search-utils (Hygiene, Year Extraction, Hybrid Ranker, Resilience)", () => {
  describe("cleanSearchResultTitle", () => {
    it("strips sticky infographic sequence & ISO date suffixes and rescues date", () => {
      const r1 = cleanSearchResultTitle(
        "Perkembangan Nilai Tukar Petani Provinsi Kalimantan Timur Oktober 2025(1)2025-11-03",
      );
      expect(r1.title).toBe(
        "Perkembangan Nilai Tukar Petani Provinsi Kalimantan Timur Oktober 2025",
      );
      expect(r1.date).toBe("2025-11-03");

      const r2 = cleanSearchResultTitle(
        "Perkembangan Nilai Tukar Petani Provinsi Kalimantan Timur Januari  2026(2)2026-02-02",
      );
      expect(r2.title).toBe(
        "Perkembangan Nilai Tukar Petani Provinsi Kalimantan Timur Januari 2026",
      );
      expect(r2.date).toBe("2026-02-02");
    });

    it("preserves legitimate years inside normal statistical titles", () => {
      expect(cleanSearchResultTitle("Statistik Indonesia 2026")).toEqual({
        title: "Statistik Indonesia 2026",
      });
      expect(cleanSearchResultTitle("Nilai Tukar Petani (NTP) (2018=100)")).toEqual({
        title: "Nilai Tukar Petani (NTP) (2018=100)",
      });
      expect(cleanSearchResultTitle("PDRB Kalimantan Timur 2020-2025")).toEqual({
        title: "PDRB Kalimantan Timur 2020-2025",
      });
    });

    it("preserves existingDate while still cleaning noisy title suffixes", () => {
      const r = cleanSearchResultTitle(
        "Perkembangan NTP Desember 2025(1)2026-01-05",
        "5 Januari 2026",
      );
      expect(r.title).toBe("Perkembangan NTP Desember 2025");
      expect(r.date).toBe("5 Januari 2026");
    });
  });

  describe("extractQueryYearFilter & normalizeBpsDateParam", () => {
    it("extracts single explicit year into year, fromDate, and toDate", () => {
      const f = extractQueryYearFilter("inflasi 2025");
      expect(f.cleanedQuery).toBe("inflasi");
      expect(f.year).toBe("2025");
      expect(f.fromDate).toBe("2025-01-01");
      expect(f.toDate).toBe("2025-12-31");
      expect(f.explicitYears).toEqual([2025]);
    });

    it("extracts year ranges with hyphen or Indonesian connectors", () => {
      const f1 = extractQueryYearFilter("pdrb kaltim 2020-2024");
      expect(f1.cleanedQuery).toBe("pdrb kaltim");
      expect(f1.year).toBeUndefined();
      expect(f1.fromDate).toBe("2020-01-01");
      expect(f1.toDate).toBe("2024-12-31");
      expect(f1.explicitYears).toEqual([2020, 2024]);

      const f2 = extractQueryYearFilter("kemiskinan 2021 sampai 2025");
      expect(f2.cleanedQuery).toBe("kemiskinan");
      expect(f2.fromDate).toBe("2021-01-01");
      expect(f2.toDate).toBe("2025-12-31");
    });

    it("does not treat methodological base years or classification editions as release filters", () => {
      const f1 = extractQueryYearFilter("PDRB seri 2010 kalimantan timur");
      expect(f1.explicitYears).toEqual([]);
      expect(f1.fromDate).toBeUndefined();

      const f2 = extractQueryYearFilter("NTP 2018=100 provinsi kaltim");
      expect(f2.explicitYears).toEqual([]);
      expect(f2.year).toBeUndefined();

      const f3 = extractQueryYearFilter("klasifikasi KBLI 2020 dan KBJI 2026");
      expect(f3.explicitYears).toEqual([]);
    });

    it("normalizes date params strictly to YYYY-MM-DD and rejects invalid strings", () => {
      expect(normalizeBpsDateParam("2025", "from")).toBe("2025-01-01");
      expect(normalizeBpsDateParam("2025", "to")).toBe("2025-12-31");
      expect(normalizeBpsDateParam("2025-06-15", "from")).toBe("2025-06-15");
      expect(normalizeBpsDateParam("invalid-date", "from")).toBeUndefined();
      expect(normalizeBpsDateParam("all", "to")).toBeUndefined();
    });
  });

  describe("rankSearchResults (Stage-1 Hybrid Ranker)", () => {
    it("promotes 2026 table over stale 1970-2017 table for general queries", () => {
      const items = [
        {
          id: "old",
          title: "Jumlah Penduduk Miskin, Persentase Penduduk Miskin dan Garis Kemiskinan, 1970-2017",
          date: "2018-01-05",
          domain: "0000",
        },
        {
          id: "new",
          title: "Garis Kemiskinan, Jumlah, dan Persentase Penduduk Miskin",
          date: "2026-02-05",
          domain: "0000",
        },
      ];
      const ranked = rankSearchResults(items, {
        query: "kemiskinan",
        requestedDomain: "0000",
        referenceYear: 2026,
      });
      expect(ranked[0].id).toBe("new");
    });

    it("respects explicit historical year queries without penalizing the requested year", () => {
      const items = [
        { id: "y2025", title: "Analisis Tingkat Kemiskinan 2025", date: "2025-11-01", domain: "0000" },
        { id: "y2010", title: "Analisis Tingkat Kemiskinan 2010", date: "2010-11-18", domain: "0000" },
      ];
      const ranked = rankSearchResults(items, {
        query: "kemiskinan 2010",
        requestedDomain: "0000",
        referenceYear: 2026,
      });
      expect(ranked[0].id).toBe("y2010");
    });

    it("enforces relevance gate so an irrelevant 2026 doc cannot beat a relevant 2022 doc", () => {
      const items = [
        { id: "noise2026", title: "Jumlah Menara Telekomunikasi BTS 2026", date: "2026-03-01", domain: "0000" },
        { id: "gini2022", title: "Gini Ratio Menurut Provinsi 2022", date: "2022-07-15", domain: "0000" },
      ];
      const ranked = rankSearchResults(items, {
        query: "ketimpangan pendapatan",
        requestedDomain: "0000",
        referenceYear: 2026,
      });
      expect(ranked[0].id).toBe("gini2022");
    });

    it("applies light national (0000) boost only when requestedDomain is 'all'", () => {
      const items = [
        { id: "kab", title: "Kemiskinan dan Garis Kemiskinan", date: "2026-02-01", domain: "3471" },
        { id: "nat", title: "Kemiskinan dan Garis Kemiskinan", date: "2026-02-01", domain: "0000" },
      ];
      const rankedAll = rankSearchResults(items, {
        query: "kemiskinan",
        requestedDomain: "all",
        referenceYear: 2026,
      });
      expect(rankedAll[0].id).toBe("nat");

      // When domain is explicitly scoped, preserve input order (no 0000 bias)
      const rankedScoped = rankSearchResults(items, {
        query: "kemiskinan",
        requestedDomain: "3471",
        referenceYear: 2026,
      });
      expect(rankedScoped[0].id).toBe("kab");
    });

    it("prioritizes latest year and latest month when the user omits a year", () => {
      const items = [
        {
          id: "jan2026",
          title: "Perkembangan Indeks Harga Konsumen Januari 2026 Provinsi Bali",
          date: "2026-02-02",
          domain: "5100",
        },
        {
          id: "nov2025",
          title: "Perkembangan Indeks Harga Konsumen November 2025 Provinsi Bali",
          date: "2025-12-01",
          domain: "5100",
        },
        {
          id: "nov2026",
          title: "Perkembangan Indeks Harga Konsumen November 2026 Provinsi Bali",
          date: "2026-12-01",
          domain: "5100",
        },
      ];

      const ranked = rankSearchResults(items, {
        query: "perkembangan indeks harga konsumen provinsi bali",
        requestedDomain: "5100",
        referenceYear: 2026,
      });
      expect(ranked.map((r) => r.id)).toEqual(["nov2026", "jan2026", "nov2025"]);
    });

    it("strongly favors 2026 data over older 2022/2023 editions when user omits year", () => {
      const items = [
        {
          id: "old2022",
          title: "Kemiskinan Provinsi Kalimantan Timur Tahun 2022",
          snippet: "Data penduduk miskin Kalimantan Timur 2022",
          date: "2022-07-15",
          domain: "6400",
        },
        {
          id: "new2026",
          title: "Profil Kemiskinan Kalimantan Timur 2026",
          snippet: "Rilis terbaru kemiskinan Kalimantan Timur",
          date: "2026-07-15",
          domain: "6400",
        },
      ];
      const ranked = rankSearchResults(items, {
        query: "kemiskinan kalimantan timur",
        requestedDomain: "6400",
        referenceYear: 2026,
      });
      expect(ranked[0].id).toBe("new2026");
    });

    it("uses title data year instead of release-date year for explicit year scoring", () => {
      const s = scoreSearchResultStage1(
        {
          title: "Indeks Pembangunan Manusia Kota Surabaya 2025",
          snippet: "Publikasi IPM Kota Surabaya tahun 2025",
          category: "Publikasi",
          date: "2026-06-30",
          domain: "3578",
        },
        {
          query: "Indeks Pembangunan Manusia Kota Surabaya 2026",
          requestedDomain: "3578",
          referenceYear: 2026,
        },
      );
      expect(s.detectedYear).toBe(2025);
      expect(s.recencyScore).toBeLessThan(0.5);
    });
  });

  describe("fetchWithDedupAndRetry (Zero TTL Cache + In-Flight Dedup + Transient Retry)", () => {
    it("deduplicates concurrent in-flight requests into 1 call, yet never caches sequential calls", async () => {
      let callCount = 0;
      const fetcher = vi.fn(async () => {
        callCount++;
        await new Promise((r) => setTimeout(r, 20));
        return { status: 200, data: `payload-${callCount}` };
      });

      // 3 concurrent calls share 1 in-flight fetch
      const [a, b, c] = await Promise.all([
        fetchWithDedupAndRetry("same-key", fetcher, { retryDelayMs: 5 }),
        fetchWithDedupAndRetry("same-key", fetcher, { retryDelayMs: 5 }),
        fetchWithDedupAndRetry("same-key", fetcher, { retryDelayMs: 5 }),
      ]);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(a.data).toBe("payload-1");
      expect(b.data).toBe("payload-1");
      expect(c.data).toBe("payload-1");
      expect(getInFlightRequestCount()).toBe(0);

      // Sequential call triggers a brand new real-time fetch (ZERO TTL cache!)
      const d = await fetchWithDedupAndRetry("same-key", fetcher, { retryDelayMs: 5 });
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(d.data).toBe("payload-2");
    });

    it("retries exactly once on transient 503 or network TypeError, and never retries on 404/400", async () => {
      let attempt503 = 0;
      const flaky503 = vi.fn(async () => {
        attempt503++;
        if (attempt503 === 1) return { status: 503, data: null };
        return { status: 200, data: "recovered" };
      });
      const r503 = await fetchWithDedupAndRetry("key-503", flaky503, {
        retries: 1,
        retryDelayMs: 5,
      });
      expect(flaky503).toHaveBeenCalledTimes(2);
      expect(r503.data).toBe("recovered");

      let attemptNet = 0;
      const flakyNet = vi.fn(async () => {
        attemptNet++;
        if (attemptNet === 1) throw new TypeError("fetch failed");
        return { status: 200, data: "net-ok" };
      });
      const rNet = await fetchWithDedupAndRetry("key-net", flakyNet, {
        retries: 1,
        retryDelayMs: 5,
      });
      expect(flakyNet).toHaveBeenCalledTimes(2);
      expect(rNet.data).toBe("net-ok");

      const hard404 = vi.fn(async () => ({ status: 404, data: null }));
      const r404 = await fetchWithDedupAndRetry("key-404", hard404, {
        retries: 1,
        retryDelayMs: 5,
      });
      expect(hard404).toHaveBeenCalledTimes(1);
      expect(r404.status).toBe(404);
    });

    it("cleans up in-flight registry on unrecoverable failure so subsequent calls run fresh", async () => {
      const failing = vi.fn(async () => {
        throw new Error("fatal parse error");
      });
      await expect(
        fetchWithDedupAndRetry("key-fail", failing, { retries: 1, retryDelayMs: 5 }),
      ).rejects.toThrow("fatal parse error");
      expect(getInFlightRequestCount()).toBe(0);

      const succeeding = vi.fn(async () => ({ status: 200, data: "fresh" }));
      const res = await fetchWithDedupAndRetry("key-fail", succeeding, { retryDelayMs: 5 });
      expect(res.data).toBe("fresh");
    });

    it("supports opt-in bounded TTL caching for successful non-null responses without caching errors", async () => {
      clearDedupResponseCache();
      let calls = 0;
      const okFetcher = vi.fn(async () => ({ status: 200, data: `hit-${++calls}` }));
      const r1 = await fetchWithDedupAndRetry("ttl-ok", okFetcher, { ttlMs: 1_000 });
      const r2 = await fetchWithDedupAndRetry("ttl-ok", okFetcher, { ttlMs: 1_000 });
      expect(r1.data).toBe("hit-1");
      expect(r2.data).toBe("hit-1");
      expect(okFetcher).toHaveBeenCalledTimes(1);

      const nullFetcher = vi.fn(async () => ({ status: 404, data: null }));
      await fetchWithDedupAndRetry("ttl-404", nullFetcher, { ttlMs: 1_000 });
      await fetchWithDedupAndRetry("ttl-404", nullFetcher, { ttlMs: 1_000 });
      expect(nullFetcher).toHaveBeenCalledTimes(2);
      clearDedupResponseCache();
    });
  });
});
