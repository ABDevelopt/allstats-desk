/**
 * Layer 5 Quantitative IR Benchmark for the real local ONNX Transformer Reranker
 * (`onnx-community/bge-reranker-v2-m3-ONNX`, q8) across 15 hard Indonesian BPS scenarios
 * (5 candidate documents each = 75 query-document pairs).
 *
 * Compares Stage-1 Only vs Stage-1 + Cross-Encoder Fusion on MRR@5, NDCG@3, Hit@1,
 * P50/P95 CPU latency, and RSS memory.
 *
 * Usage:
 *   npm run reranker:benchmark
 */

import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier) &&
      context.parentURL?.startsWith("file:")
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const tsCandidate = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(tsCandidate)) {
        return { url: pathToFileURL(tsCandidate).href, shortCircuit: true };
      }
      const indexCandidate = path.resolve(parentDir, specifier, "index.ts");
      if (fs.existsSync(indexCandidate)) {
        return { url: pathToFileURL(indexCandidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

process.env.BPS_RERANKER_ENABLED = "true";

const searchUtils = await import(
  pathToFileURL(path.join(projectRoot, "src/lib/bps/search-utils.ts")).href
);
const reranker = await import(
  pathToFileURL(path.join(projectRoot, "src/lib/bps/semantic-reranker.ts")).href
);
const ontology = await import(
  pathToFileURL(path.join(projectRoot, "src/lib/bps/ontology/index.ts")).href
);

/**
 * 15 realistic, challenging Indonesian & bilingual BPS ranking scenarios.
 * `rel`: 2 = ideal primary match, 1 = secondary relevant, 0 = distractor / false friend.
 */
const SCENARIOS = [
  {
    name: "PDRB Lapangan Usaha vs Implisit/IBS",
    query: "pertumbuhan ekonomi menurut sektor lapangan usaha",
    docs: [
      { id: "d1", title: "Laju Indeks Implisit PDRB Menurut Lapangan Usaha", date: "2026-02-01", rel: 0 },
      { id: "d2", title: "Pertumbuhan Produksi Industri Besar dan Sedang (IBS)", date: "2026-02-01", rel: 0 },
      { id: "d3", title: "Laju Pertumbuhan PDRB Atas Dasar Harga Konstan Menurut Lapangan Usaha", date: "2026-02-01", rel: 2 },
      { id: "d4", title: "Distribusi Persentase PDRB Atas Dasar Harga Berlaku Menurut Lapangan Usaha", date: "2026-02-01", rel: 1 },
      { id: "d5", title: "Jumlah Perusahaan Konstruksi Menurut Skala Usaha", date: "2026-02-01", rel: 0 },
    ],
  },
  {
    name: "Harga Makanan Melonjak -> Inflasi Pangan",
    query: "kenapa harga bahan makanan melonjak bulan ini",
    docs: [
      { id: "d1", title: "Produksi Tanaman Pangan Padi dan Palawija Menurut Provinsi", date: "2026-02-01", rel: 0 },
      { id: "d2", title: "Inflasi Kelompok Makanan, Minuman dan Tembakau (m-to-m dan y-on-y)", date: "2026-02-01", rel: 2 },
      { id: "d3", title: "Indeks Harga Konsumen (IHK) Menurut Kelompok Pengeluaran", date: "2026-02-01", rel: 1 },
      { id: "d4", title: "Luas Panen Hortikultura Sayuran dan Buah-buahan", date: "2026-02-01", rel: 0 },
      { id: "d5", title: "Jumlah Rumah Makan dan Restoran Menurut Kabupaten", date: "2026-02-01", rel: 0 },
    ],
  },
  {
    name: "False Friend: Kesejahteraan Petani Sawit -> NTPR",
    query: "kesejahteraan petani perkebunan sawit",
    docs: [
      { id: "d1", title: "Luas Areal Perkebunan Kelapa Sawit Menurut Provinsi", date: "2026-01-15", rel: 0 },
      { id: "d2", title: "Produksi Kelapa Sawit Perkebunan Besar dan Rakyat", date: "2026-01-15", rel: 0 },
      { id: "d3", title: "Nilai Tukar Petani Tanaman Perkebunan Rakyat (NTPR)", date: "2026-01-15", rel: 2 },
      { id: "d4", title: "Nilai Tukar Petani (NTP) Menurut Subsektor", date: "2026-01-15", rel: 1 },
      { id: "d5", title: "Ekspor Minyak Kelapa Sawit (CPO) Menurut Negara Tujuan", date: "2026-01-15", rel: 0 },
    ],
  },
  {
    name: "Cross-lingual EN->ID: Unemployment by Education",
    query: "unemployment rate by education level",
    docs: [
      { id: "d1", title: "Angka Partisipasi Sekolah (APS) Menurut Jenjang Pendidikan", date: "2025-11-01", rel: 0 },
      { id: "d2", title: "Jumlah Sekolah, Guru, dan Murid SMA/SMK Menurut Provinsi", date: "2025-11-01", rel: 0 },
      { id: "d3", title: "Tingkat Pengangguran Terbuka (TPT) Menurut Pendidikan Tertinggi yang Ditamatkan", date: "2025-11-01", rel: 2 },
      { id: "d4", title: "Penduduk Berumur 15 Tahun Ke Atas Menurut Kegiatan Utama", date: "2025-11-01", rel: 1 },
      { id: "d5", title: "Rata-rata Lama Sekolah (RLS) Penduduk Usia 25 Tahun Ke Atas", date: "2025-11-01", rel: 0 },
    ],
  },
  {
    name: "Kesenjangan Kaya Miskin -> Gini Ratio",
    query: "kesenjangan kaya miskin antara kota dan desa",
    docs: [
      { id: "d1", title: "Jumlah Desa dan Kelurahan Menurut Klasifikasi Perkotaan Perdesaan", date: "2025-09-01", rel: 0 },
      { id: "d2", title: "Gini Ratio Menurut Provinsi dan Daerah Perkotaan/Perdesaan", date: "2025-09-01", rel: 2 },
      { id: "d3", title: "Distribusi Pembagian Pengeluaran per Kapita Menurut Kriteria Bank Dunia", date: "2025-09-01", rel: 1 },
      { id: "d4", title: "Kepadatan Penduduk Menurut Provinsi", date: "2025-09-01", rel: 0 },
      { id: "d5", title: "Jumlah Pasar Tradisional di Wilayah Perkotaan dan Perdesaan", date: "2025-09-01", rel: 0 },
    ],
  },
  {
    name: "Okupansi Hotel Bintang -> TPK",
    query: "persentase kamar hotel bintang yang terisi",
    docs: [
      { id: "d1", title: "Jumlah Akomodasi, Kamar, dan Tempat Tidur Hotel Bintang", date: "2026-01-05", rel: 0 },
      { id: "d2", title: "Rata-rata Lama Menginap Tamu (RLMT) Hotel Bintang", date: "2026-01-05", rel: 1 },
      { id: "d3", title: "Tingkat Penghunian Kamar (TPK) Hotel Bintang Menurut Provinsi", date: "2026-01-05", rel: 2 },
      { id: "d4", title: "Jumlah Kunjungan Wisatawan Mancanegara Menurut Pintu Masuk", date: "2026-01-05", rel: 0 },
      { id: "d5", title: "Tarif Rata-rata Kamar Hotel Nonbintang", date: "2026-01-05", rel: 0 },
    ],
  },
  {
    name: "Pemuda Tidak Sekolah Tidak Kerja -> NEET",
    query: "persentase anak muda yang tidak sekolah dan tidak bekerja",
    docs: [
      { id: "d1", title: "Angka Partisipasi Murni (APM) Jenjang SD, SMP, SMA", date: "2025-11-05", rel: 0 },
      { id: "d2", title: "Proporsi Remaja dan Dewasa Muda Usia 15-24 Tahun yang Tidak Berada dalam Pendidikan, Pekerjaan, atau Pelatihan (NEET)", date: "2025-11-05", rel: 2 },
      { id: "d3", title: "Tingkat Pengangguran Terbuka Penduduk Usia Muda", date: "2025-11-05", rel: 1 },
      { id: "d4", title: "Jumlah Penduduk Menurut Kelompok Umur dan Jenis Kelamin", date: "2025-11-05", rel: 0 },
      { id: "d5", title: "Jumlah Mahasiswa Perguruan Tinggi Negeri dan Swasta", date: "2025-11-05", rel: 0 },
    ],
  },
  {
    name: "Batas Pengeluaran Minimal Miskin -> Garis Kemiskinan",
    query: "nominal batas minimal pengeluaran agar tidak miskin",
    docs: [
      { id: "d1", title: "Indeks Keparahan Kemiskinan (P2) Menurut Provinsi", date: "2025-07-15", rel: 0 },
      { id: "d2", title: "Garis Kemiskinan (Rupiah/Kapita/Bulan) Makanan dan Bukan Makanan", date: "2025-07-15", rel: 2 },
      { id: "d3", title: "Persentase Penduduk Miskin (P0) Menurut Daerah", date: "2025-07-15", rel: 1 },
      { id: "d4", title: "Rata-rata Upah Minimum Provinsi (UMP)", date: "2025-07-15", rel: 0 },
      { id: "d5", title: "Rata-rata Pengeluaran Konsumsi Rokok Rumah Tangga", date: "2025-07-15", rel: 0 },
    ],
  },
  {
    name: "Lama Tinggal Turis Asing -> RLMT",
    query: "berapa malam rata-rata turis asing menginap di hotel",
    docs: [
      { id: "d1", title: "Jumlah Kunjungan Wisatawan Mancanegara Menurut Kebangsaan", date: "2026-01-02", rel: 0 },
      { id: "d2", title: "Tingkat Penghunian Kamar (TPK) Hotel Berbintang", date: "2026-01-02", rel: 0 },
      { id: "d3", title: "Rata-rata Lama Menginap Tamu Asing dan Domestik pada Hotel Bintang", date: "2026-01-02", rel: 2 },
      { id: "d4", title: "Rata-rata Pengeluaran Wisatawan Mancanegara per Kunjungan", date: "2026-01-02", rel: 1 },
      { id: "d5", title: "Jumlah Penerbangan Internasional di Bandara Utama", date: "2026-01-02", rel: 0 },
    ],
  },
  {
    name: "Pekerja Paruh Waktu Terpaksa -> Setengah Pengangguran",
    query: "pekerja jam kerja kurang dari 35 jam yang masih cari kerja tambahan",
    docs: [
      { id: "d1", title: "Tingkat Partisipasi Angkatan Kerja (TPAK) Menurut Jenis Kelamin", date: "2025-11-05", rel: 0 },
      { id: "d2", title: "Tingkat Setengah Pengangguran Menurut Provinsi", date: "2025-11-05", rel: 2 },
      { id: "d3", title: "Penduduk Bekerja Menurut Jumlah Jam Kerja Seminggu", date: "2025-11-05", rel: 1 },
      { id: "d4", title: "Rata-rata Upah Bersih Buruh Menurut Lapangan Pekerjaan", date: "2025-11-05", rel: 0 },
      { id: "d5", title: "Jumlah Pencari Kerja Terdaftar di Dinas Tenaga Kerja", date: "2025-11-05", rel: 0 },
    ],
  },
  {
    name: "Investasi Fisik PDRB -> PMTB",
    query: "belanja barang modal bangunan dan mesin dalam pdb pengeluaran",
    docs: [
      { id: "d1", title: "Pengeluaran Konsumsi Rumah Tangga (PK-RT) PDB Pengeluaran", date: "2026-02-05", rel: 0 },
      { id: "d2", title: "Pembentukan Modal Tetap Bruto (PMTB) PDB Atas Dasar Harga Berlaku dan Konstan", date: "2026-02-05", rel: 2 },
      { id: "d3", title: "Pengeluaran Konsumsi Pemerintah PDB Pengeluaran", date: "2026-02-05", rel: 0 },
      { id: "d4", title: "Indeks Kemahalan Konstruksi (IKK) Menurut Kabupaten/Kota", date: "2026-02-05", rel: 0 },
      { id: "d5", title: "Laju Pertumbuhan PDB Menurut Pengeluaran", date: "2026-02-05", rel: 1 },
    ],
  },
  {
    name: "Perpindahan Penduduk 5 Tahun Terakhir -> Migrasi Risen",
    query: "penduduk yang pindah provinsi dalam lima tahun terakhir",
    docs: [
      { id: "d1", title: "Jumlah Penduduk Hasil Proyeksi Menurut Provinsi", date: "2025-06-01", rel: 0 },
      { id: "d2", title: "Migrasi Seumur Hidup Menurut Provinsi Tempat Lahir", date: "2025-06-01", rel: 1 },
      { id: "d3", title: "Migrasi Risen Masuk, Keluar, dan Neto Menurut Provinsi (Hasil Long Form SP2020)", date: "2025-06-01", rel: 2 },
      { id: "d4", title: "Kepadatan Penduduk per Kilometer Persegi", date: "2025-06-01", rel: 0 },
      { id: "d5", title: "Jumlah Penumpang Angkutan Udara Domestik", date: "2025-06-01", rel: 0 },
    ],
  },
  {
    name: "Surplus Defisit Dagang -> Neraca Perdagangan",
    query: "selisih nilai ekspor dan impor migas nonmigas",
    docs: [
      { id: "d1", title: "Volume Impor Beras Menurut Negara Asal", date: "2026-02-15", rel: 0 },
      { id: "d2", title: "Neraca Perdagangan Luar Negeri Indonesia (Ekspor, Impor, dan Saldo)", date: "2026-02-15", rel: 2 },
      { id: "d3", title: "Nilai Ekspor Migas dan Nonmigas Menurut Golongan Barang HS", date: "2026-02-15", rel: 1 },
      { id: "d4", title: "Indeks Harga Perdagangan Besar (IHPB) Sektor Perdagangan", date: "2026-02-15", rel: 0 },
      { id: "d5", title: "Jumlah Kapal Bongkar Muat di Pelabuhan Utama", date: "2026-02-15", rel: 0 },
    ],
  },
  {
    name: "Akses Air Bersih & Jamban -> Sanitasi & Air Minum Layak",
    query: "persentase rumah tangga dengan akses air bersih dan jamban layak",
    docs: [
      { id: "d1", title: "Jumlah Pelanggan Perusahaan Air Minum (PDAM)", date: "2025-12-01", rel: 0 },
      { id: "d2", title: "Persentase Rumah Tangga Menurut Sumber Air Minum Layak dan Fasilitas Sanitasi Layak", date: "2025-12-01", rel: 2 },
      { id: "d3", title: "Persentase Rumah Tangga yang Menempati Hunian Layak", date: "2025-12-01", rel: 1 },
      { id: "d4", title: "Indeks Kualitas Air Sungai Nasional", date: "2025-12-01", rel: 0 },
      { id: "d5", title: "Curah Hujan Bulanan Menurut Stasiun Pengamatan", date: "2025-12-01", rel: 0 },
    ],
  },
  {
    name: "Kualitas Hidup & Komponen SDM -> IPM",
    query: "indeks kualitas pembangunan sumber daya manusia daerah",
    docs: [
      { id: "d1", title: "Jumlah Penduduk Usia Produktif 15-64 Tahun", date: "2025-11-15", rel: 0 },
      { id: "d2", title: "Indeks Pembangunan Manusia (IPM) Menurut Provinsi dan Komponen Penyusun", date: "2025-11-15", rel: 2 },
      { id: "d3", title: "Angka Harapan Hidup (AHH) saat Lahir Menurut Provinsi", date: "2025-11-15", rel: 1 },
      { id: "d4", title: "Jumlah Tenaga Kesehatan di Puskesmas", date: "2025-11-15", rel: 0 },
      { id: "d5", title: "Indeks Pembangunan TIK (IP-TIK) Menurut Provinsi", date: "2025-11-15", rel: 0 },
    ],
  },
];

function computeMrrAt5(ranked) {
  for (let i = 0; i < Math.min(5, ranked.length); i++) {
    if (ranked[i].rel === 2) return 1 / (i + 1);
  }
  return 0;
}

function computeNdcgAt3(ranked) {
  const dcg = (arr) =>
    arr
      .slice(0, 3)
      .reduce((sum, item, i) => sum + (Math.pow(2, item.rel) - 1) / Math.log2(i + 2), 0);
  const ideal = [...ranked].sort((a, b) => b.rel - a.rel);
  const idcg = dcg(ideal);
  return idcg > 0 ? dcg(ranked) / idcg : 0;
}

console.log("Loading local ONNX Cross-Encoder...");
const info = await reranker.warmupSemanticReranker();
console.log(`Loaded ${info.modelId} (${info.dtype}) in ${info.loadMs} ms\n`);

let s1Mrr = 0;
let s1Ndcg = 0;
let s1Hit1 = 0;
let s2Mrr = 0;
let s2Ndcg = 0;
let s2Hit1 = 0;
const latencies = [];

for (const sc of SCENARIOS) {
  const ont = ontology.resolveBpsOntology(sc.query);
  const stage1Ranked = searchUtils.rankSearchResults(sc.docs, {
    query: sc.query,
    requestedDomain: "0000",
    ontology: ont,
  });

  const t0 = performance.now();
  const stage2Ranked = await reranker.rerankCandidatesWithTransformer(stage1Ranked, {
    query: sc.query,
    ontology: ont,
    timeoutMs: 10_000,
    getStage1: (doc) => {
      const b = searchUtils.scoreSearchResultStage1(doc, {
        query: sc.query,
        requestedDomain: "0000",
        ontology: ont,
      });
      return {
        text: doc.title,
        heuristicScore: b.heuristicScore,
        recencyScore: b.recencyScore,
        domainTierScore: b.domainTierScore,
      };
    },
  });
  latencies.push(Math.round(performance.now() - t0));

  s1Mrr += computeMrrAt5(stage1Ranked);
  s1Ndcg += computeNdcgAt3(stage1Ranked);
  if (stage1Ranked[0].rel === 2) s1Hit1++;

  s2Mrr += computeMrrAt5(stage2Ranked);
  s2Ndcg += computeNdcgAt3(stage2Ranked);
  if (stage2Ranked[0].rel === 2) s2Hit1++;

  const s1Ok = stage1Ranked[0].rel === 2 ? "OK" : "MISS";
  const s2Ok = stage2Ranked[0].rel === 2 ? "OK" : "MISS";
  console.log(
    `[${s1Ok} -> ${s2Ok}] ${sc.name} (${latencies[latencies.length - 1]}ms) | Top1: ${stage2Ranked[0].title}`,
  );
}

const n = SCENARIOS.length;
const sortedLat = [...latencies].sort((a, b) => a - b);
const p50 = sortedLat[Math.floor(sortedLat.length * 0.5)];
const p95 = sortedLat[Math.min(sortedLat.length - 1, Math.floor(sortedLat.length * 0.95))];
const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

const summary = {
  model: `${info.modelId} (${info.dtype})`,
  scenarios: n,
  stage1Only: {
    hitAt1: `${s1Hit1}/${n} (${Math.round((s1Hit1 / n) * 100)}%)`,
    mrrAt5: Number((s1Mrr / n).toFixed(4)),
    ndcgAt3: Number((s1Ndcg / n).toFixed(4)),
  },
  stage2TransformerFusion: {
    hitAt1: `${s2Hit1}/${n} (${Math.round((s2Hit1 / n) * 100)}%)`,
    mrrAt5: Number((s2Mrr / n).toFixed(4)),
    ndcgAt3: Number((s2Ndcg / n).toFixed(4)),
  },
  latency5DocsMs: { p50, p95, avg: Math.round(latencies.reduce((a, b) => a + b, 0) / n) },
  rssMb,
};

console.log("\n=== BENCHMARK SUMMARY ===");
console.log(JSON.stringify(summary, null, 2));

if (s2Mrr / n < 0.9 || s2Ndcg / n < 0.9 || s2Hit1 / n < 0.85) {
  console.error("Benchmark target gate not met!");
  process.exit(1);
}
