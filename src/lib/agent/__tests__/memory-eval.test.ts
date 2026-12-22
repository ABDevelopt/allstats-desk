import type { Content } from "@google/genai";
import { describe, expect, it } from "vitest";
import { extractComparisonSpec } from "@/lib/agent/comparison";
import {
  buildNextWorkingMemory,
  compactOldToolResponses,
  formatWorkingMemoryPrompt,
  resolveConversationContext,
} from "@/lib/agent/orchestrator";
import { createAgentAccumulator } from "@/lib/agent/tools";
import { resolveBpsOntology } from "@/lib/bps/ontology";
import type { ChatMessage } from "@/lib/bps/types";

function makeAcc(
  domainId: string,
  domainName: string,
  tableId: string,
  subject: string,
) {
  const acc = createAgentAccumulator();
  acc.resolvedDomain = {
    domain_id: domainId,
    domain_name: domainName,
    domain_url: "https://www.bps.go.id",
    level: domainId === "0000" ? "national" : domainId.endsWith("00") ? "province" : "regency",
  };
  acc.tables.push({
    id: tableId,
    title: subject,
    domain: domainId,
    source: "webapi",
    subject,
    headers: ["Periode", "Nilai"],
    rows: [["2024", 2.5]],
  });
  return acc;
}

describe("Multi-turn BPS memory evaluation", () => {
  it("activates activeIndicators and recentTableIds in working memory prompt and hides them on topic switch", () => {
    const memory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeYears: ["2024"],
      activeTopic: "inflasi",
      activeIndicators: ["inflasi", "Indeks Harga Konsumen"],
      recentTableIds: ["tbl-inf-6400", "var-123"],
    };

    const followUpPrompt = formatWorkingMemoryPrompt(memory, { topicSwitched: false });
    expect(followUpPrompt).toContain("Indikator aktif sebelumnya: inflasi, Indeks Harga Konsumen");
    expect(followUpPrompt).toContain("ID tabel/dataset yang baru diambil: tbl-inf-6400, var-123");

    const switchedPrompt = formatWorkingMemoryPrompt(memory, { topicSwitched: true });
    expect(switchedPrompt).not.toContain("inflasi");
    expect(switchedPrompt).not.toContain("tbl-inf-6400");
    expect(switchedPrompt).toContain('domain="6400"');
  });

  it("tracks a 3-slot LIFO topic stack and recalls an earlier topic after multiple topic switches", async () => {
    // Turn 1: Inflasi Kaltim 2024
    let mem = buildNextWorkingMemory(
      null,
      "inflasi Kalimantan Timur 2024",
      makeAcc("6400", "Kalimantan Timur", "tbl-inf-2024", "Inflasi Tahunan"),
      { keyword: "inflasi", isFollowUp: false, topicSwitched: false },
    );

    // Turn 2: Switch to kemiskinan
    mem = buildNextWorkingMemory(
      mem,
      "kemiskinan Kalimantan Timur 2025",
      makeAcc("6400", "Kalimantan Timur", "tbl-mis-2025", "Persentase Penduduk Miskin"),
      { keyword: "kemiskinan", isFollowUp: false, topicSwitched: true },
    );
    expect(mem?.recentTopics?.[0]?.topic).toBe("inflasi");
    expect(mem?.recentTopics?.[0]?.recentTableIds).toEqual(["tbl-inf-2024"]);

    // Turn 3: Switch to pengangguran
    mem = buildNextWorkingMemory(
      mem,
      "pengangguran Kalimantan Timur 2025",
      makeAcc("6400", "Kalimantan Timur", "tbl-tpt-2025", "Tingkat Pengangguran Terbuka"),
      { keyword: "pengangguran", isFollowUp: false, topicSwitched: true },
    );
    expect(mem?.recentTopics?.map((t) => t.topic)).toEqual(["kemiskinan", "inflasi"]);

    // Turn 4: Switch to pertumbuhan ekonomi (3 prior topics retained)
    mem = buildNextWorkingMemory(
      mem,
      "pertumbuhan ekonomi nasional 2025",
      makeAcc("0000", "Indonesia", "tbl-pdb-2025", "Laju Pertumbuhan PDRB"),
      { keyword: "pertumbuhan ekonomi", isFollowUp: false, topicSwitched: true },
    );
    expect(mem?.recentTopics?.map((t) => t.topic)).toEqual([
      "pengangguran",
      "kemiskinan",
      "inflasi",
    ]);

    // Turn 5: Explicitly return to inflasi beyond the 3-turn verbatim window
    const recentHistory: ChatMessage[] = [
      { id: "u1", role: "user", content: "pertumbuhan ekonomi nasional 2025", createdAt: "2026-12-21T00:00:00Z" },
      { id: "a1", role: "assistant", content: "Pertumbuhan ekonomi Indonesia 2025 sebesar 5,1%.", createdAt: "2026-12-21T00:00:05Z" },
    ];
    const recalled = await resolveConversationContext(
      "kembali ke topik inflasi tadi",
      recentHistory,
      mem,
      { localOnly: true },
    );
    expect(recalled.recalledTopic?.topic).toBe("inflasi");
    expect(recalled.keyword).toBe("inflasi");
    expect(recalled.domain.domain_id).toBe("6400");
    expect(recalled.inheritedTopic).toBe(true);
    expect(recalled.topicSwitched).toBe(false);

    const recallPrompt = formatWorkingMemoryPrompt(mem, {
      topicSwitched: recalled.topicSwitched,
      recalledTopic: recalled.recalledTopic,
    });
    expect(recallPrompt).toContain('Topik aktif sebelumnya: "inflasi"');
    expect(recallPrompt).toContain("tbl-inf-2024");
    expect(recallPrompt).toContain('domain="6400"');

    // Explicit new region overrides recalled topic's domain while keeping recalled topic
    const recalledNewRegion = await resolveConversationContext(
      "kembali ke inflasi tadi untuk Jawa Barat",
      recentHistory,
      mem,
      { localOnly: true },
    );
    expect(recalledNewRegion.keyword).toBe("inflasi");
    expect(recalledNewRegion.domain.domain_id).toBe("3200");

    // Negation must never trigger recall of the negated topic
    const negated = await resolveConversationContext(
      "bukan inflasi tadi, tapi tahun 2024",
      recentHistory,
      mem,
      { localOnly: true },
    );
    expect(negated.recalledTopic).toBeUndefined();
  });

  it("compacts oversized old search/list tool outputs without touching latest iteration or data tools", () => {
    const bigList = { items: Array.from({ length: 40 }, (_, i) => ({ id: i, title: `Tabel BPS panjang nomor ${i} `.repeat(3) })) };
    const contents: Content[] = [
      { role: "user", parts: [{ text: "Cari tabel inflasi" }] },
      {
        role: "user",
        parts: [
          {
            functionResponse: {
              id: "old-search",
              name: "search_bps_global",
              response: { output: bigList },
            },
          },
          {
            functionResponse: {
              id: "old-data",
              name: "get_dynamic_data",
              response: { output: bigList },
            },
          },
        ],
      },
      { role: "model", parts: [{ text: "memanggil detail..." }] },
      {
        role: "user",
        parts: [
          {
            functionResponse: {
              id: "new-search",
              name: "search_bps_global",
              response: { output: bigList },
            },
          },
        ],
      },
    ];

    compactOldToolResponses(contents, 2);

    const oldSearchOut = contents[1]?.parts?.[0]?.functionResponse?.response as {
      output?: { compacted?: boolean };
    };
    const oldDataOut = contents[1]?.parts?.[1]?.functionResponse?.response as {
      output?: { items?: unknown[] };
    };
    const newSearchOut = contents[3]?.parts?.[0]?.functionResponse?.response as {
      output?: { items?: unknown[] };
    };

    expect(oldSearchOut?.output?.compacted).toBe(true);
    expect(oldDataOut?.output?.items).toHaveLength(40);
    expect(newSearchOut?.output?.items).toHaveLength(40);
  });

  it("treats turn-2 'bandingan dengan inflasi kalimantan selatan' as a cross-turn comparison with prior region", async () => {
    const history: ChatMessage[] = [
      {
        id: "u1",
        role: "user",
        content: "inflasi kamantan timur",
        createdAt: "2026-12-21T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant",
        content: "Inflasi bulanan (m-to-m) Oktober 2026 Kalimantan Timur sebesar 0,07%.",
        createdAt: "2026-12-21T00:00:05Z",
      },
    ];
    const memory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeTopic: "inflasi",
    };

    const query = "bandingan dengan inflasi kalimantan selatan";
    const ctx = await resolveConversationContext(query, history, memory, {
      localOnly: true,
    });
    expect(ctx.domain.domain_id).toBe("6300");
    expect(ctx.comparisonPreviousDomain?.domain_id).toBe("6400");
    expect(ctx.keyword).toBe("inflasi");
    expect(ctx.topicSwitched).toBe(false);

    const spec = extractComparisonSpec(query, resolveBpsOntology(query), ctx.keyword);
    expect(spec.cleanTopic).toBe("inflasi");
    expect(spec.regions.map((r) => r.domain.domain_id)).toEqual(["6300"]);
  });

  it("handles '/banding bandiingkan dengan inflasi kalsel' follow-up against prior Kaltim region", async () => {
    const history: ChatMessage[] = [
      {
        id: "u1",
        role: "user",
        content: "inflasi kamantan timur",
        createdAt: "2026-12-21T00:00:00Z",
      },
      {
        id: "a1",
        role: "assistant",
        content: "Inflasi y-on-y Kalimantan Timur November 2026 sebesar 3,58 persen.",
        createdAt: "2026-12-21T00:00:05Z",
      },
    ];
    const memory = {
      activeDomainId: "6400",
      activeDomainName: "Kalimantan Timur",
      activeTopic: "inflasi",
    };

    const strippedQuery = "bandiingkan dengan inflasi kalsel";
    const ctx = await resolveConversationContext(strippedQuery, history, memory, {
      localOnly: true,
      isComparison: true,
    });
    expect(ctx.domain.domain_id).toBe("6300");
    expect(ctx.comparisonPreviousDomain?.domain_id).toBe("6400");
    expect(ctx.keyword).toBe("inflasi");
    expect(ctx.topicSwitched).toBe(false);

    const spec = extractComparisonSpec(
      strippedQuery,
      resolveBpsOntology(strippedQuery),
      ctx.keyword,
    );
    expect(spec.cleanTopic).toBe("inflasi");
    expect(spec.regions.map((r) => r.domain.domain_id)).toEqual(["6300"]);
  });
});
