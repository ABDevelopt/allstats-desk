import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanExtractedTableTitle,
  detectPdfPageOffset,
  evaluateExtractedTableQuality,
  expandQuerySynonyms,
  extractBpsTablesFromPages,
  extractPdfRelevantPages,
  extractPublicationCatalogAndPrimaryTables,
  extractTableFromPublicationPdf,
  findTocReferencedPages,
  isAllowedBpsPdfUrl,
  isLikelyScannedPdf,
  parseBpsTableFromPageText,
  parseIndonesianNumber,
  parsePdfTableCatalog,
  scorePageForQuery,
  selectPrimaryCatalogPages,
  selectRelevantPages,
  tokenizeQuery,
} from "../pdf-extractor";

const { mockExtractText } = vi.hoisted(() => ({
  mockExtractText: vi.fn(),
}));

vi.mock("unpdf", () => ({
  extractText: (...args: unknown[]) => mockExtractText(...args),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  mockExtractText.mockReset();
});

describe("pdf-extractor", () => {
  it("accepts only official HTTPS *.bps.go.id PDF URLs", () => {
    expect(isAllowedBpsPdfUrl("https://webapi.bps.go.id/download.php?f=abc")).toBe(true);
    expect(isAllowedBpsPdfUrl("https://www.bps.go.id/files/pub.pdf")).toBe(true);
    expect(isAllowedBpsPdfUrl("https://ppukab.bps.go.id/files/dda.pdf")).toBe(true);
    expect(isAllowedBpsPdfUrl("http://webapi.bps.go.id/download.php?f=abc")).toBe(false);
    expect(isAllowedBpsPdfUrl("https://evil.example.com/bps.go.id.pdf")).toBe(false);
    expect(isAllowedBpsPdfUrl("http://127.0.0.1:3050/secret.pdf")).toBe(false);
    expect(isAllowedBpsPdfUrl("not-a-url")).toBe(false);
  });

  it("expands BPS statistical synonyms and deduplicates tokens", () => {
    expect(expandQuerySynonyms(["produktif"])).toEqual(
      expect.arrayContaining(["produktif", "15-64", "umur", "ketergantungan"])
    );
    expect(tokenizeQuery("IHK dan inflasi")).toEqual(
      expect.arrayContaining(["ihk", "indeks", "harga", "konsumen", "inflasi"])
    );
    expect(tokenizeQuery("TPT")).toEqual(
      expect.arrayContaining(["tpt", "pengangguran", "angkatan", "kerja"])
    );
    expect(tokenizeQuery("IPM")).toEqual(
      expect.arrayContaining(["ipm", "indeks", "pembangunan", "manusia"])
    );
    const pdrbTokens = tokenizeQuery("PDRB produk");
    expect(pdrbTokens).toEqual(
      expect.arrayContaining(["pdrb", "produk", "domestik", "regional", "bruto"])
    );
    expect(new Set(pdrbTokens).size).toBe(pdrbTokens.length);
  });

  it("matches PDF pages written with full BPS terminology when queried by acronym", () => {
    const pages = [
      "Kata Pengantar\nPublikasi statistik daerah.",
      "Tabel 3.1 Tingkat Pengangguran Terbuka dan Angkatan Kerja\n2023 5,32\n2024 4,91\n2025 4,76",
    ];
    const selected = selectRelevantPages(pages, "TPT terbaru", 6);
    expect(selected.map((p) => p.page)).toEqual([2]);
  });

  it("falls back cleanly when page offset is undetectable from TOC-only pages", () => {
    const pages = [
      "Daftar Isi\nBab 1 Geografi ...... 1\nTabel 4.2 Persentase Penduduk Miskin ...... 48\n",
      "Bab 1 Geografi...",
    ];
    expect(detectPdfPageOffset(pages)).toBeNull();
    const refs = findTocReferencedPages(pages, ["penduduk", "miskin"], 120);
    expect(refs).toEqual([48]);
  });

  it("calibrates TOC page offset from printed footers/headers using an adaptive window", () => {
    const pages = [
      "STATISTIK INDONESIA 2025", // pdfPage 1
      "Kata Pengantar\nii", // pdfPage 2
      "Daftar Isi\nBab 1 Geografi ...... 1\nTabel 4.2 Persentase Penduduk Miskin ...... 10\nTabel 9.9 Lampiran ...... 17\niii", // pdfPage 3
      "Daftar Tabel\nTabel 1.1 ...... 1\nTabel 4.2 ...... 10\niv", // pdfPage 4
      "Statistik Indonesia 2025 | 1\nBab 1 Geografi", // pdfPage 5 -> printed 1 (offset 4)
      "Tabel 1.1 Wilayah Administrasi\n- 2 -", // pdfPage 6 -> printed 2 (offset 4)
      "Tabel 1.2 Iklim\n3", // pdfPage 7 -> printed 3 (offset 4)
      ...Array.from({ length: 13 }, (_, idx) => `Konten halaman ${idx + 8}\n${idx + 4}`),
    ];
    // totalPages = 20; offset = 4 -> printed 10 calibrates to [13, 14, 15], printed 17 calibrates to 21 ([20, 21, 22] capped to [20])
    expect(detectPdfPageOffset(pages)).toBe(4);
    const refs = findTocReferencedPages(pages, ["penduduk", "miskin"], pages.length);
    expect(refs).toEqual([13, 14, 15]);

    const cappedRefs = findTocReferencedPages(pages, ["lampiran"], pages.length);
    expect(cappedRefs).toEqual([20]);
  });

  it("ranks numeric content pages above TOC-only pages", () => {
    const tocPage =
      "Daftar Tabel\nTabel 4.1 Penduduk Miskin ...... 48\nTabel 4.2 Garis Kemiskinan ...... 49\nTabel 4.3 Indeks Kedalaman Kemiskinan ...... 50\nTabel 4.4 Indeks Keparahan Kemiskinan ...... 51";
    const dataPage =
      "Tabel 4.1 Penduduk Miskin Menurut Kabupaten/Kota, 2025\n2021 2022 2023 2024 2025\n7,12 6,88 6,54 6,21 5,98 11,2 10,4 9,8 9,1 8,7 14,5 13,2 12,1 11,4";
    const tokens = ["penduduk", "miskin"];
    const boost = new Set([2]);

    const tocScore = scorePageForQuery(tocPage, 1, tokens, boost);
    const dataScore = scorePageForQuery(dataPage, 2, tokens, boost);
    expect(dataScore).toBeGreaterThan(tocScore);
  });

  it("includes adjacent continuation page when matched page says Lanjutan/Continued or ends with dense numeric rows", () => {
    const pagesWithMarker = [
      "Pendahuluan umum",
      "Tabel 4.1 Penduduk Miskin Menurut Kecamatan (Continued)\nKecamatan A 10,1 11,2",
      "Kecamatan B 12,3 13,4\nSumber: BPS",
      "Bab lain yang menyebut penduduk miskin sekilas",
    ];
    const selectedMarker = selectRelevantPages(pagesWithMarker, "penduduk miskin", 2);
    expect(selectedMarker.map((p) => p.page)).toEqual([2, 3]);

    const pagesWithDenseTail = [
      "Kata pengantar",
      "Tabel 5.1 Pengangguran Terbuka Menurut Umur\n15-19 12,4 11,8 10,9\n20-24 14,1 13,5 12,8\n25-29 8,2 7,9 7,4\n2",
      "30-34 5,1 4,9 4,5\nSumber: Sakernas BPS",
      "Catatan penutup pengangguran",
    ];
    const selectedDense = selectRelevantPages(pagesWithDenseTail, "tpt", 2);
    expect(selectedDense.map((p) => p.page)).toEqual([2, 3]);
  });

  it("respects maxPages budget and skips continuation when table ends cleanly with Sumber", () => {
    const pages = [
      "Tabel 1.1 Indeks Pembangunan Manusia\nKab A 71,1 72,2\nKab B 73,3 74,4\nSumber: BPS",
      "Bab 2 Kesehatan Masyarakat tanpa kaitan",
      "Penjelasan Indeks Pembangunan Manusia lainnya",
    ];
    const selected = selectRelevantPages(pages, "ipm", 2);
    expect(selected.map((p) => p.page)).toEqual([1, 3]);

    const singleBudget = selectRelevantPages(
      [
        "Tabel 1.1 IPM (Lanjutan)\nKab A 71,1 72,2",
        "Kab B 73,3 74,4",
      ],
      "ipm",
      1
    );
    expect(singleBudget.map((p) => p.page)).toEqual([1]);
  });

  it("defaults maxPages to 6 in extractTableFromPublicationPdf and extractPdfRelevantPages", async () => {
    const pages = Array.from({ length: 10 }, (_, idx) =>
      `Halaman ${idx + 1}: Data Produk Domestik Regional Bruto tahun 2025\n100 200 300 400 500`
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), {
          status: 200,
          headers: { "content-length": "5" },
        })
      )
    );
    mockExtractText.mockResolvedValue({ text: pages });

    const relevant = await extractPdfRelevantPages(
      "https://www.bps.go.id/files/pdrb-2025.pdf",
      "PDRB"
    );
    expect(relevant.matchedPages).toHaveLength(6);

    const extracted = await extractTableFromPublicationPdf({
      pdfUrl: "https://www.bps.go.id/files/pdrb-2025.pdf",
      pubTitle: "PDRB 2025",
      query: "PDRB",
    });
    expect(extracted.matchedPageNumbers).toHaveLength(6);
  });

  it("parses Daftar Tabel catalog and calibrates exact PDF page numbers", () => {
    const pages = [
      "PROFIL ANAK USIA DINI 2026",
      `xiii
Daftar Tabel
DEMOGRAFI
Tabel 2.1 Persentase Penduduk Menurut Provinsi dan Kelompok
Umur, 2026 ............................................................................... 15
KESEHATAN
Tabel 3.1 Persentase Anak Usia Dini yang Mengalami Keluhan
Kesehatan, 2026 ....................................................................... 28
Tabel 3.18 Sampling Error Persentase Anak Usia Dini Menurut
Provinsi, 2026 ........................................................................... 45
PERLINDUNGAN DAN KESEJAHTERAAN
Tabel 5.1 Persentase Anak Usia Dini Menurut Karakteristik dan
Kepemilikan Akta Kelahiran, 2026 ......................................... 88`,
      "Pendahuluan",
      `15
Tabel 2.1 Persentase Penduduk Menurut Provinsi dan Kelompok Umur, 2026
Provinsi
Kelompok Umur
Jumlah
0–6 Tahun >6 Tahun
(1) (2) (3) (4)
Aceh 12,43 87,57 100,00
Indonesia 11,00 89,00 100,00
Sumber: Badan Pusat Statistik`,
      "Penjelasan kesehatan",
    ];

    const catalog = parsePdfTableCatalog(pages);
    expect(catalog.length).toBe(4);
    expect(catalog[0]).toMatchObject({
      number: "2.1",
      section: "DEMOGRAFI",
      printedPage: 15,
      pdfPage: 4,
    });
    expect(catalog[1]).toMatchObject({
      number: "3.1",
      section: "KESEHATAN",
      printedPage: 28,
    });

    const primary = selectPrimaryCatalogPages(catalog, "Profil Anak Usia Dini 2026", 3);
    expect(primary.map((p) => p.number)).toEqual(["2.1", "3.1", "5.1"]);
    expect(primary.some((p) => p.title.includes("Sampling Error"))).toBe(false);
  });

  it("deterministically parses BPS statistical tables including wrapped stub labels", () => {
    const pageText = `88
Tabel 5.1 Persentase Anak Usia Dini Menurut Karakteristik dan Kepemilikan
Akta Kelahiran, 2026
Karakteristik
Kepemilikan Akta Kelahiran
Jumlah
Memiliki Tidak Memiliki
(1) (2) (3) (4)
Total 90,53 9,47 100,00
Tingkat Pendidikan Tertinggi yang
Ditamatkan Kepala Rumah Tangga
Pendidikan Tinggi 95,42 4,58 100,00
Tidak/Belum Pernah Sekolah/Tidak
Tamat SD 80,82 19,18 100,00
Sumber: Badan Pusat Statistik, Survei Sosial Ekonomi Nasional (Susenas) Maret 2026
https://www.bps.go.id`;

    const parsed = parseBpsTableFromPageText({
      pageText,
      pageNumber: 118,
      pubTitle: "Profil Anak Usia Dini 2026",
      domain: "0000",
      domainName: "Indonesia",
      officialUrl: "https://www.bps.go.id/files/aud-2026.pdf",
      totalPages: 218,
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.source).toBe("publication-pdf");
    expect(parsed?.unit).toBe("Persen");
    expect(parsed?.headers).toHaveLength(4);
    expect(parsed?.rows).toContainEqual(["Total", "90,53", "9,47", "100,00"]);
    expect(parsed?.rows).toContainEqual([
      "Tidak/Belum Pernah Sekolah/Tidak Tamat SD",
      "80,82",
      "19,18",
      "100,00",
    ]);
    expect(parsed?.notes).toContain("Susenas");
  });

  it("extracts catalog and primary tables via extractPublicationCatalogAndPrimaryTables without Gemini", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const pages = [
      `Daftar Tabel
DEMOGRAFI
Tabel 2.1 Persentase Penduduk Menurut Provinsi, 2026 ............ 1
KESEHATAN
Tabel 3.1 Persentase Keluhan Kesehatan Anak, 2026 .............. 2`,
      `1
Tabel 2.1 Persentase Penduduk Menurut Provinsi, 2026
Provinsi
0–6 Tahun >6 Tahun Jumlah
(1) (2) (3) (4)
Aceh 12,43 87,57 100,00
Indonesia 11,00 89,00 100,00
Sumber: BPS`,
      `2
Tabel 3.1 Persentase Keluhan Kesehatan Anak, 2026
Karakteristik Mengalami Keluhan Angka Kesakitan
(1) (2) (3)
Total 38,28 18,99
Laki-Laki 38,76 19,14
Sumber: BPS`,
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), {
          status: 200,
          headers: { "content-length": "5" },
        }),
      ),
    );
    mockExtractText.mockResolvedValue({ text: pages });

    try {
      const out = await extractPublicationCatalogAndPrimaryTables({
        pdfUrl: "https://www.bps.go.id/files/aud-2026-test.pdf",
        pubTitle: "Profil Anak Usia Dini 2026",
        query: "Profil Anak Usia Dini 2026",
        maxTables: 2,
      });

      expect(out.catalog).toHaveLength(2);
      expect(out.tables).toHaveLength(2);
      expect(out.tables[0].title).toContain("Tabel 2.1");
      expect(out.tables[1].title).toContain("Tabel 3.1");
      expect(out.catalog.every((c) => c.extracted)).toBe(true);
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });

  it("parses bilingual BPS tables with multi-line labels, footnote suffixes, and Sumber/Source footers cleanly", () => {
    const pageText = `21Health and Nutrition
Kesehatan dan Gizi
Tabel 2.5 Balita yang Mendapatkan ASI dan Imunisasi (persen), 2023–2025
Table 2.5 Under-Fives with Exclusive Breastfeeding an Immunization (percent), 2023–2025
Indikator/Indicators Perkotaan
Urban
Perdesaan
Rural
Perkotaan +
Perdesaan
Urban + Rural
2023 2024 2025 2023 2024 2025 2023 2024 2025
(1) (2) (3) (4) (5) (6) (7) (8) (9) (10)
Anak kurang dari 6 bulan yang
mendapat ASI ekskusif (%)/
Children under 6 month with
eksklusif breastfed (%)
73,42 74,91 72,35a 74,61 74,50 71,79a 73,97 74,73 72,13a
Anak usia kurang dari 2 tahun/Children under 2 years
Anak usia kurang dari 2 tahun
yang pernah disusui (%)/Chil-
dren under 2 years who were
breastfed (%)
92,78 93,37 94,57 93,32 93,96 95,39 93,02 93,63 94,91
BCG 90,02 91,71 87,76 87,40 88,95 85,09 88,90 90,55 86,66
Sumber/Source: Badan Pusat Statistik, Survei Sosial Ekonomi Nasional (Susenas)
BPS-Statistics Indonesia, National Socioeconomic Survey
hepatitis B. Pada 2025, sekitar 63,88 persen anak telah diimunisasi.`;

    const parsed = parseBpsTableFromPageText({
      pageText,
      pageNumber: 41,
      pubTitle: "INDIKATOR KESEJAHTERAAN RAKYAT 2025",
      domain: "0000",
      domainName: "BPS RI",
      officialUrl: "https://www.bps.go.id/id/publication/example.html",
      totalPages: 140,
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe(
      "Tabel 2.5 Balita yang Mendapatkan ASI dan Imunisasi (persen), 2023–2025 (Hal. PDF 41)",
    );
    expect(parsed?.headers).toEqual([
      "Indikator",
      "Perkotaan (2023)",
      "Perkotaan (2024)",
      "Perkotaan (2025)",
      "Perdesaan (2023)",
      "Perdesaan (2024)",
      "Perdesaan (2025)",
      "Perkotaan + Perdesaan (2023)",
      "Perkotaan + Perdesaan (2024)",
      "Perkotaan + Perdesaan (2025)",
    ]);
    expect(parsed?.rows).toHaveLength(4);
    expect(parsed?.rows[0]).toEqual([
      "Anak kurang dari 6 bulan yang mendapat ASI ekskusif (%)/Children under 6 month with eksklusif breastfed (%)",
      "73,42",
      "74,91",
      "72,35a",
      "74,61",
      "74,50",
      "71,79a",
      "73,97",
      "74,73",
      "72,13a",
    ]);
    expect(parsed?.rows[1]).toEqual([
      "Anak usia kurang dari 2 tahun/Children under 2 years",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(parsed?.rows[2][0]).toContain("Children under 2 years who were breastfed (%)");
    expect(parsed?.rows[2].slice(1)).toEqual([
      "92,78",
      "93,37",
      "94,57",
      "93,32",
      "93,96",
      "95,39",
      "93,02",
      "93,63",
      "94,91",
    ]);
    expect(parsed?.rows.some((r) => String(r[0]).includes("BPS-Statistics") || String(r[0]).includes("Pada 2025"))).toBe(false);
  });

  it("parses BRS InDesign tables with detached (1) markers and combined No. + Label columns", () => {
    const page9 = `Tabel 2 Tingkat Inflasi Month to Month (M-to-M), Year to Date (Y-to-D), dan Year on Year
(Y-on-y) Provinsi Bali bulan November (Persen), 2023–2026
(2) (3) (4) (5)
1. Month to month (m-to-m) 0,41 0,50 0,40 -0,04
2. Year to date (y-to-d) 2,28 2,03 2,20 2,69
3. Year on year (y-on-y) 2,77 2,50 2,51 3,41
2026Tingkat Inflasi 2025
(1)
2023 2024`;

    const parsed2 = parseBpsTableFromPageText({
      pageText: page9,
      pageNumber: 9,
      pubTitle: "Perkembangan Indeks Harga Konsumen November 2026 Provinsi Bali",
      domain: "5100",
      domainName: "Bali",
      officialUrl: "https://bali.bps.go.id/id/pressrelease/2026/12/01/170399/test.html",
      totalPages: 12,
    });

    expect(parsed2).not.toBeNull();
    expect(parsed2?.headers).toEqual(["Tingkat Inflasi", "2023", "2024", "2025", "2026"]);
    expect(parsed2?.rows).toHaveLength(3);
    expect(parsed2?.rows[2]).toEqual([
      "3. Year on year (y-on-y)",
      "2,77",
      "2,50",
      "2,51",
      "3,41",
    ]);

    const page10 = `Tabel 3 Perbandingan Indeks Harga Konsumen dan Tingkat Inflasi November 2026
Kabupaten/Kota Wilayah Cakupan IHK di Provinsi Bali (2022=100)
IHK Inflasi y-on-y (%) Inflasi m-t-m (%)
(2) (3) (4)
1 Kab. Tabanan 1) 115,89 3,45 -0,20
2 Kab. Badung 1) 110,93 3,35 -0,14
3 Singaraja 3) 112,99 3,06 -0,13
4 Kota Denpasar 2) 115,44 3,56 0,09
(1)
Kabupaten/Kota
No
Keterangan:
1) Sampel baru SBH2022.`;

    const parsed3 = parseBpsTableFromPageText({
      pageText: page10,
      pageNumber: 10,
      pubTitle: "Perkembangan Indeks Harga Konsumen November 2026 Provinsi Bali",
      domain: "5100",
      domainName: "Bali",
      officialUrl: "https://bali.bps.go.id/id/pressrelease/2026/12/01/170399/test.html",
      totalPages: 12,
    });

    expect(parsed3).not.toBeNull();
    expect(parsed3?.headers).toEqual([
      "Kabupaten/Kota",
      "IHK",
      "Inflasi y-on-y (%)",
      "Inflasi m-t-m (%)",
    ]);
    expect(parsed3?.rows).toHaveLength(4);
    expect(parsed3?.rows[3]).toEqual(["4 Kota Denpasar 2)", "115,44", "3,56", "0,09"]);
  });

  it("strips TOC URL noise, avoids bogus page-1 defaults, and finds Tabel X.Y past line 8", () => {
    const pages = [
      "INDEKS PEMBANGUNAN MANUSIA KOTA SURABAYA 2025", // pdfPage 1 (cover)
      "Daftar Tabel\nTabel 3.2 Indeks Pembangunan Manusia Menurut Komponen\nSurabaya,\nhttps://surabayakota.bps.go.id\nTabel 4.1 Umur Harapan Hidup 2025 17\nTabel 9.9 Tanpa Nomor Halaman",
      ...Array.from({ length: 26 }, (_, idx) => `Bab ${idx + 1}\n${idx + 1}`),
      [
        "L1",
        "L2",
        "L3",
        "L4",
        "L5",
        "L6",
        "L7",
        "L8",
        "L9 Banner",
        "Tabel 3.2 Indeks Pembangunan Manusia Menurut Komponen, 2021-2025",
        "Komponen 2024 2025",
        "(1) (2) (3)",
        "UHH 76,02 76,34",
        "IPM 84,69 85,65",
      ].join("\n"), // pdfPage 29
    ];

    const catalog = parsePdfTableCatalog(pages);
    expect(catalog.find((c) => c.number === "3.2")?.pdfPage).toBe(29);
    expect(catalog.find((c) => c.number === "4.1")?.printedPage).toBe(17);
    expect(catalog.find((c) => c.number === "9.9")).toBeUndefined();
    expect(catalog.every((c) => c.pdfPage > 1)).toBe(true);
    expect(catalog.every((c) => !c.title.includes("bps.go.id"))).toBe(true);
  });

  it("parses Indonesian formatted numbers accurately without modifying real values", () => {
    expect(parseIndonesianNumber("1.234.567,89")).toBe(1234567.89);
    expect(parseIndonesianNumber("4.478")).toBe(4478);
    expect(parseIndonesianNumber("12,34")).toBe(12.34);
    expect(parseIndonesianNumber("-0,07")).toBe(-0.07);
    expect(parseIndonesianNumber("12,5%")).toBeNull();
    expect(parseIndonesianNumber("-")).toBeNull();
    expect(parseIndonesianNumber("...")).toBeNull();
    expect(parseIndonesianNumber("n/a")).toBeNull();
  });

  it("detects likely scanned PDFs when extracted text is near empty", () => {
    expect(isLikelyScannedPdf(["", "   ", "\n1\n"])).toBe(true);
    expect(
      isLikelyScannedPdf([
        "Tabel 1.1 Jumlah Penduduk Menurut Kabupaten/Kota di Kalimantan Timur Tahun 2025",
        "Balikpapan 740.000 Samarinda 860.000 Penajam Paser Utara 195.000",
      ]),
    ).toBe(false);
  });

  it("evaluates extracted table quality and catches header, width, density, and total mismatches", () => {
    const clean = evaluateExtractedTableQuality({
      id: "t-clean",
      title: "Tabel 3.1 Jumlah Penduduk Menurut Kecamatan (Hal. PDF 10)",
      domain: "6409",
      source: "publication-pdf",
      headers: ["Kecamatan", "2024", "2025"],
      rows: [
        ["Babulu", "38.200", "39.100"],
        ["Penajam", "91.500", "93.400"],
        ["Jumlah", "129.700", "132.500"],
      ],
    });
    expect(clean.score).toBe(1);
    expect(clean.isLowConfidence).toBe(false);
    expect(clean.totalCheckMismatches).toEqual([]);

    const broken = evaluateExtractedTableQuality({
      id: "t-bad",
      title: "Tabel 3.2 Jumlah Sekolah (Hal. PDF 12)",
      domain: "6409",
      source: "publication-pdf",
      headers: ["Uraian", "Kolom 2", "Kolom 2"],
      rows: [
        ["Kecamatan A", "10", "20"],
        ["Kecamatan B", "15"],
        ["Jumlah", "99", "20"],
      ],
    });
    expect(broken.isLowConfidence).toBe(true);
    expect(broken.genericHeaderCount).toBe(2);
    expect(broken.duplicateHeaderCount).toBe(1);
    expect(broken.mismatchedRowWidthCount).toBe(1);
    expect(broken.totalCheckMismatches.length).toBeGreaterThanOrEqual(1);

    const percentTable = evaluateExtractedTableQuality({
      id: "t-pct",
      title: "Tabel 4.1 Persentase Penduduk Miskin (Hal. PDF 14)",
      domain: "6409",
      source: "publication-pdf",
      unit: "Persen",
      headers: ["Wilayah", "2024", "2025"],
      rows: [
        ["Kota A", "5,10", "4,90"],
        ["Kota B", "7,20", "6,80"],
        ["Jumlah", "6,15", "5,85"],
      ],
    });
    expect(percentTable.totalCheckMismatches).toEqual([]);
  });

  it("merges consecutive Lanjutan continuation tables and deduplicates repeated rows", () => {
    const page10 = [
      "Tabel 3.1 Jumlah Penduduk Menurut Kecamatan, 2024-2025",
      "Kecamatan 2024 2025",
      "(1) (2) (3)",
      "Babulu 38.200 39.100",
      "Waru 21.100 21.600",
    ].join("\n");
    const page11 = [
      "Lanjutan Tabel 3.1",
      "Kecamatan 2024 2025",
      "(1) (2) (3)",
      "Waru 21.100 21.600",
      "Penajam 91.500 93.400",
      "Sepaku 42.300 44.000",
      "Sumber: BPS",
    ].join("\n");

    const merged = extractBpsTablesFromPages({
      selectedPages: [
        { page: 10, text: page10, score: 100 },
        { page: 11, text: page11, score: 100 },
      ],
      pubTitle: "Kabupaten Penajam Paser Utara Dalam Angka 2025",
      domain: "6409",
      domainName: "Penajam Paser Utara",
      officialUrl: "https://ppukab.bps.go.id/id/publication/2025/test.html",
      totalPages: 120,
    });

    expect(merged).toHaveLength(1);
    expect(merged[0]?.title).toContain("(Hal. PDF 10-11)");
    expect(merged[0]?.rows.map((r) => r[0])).toEqual(["Babulu", "Waru", "Penajam", "Sepaku"]);
    expect(merged[0]?.notes).toContain("Sumber: BPS");
  });

  it("cleans bilingual duplicate titles, section subheadings, and stub header leaks", () => {
    expect(
      cleanExtractedTableTitle(
        "Table 1.2.1 Jumlah Hari Hujan Menurut Stasiun di Kabupaten Purbalingga (hari), 2021–2025 Number of Raindays by Station in Purbalingga Regency (days), 2021–2025 Stasiun Station 2021 2023 2024 2025",
      ),
    ).toBe(
      "Table 1.2.1 Jumlah Hari Hujan Menurut Stasiun di Kabupaten Purbalingga (hari), 2021–2025",
    );
    expect(
      cleanExtractedTableTitle(
        "Table 2.1.1 Jumlah Kecamatan Menurut Kabupaten/Kota, 2020–2024 Number of Districts by Regency/Municipality, 2020–2024 2.1 WILAYAH ADMINISTRATIF ADMINISTRATIVE AREA",
      ),
    ).toBe("Table 2.1.1 Jumlah Kecamatan Menurut Kabupaten/Kota, 2020–2024");
    expect(
      cleanExtractedTableTitle(
        "Tabel 3.1.7 Jumlah Penduduk Migrasi Menurut Desa/Kelurahan di Kecamatan Purbalingga, 2025 Desa/Kelurahan Jumlah Migrasi Netto Masuk Keluar",
      ),
    ).toBe("Tabel 3.1.7 Jumlah Penduduk Migrasi Menurut Desa/Kelurahan di Kecamatan Purbalingga, 2025");
    expect(
      cleanExtractedTableTitle(
        "Tabel 2 Tingkat Inflasi Month to month (m-to-m), Year to date (y-to-d), dan Year on year (y-on-y) Provinsi Kalimantan Timur bulan November (persen), 2024–2026 Tingkat Inflasi 2024 2025 2026",
      ),
    ).toBe(
      "Tabel 2 Tingkat Inflasi Month to month (m-to-m), Year to date (y-to-d), dan Year on year (y-on-y) Provinsi Kalimantan Timur bulan November (persen), 2024–2026",
    );
  });

  it("stops title collection at Desa/Kelurahan and Stasiun headers so headers stay intact", () => {
    const pageText = [
      "Tabel 3.1.7 Jumlah Penduduk Migrasi Menurut Desa/Kelurahan di Kecamatan Purbalingga, 2025",
      "Desa/Kelurahan Jumlah Migrasi Netto Masuk Keluar",
      "(1) (2) (3) (4)",
      "Bojong 100 120 20",
      "Kembaran 80 95 15",
      "Sumber: BPS",
    ].join("\n");

    const parsed = parseBpsTableFromPageText({
      pageText,
      pageNumber: 71,
      pubTitle: "Kecamatan Purbalingga Dalam Angka 2025",
      domain: "3303",
      domainName: "Purbalingga",
      officialUrl: "https://purbalinggakab.bps.go.id/id/publication/2025/test.html",
      totalPages: 120,
    });
    expect(parsed?.title).toBe(
      "Tabel 3.1.7 Jumlah Penduduk Migrasi Menurut Desa/Kelurahan di Kecamatan Purbalingga, 2025 (Hal. PDF 71)",
    );
    expect(parsed?.headers[0]).toBe("Desa/Kelurahan");
  });
});
