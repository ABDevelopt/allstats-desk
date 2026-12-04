import type { BpsConceptNode } from "../types";

export const BUSINESS_KBLI_CONCEPTS: BpsConceptNode[] = [
  {
    id: "bps:kbli",
    domain: "business-kbli",
    prefLabel: "Klasifikasi Baku Lapangan Usaha Indonesia",
    acronyms: ["KBLI"],
    altLabels: [
      "Klasifikasi Baku Lapangan Usaha Indonesia",
      "Kategori Lapangan Usaha",
      "Kode KBLI",
      "Sektor Ekonomi KBLI",
    ],
    laymanTerms: [
      "kode jenis usaha",
      "klasifikasi sektor usaha",
      "kategori usaha bps",
      "pengelompokan industri",
    ],
    catalogKeywords: ["kbli", "lapangan usaha"],
    catalogSubjects: ["Industri", "Produk Domestik Regional Bruto (Lapangan Usaha)"],
    related: ["bps:pdrb", "bps:ibs", "bps:imk_umk", "bps:ntb"],
    plainDefinition:
      "Klasifikasi standar resmi BPS (mengacu ISIC PBB) yang mengelompokkan seluruh aktivitas ekonomi/usaha di Indonesia ke dalam kode hierarkis 1 huruf kategori (A sampai U) hingga 5 digit rincian usaha.",
    unit: "Kode Klasifikasi (A-U / 5 Digit)",
    sourceSurvey: "Standar Klasifikasi Statistik BPS (KBLI 2020 / KBLI 2025)",
  },
  {
    id: "bps:ibs",
    domain: "business-kbli",
    prefLabel: "Industri Besar dan Sedang",
    acronyms: ["IBS"],
    altLabels: [
      "Industri Besar dan Sedang",
      "Industri Pengolahan Besar dan Sedang",
      "Pertumbuhan Produksi IBS",
      "Large and Medium Manufacturing",
    ],
    laymanTerms: [
      "pabrik besar dan menengah",
      "industri manufaktur besar",
      "perusahaan manufaktur",
      "beda ibs dan imk",
    ],
    catalogKeywords: ["industri besar dan sedang", "ibs", "industri pengolahan"],
    catalogSubjects: ["Industri"],
    related: ["bps:imk_umk", "bps:kbli", "bps:ntb"],
    confusedWith: ["bps:imk_umk"],
    plainDefinition:
      "Perusahaan industri pengolahan (manufaktur, KBLI kategori C) berskala besar dan sedang (secara tradisional berjumlah tenaga kerja >= 20 orang atau kriteria skala usaha industri menengah-besar BPS).",
    disambiguation:
      "IBS mencakup industri manufaktur skala menengah dan besar, sedangkan IMK mencakup industri pengolahan skala mikro dan kecil.",
    unit: "Perusahaan / Indeks / Persen",
    sourceSurvey: "Survei Industri Besar dan Sedang (IBS) BPS",
  },
  {
    id: "bps:imk_umk",
    domain: "business-kbli",
    prefLabel: "Industri Mikro dan Kecil / Usaha Mikro Kecil",
    acronyms: ["IMK", "UMK", "UMKM", "SE2026"],
    altLabels: [
      "Industri Mikro dan Kecil",
      "Usaha Mikro dan Kecil",
      "Sensus Ekonomi",
      "Micro and Small Industry",
    ],
    laymanTerms: [
      "usaha kecil menengah",
      "jumlah umkm",
      "industri rumahan",
      "usaha mikro daerah",
      "sensus ekonomi 2026",
    ],
    catalogKeywords: ["industri mikro dan kecil", "imk", "usaha mikro"],
    catalogSubjects: ["Industri", "Usaha Mikro Kecil"],
    related: ["bps:ibs", "bps:kbli", "bps:pekerja_formal_informal"],
    confusedWith: ["bps:ibs"],
    plainDefinition:
      "Kegiatan industri pengolahan berskala mikro (1-4 tenaga kerja) dan kecil (5-19 tenaga kerja), atau usaha nonpertanian skala mikro-kecil yang juga dicakup secara menyeluruh dalam Sensus Ekonomi (SE).",
    unit: "Usaha / Perusahaan / Indeks",
    sourceSurvey: "Survei IMK & Sensus Ekonomi (SE) BPS",
  },
  {
    id: "bps:ntb",
    domain: "business-kbli",
    prefLabel: "Nilai Tambah Bruto",
    acronyms: ["NTB", "GVA"],
    altLabels: ["Nilai Tambah Bruto", "Gross Value Added", "Rasio NTB"],
    laymanTerms: [
      "nilai tambah usaha",
      "selisih omzet dan biaya bahan baku",
      "margin ekonomi usaha",
      "nilai produksi bersih sebelum penyusutan",
    ],
    catalogKeywords: ["nilai tambah", "pdrb", "industri"],
    catalogSubjects: ["Industri", "Produk Domestik Regional Bruto (Lapangan Usaha)"],
    related: ["bps:pdrb", "bps:ibs", "bps:kbli"],
    plainDefinition:
      "Selisih antara nilai output (produksi/omzet usaha) dengan biaya antara (bahan baku, bahan penolong, listrik, sewa, dan jasa pihak lain) sebelum dikurangi penyusutan modal tetap; penjumlahan NTB seluruh usaha membentuk PDRB/PDB.",
    disambiguation:
      "NTB bukan laba bersih akuntansi karena upah pekerja, pajak produksi, dan penyusutan masih termasuk di dalam NTB.",
    unit: "Rupiah / Rasio",
    sourceSurvey: "Survei Ekonomi, Survei IBS/IMK, & Sensus Ekonomi BPS",
  },
];
