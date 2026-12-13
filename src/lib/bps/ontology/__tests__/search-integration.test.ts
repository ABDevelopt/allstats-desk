import { afterEach, describe, expect, it, vi } from "vitest";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";
import { globalSearchBps } from "../../scraper";
import { setRerankerScorerForTest } from "../../semantic-reranker";
import {
  listPressReleases,
  listPublications,
  searchBpsContent,
  searchRankedDynamicVars,
  searchStaticTables,
} from "../../webapi";

describe("Layer 3: Allstats Desk Search Engine & Deep Search Integration", () => {
  afterEach(() => {
    setRerankerScorerForTest(null);
    vi.restoreAllMocks();
  });

  it("cleans noisy infographic titles, rescues embedded ISO dates, and rewrites layman queries in globalSearchBps", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      if (q.includes("nilai tukar petani")) {
        return {
          ok: true,
          status: 200,
          text: async () => `
            <div class="card-result">
              <h5 class="fw-medium">Berita Lainnya Tentang Pertanian</h5>
              <p class="col-12">Artikel umum.</p>
              <a class="text-body-tertiary" href="https://kaltim.bps.go.id/id/news/2025/01/01/1/berita.html">Link</a>
            </div>
            <div class="card-result">
              <h5 class="fw-medium">Perkembangan Nilai Tukar Petani Provinsi Kalimantan Timur Januari  2026(1)2026-02-02</h5>
              <p class="col-12">Perkembangan indeks harga diterima dan dibayar petani.</p>
              <a class="text-body-tertiary" href="https://kaltim.bps.go.id/id/infographic?id=581">Link</a>
            </div>
          `,
        };
      }
      return { ok: true, status: 200, text: async () => "" };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const results = await globalSearchBps("daya beli petani kalimantan timur", "all", 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondUrl = new URL(String(fetchMock.mock.calls[1][0]));
    expect(secondUrl.searchParams.get("q")).toBe("nilai tukar petani kalimantan timur");
    expect(results).toHaveLength(2);
    expect(results[0].title).toBe(
      "Perkembangan Nilai Tukar Petani Provinsi Kalimantan Timur Januari 2026",
    );
    expect(results[0].date).toBe("2026-02-02");
  });

  it("rescues stale pre-2020 globalSearchBps results via sort=terbaru and ranks newest on top", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      const sort = url.searchParams.get("sort");
      if (sort === "terbaru") {
        return {
          ok: true,
          status: 200,
          text: async () => `
            <div class="card-result">
              <h5 class="fw-medium">Profil Kemiskinan Indonesia 2025</h5>
              <p class="col-12">Persentase penduduk miskin Indonesia tahun 2025.</p>
              <small class="text-muted">2025-07-15</small>
              <a class="text-body-tertiary" href="https://www.bps.go.id/id/pressrelease/2025/07/15/900/kemiskinan-2025.html">Link</a>
            </div>
          `,
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => `
          <div class="card-result">
            <h5 class="fw-medium">Analisis Tingkat Kemiskinan 2010</h5>
            <p class="col-12">Laporan kemiskinan tahun 2010.</p>
            <a class="text-body-tertiary" href="https://www.bps.go.id/id/publication/2010/11/18/100/kemiskinan-2010.html">Link</a>
          </div>
        `,
      };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const hits = await globalSearchBps("kemiskinan", "all", 1, "0000");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(hits[0].title).toContain("2025");
  });

  it("does not trigger extra requests in globalSearchBps for long-tail pass-through queries", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => "",
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const results = await globalSearchBps("produksi buah durian per kecamatan", "all", 1);
    expect(results).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("formats Deep Search from/to as strict YYYY-MM-DD and falls back gracefully when strict filter is empty", async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL) => {
      const urlStr = String(input);
      calledUrls.push(urlStr);
      const url = new URL(urlStr);
      if (url.searchParams.get("from") === "2025-01-01") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [
                {
                  id: "brs-25",
                  title: "Inflasi y-on-y November 2025 sebesar 2,72 persen",
                  domain: "0000",
                  released: "2025-12-01",
                },
              ],
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "OK", "data-availability": "list-not-available", data: "" }),
      };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const hits = await searchBpsContent("0000", "pressrelease", "inflasi 2025", {
      apiKey: createEphemeralTestCredential("bps"),
    });
    expect(hits).toHaveLength(1);
    const parsedUrl = new URL(calledUrls[0]);
    expect(parsedUrl.searchParams.get("keyword")).toBe("inflasi");
    expect(parsedUrl.searchParams.get("from")).toBe("2025-01-01");
    expect(parsedUrl.searchParams.get("to")).toBe("2025-12-31");
  });

  it("closes Deep Search regency publication gap (e.g. 6409 'dalam angka') via listPublications fallback", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/v1/searching/content/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "list-not-available",
            data: "",
          }),
        };
      }
      if (url.includes("/v1/api/list/model/publication/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 2 },
              [
                {
                  pub_id: "ppu-2026",
                  title: "Kabupaten Penajam Paser Utara Dalam Angka 2026",
                  rl_date: "2026-02-28",
                  pdf: "https://ppukab.bps.go.id/ppu-2026.pdf",
                },
              ],
            ],
          }),
        };
      }
      return { ok: false, status: 404, json: async () => null };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const hits = await searchBpsContent("6409", "publication", "dalam angka", {
      apiKey: createEphemeralTestCredential("bps"),
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].title).toBe("Kabupaten Penajam Paser Utara Dalam Angka 2026");
    expect(hits[0].domain).toBe("6409");
    expect(hits[0].domainName).toBe("Kabupaten Penajam Paser Utara");
    expect(hits[0].url).toContain("ppukab.bps.go.id");
  });

  it("expands and reranks searchBpsContent for layman inequality queries and boosts 0000 on domain=all", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      const kw = (url.searchParams.get("keyword") ?? "").toLowerCase();
      if (kw === "gini") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 2 },
              [
                {
                  id: "tbl-kab",
                  title: "Gini Ratio Menurut Daerah 2025",
                  subject: "Kemiskinan dan Ketimpangan",
                  domain: "3471",
                  released: "2025-08-01",
                },
                {
                  id: "tbl-nat",
                  title: "Gini Ratio Menurut Provinsi dan Daerah 2025",
                  subject: "Kemiskinan dan Ketimpangan",
                  domain: "0000",
                  released: "2025-08-01",
                },
              ],
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: "OK",
          "data-availability": "available",
          data: [
            { total: 1 },
            [
              {
                id: "tbl-noise",
                title: "Jumlah Desa Menurut Wilayah Administrasi",
                subject: "Geografi",
                domain: "0000",
              },
            ],
          ],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const hits = await searchBpsContent("all", "tablestatistic", "kesenjangan kaya miskin", {
      apiKey: createEphemeralTestCredential("bps"),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(hits[0].id).toBe("tbl-nat");
  });

  it("passes /year/{YYYY}/ on listPressReleases and integrates Stage-2 Transformer Reranker in searchRankedDynamicVars", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const decodedUrl = decodeURIComponent(String(input)).replace(/\+/g, " ");
      if (decodedUrl.includes("model/pressrelease") && decodedUrl.includes("/year/2025/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [
                {
                  brs_id: "brs-2025",
                  title: "Inflasi November 2025",
                  rl_date: "2025-12-01",
                },
              ],
            ],
          }),
        };
      }
      if (decodedUrl.includes("model/var")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 2 },
              [
                {
                  var_id: 101,
                  title: "Laju Indeks Implisit PDRB Menurut Lapangan Usaha",
                  sub_name: "PDRB",
                },
                {
                  var_id: 102,
                  title: "Laju Pertumbuhan PDRB Atas Dasar Harga Konstan Menurut Lapangan Usaha",
                  sub_name: "PDRB",
                },
              ],
            ],
          }),
        };
      }
      if (decodedUrl.includes("model/statictable") && decodedUrl.includes("tingkat penghunian kamar")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [
                {
                  table_id: "tpk-1",
                  title: "Tingkat Penghunian Kamar (TPK) Hotel Bintang Menurut Provinsi",
                  subj: "Pariwisata",
                },
              ],
            ],
          }),
        };
      }
      if (decodedUrl.includes("model/publication") && decodedUrl.includes("indeks pembangunan manusia")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [
                {
                  pub_id: "pub-ipm",
                  title: "Indeks Pembangunan Manusia 2025",
                  rl_date: "2025-12-01",
                },
              ],
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: "OK",
          "data-availability": "list-not-available",
          data: "",
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const runtimeTestKey = createEphemeralTestCredential("bps");
    const brs2025 = await listPressReleases("0000", "inflasi 2025", 1, runtimeTestKey);
    expect(brs2025).toHaveLength(1);
    expect(brs2025[0].title).toBe("Inflasi November 2025");

    const staticRes = await searchStaticTables("5100", "tingkat isian hotel", 1, runtimeTestKey);
    expect(staticRes.items[0].title).toContain("Tingkat Penghunian Kamar (TPK)");

    const pubRes = await listPublications("0000", "kualitas hidup masyarakat", 1, runtimeTestKey);
    expect(pubRes[0].title).toContain("Indeks Pembangunan Manusia");

    // Verify Stage-2 Cross-Encoder lifts Laju Pertumbuhan PDRB above Indeks Implisit PDRB
    setRerankerScorerForTest(async (_q, docs) =>
      docs.map((d) => (d.includes("Laju Pertumbuhan PDRB") ? 0.97 : 0.12)),
    );
    const dynRes = await searchRankedDynamicVars("6409", "pertumbuhan ekonomi lapangan usaha", 1, runtimeTestKey);
    expect(dynRes.items[0].var_id).toBe(102);
  });
});
