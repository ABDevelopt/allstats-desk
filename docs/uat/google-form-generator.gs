/**
 * Google Apps Script: Generator Google Form & Dashboard Analisis UAT Allstats Desk
 *
 * Cara pakai:
 * 1. Buka https://script.google.com -> Proyek Baru.
 * 2. Tempel seluruh kode ini ke file Code.gs, lalu simpan.
 * 3. Pilih fungsi `buatFormUatAllstatsDesk` di toolbar atas -> klik Run (Jalankan).
 * 4. Berikan izin akses Google Forms & Google Sheets saat diminta.
 * 5. Cek Execution Log untuk mendapatkan:
 *    - Link pengisian Form (bagikan ke penguji)
 *    - Link edit Form
 *    - Link Google Sheet hasil & tab `Analisis_UAT`
 */

function buatFormUatAllstatsDesk() {
  var form = FormApp.create(
    "Evaluasi Pengguna Allstats Desk (Asisten Pencarian Data & Publikasi BPS)"
  );

  form
    .setDescription(
      "Terima kasih telah berpartisipasi dalam pengujian Allstats Desk.\n" +
        "Tautan Aplikasi: https://searchengine.bpsppu.com\n\n" +
        "Silakan buka tautan di atas dan jalankan 5 skenario pencarian singkat (estimasi 10-15 menit), " +
        "lalu isi penilaian berdasarkan pengalaman nyata Anda. Tidak ada jawaban benar atau salah; " +
        "temuan kendala sangat membantu perbaikan sistem.\n\n" +
        "Catatan Privasi: Survei ini bersifat anonim dan tidak mengumpulkan data pribadi sensitif."
    )
    .setCollectEmail(false)
    .setLimitOneResponsePerUser(false)
    .setShowLinkToRespondAgain(true)
    .setConfirmationMessage(
      "Terima kasih atas partisipasi dan masukan Anda untuk pengembangan Allstats Desk."
    );

  // =========================================================================
  // BAGIAN 1: PROFIL PENGUJI
  // =========================================================================
  form.addSectionHeaderItem().setTitle("Bagian 1: Profil Penguji");

  form
    .addMultipleChoiceItem()
    .setTitle("1. Peran / Latar Belakang Anda")
    .setChoiceValues([
      "Pegawai BPS (Pusat / Provinsi / Kabupaten/Kota)",
      "Instansi Pemerintah / Pemda / K/L",
      "Peneliti / Akademisi / Dosen",
      "Mahasiswa / Pelajar",
      "Media / Jurnalis / Pelaku Usaha / Masyarakat Umum",
    ])
    .setRequired(true);

  form
    .addMultipleChoiceItem()
    .setTitle("2. Seberapa sering Anda mencari data atau publikasi BPS?")
    .setChoiceValues([
      "Hampir setiap hari",
      "Beberapa kali seminggu",
      "Beberapa kali sebulan",
      "Jarang / Baru pertama kali",
    ])
    .setRequired(true);

  form
    .addMultipleChoiceItem()
    .setTitle("3. Perangkat utama yang Anda gunakan saat pengujian ini")
    .setChoiceValues([
      "Komputer / Laptop (Desktop)",
      "Ponsel (Mobile)",
      "Tablet",
    ])
    .setRequired(true);

  // =========================================================================
  // BAGIAN 2: PENGUJIAN BERBASIS TUGAS (TASK-BASED TESTING)
  // =========================================================================
  form
    .addPageBreakItem()
    .setTitle("Bagian 2: Pengujian Berbasis Tugas")
    .setHelpText(
      "Buka aplikasi di https://searchengine.bpsppu.com lalu coba jalankan 5 tugas berikut dan tandai status hasilnya."
    );

  form
    .addGridItem()
    .setTitle("4. Status Keberhasilan Tugas")
    .setRows([
      "Tugas 1 (Data Indikator Wilayah): Cari indikator wilayah tertentu, mis. 'Tingkat kemiskinan Kalimantan Timur 2025'",
      "Tugas 2 (Publikasi & Sampul): Cari publikasi spesifik, mis. 'Profil Anak Usia Dini 2026' atau 'Statistik Pendidikan 2025'",
      "Tugas 3 (BRS & Ekstraksi PDF): Cari BRS spesifik, mis. 'Perkembangan indeks harga konsumen provinsi bali november 2026'",
      "Tugas 4 (Pertanyaan Lanjutan): Ajukan pertanyaan lanjutan tanpa mengulang wilayah/topik, mis. 'Bagaimana dengan tahun sebelumnya?'",
      "Tugas 5 (Panel Tabel & Unduh): Buka panel Tabel Data, pindah antar tabel / cari baris, lalu klik Unduh (CSV/Excel/JSON)",
    ])
    .setColumns([
      "Berhasil penuh tanpa kendala",
      "Berhasil sebagian (ada sedikit kekurangan)",
      "Gagal / Tidak menemukan hasil yang diharapkan",
      "Tidak sempat dicoba",
    ])
    .setRequired(true);

  form
    .addParagraphTextItem()
    .setTitle(
      "5. Jika ada tugas yang 'Berhasil sebagian' atau 'Gagal', tuliskan prompt yang Anda ketik dan apa yang terjadi"
    )
    .setRequired(false);

  // =========================================================================
  // BAGIAN 3: AKURASI, KEPERCAYAAN & KUALITAS EKSTRAKSI TABEL
  // =========================================================================
  form
    .addPageBreakItem()
    .setTitle("Bagian 3: Akurasi, Kepercayaan & Kualitas Ekstraksi Tabel")
    .setHelpText("Skala 1 = Sangat Tidak Setuju, 5 = Sangat Setuju.");

  var akurasiItems = [
    "6. Ketepatan Wilayah: Aplikasi memahami wilayah (nasional, provinsi, kabupaten/kota) yang saya maksud tanpa perlu kode wilayah.",
    "7. Akurasi & Kesesuaian Sumber: Angka dan ringkasan jawaban sesuai dengan halaman resmi bps.go.id yang ditautkan.",
    "8. Kejelasan Tautan Sumber: Tautan sumber langsung mengarah ke halaman publikasi/BRS/data terkait sehingga mudah diverifikasi.",
    "9. Kualitas Sampul & Identitas Publikasi: Saat mencari judul publikasi/BRS spesifik, kartu publikasi dan gambar sampul tampil jelas dan relevan.",
    "10. Kerapian Tabel Hasil Ekstraksi PDF: Judul tabel, nama kolom (header), dan baris angka hasil ekstraksi dari PDF publikasi/BRS mudah dibaca dan rapi.",
    "11. Kelengkapan Daftar Tabel PDF: Daftar tabel dari dokumen PDF membantu saya melihat isi data publikasi tanpa harus mengunduh seluruh PDF secara manual.",
  ];

  akurasiItems.forEach(function (title) {
    form
      .addScaleItem()
      .setTitle(title)
      .setBounds(1, 5)
      .setLabels("Sangat Tidak Setuju", "Sangat Setuju")
      .setRequired(true);
  });

  // =========================================================================
  // BAGIAN 4: KEMUDAHAN PAKAI (UI/UX) & KECEPATAN
  // =========================================================================
  form
    .addPageBreakItem()
    .setTitle("Bagian 4: Kemudahan Pakai (UI/UX) & Kecepatan")
    .setHelpText("Skala 1 = Sangat Buruk / Sangat Sulit, 5 = Sangat Baik / Sangat Mudah.");

  var uxItems = [
    "12. Kemudahan Penggunaan: Antarmuka chat dan panel hasil mudah dipahami sejak pertama kali dibuka tanpa panduan khusus.",
    "13. Kenyamanan Tampilan & Keterbacaan: Tampilan halaman terasa bersih, tidak ramai, dan nyaman dibaca di perangkat saya.",
    "14. Kemudahan Eksplorasi & Unduh Data: Berpindah antar tabel di panel hasil dan mengunduh data (CSV/Excel/JSON) terasa praktis.",
    "15. Kecepatan Respons: Waktu tunggu jawaban dan pemuatan tabel (termasuk ekstraksi tabel dari PDF) masih dapat diterima.",
  ];

  uxItems.forEach(function (title) {
    form
      .addScaleItem()
      .setTitle(title)
      .setBounds(1, 5)
      .setLabels("Sangat Sulit / Buruk", "Sangat Mudah / Baik")
      .setRequired(true);
  });

  // =========================================================================
  // BAGIAN 5: KEPUASAN KESELURUHAN & PERBANDINGAN
  // =========================================================================
  form
    .addPageBreakItem()
    .setTitle("Bagian 5: Kepuasan Keseluruhan & Perbandingan");

  form
    .addMultipleChoiceItem()
    .setTitle(
      "16. Dibandingkan mencari manual di situs bps.go.id, seberapa membantu Allstats Desk?"
    )
    .setChoiceValues([
      "Jauh lebih cepat dan mudah",
      "Sedikit lebih cepat dan mudah",
      "Sama saja",
      "Lebih sulit dibanding cara manual",
    ])
    .setRequired(true);

  form
    .addScaleItem()
    .setTitle("17. Penilaian kepuasan Anda secara keseluruhan terhadap Allstats Desk")
    .setBounds(1, 5)
    .setLabels("Sangat Tidak Puas", "Sangat Puas")
    .setRequired(true);

  form
    .addScaleItem()
    .setTitle(
      "18. Seberapa besar kemungkinan Anda merekomendasikan aplikasi ini kepada rekan kerja/teman?"
    )
    .setBounds(0, 10)
    .setLabels("Sangat Tidak Mungkin", "Sangat Mungkin")
    .setRequired(true);

  // =========================================================================
  // BAGIAN 6: KENDALA TEKNIS & SARAN PERBAIKAN
  // =========================================================================
  form
    .addPageBreakItem()
    .setTitle("Bagian 6: Kendala Teknis & Saran Perbaikan");

  form
    .addCheckboxItem()
    .setTitle(
      "19. Kendala apa saja yang Anda temui selama pengujian? (Boleh pilih lebih dari satu)"
    )
    .setChoiceValues([
      "Tidak ada kendala berarti",
      "Waktu muat jawaban / ekstraksi PDF terlalu lama",
      "Format tabel hasil ekstraksi PDF masih berantakan (header/kolom bergeser)",
      "Publikasi/BRS yang dicari tidak muncul atau salah edisi tahun",
      "Gambar sampul publikasi gagal tampil",
      "Wilayah yang diproses tidak sesuai permintaan",
      "Tampilan di layar HP / layar sempit terasa sempit atau terpotong",
      "Gagal mengunduh file tabel (CSV/Excel/JSON)",
      "Pesan galat / error server",
    ])
    .setRequired(true);

  form
    .addParagraphTextItem()
    .setTitle("20. Fitur apa yang paling Anda sukai dari Allstats Desk?")
    .setRequired(false);

  form
    .addParagraphTextItem()
    .setTitle(
      "21. Perbaikan apa yang menurut Anda paling mendesak untuk versi berikutnya?"
    )
    .setRequired(true);

  // =========================================================================
  // HUBUNGKAN KE GOOGLE SHEETS & BANGUN TAB ANALISIS OTOMATIS
  // =========================================================================
  var ss = SpreadsheetApp.create("Hasil UAT Allstats Desk");
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  SpreadsheetApp.flush();

  bangunDashboardAnalisis(ss.getId());

  Logger.log("========================================");
  Logger.log("FORM BERHASIL DIBUAT!");
  Logger.log("Link Penguji (Published) : " + form.getPublishedUrl());
  Logger.log("Link Edit Form           : " + form.getEditUrl());
  Logger.log("Link Google Sheet Hasil  : " + ss.getUrl());
  Logger.log("========================================");
}

/**
 * Membangun / menyegarkan tab `Analisis_UAT` dengan rumus otomatis pada Google Sheet
 * yang terhubung dengan Google Form.
 *
 * Mapping kolom default Form Responses 1:
 * A = Timestamp
 * B = Q1 Peran | C = Q2 Frekuensi | D = Q3 Perangkat
 * E..I = Q4 Tugas 1..5 | J = Q5 Catatan Tugas
 * K..P = Q6..Q11 Akurasi & PDF (1-5)
 * Q..T = Q12..Q15 UI/UX & Kecepatan (1-5)
 * U = Q16 Perbandingan vs Manual | V = Q17 CSAT (1-5) | W = Q18 NPS (0-10)
 * X = Q19 Kendala (Checkbox) | Y = Q20 Fitur Favorit | Z = Q21 Saran Perbaikan
 */
function bangunDashboardAnalisis(spreadsheetId) {
  var ss = spreadsheetId
    ? SpreadsheetApp.openById(spreadsheetId)
    : SpreadsheetApp.getActiveSpreadsheet();

  var responseSheet = ss.getSheets()[0];
  var src = "'" + responseSheet.getName() + "'";

  var existing = ss.getSheetByName("Analisis_UAT");
  if (existing) {
    ss.deleteSheet(existing);
  }
  var dash = ss.insertSheet("Analisis_UAT");

  var rows = [
    ["DASHBOARD ANALISIS UAT ALLSTATS DESK", "", "", "", ""],
    ["Total Responden", "=COUNTA(" + src + "!A2:A)", "", "", ""],
    ["", "", "", "", ""],
    ["1. RINGKASAN KPI KELULUSAN", "Nilai", "Target", "Status", "Keterangan"],
    [
      "Rata-rata Task Completion Rate (Berhasil Penuh + Sebagian)",
      "=IFERROR(AVERAGE(B13:B17),0)",
      0.85,
      '=IF(B5>=C5,"LULUS","PERLU PERBAIKAN")',
      "Persentase tugas yang dapat diselesaikan penguji",
    ],
    [
      "Rata-rata Dimensi Akurasi & Sumber (Q6-Q9)",
      "=IFERROR(AVERAGE(" + src + "!K2:N),0)",
      4.2,
      '=IF(B6>=C6,"LULUS","PERLU PERBAIKAN")',
      "Skala 1-5",
    ],
    [
      "Rata-rata Kualitas Ekstraksi PDF (Q10-Q11)",
      "=IFERROR(AVERAGE(" + src + "!O2:P),0)",
      4.0,
      '=IF(B7>=C7,"LULUS","PERLU PERBAIKAN")',
      "Skala 1-5",
    ],
    [
      "Rata-rata Kemudahan Pakai & Kecepatan (Q12-Q15)",
      "=IFERROR(AVERAGE(" + src + "!Q2:T),0)",
      4.0,
      '=IF(B8>=C8,"LULUS","PERLU PERBAIKAN")',
      "Skala 1-5",
    ],
    [
      "Kepuasan Keseluruhan / CSAT (Q17)",
      "=IFERROR(AVERAGE(" + src + "!V2:V),0)",
      4.0,
      '=IF(B9>=C9,"LULUS","PERLU PERBAIKAN")',
      "Skala 1-5",
    ],
    [
      "Net Promoter Score / NPS (Q18)",
      "=IFERROR((COUNTIF(" +
        src +
        '!W2:W,">=9")-COUNTIF(' +
        src +
        '!W2:W,"<=6"))/COUNT(' +
        src +
        "!W2:W)*100,0)",
      30,
      '=IF(B10>=C10,"LULUS","PERLU PERBAIKAN")',
      "Rentang -100 s.d. +100",
    ],
    ["", "", "", "", ""],
    [
      "2. TASK COMPLETION RATE PER SKENARIO",
      "Completion Rate",
      "Berhasil Penuh",
      "Berhasil Sebagian",
      "Gagal",
    ],
    [
      "Tugas 1: Data Indikator Wilayah",
      '=IFERROR((C13+D13)/(C13+D13+E13),0)',
      '=COUNTIF(' + src + '!E2:E,"Berhasil penuh tanpa kendala")',
      '=COUNTIF(' + src + '!E2:E,"Berhasil sebagian (ada sedikit kekurangan)")',
      '=COUNTIF(' + src + '!E2:E,"Gagal / Tidak menemukan hasil yang diharapkan")',
    ],
    [
      "Tugas 2: Publikasi & Sampul",
      '=IFERROR((C14+D14)/(C14+D14+E14),0)',
      '=COUNTIF(' + src + '!F2:F,"Berhasil penuh tanpa kendala")',
      '=COUNTIF(' + src + '!F2:F,"Berhasil sebagian (ada sedikit kekurangan)")',
      '=COUNTIF(' + src + '!F2:F,"Gagal / Tidak menemukan hasil yang diharapkan")',
    ],
    [
      "Tugas 3: BRS & Ekstraksi PDF",
      '=IFERROR((C15+D15)/(C15+D15+E15),0)',
      '=COUNTIF(' + src + '!G2:G,"Berhasil penuh tanpa kendala")',
      '=COUNTIF(' + src + '!G2:G,"Berhasil sebagian (ada sedikit kekurangan)")',
      '=COUNTIF(' + src + '!G2:G,"Gagal / Tidak menemukan hasil yang diharapkan")',
    ],
    [
      "Tugas 4: Pertanyaan Lanjutan",
      '=IFERROR((C16+D16)/(C16+D16+E16),0)',
      '=COUNTIF(' + src + '!H2:H,"Berhasil penuh tanpa kendala")',
      '=COUNTIF(' + src + '!H2:H,"Berhasil sebagian (ada sedikit kekurangan)")',
      '=COUNTIF(' + src + '!H2:H,"Gagal / Tidak menemukan hasil yang diharapkan")',
    ],
    [
      "Tugas 5: Panel Tabel & Unduh",
      '=IFERROR((C17+D17)/(C17+D17+E17),0)',
      '=COUNTIF(' + src + '!I2:I,"Berhasil penuh tanpa kendala")',
      '=COUNTIF(' + src + '!I2:I,"Berhasil sebagian (ada sedikit kekurangan)")',
      '=COUNTIF(' + src + '!I2:I,"Gagal / Tidak menemukan hasil yang diharapkan")',
    ],
    ["", "", "", "", ""],
    ["3. SKOR PER BUTIR (SKALA 1-5)", "Rata-rata", "Top-2-Box (4-5)", "Skor Min", "Skor Maks"],
    ["Q6 Ketepatan Wilayah", "=IFERROR(AVERAGE(" + src + "!K2:K),0)", '=IFERROR(COUNTIF(' + src + '!K2:K,">=4")/COUNT(' + src + '!K2:K),0)', "=IFERROR(MIN(" + src + "!K2:K),0)", "=IFERROR(MAX(" + src + "!K2:K),0)"],
    ["Q7 Akurasi & Kesesuaian Sumber", "=IFERROR(AVERAGE(" + src + "!L2:L),0)", '=IFERROR(COUNTIF(' + src + '!L2:L,">=4")/COUNT(' + src + '!L2:L),0)', "=IFERROR(MIN(" + src + "!L2:L),0)", "=IFERROR(MAX(" + src + "!L2:L),0)"],
    ["Q8 Kejelasan Tautan Sumber", "=IFERROR(AVERAGE(" + src + "!M2:M),0)", '=IFERROR(COUNTIF(' + src + '!M2:M,">=4")/COUNT(' + src + '!M2:M),0)', "=IFERROR(MIN(" + src + "!M2:M),0)", "=IFERROR(MAX(" + src + "!M2:M),0)"],
    ["Q9 Sampul & Identitas Publikasi", "=IFERROR(AVERAGE(" + src + "!N2:N),0)", '=IFERROR(COUNTIF(' + src + '!N2:N,">=4")/COUNT(' + src + '!N2:N),0)', "=IFERROR(MIN(" + src + "!N2:N),0)", "=IFERROR(MAX(" + src + "!N2:N),0)"],
    ["Q10 Kerapian Tabel PDF", "=IFERROR(AVERAGE(" + src + "!O2:O),0)", '=IFERROR(COUNTIF(' + src + '!O2:O,">=4")/COUNT(' + src + '!O2:O),0)', "=IFERROR(MIN(" + src + "!O2:O),0)", "=IFERROR(MAX(" + src + "!O2:O),0)"],
    ["Q11 Kelengkapan Daftar Tabel PDF", "=IFERROR(AVERAGE(" + src + "!P2:P),0)", '=IFERROR(COUNTIF(' + src + '!P2:P,">=4")/COUNT(' + src + '!P2:P),0)', "=IFERROR(MIN(" + src + "!P2:P),0)", "=IFERROR(MAX(" + src + "!P2:P),0)"],
    ["Q12 Kemudahan Penggunaan", "=IFERROR(AVERAGE(" + src + "!Q2:Q),0)", '=IFERROR(COUNTIF(' + src + '!Q2:Q,">=4")/COUNT(' + src + '!Q2:Q),0)', "=IFERROR(MIN(" + src + "!Q2:Q),0)", "=IFERROR(MAX(" + src + "!Q2:Q),0)"],
    ["Q13 Kenyamanan Tampilan", "=IFERROR(AVERAGE(" + src + "!R2:R),0)", '=IFERROR(COUNTIF(' + src + '!R2:R,">=4")/COUNT(' + src + '!R2:R),0)', "=IFERROR(MIN(" + src + "!R2:R),0)", "=IFERROR(MAX(" + src + "!R2:R),0)"],
    ["Q14 Eksplorasi & Unduh Data", "=IFERROR(AVERAGE(" + src + "!S2:S),0)", '=IFERROR(COUNTIF(' + src + '!S2:S,">=4")/COUNT(' + src + '!S2:S),0)', "=IFERROR(MIN(" + src + "!S2:S),0)", "=IFERROR(MAX(" + src + "!S2:S),0)"],
    ["Q15 Kecepatan Respons", "=IFERROR(AVERAGE(" + src + "!T2:T),0)", '=IFERROR(COUNTIF(' + src + '!T2:T,">=4")/COUNT(' + src + '!T2:T),0)', "=IFERROR(MIN(" + src + "!T2:T),0)", "=IFERROR(MAX(" + src + "!T2:T),0)"],
    ["", "", "", "", ""],
    ["4. FREKUENSI KENDALA (Q19)", "Jumlah Laporan", "% Responden", "", ""],
    ["Waktu muat / ekstraksi PDF terlalu lama", '=COUNTIF(' + src + '!X2:X,"*Waktu muat jawaban*")', "=IFERROR(B32/$B$2,0)", "", ""],
    ["Format tabel PDF masih berantakan", '=COUNTIF(' + src + '!X2:X,"*Format tabel hasil ekstraksi PDF*")', "=IFERROR(B33/$B$2,0)", "", ""],
    ["Publikasi/BRS tidak muncul / salah edisi", '=COUNTIF(' + src + '!X2:X,"*Publikasi/BRS yang dicari*")', "=IFERROR(B34/$B$2,0)", "", ""],
    ["Gambar sampul gagal tampil", '=COUNTIF(' + src + '!X2:X,"*Gambar sampul publikasi*")', "=IFERROR(B35/$B$2,0)", "", ""],
    ["Wilayah tidak sesuai permintaan", '=COUNTIF(' + src + '!X2:X,"*Wilayah yang diproses*")', "=IFERROR(B36/$B$2,0)", "", ""],
    ["Tampilan HP / layar sempit terpotong", '=COUNTIF(' + src + '!X2:X,"*Tampilan di layar HP*")', "=IFERROR(B37/$B$2,0)", "", ""],
    ["Gagal mengunduh file tabel", '=COUNTIF(' + src + '!X2:X,"*Gagal mengunduh file tabel*")', "=IFERROR(B38/$B$2,0)", "", ""],
    ["Pesan galat / error server", '=COUNTIF(' + src + '!X2:X,"*Pesan galat*")', "=IFERROR(B39/$B$2,0)", "", ""],
    ["Tidak ada kendala berarti", '=COUNTIF(' + src + '!X2:X,"*Tidak ada kendala berarti*")', "=IFERROR(B40/$B$2,0)", "", ""],
  ];

  dash.getRange(1, 1, rows.length, 5).setValues(rows);

  // Format angka & tampilan dasar
  dash.getRange("A1:E1").merge().setFontWeight("bold").setFontSize(13).setBackground("#002b6a").setFontColor("#ffffff");
  dash.getRange("A4:E4").setFontWeight("bold").setBackground("#e8eff8");
  dash.getRange("A12:E12").setFontWeight("bold").setBackground("#e8eff8");
  dash.getRange("A19:E19").setFontWeight("bold").setBackground("#e8eff8");
  dash.getRange("A31:E31").setFontWeight("bold").setBackground("#e8eff8");

  dash.getRange("B5:C5").setNumberFormat("0.0%");
  dash.getRange("B6:C9").setNumberFormat("0.00");
  dash.getRange("B10:C10").setNumberFormat("0.0");
  dash.getRange("B13:B17").setNumberFormat("0.0%");
  dash.getRange("B20:B29").setNumberFormat("0.00");
  dash.getRange("C20:C29").setNumberFormat("0.0%");
  dash.getRange("C32:C40").setNumberFormat("0.0%");

  dash.autoResizeColumns(1, 5);
}
