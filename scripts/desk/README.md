# Benchmark Allstats Desk

Jalankan `npm run benchmark:desk` dari akar proyek. Hasil di [summary.md](../../docs/evaluation/desk500/summary.md), [results.csv](../../docs/evaluation/desk500/results.csv) dan [results.json](../../docs/evaluation/desk500/results.json) akan ditimpa. Salin hasil sebelumnya sebelum membandingkan dua versi. Gunakan ID yang sama dan periksa perubahan per kasus. Waktu eksekusi bergantung pada mesin dan beban proses.

## Cakupan

- 500 skenario buatan dengan label di [cases.mjs](cases.mjs). Kombinasi riwayat dan pertanyaan akhir unik. Pola berulang sengaja digunakan untuk mengisolasi variabel. Sampel ini tidak mewakili frekuensi kueri pengguna.
- Setiap skenario dimulai dari sesi baru. Giliran persiapan melewati handler yang sama. Token yang ditandatangani diteruskan ke giliran berikutnya dan tidak disimpan di laporan. Hanya giliran terakhir yang dinilai.
- Runner memanggil POST chat di dalam proses Node, membaca stream sampai event akhir, dan memverifikasi sesi. Lima masukan kosong atau terlalu panjang memakai jalur validasi HTTP. Pembatas laju dinonaktifkan hanya pada runner. Resolusi wilayah memakai kamus lokal. Gemini dinonaktifkan, fungsi akses katalog diganti dengan data uji dan panggilan fetch diblokir.
- Tes yang lulus menunjukkan runner dapat menjalankan skenario dan memeriksa format, jumlah serta isolasi pengujian. Kualitas aplikasi dilaporkan per ukuran. Tidak ada ambang lulus gabungan.
- Angka waktu mencakup handler sampai stream selesai, tanpa persiapan riwayat, jaringan, model, peramban atau verifikasi sesi setelah respons. Jangan gunakan waktu ini untuk menetapkan target latensi produksi.

## Cara membaca hasil

Kolom kosong berarti tidak dinilai. Nilai false berarti kriteria di bawah tidak terpenuhi. Nilai true pada kontrol menunjukkan perilaku ketika kondisi diubah.

| Ukuran | Kriteria |
|---|---|
| wilayah, tahun | Kode wilayah respons dan himpunan tahun aktif memori cocok persis. Tidak menjamin tabel yang dipilih sesuai. |
| konsepPertama | Konsep peringkat pertama dari ontologi untuk teks asli sama dengan label manual. |
| konteks | Untuk indikator, kata kunci aktif dipetakan kembali ke konsep yang diharapkan. Istilah yang dipersingkat seperti “penduduk” bisa gagal walaupun topik umumnya masih sesuai. Untuk publikasi, kata kunci menunjukkan pencarian buku dan jawaban tidak menyatakan pewarisan topik. |
| konteksLengkap | Topik, wilayah dan tahun sesuai sekaligus. |
| pemilihanJudul | Fungsi pencocokan judul langsung memilih edisi yang diminta dari 90 kandidat sintetis. |
| publikasiTersedia, publikasiUtama | Judul ada di daftar hasil, atau menjadi publikasi unggulan. Keduanya diukur terpisah. |
| judulTanpaRiwayat, kataKunciStabil | Kontrol pertanyaan publikasi setelah berganti topik. Ulangi tanpa riwayat, periksa judul unggulan dan kesamaan kata kunci. |
| duaWilayah, keduaWilayahDicari | Himpunan dua wilayah hasil ekstraksi tepat, lalu periksa apakah pencarian tabel statis benar-benar dipanggil untuk keduanya. Satu tabel nasional juga bisa menjawab perbandingan pada katalog nyata. |
| duaWilayahSetelahUbahKalimat | Kontrol yang mengubah “Mana lebih tinggi ... atau ...” menjadi “Bandingkan ... dan ...” untuk pasangan, indikator dan tahun yang sama. |
| petunjukDefinisi | Isi setelah baris pembuka memuat istilah kunci definisi dan tidak menyatakan hasil kosong. Ini pemeriksaan teks sederhana, bukan penilaian pakar. |
| angkaTabel, sumber | Sel wilayah dan tahun yang diminta bernilai tepat pada tabel lebar atau panjang, dan URL rilis acuan ada pada daftar sumber. Tidak menilai ketepatan seluruh narasi atau urutan sitasi. |
| tanpaPencarian, validasi | Sapaan dan pertanyaan di luar layanan tidak memanggil katalog. Masukan tidak valid menerima HTTP 400 dengan pesan. |
| gangguan, bedaDariKosong | Saat semua fungsi katalog gagal, isi jawaban menjelaskan gangguan dan tidak menyatakan hasil kosong. Bandingkan juga isi jawaban dengan pengulangan saat katalog sehat tetapi kosong. Peringatan terpisah tidak dihitung. |

## Data pembanding

[Catalog.mjs](catalog.mjs) memuat enam nilai IPM untuk 2023 dan 2024 dari tiga rilis BPS yang ditautkan di sana. Format tabel disusun untuk pengujian. Sebelas pertanyaan menggunakan sebagian nilai yang sama. Angka ini menguji aliran data dari katalog ke tabel dan sumber pada respons. Kueri di luar cakupan acuan tidak diberi skor angka.

Judul Dalam Angka untuk 15 wilayah dan enam tahun adalah contoh sintetis. Katalog mencocokkan istilah publikasi atau kata pada judul di wilayah yang diminta. Tidak ada PDF atau unduhan yang diuji. Periksa fungsi pencocokan langsung dan kontrol tanpa riwayat untuk membedakan dampak peringkat, kata kunci dan konteks. Laporan ini tidak mengukur kelengkapan data BPS sesungguhnya.

Jalankan juga `npm test` dan `npm run typecheck` untuk pemeriksaan proyek. Skrip lama `scripts/evaluate-allstats.mjs` adalah rangkaian berbeda yang memerlukan server aktif.
