import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveConversationContext, runBpsDataAgent } from "@/lib/agent/orchestrator";
import { extractComparisonSpec } from "@/lib/agent/comparison";
import { resolveBpsOntology } from "@/lib/bps/ontology";
import { searchBpsContent } from "@/lib/bps/webapi";
import { searchDegraded, withSearchHealth } from "@/lib/bps/search-health";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";
import type { ChatMessage } from "@/lib/bps/types";

function user(content: string): ChatMessage {
  return { role: "user", content, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
}

describe("Allstats Desk regression cases outside the benchmark", () => {
  beforeEach(() => {
    for (const name of ["GEMINI_API_KEY", "GOOGLE_API_KEY", "GEMINI_API_KEY_2",
      "GEMINI_API_KEY_3", "GEMINI_API_KEYS"]) vi.stubEnv(name, undefined);
    vi.stubEnv("BPS_API_KEY", createEphemeralTestCredential());
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({status:"OK", data: [{total:0}, []]})));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("starts a new series without forgetting its region on the next turn", async () => {
    const old = user("Inflasi Bali tahun 2022");
    const book = user("Tolong unduh Jawa Barat Dalam Angka 2024");
    const ctx = await resolveConversationContext(book.content, [old], null, {localOnly:true});
    expect(ctx).toMatchObject({keyword:"dalam angka", inheritedTopic:false, topicSwitched:true});
    const next = await resolveConversationContext("Kalau edisi 2021?", [old,book], null, {localOnly:true});
    expect(next.domain.domain_id).toBe("3200");
    expect(next.keyword).toBe("dalam angka");
  });

  it("does not replace an indicator with the name of its referenced publication", async () => {
    const ctx = await resolveConversationContext("Berapa TPT dari Bali Dalam Angka 2023?", [], null, {localOnly:true});
    expect(ctx.keyword).toContain("tpt");
  });

  it("preserves the indicator across a courtesy turn", async () => {
    const ctx = await resolveConversationContext("Kalau tahun 2022?",
      [user("IPM Bali 2023"), user("Terima kasih!")], null, {localOnly:true});
    expect(ctx.keyword).toBe("ipm");
    expect(ctx.domain.domain_id).toBe("5100");
  });

  it("recovers both provinces from an older chat and respects a new topic boundary", async () => {
    const turns = [user("inflasi terbaru kaltim 2026 bandingkan dengan kalsel")];
    const ctx = await resolveConversationContext("gunakan referensi waktu yang sama", turns, null, {localOnly:true});
    expect(ctx).toMatchObject({
      domain:{domain_id:"6400"}, comparisonPreviousDomain:{domain_id:"6300"},
      keyword:"inflasi", isFollowUp:true, inheritedTopic:true, topicSwitched:false,
    });
    const next = await runBpsDataAgent("pakai periode yang sama", [...turns,user("IPM DKI Jakarta 2025")]);
    expect(next.answer).not.toContain("Kalimantan");
    expect(next.answer).toContain("Indikator dan wilayah");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses the glossary only for an isolated definition", async () => {
    const answer = await runBpsDataAgent("Tolong jelaskan PDB ADHK.");
    expect(answer.answer).toContain("tahun dasar");
    expect(fetch).not.toHaveBeenCalled();
    const compound = await runBpsDataAgent("Apa itu IPM dan berapa nilainya di Bali tahun 2023?");
    expect(compound.toolsCalled).toContain("get_static_tables");
    expect(compound.workingMemory?.activeYears).toEqual(["2023"]);
  });

  it("keeps comparative wording out of the search terms", () => {
    const q = "Mana yang lebih rendah, TPT di Bali atau Jawa Barat tahun 2023?";
    const spec = extractComparisonSpec(q,resolveBpsOntology(q));
    expect(spec.cleanTopic).toBe("TPT");
    expect(spec.regions.map(r=>r.domain.domain_id)).toEqual(["5100","3200"]);
    const education = "Bandingkan pendidikan tinggi di Bali dan Jawa Barat";
    expect(extractComparisonSpec(education,resolveBpsOntology(education)).cleanTopic).toContain("pendidikan tinggi");
  });

  it("recognizes abbreviated phrases without treating isolated fragments as indicators", () => {
    expect(resolveBpsOntology("pddk").activated).toBe(false);
    expect(resolveBpsOntology("jmlh pddk Samarinda").matches[0]?.concept.id).toBe("bps:jumlah_penduduk");
    expect(resolveBpsOntology("jiwa per km² di Paser").matches[0]?.concept.id).toBe("bps:kepadatan_penduduk");
    expect(resolveBpsOntology("jumlah warga miskin").matches[0]?.concept.id).not.toBe("bps:p0");
  });

  it("isolates transport failure from simultaneous healthy empty responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url:string) => {
      if (url.includes("6409/")) throw new Error("DNS unavailable");
      return Response.json({status:"OK", data:[{total:0},[]]});
    }));
    const probe = (domain:string) => withSearchHealth(async () => {
      await searchBpsContent(domain,"publication","regional");
      return searchDegraded();
    });
    expect(await Promise.all([probe("6409"),probe("5100")])).toEqual([true,false]);
    expect(searchDegraded()).toBe(false);
  });

  it("reports a real transport failure even if adapters swallow exceptions", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("DNS unavailable"); }));
    const result = await runBpsDataAgent("Cari publikasi perdagangan di Kalimantan Tengah 2021");
    expect(result.answer).toContain("Pencarian terganggu");
    expect(result.answer).not.toMatch(/belum ditemukan|DNS/i);
  });
});
