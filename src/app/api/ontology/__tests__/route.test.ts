import { describe, expect, it } from "vitest";
import { BPS_ONTOLOGY_CONCEPTS } from "@/lib/bps/ontology";
import { GET } from "../route";

describe("GET /api/ontology", () => {
  it("exports SKOS JSON-LD by default", async () => {
    const res = await GET(new Request("http://localhost:3050/api/ontology"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/ld+json");

    const body = (await res.json()) as {
      "@type": string;
      "@graph": unknown[];
    };
    expect(body["@type"]).toBe("skos:ConceptScheme");
    expect(body["@graph"].length).toBe(BPS_ONTOLOGY_CONCEPTS.length);
  });

  it("exports W3C SKOS Turtle with attachment header when download=1", async () => {
    const res = await GET(
      new Request("http://localhost:3050/api/ontology?format=turtle&download=1"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/turtle");
    expect(res.headers.get("content-disposition")).toContain("bps-ontology.ttl");

    const text = await res.text();
    expect(text).toContain("@prefix skos:");
    expect(text).toContain("bps:gini_ratio");
    expect(text).toContain("bps:neet");
  });

  it("resolves user query via ?q= parameter", async () => {
    const res = await GET(
      new Request("http://localhost:3050/api/ontology?q=daya%20beli%20petani"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      activated: boolean;
      matches: Array<{ id: string }>;
      stats: { totalConcepts: number };
    };
    expect(body.activated).toBe(true);
    expect(body.matches[0]?.id).toBe("bps:ntp");
    expect(body.stats.totalConcepts).toBe(BPS_ONTOLOGY_CONCEPTS.length);
  });

  it("returns summary with classification categories and hides sqlitePath when summary=1", async () => {
    const res = await GET(
      new Request("http://localhost:3050/api/ontology?summary=1"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      stats: Record<string, unknown>;
      kbli2025Categories: unknown[];
      kbji2026Groups: unknown[];
    };
    expect(body.stats).toBeDefined();
    expect("sqlitePath" in body.stats).toBe(false);
    expect(Array.isArray(body.kbli2025Categories)).toBe(true);
    expect(Array.isArray(body.kbji2026Groups)).toBe(true);
  });

  it("rejects unsupported export format with HTTP 400", async () => {
    const res = await GET(
      new Request("http://localhost:3050/api/ontology?format=xml"),
    );
    expect(res.status).toBe(400);
  });
});
