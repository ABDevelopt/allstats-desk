import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BpsDynamicData } from "../types";
import {
  buildWebApiUrl,
  dynamicDataToTableAndChart,
  getDynamicData,
  getPressReleaseDetail,
  getPublicationDetail,
  getStaticTableDetail,
  getStrategicIndicators,
  indicatorsToTable,
  listDynamicVars,
  listPressReleases,
  listPublications,
  normalizeWebApiDomain,
  parseBpsHtmlTable,
  searchBpsContent,
  searchStaticTables,
} from "../webapi";
import {
  buildBpsArticleUrl,
  buildBpsTableUrl,
  isGenericBpsUrl,
} from "../url";

describe("webapi", () => {
  const originalApiKey = process.env.BPS_API_KEY;

  beforeEach(() => {
    delete process.env.BPS_API_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalApiKey !== undefined) {
      process.env.BPS_API_KEY = originalApiKey;
    } else {
      delete process.env.BPS_API_KEY;
    }
  });

  it("buildWebApiUrl constructs paired path-segment URLs with + for spaces and trailing slash", () => {
    const url = buildWebApiUrl(
      "list",
      {
        model: "publication",
        domain: "6409",
        page: 1,
        keyword: "penduduk miskin",
      },
      "secret123"
    );

    expect(url).toBe(
      "https://webapi.bps.go.id/v1/api/list/model/publication/domain/6409/page/1/keyword/penduduk+miskin/key/secret123/"
    );
  });

  it("parseBpsHtmlTable parses rowspan and colspan multi-level headers and body rows", () => {
    const html = `
      <table>
        <thead>
          <tr>
            <th rowspan="2">Wilayah</th>
            <th colspan="2">Persentase Penduduk Miskin (%)</th>
          </tr>
          <tr>
            <th>2024</th>
            <th>2025</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Kalimantan Timur</td>
            <td>5,78</td>
            <td>5,52</td>
          </tr>
          <tr>
            <td>Penajam Paser Utara</td>
            <td>6.89</td>
            <td>-</td>
          </tr>
        </tbody>
      </table>
    `;

    const parsed = parseBpsHtmlTable(html);
    expect(parsed.headers).toEqual([
      "Wilayah",
      "Persentase Penduduk Miskin (%) - 2024",
      "Persentase Penduduk Miskin (%) - 2025",
    ]);
    expect(parsed.rows).toEqual([
      {
        Wilayah: "Kalimantan Timur",
        "Persentase Penduduk Miskin (%) - 2024": 5.78,
        "Persentase Penduduk Miskin (%) - 2025": 5.52,
      },
      {
        Wilayah: "Penajam Paser Utara",
        "Persentase Penduduk Miskin (%) - 2024": 6.89,
        "Persentase Penduduk Miskin (%) - 2025": null,
      },
    ]);
  });

  it("parseBpsHtmlTable handles body rowspan and tables without thead", () => {
    const html = `
      <table>
        <tr>
          <th>Provinsi</th>
          <th>Tahun</th>
          <th>Populasi</th>
        </tr>
        <tr>
          <td rowspan="2">Jawa Barat</td>
          <td>2024</td>
          <td>50.000.000</td>
        </tr>
        <tr>
          <td>2025</td>
          <td>50.500.000</td>
        </tr>
      </table>
    `;

    const parsed = parseBpsHtmlTable(html);
    expect(parsed.headers).toEqual(["Provinsi", "Tahun", "Populasi"]);
    expect(parsed.rows).toEqual([
      { Provinsi: "Jawa Barat", Tahun: 2024, Populasi: 50000000 },
      { Provinsi: "Jawa Barat", Tahun: 2025, Populasi: 50500000 },
    ]);
  });

  it("dynamicDataToTableAndChart decodes composite keys into table and time-series chart", () => {
    const dynamic: BpsDynamicData = {
      varId: 361,
      title: "Tingkat Pengangguran Terbuka",
      domain: "6400",
      unit: "Persen",
      vervar: [
        { val: 6400, label: "Kalimantan Timur" },
        { val: 6409, label: "Penajam Paser Utara" },
      ],
      turvar: [{ val: 0, label: "Tidak ada" }],
      tahun: [
        { val: 124, label: "2024" },
        { val: 125, label: "2025" },
      ],
      turtahun: [{ val: 0, label: "Tahun" }],
      datacontent: {
        "640036101240": 5.14,
        "640036101250": 4.92,
        "640936101240": 4.3,
        "640936101250": 4.1,
      },
    };

    const { table, chart } = dynamicDataToTableAndChart(dynamic);

    expect(table.source).toBe("dynamic");
    expect(table.headers).toEqual(["Wilayah / Kategori", "2024", "2025"]);
    expect(table.rows).toEqual([
      ["Kalimantan Timur", 5.14, 4.92],
      ["Penajam Paser Utara", 4.3, 4.1],
    ]);

    expect(chart).toBeDefined();
    expect(chart?.chartType).toBe("line");
    expect(chart?.xAxisKey).toBe("period");
    expect(chart?.seriesKeys).toHaveLength(2);
    expect(chart?.data).toEqual([
      { period: "2024", s_6400: 5.14, s_6409: 4.3 },
      { period: "2025", s_6400: 4.92, s_6409: 4.1 },
    ]);
  });

  it("returns empty/null gracefully when BPS_API_KEY is absent", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    expect(await searchStaticTables("0000", "inflasi")).toEqual({ items: [], total: 0 });
    expect(await getStaticTableDetail("0000", "1")).toBeNull();
    expect(await listDynamicVars("0000", "kemiskinan")).toEqual({ items: [], total: 0 });
    expect(await getDynamicData("0000", 1)).toBeNull();
    expect(await listPublications("0000", "inflasi")).toEqual([]);
    expect(await getPublicationDetail("0000", "1")).toBeNull();
    expect(await listPressReleases("0000", "inflasi")).toEqual([]);
    expect(await getPressReleaseDetail("0000", "1")).toBeNull();
    expect(await getStrategicIndicators("0000")).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("fetches static tables, detail, dynamic vars, dynamic data, publications, BRS, and indicators", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/model/statictable/") && url.includes("/list/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [{ table_id: "148", title: "Persentase Penduduk Miskin", subj: "Kemiskinan", updt_date: "2026-07-15" }],
            ],
          }),
        };
      }
      if (url.includes("/model/statictable/") && url.includes("/view/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: {
              table_id: "148",
              title: "Persentase Penduduk Miskin",
              subj: "Kemiskinan",
              updt_date: "2026-07-15",
              excel: "https://webapi.bps.go.id/excel/148.xls",
              table: "<table><thead><tr><th>Wilayah</th><th>2025</th></tr></thead><tbody><tr><td>Indonesia</td><td>8.57</td></tr></tbody></table>",
            },
          }),
        };
      }
      if (url.includes("/model/var/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [{ var_id: 23, title: "Jumlah Penduduk", unit: "Jiwa", sub_name: "Kependudukan" }],
            ],
          }),
        };
      }
      if (url.includes("/model/data/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            var: [{ val: 23, label: "Jumlah Penduduk", unit: "Jiwa" }],
            vervar: [{ val: 1, label: "Indonesia" }],
            turvar: [{ val: 0, label: "Tidak ada" }],
            tahun: [{ val: 125, label: "2025" }],
            turtahun: [{ val: 0, label: "Tahun" }],
            datacontent: { "12301250": 281600000 },
          }),
        };
      }
      if (url.includes("/model/publication/") && url.includes("/list/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [{ total: 1 }, [{ pub_id: "pub-1", title: "Statistik Indonesia 2026", rl_date: "2026-02-28" }]],
          }),
        };
      }
      if (url.includes("/model/publication/") && url.includes("/view/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: {
              pub_id: "pub-1",
              title: "Statistik Indonesia 2026",
              abstract: "Ringkasan statistik tahunan.",
              pdf: "https://www.bps.go.id/pub.pdf",
            },
          }),
        };
      }
      if (url.includes("/model/pressrelease/") && url.includes("/list/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [{ total: 1 }, [{ brs_id: "brs-1", title: "Inflasi November 2026", rl_date: "2026-12-01" }]],
          }),
        };
      }
      if (url.includes("/model/pressrelease/") && url.includes("/view/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: {
              brs_id: "brs-1",
              title: "Inflasi November 2026",
              pdf: "https://www.bps.go.id/brs.pdf",
              slide: "https://www.bps.go.id/brs-slide.pdf",
            },
          }),
        };
      }
      if (url.includes("/model/indicators/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 2 },
              [
                {
                  indicator_id: "ind-1",
                  title: "Inflasi Year on Year, November 2026",
                  value: "3,01",
                  unit: "Persen",
                  periode: "November 2026",
                  var: 2263,
                  hash_id: "MjI2MyMy",
                },
                {
                  indicator_id: "ind-2",
                  title: "Indikator Tanpa Hash",
                  value: "2,65",
                  unit: "%",
                  period: "Nov 2026",
                },
              ],
            ],
          }),
        };
      }
      return { ok: false };
    });

    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const staticList = await searchStaticTables("0000", "miskin", 1, "k1");
    expect(staticList.total).toBe(1);
    expect(staticList.items[0].table_id).toBe("148");

    const staticDetail = await getStaticTableDetail("0000", "148", "k1");
    expect(staticDetail?.headers).toEqual(["Wilayah", "2025"]);
    expect(staticDetail?.rows).toEqual([["Indonesia", 8.57]]);
    expect(staticDetail?.officialUrl).toBe(
      "https://www.bps.go.id/id/statistics-table/1/MTQ4IzE=/persentase-penduduk-miskin.html"
    );
    expect(staticDetail?.apiEndpoint).toContain("/model/statictable/lang/ind/id/148/");

    const vars = await listDynamicVars("0000", "penduduk", 1, "k1");
    expect(vars.items[0].var_id).toBe(23);

    const dyn = await getDynamicData("0000", 23, "125", "k1");
    expect(dyn?.table?.rows).toEqual([["Indonesia", 281600000]]);
    expect(dyn?.table?.officialUrl).toBe(
      "https://www.bps.go.id/id/statistics-table/2/MjMjMg==/jumlah-penduduk.html"
    );
    expect(dyn?.table?.apiEndpoint).toContain("/list/model/data/domain/0000/var/23/");

    const pubs = await listPublications("0000", "statistik", 1, "k1");
    expect(pubs[0].pub_id).toBe("pub-1");
    expect(pubs[0].officialUrl).toBe(
      "https://www.bps.go.id/id/publication/2026/02/28/pub-1/statistik-indonesia-2026.html"
    );

    const pubDetail = await getPublicationDetail("0000", "pub-1", "k1");
    expect(pubDetail?.pdf).toBe("https://www.bps.go.id/pub.pdf");
    expect(pubDetail?.officialUrl).toBe("https://www.bps.go.id/pub.pdf");

    const brs = await listPressReleases("0000", "inflasi", 1, "k1");
    expect(brs[0].brs_id).toBe("brs-1");
    expect(brs[0].officialUrl).toBe(
      "https://www.bps.go.id/id/pressrelease/2026/12/01/brs-1/inflasi-november-2026.html"
    );

    const brsDetail = await getPressReleaseDetail("0000", "brs-1", "k1");
    expect(brsDetail?.slide).toBe("https://www.bps.go.id/brs-slide.pdf");

    const indicators = await getStrategicIndicators("0000", "k1");
    expect(indicators[0].value).toBe(3.01);
    expect(indicators[0].period).toBe("November 2026");
    expect(indicators[0].officialUrl).toBe(
      "https://www.bps.go.id/id/statistics-table/2/MjI2MyMy/inflasi-year-on-year-november-2026.html"
    );
    expect(indicators[1].value).toBe(2.65);
    expect(indicators[1].officialUrl).toBeUndefined();

    const indTable = indicatorsToTable(indicators, "0000", "Indonesia");
    expect(indTable?.headers).toEqual(["Indikator", "Nilai", "Satuan", "Periode", "Keterangan"]);
    expect(indTable?.rows).toHaveLength(2);
    expect(indTable?.apiEndpoint).toContain("/list/model/indicators/domain/0000/");
  });

  it("buildBpsTableUrl, buildBpsArticleUrl, and isGenericBpsUrl enforce specific content URLs", () => {
    expect(
      buildBpsTableUrl({
        id: "1494",
        title: "Jumlah Penduduk Miskin",
        tablesource: "1",
        domain: "6400",
      })
    ).toBe("https://kaltim.bps.go.id/id/statistics-table/1/MTQ5NCMx/jumlah-penduduk-miskin.html");

    expect(
      buildBpsArticleUrl("publication", {
        id: "pub-99",
        title: "Kalimantan Timur Dalam Angka 2026",
        releaseDate: "2026-02-28",
        domain: "6400",
      })
    ).toBe(
      "https://kaltim.bps.go.id/id/publication/2026/02/28/pub-99/kalimantan-timur-dalam-angka-2026.html"
    );

    expect(isGenericBpsUrl("https://www.bps.go.id")).toBe(true);
    expect(isGenericBpsUrl("https://www.bps.go.id/id/statistics-table")).toBe(true);
    expect(isGenericBpsUrl("https://www.bps.go.id/id/statistics-table?keyword=miskin")).toBe(true);
    expect(isGenericBpsUrl("https://www.bps.go.id/id/query-builder")).toBe(true);
    expect(
      isGenericBpsUrl("https://www.bps.go.id/id/statistics-table/1/MTQ5NCMx/kemiskinan.html")
    ).toBe(false);
    expect(normalizeWebApiDomain("all")).toBe("0000");
    expect(normalizeWebApiDomain("6409")).toBe("6409");
  });

  it("searchBpsContent queries all domains cleanly when domain is 'all'", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "OK",
        "data-availability": "available",
        data: [
          { total: 1 },
          [
            {
              id: "123",
              domain: "6409",
              title: "Kemiskinan PPU",
              url: "https://ppukab.bps.go.id/id/statistics-table/1/MTIzIzE=/kemiskinan-ppu.html",
            },
          ],
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const hits = await searchBpsContent("all", "tablestatistic", "kemiskinan", { apiKey: "k1" });
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      "https://webapi.bps.go.id/v1/searching/content/model/tablestatistic/key/k1/"
    );
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("/domain/all/");
    expect(hits[0].domain).toBe("6409");
    expect(hits[0].domainName).toBe("Kabupaten Penajam Paser Utara");
  });
});
