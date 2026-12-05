import { afterEach, describe, expect, it, vi } from "vitest";
import {
  detectPdfPageOffset,
  expandQuerySynonyms,
  extractPdfRelevantPages,
  extractTableFromPublicationPdf,
  findTocReferencedPages,
  isAllowedBpsPdfUrl,
  scorePageForQuery,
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
});
