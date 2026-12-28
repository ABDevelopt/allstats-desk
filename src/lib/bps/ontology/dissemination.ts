/**
 * Authoritative BPS Dissemination Chain & Dimension Schema Registry.
 *
 * Maps the 4-hop statistical provenance chain:
 *   StatisticalActivity (Survei/Sensus)
 *     -> StatisticalIndicator (Indikator)
 *     -> PublicationSeries / BRS (Publikasi Rujukan)
 *     -> TableKeywords (Pola Tabel Pencarian)
 *
 * Also defines W3C RDF Data Cube-aligned dimension schemas so underspecified
 * queries (e.g. "inflasi", "PDRB", "kemiskinan") prompt for valid concrete
 * instance parameters (region, periodicity, year, subperiod, basis).
 */

export type DimensionFrequency = "monthly" | "quarterly" | "semiannual" | "annual";

export interface ConceptDimensionProfile {
  /** Supported reporting granularities for this concept. */
  frequencies: DimensionFrequency[];
  /** Valid subperiods when frequency is semiannual (e.g. Susenas Maret/September, Sakernas Feb/Agt/Nov). */
  semiannualPeriods?: string[];
  /** Optional measurement basis choices (e.g. y-on-y / m-to-m / y-to-d, or ADHB / ADHK). */
  basisChoices?: string[];
  /** Human-readable question prompt for the basis dimension. */
  basisQuestion?: string;
  /** Whether a quarterly selection asks for monthly data within that quarter (e.g. IHK/Inflasi). */
  quarterlyUsesMonthlyData?: boolean;
  /** Typical geographic granularity for user guidance. */
  regionScope: string;
}

export interface BpsDisseminationGuide {
  id: string;
  /** Official BPS survey, census, or compilation activity name. */
  survey: string;
  /** Optional canonical Tier 0 activity concept ID (e.g. "bps:sakernas"). */
  activityId?: string;
  /** Regex matching direct user mentions of this survey/activity. */
  match: RegExp;
  /** Canonical Tier 0 concept IDs (without "bps:" prefix) produced by this activity. */
  topics: string[];
  /** Authoritative BPS publication series & BRS titles where results are published. */
  publicationSeries: string[];
  /** Verified primary edition title (if a verified direct URL is available). */
  title: string;
  /** Verified direct bps.go.id publication URL (optional; omit rather than invent). */
  url?: string;
  /** Effective table search phrases/archetypes in BPS catalog. */
  tables: string[];
}

export const BPS_DISSEMINATION_GUIDES: readonly BpsDisseminationGuide[] = [
  {
    id: "shk",
    survey: "Survei Harga Konsumen (SHK)",
    match: /\b(shk|survei harga konsumen)\b/i,
    topics: ["inflasi", "ihk", "inflasi_inti"],
    publicationSeries: [
      "Indeks Harga Konsumen 150 Kabupaten/Kota di Indonesia",
      "Berita Resmi Statistik (BRS) Perkembangan Indeks Harga Konsumen",
      "Statistik Indonesia",
    ],
    title: "Indeks Harga Konsumen 150 Kabupaten/Kota di Indonesia 2025 (2022=100)",
    url: "https://www.bps.go.id/id/publication/2026/04/09/da0dd0e5fcbde579950b7e9f/indeks-harga-konsumen-150-kabupaten-kota-di-indonesia-2025-2022-100-.html",
    tables: [
      "Inflasi bulanan menurut wilayah",
      "Indeks Harga Konsumen menurut kelompok pengeluaran",
    ],
  },
  {
    id: "sakernas",
    survey: "Survei Angkatan Kerja Nasional (Sakernas)",
    activityId: "bps:sakernas",
    match: /\b(sakernas|survei angkatan kerja nasional)\b/i,
    topics: [
      "tpt",
      "tpak",
      "angkatan_kerja",
      "setengah_pengangguran",
      "underutilization",
      "pekerja_formal_informal",
      "upah_buruh",
      "bak",
      "neet",
      "kbji",
    ],
    publicationSeries: [
      "Keadaan Angkatan Kerja di Indonesia",
      "Keadaan Pekerja di Indonesia",
      "Berita Resmi Statistik (BRS) Keadaan Ketenagakerjaan Indonesia",
    ],
    title: "Keadaan Angkatan Kerja di Indonesia Agustus 2025",
    url: "https://www.bps.go.id/id/publication/2025/12/19/42a75ee61332755586fdfcdd/keadaan-angkatan-kerja-di-indonesia-agustus-2025.html",
    tables: [
      "Tingkat Pengangguran Terbuka menurut provinsi",
      "Tingkat Partisipasi Angkatan Kerja menurut provinsi",
      "Penduduk bekerja menurut lapangan usaha dan status pekerjaan",
    ],
  },
  {
    id: "susenas",
    survey: "Survei Sosial Ekonomi Nasional (Susenas)",
    activityId: "bps:susenas",
    match: /\b(susenas|survei sosial ekonomi nasional)\b/i,
    topics: [
      "pengeluaran_per_kapita",
      "kemiskinan",
      "p0",
      "p1",
      "p2",
      "garis_kemiskinan",
      "gini_ratio",
      "kemiskinan_ekstrem",
      "rumah_layak_huni",
      "sanitasi_air_minum_layak",
      "apm",
      "apk",
      "aps",
      "hls",
      "rls",
      "akses_internet",
      "angka_kesakitan",
      "imunisasi_asi",
    ],
    publicationSeries: [
      "Pengeluaran untuk Konsumsi Penduduk Indonesia",
      "Berita Resmi Statistik (BRS) Profil Kemiskinan di Indonesia",
      "Berita Resmi Statistik (BRS) Tingkat Ketimpangan Pengeluaran (Gini Ratio)",
      "Statistik Kesejahteraan Rakyat",
    ],
    title: "Pengeluaran untuk Konsumsi Penduduk Indonesia Maret 2025",
    url: "https://www.bps.go.id/id/publication/2025/10/10/755ea866289ba29e5104e58d/consumption-expenditure-of-population-of-indonesia-march-2025.html",
    tables: [
      "Rata-rata pengeluaran per kapita sebulan menurut kelompok komoditas",
      "Persentase penduduk miskin menurut provinsi dan daerah",
      "Garis kemiskinan menurut provinsi",
      "Rasio Gini menurut provinsi",
    ],
  },
  {
    id: "neraca",
    survey: "Kompilasi Neraca Nasional dan Regional BPS",
    match: /\b(neraca nasional|neraca regional|survei khusus pdrb|skpdrb)\b/i,
    topics: [
      "pdrb",
      "pdb",
      "lpe",
      "pdrb_adhb",
      "pdrb_adhk",
      "pdrb_per_kapita",
      "pmtb",
      "konsumsi_rumah_tangga",
      "icor",
    ],
    publicationSeries: [
      "Produk Domestik Bruto Indonesia Triwulanan",
      "Produk Domestik Regional Bruto Provinsi-Provinsi di Indonesia Menurut Lapangan Usaha",
      "Produk Domestik Regional Bruto Provinsi-Provinsi di Indonesia Menurut Pengeluaran",
      "Berita Resmi Statistik (BRS) Pertumbuhan Ekonomi Indonesia",
    ],
    title: "Produk Domestik Bruto Indonesia Triwulanan",
    tables: [
      "PDRB atas dasar harga berlaku menurut lapangan usaha",
      "PDRB atas dasar harga konstan menurut lapangan usaha",
      "Laju pertumbuhan PDRB menurut lapangan usaha",
    ],
  },
  {
    id: "ipm",
    survey: "Kompilasi Indeks Pembangunan Manusia (SP, Susenas, dan Proyeksi Penduduk)",
    match: /\b(kompilasi ipm|survei ipm)\b/i,
    topics: ["ipm", "ahh", "ipg", "idg"],
    publicationSeries: [
      "Indeks Pembangunan Manusia Indonesia",
      "Berita Resmi Statistik (BRS) Indeks Pembangunan Manusia",
      "Pembangunan Manusia Berbasis Gender",
    ],
    title: "Indeks Pembangunan Manusia Indonesia",
    tables: [
      "Indeks Pembangunan Manusia menurut provinsi",
      "Komponen IPM (UHH, HLS, RLS, Pengeluaran per Kapita)",
    ],
  },
  {
    id: "pertanian",
    survey: "Sensus Pertanian (ST), Survei Harga Perdesaan, dan KSA",
    activityId: "bps:sensus_pertanian",
    match: /\b(sensus pertanian|st2023|survei harga perdesaan|ksa|kerangka sampel area)\b/i,
    topics: [
      "ntp",
      "ntup",
      "ntn",
      "luas_panen_padi",
      "tanaman_pangan",
      "produksi_jagung",
      "perkebunan_kopi",
    ],
    publicationSeries: [
      "Berita Resmi Statistik (BRS) Perkembangan Nilai Tukar Petani",
      "Statistik Nilai Tukar Petani",
      "Luas Panen dan Produksi Padi di Indonesia (Hasil KSA)",
      "Hasil Sensus Pertanian 2023",
    ],
    title: "Statistik Nilai Tukar Petani dan Luas Panen Padi (KSA)",
    tables: [
      "Nilai Tukar Petani menurut provinsi dan subsektor",
      "Luas panen dan produksi padi menurut provinsi",
    ],
  },
  {
    id: "pariwisata",
    survey: "Survei Tingkat Penghunian Kamar Hotel (VHT-S) dan Statistik Pariwisata",
    match: /\b(vht-?s|survei hotel|survei akomodasi|survei pariwisata)\b/i,
    topics: ["tpk", "rlmt", "wisatawan"],
    publicationSeries: [
      "Berita Resmi Statistik (BRS) Perkembangan Pariwisata dan Transportasi Nasional",
      "Statistik Hotel dan Akomodasi Lainnya di Indonesia",
      "Statistik Kunjungan Wisatawan Mancanegara",
    ],
    title: "Statistik Hotel dan Akomodasi Lainnya di Indonesia",
    tables: [
      "Tingkat Penghunian Kamar hotel bintang menurut provinsi",
      "Rata-rata lama menginap tamu menurut provinsi",
      "Jumlah kunjungan wisatawan mancanegara menurut pintu masuk",
    ],
  },
  {
    id: "perdagangan",
    survey: "Kompilasi Dokumen Kepabeanan Ekspor-Impor (PEB/PIB)",
    match: /\b(dokumen kepabeanan|peb|pib|statistik perdagangan luar negeri)\b/i,
    topics: ["ekspor_impor", "neraca_perdagangan"],
    publicationSeries: [
      "Berita Resmi Statistik (BRS) Perkembangan Ekspor dan Impor Indonesia",
      "Buletin Statistik Perdagangan Luar Negeri (Ekspor dan Impor)",
      "Statistik Perdagangan Luar Negeri Indonesia",
    ],
    title: "Buletin Statistik Perdagangan Luar Negeri Indonesia",
    tables: [
      "Nilai ekspor dan impor migas dan nonmigas",
      "Neraca perdagangan Indonesia menurut negara tujuan dan asal",
    ],
  },
  {
    id: "sensus_penduduk",
    survey: "Sensus Penduduk (SP) dan Proyeksi Penduduk",
    activityId: "bps:sensus_penduduk",
    match: /\b(sensus penduduk|sp2020|long form sp2020|supas)\b/i,
    topics: [
      "jumlah_penduduk",
      "kepadatan_penduduk",
      "rasio_ketergantungan",
      "sex_ratio",
      "laju_pertumbuhan_penduduk",
      "tfr",
      "akb_imr",
      "migrasi_risen",
      "rasio_kematian_ibu",
      "kelahiran_cbr",
      "kematian_cdr",
    ],
    publicationSeries: [
      "Hasil Sensus Penduduk 2020",
      "Hasil Long Form Sensus Penduduk 2020",
      "Proyeksi Penduduk Indonesia",
      "Statistik Indonesia",
    ],
    title: "Hasil Sensus Penduduk dan Proyeksi Penduduk Indonesia",
    tables: [
      "Jumlah penduduk menurut provinsi dan kelompok umur",
      "Kepadatan dan laju pertumbuhan penduduk menurut provinsi",
      "Angka Kelahiran Total (TFR) dan Angka Kematian Bayi menurut provinsi",
    ],
  },
  {
    id: "sensus_ekonomi",
    survey: "Sensus Ekonomi (SE) dan Survei Industri/E-Commerce",
    activityId: "bps:sensus_ekonomi",
    match: /\b(sensus ekonomi|se2026|se2016|survei industri|survei imk|survei ibs)\b/i,
    topics: ["kbli", "ibs", "imk_umk", "ntb", "e_commerce"],
    publicationSeries: [
      "Hasil Sensus Ekonomi",
      "Profil Industri Mikro dan Kecil",
      "Statistik Industri Manufaktur Indonesia",
      "Statistik E-Commerce",
    ],
    title: "Hasil Sensus Ekonomi dan Profil Industri Mikro Kecil",
    tables: [
      "Jumlah perusahaan atau usaha menurut kategori KBLI dan skala usaha",
      "Nilai tambah bruto industri pengolahan",
    ],
  },
  {
    id: "shpb",
    survey: "Survei Harga Perdagangan Besar (SHPB)",
    match: /\b(shpb|survei harga perdagangan besar)\b/i,
    topics: ["ihpb"],
    publicationSeries: [
      "Berita Resmi Statistik (BRS) Perkembangan Indeks Harga Perdagangan Besar",
      "Indeks Harga Perdagangan Besar Indonesia",
    ],
    title: "Indeks Harga Perdagangan Besar Indonesia",
    tables: ["Indeks Harga Perdagangan Besar menurut sektor"],
  },
  {
    id: "podes_regsosek",
    survey: "Pendataan Potensi Desa (Podes) dan Registrasi Sosial Ekonomi (Regsosek)",
    activityId: "bps:podes",
    match: /\b(podes|potensi desa|regsosek|registrasi sosial ekonomi)\b/i,
    topics: ["pengelolaan_sampah", "angka_kriminalitas", "disabilitas"],
    publicationSeries: [
      "Statistik Potensi Desa Indonesia",
      "Hasil Pendataan Awal Registrasi Sosial Ekonomi (Regsosek)",
    ],
    title: "Statistik Potensi Desa Indonesia",
    tables: [
      "Jumlah desa dan kelurahan menurut keberadaan fasilitas layanan publik",
    ],
  },
];

const GUIDE_BY_CONCEPT = new Map<string, BpsDisseminationGuide>();
const GUIDE_BY_ACTIVITY = new Map<string, BpsDisseminationGuide>();

for (const g of BPS_DISSEMINATION_GUIDES) {
  if (g.activityId) {
    GUIDE_BY_ACTIVITY.set(g.activityId, g);
  }
  for (const topic of g.topics) {
    const id = topic.startsWith("bps:") ? topic : `bps:${topic}`;
    if (!GUIDE_BY_CONCEPT.has(id)) {
      GUIDE_BY_CONCEPT.set(id, g);
    }
  }
}
GUIDE_BY_ACTIVITY.set("bps:regsosek", BPS_DISSEMINATION_GUIDES[BPS_DISSEMINATION_GUIDES.length - 1]);

/** Finds the dissemination chain (survey -> publications -> tables) for a concept or activity ID. */
export function getDisseminationForConcept(
  conceptId: string | undefined,
): BpsDisseminationGuide | undefined {
  if (!conceptId) return undefined;
  return GUIDE_BY_ACTIVITY.get(conceptId) ?? GUIDE_BY_CONCEPT.get(conceptId);
}

/** Finds a dissemination chain directly from a survey/activity mention in user text. */
export function getDisseminationBySurveyQuery(
  query: string,
): BpsDisseminationGuide | undefined {
  return BPS_DISSEMINATION_GUIDES.find((g) => g.match.test(query));
}

const CONCEPT_DIMENSION_PROFILES: Record<string, ConceptDimensionProfile> = {
  "bps:inflasi": {
    frequencies: ["monthly", "quarterly", "annual"],
    basisChoices: ["m-to-m", "y-on-y", "y-to-d"],
    basisQuestion:
      "Bandingkan dengan bulan sebelumnya (m-to-m), bulan yang sama tahun lalu (y-on-y), atau Desember tahun lalu (y-to-d)?",
    quarterlyUsesMonthlyData: true,
    regionScope: "Nasional, Provinsi, dan 150 Kabupaten/Kota IHK",
  },
  "bps:ihk": {
    frequencies: ["monthly", "quarterly", "annual"],
    quarterlyUsesMonthlyData: true,
    regionScope: "Nasional, Provinsi, dan 150 Kabupaten/Kota IHK",
  },
  "bps:inflasi_inti": {
    frequencies: ["monthly", "annual"],
    basisChoices: ["m-to-m", "y-on-y", "y-to-d"],
    basisQuestion:
      "Pilih dasar perhitungan inflasi komponen: m-to-m, y-on-y, atau y-to-d?",
    regionScope: "Nasional",
  },
  "bps:pdrb": {
    frequencies: ["quarterly", "annual"],
    basisChoices: ["ADHB (Harga Berlaku)", "ADHK (Harga Konstan)"],
    basisQuestion:
      "Pilih dasar harga PDRB: Atas Dasar Harga Berlaku (ADHB) atau Atas Dasar Harga Konstan (ADHK)?",
    regionScope: "Provinsi dan Kabupaten/Kota",
  },
  "bps:pdb": {
    frequencies: ["quarterly", "annual"],
    basisChoices: ["ADHB (Harga Berlaku)", "ADHK (Harga Konstan)"],
    basisQuestion:
      "Pilih dasar harga PDB: Atas Dasar Harga Berlaku (ADHB) atau Atas Dasar Harga Konstan (ADHK)?",
    regionScope: "Nasional (Indonesia)",
  },
  "bps:lpe": {
    frequencies: ["quarterly", "annual"],
    basisChoices: ["y-on-y", "q-to-q", "c-to-c"],
    basisQuestion:
      "Pilih perbandingan pertumbuhan ekonomi: tahunan (y-on-y), triwulanan (q-to-q), atau kumulatif (c-to-c)?",
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota",
  },
  "bps:pdrb_adhb": {
    frequencies: ["quarterly", "annual"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota",
  },
  "bps:pdrb_adhk": {
    frequencies: ["quarterly", "annual"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota",
  },
  "bps:kemiskinan": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Maret", "September"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota (Maret)",
  },
  "bps:p0": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Maret", "September"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota (Maret)",
  },
  "bps:p1": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Maret", "September"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota (Maret)",
  },
  "bps:p2": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Maret", "September"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota (Maret)",
  },
  "bps:garis_kemiskinan": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Maret", "September"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota (Maret)",
  },
  "bps:gini_ratio": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Maret", "September"],
    regionScope: "Nasional dan Provinsi (Perkotaan/Perdesaan)",
  },
  "bps:tpt": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Februari", "Agustus"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota (Agustus)",
  },
  "bps:tpak": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Februari", "Agustus"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota (Agustus)",
  },
  "bps:angkatan_kerja": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Februari", "Agustus"],
    regionScope: "Nasional, Provinsi, dan Kabupaten/Kota (Agustus)",
  },
  "bps:setengah_pengangguran": {
    frequencies: ["semiannual", "annual"],
    semiannualPeriods: ["Februari", "Agustus"],
    regionScope: "Nasional dan Provinsi",
  },
  "bps:ntp": {
    frequencies: ["monthly", "annual"],
    regionScope: "Nasional dan Provinsi",
  },
  "bps:ntup": {
    frequencies: ["monthly", "annual"],
    regionScope: "Nasional dan Provinsi",
  },
  "bps:ntn": {
    frequencies: ["monthly", "annual"],
    regionScope: "Nasional dan Provinsi",
  },
  "bps:tpk": {
    frequencies: ["monthly", "annual"],
    regionScope: "Nasional dan Provinsi",
  },
  "bps:rlmt": {
    frequencies: ["monthly", "annual"],
    regionScope: "Nasional dan Provinsi",
  },
  "bps:wisatawan": {
    frequencies: ["monthly", "annual"],
    regionScope: "Nasional, Provinsi, dan Pintu Masuk",
  },
  "bps:ekspor_impor": {
    frequencies: ["monthly", "annual"],
    regionScope: "Nasional dan Provinsi",
  },
  "bps:neraca_perdagangan": {
    frequencies: ["monthly", "annual"],
    regionScope: "Nasional dan Provinsi",
  },
  "bps:ihpb": {
    frequencies: ["monthly", "annual"],
    regionScope: "Nasional",
  },
};

const DEFAULT_DIMENSION_PROFILE: ConceptDimensionProfile = {
  frequencies: ["annual"],
  regionScope: "Nasional, Provinsi, dan Kabupaten/Kota",
};

/** Returns the structured dimension profile (frequency, subperiod, basis, region scope) for a concept. */
export function getDimensionProfileForConcept(
  conceptId: string | undefined,
): ConceptDimensionProfile {
  if (!conceptId) return DEFAULT_DIMENSION_PROFILE;
  return CONCEPT_DIMENSION_PROFILES[conceptId] ?? DEFAULT_DIMENSION_PROFILE;
}
