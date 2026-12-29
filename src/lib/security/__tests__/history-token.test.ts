import { createHash } from "node:crypto";
import { decodeJwt, SignJWT } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  signHistoryToken,
  verifyHistorySession,
  verifyHistoryToken,
  type ConversationWorkingMemory,
} from "@/lib/security/history-token";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";

describe("Signed history token with structured working memory", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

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

  it("sanitizes oversized or malformed pendingData so signed tokens never fail strict verification", async () => {
    const dirtyPending = {
      concept: `bps:inflasi ${"x".repeat(120)}`,
      region: `Kalimantan Timur ${"y".repeat(200)}`,
      frequency: "bulan".repeat(10),
      basis: "y-on-y".repeat(15),
      year: "99999",
      period: "November".repeat(10),
      latest: false,
      injectedField: "must-be-stripped",
    } as unknown as NonNullable<ConversationWorkingMemory["pendingData"]>;

    const token = await signHistoryToken([{ role: "user", content: "inflasi" }], {
      activeTopic: "Inflasi",
      pendingData: dirtyPending,
    });

    const session = await verifyHistorySession(token);
    expect(session).not.toBeNull();
    expect(session?.memory?.pendingData?.concept.length).toBeLessThanOrEqual(80);
    expect(session?.memory?.pendingData?.region?.length).toBeLessThanOrEqual(120);
    expect(session?.memory?.pendingData?.frequency?.length).toBeLessThanOrEqual(24);
    expect(session?.memory?.pendingData?.basis?.length).toBeLessThanOrEqual(40);
    expect(session?.memory?.pendingData?.year).toBeUndefined();
    expect(session?.memory?.pendingData?.period?.length).toBeLessThanOrEqual(24);
    expect(session?.memory?.pendingData?.latest).toBe(false);
    expect(Object.keys(session?.memory?.pendingData ?? {})).not.toContain("injectedField");
  });

  it("compacts assistant turns, enforces 3-turn sliding window, and stays well under 32 KB body budget", async () => {
    const turns = Array.from({ length: 10 }, (_, idx) => ({
      role: idx % 2 === 0 ? "user" : "assistant",
      content:
        idx % 2 === 0
          ? `Pertanyaan panjang nomor ${idx} ${"a".repeat(1900)}`
          : `Ringkasan jawaban nomor ${idx} ${"b".repeat(1500)}\n\n### Sumber BPS\n- Tautan boilerplate panjang ${"c".repeat(500)}`,
    }));

    const token = await signHistoryToken(turns, {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2024", "2025"],
      activeTopic: "Inflasi",
      activeIndicators: ["Inflasi", "IHK", "Inflasi Inti"],
      recentTableIds: ["tbl-1", "tbl-2", "tbl-3"],
      comparisonDomainIds: ["6400", "6300", "6400", "bad", "3200"],
      recentTopics: [
        { topic: "Kemiskinan", domainId: "6400", years: ["2025"], recentTableIds: ["tbl-m1"] },
        { topic: "Pengangguran", domainId: "0000", years: ["2024"], recentTableIds: ["tbl-t1"] },
        { topic: "IPM", domainId: "3200", years: ["2025"] },
      ],
    });

    const session = await verifyHistorySession(token);
    expect(session?.turns).toHaveLength(6);
    expect(session?.turns[0]?.content.startsWith("Pertanyaan panjang nomor 4")).toBe(true);
    const assistantTurns = session?.turns.filter((t) => t.role === "assistant") ?? [];
    expect(assistantTurns).toHaveLength(3);
    for (const turn of assistantTurns) {
      expect(turn.content.length).toBeLessThanOrEqual(1000);
      expect(turn.content).not.toContain("### Sumber BPS");
    }
    expect(session?.memory?.comparisonDomainIds).toEqual(["6400", "6300", "3200"]);

    // Worst-case POST /api/chat JSON body with 3 user fallback turns + 2000-char message + token stays < 32 KB
    const simulatedBody = JSON.stringify({
      message: "x".repeat(2000),
      history: [0, 1, 2].map((i) => ({
        id: `u-${i}`,
        role: "user",
        content: "u".repeat(2000),
        createdAt: "2026-12-29T00:00:00Z",
      })),
      historyToken: token,
    });
    expect(Buffer.byteLength(simulatedBody, "utf8")).toBeLessThan(32 * 1024);
  });

  it("drops single-item comparisonDomainIds and rejects expired, oversized, or wrong-key tokens", async () => {
    const secretA = createEphemeralTestCredential("hmacA");
    const secretB = createEphemeralTestCredential("hmacB");
    vi.stubEnv("SESSION_HMAC_SECRET", secretA);

    const singleCompToken = await signHistoryToken([{ role: "user", content: "Inflasi" }], {
      activeTopic: "Inflasi",
      comparisonDomainIds: ["6400"],
    });
    const verified = await verifyHistorySession(singleCompToken);
    expect(verified?.memory?.comparisonDomainIds).toBeUndefined();

    // Rotating signing secret invalidates old token cleanly
    vi.stubEnv("SESSION_HMAC_SECRET", secretB);
    expect(await verifyHistorySession(singleCompToken)).toBeNull();

    // Expired JWT is rejected
    const expiredJwt = await new SignJWT({
      turns: [{ role: "user", content: "Inflasi" }],
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer("allstats-desk")
      .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(new Uint8Array(createHash("sha256").update(secretB).digest()));
    expect(await verifyHistorySession(expiredJwt)).toBeNull();

    // Non-string, blank, and >32 KB tokens are rejected
    expect(await verifyHistorySession(null)).toBeNull();
    expect(await verifyHistorySession("")).toBeNull();
    expect(await verifyHistorySession("a".repeat(33_000))).toBeNull();
  });
});
