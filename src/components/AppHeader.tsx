import { ViewTransition, type ReactNode } from "react";
import Link from "next/link";
import { AllstatsMark } from "@/components/AllstatsBrandIcons";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  FOCUS_ON_NAVY,
  HEADER_BAR,
  HEADER_INNER_BASE,
  PAGE_WIDTH,
} from "@/lib/ui/styles";

interface AppHeaderProps {
  /** Subjudul di bawah "Allstats Desk", contoh: "Panduan Singkat". */
  subtitle: string;
  /** Aksi halaman (tombol/tautan) di sisi kanan, sebelum tombol tema. */
  children?: ReactNode;
  /** Lebar isi header; default "full" agar posisi logo dan navigasi sejajar dengan beranda. */
  width?: keyof typeof PAGE_WIDTH;
  /** Label aksesibilitas untuk navigasi di kanan. */
  navLabel?: string;
  /** Tipe View Transition saat menavigasi kembali ke beranda lewat logo. */
  homeTransitionTypes?: string[];
}

/**
 * Bilah atas standar semua halaman Allstats Desk (selaras dengan Liquid Glass di beranda).
 * Halaman baru wajib memakai komponen ini agar logo, tinggi, font, dan tombol tema seragam.
 */
export function AppHeader({
  subtitle,
  children,
  width = "full",
  navLabel = "Navigasi halaman",
  homeTransitionTypes,
}: AppHeaderProps) {
  return (
    <ViewTransition name="allstats-header" share="vt-header" default="none">
      <header className={HEADER_BAR}>
        <div className={`${HEADER_INNER_BASE} ${PAGE_WIDTH[width]}`}>
          <Link
            href="/"
            transitionTypes={homeTransitionTypes}
            className={`flex min-h-[44px] min-w-0 items-center gap-2.5 text-left transition hover:opacity-85 motion-reduce:transition-none sm:gap-3 ${FOCUS_ON_NAVY}`}
          >
            <AllstatsMark aria-hidden="true" className="h-6 w-auto shrink-0 sm:h-8" />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-semibold tracking-tight text-[var(--text-primary)] dark:text-white">
                Allstats Desk
              </span>
              <span className="hidden truncate text-[13px] text-[var(--text-secondary)] min-[380px]:block dark:text-white/75">
                {subtitle}
              </span>
            </span>
          </Link>

          <nav aria-label={navLabel} className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {children}
            <div className="taka-liquid-glass-pill rounded-[10px]">
              <ThemeToggle variant="adaptive" />
            </div>
          </nav>
        </div>
      </header>
    </ViewTransition>
  );
}
