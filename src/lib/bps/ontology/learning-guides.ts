/**
 * Panduan literasi statistik BPS terkurasi untuk halaman /ontology.
 * Seluruh ID konsep merujuk langsung ke BPS_ONTOLOGY_CONCEPTS dan kode KBLI/KBJI
 * terverifikasi terhadap basis data data/ontology/bps-ontology.sqlite.
 */

export interface SurveyProfile {
  frequency: string;
  unit: string;
  scope: string;
  produces: string[];
}

export interface ConceptReadingGuide {
  formula?: string;
  formulaLatex?: string;
  howToRead: string;
  watchOut?: string;
  samplePrompts?: string[];
  surveyProfile?: SurveyProfile;
}

export interface EverydayClassificationCase {
  everydayTerm: string;
  code: string;
  officialLabel: string;
  rootCode: string;
}

export interface KbliMigrationHighlight {
  from: string;
  to: string;
  summary: string;
}

export const CONCEPT_READING_GUIDES: Record<string, ConceptReadingGuide> = {
  "bps:ipm": {
    formula: "Akar pangkat tiga dari indeks kesehatan (AHH), pendidikan (HLS & RLS), dan pengeluaran riil per kapita.",
    formulaLatex:
      "\\text{IPM} = \\sqrt[3]{I_{\\text{kesehatan}} \\times I_{\\text{pendidikan}} \\times I_{\\text{pengeluaran}}} \\times 100",
    howToRead:
      "Skala 0 sampai 100. Rendah (< 60), Sedang (60 sampai < 70), Tinggi (70 sampai < 80), dan Sangat Tinggi (>= 80).",
    watchOut:
      "IPM mengukur capaian jangka panjang, sehingga perubahannya per tahun lazimnya kecil (sekitar 0,3 sampai 0,8 poin).",
    samplePrompts: [
      "Tren IPM Indonesia 5 tahun terakhir",
      "Perbandingan IPM antarprovinsi terbaru",
    ],
  },
  "bps:ahh": {
    howToRead:
      "Menunjukkan rata-rata perkiraan lama hidup bayi yang lahir pada tahun tertentu jika pola kematian tidak berubah.",
    samplePrompts: [
      "Angka Harapan Hidup Indonesia menurut provinsi terbaru",
    ],
  },
  "bps:hls": {
    howToRead:
      "Lamanya sekolah (dalam tahun) yang diharapkan akan dijalani anak usia 7 tahun ke depan. Mencerminkan akses pendidikan saat ini.",
    watchOut:
      "Berbeda dari RLS yang mencerminkan capaian pendidikan penduduk dewasa (usia 25 tahun ke atas).",
    samplePrompts: [
      "Harapan Lama Sekolah menurut provinsi terbaru",
    ],
  },
  "bps:rls": {
    howToRead:
      "Rata-rata jumlah tahun yang telah ditempuh penduduk usia 25 tahun ke atas dalam pendidikan formal. Angka 9 tahun setara lulus SMP.",
    samplePrompts: [
      "Rata-rata Lama Sekolah Indonesia terbaru",
    ],
  },
  "bps:pdrb": {
    howToRead:
      "Total nilai tambah barang dan jasa yang dihasilkan seluruh unit usaha di suatu provinsi atau kabupaten/kota dalam periode tertentu.",
    watchOut:
      "Pastikan mengecek apakah tabel memakai Harga Berlaku (untuk struktur ekonomi) atau Harga Konstan (untuk pertumbuhan).",
    samplePrompts: [
      "PDRB menurut provinsi terbaru",
      "Struktur PDRB menurut lapangan usaha Indonesia",
    ],
  },
  "bps:pdrb_adhb": {
    howToRead:
      "Dihitung memakai harga pada tahun berjalan. Cocok untuk melihat besaran ekonomi nominal, peranan sektor (persen), dan PDRB per kapita.",
    watchOut:
      "Jangan dipakai menghitung laju pertumbuhan ekonomi karena kenaikan angka masih bercampur dengan inflasi.",
    samplePrompts: [
      "PDRB atas dasar harga berlaku Kalimantan Timur menurut pengeluaran",
    ],
  },
  "bps:pdrb_adhk": {
    howToRead:
      "Dihitung memakai harga pada tahun dasar (2010) sehingga pengaruh inflasi dihilangkan. Menjadi dasar perhitungan pertumbuhan ekonomi riil.",
    samplePrompts: [
      "PDRB atas dasar harga konstan menurut lapangan usaha terbaru",
    ],
  },
  "bps:lpe": {
    formula: "((PDRB/PDB ADHK periode ini - PDRB/PDB ADHK periode pembanding) / periode pembanding) x 100%.",
    formulaLatex:
      "\\text{LPE}_t = \\frac{\\text{PDRB}_{\\text{ADHK},t} - \\text{PDRB}_{\\text{ADHK},t-1}}{\\text{PDRB}_{\\text{ADHK},t-1}} \\times 100\\%",
    howToRead:
      "Angka positif berarti volume produksi barang dan jasa tumbuh secara riil. Umumnya dibaca secara y-on-y (terhadap periode sama tahun lalu).",
    watchOut:
      "Pertumbuhan q-to-q (antartriwulan) sangat dipengaruhi pola musiman seperti panen raya atau hari besar keagamaan.",
    samplePrompts: [
      "Pertumbuhan ekonomi Indonesia terbaru",
      "Laju pertumbuhan PDRB menurut provinsi terbaru",
    ],
  },
  "bps:inflasi": {
    formula: "Persentase perubahan Indeks Harga Konsumen (IHK) antarwaktu (m-to-m, y-to-d, atau y-on-y).",
    formulaLatex:
      "\\text{Inflasi}_t = \\frac{\\text{IHK}_t - \\text{IHK}_{t-1}}{\\text{IHK}_{t-1}} \\times 100\\%",
    howToRead:
      "Angka positif berarti rata-rata harga barang dan jasa naik; angka negatif disebut deflasi (rata-rata harga turun).",
    watchOut:
      "Inflasi yang melambat (misalnya dari 3% menjadi 2%) bukan berarti harga turun, melainkan harga masih naik tetapi lebih pelan.",
    samplePrompts: [
      "Inflasi Indonesia bulanan terbaru",
      "Inflasi menurut kelompok pengeluaran terbaru",
    ],
  },
  "bps:ihk": {
    formulaLatex:
      "\\text{IHK}_t = \\frac{\\sum_{i} p_{i,t} q_{i,0}}{\\sum_{i} p_{i,0} q_{i,0}} \\times 100",
    howToRead:
      "Indeks level harga rata-rata sekeranjang barang dan jasa konsumsi rumah tangga dibandingkan tahun dasar (indeks = 100).",
    samplePrompts: [
      "Indeks Harga Konsumen menurut kota terbaru",
    ],
  },
  "bps:garis_kemiskinan": {
    formula: "Garis Kemiskinan Makanan (setara 2.100 kkal/kapita/hari) + Garis Kemiskinan Non-Makanan.",
    formulaLatex: "\\text{GK} = \\text{GKM} + \\text{GKNM}",
    howToRead:
      "Batas rupiah pengeluaran per kapita per bulan. Penduduk dengan pengeluaran di bawah batas ini dikategorikan miskin.",
    watchOut:
      "Untuk mengetahui batas per rumah tangga, kalikan Garis Kemiskinan per kapita dengan rata-rata jumlah anggota rumah tangga miskin.",
    samplePrompts: [
      "Garis kemiskinan menurut provinsi terbaru",
    ],
  },
  "bps:p0": {
    formula: "(Jumlah penduduk dengan pengeluaran di bawah Garis Kemiskinan / Total penduduk) x 100%.",
    formulaLatex:
      "P_0 = \\frac{1}{n} \\sum_{i=1}^{q} \\left(\\frac{z - y_i}{z}\\right)^0 \\times 100\\%",
    howToRead:
      "Menunjukkan berapa persen penduduk yang hidup di bawah Garis Kemiskinan. Makin kecil angkanya, makin rendah proporsi kemiskinan.",
    watchOut:
      "P0 hanya menghitung jumlah orang miskin, belum menunjukkan seberapa jauh pengeluaran mereka di bawah garis kemiskinan (lihat P1 dan P2).",
    samplePrompts: [
      "Persentase penduduk miskin Indonesia terbaru",
      "Jumlah penduduk miskin menurut provinsi terbaru",
    ],
  },
  "bps:p1": {
    formulaLatex:
      "P_1 = \\frac{1}{n} \\sum_{i=1}^{q} \\left(\\frac{z - y_i}{z}\\right)^1",
    howToRead:
      "Mengukur rata-rata jarak pengeluaran penduduk miskin terhadap Garis Kemiskinan. Makin tinggi P1, makin dalam jurang kemiskinan.",
    samplePrompts: [
      "Indeks kedalaman kemiskinan P1 menurut provinsi terbaru",
    ],
  },
  "bps:p2": {
    formulaLatex:
      "P_2 = \\frac{1}{n} \\sum_{i=1}^{q} \\left(\\frac{z - y_i}{z}\\right)^2",
    howToRead:
      "Mengukur ketimpangan pengeluaran di antara sesama penduduk miskin. Makin tinggi P2, makin berat beban kelompok termiskin.",
    samplePrompts: [
      "Indeks keparahan kemiskinan P2 menurut provinsi terbaru",
    ],
  },
  "bps:gini_ratio": {
    formulaLatex: "G = 1 - \\sum_{k=1}^{n} (X_k - X_{k-1})(Y_k + Y_{k-1})",
    howToRead:
      "Skala 0 sampai 1. Mendekati 0 berarti pengeluaran makin merata; mendekati 1 berarti ketimpangan makin lebar. Umumnya: < 0,3 rendah, 0,3 sampai 0,5 sedang, > 0,5 tinggi.",
    watchOut:
      "Di Indonesia, Rasio Gini BPS dihitung dari data pengeluaran konsumsi rumah tangga (Susenas), bukan pendapatan bruto.",
    samplePrompts: [
      "Rasio Gini Indonesia menurut provinsi terbaru",
    ],
  },
  "bps:pengeluaran_per_kapita": {
    howToRead:
      "Rata-rata biaya yang dikeluarkan rumah tangga per orang untuk konsumsi makanan dan non-makanan dalam sebulan atau setahun.",
    samplePrompts: [
      "Rata-rata pengeluaran per kapita sebulan menurut provinsi",
    ],
  },
  "bps:angkatan_kerja": {
    formula: "Penduduk usia 15 tahun ke atas yang bekerja + yang menganggur (mencari kerja / mempersiapkan usaha).",
    formulaLatex: "\\text{AK} = \\text{Bekerja} + \\text{Pengangguran Terbuka}",
    howToRead:
      "Menggambarkan total pasokan tenaga kerja aktif yang tersedia di pasar kerja pada periode survei.",
    samplePrompts: [
      "Jumlah angkatan kerja Indonesia terbaru",
    ],
  },
  "bps:tpt": {
    formula: "(Jumlah pengangguran terbuka / Jumlah angkatan kerja) x 100%.",
    formulaLatex:
      "\\text{TPT} = \\frac{\\text{Pengangguran Terbuka}}{\\text{Angkatan Kerja}} \\times 100\\%",
    howToRead:
      "Menunjukkan proporsi angkatan kerja yang belum terserap pasar kerja. Misalnya TPT 5% berarti 5 dari 100 orang angkatan kerja sedang menganggur.",
    watchOut:
      "Penyebutnya adalah angkatan kerja, bukan seluruh penduduk. Ibu rumah tangga dan pelajar penuh waktu masuk kategori Bukan Angkatan Kerja.",
    samplePrompts: [
      "Tingkat Pengangguran Terbuka Indonesia terbaru",
      "TPT menurut provinsi terbaru",
    ],
  },
  "bps:tpak": {
    formula: "(Jumlah angkatan kerja / Penduduk usia kerja 15 tahun ke atas) x 100%.",
    formulaLatex:
      "\\text{TPAK} = \\frac{\\text{Angkatan Kerja}}{\\text{Penduduk Usia } 15^+} \\times 100\\%",
    howToRead:
      "Mengukur seberapa besar penduduk usia kerja yang aktif secara ekonomi (bekerja atau mencari kerja).",
    watchOut:
      "TPT yang turun sebaiknya dibaca bersama TPAK; jika TPAK ikut turun, bisa jadi sebagian pencari kerja keluar dari pasar kerja.",
    samplePrompts: [
      "Tingkat Partisipasi Angkatan Kerja menurut provinsi terbaru",
    ],
  },
  "bps:setengah_pengangguran": {
    howToRead:
      "Pekerja dengan jam kerja di bawah 35 jam seminggu yang masih mencari atau bersedia menerima pekerjaan tambahan.",
    samplePrompts: [
      "Tingkat setengah pengangguran Indonesia terbaru",
    ],
  },
  "bps:ntp": {
    formula: "(Indeks Harga yang Diterima Petani / Indeks Harga yang Dibayar Petani) x 100.",
    formulaLatex: "\\text{NTP} = \\frac{I_t}{I_b} \\times 100",
    howToRead:
      "NTP > 100 berarti kenaikan harga hasil tani lebih cepat daripada kenaikan biaya produksi dan konsumsi rumah tangga (daya beli petani membaik); NTP < 100 berarti sebaliknya.",
    watchOut:
      "NTP mengukur daya beli relatif terhadap tahun dasar, bukan besaran keuntungan rupiah bersih petani.",
    samplePrompts: [
      "Nilai Tukar Petani Indonesia terbaru",
      "NTP menurut subsektor pertanian terbaru",
    ],
  },
  "bps:ntup": {
    formula: "(Indeks Harga yang Diterima Petani / Indeks Biaya Produksi dan Penambahan Barang Modal) x 100.",
    formulaLatex: "\\text{NTUP} = \\frac{I_t}{I_{\\text{BPPBM}}} \\times 100",
    howToRead:
      "Fokus pada daya tukar murni usaha pertanian karena tidak memasukkan pengeluaran konsumsi rumah tangga petani.",
    samplePrompts: [
      "Nilai Tukar Usaha Rumah Tangga Pertanian terbaru",
    ],
  },
  "bps:tpk": {
    formula: "(Jumlah malam kamar terpakai / Jumlah malam kamar tersedia) x 100%.",
    formulaLatex:
      "\\text{TPK} = \\frac{\\text{Malam Kamar Terpakai}}{\\text{Malam Kamar Tersedia}} \\times 100\\%",
    howToRead:
      "Mengukur tingkat keterisian kamar hotel. TPK 60% berarti rata-rata 6 dari 10 kamar tersedia terisi setiap malam.",
    samplePrompts: [
      "Tingkat Penghunian Kamar hotel menurut provinsi terbaru",
    ],
  },
  "bps:rlmt": {
    formula: "Total malam tamu menginap / Total jumlah tamu yang datang.",
    formulaLatex:
      "\\text{RLMT} = \\frac{\\text{Total Malam Tamu Menginap}}{\\text{Total Jumlah Tamu}}",
    howToRead:
      "Menunjukkan rata-rata berapa hari tamu tinggal di hotel. Makin tinggi angka RLMT, makin lama wisatawan membelanjakan uang di daerah tujuan.",
    samplePrompts: [
      "Rata-rata lama menginap tamu hotel terbaru",
    ],
  },
  "bps:neraca_perdagangan": {
    formula: "Total Nilai Ekspor (FOB) - Total Nilai Impor (CIF).",
    formulaLatex: "\\text{Neraca} = \\text{Ekspor (FOB)} - \\text{Impor (CIF)}",
    howToRead:
      "Nilai positif menunjukkan surplus perdagangan (ekspor lebih besar dari impor); nilai negatif menunjukkan defisit.",
    samplePrompts: [
      "Perkembangan ekspor impor dan neraca perdagangan Indonesia terbaru",
    ],
  },
  "bps:apm": {
    formulaLatex:
      "\\text{APM}_j = \\frac{\\text{Siswa Usia Resmi Jenjang } j}{\\text{Penduduk Usia Resmi Jenjang } j} \\times 100\\%",
    howToRead:
      "Persentase anak pada kelompok usia sekolah resmi yang sedang bersekolah di jenjang yang sesuai. Nilai maksimum 100%.",
    samplePrompts: [
      "Angka Partisipasi Murni SD SMP SMA menurut provinsi terbaru",
    ],
  },
  "bps:apk": {
    formulaLatex:
      "\\text{APK}_j = \\frac{\\text{Seluruh Siswa Jenjang } j}{\\text{Penduduk Usia Resmi Jenjang } j} \\times 100\\%",
    howToRead:
      "Perbandingan seluruh siswa di suatu jenjang (tanpa memandang umur) terhadap penduduk kelompok usia jenjang tersebut. Bisa melebihi 100% jika ada siswa lebih muda atau lebih tua.",
    samplePrompts: [
      "Angka Partisipasi Kasar menurut jenjang pendidikan terbaru",
    ],
  },
  "bps:tfr": {
    howToRead:
      "Rata-rata jumlah anak yang diperkirakan dilahirkan seorang perempuan selama masa reproduksi (15 sampai 49 tahun). Angka sekitar 2,1 menandai tingkat penggantian penduduk.",
    samplePrompts: [
      "Angka Kelahiran Total TFR menurut provinsi terbaru",
    ],
  },
  "bps:sensus_penduduk": {
    howToRead:
      "Pendataan menyeluruh seluruh penduduk Indonesia setiap 10 tahun (tahun berakhiran 0) untuk menghasilkan basis data demografi resmi.",
    surveyProfile: {
      frequency: "Setiap 10 tahun (tahun berakhiran 0)",
      unit: "Individu dan rumah tangga",
      scope: "Seluruh wilayah Indonesia",
      produces: [
        "bps:jumlah_penduduk",
        "bps:kepadatan_penduduk",
        "bps:laju_pertumbuhan_penduduk",
        "bps:sex_ratio",
        "bps:tfr",
        "bps:akb_imr",
        "bps:migrasi_risen",
      ],
    },
    samplePrompts: [
      "Jumlah penduduk Indonesia hasil Sensus Penduduk menurut provinsi",
    ],
  },
  "bps:sensus_ekonomi": {
    howToRead:
      "Pendataan menyeluruh seluruh aktivitas usaha non-pertanian setiap 10 tahun (tahun berakhiran 6, termasuk SE2026) untuk memetakan struktur ekonomi nasional.",
    surveyProfile: {
      frequency: "Setiap 10 tahun (tahun berakhiran 6, termasuk SE2026)",
      unit: "Unit usaha dan perusahaan non-pertanian",
      scope: "Seluruh sektor kecuali pertanian (Kategori A)",
      produces: ["bps:kbli", "bps:imk_umk", "bps:ibs", "bps:ntb", "bps:e_commerce"],
    },
    samplePrompts: [
      "Jumlah usaha menurut skala usaha di Indonesia",
    ],
  },
  "bps:sensus_pertanian": {
    howToRead:
      "Pendataan menyeluruh sektor pertanian, peternakan, perikanan, dan kehutanan setiap 10 tahun (tahun berakhiran 3).",
    surveyProfile: {
      frequency: "Setiap 10 tahun (tahun berakhiran 3)",
      unit: "Usaha Pertanian Perorangan (UTP), Perusahaan (UPB), dan Lainnya (UTL)",
      scope: "Subsektor tanaman pangan, hortikultura, perkebunan, peternakan, perikanan, kehutanan",
      produces: ["bps:tanaman_pangan", "bps:luas_panen_padi", "bps:produksi_jagung", "bps:perkebunan_kopi"],
    },
    samplePrompts: [
      "Hasil Sensus Pertanian 2023 jumlah usaha pertanian menurut provinsi",
    ],
  },
  "bps:susenas": {
    howToRead:
      "Survei sampel rumah tangga utama BPS untuk memotret kondisi kesejahteraan, konsumsi, pendidikan, kesehatan, dan perumahan.",
    surveyProfile: {
      frequency: "Dua kali setahun (Maret untuk tingkat kabupaten/kota, September untuk provinsi)",
      unit: "Rumah tangga dan anggota rumah tangga",
      scope: "Konsumsi, kemiskinan, pendidikan, kesehatan, perumahan, dan TIK",
      produces: [
        "bps:p0",
        "bps:p1",
        "bps:p2",
        "bps:garis_kemiskinan",
        "bps:gini_ratio",
        "bps:pengeluaran_per_kapita",
        "bps:apm",
        "bps:akses_internet",
      ],
    },
    samplePrompts: [
      "Persentase penduduk miskin Indonesia hasil Susenas terbaru",
    ],
  },
  "bps:sakernas": {
    howToRead:
      "Survei khusus ketenagakerjaan untuk memantau angkatan kerja, pengangguran, sektor pekerjaan, jam kerja, dan upah buruh.",
    surveyProfile: {
      frequency: "Tiga kali setahun (Februari, Agustus untuk tingkat kabupaten/kota, dan November)",
      unit: "Rumah tangga dan penduduk usia 15 tahun ke atas",
      scope: "Ketenagakerjaan, lapangan usaha (KBLI), dan jabatan (KBJI)",
      produces: [
        "bps:angkatan_kerja",
        "bps:tpt",
        "bps:tpak",
        "bps:setengah_pengangguran",
        "bps:pekerja_formal_informal",
        "bps:upah_buruh",
        "bps:neet",
      ],
    },
    samplePrompts: [
      "Tingkat Pengangguran Terbuka hasil Sakernas terbaru",
    ],
  },
  "bps:podes": {
    howToRead:
      "Pendataan infrastruktur, fasilitas layanan publik, kerawanan bencana, dan potensi ekonomi pada level desa dan kelurahan.",
    surveyProfile: {
      frequency: "Tiga kali dalam sepuluh tahun (menjelang Sensus Penduduk, Pertanian, dan Ekonomi)",
      unit: "Desa, kelurahan, dan satuan permukiman",
      scope: "Infrastruktur, fasilitas pendidikan/kesehatan, pasar, dan kebencanaan",
      produces: ["bps:sanitasi_air_minum_layak", "bps:pengelolaan_sampah", "bps:angka_kriminalitas"],
    },
    samplePrompts: [
      "Jumlah desa dan kelurahan menurut provinsi di Indonesia",
    ],
  },
  "bps:regsosek": {
    howToRead:
      "Pendataan kondisi sosial ekonomi seluruh penduduk untuk menyediakan basis data terpadu program perlindungan sosial dan pemberdayaan.",
    surveyProfile: {
      frequency: "Pendataan awal 2022 diikuti pemutakhiran berkala",
      unit: "Keluarga dan individu",
      scope: "Demografi, perumahan, kepemilikan aset, dan kerentanan sosial ekonomi",
      produces: ["bps:kemiskinan_ekstrem", "bps:rumah_layak_huni", "bps:disabilitas"],
    },
  },
};

export const KBLI_2025_MIGRATION_HIGHLIGHTS: KbliMigrationHighlight[] = [
  {
    from: "Kategori A sampai I",
    to: "Tetap A sampai I",
    summary: "Huruf kategori pertanian hingga akomodasi/makan minum tidak bergeser.",
  },
  {
    from: "Kategori J (KBLI 2020)",
    to: "Dipecah ke J dan K",
    summary:
      "J kini khusus penerbitan, penyiaran, dan konten; K menampung telekomunikasi, pemrograman, dan infrastruktur TI.",
  },
  {
    from: "Kategori K sampai U (2020)",
    to: "Bergeser ke L sampai V",
    summary:
      "Karena pemecahan J, seluruh kategori setelahnya (keuangan, real estat, pendidikan, kesehatan, hingga jasa lainnya) maju satu huruf.",
  },
];

export const KBLI_EVERYDAY_CASES: EverydayClassificationCase[] = [
  {
    everydayTerm: "Kedai kopi / minuman",
    code: "56304",
    officialLabel: "Aktivitas Kedai Minuman",
    rootCode: "I",
  },
  {
    everydayTerm: "Ojek motor",
    code: "49296",
    officialLabel: "Angkutan Ojek Motor",
    rootCode: "H",
  },
  {
    everydayTerm: "Kebun kelapa sawit",
    code: "01262",
    officialLabel: "Pertanian Kelapa Sawit",
    rootCode: "A",
  },
  {
    everydayTerm: "Pangkas rambut / barbershop",
    code: "96210",
    officialLabel: "Aktivitas Penataan dan Pangkas Rambut",
    rootCode: "T",
  },
  {
    everydayTerm: "Distribusi konten & medsos",
    code: "60390",
    officialLabel: "Aktivitas Situs Jejaring Sosial dan Distribusi Konten Lainnya",
    rootCode: "J",
  },
  {
    everydayTerm: "Cuci & salon mobil",
    code: "95312",
    officialLabel: "Pencucian dan Salon Mobil",
    rootCode: "T",
  },
];

export const KBJI_EVERYDAY_CASES: EverydayClassificationCase[] = [
  {
    everydayTerm: "Pengemudi ojek motor",
    code: "8321.04",
    officialLabel: "Pengemudi Sepeda Motor Roda Dua",
    rootCode: "8",
  },
  {
    everydayTerm: "Kurir antar pesanan motor",
    code: "8321.01",
    officialLabel: "Pengemudi Sepeda Motor Pengiriman Barang/Pesanan",
    rootCode: "8",
  },
  {
    everydayTerm: "Mekanik bengkel motor",
    code: "7231.04",
    officialLabel: "Mekanik dan Tukang Reparasi Sepeda Motor",
    rootCode: "7",
  },
  {
    everydayTerm: "Barista kedai kopi",
    code: "5132.01",
    officialLabel: "Barista",
    rootCode: "5",
  },
  {
    everydayTerm: "Penjual makanan kaki lima",
    code: "5212.01",
    officialLabel: "Penjual Makanan Kaki Lima",
    rootCode: "5",
  },
  {
    everydayTerm: "Pemrogram aplikasi",
    code: "2512.03",
    officialLabel: "Pemrogram Perangkat Lunak",
    rootCode: "2",
  },
  {
    everydayTerm: "Kasir toko",
    code: "5230.01",
    officialLabel: "Kasir Toko",
    rootCode: "5",
  },
  {
    everydayTerm: "Petani padi",
    code: "6111.01",
    officialLabel: "Petani Padi",
    rootCode: "6",
  },
];
