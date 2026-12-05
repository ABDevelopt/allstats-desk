import type { BpsConceptNode } from "../types";

/**
 * Core BPS National Censuses & Major Survey Activities (GSIM / MS-Keg Tier 0).
 * Separated cleanly via `entityKind: "activity"` so high-volume public queries
 * about BPS censuses and flagship surveys resolve accurately without confusing
 * survey activities with statistical indicators.
 */
export const SURVEYS_ACTIVITIES_CONCEPTS: BpsConceptNode[] = [
  {
    id: "bps:sensus_penduduk",
    domain: "surveys-activities",
    entityKind: "activity",
    scheme: "mskeg",
    prefLabel: "Sensus Penduduk",
    acronyms: ["SP2020", "SP2010", "LF SP2020"],
    altLabels: [
      "Sensus Penduduk Indonesia",
      "Long Form Sensus Penduduk",
      "Long Form SP2020",
      "Population Census",
    ],
    laymanTerms: [
      "pendataan seluruh penduduk bps",
      "hasil sensus penduduk",
      "data sensus penduduk 10 tahunan",
    ],
    catalogKeywords: ["sensus penduduk", "sp2020", "penduduk"],
    catalogSubjects: ["Kependudukan", "Kependudukan dan Migrasi"],
    related: ["bps:jumlah_penduduk", "bps:rasio_ketergantungan", "bps:tfr", "bps:migrasi_risen"],
    plainDefinition:
      "Pendataan menyeluruh terhadap seluruh penduduk yang berdomisili di wilayah Indonesia yang dilaksanakan BPS setiap 10 tahun sekali (tahun berakhiran 0) untuk memperoleh jumlah, komposisi, distribusi, serta parameter demografi (fertilitas, mortalitas, migrasi).",
    unit: "Kegiatan Sensus (10 Tahunan)",
    sourceSurvey: "Sensus Penduduk (SP) BPS",
    provenance: { sourceRegistry: "mskeg-dasar", lastVerifiedAt: "2026-12-05" },
  },
  {
    id: "bps:sensus_pertanian",
    domain: "surveys-activities",
    entityKind: "activity",
    scheme: "mskeg",
    prefLabel: "Sensus Pertanian",
    acronyms: ["ST2023", "ST2013"],
    altLabels: [
      "Sensus Pertanian Indonesia",
      "Agricultural Census",
      "Hasil Sensus Pertanian",
    ],
    laymanTerms: [
      "pendataan seluruh petani indonesia",
      "data sensus pertanian 10 tahunan",
      "jumlah usaha pertanian hasil sensus",
    ],
    catalogKeywords: ["sensus pertanian", "st2023", "usaha pertanian"],
    catalogSubjects: ["Pertanian", "Tanaman Pangan", "Perkebunan"],
    related: ["bps:ntp", "bps:luas_panen_padi", "bps:produksi_jagung"],
    plainDefinition:
      "Pendataan menyeluruh sektor pertanian di Indonesia yang diselenggarakan BPS setiap 10 tahun sekali (tahun berakhiran 3, terakhir ST2023) mencakup tanaman pangan, hortikultura, perkebunan, peternakan, perikanan, kehutanan, dan jasa pertanian.",
    unit: "Kegiatan Sensus (10 Tahunan)",
    sourceSurvey: "Sensus Pertanian (ST) BPS",
    provenance: { sourceRegistry: "mskeg-dasar", lastVerifiedAt: "2026-12-05" },
  },
  {
    id: "bps:sensus_ekonomi",
    domain: "surveys-activities",
    entityKind: "activity",
    scheme: "mskeg",
    prefLabel: "Sensus Ekonomi",
    acronyms: ["SE2026", "SE2016"],
    altLabels: [
      "Sensus Ekonomi Indonesia",
      "Economic Census",
      "Sensus Ekonomi 2026",
    ],
    laymanTerms: [
      "pendataan seluruh usaha nonpertanian",
      "sensus perusahaan dan umkm bps",
      "data sensus ekonomi 10 tahunan",
    ],
    catalogKeywords: ["sensus ekonomi", "se2026", "usaha perusahaan"],
    catalogSubjects: ["Industri", "Perdagangan", "Usaha Mikro Kecil"],
    related: ["bps:imk_umk", "bps:ibs", "bps:kbli", "bps:ntb"],
    plainDefinition:
      "Pendataan lengkap seluruh unit usaha/perusahaan nonpertanian (skala mikro, kecil, menengah, hingga besar, termasuk ekonomi digital) di seluruh wilayah Indonesia yang dilaksanakan BPS setiap 10 tahun sekali pada tahun berakhiran 6 (terbaru SE2026).",
    unit: "Kegiatan Sensus (10 Tahunan)",
    sourceSurvey: "Sensus Ekonomi (SE) BPS",
    provenance: { sourceRegistry: "mskeg-dasar", lastVerifiedAt: "2026-12-05" },
  },
  {
    id: "bps:susenas",
    domain: "surveys-activities",
    entityKind: "activity",
    scheme: "mskeg",
    prefLabel: "Survei Sosial Ekonomi Nasional",
    acronyms: ["SUSENAS"],
    altLabels: [
      "Survei Sosial Ekonomi Nasional",
      "Susenas Maret",
      "Susenas September",
      "National Socioeconomic Survey",
    ],
    laymanTerms: [
      "survei pengeluaran rumah tangga bps",
      "survei sumber data kemiskinan",
      "kuesioner kor dan kp susenas",
    ],
    catalogKeywords: ["susenas", "pengeluaran", "kemiskinan"],
    catalogSubjects: ["Kemiskinan dan Ketimpangan", "Konsumsi dan Pengeluaran", "Perumahan"],
    related: ["bps:kemiskinan", "bps:gini_ratio", "bps:ipm", "bps:garis_kemiskinan"],
    confusedWith: ["bps:sakernas"],
    plainDefinition:
      "Survei rumah tangga utama BPS yang dilaksanakan rutin setiap tahun (Maret dan September) untuk menghasilkan indikator sosial-ekonomi, konsumsi/pengeluaran rumah tangga, kemiskinan, Gini Ratio, pendidikan, kesehatan, dan perumahan.",
    disambiguation:
      "Susenas merupakan sumber utama data konsumsi, kemiskinan, pendidikan, dan kesejahteraan rumah tangga, sedangkan Sakernas khusus mengukur ketenagakerjaan (TPT, TPAK, upah, formal/informal).",
    unit: "Kegiatan Survei (Semesteran/Tahunan)",
    sourceSurvey: "Survei Sosial Ekonomi Nasional (Susenas) BPS",
    provenance: { sourceRegistry: "mskeg-dasar", lastVerifiedAt: "2026-12-05" },
  },
  {
    id: "bps:sakernas",
    domain: "surveys-activities",
    entityKind: "activity",
    scheme: "mskeg",
    prefLabel: "Survei Angkatan Kerja Nasional",
    acronyms: ["SAKERNAS"],
    altLabels: [
      "Survei Angkatan Kerja Nasional",
      "Sakernas Februari",
      "Sakernas Agustus",
      "National Labor Force Survey",
    ],
    laymanTerms: [
      "survei tenaga kerja bps",
      "survei sumber data pengangguran",
      "survei angkatan kerja triwulanan",
    ],
    catalogKeywords: ["sakernas", "angkatan kerja", "tenaga kerja"],
    catalogSubjects: ["Tenaga Kerja"],
    related: ["bps:tpt", "bps:tpak", "bps:angkatan_kerja", "bps:pekerja_formal_informal", "bps:kbji"],
    confusedWith: ["bps:susenas"],
    plainDefinition:
      "Survei khusus BPS untuk mengumpulkan data ketenagakerjaan Indonesia (penduduk bekerja, pengangguran/TPT, TPAK, jam kerja, upah buruh, pekerja formal/informal, serta klasifikasi KBLI 2025 dan KBJI 2026).",
    disambiguation:
      "Sakernas berfokus pada ketenagakerjaan (angkatan kerja, pengangguran, upah), sedangkan Susenas berfokus pada pengeluaran, kemiskinan, dan kesejahteraan sosial rumah tangga.",
    unit: "Kegiatan Survei (Semesteran/Triwulanan)",
    sourceSurvey: "Survei Angkatan Kerja Nasional (Sakernas) BPS",
    provenance: { sourceRegistry: "mskeg-dasar", lastVerifiedAt: "2026-12-05" },
  },
  {
    id: "bps:regsosek",
    domain: "surveys-activities",
    entityKind: "activity",
    scheme: "mskeg",
    prefLabel: "Registrasi Sosial Ekonomi",
    acronyms: ["REGSOSEK"],
    altLabels: [
      "Registrasi Sosial Ekonomi",
      "Pendataan Awal Regsosek",
      "Basis Data Regsosek",
    ],
    laymanTerms: [
      "pendataan sosial ekonomi seluruh keluarga",
      "basis data bantuan sosial bps",
      "pemeringkatan kesejahteraan keluarga",
    ],
    catalogKeywords: ["regsosek", "registrasi sosial ekonomi", "sosial ekonomi"],
    catalogSubjects: ["Kemiskinan dan Ketimpangan", "Kependudukan"],
    related: ["bps:kemiskinan", "bps:susenas", "bps:disabilitas"],
    plainDefinition:
      "Pendataan seluruh penduduk dan keluarga di Indonesia oleh BPS untuk membangun basis data terpadu profil sosial, ekonomi, kondisi perumahan, disabilitas, dan tingkat kesejahteraan guna mendukung ketepatan sasaran program perlindungan sosial.",
    unit: "Kegiatan Pendataan Nasional",
    sourceSurvey: "Registrasi Sosial Ekonomi (Regsosek) BPS",
    provenance: { sourceRegistry: "mskeg-dasar", lastVerifiedAt: "2026-12-05" },
  },
  {
    id: "bps:podes",
    domain: "surveys-activities",
    entityKind: "activity",
    scheme: "mskeg",
    prefLabel: "Pendataan Potensi Desa",
    acronyms: ["PODES"],
    altLabels: [
      "Pendataan Potensi Desa",
      "Statistik Potensi Desa",
      "Village Potential Statistics",
    ],
    laymanTerms: [
      "data fasilitas desa dan kelurahan",
      "infrastruktur tingkat desa bps",
      "jumlah desa kelurahan menurut potensi",
    ],
    catalogKeywords: ["potensi desa", "podes", "desa"],
    catalogSubjects: ["Potensi Desa", "Pemerintahan"],
    related: ["bps:akses_internet", "bps:pengelolaan_sampah"],
    plainDefinition:
      "Pendataan seluruh wilayah administrasi setingkat desa/kelurahan di Indonesia oleh BPS yang mencatat ketersediaan infrastruktur, fasilitas pendidikan/kesehatan, ekonomi desa, kebencanaan, lingkungan, dan tata kelola pemerintahan desa.",
    unit: "Desa / Kelurahan",
    sourceSurvey: "Pendataan Potensi Desa (Podes) BPS",
    provenance: { sourceRegistry: "mskeg-dasar", lastVerifiedAt: "2026-12-05" },
  },
];
