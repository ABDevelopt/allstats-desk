import type { Content } from "@google/genai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractComparisonSpec } from "@/lib/agent/comparison";
import {
  buildGeminiContents,
  buildNextWorkingMemory,
  compactAssistantHistoryText,
  compactOldToolResponses,
  formatWorkingMemoryPrompt,
  isFollowUpQuery,
  resolveConversationContext,
  runBpsDataAgent,
} from "@/lib/agent/orchestrator";
import { createAgentAccumulator } from "@/lib/agent/tools";
import { resolveBpsOntology } from "@/lib/bps/ontology";
import { guideDataRequest } from "@/lib/bps/ontology/data-guide";
import type { ChatMessage } from "@/lib/bps/types";
import {
  signHistoryToken,
  verifyHistorySession,
  type ConversationWorkingMemory,
} from "@/lib/security/history-token";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";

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

function userMsg(content: string, id?: string): ChatMessage {
  return {
    id: id ?? `u-${Math.random().toString(36).slice(2, 7)}`,
    role: "user",
    content,
    createdAt: "2026-12-29T00:00:00Z",
  };
}

function assistantMsg(content: string, id?: string, isError = false): ChatMessage {
  return {
    id: id ?? `a-${Math.random().toString(36).slice(2, 7)}`,
    role: "assistant",
    content,
    createdAt: "2026-12-29T00:00:05Z",
    ...(isError ? { isError: true } : {}),
  };
}

describe("Multi-turn BPS memory evaluation suite", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  // ---------------------------------------------------------------------------
  // A. Working Memory Prompt Injection & Lifecycle
  // ---------------------------------------------------------------------------
  describe("A. Working memory prompt injection & dataset hygiene", () => {
    it("activates activeIndicators and recentTableIds on follow-ups and hides them on topic switch", () => {
      const memory: ConversationWorkingMemory = {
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

      const suppressedRegion = formatWorkingMemoryPrompt(memory, {
        topicSwitched: false,
        suppressRegion: true,
      });
      expect(suppressedRegion).not.toContain('domain="6400"');
      expect(suppressedRegion).toContain('Topik aktif sebelumnya: "inflasi"');
    });

    it("excludes synthetic UI table IDs (banding-, indicators-, pdf-) from recentTableIds", () => {
      const acc = makeAcc("6400", "Kalimantan Timur", "banding-1735000000", "Perbandingan Inflasi");
      acc.tables.push(
        {
          id: "indicators-6400",
          title: "Indikator Strategis",
          domain: "6400",
          source: "webapi",
          headers: ["Indikator", "Nilai"],
          rows: [["Inflasi", 0.07]],
        },
        {
          id: "pdf-abc123",
          title: "Tabel 4.4 PDF",
          domain: "6400",
          source: "publication-pdf",
          headers: ["Wilayah", "Nilai"],
          rows: [["Kaltim", 5.18]],
        },
        {
          id: "983",
          title: "Inflasi Bulanan Kaltim",
          domain: "6400",
          source: "dynamic",
          headers: ["Bulan", "Nilai"],
          rows: [["Oktober", 0.07]],
        },
      );

      const mem = buildNextWorkingMemory(
        {
          activeTopic: "inflasi",
          recentTableIds: ["banding-old", "var-777"],
        },
        "inflasi Kalimantan Timur 2026",
        acc,
        { keyword: "inflasi", isFollowUp: true, topicSwitched: false },
      );

      expect(mem?.recentTableIds).toEqual(["983", "var-777"]);
    });

    it("preserves exact indicator specificity in memory (percentage vs broad headcount)", () => {
      const acc = makeAcc("6400", "Kalimantan Timur", "tbl-p0-6400", "Kemiskinan");
      const mem = buildNextWorkingMemory(
        null,
        "persentase penduduk miskin Kalimantan Timur 2025",
        acc,
        { keyword: "penduduk miskin", isFollowUp: false, topicSwitched: false },
      );
      expect(mem?.activeTopic).toMatch(/persentase penduduk miskin|kemiskinan/i);
      expect(mem?.activeYears).toEqual(["2025"]);
      expect(mem?.activeDomainId).toBe("6400");
    });
  });

  // ---------------------------------------------------------------------------
  // B. 3-Slot LIFO Topic Stack & Ontology Recall (>3 turns)
  // ---------------------------------------------------------------------------
  describe("B. 3-slot LIFO topic stack & ontology-aware recall", () => {
    it("tracks a 3-slot LIFO topic stack, drops the 4th oldest, and recalls earlier topics beyond 3 turns", async () => {
      let mem = buildNextWorkingMemory(
        null,
        "inflasi Kalimantan Timur 2024",
        makeAcc("6400", "Kalimantan Timur", "tbl-inf-2024", "Inflasi Tahunan"),
        { keyword: "inflasi", isFollowUp: false, topicSwitched: false },
      );

      mem = buildNextWorkingMemory(
        mem,
        "kemiskinan Kalimantan Timur 2025",
        makeAcc("6400", "Kalimantan Timur", "tbl-mis-2025", "Persentase Penduduk Miskin"),
        { keyword: "kemiskinan", isFollowUp: false, topicSwitched: true },
      );
      expect(mem?.recentTopics?.[0]?.topic).toBe("inflasi");
      expect(mem?.recentTopics?.[0]?.recentTableIds).toEqual(["tbl-inf-2024"]);

      mem = buildNextWorkingMemory(
        mem,
        "pengangguran Kalimantan Timur 2025",
        makeAcc("6400", "Kalimantan Timur", "tbl-tpt-2025", "Tingkat Pengangguran Terbuka"),
        { keyword: "pengangguran", isFollowUp: false, topicSwitched: true },
      );
      expect(mem?.recentTopics?.map((t) => t.topic)).toEqual(["kemiskinan", "inflasi"]);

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

      // Adding a 5th topic evicts the oldest ("inflasi") so stack remains capped at 3
      const memAfterFifth = buildNextWorkingMemory(
        mem,
        "indeks pembangunan manusia Jawa Barat 2025",
        makeAcc("3200", "Jawa Barat", "tbl-ipm-2025", "IPM"),
        { keyword: "ipm", isFollowUp: false, topicSwitched: true },
      );
      expect(memAfterFifth?.recentTopics).toHaveLength(3);
      expect(memAfterFifth?.recentTopics?.map((t) => t.topic)).not.toContain("inflasi");

      // Turn 5 on 4-topic stack: return to inflasi beyond the 3-turn verbatim window
      const recentHistory: ChatMessage[] = [
        userMsg("pertumbuhan ekonomi nasional 2025", "u1"),
        assistantMsg("Pertumbuhan ekonomi Indonesia 2025 sebesar 5,1%.", "a1"),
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

    it("recalls normalized ontology prefLabels in recentTopics using acronyms and synonyms", async () => {
      const memory: ConversationWorkingMemory = {
        activeDomainId: "3200",
        activeDomainName: "Jawa Barat",
        activeTopic: "Inflasi",
        recentTopics: [
          {
            topic: "Tingkat Pengangguran Terbuka",
            domainId: "6400",
            domainName: "Kalimantan Timur",
            years: ["2025"],
            recentTableIds: ["var-tpt-6400"],
          },
          {
            topic: "Indeks Pembangunan Manusia",
            domainId: "5100",
            domainName: "Bali",
            years: ["2024"],
            recentTableIds: ["var-ipm-5100"],
          },
        ],
      };

      const history = [
        userMsg("Inflasi Jawa Barat 2025"),
        assistantMsg("Inflasi Jawa Barat 2025 sebesar 2,3%."),
      ];

      const recallTpt = await resolveConversationContext(
        "kembali ke topik TPT tadi",
        history,
        memory,
        { localOnly: true },
      );
      expect(recallTpt.recalledTopic?.topic).toBe("Tingkat Pengangguran Terbuka");
      expect(recallTpt.domain.domain_id).toBe("6400");
      expect(recallTpt.topicSwitched).toBe(false);

      const recallIpm = await resolveConversationContext(
        "balik ke IPM tadi dong",
        history,
        memory,
        { localOnly: true },
      );
      expect(recallIpm.recalledTopic?.topic).toBe("Indeks Pembangunan Manusia");
      expect(recallIpm.domain.domain_id).toBe("5100");
      expect(recallIpm.recalledTopic?.recentTableIds).toEqual(["var-ipm-5100"]);
    });
  });

  // ---------------------------------------------------------------------------
  // C. Region, Topic Switch, Negation, Courtesy & Boundary Isolation
  // ---------------------------------------------------------------------------
  describe("C. Region boundaries, topic switches, negations & courtesy turns", () => {
    it("stops inheriting an older region behind a standalone all-domain query", async () => {
      const history = [
        userMsg("Inflasi Kalimantan Timur 2024"),
        assistantMsg("Inflasi Kaltim 2024 sebesar 2,5%."),
        userMsg("Kemiskinan 2025"),
        assistantMsg("Data kemiskinan tersedia."),
      ];
      const ctx = await resolveConversationContext("Kalau tahun 2023?", history, null, {
        localOnly: true,
      });
      expect(ctx.domain.domain_id).toBe("all");
      expect(ctx.inheritedRegion).toBe(false);
      expect(ctx.keyword).toMatch(/kemiskinan/i);
    });

    it("isolates fresh standalone queries with a new topic and region", async () => {
      const history = [
        userMsg("Inflasi Kalimantan Timur 2024"),
        assistantMsg("Inflasi Kaltim 2024 sebesar 2,5%."),
      ];
      const memory: ConversationWorkingMemory = {
        activeDomainId: "6400",
        activeDomainName: "Kalimantan Timur",
        activeTopic: "inflasi",
        activeYears: ["2024"],
      };
      const ctx = await resolveConversationContext(
        "Kemiskinan Jawa Tengah 2025",
        history,
        memory,
        { localOnly: true },
      );
      expect(ctx.domain.domain_id).toBe("3300");
      expect(ctx.inheritedRegion).toBe(false);
      expect(ctx.inheritedTopic).toBe(false);
      expect(ctx.topicSwitched).toBe(true);
      expect(ctx.previousTopic).toBe("inflasi");
    });

    it("handles explicit negation both with and without a replacement topic", async () => {
      const history = [
        userMsg("Inflasi Kalimantan Timur 2025"),
        assistantMsg("Inflasi Kaltim 2025 sebesar 2,1%."),
      ];
      const memory: ConversationWorkingMemory = {
        activeDomainId: "6400",
        activeDomainName: "Kalimantan Timur",
        activeTopic: "inflasi",
        activeYears: ["2025"],
      };

      const noReplacement = await resolveConversationContext(
        "bukan inflasi, tahun 2024",
        history,
        memory,
        { localOnly: true },
      );
      expect(noReplacement.topicSwitched).toBe(true);
      expect(noReplacement.keyword).toBe("");
      expect(noReplacement.inheritedTopic).toBe(false);

      // Standalone negation switches topic without inheriting stale region
      const standaloneReplacement = await resolveConversationContext(
        "bukan inflasi, tapi kemiskinan",
        history,
        memory,
        { localOnly: true },
      );
      expect(standaloneReplacement.topicSwitched).toBe(true);
      expect(standaloneReplacement.keyword).toContain("kemiskinan");
      expect(standaloneReplacement.domain.domain_id).toBe("all");

      // Follow-up negation switches topic while preserving active region
      const followUpReplacement = await resolveConversationContext(
        "bukan inflasi, kalau kemiskinan?",
        history,
        memory,
        { localOnly: true },
      );
      expect(followUpReplacement.topicSwitched).toBe(true);
      expect(followUpReplacement.keyword).toContain("kemiskinan");
      expect(followUpReplacement.domain.domain_id).toBe("6400");
    });

    it("preserves full workingMemory across courtesy replies and ignores courtesy turns in context lookup", async () => {
      vi.stubEnv("GEMINI_API_KEY", undefined);
      vi.stubEnv("BPS_API_KEY", createEphemeralTestCredential("bps"));

      const memory: ConversationWorkingMemory = {
        activeDomainId: "5100",
        activeDomainName: "Bali",
        activeTopic: "ipm",
        activeYears: ["2024"],
        recentTableIds: ["var-ipm-5100"],
        recentTopics: [{ topic: "inflasi", domainId: "6400", domainName: "Kalimantan Timur" }],
      };

      const thanks = await runBpsDataAgent("Terima kasih!", [], { memory });
      expect(thanks.answer).toContain("Sama-sama");
      expect(thanks.workingMemory).toEqual(memory);

      const nextCtx = await resolveConversationContext(
        "Kalau tahun 2023?",
        [userMsg("IPM Bali 2024"), userMsg("Terima kasih!")],
        thanks.workingMemory,
        { localOnly: true },
      );
      expect(nextCtx.domain.domain_id).toBe("5100");
      expect(nextCtx.keyword).toBe("ipm");
      expect(nextCtx.topicSwitched).toBe(false);
    });

    it("pushes prior topic to recentTopics on isolated glossary definitions", async () => {
      vi.stubEnv("GEMINI_API_KEY", undefined);
      const memory: ConversationWorkingMemory = {
        activeDomainId: "6400",
        activeDomainName: "Kalimantan Timur",
        activeTopic: "inflasi",
        activeYears: ["2025"],
      };

      const glossary = await runBpsDataAgent("Apa itu IPM?", [], { memory });
      expect(glossary.answer).toContain("Indeks Pembangunan Manusia");
      expect(glossary.workingMemory?.activeTopic).toMatch(/Indeks Pembangunan Manusia/i);
      expect(glossary.workingMemory?.activeDomainId).toBeUndefined();
      expect(glossary.workingMemory?.recentTopics?.[0]?.topic).toBe("inflasi");
      expect(glossary.workingMemory?.recentTopics?.[0]?.domainId).toBe("6400");
    });

    it("detects referential vs standalone follow-ups accurately (including -nya edge cases)", () => {
      expect(isFollowUpQuery("bagaimana tahun 2025?", "")).toBe(true);
      expect(isFollowUpQuery("kalau Kalimantan Selatan?", "kalimantan selatan")).toBe(true);
      expect(isFollowUpQuery("bagaimana trennya?", "tren")).toBe(true);
      expect(isFollowUpQuery("inflasi Kalimantan Timur 2025", "inflasi")).toBe(false);
      // Non-referential -nya words must not falsely flag standalone queries
      expect(isFollowUpQuery("kemiskinan Jawa Barat biasanya", "kemiskinan")).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // D. Cross-Turn Multi-Region Comparisons & Period Corrections
  // ---------------------------------------------------------------------------
  describe("D. Multi-region comparisons, follow-ups & period corrections", () => {
    it("treats turn-2 'bandingan dengan inflasi kalimantan selatan' as a cross-turn comparison with prior region", async () => {
      const history: ChatMessage[] = [
        userMsg("inflasi kamantan timur", "u1"),
        assistantMsg("Inflasi bulanan (m-to-m) Oktober 2026 Kalimantan Timur sebesar 0,07%.", "a1"),
      ];
      const memory: ConversationWorkingMemory = {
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
        userMsg("inflasi kamantan timur", "u1"),
        assistantMsg("Inflasi y-on-y Kalimantan Timur November 2026 sebesar 3,58 persen.", "a1"),
      ];
      const memory: ConversationWorkingMemory = {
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

    it("preserves BOTH comparison regions on year follow-up ('Kalau tahun 2024?') and exits on explicit single region", async () => {
      const memory: ConversationWorkingMemory = {
        activeDomainId: "6400",
        activeDomainName: "Kalimantan Timur",
        activeTopic: "inflasi",
        activeYears: ["2025"],
        comparisonDomainIds: ["6400", "6300"],
      };
      const history = [
        userMsg("Bandingkan inflasi Kalimantan Timur dan Kalimantan Selatan 2025"),
        assistantMsg("Perbandingan inflasi Kaltim dan Kalsel 2025."),
      ];

      const yearFollowUp = await resolveConversationContext(
        "Kalau tahun 2024?",
        history,
        memory,
        { localOnly: true },
      );
      expect(yearFollowUp.inheritedComparisonDomains?.map((d) => d.domain_id)).toEqual([
        "6400",
        "6300",
      ]);
      expect(yearFollowUp.keyword).toBe("inflasi");
      expect(yearFollowUp.topicSwitched).toBe(false);

      // Explicit new single region exits multi-region comparison
      const singleRegionSwitch = await resolveConversationContext(
        "Kalau Jawa Barat tahun 2024?",
        history,
        memory,
        { localOnly: true },
      );
      expect(singleRegionSwitch.inheritedComparisonDomains).toBeUndefined();
      expect(singleRegionSwitch.domain.domain_id).toBe("3200");
    });

    it("preserves unrelated recentTopics when period correction has no active comparison", async () => {
      vi.stubEnv("GEMINI_API_KEY", undefined);
      const memory: ConversationWorkingMemory = {
        activeDomainId: "3100",
        activeDomainName: "DKI Jakarta",
        activeTopic: "IPM",
        recentTopics: [{ topic: "inflasi", domainId: "6400", domainName: "Kalimantan Timur" }],
      };

      const res = await runBpsDataAgent("pakai periode yang sama", [userMsg("IPM DKI Jakarta 2025")], {
        memory,
      });
      expect(res.answer).toContain("Indikator dan wilayah");
      expect(res.workingMemory?.activeTopic).toBe("IPM");
      expect(res.workingMemory?.recentTopics?.[0]?.topic).toBe("inflasi");
    });
  });

  // ---------------------------------------------------------------------------
  // E. Clarification Flow (pendingData) & Dissemination Guide Continuity
  // ---------------------------------------------------------------------------
  describe("E. Clarification flow & dissemination guide memory preservation", () => {
    it("preserves activeDomainId, activeYears, and recentTopics across referential source questions", () => {
      const priorMemory: ConversationWorkingMemory = {
        activeDomainId: "6400",
        activeDomainName: "Kalimantan Timur",
        activeYears: ["2025"],
        activeTopic: "Inflasi",
        recentTableIds: ["983"],
        recentTopics: [{ topic: "kemiskinan", domainId: "3200", domainName: "Jawa Barat" }],
      };

      const out = guideDataRequest("Sumber datanya dari survei apa?", priorMemory);
      expect(out && typeof out !== "string").toBe(true);
      if (out && typeof out !== "string") {
        expect(out.answer).toContain("Survei Harga Konsumen");
        expect(out.workingMemory?.activeDomainId).toBe("6400");
        expect(out.workingMemory?.activeYears).toEqual(["2025"]);
        expect(out.workingMemory?.recentTableIds).toEqual(["983"]);
        expect(out.workingMemory?.recentTopics?.[0]?.topic).toBe("kemiskinan");
        expect(out.workingMemory?.pendingData).toBeUndefined();
      }
    });

    it("does not wipe existing memory on ambiguous source questions", () => {
      const priorMemory: ConversationWorkingMemory = {
        activeDomainId: "6400",
        activeDomainName: "Kalimantan Timur",
        recentTopics: [{ topic: "inflasi", domainId: "6400" }],
      };
      const out = guideDataRequest("Dari survei apa?", priorMemory);
      expect(out && typeof out !== "string").toBe(true);
      if (out && typeof out !== "string") {
        expect(out.workingMemory?.activeDomainId).toBe("6400");
        expect(out.workingMemory?.recentTopics?.[0]?.topic).toBe("inflasi");
      }
    });

    it("pushes pre-clarification topic to recentTopics during clarification and retains it after completion or cancellation", async () => {
      vi.stubEnv("GEMINI_API_KEY", undefined);
      vi.stubEnv("BPS_API_KEY", createEphemeralTestCredential("bps"));
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json({ status: "OK", data: [{ total: 0 }, []] })),
      );

      const beforeClarify: ConversationWorkingMemory = {
        activeDomainId: "6400",
        activeDomainName: "Kalimantan Timur",
        activeYears: ["2024"],
        activeTopic: "Inflasi",
        recentTableIds: ["983"],
      };

      // Step 1: start bare clarification for IPM -> pushes "Inflasi" into recentTopics
      const step1 = guideDataRequest("IPM", beforeClarify);
      expect(step1 && typeof step1 !== "string").toBe(true);
      if (!step1 || typeof step1 === "string") throw new Error("Expected clarification step 1");
      expect(step1.workingMemory?.pendingData?.concept).toBe("bps:ipm");
      expect(step1.workingMemory?.recentTopics?.[0]?.topic).toBe("Inflasi");
      expect(step1.workingMemory?.recentTopics?.[0]?.domainId).toBe("6400");

      // Step 2: provide region -> recentTopics stays intact
      const step2 = guideDataRequest("Jawa Barat", step1.workingMemory);
      expect(step2 && typeof step2 !== "string").toBe(true);
      if (!step2 || typeof step2 === "string") throw new Error("Expected clarification step 2");
      expect(step2.workingMemory?.pendingData?.region).toBe("Jawa Barat");
      expect(step2.workingMemory?.recentTopics?.[0]?.topic).toBe("Inflasi");

      // Step 3: complete clarification through runBpsDataAgent -> clears pendingData, retains recentTopics!
      const completed = await runBpsDataAgent("2025", [], { memory: step2.workingMemory });
      expect(completed.workingMemory?.pendingData).toBeUndefined();
      expect(completed.workingMemory?.activeDomainId).toBe("3200");
      expect(completed.workingMemory?.recentTopics?.some((t) => t.topic === "Inflasi")).toBe(true);

      // Cancellation path: abandoning step1 with a courtesy/cancel clears pendingData on next real turn
      const cancelled = await runBpsDataAgent("Kemiskinan Bali 2025", [], {
        memory: step1.workingMemory,
      });
      expect(cancelled.workingMemory?.pendingData).toBeUndefined();
      expect(cancelled.workingMemory?.activeDomainId).toBe("5100");
      expect(cancelled.workingMemory?.recentTopics?.some((t) => t.topic === "Inflasi")).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // F. Context Window Hygiene & Tool Compaction
  // ---------------------------------------------------------------------------
  describe("F. Context window hygiene & tool output compaction", () => {
    it("compacts oversized old search/list tool outputs without touching latest iteration or data tools", () => {
      const bigList = {
        items: Array.from({ length: 40 }, (_, i) => ({
          id: i,
          title: `Tabel BPS panjang nomor ${i} `.repeat(3),
        })),
      };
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
            {
              functionResponse: {
                id: "old-pdf",
                name: "read_publication_pdf",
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
      const oldPdfOut = contents[1]?.parts?.[2]?.functionResponse?.response as {
        output?: { items?: unknown[] };
      };
      const newSearchOut = contents[3]?.parts?.[0]?.functionResponse?.response as {
        output?: { items?: unknown[] };
      };

      expect(oldSearchOut?.output?.compacted).toBe(true);
      expect(oldDataOut?.output?.items).toHaveLength(40);
      expect(oldPdfOut?.output?.items).toHaveLength(40);
      expect(newSearchOut?.output?.items).toHaveLength(40);
    });

    it("enforces 3-turn sliding window, strips errors & citation boilerplate, and keeps alternating roles", () => {
      const history: ChatMessage[] = [
        assistantMsg("Leading orphan assistant message"),
        userMsg("Turn 1"),
        assistantMsg("Jawab 1\n\n### Sumber BPS\n- Link 1"),
        userMsg("Turn 2"),
        assistantMsg("Gagal memuat", undefined, true),
        userMsg("Turn 3"),
        assistantMsg("Jawab 3\n\n### Sumber Resmi BPS\n- Link 3"),
        userMsg("Turn 4"),
        assistantMsg("Jawab 4"),
        userMsg("Turn 5"),
        assistantMsg("Jawab 5"),
      ];

      const contents = buildGeminiContents("Turn 6", history);
      // Max 6 prior messages + 1 current user turn = 7
      expect(contents.length).toBeLessThanOrEqual(7);
      expect(contents[0]?.role).toBe("user");
      expect(contents.at(-1)?.parts?.[0]?.text).toBe("Turn 6");
      const allText = contents.map((c) => c.parts?.[0]?.text ?? "").join("\n");
      expect(allText).not.toContain("Gagal memuat");
      expect(allText).not.toContain("### Sumber BPS");
      expect(allText).not.toContain("### Sumber Resmi BPS");
      expect(compactAssistantHistoryText("Ringkasan.\n\n### Sumber BPS\n- Detail")).toBe("Ringkasan.");
    });
  });

  // ---------------------------------------------------------------------------
  // G. End-to-End 8-Turn Signed Session Simulation (LongMemEval-style)
  // ---------------------------------------------------------------------------
  describe("G. 8-turn signed session simulation (LongMemEval-style)", () => {
    it("survives an 8-turn signed token chain across topic switches, courtesy, source question, acronym recall, and comparison", async () => {
      let turns: Array<{ role: "user" | "assistant"; content: string }> = [];
      let token: string | null = null;

      const advanceSigned = async (
        userText: string,
        assistantText: string,
        nextMemory: ConversationWorkingMemory | undefined,
      ) => {
        const verified = token ? await verifyHistorySession(token) : null;
        const baseTurns = verified ? verified.turns : turns;
        turns = [...baseTurns, { role: "user", content: userText }, { role: "assistant", content: assistantText }];
        token = await signHistoryToken(turns, nextMemory);
        const reVerified = await verifyHistorySession(token);
        expect(reVerified).not.toBeNull();
        return reVerified!;
      };

      // Turn 1: Inflasi Kaltim 2024
      let session = await advanceSigned(
        "inflasi Kalimantan Timur 2024",
        "Inflasi Kaltim 2024 sebesar 2,40%.",
        buildNextWorkingMemory(null, "inflasi Kalimantan Timur 2024", makeAcc("6400", "Kalimantan Timur", "983", "Inflasi"), {
          keyword: "inflasi",
        }),
      );

      // Turn 2: Switch to TPT Jawa Barat 2025
      session = await advanceSigned(
        "TPT Jawa Barat 2025",
        "TPT Jawa Barat 2025 sebesar 6,75%.",
        buildNextWorkingMemory(session.memory, "TPT Jawa Barat 2025", makeAcc("3200", "Jawa Barat", "512", "TPT"), {
          keyword: "tpt",
          topicSwitched: true,
        }),
      );

      // Turn 3: Switch to Kemiskinan Bali 2025
      session = await advanceSigned(
        "kemiskinan Bali 2025",
        "Kemiskinan Bali 2025 sebesar 3,91%.",
        buildNextWorkingMemory(session.memory, "kemiskinan Bali 2025", makeAcc("5100", "Bali", "401", "Kemiskinan"), {
          keyword: "kemiskinan",
          topicSwitched: true,
        }),
      );

      // Turn 4: Courtesy turn ("Terima kasih") -> memory intact
      session = await advanceSigned("Terima kasih", "Sama-sama!", session.memory);

      // Turn 5: Source question ("Sumber datanya dari survei apa?") -> memory intact
      const sourceOut = guideDataRequest("Sumber datanya dari survei apa?", session.memory);
      expect(sourceOut && typeof sourceOut !== "string").toBe(true);
      if (!sourceOut || typeof sourceOut === "string") throw new Error("Expected source guide");
      session = await advanceSigned("Sumber datanya dari survei apa?", sourceOut.answer, sourceOut.workingMemory);

      // Turn 6: Recall TPT via acronym beyond 3-turn verbatim window!
      const signedHistory = session.turns.map((t, i) => ({
        id: `s-${i}`,
        role: t.role,
        content: t.content,
        createdAt: "2026-12-29T00:00:00Z",
      }));
      const recallCtx = await resolveConversationContext(
        "kembali ke topik TPT tadi",
        signedHistory,
        session.memory,
        { localOnly: true },
      );
      expect(recallCtx.recalledTopic?.domainId).toBe("3200");
      expect(recallCtx.recalledTopic?.recentTableIds).toEqual(["512"]);
      expect(recallCtx.domain.domain_id).toBe("3200");

      session = await advanceSigned(
        "kembali ke topik TPT tadi",
        "TPT Jawa Barat 2025 tetap 6,75%.",
        buildNextWorkingMemory(session.memory, "kembali ke topik TPT tadi", makeAcc("3200", "Jawa Barat", "512", "TPT"), {
          keyword: recallCtx.keyword,
          isFollowUp: true,
          topicSwitched: false,
        }),
      );

      // Turn 7: Cross-turn comparison with Jawa Tengah
      const compCtx = await resolveConversationContext(
        "bandingkan dengan Jawa Tengah",
        session.turns.map((t, i) => ({
          id: `s2-${i}`,
          role: t.role,
          content: t.content,
          createdAt: "2026-12-29T00:00:00Z",
        })),
        session.memory,
        { localOnly: true },
      );
      expect(compCtx.domain.domain_id).toBe("3300");
      expect(compCtx.comparisonPreviousDomain?.domain_id).toBe("3200");

      const compMemory = buildNextWorkingMemory(
        session.memory,
        "bandingkan dengan Jawa Tengah",
        makeAcc("3200", "Jawa Barat", "banding-999", "Perbandingan TPT"),
        { keyword: compCtx.keyword, isFollowUp: true, topicSwitched: false },
      );
      if (compMemory) compMemory.comparisonDomainIds = ["3200", "3300"];
      session = await advanceSigned(
        "bandingkan dengan Jawa Tengah",
        "Perbandingan TPT Jawa Barat dan Jawa Tengah 2025.",
        compMemory,
      );

      // Turn 8: Year follow-up on the comparison -> preserves BOTH 3200 and 3300!
      const yearCompCtx = await resolveConversationContext(
        "Kalau tahun 2024?",
        session.turns.map((t, i) => ({
          id: `s3-${i}`,
          role: t.role,
          content: t.content,
          createdAt: "2026-12-29T00:00:00Z",
        })),
        session.memory,
        { localOnly: true },
      );
      expect(yearCompCtx.inheritedComparisonDomains?.map((d) => d.domain_id)).toEqual([
        "3200",
        "3300",
      ]);
      expect(session.memory?.recentTableIds).not.toContain("banding-999");
    });
  });
});
