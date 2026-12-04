"use client";

import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Copy, Search } from "lucide-react";
import { SLASH_SKILLS } from "@/lib/agent/slash-skills";
import { HelpVideoShowcase } from "@/components/HelpVideoShowcase";
import { ThemeToggle } from "@/components/ThemeToggle";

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
};

const EXPORT_ITEMS = [
  { label: "Tabel", formats: "CSV, JSON, Excel" },
  { label: "Grafik", formats: "PNG, SVG" },
  { label: "Dokumen", formats: "Baca PDF & Infografis" },
  { label: "Sitasi", formats: "Salin, TXT, BibTeX, JSON" },
];

const PRIMARY_BTN =
  "inline-flex min-h-[44px] items-center justify-center rounded-[10px] bg-[#003c80] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#002b6a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] dark:bg-[#00669e] dark:hover:bg-[#005280] dark:focus-visible:ring-[#0093dd]";

const SECONDARY_BTN =
  "inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] dark:focus-visible:ring-[#0093dd]";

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
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-[#002b6a] pt-[env(safe-area-inset-top)] text-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2.5 px-3.5 sm:h-[72px] sm:gap-4 sm:px-8">
          <Link
            href="/"
            className="flex min-h-[44px] min-w-0 items-center gap-3 text-left transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0093dd] sm:gap-3.5"
          >
            <img
              src="/assets/logo-allstats-search.png"
              alt="AllStats Search"
              width={336}
              height={106}
              className="h-6 w-auto shrink-0 object-contain sm:h-8"
            />
            <span className="hidden h-5 w-px bg-white/20 sm:block" aria-hidden="true" />
            <div className="hidden leading-tight sm:block">
              <span className="block text-sm font-semibold tracking-tight text-white">
                Allstats Desk
              </span>
              <span className="block text-[13.5px] text-white/75">Panduan Singkat</span>
            </div>
          </Link>

          <nav aria-label="Navigasi panduan" className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0093dd] sm:px-3.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kembali</span>
            </Link>
            <ThemeToggle />
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-8 px-3.5 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:space-y-10 sm:px-8 sm:py-10">
        {/* 1. Concise Intro */}
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-xl">
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              Cara Menggunakan Allstats Desk
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
              Tulis indikator dan nama wilayah, lalu saring atau unduh hasilnya dalam bentuk tabel,
              grafik, PDF, atau sitasi.
            </p>
          </div>
          <Link href="/" className={`${PRIMARY_BTN} gap-2`}>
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

          <div className="divide-y divide-[var(--border-subtle)] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {QUICK_PROMPTS.map((item) => (
              <div
                key={item.prompt}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                    {item.label}
                  </h3>
                  <p className="mt-0.5 text-sm font-medium text-[var(--text-primary)]">
                    {item.prompt}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    href={`/?q=${encodeURIComponent(item.prompt)}`}
                    className={PRIMARY_BTN}
                  >
                    Coba
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleCopy(item.prompt)}
                    className={SECONDARY_BTN}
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

          <div className="divide-y divide-[var(--border-subtle)] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {SLASH_SKILLS.map((skill) => (
              <div
                key={skill.command}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <code className="w-28 shrink-0 font-mono text-xs font-bold text-[#003c80] dark:text-sky-300">
                    {skill.command}
                  </code>
                  <span className="text-sm text-[var(--text-primary)]">
                    {SHORT_SKILL_HINTS[skill.command] ?? skill.label}
                  </span>
                </div>
                <Link
                  href={`/?q=${encodeURIComponent(skill.examplePrompt)}`}
                  className={SECONDARY_BTN}
                >
                  Coba
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* 5. Compact Export Summary */}
        <section
          aria-labelledby="export-heading"
          className="rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
        >
          <h2 id="export-heading" className="text-sm font-bold text-[var(--text-primary)]">
            Format Unduhan Tersedia
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {EXPORT_ITEMS.map((item) => (
              <div key={item.label}>
                <dt className="text-xs font-semibold text-[var(--text-secondary)]">
                  {item.label}
                </dt>
                <dd className="mt-0.5 text-sm font-medium text-[var(--text-primary)]">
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
