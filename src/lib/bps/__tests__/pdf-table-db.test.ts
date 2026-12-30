import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  claimNextPdfJobDb,
  completePdfJobDb,
  computePublicationPriority,
  enqueuePdfJobDb,
  failPdfJobDb,
  getPdfTableDbStats,
  getPublicationFromDb,
  resetPdfTableDbForTest,
  savePublicationToDb,
  searchPdfTablesFts,
} from "../pdf-table-db";
import {
  buildPdfIndexKey,
  getIndexedPdfTables,
  resetPdfTableIndexForTest,
} from "../pdf-table-index";

describe("pdf-table-db (SQLite + FTS5)", () => {
  let tmpDir = "";
  let prevDir: string | undefined;

  beforeEach(() => {
    prevDir = process.env.PDF_TABLE_INDEX_DIR;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "allstats-pdf-db-"));
    process.env.PDF_TABLE_INDEX_DIR = tmpDir;
    resetPdfTableIndexForTest();
  });

  afterEach(() => {
    resetPdfTableIndexForTest();
    resetPdfTableDbForTest();
    if (prevDir === undefined) delete process.env.PDF_TABLE_INDEX_DIR;
    else process.env.PDF_TABLE_INDEX_DIR = prevDir;
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("saves, reloads, and FTS5-searches extracted tables across multiple publications", () => {
    const k1 = "url:https://kaltim.bps.go.id/id/publication/2025/kaltim-dda.html";
    const k2 = "url:https://ppukab.bps.go.id/id/publication/2025/ppu-dda.html";

    expect(
      savePublicationToDb(
        {
          key: k1,
          pubTitle: "Provinsi Kalimantan Timur Dalam Angka 2025",
          domain: "6400",
          domainName: "Kalimantan Timur",
          officialUrl: "https://kaltim.bps.go.id/id/publication/2025/kaltim-dda.html",
          totalPages: 410,
          summary: "2 tabel terindeks.",
          catalog: [{ number: "3.1", title: "Penduduk Miskin Kaltim", pdfPage: 120, extracted: true }],
          tables: [
            {
              id: "kaltim-3-1",
              title: "Tabel 3.1 Persentase Penduduk Miskin Kalimantan Timur (Hal. PDF 120)",
              domain: "6400",
              source: "publication-pdf",
              unit: "Persen",
              headers: ["Wilayah", "2023", "2024"],
              rows: [
                ["Samarinda", "4,81", "4,52"],
                ["Balikpapan", "2,45", "2,31"],
              ],
            },
          ],
          matchedPageNumbers: [120],
          indexedAt: new Date().toISOString(),
        },
        {
          scannedPdf: false,
          extractedBy: "deterministic",
          quality: [
            {
              score: 0.98,
              isLowConfidence: false,
              issues: [],
              genericHeaderCount: 0,
              duplicateHeaderCount: 0,
              mismatchedRowWidthCount: 0,
              valueDensity: 1,
              totalCheckMismatches: [],
            },
          ],
        },
      ),
    ).toBe(true);

    expect(
      savePublicationToDb(
        {
          key: k2,
          pubTitle: "Kabupaten Penajam Paser Utara Dalam Angka 2025",
          domain: "6409",
          domainName: "Penajam Paser Utara",
          officialUrl: "https://ppukab.bps.go.id/id/publication/2025/ppu-dda.html",
          totalPages: 250,
          summary: "1 tabel terindeks.",
          catalog: [{ number: "4.2", title: "Luas Panen Padi", pdfPage: 90, extracted: true }],
          tables: [
            {
              id: "ppu-4-2",
              title: "Tabel 4.2 Luas Panen Padi Menurut Kecamatan (Hal. PDF 90)",
              domain: "6409",
              source: "publication-pdf",
              headers: ["Kecamatan", "2024"],
              rows: [
                ["Babulu", "8.240"],
                ["Penajam", "2.110"],
              ],
            },
          ],
          matchedPageNumbers: [90],
          indexedAt: new Date().toISOString(),
        },
        {
          scannedPdf: true,
          extractedBy: "ai",
          quality: [
            {
              score: 0.65,
              isLowConfidence: true,
              issues: ["Kepadatan rendah"],
              genericHeaderCount: 0,
              duplicateHeaderCount: 0,
              mismatchedRowWidthCount: 0,
              valueDensity: 0.9,
              totalCheckMismatches: [],
            },
          ],
        },
      ),
    ).toBe(true);

    const reloaded = getPublicationFromDb(k1);
    expect(reloaded?.tables).toHaveLength(1);
    expect(reloaded?.catalog).toHaveLength(1);
    expect(reloaded?.tables[0]?.rows[0]).toEqual(["Samarinda", "4,81", "4,52"]);

    // Cross-publication FTS5 search
    const povertyHits = searchPdfTablesFts("penduduk miskin");
    expect(povertyHits).toHaveLength(1);
    expect(povertyHits[0]?.domain).toBe("6400");
    expect(povertyHits[0]?.extractedBy).toBe("deterministic");

    // Search matches stub labels inside rows too
    const babuluHits = searchPdfTablesFts("babulu");
    expect(babuluHits).toHaveLength(1);
    expect(babuluHits[0]?.table.id).toBe("ppu-4-2");
    expect(babuluHits[0]?.isLowConfidence).toBe(true);

    // Domain filter works cleanly and FTS5 tolerates unsafe punctuation
    expect(searchPdfTablesFts("penduduk miskin", { domain: "6409" })).toEqual([]);
    expect(searchPdfTablesFts('"miskin"* OR (DROP TABLE)')).toHaveLength(1);

    const stats = getPdfTableDbStats();
    expect(stats.available).toBe(true);
    expect(stats.publications).toBe(2);
    expect(stats.scannedPublications).toBe(1);
    expect(stats.tables).toBe(2);
    expect(stats.lowConfidenceTables).toBe(1);
  });

  it("persists background extraction jobs with claim, retry backoff, and completion states", () => {
    const key = "pub:test-job-1";
    expect(
      enqueuePdfJobDb({
        key,
        pdfUrl: "https://webapi.bps.go.id/download.php?f=test",
        pubTitle: "Publikasi Test 2025",
        domain: "6400",
        priority: 5,
      }),
    ).toBe(true);

    const claimed = claimNextPdfJobDb();
    expect(claimed?.pubKey).toBe(key);
    expect(claimed?.status).toBe("running");
    expect(claimed?.attempts).toBe(1);

    failPdfJobDb(key, "upstream timeout");
    expect(getPdfTableDbStats().jobs.queued).toBe(1);

    // Force immediate retry readiness and complete
    enqueuePdfJobDb({
      key,
      pdfUrl: "https://webapi.bps.go.id/download.php?f=test",
      pubTitle: "Publikasi Test 2025",
      force: true,
    });
    const reclaimed = claimNextPdfJobDb();
    expect(reclaimed?.pubKey).toBe(key);
    completePdfJobDb(key);

    const stats = getPdfTableDbStats();
    expect(stats.jobs.done).toBe(1);
    expect(stats.jobs.queued).toBe(0);
    expect(stats.jobs.running).toBe(0);
  });

  it("auto-migrates legacy JSON index records into SQLite on first read", () => {
    const officialUrl = "https://balikpapankota.bps.go.id/id/publication/2025/test.html";
    const key = buildPdfIndexKey({ officialUrl });
    const legacyRecord = {
      key,
      pubTitle: "Kota Balikpapan Dalam Angka 2025",
      domain: "6471",
      officialUrl,
      totalPages: 200,
      summary: "1 tabel legacy",
      catalog: [{ number: "1.1", title: "Luas Wilayah", pdfPage: 12, extracted: true }],
      tables: [
        {
          id: "bpn-1-1",
          title: "Tabel 1.1 Luas Wilayah Balikpapan (Hal. PDF 12)",
          domain: "6471",
          source: "publication-pdf" as const,
          headers: ["Kecamatan", "Luas"],
          rows: [["Balikpapan Timur", "137,15"]],
        },
      ],
      matchedPageNumbers: [12],
      indexedAt: new Date().toISOString(),
    };
    const digest = createHash("sha256").update(key).digest("hex");
    fs.writeFileSync(path.join(tmpDir, `${digest}.json`), JSON.stringify(legacyRecord), "utf8");

    const loaded = getIndexedPdfTables({ officialUrl });
    expect(loaded?.tables).toHaveLength(1);
    expect(getPublicationFromDb(key)?.tables).toHaveLength(1);
    expect(searchPdfTablesFts("balikpapan luas")).toHaveLength(1);
  });

  it("prioritizes newest publications first in computePublicationPriority and queue claiming", () => {
    expect(computePublicationPriority({ title: "A 2024", rl_date: "2026-12-01" })).toBe(202612);
    expect(computePublicationPriority({ title: "B 2026", rl_date: "2026-02-28" })).toBe(202602);
    expect(computePublicationPriority({ title: "C 2025" })).toBe(202500);
    expect(computePublicationPriority({ title: "Tanpa Tahun" })).toBe(0);

    enqueuePdfJobDb({
      key: "pub:old-2023",
      pdfUrl: "https://webapi.bps.go.id/download.php?f=old",
      pubTitle: "Publikasi 2023",
      priority: computePublicationPriority({ title: "Publikasi 2023", rl_date: "2023-02-28" }),
    });
    enqueuePdfJobDb({
      key: "pub:new-2026",
      pdfUrl: "https://webapi.bps.go.id/download.php?f=new",
      pubTitle: "Publikasi 2026",
      priority: computePublicationPriority({ title: "Publikasi 2026", rl_date: "2026-11-15" }),
    });

    expect(claimNextPdfJobDb()?.pubKey).toBe("pub:new-2026");
    expect(claimNextPdfJobDb()?.pubKey).toBe("pub:old-2023");
  });
});
