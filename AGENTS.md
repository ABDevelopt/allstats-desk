<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Prinsip Desain & Konten Allstats Desk (Esensial, Ringkas, Simpel)

Setiap perubahan UI, salinan teks (*copywriting*), dan keluaran respons pada proyek ini wajib menerapkan prinsip **hanya menampilkan yang benar-benar penting serta menjaga antarmuka sesederhana dan seringkas mungkin**:

1. **Minimalisme Antarmuka & Kontrol:**
   - Hindari badge, subjudul, ikon dekoratif (mis. avatar gelembung chat), banner status teknis (mis. teks penghitung konteks aktif), atau label berulang seperti `"BPS Resmi"` maupun `"Republik Indonesia"`.
   - Gabungkan aksi sejenis ke dalam satu menu ringkas (mis. satu menu `Unduh` untuk CSV/JSON/Excel) dan letakkan di baris terpisah yang tidak menekan judul agar bebas *overlap* di desktop sempit maupun mobile.
   - Pada gelembung jawaban chat, tampilkan maksimal `2` tautan sumber utama dan himpun sisanya di balik tombol `+{N} sumber lainnya`.
   - Jaga *whitespace* yang lega, gunakan font `Inter` (`tabular-nums`, selaras `bps.go.id`), kontrol bilah atas putih bersih di latar biru tua `#002b6a`, target sentuh `>= 44px`, dan hindari karakter em dash (`—`).
2. **Sembunyikan Mekanisme Internal (Backdoor Principle):**
   - Perlakukan Web API BPS murni sebagai jalur pengambilan data internal (*backdoor*). Dilarang menampilkan label `"Web API BPS"`, tautan dokumentasi API, ikon API, atau URL endpoint mentah (`webapi.bps.go.id/v1/api/...`) di antarmuka maupun jawaban teks pengguna.
   - Arahkan setiap tautan sumber langsung ke halaman konten spesifik `bps.go.id` (bukan beranda umum `https://www.bps.go.id`).
3. **Konteks Percakapan Senyap:**
   - Pertahankan memori percakapan lanjutan (*sliding window* 3 giliran terakhir, isolasi topik baru vs *follow-up*, dan pembersihan sesi kedaluwarsa) bekerja mulus di balik layar tanpa menambah kebisingan visual.
4. **Best Practices Layout Chat AI (Gemini, Grok, ChatGPT):**
   - Jaga lebar baca aliran percakapan tetap nyaman (`max-w-[650px..768px]`, `line-height` lega `1.5` hingga `1.7`) dengan pesan pengguna rata kanan dan jawaban asisten bergaya dokumen rata kiri tanpa bingkai berlebih.
   - Lipat langkah penelusuran/tool ke dalam akordeon ringkas, pertahankan tombol aksi (*Salin*, *Lihat Hasil*) agar tenang dan tidak mencolok, serta jaga composer terjangkar di bawah dengan pertumbuhan tinggi otomatis dan posisi tombol kirim/henti yang stabil.
