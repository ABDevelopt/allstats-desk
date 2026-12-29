import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildPdfIndexKey,
  enqueuePdfTablePreindex,
  filterIndexedTablesByQuery,
  getIndexedPdfTables,
  getPdfPreindexStatus,
  mergeTablesIntoPdfIndex,
  resetPdfTableIndexForTest,
  saveIndexedPdfTables,
} from "../pdf-table-index";

describe("pdf-table-index", () => {
  let tmpDir = "";
  let prevDir: string | undefined;

  beforeEach(() => {
    prevDir = process.env.PDF_TABLE_INDEX_DIR;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "allstats-pdf-idx-"));
    process.env.PDF_TABLE_INDEX_DIR = tmpDir;
    resetPdfTableIndexForTest();
  });

  afterEach(() => {
    resetPdfTableIndexForTest();
    if (prevDir === undefined) delete process.env.PDF_TABLE_INDEX_DIR;
    else process.env.PDF_TABLE_INDEX_DIR = prevDir;
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("produces stable canonical keys ignoring rotating download.php tokens when officialUrl or pubId exists", () => {
    const k1 = buildPdfIndexKey({
      officialUrl: "https://purbalinggakab.bps.go.id/id/publication/2026/02/28/abc/purbalingga-dalam-angka-2026.html",
      pdfUrl: "https://webapi.bps.go.id/download.php?f=TOKEN_1",
    });
    const k2 = buildPdfIndexKey({
      officialUrl: "https://purbalinggakab.bps.go.id/id/publication/2026/02/28/abc/purbalingga-dalam-angka-2026.html",
      pdfUrl: "https://webapi.bps.go.id/download.php?f=TOKEN_2",
    });
    expect(k1).toBe(k2);
    expect(k1).toContain("purbalinggakab.bps.go.id");
  });

  it("persists records atomically on disk and merges new per-page tables without losing old ones", async () => {
    const input = {
      officialUrl: "https://surabayakota.bps.go.id/id/publication/2026/06/30/b080/ipm-2025.html",
    };
    const key = buildPdfIndexKey(input);
    const saved = await saveIndexedPdfTables({
      key,
      pubTitle: "IPM Kota Surabaya 2025",
      domain: "3578",
      officialUrl: input.officialUrl,
      totalPages: 51,
      summary: "1 tabel terindeks.",
      catalog: [
        { number: "3.2", title: "IPM Menurut Komponen", pdfPage: 29, extracted: true },
        { number: "4.1", title: "UHH Kota Surabaya", pdfPage: 35, extracted: false },
      ],
      tables: [
        {
          id: "pdf-ipm-29",
          title: "Tabel 3.2 IPM Menurut Komponen (Hal. PDF 29)",
          domain: "3578",
          source: "publication-pdf",
          headers: ["Komponen", "2025"],
          rows: [["IPM", "85,65"]],
        },
      ],
      matchedPageNumbers: [29],
      indexedAt: new Date().toISOString(),
    });
    expect(saved).toBe(true);

    // Clear memory to force disk reload
    resetPdfTableIndexForTest();
    const reloaded = getIndexedPdfTables(input);
    expect(reloaded?.tables).toHaveLength(1);
    expect(reloaded?.totalPages).toBe(51);

    await mergeTablesIntoPdfIndex({
      keyInput: input,
      pubTitle: "IPM Kota Surabaya 2025",
      domain: "3578",
      officialUrl: input.officialUrl,
      totalPages: 51,
      incomingTables: [
        {
          id: "pdf-ipm-35",
          title: "Tabel 4.1 UHH Kota Surabaya (Hal. PDF 35)",
          domain: "3578",
          source: "publication-pdf",
          headers: ["Tahun", "UHH"],
          rows: [["2025", "76,34"]],
        },
      ],
      matchedPageNumbers: [35],
    });

    const merged = getIndexedPdfTables(input);
    expect(merged?.tables).toHaveLength(2);
    expect(merged?.catalog.every((c) => c.extracted)).toBe(true);
    expect(
      filterIndexedTablesByQuery(merged!.tables, "UHH", "IPM Kota Surabaya 2025"),
    ).toHaveLength(1);
    expect(
      filterIndexedTablesByQuery(merged!.tables, "kelapa sawit", "IPM Kota Surabaya 2025"),
    ).toEqual([]);
  });

  it("enqueues background pre-indexing without blocking and deduplicates concurrent jobs", async () => {
    const input = {
      officialUrl: "https://purbalinggakab.bps.go.id/id/publication/2026/02/28/xyz/dda-2026.html",
      pdfUrl: "https://webapi.bps.go.id/download.php?f=dummy",
      pubTitle: "Kabupaten Purbalingga Dalam Angka 2026",
      domain: "3303",
    };
    const key = buildPdfIndexKey(input);
    let runs = 0;

    const status1 = enqueuePdfTablePreindex({
      ...input,
      runner: async () => {
        runs += 1;
        await new Promise((r) => setTimeout(r, 25));
        return {
          key,
          pubTitle: input.pubTitle,
          domain: "3303",
          officialUrl: input.officialUrl,
          totalPages: 420,
          summary: "Indeks siap.",
          catalog: [],
          tables: [],
          matchedPageNumbers: [],
          indexedAt: new Date().toISOString(),
        };
      },
    });
    const status2 = enqueuePdfTablePreindex({
      ...input,
      runner: async () => {
        runs += 1;
        return null;
      },
    });

    expect(status1).toBe("indexing");
    expect(status2).toBe("indexing");
    expect(getPdfPreindexStatus(input)).toBe("indexing");

    await vi.waitFor(
      () => {
        expect(getPdfPreindexStatus(input)).toBe("indexed");
      },
      { timeout: 2000, interval: 15 },
    );
    expect(runs).toBe(1);
    expect(getIndexedPdfTables(input)?.totalPages).toBe(420);
  });

  it("rejects unsafe officialUrl/pdfUrl in buildPdfIndexKey and drops unsafe officialUrl on save", async () => {
    expect(buildPdfIndexKey({ officialUrl: "javascript:alert(1)" })).toBe("");
    expect(buildPdfIndexKey({ officialUrl: "https://evil.example/pub.html" })).toBe("");
    expect(buildPdfIndexKey({ pdfUrl: "https://evil.example/file.pdf" })).toBe("");

    const key = buildPdfIndexKey({ pubId: "pub-safe-1" });
    expect(key).toBe("pub:pub-safe-1");
    await saveIndexedPdfTables({
      key,
      pubTitle: "Publikasi Uji",
      domain: "0000",
      officialUrl: "javascript:alert(1)",
      totalPages: 1,
      summary: "ok",
      catalog: [],
      tables: [],
      matchedPageNumbers: [],
      indexedAt: new Date().toISOString(),
    });
    expect(getIndexedPdfTables({ pubId: "pub-safe-1" })?.officialUrl).toBeUndefined();
  });

  it("bounds the pending background pre-index queue", () => {
    let accepted = 0;
    for (let i = 0; i < 40; i += 1) {
      const status = enqueuePdfTablePreindex({
        pubId: `queue-cap-${i}`,
        pdfUrl: "https://webapi.bps.go.id/download.php?f=dummy",
        pubTitle: `Pub ${i}`,
        runner: async () => new Promise(() => {}),
      });
      if (status === "indexing") accepted += 1;
    }
    expect(accepted).toBeLessThanOrEqual(25);
  });
});
