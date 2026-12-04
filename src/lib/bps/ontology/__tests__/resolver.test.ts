import { describe, expect, it } from "vitest";
import { executeAgentTool } from "@/lib/agent/tools";
import { scoreTableRelevance } from "@/lib/agent/orchestrator";
import type { BpsTableResult } from "@/lib/bps/types";
import { scoreDynamicVarRelevance } from "@/lib/bps/webapi";
import {
  BPS_ONTOLOGY_CONCEPTS,
  exportOntologyAsSkosJsonLd,
  getBpsConceptById,
  resolveBpsOntology,
} from "../index";

describe("BPS Statistical Ontology Graph Integrity & Guards", () => {
  it("contains 55 curated concepts with valid IDs and zero dangling graph relations", () => {
    expect(BPS_ONTOLOGY_CONCEPTS.length).toBe(55);

    const seenIds = new Set<string>();
    for (const c of BPS_ONTOLOGY_CONCEPTS) {
      expect(c.id.startsWith("bps:")).toBe(true);
      expect(seenIds.has(c.id)).toBe(false);
      seenIds.add(c.id);

      expect(c.prefLabel.trim().length).toBeGreaterThan(0);
      expect(c.plainDefinition.trim().length).toBeGreaterThan(20);
      expect(c.catalogKeywords.length).toBeGreaterThan(0);

      const allLinks = [
        ...(c.broader ?? []),
        ...(c.narrower ?? []),
        ...(c.components ?? []),
        ...(c.related ?? []),
        ...(c.confusedWith ?? []),
      ];
      for (const targetId of allLinks) {
        expect(
          getBpsConceptById(targetId),
          `Dangling relation ${c.id} -> ${targetId}`,
        ).toBeDefined();
      }
    }
  });

  it("prevents false acronym collisions with Indonesian regions and casual chat abbreviations", () => {
    // NTB as Nusa Tenggara Barat must NOT trigger bps:ntb (Nilai Tambah Bruto)
    const ntbRegion = resolveBpsOntology("kemiskinan di NTB 2025");
    expect(ntbRegion.activated).toBe(true);
    expect(ntbRegion.matches.map((m) => m.concept.id)).toContain("bps:kemiskinan");
    expect(ntbRegion.matches.map((m) => m.concept.id)).not.toContain("bps:ntb");

    // NTB with economic/value-added context SHOULD trigger bps:ntb
    const ntbConcept = resolveBpsOntology("rasio NTB nilai tambah usaha industri");
    expect(ntbConcept.activated).toBe(true);
    expect(ntbConcept.matches[0]?.concept.id).toBe("bps:ntb");

    // Lowercase casual "gk" (gak) and "dr" (dari) must NOT trigger GK or DR
    const casualGk = resolveBpsOntology("kenapa gk ada data produksi buah durian");
    expect(casualGk.activated).toBe(false);

    const casualDr = resolveBpsOntology("minta data dr bps tentang jumlah jembatan");
    expect(casualDr.activated).toBe(false);

    // Explicit uppercase GK triggers Garis Kemiskinan
    const upperGk = resolveBpsOntology("berapa GK Provinsi Jawa Barat 2025");
    expect(upperGk.activated).toBe(true);
    expect(upperGk.matches[0]?.concept.id).toBe("bps:garis_kemiskinan");
  });

  it("handles minor typos on key Indonesian statistical terms", () => {
    const typo1 = resolveBpsOntology("angka kemiskian kalimantan timur");
    expect(typo1.activated).toBe(true);
    expect(typo1.matches[0]?.concept.id).toBe("bps:kemiskinan");

    const typo2 = resolveBpsOntology("tingkat penganguran terbuka jawa barat");
    expect(typo2.activated).toBe(true);
    expect(typo2.matches[0]?.concept.id).toBe("bps:tpt");
  });

  it("lifts table and dynamic variable relevance scores for layman queries", () => {
    const ntpTable: BpsTableResult = {
      id: "tbl-ntp",
      title: "Nilai Tukar Petani (NTP) Menurut Provinsi, 2025",
      domain: "6400",
      source: "dynamic",
      subject: "Nilai Tukar Petani",
      headers: ["Provinsi", "2024", "2025"],
      rows: [["Kalimantan Timur", 132.4, 138.1]],
    };
    const ntpScore = scoreTableRelevance(ntpTable, "daya beli petani kalimantan timur", "daya beli petani");
    expect(ntpScore).toBeGreaterThanOrEqual(0.85);

    const giniTable: BpsTableResult = {
      id: "tbl-gini",
      title: "Gini Ratio Menurut Provinsi dan Daerah, 2024-2025",
      domain: "0000",
      source: "webapi",
      subject: "Kemiskinan dan Ketimpangan",
      headers: ["Provinsi", "2024", "2025"],
      rows: [["Indonesia", 0.379, 0.381]],
    };
    const giniScore = scoreTableRelevance(giniTable, "kesenjangan kaya miskin indonesia", "kesenjangan kaya miskin");
    expect(giniScore).toBeGreaterThanOrEqual(0.85);

    const ntpVarScore = scoreDynamicVarRelevance(
      { title: "Nilai Tukar Petani (NTP) Menurut Subsektor", sub_name: "Nilai Tukar Petani" },
      "daya beli petani",
    );
    const unrelatedVarScore = scoreDynamicVarRelevance(
      { title: "Luas Wilayah Menurut Kecamatan", sub_name: "Geografi" },
      "daya beli petani",
    );
    expect(ntpVarScore).toBeGreaterThan(unrelatedVarScore + 50);
  });

  it("exposes resolve_bps_concept agent tool with components and disambiguation", async () => {
    const out = await executeAgentTool("resolve_bps_concept", {
      query: "apa saja komponen penyusun IPM?",
    });
    expect(out.activated).toBe(true);
    const matches = out.matches as Array<Record<string, unknown>>;
    expect(matches[0]?.id).toBe("bps:ipm");
    expect(matches[0]?.components).toEqual([
      "Angka Harapan Hidup saat Lahir",
      "Harapan Lama Sekolah",
      "Rata-rata Lama Sekolah",
      "Pengeluaran per Kapita",
    ]);
  });

  it("exports valid SKOS JSON-LD graph containing all concepts", () => {
    const jsonld = exportOntologyAsSkosJsonLd();
    expect(jsonld["@type"]).toBe("skos:ConceptScheme");
    expect(Array.isArray(jsonld["@graph"])).toBe(true);
    expect((jsonld["@graph"] as unknown[]).length).toBe(BPS_ONTOLOGY_CONCEPTS.length);
  });
});
