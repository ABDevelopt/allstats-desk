import { describe, expect, it } from "vitest";
import {
  findTocReferencedPages,
  isAllowedBpsPdfUrl,
  scorePageForQuery,
} from "../pdf-extractor";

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

  it("extracts referenced page numbers from Table of Contents lines", () => {
    const pages = [
      "Daftar Isi\nBab 1 Geografi ...... 1\nTabel 4.2 Persentase Penduduk Miskin ...... 48\n",
      "Bab 1 Geografi...",
    ];
    const refs = findTocReferencedPages(pages, ["penduduk", "miskin"], 120);
    expect(refs).toContain(48);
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
});
