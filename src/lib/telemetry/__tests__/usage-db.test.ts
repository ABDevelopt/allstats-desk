import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  classifyUserAgent,
  deleteFeedbackDb,
  getUsageSummaryDb,
  getVisitLogsDb,
  maskQueryPii,
  recordFeedbackDb,
  recordSearchDb,
  recordVisitDb,
  resetUsageDbForTest,
  sanitizeReferrerHost,
  sanitizeVisitPath,
} from "../usage-db";

describe("usage-db telemetry store", () => {
  let tmpDir = "";
  let prevPath: string | undefined;

  beforeEach(() => {
    prevPath = process.env.USAGE_DB_PATH;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "allstats-usage-db-"));
    process.env.USAGE_DB_PATH = path.join(tmpDir, "usage.sqlite");
    resetUsageDbForTest();
  });

  afterEach(() => {
    resetUsageDbForTest();
    if (prevPath === undefined) delete process.env.USAGE_DB_PATH;
    else process.env.USAGE_DB_PATH = prevPath;
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("masks NIK, email, and phone numbers while preserving statistical queries", () => {
    expect(
      maskQueryPii("cek nik 0000000000000001 email dummy@example.com hp 081234567890"),
    ).toBe("cek nik [nik] email [email] hp [telp]");
    expect(maskQueryPii("inflasi Kalimantan Timur 2025 3,58%")).toBe(
      "inflasi Kalimantan Timur 2025 3,58%",
    );
  });

  it("classifies devices and sanitizes visit paths/referrers", () => {
    expect(classifyUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe("mobile");
    expect(classifyUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("desktop");
    expect(classifyUserAgent("Googlebot/2.1")).toBe("bot");
    expect(sanitizeVisitPath("/ontology?concept=bps:ipm#top")).toBe("/ontology");
    expect(sanitizeReferrerHost("https://www.bps.go.id/id/news")).toBe("www.bps.go.id");
    expect(sanitizeReferrerHost("javascript:alert(1)")).toBeUndefined();
  });

  it("records visits, searches, and upsertable feedback into summary stats", () => {
    recordVisitDb({
      visitorHash: "hash-a",
      path: "/",
      referrerHost: "google.com",
      deviceGroup: "desktop",
    });
    recordVisitDb({
      visitorHash: "hash-a",
      path: "/ontology",
      deviceGroup: "desktop",
    });
    recordVisitDb({
      visitorHash: "hash-b",
      path: "/",
      deviceGroup: "mobile",
    });

    recordSearchDb({
      visitorHash: "hash-a",
      messageId: "msg-1",
      query: "Inflasi Kaltim 2025",
      responseText: "Inflasi y-on-y Kalimantan Timur tercatat 3,58%.",
      domainCode: "6400",
      mode: "gemini",
      durationMs: 1200,
      tableCount: 1,
      status: "ok",
    });
    recordSearchDb({
      visitorHash: "hash-b",
      messageId: "msg-err",
      query: "inflasi kaltim 2025",
      domainCode: "6400",
      mode: "fallback",
      durationMs: 4000,
      tableCount: 0,
      status: "error",
    });

    recordFeedbackDb({
      visitorHash: "hash-a",
      messageId: "msg-1",
      rating: "like",
      query: "Inflasi Kaltim 2025",
      mode: "gemini",
    });
    // Toggling same messageId updates in place instead of duplicating
    recordFeedbackDb({
      visitorHash: "hash-a",
      messageId: "msg-1",
      rating: "dislike",
      query: "Inflasi Kaltim 2025",
      mode: "gemini",
    });
    recordFeedbackDb({
      visitorHash: "hash-b",
      messageId: "msg-2",
      rating: "like",
      query: "IPM PPU 2025",
    });

    const summary = getUsageSummaryDb(30);
    expect(summary.available).toBe(true);
    expect(summary.totals.visits).toBe(3);
    expect(summary.totals.uniqueVisitors).toBe(2);
    expect(summary.totals.searches).toBe(2);
    expect(summary.totals.errorSearches).toBe(1);
    expect(summary.totals.avgDurationMs).toBe(2600);
    expect(summary.totals.likes).toBe(1);
    expect(summary.totals.dislikes).toBe(1);
    expect(summary.topKeywords[0]).toEqual({ keyword: "inflasi kaltim 2025", count: 2 });
    const joinedRow = summary.recentSearches.find((r) => r.messageId === "msg-1");
    expect(joinedRow?.responseText).toContain("3,58%");
    expect(joinedRow?.feedback).toBe("dislike");

    expect(deleteFeedbackDb("hash-b", "msg-2")).toBe(true);
    expect(getUsageSummaryDb(30).totals.likes).toBe(0);
  });

  it("migrates legacy search_logs schema without message_id or response_text cleanly", () => {
    const dbPath = process.env.USAGE_DB_PATH!;
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE search_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        visitor_hash TEXT NOT NULL,
        query_text TEXT NOT NULL,
        domain_code TEXT,
        mode TEXT,
        active_skill TEXT,
        duration_ms INTEGER,
        table_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ok',
        created_at INTEGER NOT NULL
      );
      INSERT INTO search_logs (visitor_hash, query_text, created_at)
      VALUES ('legacy-hash', 'data kemiskinan kaltim', ${Date.now()});
    `);
    legacy.close();

    expect(
      recordSearchDb({
        visitorHash: "new-hash",
        messageId: "m-new-1",
        query: "inflasi nasional",
        responseText: "Inflasi tercatat 3,01%.",
        status: "ok",
      }),
    ).toBe(true);

    const summary = getUsageSummaryDb(30);
    expect(summary.available).toBe(true);
    expect(summary.totals.searches).toBe(2);
    expect(summary.recentSearches.some((r) => r.queryText === "data kemiskinan kaltim")).toBe(true);
    expect(summary.recentSearches.some((r) => r.responseText === "Inflasi tercatat 3,01%.")).toBe(true);
  });

  it("filters, paginates, excludes bots, and summarizes daily visit logs safely", () => {
    recordVisitDb({
      visitorHash: "abcdef1234567890",
      path: "/",
      referrerHost: "google.com",
      deviceGroup: "desktop",
    });
    recordVisitDb({
      visitorHash: "abcdef1234567890",
      path: "/ontology",
      deviceGroup: "desktop",
    });
    recordVisitDb({
      visitorHash: "1122334455667788",
      path: "/help",
      referrerHost: "www.bps.go.id",
      deviceGroup: "mobile",
    });
    recordVisitDb({
      visitorHash: "9988776655443322",
      path: "/",
      deviceGroup: "bot",
    });

    const humanOnly = getVisitLogsDb({ days: 7, excludeBots: true, page: 1, pageSize: 2 });
    expect(humanOnly.available).toBe(true);
    expect(humanOnly.totals.visits).toBe(3);
    expect(humanOnly.totals.uniqueVisitors).toBe(2);
    expect(humanOnly.totals.botVisits).toBe(1);
    expect(humanOnly.totals.directVisits).toBe(1);
    expect(humanOnly.dailyVisits).toHaveLength(7);
    expect(humanOnly.dailyVisits.at(-1)?.visits).toBe(3);
    expect(humanOnly.totalRows).toBe(3);
    expect(humanOnly.totalPages).toBe(2);
    expect(humanOnly.rows).toHaveLength(2);
    expect(humanOnly.rows.every((r) => r.visitorId.length === 8)).toBe(true);
    expect(humanOnly.topReferrers.some((r) => r.referrerHost === "langsung" && r.count === 1)).toBe(true);
    expect(humanOnly.deviceBreakdown.some((d) => d.deviceGroup === "bot" && d.count === 1)).toBe(true);

    // Search matches visitorId prefix and escapes SQL LIKE wildcards safely
    const byVisitor = getVisitLogsDb({ days: 7, search: "11223344" });
    expect(byVisitor.totalRows).toBe(1);
    expect(byVisitor.rows[0]?.path).toBe("/help");

    const wildcard = getVisitLogsDb({ days: 7, search: "%" });
    expect(wildcard.totalRows).toBe(0);

    const mobileOnly = getVisitLogsDb({ days: 7, device: "mobile", path: "/help" });
    expect(mobileOnly.totalRows).toBe(1);
    expect(mobileOnly.rows[0]?.deviceGroup).toBe("mobile");
  });
});
