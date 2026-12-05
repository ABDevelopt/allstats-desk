import { describe, expect, it } from "vitest";
import { BPS_ONTOLOGY_CONCEPTS } from "@/lib/bps/ontology";
import {
  CONCEPT_READING_GUIDES,
  KBLI_EVERYDAY_CASES,
  KBJI_EVERYDAY_CASES,
} from "@/lib/bps/ontology/learning-guides";
import { resolveBpsClassification } from "@/lib/bps/ontology/sqlite-store";

const validIds = new Set(BPS_ONTOLOGY_CONCEPTS.map((c) => c.id));

describe("Integritas panduan referensi ontologi (learning-guides.ts)", () => {
  it("semua ID konsep pada panduan membaca dan profil survei valid", () => {
    for (const [id, guide] of Object.entries(CONCEPT_READING_GUIDES)) {
      expect(validIds.has(id), `ID tidak ditemukan di ontologi: ${id}`).toBe(true);
      for (const prodId of guide.surveyProfile?.produces ?? []) {
        expect(validIds.has(prodId), `ID hasil survei tidak ditemukan: ${prodId}`).toBe(true);
      }
    }
  });

  it("semua kode contoh sehari-hari KBLI 2025 dan KBJI 2026 terverifikasi di SQLite", () => {
    for (const item of KBLI_EVERYDAY_CASES) {
      const res = resolveBpsClassification(item.code, { scheme: "kbli2025", limit: 5 });
      expect(res.exactMatch?.code, `Kode KBLI 2025 tidak ditemukan: ${item.code}`).toBe(item.code);
    }

    for (const item of KBJI_EVERYDAY_CASES) {
      const res = resolveBpsClassification(item.code, { scheme: "kbji2026", limit: 5 });
      expect(res.exactMatch?.code, `Kode KBJI 2026 tidak ditemukan: ${item.code}`).toBe(item.code);
    }
  });
});
