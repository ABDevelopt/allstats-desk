import { describe, expect, it } from "vitest";
import { resolveBpsOntology } from "../index";

interface GoldenTargetCase {
  category: "layman" | "acronym" | "disambiguation";
  query: string;
  expectedIds: string[];
}

const TARGET_GOLDEN_QUERIES: GoldenTargetCase[] = [
  // 16 Layman Indonesian queries -> official BPS concepts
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
  {
    category: "layman",
    query: "target nol persen warga miskin ekstrem di daerah",
    expectedIds: ["bps:kemiskinan_ekstrem"],
  },
  {
    category: "layman",
    query: "angka anak pendek kurang gizi balita nasional",
    expectedIds: ["bps:stunting"],
  },
  {
    category: "layman",
    query: "persentase rumah layak huni dan rumah kumuh",
    expectedIds: ["bps:rumah_layak_huni"],
  },
  {
    category: "layman",
    query: "akses air bersih rumah tangga dan sanitasi layak",
    expectedIds: ["bps:sanitasi_air_minum_layak"],
  },
  {
    category: "layman",
    query: "jumlah toko online dan usaha jualan online di indonesia",
    expectedIds: ["bps:e_commerce"],
  },
  {
    category: "layman",
    query: "anak muda tidak sekolah dan tidak kerja di jawa timur",
    expectedIds: ["bps:neet"],
  },

  // 16 Difficult BPS Acronym & Technical Term queries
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
  {
    category: "acronym",
    query: "berapa proporsi pemuda NEET indonesia 2025",
    expectedIds: ["bps:neet"],
  },
  {
    category: "acronym",
    query: "kontribusi PMTB terhadap pertumbuhan ekonomi",
    expectedIds: ["bps:pmtb"],
  },
  {
    category: "acronym",
    query: "berapa skor IP-TIK provinsi kalimantan timur",
    expectedIds: ["bps:indeks_pembangunan_tik"],
  },
  {
    category: "acronym",
    query: "angka kematian ibu MMR hasil long form SP2020",
    expectedIds: ["bps:rasio_kematian_ibu"],
  },
  {
    category: "acronym",
    query: "perkembangan IKLH kualitas lingkungan hidup",
    expectedIds: ["bps:indeks_kualitas_lingkungan"],
  },
  {
    category: "acronym",
    query: "indeks kebahagiaan SPTK provinsi maluku utara",
    expectedIds: ["bps:indeks_kebahagiaan"],
  },

  // 10 Disambiguation & Composite Component queries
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
  {
    category: "disambiguation",
    query: "apa beda KBJI dan KBLI di BPS?",
    expectedIds: ["bps:kbji", "bps:kbli"],
  },
  {
    category: "disambiguation",
    query: "beda migrasi risen dan migrasi seumur hidup",
    expectedIds: ["bps:migrasi_risen"],
  },
  {
    category: "disambiguation",
    query: "beda inflasi inti dan inflasi harga bergejolak volatile food",
    expectedIds: ["bps:inflasi_inti"],
  },
  {
    category: "disambiguation",
    query: "perbedaan PK-RT PDB pengeluaran dan pengeluaran per kapita",
    expectedIds: ["bps:konsumsi_rumah_tangga", "bps:pengeluaran_per_kapita"],
  },
  {
    category: "disambiguation",
    query: "apa itu KBKI kode komoditas barang dan jasa BPS?",
    expectedIds: ["bps:kbki"],
  },
];

// 8 Long-Tail Pass-Through queries that must NOT falsely activate the core ontology
const LONG_TAIL_PASSTHROUGH_QUERIES = [
  "produksi buah durian menurut kabupaten di kalimantan timur",
  "jumlah menara telekomunikasi bts per kecamatan",
  "luas wilayah menurut kecamatan di penajam paser utara",
  "banyaknya jembatan dan panjang jalan kabupaten 2024",
  "jumlah koperasi simpan pinjam aktif menurut desa",
  "jumlah mahasiswa kampus ITB di kota bandung",
  "harga aki motor bekas di pasar lokal",
  "banyaknya masjid dan mushola menurut kecamatan",
];

describe("BPS Ontology Phase 2 Golden Benchmark (50 Queries)", () => {
  it("achieves >= 96% concept resolution accuracy on 42 target queries", () => {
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

  it("achieves 0% false positives on 8 long-tail pass-through queries", () => {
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

  it("runs average in-memory resolution under 5 ms across all 50 queries", () => {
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
