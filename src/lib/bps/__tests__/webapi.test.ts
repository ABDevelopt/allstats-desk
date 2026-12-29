import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";
import type { BpsDynamicData } from "../types";
import {
  BPS_TOPIC_SYNONYMS,
  buildWebApiUrl,
  dynamicDataToTableAndChart,
  getDynamicData,
  getDynamicDimensions,
  getCsaTableDetail,
  getPressReleaseDetail,
  getPublicationDetail,
  getStaticTableDetail,
  getStrategicIndicators,
  indicatorsToTable,
  listCsaTables,
  listDynamicVars,
  listPressReleases,
  listPublications,
  normalizeBpsCoverUrl,
  normalizeWebApiDomain,
  parseBpsHtmlTable,
  parseBpsHtmlTables,
  scoreDynamicVarRelevance,
  searchBpsContent,
  searchRankedDynamicVars,
  searchStaticTables,
} from "../webapi";
import {
  pressReleaseToResource,
  publicationToResource,
  searchHitToResource,
} from "../../agent/tools";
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
    const sampleKey = createEphemeralTestCredential("bps");
    const url = buildWebApiUrl(
      "list",
      {
        model: "publication",
        domain: "6409",
        page: 1,
        keyword: "penduduk miskin",
      },
      sampleKey
    );

    expect(url).toBe(
      `https://webapi.bps.go.id/v1/api/list/model/publication/domain/6409/page/1/keyword/penduduk+miskin/key/${sampleKey}/`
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

  it("parseBpsHtmlTable cleans Excel-exported BPS static tables with title banner, multi-row td headers, and footer notes", () => {
    const html = `
      <table>
        <tbody>
          <tr><td colspan="4">Inflasi Kota Surabaya Tahun 2021</td></tr>
          <tr>
            <td rowspan="3">Bulan</td>
            <td colspan="3">2021</td>
          </tr>
          <tr>
            <td rowspan="2">Bulanan</td>
            <td rowspan="2">Kumulatif</td>
            <td rowspan="2">YoY</td>
          </tr>
          <tr></tr>
          <tr><td>Januari</td><td>0,37</td><td>0,37</td><td>1,18</td></tr>
          <tr><td>Februari</td><td>0,29</td><td>0,66</td><td>1,15</td></tr>
          <tr><td>Maret</td><td>0,09</td><td>0,74</td><td>1,23</td></tr>
          <tr><td colspan="4">Sumber: Badan Pusat Statistik Kota Surabaya</td></tr>
        </tbody>
      </table>
    `;

    const parsed = parseBpsHtmlTable(html);
    expect(parsed.headers).toEqual([
      "Bulan",
      "2021 - Bulanan",
      "2021 - Kumulatif",
      "2021 - YoY",
    ]);
    expect(parsed.rows).toEqual([
      { Bulan: "Januari", "2021 - Bulanan": 0.37, "2021 - Kumulatif": 0.37, "2021 - YoY": 1.18 },
      { Bulan: "Februari", "2021 - Bulanan": 0.29, "2021 - Kumulatif": 0.66, "2021 - YoY": 1.15 },
      { Bulan: "Maret", "2021 - Bulanan": 0.09, "2021 - Kumulatif": 0.74, "2021 - YoY": 1.23 },
    ]);
  });

  it("parseBpsHtmlTable strips column-index rows (1)(2)(3), phantom empty columns, and unmerged repeated td headers", () => {
    const html = `
      <table>
        <tbody>
          <tr><td></td><td></td><td></td><td></td><td></td></tr>
          <tr><td>Inflasi Kota Surabaya</td><td>Inflasi Kota Surabaya</td><td>Inflasi Kota Surabaya</td><td>Inflasi Kota Surabaya</td><td></td></tr>
          <tr><td>Bulan</td><td>2021</td><td>2021</td><td>2021</td><td></td></tr>
          <tr><td>Bulan</td><td>Bulanan</td><td>Kumulatif</td><td>YoY</td><td></td></tr>
          <tr><td>Bulan</td><td>Bulanan</td><td>Kumulatif</td><td>YoY</td><td></td></tr>
          <tr><td>(1)</td><td>(2)</td><td>(3)</td><td>(4)</td><td></td></tr>
          <tr><td>April</td><td>0.09</td><td>0.84</td><td>1.49</td><td></td></tr>
          <tr><td>Mei</td><td>0.27</td><td>1.03</td><td>1.61</td><td></td></tr>
          <tr><td colspan="4">Catatan: * Angka sementara</td><td></td></tr>
        </tbody>
      </table>
    `;

    const parsed = parseBpsHtmlTable(html);
    expect(parsed.headers).toEqual([
      "Bulan",
      "2021 - Bulanan",
      "2021 - Kumulatif",
      "2021 - YoY",
    ]);
    expect(parsed.rows).toEqual([
      { Bulan: "April", "2021 - Bulanan": 0.09, "2021 - Kumulatif": 0.84, "2021 - YoY": 1.49 },
      { Bulan: "Mei", "2021 - Bulanan": 0.27, "2021 - Kumulatif": 1.03, "2021 - YoY": 1.61 },
    ]);
    expect(parsed.notes).toBe("Catatan: * Angka sementara");
  });

  it("parseBpsHtmlTable deduplicates bilingual ID/EN headers and supports dual-stub No | Wilayah with section dividers", () => {
    const html = `
      <table>
        <tbody>
          <tr><td colspan="4">Penduduk Menurut Provinsi dan Jenis Kelamin</td></tr>
          <tr>
            <td rowspan="2">No</td>
            <td>Provinsi</td>
            <td colspan="2">Jenis Kelamin / Sex</td>
          </tr>
          <tr>
            <td>Province</td>
            <td>Laki-Laki / Male</td>
            <td>Perempuan / Female</td>
          </tr>
          <tr><td colspan="4">A. Pulau Sumatera</td></tr>
          <tr><td>1</td><td>Aceh</td><td>2.650.000</td><td>2.640.000</td></tr>
          <tr><td>2</td><td>Sumatera Utara</td><td>7.500.000</td><td>7.480.000</td></tr>
          <tr><td colspan="4">Sumber: BPS RI</td></tr>
        </tbody>
      </table>
    `;

    const parsed = parseBpsHtmlTable(html);
    expect(parsed.headers).toEqual([
      "No",
      "Provinsi",
      "Jenis Kelamin - Laki-Laki",
      "Jenis Kelamin - Perempuan",
    ]);
    expect(parsed.rows).toEqual([
      {
        No: null,
        Provinsi: "A. Pulau Sumatera",
        "Jenis Kelamin - Laki-Laki": null,
        "Jenis Kelamin - Perempuan": null,
      },
      {
        No: 1,
        Provinsi: "Aceh",
        "Jenis Kelamin - Laki-Laki": 2650000,
        "Jenis Kelamin - Perempuan": 2640000,
      },
      {
        No: 2,
        Provinsi: "Sumatera Utara",
        "Jenis Kelamin - Laki-Laki": 7500000,
        "Jenis Kelamin - Perempuan": 7480000,
      },
    ]);
    expect(parsed.notes).toBe("Sumber: BPS RI");
  });

  it("parseBpsHtmlTables & parseBpsHtmlTable merge stacked multi-period tables side-by-side and stitch repeated page headers", () => {
    const stackedHtml = `
      <table>
        <tbody>
          <tr><td colspan="3">Inflasi Kota Surabaya Tahun 2021</td></tr>
          <tr><td rowspan="2">Bulan</td><td colspan="2">2021</td></tr>
          <tr><td>Bulanan</td><td>YoY</td></tr>
          <tr><td>Januari</td><td>0,37</td><td>1,18</td></tr>
          <tr><td>Februari</td><td>0,29</td><td>1,15</td></tr>
          <tr><td colspan="3"></td></tr>
          <tr><td colspan="3">Inflasi Kota Surabaya Tahun 2022</td></tr>
          <tr><td rowspan="2">Bulan</td><td colspan="2">2022</td></tr>
          <tr><td>Bulanan</td><td>YoY</td></tr>
          <tr><td>Januari</td><td>0,56</td><td>2,18</td></tr>
          <tr><td>Februari</td><td>0,12</td><td>2,06</td></tr>
        </tbody>
      </table>
    `;

    const blocks = parseBpsHtmlTables(stackedHtml);
    expect(blocks).toHaveLength(2);

    const merged = parseBpsHtmlTable(stackedHtml);
    expect(merged.headers).toEqual([
      "Bulan",
      "2021 - Bulanan",
      "2021 - YoY",
      "2022 - Bulanan",
      "2022 - YoY",
    ]);
    expect(merged.rows).toEqual([
      {
        Bulan: "Januari",
        "2021 - Bulanan": 0.37,
        "2021 - YoY": 1.18,
        "2022 - Bulanan": 0.56,
        "2022 - YoY": 2.18,
      },
      {
        Bulan: "Februari",
        "2021 - Bulanan": 0.29,
        "2021 - YoY": 1.15,
        "2022 - Bulanan": 0.12,
        "2022 - YoY": 2.06,
      },
    ]);

    const continuedHtml = `
      <table>
        <tbody>
          <tr><td>Provinsi</td><td>2024</td><td>2025</td></tr>
          <tr><td>Aceh</td><td>5,12</td><td>4,98</td></tr>
          <tr><td>Sumatera Utara</td><td>4,80</td><td>4,65</td></tr>
          <tr><td></td><td></td><td></td></tr>
          <tr><td>Provinsi</td><td>2024</td><td>2025</td></tr>
          <tr><td>DKI Jakarta</td><td>4,10</td><td>3,95</td></tr>
          <tr><td>Jawa Timur</td><td>3,90</td><td>3,80</td></tr>
        </tbody>
      </table>
    `;
    const stitched = parseBpsHtmlTable(continuedHtml);
    expect(stitched.headers).toEqual(["Provinsi", "2024", "2025"]);
    expect(stitched.rows).toEqual([
      { Provinsi: "Aceh", "2024": 5.12, "2025": 4.98 },
      { Provinsi: "Sumatera Utara", "2024": 4.8, "2025": 4.65 },
      { Provinsi: "DKI Jakarta", "2024": 4.1, "2025": 3.95 },
      { Provinsi: "Jawa Timur", "2024": 3.9, "2025": 3.8 },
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

    const testApiKey = createEphemeralTestCredential("bps");
    const staticList = await searchStaticTables("0000", "miskin", 1, testApiKey);
    expect(staticList.total).toBe(1);
    expect(staticList.items[0].table_id).toBe("148");

    const staticDetail = await getStaticTableDetail("0000", "148", testApiKey);
    expect(staticDetail?.headers).toEqual(["Wilayah", "2025"]);
    expect(staticDetail?.rows).toEqual([["Indonesia", 8.57]]);
    expect(staticDetail?.officialUrl).toBe(
      "https://www.bps.go.id/id/statistics-table/1/MTQ4IzE=/persentase-penduduk-miskin.html"
    );
    expect(staticDetail?.apiEndpoint).toContain("/model/statictable/lang/ind/id/148/");

    const vars = await listDynamicVars("0000", "penduduk", 1, testApiKey);
    expect(vars.items[0].var_id).toBe(23);

    const dyn = await getDynamicData("0000", 23, "125", testApiKey);
    expect(dyn?.table?.rows).toEqual([["Indonesia", 281600000]]);
    expect(dyn?.table?.officialUrl).toBe(
      "https://www.bps.go.id/id/statistics-table/2/MjMjMg==/jumlah-penduduk.html"
    );
    expect(dyn?.table?.apiEndpoint).toContain("/list/model/data/domain/0000/var/23/");

    const pubs = await listPublications("0000", "statistik", 1, testApiKey);
    expect(pubs[0].pub_id).toBe("pub-1");
    expect(pubs[0].officialUrl).toBe(
      "https://www.bps.go.id/id/publication/2026/02/28/pub-1/statistik-indonesia-2026.html"
    );

    const pubDetail = await getPublicationDetail("0000", "pub-1", testApiKey);
    expect(pubDetail?.pdf).toBe("https://www.bps.go.id/pub.pdf");
    expect(pubDetail?.officialUrl).toBe("https://www.bps.go.id/pub.pdf");

    const brs = await listPressReleases("0000", "inflasi", 1, testApiKey);
    expect(brs[0].brs_id).toBe("brs-1");
    expect(brs[0].officialUrl).toBe(
      "https://www.bps.go.id/id/pressrelease/2026/12/01/brs-1/inflasi-november-2026.html"
    );

    const brsDetail = await getPressReleaseDetail("0000", "brs-1", testApiKey);
    expect(brsDetail?.slide).toBe("https://www.bps.go.id/brs-slide.pdf");

    const indicators = await getStrategicIndicators("0000", testApiKey);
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
    expect(indTable?.notes).not.toContain("Web API BPS");
    expect(indTable?.rows.flat().join(" ")).not.toContain("Web API BPS");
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

    const testApiKey = createEphemeralTestCredential("bps");
    const hits = await searchBpsContent("all", "tablestatistic", "kemiskinan", { apiKey: testApiKey });
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      `https://webapi.bps.go.id/v1/searching/content/model/tablestatistic/key/${testApiKey}/`
    );
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("/domain/all/");
    expect(hits[0].domain).toBe("6409");
    expect(hits[0].domainName).toBe("Kabupaten Penajam Paser Utara");
  });

  it("searchBpsContent replaces generic item URLs with canonical table/article URLs", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "OK",
        "data-availability": "available",
        data: [
          { total: 2 },
          [
            {
              id: "77",
              domain: "6400",
              title: "Publikasi Kalimantan Timur",
              released: "2026-03-01",
              url: "https://www.bps.go.id/id/publication",
            },
            {
              id: "88",
              domain: "0000",
              title: "Inflasi Indonesia",
              url: "https://www.bps.go.id",
            },
          ],
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const testApiKey = createEphemeralTestCredential("bps");
    const pubs = await searchBpsContent("6400", "publication", "kaltim", { apiKey: testApiKey });
    expect(pubs[0].url).toBe(
      "https://kaltim.bps.go.id/id/publication/2026/03/01/77/publikasi-kalimantan-timur.html"
    );

    const tables = await searchBpsContent("0000", "tablestatistic", "inflasi", { apiKey: testApiKey });
    const inflasiTable = tables.find((t) => t.id === "88");
    expect(inflasiTable?.url).toBe(
      `https://www.bps.go.id/id/statistics-table/1/${Buffer.from("88#1", "utf8").toString("base64")}/inflasi-indonesia.html`
    );
  });

  it("listCsaTables and getCsaTableDetail handle HTML yearbook tables and structured array fallback", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/list/model/tablestatistic/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [
                {
                  id: "yb-1",
                  title: "PDRB Kalimantan Timur",
                  subject: "Neraca Wilayah",
                  tablesource: "3",
                },
              ],
            ],
          }),
        };
      }
      if (url.includes("/id/yb-1/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: {
              id: "yb-1",
              title: "PDRB Kalimantan Timur",
              tablesource: "3",
              table: "<table><thead><tr><th>Tahun</th><th>Nilai</th></tr></thead><tbody><tr><td>2025</td><td>845,2</td></tr></tbody></table>",
            },
          }),
        };
      }
      if (url.includes("/id/yb-2/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: {
              id: "yb-2",
              title: "Data Terstruktur Yearbook",
              tablesource: "3",
              data: [{ Wilayah: "PPU", Nilai: 12.5 }],
            },
          }),
        };
      }
      return { ok: false };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const testApiKey = createEphemeralTestCredential("bps");
    const list = await listCsaTables("6400", 12, 1, 10, testApiKey);
    expect(list).toEqual([
      {
        id: "yb-1",
        title: "PDRB Kalimantan Timur",
        subject: "Neraca Wilayah",
        tablesource: "3",
      },
    ]);

    const htmlDetail = await getCsaTableDetail("6400", "yb-1", 2025, testApiKey);
    expect(htmlDetail?.source).toBe("yearbook");
    expect(htmlDetail?.rows).toEqual([[2025, 845.2]]);
    expect(htmlDetail?.officialUrl).toBe(
      `https://kaltim.bps.go.id/id/statistics-table/3/${Buffer.from("yb-1#3", "utf8").toString("base64")}/pdrb-kalimantan-timur.html`
    );

    const arrayDetail = await getCsaTableDetail("6400", "yb-2", undefined, testApiKey);
    expect(arrayDetail?.source).toBe("yearbook");
    expect(arrayDetail?.headers).toEqual(["Wilayah", "Nilai"]);
    expect(arrayDetail?.rows).toEqual([["PPU", 12.5]]);
  });

  it("normalizeBpsCoverUrl normalizes BPS cover URLs, upgrades http to https, resolves relative paths, and rejects unsafe values", () => {
    expect(
      normalizeBpsCoverUrl("  http://webapi.bps.go.id/cover.php?f=AQAD123  ")
    ).toBe("https://webapi.bps.go.id/cover.php?f=AQAD123");
    expect(
      normalizeBpsCoverUrl("http://kaltim.bps.go.id/images/pub/2026.jpg")
    ).toBe("https://kaltim.bps.go.id/images/pub/2026.jpg");
    expect(
      normalizeBpsCoverUrl("//www.bps.go.id/images/cover.png")
    ).toBe("https://www.bps.go.id/images/cover.png");
    expect(
      normalizeBpsCoverUrl("/cover.php?f=token123", "6400")
    ).toBe("https://webapi.bps.go.id/cover.php?f=token123");
    expect(
      normalizeBpsCoverUrl("/images/pub/cover.webp", "6400")
    ).toBe("https://kaltim.bps.go.id/images/pub/cover.webp");

    expect(normalizeBpsCoverUrl("")).toBeUndefined();
    expect(normalizeBpsCoverUrl("   ")).toBeUndefined();
    expect(normalizeBpsCoverUrl("null")).toBeUndefined();
    expect(normalizeBpsCoverUrl("https://www.bps.go.id/images/no-cover.png")).toBeUndefined();
    expect(normalizeBpsCoverUrl("javascript:alert(1)")).toBeUndefined();
    expect(normalizeBpsCoverUrl("data:image/png;base64,AAAA")).toBeUndefined();
    expect(normalizeBpsCoverUrl("http://insecure.example.com/cover.jpg")).toBeUndefined();
  });

  it("extracts and propagates normalized coverUrl across listPublications, searchBpsContent, and resource mappers", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/list/model/publication/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 2 },
              [
                {
                  pub_id: "pub-cover-1",
                  title: "Statistik Ekspor Impor 2026",
                  rl_date: "2026-05-01",
                  pdf: "https://webapi.bps.go.id/download.php?f=pdf1",
                  cover: "http://webapi.bps.go.id/cover.php?f=cov1",
                },
                {
                  pub_id: "pub-cover-2",
                  title: "Publikasi Tanpa Sampul",
                  rl_date: "2026-05-02",
                  cover: "javascript:alert(1)",
                },
              ],
            ],
          }),
        };
      }
      if (url.includes("/searching/content/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [
                {
                  id: "pub-deep-1",
                  domain: "6400",
                  title: "Ekspor Impor Kaltim 2026",
                  released: "2026-04-10",
                  thumbnail: "  /cover.php?f=deepcov1  ",
                  url: "https://kaltim.bps.go.id/id/publication/2026/04/10/pub-deep-1/ekspor-impor-kaltim-2026.html",
                },
              ],
            ],
          }),
        };
      }
      return { ok: false };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const testApiKey = createEphemeralTestCredential("bps");
    const pubs = await listPublications("0000", "ekspor", 1, testApiKey);
    expect(pubs[0]?.cover).toBe("https://webapi.bps.go.id/cover.php?f=cov1");
    expect(pubs[1]?.cover).toBeUndefined();

    const pubRes = publicationToResource(pubs[0]);
    expect(pubRes.coverUrl).toBe("https://webapi.bps.go.id/cover.php?f=cov1");

    const deepHits = await searchBpsContent("6400", "publication", "ekspor", { apiKey: testApiKey });
    expect(deepHits[0]?.coverUrl).toBe("https://webapi.bps.go.id/cover.php?f=deepcov1");

    const hitRes = searchHitToResource(deepHits[0], 0);
    expect(hitRes.coverUrl).toBe("https://webapi.bps.go.id/cover.php?f=deepcov1");

    const brsRes = pressReleaseToResource({
      brs_id: "brs-9",
      title: "BRS Inflasi",
      domain: "6400",
      thumbnail: "http://kaltim.bps.go.id/images/brs-thumb.jpg",
    });
    expect(brsRes.coverUrl).toBe("https://kaltim.bps.go.id/images/brs-thumb.jpg");
  });

  it("dynamicDataToTableAndChart attaches dynamicMeta onto BpsTableResult", () => {
    const dynamic: BpsDynamicData = {
      varId: 502,
      title: "PDRB Atas Dasar Harga Konstan",
      domain: "6409",
      unit: "Miliar Rupiah",
      vervar: [
        { val: 1, label: "Pertanian" },
        { val: 2, label: "Industri Pengolahan" },
      ],
      turvar: [
        { val: 10, label: "ADHK 2010" },
        { val: 11, label: "ADHB" },
      ],
      tahun: [
        { val: 124, label: "2024" },
        { val: 125, label: "2025" },
      ],
      turtahun: [{ val: 0, label: "Tahunan" }],
      datacontent: {
        "1502101240": 100.5,
        "1502101250": 106.2,
        "1502111240": 120.1,
        "1502111250": 129.4,
        "2502101240": 80.2,
        "2502101250": 84.7,
        "2502111240": 95.0,
        "2502111250": 101.3,
      },
    };

    const { table } = dynamicDataToTableAndChart(dynamic);
    expect(table.source).toBe("dynamic");
    expect(table.dynamicMeta).toEqual({
      varId: 502,
      vervar: dynamic.vervar,
      turvar: dynamic.turvar,
      tahun: dynamic.tahun,
      turtahun: dynamic.turtahun,
      datacontent: dynamic.datacontent,
    });
  });

  it("searchRankedDynamicVars ranks PDRB far above IBS and expands demographic synonyms plus page 2", async () => {
    expect(BPS_TOPIC_SYNONYMS["usia produktif"]).toEqual(["kelompok umur", "umur", "penduduk"]);
    expect(BPS_TOPIC_SYNONYMS["ketergantungan"]).toEqual(["kelompok umur", "umur", "penduduk"]);

    const pdrbScore = scoreDynamicVarRelevance(
      {
        title: "Laju Pertumbuhan PDRB Atas Dasar Harga Konstan Menurut Lapangan Usaha",
        sub_name: "Produk Domestik Regional Bruto",
      },
      "pertumbuhan ekonomi pdrb"
    );
    const ibsScore = scoreDynamicVarRelevance(
      {
        title: "Pertumbuhan Produksi IBS Tahunan",
        sub_name: "Industri Besar dan Sedang",
      },
      "pertumbuhan ekonomi pdrb"
    );
    expect(pdrbScore).toBeGreaterThan(ibsScore + 50);

    const fetchedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      fetchedUrls.push(url);

      if (url.includes("/keyword/pertumbuhan+ekonomi+pdrb/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [{ var_id: 901, title: "Pertumbuhan Produksi IBS Tahunan", sub_name: "Industri" }],
            ],
          }),
        };
      }

      if (url.includes("/keyword/pdrb/") && url.includes("/page/1/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 2 },
              [{ var_id: 101, title: "PDRB Menurut Lapangan Usaha", sub_name: "PDRB" }],
            ],
          }),
        };
      }

      if (url.includes("/keyword/pdrb/") && url.includes("/page/2/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 2 },
              [
                {
                  var_id: 102,
                  title: "Laju Pertumbuhan PDRB Atas Dasar Harga Konstan",
                  sub_name: "Produk Domestik Regional Bruto",
                  unit: "Persen",
                },
              ],
            ],
          }),
        };
      }

      if (url.includes("/keyword/kelompok+umur/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [
                {
                  var_id: 201,
                  title: "Jumlah Penduduk Menurut Kelompok Umur dan Jenis Kelamin",
                  sub_name: "Kependudukan",
                },
              ],
            ],
          }),
        };
      }

      if (url.includes("/keyword/umur/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [
                {
                  var_id: 202,
                  title: "Komposisi Penduduk Menurut Umur Tunggal",
                  sub_name: "Kependudukan",
                },
              ],
            ],
          }),
        };
      }

      if (url.includes("/keyword/penduduk/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [{ var_id: 203, title: "Jumlah Penduduk Menurut Kecamatan", sub_name: "Kependudukan" }],
            ],
          }),
        };
      }

      return {
        ok: true,
        json: async () => ({ status: "OK", "data-availability": "list-not-available", data: [] }),
      };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const testApiKey = createEphemeralTestCredential("bps");
    const pdrbRes = await searchRankedDynamicVars("6409", "pertumbuhan ekonomi pdrb", 1, testApiKey);
    expect(pdrbRes.items.map((i) => i.var_id)).toEqual([102, 101, 901]);
    expect(pdrbRes.items[0].score).toBeGreaterThan(pdrbRes.items[2].score);
    expect(fetchedUrls.some((u) => u.includes("/keyword/pdrb/") && u.includes("/page/2/"))).toBe(true);

    const demoRes = await searchRankedDynamicVars("6409", "usia produktif", 1, testApiKey);
    expect(demoRes.items.length).toBeGreaterThanOrEqual(2);
    expect(demoRes.items[0].var_id).toBe(201);

    const depRes = await listDynamicVars("6409", "ketergantungan", 1, testApiKey);
    expect(depRes.items[0].var_id).toBe(201);
  });

  it("getDynamicDimensions and getDynamicData support flexible dimension options and clamped yearCount", async () => {
    expect(await getDynamicDimensions("6409", 500)).toEqual({
      vervar: [],
      turvar: [],
      th: [],
      turtahun: [],
    });

    const dataUrls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/model/vervar/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [{ total: 2 }, [{ kode_ver_id: 1, vervar: "Babulu" }, { kode_ver_id: 2, vervar: "Penajam" }]],
          }),
        };
      }
      if (url.includes("/model/turvar/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [{ total: 2 }, [{ turvar_id: 10, turvar: "Laki-laki" }, { turvar_id: 11, turvar: "Perempuan" }]],
          }),
        };
      }
      if (url.includes("/model/th/")) {
        const years = Array.from({ length: 12 }, (_, idx) => ({
          th_id: 115 + idx,
          th: 2015 + idx,
        }));
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [{ total: years.length }, years],
          }),
        };
      }
      if (url.includes("/model/turtahun/")) {
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [{ total: 2 }, [{ turtahun_id: 1, turtahun: "Triwulan I" }, { turtahun_id: 0, turtahun: "Tahunan" }]],
          }),
        };
      }
      if (url.includes("/model/data/")) {
        dataUrls.push(url);
        return {
          ok: true,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            var: [{ val: 500, label: "Penduduk Menurut Kelompok Umur", unit: "Jiwa" }],
            vervar: [{ val: 1, label: "Babulu" }],
            turvar: [{ val: 10, label: "Laki-laki" }],
            tahun: [{ val: 126, label: "2026" }],
            turtahun: [{ val: 1, label: "Triwulan I" }],
            datacontent: { "1500101261": 15200 },
          }),
        };
      }
      return { ok: false };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const testApiKey = createEphemeralTestCredential("bps");
    const dims = await getDynamicDimensions("6409", 500, testApiKey);
    expect(dims.vervar).toEqual([
      { val: 1, label: "Babulu" },
      { val: 2, label: "Penajam" },
    ]);
    expect(dims.turvar).toEqual([
      { val: 10, label: "Laki-laki" },
      { val: 11, label: "Perempuan" },
    ]);
    expect(dims.th).toHaveLength(12);
    expect(dims.turtahun).toEqual([
      { val: 1, label: "Triwulan I" },
      { val: 0, label: "Tahunan" },
    ]);

    const dynFiltered = await getDynamicData(
      "6409",
      500,
      {
        vervar: "1",
        turvar: "10",
        turtahun: "1",
        yearCount: 99,
      },
      testApiKey
    );
    expect(dynFiltered?.table?.dynamicMeta?.varId).toBe(500);
    expect(dynFiltered?.table?.rows).toEqual([["Babulu", 15200]]);
    expect(dataUrls[0]).toContain("/vervar/1/");
    expect(dataUrls[0]).toContain("/turvar/10/");
    expect(dataUrls[0]).toContain("/turth/1/");
    // yearCount=99 is clamped to 10 newest years (126 down to 117)
    const thSegment = dataUrls[0].match(/\/th\/([^/]+)\//)?.[1] ?? "";
    expect(thSegment.split(";")).toHaveLength(10);
    expect(thSegment.split(";")[0]).toBe("126");

    const dynClampedLow = await getDynamicData(
      "6409",
      500,
      { yearCount: 0 },
      testApiKey
    );
    expect(dynClampedLow).not.toBeNull();
    const lowThSegment = dataUrls[1].match(/\/th\/([^/]+)\//)?.[1] ?? "";
    expect(lowThSegment.split(";")).toEqual(["126"]);

    // Backward-compatible string th parameter still works
    const dynLegacy = await getDynamicData("6409", 500, "125;126", testApiKey);
    expect(dynLegacy).not.toBeNull();
    expect(dataUrls[2]).toContain("/th/125;126/");
  });

  it("getDynamicData preserves labelvervar, sanitized notes, updatedAt, and groups multi-year sub-periods", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "OK",
            "data-availability": "available",
            labelvervar: "38 Provinsi",
            last_update: "2026-12-01",
            var: [
              {
                val: 70,
                label: "Inflasi Bulanan Menurut Provinsi",
                unit: "Persen",
                subj: "Inflasi",
                note: "<p>Sumber: BPS, IHK.</p><p>Catatan:\u00c2\u00a0Periode 2022\u00e2\u20ac\u20122023</p>",
                graph_name: "area",
              },
            ],
            vervar: [{ val: 1100, label: "ACEH" }],
            turvar: [{ val: 0, label: "Tidak ada" }],
            tahun: [
              { val: 122, label: "2022" },
              { val: 123, label: "2023" },
            ],
            turtahun: [
              { val: 1, label: "Januari" },
              { val: 2, label: "Februari" },
            ],
            datacontent: {
              "11007001221": 0.45,
              "11007001222": 0.21,
              "11007001231": 0.34,
              "11007001232": -0.12,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const dyn = await getDynamicData("0000", 70, "122;123", createEphemeralTestCredential("bps"));
    expect(dyn).not.toBeNull();
    expect(dyn?.labelvervar).toBe("38 Provinsi");
    expect(dyn?.notes).toBe("Sumber: BPS, IHK. Catatan: Periode 2022-2023");
    expect(dyn?.updatedAt).toBe("2026-12-01");
    expect(dyn?.graphName).toBe("area");
    expect(dyn?.table?.headers).toEqual([
      "38 Provinsi",
      "2022 - Januari",
      "2022 - Februari",
      "2023 - Januari",
      "2023 - Februari",
    ]);
    expect(dyn?.table?.notes).toBe("Sumber: BPS, IHK. Catatan: Periode 2022-2023");
    expect(dyn?.table?.updatedAt).toBe("2026-12-01");
    expect(dyn?.table?.dynamicMeta?.labelvervar).toBe("38 Provinsi");

    const { chart } = dynamicDataToTableAndChart(dyn!);
    expect(chart?.chartType).toBe("area");
  });

  it("strips 2-cell Excel 'Tabel | Title' bilingual banners and collapses duplicate colspan columns in parseBpsHtmlTable", () => {
    const excelHtml = `
      <table>
        <tr>
          <td colspan="2">Tabel</td>
          <td></td>
          <td colspan="5">Garis Kemiskinan dan Penduduk Miskin di Kabupaten Penajam Paser Utara, 2011-2019</td>
        </tr>
        <tr>
          <td colspan="2">Table</td>
          <td></td>
          <td colspan="5">Poverty Line and Number of Poor People in Penajam Paser Utara Regency 2011-2019</td>
        </tr>
        <tr>
          <td colspan="3">Tahun</td>
          <td colspan="2">Garis Kemiskinan (Rp)</td>
          <td colspan="2">Jumlah Penduduk Miskin</td>
          <td>Persentase Penduduk Miskin (%)</td>
        </tr>
        <tr>
          <td colspan="3">Years</td>
          <td colspan="2">Poverty Line</td>
          <td colspan="2">Number of Poor People</td>
          <td>Percentage of Poor People (%)</td>
        </tr>
        <tr>
          <td colspan="3">2011</td>
          <td colspan="2">295 854</td>
          <td colspan="2">12,50</td>
          <td>8,24</td>
        </tr>
        <tr>
          <td colspan="3">2019</td>
          <td colspan="2">468 912</td>
          <td colspan="2">11,48</td>
          <td>7,15</td>
        </tr>
      </table>
    `;
    const parsed = parseBpsHtmlTable(excelHtml);
    expect(parsed.headers).toHaveLength(4);
    expect(parsed.headers[0]).toBe("Tahun");
    expect(parsed.headers[1]).toContain("Garis Kemiskinan");
    expect(parsed.headers[2]).toContain("Jumlah Penduduk Miskin");
    expect(parsed.headers[3]).toContain("Persentase Penduduk Miskin");
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0][parsed.headers[0]]).toBe(2011);
    expect(parsed.rows[1][parsed.headers[0]]).toBe(2019);
    expect(parsed.rows[1][parsed.headers[3]]).toBe(7.15);
  });

  it("getDynamicData falls back to unfiltered default when semicolon-joined th returns empty", async () => {
    const calledUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.includes("/model/th/")) {
          return new Response(
            JSON.stringify({
              status: "OK",
              "data-availability": "available",
              data: [{ total: 2 }, [{ th_id: 125, th: "2025" }, { th_id: 124, th: "2024" }]],
            }),
            { status: 200 },
          );
        }
        if (url.includes("/th/125;124/")) {
          return new Response(
            JSON.stringify({ status: "OK", "data-availability": "list-not-available" }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            status: "OK",
            "data-availability": "available",
            var: [{ val: 163, label: "Persentase Penduduk Miskin (Persen)", unit: "Persen" }],
            vervar: [{ val: 6409, label: "Penajam Paser Utara" }],
            turvar: [{ val: 0, label: "Tidak ada" }],
            tahun: [{ val: 125, label: "2025" }],
            turtahun: [{ val: 0, label: "Tahun" }],
            datacontent: { "640916301250": 6.89 },
          }),
          { status: 200 },
        );
      }),
    );

    const dyn = await getDynamicData("6409", 163, undefined, createEphemeralTestCredential("bps"));
    expect(dyn).not.toBeNull();
    expect(dyn?.title).toBe("Persentase Penduduk Miskin (Persen)");
    expect(dyn?.table?.rows).toEqual([["Penajam Paser Utara", 6.89]]);
    expect(calledUrls.some((u) => u.includes("/model/data/") && !u.includes("/th/"))).toBe(true);
  });
});
