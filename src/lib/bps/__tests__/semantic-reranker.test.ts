import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildEnrichedRerankerQuery,
  computeHybridFusionScore,
  rerankCandidatesWithTransformer,
  setRerankerScorerForTest,
  sigmoid,
} from "../semantic-reranker";

describe("Layer 2: Transformer Cross-Encoder Semantic Reranker", () => {
  afterEach(() => {
    setRerankerScorerForTest(null);
    delete process.env.BPS_RERANKER_ENABLED;
    vi.restoreAllMocks();
  });

  it("maps raw logits monotonically to (0, 1) via sigmoid", () => {
    expect(sigmoid(-6)).toBeLessThan(0.01);
    expect(sigmoid(0)).toBeCloseTo(0.5, 5);
    expect(sigmoid(6)).toBeGreaterThan(0.99);
    expect(sigmoid(2)).toBeGreaterThan(sigmoid(-2));
  });

  it("enriches layman queries with canonical BPS ontology labels and leaves long-tail queries untouched", () => {
    expect(buildEnrichedRerankerQuery("daya beli petani")).toContain("Nilai Tukar Petani");
    expect(buildEnrichedRerankerQuery("produksi buah durian kaltim")).toBe(
      "produksi buah durian kaltim",
    );
  });

  it("fuses Stage-1 heuristic/recency/domain scores with Stage-2 Cross-Encoder scores", async () => {
    const score = computeHybridFusionScore(0.95, {
      heuristicScore: 0.8,
      recencyScore: 1.0,
      domainTierScore: 0.5,
    });
    // 0.55*0.95 + 0.25*0.8 + 0.14*1.0 + 0.06*0.5 = 0.5225 + 0.2 + 0.14 + 0.03 = 0.8925
    expect(score).toBeCloseTo(0.8925, 4);

    const mockScorer = vi.fn(async (_q: string, docs: string[]) =>
      docs.map((d) => (d.includes("Lapangan Usaha") ? 0.96 : 0.15)),
    );
    setRerankerScorerForTest(mockScorer);

    const candidates = [
      { id: "implisit", text: "Indeks Harga Implisit PDRB", h: 0.75, r: 0.9, d: 0.5 },
      { id: "lpe", text: "Laju Pertumbuhan PDRB Menurut Lapangan Usaha", h: 0.72, r: 0.9, d: 0.5 },
    ];

    const reranked = await rerankCandidatesWithTransformer(candidates, {
      query: "pertumbuhan ekonomi menurut sektor",
      getStage1: (c) => ({
        text: c.text,
        heuristicScore: c.h,
        recencyScore: c.r,
        domainTierScore: c.d,
      }),
    });

    expect(mockScorer).toHaveBeenCalledTimes(1);
    expect(reranked[0].id).toBe("lpe");
  });

  it("caps cross-encoder evaluation to maxCandidates (default 12) and preserves tail order", async () => {
    const mockScorer = vi.fn(async (_q: string, docs: string[]) => docs.map(() => 0.6));
    setRerankerScorerForTest(mockScorer);

    const candidates = Array.from({ length: 20 }, (_, i) => ({
      id: `doc-${i}`,
      text: `Dokumen Statistik ${i}`,
    }));

    const reranked = await rerankCandidatesWithTransformer(candidates, {
      query: "kemiskinan",
      maxCandidates: 12,
      getStage1: (c) => ({
        text: c.text,
        heuristicScore: 0.8,
        recencyScore: 0.8,
        domainTierScore: 0.5,
      }),
    });

    expect(mockScorer).toHaveBeenCalledTimes(1);
    expect(mockScorer.mock.calls[0][1]).toHaveLength(12);
    expect(reranked).toHaveLength(20);
    expect(reranked[19].id).toBe("doc-19");
  });

  it("gracefully falls back to Stage-1 order on timeout or scorer exception", async () => {
    const slowScorer = vi.fn(
      async (_q: string, docs: string[]) =>
        new Promise<number[]>((resolve) =>
          setTimeout(() => resolve(docs.map(() => 0.9)), 200),
        ),
    );
    setRerankerScorerForTest(slowScorer);

    const items = [
      { id: "first", text: "Dokumen Pertama" },
      { id: "second", text: "Dokumen Kedua" },
    ];

    const timedOut = await rerankCandidatesWithTransformer(items, {
      query: "inflasi",
      timeoutMs: 25,
      getStage1: (c) => ({
        text: c.text,
        heuristicScore: 0.8,
        recencyScore: 0.8,
        domainTierScore: 0.5,
      }),
    });
    expect(timedOut.map((x) => x.id)).toEqual(["first", "second"]);

    // Exception fallback
    setRerankerScorerForTest(async () => {
      throw new Error("ONNX runtime OOM");
    });
    const errored = await rerankCandidatesWithTransformer(items, {
      query: "inflasi",
      getStage1: (c) => ({
        text: c.text,
        heuristicScore: 0.8,
        recencyScore: 0.8,
        domainTierScore: 0.5,
      }),
    });
    expect(errored.map((x) => x.id)).toEqual(["first", "second"]);
  });

  it("skips cross-encoder completely when BPS_RERANKER_ENABLED=false", async () => {
    process.env.BPS_RERANKER_ENABLED = "false";
    const mockScorer = vi.fn(async (_q: string, docs: string[]) => docs.map(() => 0.99));
    setRerankerScorerForTest(mockScorer);

    const items = [
      { id: "a", text: "A" },
      { id: "b", text: "B" },
    ];
    const out = await rerankCandidatesWithTransformer(items, {
      query: "pdrb",
      getStage1: (c) => ({
        text: c.text,
        heuristicScore: 0.5,
        recencyScore: 0.5,
        domainTierScore: 0.5,
      }),
    });

    expect(mockScorer).not.toHaveBeenCalled();
    expect(out.map((x) => x.id)).toEqual(["a", "b"]);
  });
});
