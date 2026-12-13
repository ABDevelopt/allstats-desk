"use client";

import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Copy, Search } from "lucide-react";
import { SLASH_SKILLS } from "@/lib/agent/slash-skills";
import { markInternalQueryNavigation } from "@/lib/security/client-url";
import { HelpVideoShowcase } from "@/components/HelpVideoShowcase";
import { AppHeader } from "@/components/AppHeader";
import {
  BTN_NEUTRAL,
  BTN_PRIMARY,
  HEADER_BTN,
  PAGE_BG,
  PAGE_WIDTH,
  PANEL,
  PANEL_LIST,
} from "@/lib/ui/styles";

const QUICK_PROMPTS = [
  {
    label: "Tabel Dinamis Kemiskinan",
    prompt: "Jumlah penduduk miskin menurut provinsi terbaru",
  },
  {
    label: "PDRB Kalimantan Timur",
    prompt: "PDRB atas dasar harga berlaku Kalimantan Timur menurut pengeluaran",
  },
  {
    label: "Ekstrak Angka dari PDF",
    prompt: "Indeks harga konsumen bulanan di Kabupaten Purbalingga",
  },
  {
    label: "Infografis Resmi",
    prompt: "/infographic kemiskinan Indonesia terbaru",
  },
];

const SHORT_SKILL_HINTS: Record<string, string> = {
  "/table": "Cari tabel statistik BPS",
  "/dinamis": "Tabel multidimensi siap filter & putar",
  "/publikasi": "Katalog publikasi & baca PDF",
  "/pdf": "Ekstrak angka langsung dari PDF",
  "/infographic": "Tampilkan gambar infografis",
  "/brs": "Berita Resmi Statistik terbaru",
  "/indikator": "Ringkasan indikator makro wilayah",
  "/banding": "Bandingkan indikator antar wilayah atau periode",
};

const EXPORT_ITEMS = [
  { label: "Tabel", formats: "CSV, JSON, Excel" },
  { label: "Grafik", formats: "PNG, SVG" },
  { label: "Dokumen", formats: "Baca PDF & Infografis" },
  { label: "Sitasi", formats: "Salin, TXT, BibTeX, JSON" },
];

export default function HelpPage() {
  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Prompt disalin.");
    } catch {
      toast.error("Gagal menyalin prompt.");
    }
  };

  return (
    <div className={`${PAGE_BG} overflow-x-clip`}>
      <AppHeader subtitle="Panduan Singkat" navLabel="Navigasi panduan">
        <Link href="/" className={HEADER_BTN}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Kembali</span>
        </Link>
      </AppHeader>

      <main
        className={`mx-auto w-full min-w-0 ${PAGE_WIDTH.narrow} space-y-6 px-4 pt-5 pb-[max(2rem,env(safe-area-inset-bottom))] sm:space-y-9 sm:px-8 sm:py-10`}
      >
        {/* 1. Concise Intro */}
        <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 max-w-xl">
            <h1 className="text-balance text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              Cara Menggunakan Allstats Desk
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
              Tulis indikator dan nama wilayah, lalu saring atau unduh hasilnya dalam bentuk tabel,
              grafik, PDF, atau sitasi.
            </p>
          </div>
          <Link href="/" className={`${BTN_PRIMARY} w-full shrink-0 gap-2 sm:w-auto`}>
            <Search className="h-4 w-4" aria-hidden="true" />
            <span>Mulai Pencarian</span>
          </Link>
        </section>

        {/* 2. Video Demo (Focal Point) */}
        <HelpVideoShowcase />

        {/* 3. Ready-to-Try Examples */}
        <section aria-labelledby="examples-heading" className="space-y-3">
          <h2 id="examples-heading" className="text-base font-bold text-[var(--text-primary)]">
            Contoh Siap Coba
          </h2>

          <div className={PANEL_LIST}>
            {QUICK_PROMPTS.map((item) => (
              <div
                key={item.prompt}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                    {item.label}
                  </h3>
                  <p className="mt-0.5 break-words text-sm font-medium text-[var(--text-primary)]">
                    {item.prompt}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
                  <Link
                    href={`/?q=${encodeURIComponent(item.prompt)}`}
                    onClick={() => markInternalQueryNavigation(item.prompt)}
                    className={BTN_PRIMARY}
                  >
                    Coba
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleCopy(item.prompt)}
                    className={BTN_NEUTRAL}
                    aria-label={`Salin prompt ${item.label}`}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Salin</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Compact Slash Commands Reference */}
        <section aria-labelledby="slash-heading" className="space-y-3">
          <div>
            <h2 id="slash-heading" className="text-base font-bold text-[var(--text-primary)]">
              Perintah Cepat (Ketik <code>/</code>)
            </h2>
          </div>

          <div className={PANEL_LIST}>
            {SLASH_SKILLS.map((skill) => (
              <div
                key={skill.command}
                className="flex items-center justify-between gap-3 px-4 py-3.5 sm:gap-4 sm:px-5"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-3">
                  <code className="w-fit font-mono text-xs font-bold text-[#003c80] dark:text-sky-300 sm:w-32 sm:shrink-0">
                    {skill.command}
                  </code>
                  <span className="min-w-0 text-sm leading-snug text-[var(--text-primary)]">
                    {SHORT_SKILL_HINTS[skill.command] ?? skill.label}
                  </span>
                </div>
                <Link
                  href={`/?q=${encodeURIComponent(skill.examplePrompt)}`}
                  onClick={() => markInternalQueryNavigation(skill.examplePrompt)}
                  className={`${BTN_NEUTRAL} shrink-0`}
                >
                  Coba
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* 5. Compact Export Summary */}
        <section aria-labelledby="export-heading" className={`${PANEL} p-4 sm:p-5`}>
          <h2 id="export-heading" className="text-sm font-bold text-[var(--text-primary)]">
            Format Unduhan Tersedia
          </h2>
          <dl className="mt-3 grid grid-cols-1 gap-3.5 min-[380px]:grid-cols-2 sm:grid-cols-4 sm:gap-4">
            {EXPORT_ITEMS.map((item) => (
              <div key={item.label} className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--text-secondary)]">
                  {item.label}
                </dt>
                <dd className="mt-0.5 break-words text-sm font-medium text-[var(--text-primary)]">
                  {item.formats}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
    </div>
  );
}
