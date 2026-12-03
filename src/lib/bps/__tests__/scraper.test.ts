import { afterEach, describe, expect, it, vi } from "vitest";
import {
  globalSearchBps,
  parseRscComponentJson,
  parseSearchHtml,
  scrapePressReleases,
  scrapePublications,
  scrapeReleaseCalendar,
  scrapeStatisticsTables,
} from "../scraper";

describe("scraper", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parseSearchHtml extracts div.card-result items accurately", () => {
    const html = `
      <div class="container">
        <div class="card-result mb-3">
          <span class="badge">Publikasi</span>
          <h5 class="fw-medium">Statistik Indonesia 2026</h5>
          <p class="col-12">Publikasi tahunan komprehensif mengenai indikator sosial ekonomi.</p>
          <small class="text-muted">28 Februari 2026</small>
          <a class="text-body-tertiary" href="https://www.bps.go.id/id/publication/2026/02/28/abc123/statistik-indonesia-2026.html">Baca selengkapnya</a>
        </div>
        <div class="card-result mb-3">
          <h5 class="fw-medium">Inflasi November 2026</h5>
          <p class="col-12">Perkembangan indeks harga konsumen bulan November 2026.</p>
          <a class="text-body-tertiary" href="/id/pressrelease/2026/12/01/171626/inflasi-november-2026.html">Detail</a>
        </div>
      </div>
    `;

    const results = parseSearchHtml(html);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      id: "abc123",
      title: "Statistik Indonesia 2026",
      category: "Publikasi",
      snippet: "Publikasi tahunan komprehensif mengenai indikator sosial ekonomi.",
      date: "28 Februari 2026",
      url: "https://www.bps.go.id/id/publication/2026/02/28/abc123/statistik-indonesia-2026.html",
      source: "scraper",
    });
    expect(results[1]).toMatchObject({
      id: "171626",
      title: "Inflasi November 2026",
      category: "BRS",
      url: "https://www.bps.go.id/id/pressrelease/2026/12/01/171626/inflasi-november-2026.html",
      source: "scraper",
    });
  });

  it("parseRscComponentJson parses 1:{...} and resolves $2 text references like 2:T...", () => {
    const rsc = [
      '0:["$@1",["build",null]]',
      '2:T25,Abstrak lengkap publikasi BPS 2026.',
      '1:{"status":"OK","data":[{"total":1},[{"pub_id":"p1","title":"Indikator Ekonomi","abstract":"$2","note":"$undefined"}]]}',
    ].join("\n");

    const parsed = parseRscComponentJson<{
      status: string;
      data: [unknown, Array<{ pub_id: string; title: string; abstract: string; note?: string }>];
    }>(rsc);

    expect(parsed).not.toBeNull();
    expect(parsed?.status).toBe("OK");
    expect(parsed?.data[1][0].abstract).toBe("Abstrak lengkap publikasi BPS 2026.");
    expect("note" in parsed!.data[1][0]).toBe(false);
  });

  it("parseRscComponentJson parses 1:[...] array payloads and synthetic T439 refs", () => {
    const rsc = [
      '1:[{"id":"10","title":"Inflasi","desc":"$2"}]',
      "2:T439,Rilis bulanan indeks harga konsumen nasional",
    ].join("\n");

    const parsed = parseRscComponentJson<Array<{ id: string; title: string; desc: string }>>(rsc);
    expect(parsed).toEqual([
      {
        id: "10",
        title: "Inflasi",
        desc: "Rilis bulanan indeks harga konsumen nasional",
      },
    ]);
  });

  it("globalSearchBps defaults to mfd=all and infers per-hit subdomain from URLs", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => `
        <div class="card-result">
          <h5 class="fw-medium">Ekspor Impor 2026</h5>
          <p class="col-12">Neraca perdagangan Indonesia.</p>
          <a class="text-body-tertiary" href="https://www.bps.go.id/id/pressrelease/2026/12/01/999/ekspor.html">Link</a>
        </div>
        <div class="card-result">
          <h5 class="fw-medium">PPU Dalam Angka 2026</h5>
          <p class="col-12">Publikasi Kabupaten Penajam Paser Utara.</p>
          <a class="text-body-tertiary" href="https://ppukab.bps.go.id/id/publication/2026/02/28/p99/ppu.html">Link</a>
        </div>
      `,
    });
    vi.stubGlobal("fetch", fetchMock);

    const hits = await globalSearchBps("ekspor impor", "pressrelease", 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      "https://searchengine.web.bps.go.id/search"
    );
    expect(String(fetchMock.mock.calls[0][0])).toContain("mfd=all");
    expect(String(fetchMock.mock.calls[0][0])).toContain("content=pressrelease");
    expect(hits).toHaveLength(2);
    expect(hits[0].title).toBe("Ekspor Impor 2026");
    expect(hits[0].domain).toBe("0000");
    expect(hits[1].domain).toBe("6409");
    expect(hits[1].domainName).toBe("Kabupaten Penajam Paser Utara");
  });

  it("scrapeStatisticsTables, scrapePublications, scrapePressReleases, and scrapeReleaseCalendar parse RSC responses", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/id/statistics-table")) {
        return {
          ok: true,
          text: async () =>
            '1:{"data":[{"total":1},[{"id":"tbl-1","title":"Jumlah Penduduk Miskin","oldest_period":2020,"latest_period":2026,"subject":"Kemiskinan","last_update":"2026-07-15"}]]}',
        };
      }
      if (url.includes("/id/publication")) {
        return {
          ok: true,
          text: async () =>
            '1:{"data":[{"total":1},[{"pub_id":"pub-10","title":"Statistik Ekspor 2026","rl_date":"2026-08-01","pdf":"https://www.bps.go.id/ekspor.pdf"}]]}',
        };
      }
      if (url.includes("/id/pressrelease")) {
        return {
          ok: true,
          text: async () =>
            '1:{"data":[{"total":1},[{"brs_id":"brs-10","title":"BRS Inflasi 2026","rl_date":"2026-12-01","pdf":"https://www.bps.go.id/brs.pdf"}]]}',
        };
      }
      if (url.includes("/id/arc")) {
        return {
          ok: true,
          text: async () =>
            '1:[{"id":"arc-1","title":"Inflasi Desember 2026","type":"BRS","date":"2027-01-02","url":"/id/arc","status":"Scheduled"}]',
        };
      }
      return { ok: false };
    });

    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const tables = await scrapeStatisticsTables("miskin", 519);
    expect(tables).toEqual([
      {
        id: "tbl-1",
        title: "Jumlah Penduduk Miskin",
        oldest_period: 2020,
        latest_period: 2026,
        subject: "Kemiskinan",
        last_update: "2026-07-15",
        url: "https://www.bps.go.id/id/statistics-table/1/dGJsLTEjMQ==/jumlah-penduduk-miskin.html",
      },
    ]);

    const pubs = await scrapePublications("ekspor");
    expect(pubs[0]).toMatchObject({
      pub_id: "pub-10",
      title: "Statistik Ekspor 2026",
      pdf: "https://www.bps.go.id/ekspor.pdf",
    });

    const brs = await scrapePressReleases("inflasi");
    expect(brs[0]).toMatchObject({
      brs_id: "brs-10",
      title: "BRS Inflasi 2026",
    });

    const arc = await scrapeReleaseCalendar("2026");
    expect(arc[0]).toMatchObject({
      id: "arc-1",
      title: "Inflasi Desember 2026",
      type: "BRS",
      url: "https://www.bps.go.id/id/arc",
      status: "Scheduled",
    });
  });

  it("falls back to globalSearchBps when RSC endpoints fail", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("www.bps.go.id")) {
        return { ok: false };
      }
      return {
        ok: true,
        text: async () => `
          <div class="card-result">
            <h5 class="fw-medium">Publikasi Fallback Inflasi</h5>
            <p class="col-12">Snippet fallback</p>
            <a class="text-body-tertiary" href="https://www.bps.go.id/id/publication/2026/05/01/f1/pub.html">Link</a>
          </div>
        `,
      };
    });

    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const pubs = await scrapePublications("inflasi");
    expect(pubs).toHaveLength(1);
    expect(pubs[0].title).toBe("Publikasi Fallback Inflasi");
    expect(pubs[0].pub_id).toBe("f1");

    const tables = await scrapeStatisticsTables("inflasi");
    expect(tables).toHaveLength(1);
    expect(tables[0].url).toBe(
      "https://www.bps.go.id/id/publication/2026/05/01/f1/pub.html"
    );
  });
});
