import { decodeJwt } from "jose";
import { describe, expect, it } from "vitest";
import {
  signHistoryToken,
  verifyHistorySession,
  verifyHistoryToken,
} from "@/lib/security/history-token";

describe("Signed history token with structured working memory", () => {
  it("signs and verifies conversation turns alongside structured working memory and 30d TTL", async () => {
    const token = await signHistoryToken(
      [
        { role: "user", content: "Kemiskinan Penajam Paser Utara 2025" },
        { role: "assistant", content: "Persentase penduduk miskin PPU 2025 adalah 6,45%." },
      ],
      {
        activeDomainId: "6409",
        activeDomainName: "Kab. Penajam Paser Utara",
        activeYears: ["2024", "2025"],
        activeTopic: "kemiskinan",
        activeIndicators: ["kemiskinan", "Kemiskinan"],
        recentTableIds: ["tbl-1", "tbl-2"],
        topicSummary: "Topik: kemiskinan | Wilayah: Kab. Penajam Paser Utara (6409) | Tahun: 2024, 2025",
        recentTopics: [
          {
            topic: "inflasi",
            domainId: "6400",
            domainName: "Kalimantan Timur",
            years: ["2024"],
            recentTableIds: ["tbl-inf-1"],
            updatedAt: 1_750_000_000_000,
          },
          { topic: "Inflasi", domainId: "invalid" }, // duplicate case-insensitive -> dropped
          { topic: "pengangguran", years: ["99", "2025"] },
          { topic: "pertumbuhan ekonomi", domainId: "0000" },
          { topic: "ekspor" }, // exceeds max 3 -> dropped
        ],
      },
    );

    const claims = decodeJwt(token);
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(30 * 24 * 60 * 60);

    const session = await verifyHistorySession(token);
    expect(session).not.toBeNull();
    expect(session?.turns).toHaveLength(2);
    expect(session?.memory?.activeDomainId).toBe("6409");
    expect(session?.memory?.activeDomainName).toBe("Kab. Penajam Paser Utara");
    expect(session?.memory?.activeYears).toEqual(["2024", "2025"]);
    expect(session?.memory?.activeIndicators).toEqual(["kemiskinan"]);
    expect(session?.memory?.recentTopics).toHaveLength(3);
    expect(session?.memory?.recentTopics?.[0]).toEqual({
      topic: "inflasi",
      domainId: "6400",
      domainName: "Kalimantan Timur",
      years: ["2024"],
      recentTableIds: ["tbl-inf-1"],
      updatedAt: 1_750_000_000_000,
    });
    expect(session?.memory?.recentTopics?.[1]?.years).toEqual(["2025"]);
    expect(session?.memory?.recentTopics?.[2]?.topic).toBe("pertumbuhan ekonomi");

    // Backward-compatible helper still returns turns array
    const turnsOnly = await verifyHistoryToken(token);
    expect(turnsOnly).toHaveLength(2);
  });

  it("sanitizes invalid domain IDs/years and rejects tampered tokens", async () => {
    const token = await signHistoryToken(
      [{ role: "user", content: "Inflasi" }],
      {
        activeDomainId: "invalid-domain",
        activeYears: ["99", "2025", "abcd"],
        activeTopic: "inflasi",
      },
    );

    const session = await verifyHistorySession(token);
    expect(session?.memory?.activeDomainId).toBeUndefined();
    expect(session?.memory?.activeYears).toEqual(["2025"]);
    expect(session?.memory?.activeTopic).toBe("inflasi");

    // Tampered token must fail verification
    const tampered = `${token.slice(0, -4)}AAAA`;
    expect(await verifyHistorySession(tampered)).toBeNull();
  });
});
