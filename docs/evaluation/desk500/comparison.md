# Allstats Desk | Evaluasi perbaikan 22 Desember 2026

Sebanyak 25 dari 25 permintaan publikasi setelah percakapan tentang indikator kini menampilkan judul yang diminta sebagai hasil utama. Sebelumnya tidak satu pun berhasil. Gangguan pencarian juga dapat dibedakan dari katalog kosong pada seluruh 10 pasang kontrol.

| Pemeriksaan | Sebelum | Sesudah |
|---|---:|---:|
| Konsep indikator formal | 100/100 | 100/100 |
| Konsep dalam bahasa informal atau dengan salah ketik | 45/75 | 75/75 |
| Judul utama dalam pencarian publikasi mandiri | 45/75 | 75/75 |
| Judul utama setelah membahas indikator lain | 0/25 | 25/25 |
| Topik, wilayah dan tahun saat melanjutkan percakapan | 60/75 | 75/75 |
| Topik, wilayah dan tahun setelah berganti topik | 19/50 | 50/50 |
| Kedua wilayah dicari untuk perbandingan | 40/50 | 50/50 |
| Definisi memuat istilah kunci | 0/50 | 50/50 |
| Sapaan dan kueri di luar cakupan tanpa akses katalog | 0/10 | 10/10 |
| Jawaban membedakan gangguan dari hasil kosong | 0/10 | 10/10 |
| Penolakan masukan tidak valid | 5/5 | 5/5 |
| Nilai IPM sesuai sel wilayah dan tahun | 10/11 | 11/11 |
| Tautan sumber IPM sesuai rilis acuan | 10/11 | 11/11 |

## Cara membaca hasil

Skenario dan aturan penilaian tetap sama. Pengujian memakai 500 giliran utama, 190 giliran persiapan dan 45 kontrol. Beberapa ukuran berlaku pada skenario yang sama, sehingga baris tidak boleh dijumlahkan. Skenario ini dipakai selama pengembangan sehingga hasilnya hanya mengukur regresi pada kasus yang sudah dikenal.

**310 jawaban masih memuat “Belum ditemukan”** pada katalog uji yang terbatas. Sebagai contoh, skenario D254 membandingkan IPM Jawa Timur dengan Bali. Kedua wilayah diproses tetapi katalog belum berisi nilai untuk keduanya. Pengujian tersebut mengukur pemilihan wilayah dan pelaksanaan pencarian. Hanya 11 skenario yang dinilai terhadap angka dan URL acuan.

Skenario D426 beralih dari penduduk Penajam Paser Utara ke buku Kota Balikpapan Dalam Angka 2025. Kata kunci aktif berubah dari “penduduk” menjadi “dalam angka” dan edisi 2025 muncul pertama. Judul serta tanggal buku dalam katalog adalah data sintetis.

Delapan tes tambahan memeriksa peralihan edisi, rujukan buku dalam pertanyaan indikator, sapaan di tengah percakapan, pertanyaan gabungan, tanda baca pada perbandingan, singkatan, isolasi kegagalan antarsesi serta kegagalan koneksi yang ditangkap oleh modul sumber. Tiga masalah yang ditemukan selama pengembangan sudah diperbaiki dan diuji kembali.

Lihat [hasil per metrik](summary.md), [rincian skenario](results.csv), [data terstruktur](results.json) dan [metode](../../../scripts/desk/README.md).
