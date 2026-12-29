import { describe, expect, it } from "vitest";
import {
  deriveThreadTitle,
  listThreads,
  summarizePayloadCompact,
} from "@/lib/chat/history-db";
import {
  sanitizeStoredMessage,
  sanitizeStoredPayload,
} from "@/lib/chat/storage-sanitize";
import type { AgentResponsePayload, ChatMessage } from "@/lib/bps/types";

describe("Chat storage sanitization & history helpers", () => {
  it("sanitizes stored payload, strips unsafe URLs, and preserves valid BPS tables/sources", () => {
    const clean = sanitizeStoredPayload({
      answer: "Persentase penduduk miskin Kaltim 2025 sebesar 5,78%.",
      mode: "gemini",
      preferredTab: "sources",
      tables: [
        {
          id: "tbl-1",
          title: "Penduduk Miskin Kaltim",
          domain: "6400",
          source: "webapi",
          headers: ["Wilayah", "2025"],
          rows: [["PPU", 6.45]],
          officialUrl: "https://kaltim.bps.go.id/id/statistics-table/1/MQ==/test.html",
          excelUrl: "javascript:alert(1)",
        },
      ],
      charts: [],
      resources: [],
      sources: [
        {
          id: "tbl-1",
          title: "Penduduk Miskin Kaltim",
          sourceType: "webapi",
          resourceType: "table",
          url: "https://kaltim.bps.go.id/id/statistics-table/1/MQ==/test.html",
        },
        {
          id: "bad-url",
          title: "External Link",
          sourceType: "scraper",
          resourceType: "search",
          url: "https://evil.example.com/phish",
        },
      ],
    });

    expect(clean).toBeDefined();
    expect(clean?.preferredTab).toBe("sources");
    expect(clean?.tables).toHaveLength(1);
    expect(clean?.tables[0]?.officialUrl).toBe(
      "https://kaltim.bps.go.id/id/statistics-table/1/MQ==/test.html",
    );
    expect(clean?.tables[0]?.excelUrl).toBeUndefined();
    expect(clean?.sources).toHaveLength(2);
    expect(clean?.sources[0]?.url).toContain("kaltim.bps.go.id");
    expect(clean?.sources[1]?.url).toBeUndefined();
  });

  it("sanitizes stored messages and rejects malformed entries", () => {
    expect(sanitizeStoredMessage(null)).toBeNull();
    expect(sanitizeStoredMessage({ id: "m1", role: "system", content: "hack" })).toBeNull();

    const valid = sanitizeStoredMessage({
      id: "m-user-1",
      role: "user",
      content: "Data inflasi Kalimantan Timur",
      createdAt: "2026-12-07T00:00:00Z",
    });
    expect(valid?.id).toBe("m-user-1");
    expect(valid?.role).toBe("user");
  });

  it("derives concise thread titles and compact payload summaries", () => {
    const msgs: ChatMessage[] = [
      {
        id: "u1",
        role: "user",
        content: "   Persentase penduduk miskin Kabupaten Penajam Paser Utara tahun 2025   ",
        createdAt: "2026-12-07T00:00:00Z",
      },
    ];
    expect(deriveThreadTitle(msgs)).toBe(
      "Persentase penduduk miskin Kabupaten Penajam Paser Utara tahun 2025",
    );

    const payload: AgentResponsePayload = {
      answer: "Ringkasan",
      tables: [
        {
          id: "t1",
          title: "T1",
          domain: "6409",
          source: "webapi",
          headers: ["A"],
          rows: [["1"]],
        },
      ],
      charts: [
        {
          id: "c1",
          title: "C1",
          xAxisKey: "period",
          seriesKeys: [{ key: "v", label: "V" }],
          data: [{ period: "2025", v: 1 }],
        },
      ],
      resources: [],
      sources: [
        {
          title: "S1",
          sourceType: "webapi",
          resourceType: "table",
        },
      ],
      mode: "fallback",
    };
    expect(summarizePayloadCompact(payload)).toBe("1 tabel, 1 grafik, 1 sumber");
  });

  it("preserves valid relatedConcepts and drops malformed entries across storage roundtrips", () => {
    const clean = sanitizeStoredPayload({
      answer: "Kemiskinan dihitung dari Garis Kemiskinan.",
      mode: "gemini",
      tables: [],
      charts: [],
      resources: [],
      sources: [],
      relatedConcepts: [
        {
          id: "bps:kemiskinan",
          label: "Kemiskinan",
          domain: "poverty-welfare",
          summary: "Penduduk dengan pengeluaran di bawah Garis Kemiskinan.",
          confusedWith: ["Ketimpangan (Gini Ratio)"],
        },
        { id: "missing-label" },
        { label: "Missing ID" },
        null,
      ],
    });

    expect(clean?.relatedConcepts).toEqual([
      {
        id: "bps:kemiskinan",
        label: "Kemiskinan",
        domain: "poverty-welfare",
        summary: "Penduduk dengan pengeluaran di bawah Garis Kemiskinan.",
        confusedWith: ["Ketimpangan (Gini Ratio)"],
      },
    ]);

    const capped = sanitizeStoredPayload({
      answer: "Banyak konsep",
      mode: "fallback",
      tables: [],
      charts: [],
      resources: [],
      sources: [],
      relatedConcepts: Array.from({ length: 15 }, (_, idx) => ({
        id: `bps:extra_${idx}`,
        label: `Konsep Ekstra ${idx}`,
      })),
    });
    expect(capped?.relatedConcepts).toHaveLength(10);

    const protoPoison = JSON.parse(
      '{"answer":"Ok","mode":"fallback","tables":[],"charts":[],"resources":[],"sources":[],"relatedConcepts":[{"id":"bps:a","label":"A","__proto__":{"polluted":true}}]}',
    ) as Record<string, unknown>;
    const cleanPoison = sanitizeStoredPayload(protoPoison);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(cleanPoison?.relatedConcepts).toEqual([{ id: "bps:a", label: "A" }]);

    const msg = sanitizeStoredMessage({
      id: "m-assist-1",
      role: "assistant",
      content: "Ringkasan",
      createdAt: "2026-12-07T00:00:00Z",
      payload: clean,
    });
    expect(msg?.payload?.relatedConcepts).toHaveLength(1);
    expect(msg?.payload?.relatedConcepts?.[0]?.id).toBe("bps:kemiskinan");
  });

  it("returns empty thread list gracefully when IndexedDB is unavailable in Node", async () => {
    const threads = await listThreads();
    expect(Array.isArray(threads)).toBe(true);
  });

  it("sanitizes and preserves valid responseDurationMs while dropping invalid values", () => {
    const base = { answer: "Ok", mode: "fallback", tables: [], charts: [], resources: [], sources: [] };
    expect(sanitizeStoredPayload({ ...base, responseDurationMs: 2450.6 })?.responseDurationMs).toBe(2451);
    expect(sanitizeStoredPayload({ ...base, responseDurationMs: -10 })?.responseDurationMs).toBeUndefined();
    expect(sanitizeStoredPayload({ ...base, responseDurationMs: Number.NaN })?.responseDurationMs).toBeUndefined();
    expect(sanitizeStoredPayload({ ...base, responseDurationMs: 999_999 })?.responseDurationMs).toBeUndefined();
  });

  it("preserves assistant feedback values and drops invalid or user-role feedback", () => {
    const liked = sanitizeStoredMessage({
      id: "m-a-1",
      role: "assistant",
      content: "Ringkasan",
      createdAt: "2026-12-29T00:00:00Z",
      feedback: "like",
    });
    expect(liked?.feedback).toBe("like");

    const disliked = sanitizeStoredMessage({
      id: "m-a-2",
      role: "assistant",
      content: "Ringkasan",
      createdAt: "2026-12-29T00:00:00Z",
      feedback: "dislike",
    });
    expect(disliked?.feedback).toBe("dislike");

    const invalid = sanitizeStoredMessage({
      id: "m-a-3",
      role: "assistant",
      content: "Ringkasan",
      createdAt: "2026-12-29T00:00:00Z",
      feedback: "love",
    });
    expect(invalid?.feedback).toBeUndefined();

    const userMsg = sanitizeStoredMessage({
      id: "m-u-1",
      role: "user",
      content: "Pertanyaan",
      createdAt: "2026-12-29T00:00:00Z",
      feedback: "like",
    });
    expect(userMsg?.feedback).toBeUndefined();
  });
});
