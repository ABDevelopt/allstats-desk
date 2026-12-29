import { describe, expect, it } from "vitest";
import { guideDataRequest } from "../data-guide";
import {
  BPS_DISSEMINATION_GUIDES,
  BPS_ONTOLOGY_CONCEPTS,
  exportOntologyAsSkosJsonLd,
  exportOntologyAsTurtle,
} from "../index";
import type { ConversationWorkingMemory } from "@/lib/security/history-token";

function chat(...messages: string[]) {
  let memory: ConversationWorkingMemory | undefined;
  for (const message of messages.slice(0, -1)) {
    const step = guideDataRequest(message, memory);
    if (!step || typeof step === "string") throw new Error(message + " -> " + step);
    memory = step.workingMemory;
  }
  return guideDataRequest(messages[messages.length - 1], memory);
}

describe("Ontology Data Guide: Option A Clarification & Dissemination Chain", () => {
  it("keeps answers across short turns for inflasi", () => {
    expect(chat("inflasi", "Kaltim", "Bulanan", "2025", "November", "y-on-y")).toMatch(
      /Inflasi .*Timur y-on-y November 2025/i,
    );
    expect(chat("inflasi", "Indonesia", "Tahunan (y-on-y)", "November 2025")).toMatch(
      /Indonesia y-on-y November 2025/i,
    );
    expect(chat("inflasi", "Kaltim", "Triwulanan", "2025", "Triwulan II", "m-to-m")).toMatch(
      /Triwulan 2 2025 per bulan/,
    );
    expect(chat("inflasi", "Kaltim November 2025 yoy")).toMatch(/Timur y-on-y November 2025/);
    expect(chat("inflasi", "Indonesia terbaru")).toMatch(/Inflasi Indonesia terbaru/i);

    // Cities outside built-in FALLBACK_DOMAINS (e.g. Banjarmasin) must continue Step 2 cleanly instead of escaping to a generic search
    const bjmStep1 = guideDataRequest("inflasi");
    expect(bjmStep1 && typeof bjmStep1 !== "string").toBe(true);
    const bjmStep2 =
      bjmStep1 && typeof bjmStep1 !== "string"
        ? guideDataRequest("banjarmasin", bjmStep1.workingMemory)
        : undefined;
    expect(bjmStep2 && typeof bjmStep2 !== "string" && bjmStep2.clarification).toMatchObject({
      topic: "Inflasi",
      step: 2,
      selectedSummary: [{ label: "Wilayah", value: "Banjarmasin" }],
    });
    expect(chat("inflasi", "banjarmasin terbaru")).toMatch(/Inflasi Banjarmasin terbaru/i);
    // Refusal/courtesy replies still exit clarification cleanly
    if (bjmStep1 && typeof bjmStep1 !== "string") {
      expect(guideDataRequest("batal", bjmStep1.workingMemory)).toBeUndefined();
      expect(guideDataRequest("halo", bjmStep1.workingMemory)).toBeUndefined();
    }

    // Structured grill-me clarification card metadata
    const step1 = guideDataRequest("inflasi");
    expect(step1 && typeof step1 !== "string" && step1.clarification).toMatchObject({
      topic: "Inflasi",
      step: 1,
      allowOther: true,
    });
    const step2 =
      step1 && typeof step1 !== "string"
        ? guideDataRequest("Kaltim", step1.workingMemory)
        : undefined;
    expect(step2 && typeof step2 !== "string" && step2.clarification).toMatchObject({
      topic: "Inflasi",
      step: 2,
      selectedSummary: [{ label: "Wilayah", value: "Kalimantan Timur" }],
    });
  });

  it("clarifies dimension instances for PDRB, LPE, kemiskinan, TPT, and NTP", () => {
    expect(chat("PDRB", "Kaltim", "Triwulanan", "2025", "Triwulan II", "ADHK (Harga Konstan)")).toMatch(
      /Produk Domestik Regional Bruto Kalimantan Timur ADHK Triwulan 2 2025/i,
    );
    expect(chat("pertumbuhan ekonomi", "Indonesia", "Triwulanan", "2025", "Triwulan III", "y-on-y")).toMatch(
      /Laju Pertumbuhan Ekonomi Indonesia y-on-y Triwulan 3 2025/i,
    );
    expect(chat("kemiskinan", "Jawa Tengah", "Semesteran", "2025", "Maret")).toMatch(
      /Kemiskinan Jawa Tengah Maret 2025/i,
    );
    expect(chat("TPT", "Indonesia", "Semesteran", "2025", "Agustus")).toMatch(
      /Tingkat Pengangguran Terbuka Indonesia Agustus 2025/i,
    );
    expect(chat("NTP", "Jawa Timur", "Bulanan", "2025", "Juni")).toMatch(
      /Nilai Tukar Petani Jawa Timur Juni 2025/i,
    );
    expect(chat("IPM", "Kaltim", "2025")).toMatch(/Indeks Pembangunan Manusia Kalimantan Timur 2025/i);

    // Annual-only indicators recommend "Terbaru" first and completed prior years instead of unreleased current year
    const ipmStep1 = guideDataRequest("IPM");
    const ipmYearStep =
      ipmStep1 && typeof ipmStep1 !== "string"
        ? guideDataRequest("surabaya", ipmStep1.workingMemory)
        : undefined;
    expect(ipmYearStep && typeof ipmYearStep !== "string").toBe(true);
    if (ipmYearStep && typeof ipmYearStep !== "string") {
      const now = new Date().getFullYear();
      const values = ipmYearStep.clarification?.options.map((o) => o.value) ?? [];
      expect(values[0]).toBe("Terbaru");
      expect(ipmYearStep.clarification?.options[0]?.recommended).toBe(true);
      expect(values).toContain(String(now - 1));
      expect(values).not.toContain(String(now));
      expect(ipmYearStep.clarification?.allowOther).toBe(true);
    }
  });

  it("navigates from indicators or surveys to publication series and table patterns", () => {
    expect(chat("TPT hasil survei apa?")).toMatchObject({
      answer: expect.stringContaining("Sakernas"),
    });
    expect(chat("Sakernas", "survei itu dipublikasikan ke publikasi apa?")).toMatchObject({
      answer: expect.stringContaining("Keadaan Angkatan Kerja"),
    });
    expect(chat("inflasi", "sumbernya?")).toMatchObject({
      answer: expect.stringContaining("Survei Harga Konsumen"),
    });
    expect(chat("kemiskinan nyarinya di publikasi apa dan tabel apa?")).toMatchObject({
      answer: expect.stringContaining("Profil Kemiskinan"),
    });
    expect(chat("PDRB nyarinya di publikasi apa?")).toMatchObject({
      answer: expect.stringContaining("Produk Domestik Bruto Indonesia Triwulanan"),
    });
    expect(chat("Sensus Ekonomi dipublikasikan ke publikasi apa?")).toMatchObject({
      answer: expect.stringContaining("Hasil Sensus Ekonomi"),
    });
  });

  it("lets independent and already-specific queries pass through", () => {
    expect(chat("inflasi", "PDRB Kaltim 2025")).toBeUndefined();
    expect(chat("inflasi terbaru kaltim 2026 bandingkan dengan kalsel")).toBeUndefined();
    expect(chat("Data inflasi Kalimantan Timur")).toBeUndefined();
    expect(chat("Persentase penduduk miskin Indonesia terbaru")).toBeUndefined();
    expect(chat("Di mana saya bisa mengunduh Provinsi Kalimantan Timur Dalam Angka 2025?")).toBeUndefined();
    expect(chat("Di mana saya bisa mengunduh PDF BRS inflasi terbaru?")).toBeUndefined();
  });

  it("keeps dissemination registry aligned with Tier 0 concepts and RDF/OWL exports", () => {
    const validIds = new Set(BPS_ONTOLOGY_CONCEPTS.map((c) => c.id));
    for (const g of BPS_DISSEMINATION_GUIDES) {
      if (g.activityId) {
        expect(validIds.has(g.activityId), `Invalid activityId: ${g.activityId}`).toBe(true);
      }
      for (const t of g.topics) {
        const id = t.startsWith("bps:") ? t : `bps:${t}`;
        expect(validIds.has(id), `Invalid topic ID: ${id}`).toBe(true);
      }
    }

    const ttl = exportOntologyAsTurtle();
    expect(ttl).toContain("scheme:bps-statistics-v1 a owl:Ontology .");
    expect(ttl).toContain("bps:confusedWith a owl:ObjectProperty, owl:SymmetricProperty .");
    expect(ttl).toContain("bps-schema:publishedIn");
    expect(ttl).toContain("bps-schema:tableKeyword");

    const jsonld = exportOntologyAsSkosJsonLd() as { "@graph": Array<Record<string, unknown>> };
    const inflasi = jsonld["@graph"].find((n) => n["@id"] === "bps:inflasi");
    expect(inflasi?.publishedIn).toBeTruthy();
    expect(inflasi?.tableKeyword).toBeTruthy();
    expect(inflasi?.dimensionFrequency).toEqual(["monthly", "quarterly", "annual"]);
  });
});
