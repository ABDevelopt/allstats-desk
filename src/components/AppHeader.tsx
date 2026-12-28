import { ViewTransition, type ReactNode } from "react";
import Link from "next/link";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  FOCUS,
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
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <a
              href="https://bpsppu.com"
              className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-[8px] px-1 text-left transition hover:opacity-80 motion-reduce:transition-none ${FOCUS}`}
            >
              <img
                src="/assets/logo-bps-black.png"
                alt="Logo BPS"
                width={661}
                height={512}
                className="h-6 w-auto shrink-0 dark:hidden"
              />
              <img
                src="/assets/logo-bps-white.png"
                alt="Logo BPS"
                width={661}
                height={512}
                className="hidden h-6 w-auto shrink-0 dark:block"
              />
              <span className="text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)] sm:text-sm">
                BPS PPU
              </span>
            </a>
            <span className="select-none text-xs text-[var(--text-secondary)]/70" aria-hidden="true">
              /
            </span>
            <Link
              href="/"
              transitionTypes={homeTransitionTypes}
              className={`flex min-h-[44px] min-w-0 items-center gap-2 rounded-[8px] px-1 text-left transition hover:opacity-80 motion-reduce:transition-none ${FOCUS}`}
            >
              <span className="truncate text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)] sm:text-sm">
                Allstats Desk
              </span>
              {subtitle && (
                <span className="hidden truncate text-xs font-normal text-[var(--text-secondary)] sm:inline">
                  / {subtitle}
                </span>
              )}
            </Link>
          </div>

          <nav aria-label={navLabel} className="flex shrink-0 items-center gap-1">
            {children}
            <ThemeToggle variant="adaptive" />
          </nav>
        </div>
      </header>
    </ViewTransition>
  );
}
