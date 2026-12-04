import { describe, expect, it } from "vitest";
import { resolveBpsOntology } from "../index";

interface GoldenTargetCase {
  category: "layman" | "acronym" | "disambiguation";
  query: string;
  expectedIds: string[];
}

const TARGET_GOLDEN_QUERIES: GoldenTargetCase[] = [
  // 10 Layman Indonesian queries -> official BPS concepts
  {
    category: "layman",
    query: "bagaimana daya beli petani di kalimantan timur 2025?",
    expectedIds: ["bps:ntp"],
  },
  {
    category: "layman",
    query: "kesenjangan kaya miskin di indonesia terbaru",
    expectedIds: ["bps:gini_ratio"],
  },
  {
    category: "layman",
    query: "tingkat isian hotel bintang di bali",
    expectedIds: ["bps:tpk"],
  },
  {
    category: "layman",
    query: "kenapa harga sembako naik bulan ini",
    expectedIds: ["bps:inflasi"],
  },
  {
    category: "layman",
    query: "berapa lama turis menginap di hotel yogyakarta",
    expectedIds: ["bps:rlmt"],
  },
  {
    category: "layman",
    query: "jumlah orang nganggur di jawa barat",
    expectedIds: ["bps:tpt"],
  },
  {
    category: "layman",
    query: "kualitas hidup masyarakat penajam paser utara",
    expectedIds: ["bps:ipm"],
  },
  {
    category: "layman",
    query: "rata-rata jumlah anak per perempuan di sulawesi selatan",
    expectedIds: ["bps:tfr"],
  },
  {
    category: "layman",
    query: "surplus atau defisit dagang indonesia 2025",
    expectedIds: ["bps:neraca_perdagangan"],
  },
  {
    category: "layman",
    query: "kesejahteraan nelayan di maluku utara",
    expectedIds: ["bps:ntn"],
  },

  // 10 Difficult BPS Acronym & Technical Term queries
  {
    category: "acronym",
    query: "data P1 dan P2 kemiskinan jawa tengah",
    expectedIds: ["bps:p1", "bps:p2"],
  },
  {
    category: "acronym",
    query: "apa itu ICOR dalam ekonomi daerah?",
    expectedIds: ["bps:icor"],
  },
  {
    category: "acronym",
    query: "indikator LU1 sampai LU4 sakernas terbaru",
    expectedIds: ["bps:underutilization"],
  },
  {
    category: "acronym",
    query: "berapa nilai NTUP provinsi lampung 2025",
    expectedIds: ["bps:ntup"],
  },
  {
    category: "acronym",
    query: "perkembangan IHPB bahan bangunan nasional",
    expectedIds: ["bps:ihpb"],
  },
  {
    category: "acronym",
    query: "berapa RLMT hotel berbintang di DKI Jakarta",
    expectedIds: ["bps:rlmt"],
  },
  {
    category: "acronym",
    query: "tren AKB dan IMR hasil sensus penduduk long form",
    expectedIds: ["bps:akb_imr"],
  },
  {
    category: "acronym",
    query: "pertumbuhan produksi IBS triwulan IV",
    expectedIds: ["bps:ibs"],
  },
  {
    category: "acronym",
    query: "pengelompokan kode KBLI lapangan usaha",
    expectedIds: ["bps:kbli"],
  },
  {
    category: "acronym",
    query: "perbandingan IPG dan IDG kalimantan timur",
    expectedIds: ["bps:ipg", "bps:idg"],
  },

  // 5 Disambiguation & Composite Component queries
  {
    category: "disambiguation",
    query: "apa bedanya PDRB ADHB dan ADHK?",
    expectedIds: ["bps:pdrb_adhb", "bps:pdrb_adhk"],
  },
  {
    category: "disambiguation",
    query: "jelaskan beda TPT dan TPAK pada sakernas",
    expectedIds: ["bps:tpt", "bps:tpak"],
  },
  {
    category: "disambiguation",
    query: "apa perbedaan APM, APK, dan APS pendidikan?",
    expectedIds: ["bps:apm", "bps:apk", "bps:aps"],
  },
  {
    category: "disambiguation",
    query: "apa saja komponen penyusun IPM BPS?",
    expectedIds: ["bps:ipm"],
  },
  {
    category: "disambiguation",
    query: "beda inflasi y-on-y dan m-to-m",
    expectedIds: ["bps:inflasi"],
  },
];

// 5 Long-Tail Pass-Through queries that must NOT falsely activate the core ontology
const LONG_TAIL_PASSTHROUGH_QUERIES = [
  "produksi buah durian menurut kabupaten di kalimantan timur",
  "jumlah menara telekomunikasi bts per kecamatan",
  "luas wilayah menurut kecamatan di penajam paser utara",
  "banyaknya jembatan dan panjang jalan kabupaten 2024",
  "jumlah koperasi simpan pinjam aktif menurut desa",
];

describe("BPS Ontology MVP Phase 1 Golden Benchmark (30 Queries)", () => {
  it("achieves >= 96% concept resolution accuracy on 25 target queries", () => {
    let passed = 0;
    const failures: string[] = [];

    for (const tc of TARGET_GOLDEN_QUERIES) {
      const res = resolveBpsOntology(tc.query);
      const matchedIds = res.matches.map((m) => m.concept.id);
      const allFound = tc.expectedIds.every((id) => matchedIds.includes(id));

      if (res.activated && allFound) {
        passed++;
      } else {
        failures.push(
          `[${tc.category}] "${tc.query}" -> expected [${tc.expectedIds.join(", ")}], got [${matchedIds.join(", ")}]`,
        );
      }
    }

    const accuracy = passed / TARGET_GOLDEN_QUERIES.length;
    expect(failures, failures.join("\n")).toEqual([]);
    expect(accuracy).toBeGreaterThanOrEqual(0.96);
  });

  it("achieves 0% false positives on 5 long-tail pass-through queries", () => {
    const falsePositives: string[] = [];
    for (const query of LONG_TAIL_PASSTHROUGH_QUERIES) {
      const res = resolveBpsOntology(query);
      if (res.activated) {
        falsePositives.push(
          `"${query}" falsely activated: ${res.matches.map((m) => `${m.concept.id}(${m.matchedPhrase})`).join(", ")}`,
        );
      }
    }
    expect(falsePositives, falsePositives.join("\n")).toEqual([]);
  });

  it("runs average in-memory resolution under 5 ms across all 30 queries", () => {
    const allQueries = [
      ...TARGET_GOLDEN_QUERIES.map((t) => t.query),
      ...LONG_TAIL_PASSTHROUGH_QUERIES,
    ];
    // Warm up JIT
    resolveBpsOntology(allQueries[0]);

    const start = performance.now();
    for (const q of allQueries) {
      resolveBpsOntology(q);
    }
    const elapsedMs = performance.now() - start;
    const avgMs = elapsedMs / allQueries.length;

    expect(avgMs).toBeLessThan(5);
  });
});
