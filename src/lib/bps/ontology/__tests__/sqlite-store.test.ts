import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/ontology/route";
import { executeAgentTool } from "@/lib/agent/tools";
import { resolveBpsOntology } from "../index";
import {
  getOntologyStoreStats,
  lookupBpsKnowledge,
  parseClassificationQuery,
  resolveBpsClassification,
} from "../sqlite-store";

describe("Full-Scale BPS Ontology SQLite FTS5 Store (Contract B)", () => {
  it("loads the compiled SQLite warehouse with Tier 1 standards and KBLI 2025 / KBJI 2026", () => {
    const stats = getOntologyStoreStats();
    expect(stats.sqliteAvailable).toBe(true);
    expect(stats.coreConcepts).toBeGreaterThanOrEqual(90);
    expect(stats.totalSqliteConcepts).toBeGreaterThanOrEqual(5000);
    expect(stats.totalClassificationItems).toBeGreaterThanOrEqual(5000);
    expect(stats.byScheme.kbli2025).toBeGreaterThanOrEqual(1600);
    expect(stats.byScheme.kbji2026).toBeGreaterThanOrEqual(2500);
    expect(stats.byScheme.sdsn).toBeGreaterThanOrEqual(1500);
  });

  it("resolves KBLI 2025 (22 categories A-V & 5-digit codes) with KBLI 2020 correspondence", () => {
    const coal = resolveBpsClassification("KBLI 05101");
    expect(coal.storeAvailable).toBe(true);
    expect(coal.detectedScheme).toBe("kbli2025");
    expect(coal.exactMatch?.code).toBe("05101");
    expect(coal.exactMatch?.label.toLowerCase()).toContain("batu bara");
    expect(coal.parent?.code).toBe("05");

    const catK = resolveBpsClassification("KBLI kategori K");
    expect(catK.exactMatch?.code).toBe("K");
    expect(catK.exactMatch?.label.toLowerCase()).toContain("telekomunikasi");
    expect(catK.exactMatch?.correspondsTo).toContain("kbli2020:J");

    const catV = resolveBpsClassification("KBLI kategori V");
    expect(catV.exactMatch?.code).toBe("V");
    expect(catV.exactMatch?.correspondsTo).toContain("kbli2020:U");
  });

  it("resolves KBJI 2026 6-digit occupation codes and natural-language classification search", () => {
    const kbjiExact = resolveBpsClassification("KBJI 0111.01");
    expect(kbjiExact.storeAvailable).toBe(true);
    expect(kbjiExact.detectedScheme).toBe("kbji2026");
    expect(kbjiExact.exactMatch?.code).toBe("0111.01");
    expect(kbjiExact.exactMatch?.label.toLowerCase()).toContain("panglima tni");
    expect(kbjiExact.parent?.code).toBe("0111");

    const textSearch = resolveBpsClassification("pertambangan batu bara", {
      scheme: "kbli2025",
    });
    expect(textSearch.matches.length).toBeGreaterThan(0);
    expect(textSearch.matches.some((m) => m.code === "05101")).toBe(true);
  });

  it("parses classification query patterns accurately", () => {
    expect(parseClassificationQuery("KBLI 47112")).toMatchObject({
      scheme: "kbli2025",
      code: "47112",
    });
    expect(parseClassificationQuery("KBJI 8342.01")).toMatchObject({
      scheme: "kbji2026",
      code: "8342.01",
    });
    expect(parseClassificationQuery("HS 1511")).toMatchObject({
      scheme: "hs",
      code: "1511",
    });
  });

  it("enforces Dual-Contract Separation: Tier 1/2 matches do NOT flip Tier 0 pass-through", () => {
    const longTailQuery = "panjang jalan kabupaten menurut kondisi";
    // Tier 0 MUST remain pass-through so Stage-2 Cross-Encoder keeps open-domain weights
    const tier0 = resolveBpsOntology(longTailQuery);
    expect(tier0.activated).toBe(false);

    // Contract B SQLite FTS5 still finds authoritative Tier 1 SDSN/SIRUSA metadata
    const tier1 = lookupBpsKnowledge(longTailQuery, { tiers: [1], includeTier0: false });
    expect(tier1.storeAvailable).toBe(true);
    expect(tier1.records.length).toBeGreaterThan(0);
  });

  it("exposes extended SQLite knowledge & classifications via GET /api/ontology and agent tool", async () => {
    const statsRes = await GET(new Request("http://localhost:3050/api/ontology?stats=1"));
    expect(statsRes.status).toBe(200);
    const statsBody = (await statsRes.json()) as { sqliteAvailable: boolean; totalSqliteConcepts: number };
    expect(statsBody.sqliteAvailable).toBe(true);
    expect(statsBody.totalSqliteConcepts).toBeGreaterThan(5000);

    const kbliRes = await GET(
      new Request("http://localhost:3050/api/ontology?code=05101&scheme=kbli2025"),
    );
    expect(kbliRes.status).toBe(200);
    const kbliBody = (await kbliRes.json()) as { exactMatch: { code: string; label: string } };
    expect(kbliBody.exactMatch.code).toBe("05101");

    const kbliCatKRes = await GET(
      new Request("http://localhost:3050/api/ontology?code=K&scheme=kbli2025"),
    );
    expect(kbliCatKRes.status).toBe(200);
    const kbliCatKBody = (await kbliCatKRes.json()) as {
      exactMatch: { code: string; label: string; correspondsTo: string[] };
    };
    expect(kbliCatKBody.exactMatch.code).toBe("K");
    expect(kbliCatKBody.exactMatch.correspondsTo).toContain("kbli2020:J");

    const toolOut = await executeAgentTool("resolve_bps_concept", {
      query: "KBLI 05101 pertambangan batu bara",
    });
    const cls = toolOut.classification as { exactMatch?: { code: string } } | undefined;
    expect(cls?.exactMatch?.code).toBe("05101");

    const surveyOut = await executeAgentTool("resolve_bps_concept", {
      query: "hasil sensus penduduk 2020",
    });
    expect(surveyOut.activated).toBe(true);
    const matches = surveyOut.matches as Array<{ id: string }>;
    expect(matches[0]?.id).toBe("bps:sensus_penduduk");
  });
});
