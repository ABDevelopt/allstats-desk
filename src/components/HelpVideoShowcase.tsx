"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Film, Play, RotateCw } from "lucide-react";
import { markInternalQueryNavigation } from "@/lib/security/client-url";
import {
  BTN_NEUTRAL,
  BTN_PRIMARY,
  CHIP,
  CHIP_OFF,
  CHIP_ON,
  FOCUS,
  PANEL,
} from "@/lib/ui/styles";

export type HelpDemoId =
  | "demo-tabel-dinamis"
  | "demo-pdf-publikasi"
  | "demo-slash-infografis";

export interface HelpDemoChapter {
  timeSec: number;
  timestamp: string;
  label: string;
}

export interface HelpDemoScenario {
  id: HelpDemoId;
  tabLabel: string;
  title: string;
  summary: string;
  videoSrc: string;
  posterSrc: string;
  tryQuery: string;
  chapters: HelpDemoChapter[];
}

export const HELP_DEMO_SCENARIOS: HelpDemoScenario[] = [
  {
    id: "demo-tabel-dinamis",
    tabLabel: "Tabel Dinamis",
    title: "Tabel Dinamis & Grafik Tren",
    summary: "Filter wilayah, putar tabel, lalu unduh grafik PNG/SVG.",
    videoSrc: "/demos/demo-tabel-dinamis.webm",
    posterSrc: "/demos/demo-tabel-dinamis.png",
    tryQuery: "/dinamis Jumlah penduduk miskin menurut provinsi terbaru",
    chapters: [
      { timeSec: 0, timestamp: "00:00", label: "Kirim pertanyaan" },
      { timeSec: 6, timestamp: "00:06", label: "Filter & putar tabel" },
      { timeSec: 11, timestamp: "00:11", label: "Grafik & unduh" },
    ],
  },
  {
    id: "demo-pdf-publikasi",
    tabLabel: "Baca PDF",
    title: "Baca PDF Publikasi",
    summary: "Buka pratinjau PDF publikasi dan cari teks di dalamnya.",
    videoSrc: "/demos/demo-pdf-publikasi.webm",
    posterSrc: "/demos/demo-pdf-publikasi.png",
    tryQuery: "Publikasi Statistik Indonesia terbaru",
    chapters: [
      { timeSec: 0, timestamp: "00:00", label: "Cari publikasi" },
      { timeSec: 6, timestamp: "00:06", label: "Buka Baca PDF" },
      { timeSec: 11, timestamp: "00:11", label: "Mode Baca Teks" },
    ],
  },
  {
    id: "demo-slash-infografis",
    tabLabel: "Perintah / & Infografis",
    title: "Perintah Cepat / & Infografis",
    summary: "Ketik / untuk pilih mode pencarian, lihat infografis, dan unduh sitasi.",
    videoSrc: "/demos/demo-slash-infografis.webm",
    posterSrc: "/demos/demo-slash-infografis.png",
    tryQuery: "/infographic kemiskinan Indonesia terbaru",
    chapters: [
      { timeSec: 0, timestamp: "00:00", label: "Pilih /infographic" },
      { timeSec: 5, timestamp: "00:05", label: "Lihat hasil" },
      { timeSec: 10, timestamp: "00:10", label: "Sitasi & pratinjau" },
    ],
  },
];

export interface HelpVideoShowcaseProps {
  initialScenarioId?: HelpDemoId;
  className?: string;
}

export function HelpVideoShowcase({
  initialScenarioId = "demo-tabel-dinamis",
  className = "",
}: HelpVideoShowcaseProps) {
  const [activeId, setActiveId] = useState<HelpDemoId>(initialScenarioId);
  const [failedVideos, setFailedVideos] = useState<Record<string, boolean>>({});
  const [activeChapterIdx, setActiveChapterIdx] = useState<number>(0);
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  const activeScenario = useMemo(
    () =>
      HELP_DEMO_SCENARIOS.find((item) => item.id === activeId) ??
      HELP_DEMO_SCENARIOS[0],
    [activeId]
  );

  const hasVideoError = Boolean(failedVideos[activeScenario.id]);

  const handleSelectScenario = (id: HelpDemoId) => {
    setActiveId(id);
    setActiveChapterIdx(0);
  };

  const handleSeekChapter = (seconds: number, idx: number) => {
    setActiveChapterIdx(idx);
    const video = videoRef.current;
    if (!video || hasVideoError) return;
    try {
      video.currentTime = seconds;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          // Ignore browser autoplay interruption
        });
      }
    } catch {
      // Ignore seek error before metadata loads
    }
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const current = video.currentTime;
    let nextIdx = 0;
    for (let i = 0; i < activeScenario.chapters.length; i += 1) {
      if (current + 0.35 >= activeScenario.chapters[i].timeSec) {
        nextIdx = i;
      }
    }
    if (nextIdx !== activeChapterIdx) {
      setActiveChapterIdx(nextIdx);
    }
  };

  const handleRetryVideo = () => {
    setFailedVideos((prev) => ({ ...prev, [activeScenario.id]: false }));
    setRetryNonce((prev) => prev + 1);
  };

  return (
    <section
      aria-labelledby="video-guide-heading"
      className={`${PANEL} min-w-0 overflow-hidden p-4 shadow-[var(--surface-shadow)] sm:p-6 ${className}`.trim()}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2
            id="video-guide-heading"
            className="text-base font-bold text-[var(--text-primary)] sm:text-lg"
          >
            Video Demonstrasi
          </h2>
          <Link
            href={`/?q=${encodeURIComponent(activeScenario.tryQuery)}`}
            onClick={() => markInternalQueryNavigation(activeScenario.tryQuery)}
            className={`${BTN_PRIMARY} w-full shrink-0 sm:w-auto`}
          >
            Coba Alur Ini
          </Link>
        </div>

        {/* Scenario Switcher Tabs */}
        <div
          role="tablist"
          aria-label="Pilih video panduan"
          className="no-scrollbar flex min-w-0 touch-pan-x flex-nowrap gap-2 overflow-x-auto overscroll-x-contain pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0"
        >
          {HELP_DEMO_SCENARIOS.map((scenario) => {
            const isSelected = scenario.id === activeScenario.id;
            return (
              <button
                key={scenario.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectScenario(scenario.id)}
                className={`${CHIP} font-semibold ${isSelected ? `${CHIP_ON} shadow-sm` : CHIP_OFF}`}
              >
                <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{scenario.tabLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Video Player Frame */}
        <div className="overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-neutral-950">
          {hasVideoError ? (
            <div
              role="status"
              className="flex min-h-[240px] w-full flex-col items-center justify-center gap-3 bg-[var(--bg-elevated)] px-4 py-6 text-center sm:aspect-video sm:px-6 sm:py-8"
            >
              <Film
                className="h-8 w-8 text-[#003c80] dark:text-sky-300"
                aria-hidden="true"
              />
              <div className="max-w-md space-y-1">
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  Video demonstrasi belum tersedia
                </p>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Berkas rekaman untuk skenario ini gagal dimuat atau belum
                  direkam. Anda tetap dapat mencoba alur ini langsung di halaman
                  utama.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleRetryVideo}
                  className={BTN_NEUTRAL}
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Muat Ulang</span>
                </button>
                <Link
                  href={`/?q=${encodeURIComponent(activeScenario.tryQuery)}`}
                  onClick={() => markInternalQueryNavigation(activeScenario.tryQuery)}
                  className={BTN_PRIMARY}
                >
                  Coba Alur Ini
                </Link>
              </div>
            </div>
          ) : (
            <video
              key={`${activeScenario.id}-${retryNonce}`}
              ref={videoRef}
              src={activeScenario.videoSrc}
              poster={activeScenario.posterSrc}
              controls
              preload="metadata"
              playsInline
              onTimeUpdate={handleTimeUpdate}
              onError={() =>
                setFailedVideos((prev) => ({
                  ...prev,
                  [activeScenario.id]: true,
                }))
              }
              aria-label={activeScenario.title}
              className="aspect-video w-full rounded-[12px] bg-neutral-950 object-contain"
            />
          )}
        </div>

        {/* Scenario Description + Clickable Chapter Timestamps */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 space-y-1.5 lg:col-span-5">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {activeScenario.title}
            </h3>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {activeScenario.summary}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap lg:col-span-7 lg:justify-end">
            {activeScenario.chapters.map((chapter, idx) => {
              const isCurrent = idx === activeChapterIdx;
              return (
                <button
                  key={`${activeScenario.id}-${chapter.timeSec}`}
                  type="button"
                  onClick={() => handleSeekChapter(chapter.timeSec, idx)}
                  disabled={hasVideoError}
                  className={`inline-flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-[10px] px-3.5 py-2 text-left text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto ${FOCUS} ${
                    isCurrent
                      ? "bg-[#003c80]/12 text-[#003c80] ring-1 ring-[#003c80]/30 dark:bg-[#0093dd]/20 dark:text-sky-200 dark:ring-[#0093dd]/40"
                      : "bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-app)]"
                  }`}
                >
                  <span className="rounded-[6px] bg-[var(--bg-surface)] px-2 py-0.5 text-[12px] font-semibold tabular-nums text-[#003c80] dark:text-sky-300">
                    {chapter.timestamp}
                  </span>
                  <span>{chapter.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
