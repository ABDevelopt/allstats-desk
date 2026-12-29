/**
 * Sumber tunggal gaya antarmuka Allstats Desk (selaras dengan landing page).
 *
 * Aturan pakai:
 * 1. Halaman atau komponen baru wajib mengimpor token dari berkas ini, bukan menulis ulang
 *    kelas Tailwind untuk tombol, kartu, input, chip, atau bilah atas.
 * 2. Warna, radius, dan ukuran sentuh didefinisikan di sini (dan variabel tema di globals.css).
 *    Jangan menulis kode warna heksadesimal baru di komponen; tambahkan token di sini.
 * 3. Bilah atas memakai komponen `AppHeader`, bukan elemen `<header>` buatan sendiri.
 * Pengecekan otomatis: src/lib/ui/__tests__/style-consistency.test.ts.
 *
 * Tailwind v4 memindai string di berkas ini, jadi kelas di bawah tetap ikut dibangun.
 */

/** Warna institusi BPS. Nilai sama dengan variabel di globals.css (--bps-*). */
export const BPS_COLOR = {
  navy: "#002b6a",
  primary: "#003c80",
  interactive: "#00669e",
  sky: "#0093dd",
  orange: "#e27303",
  orangeInk: "#9e4700",
  green: "#5dab2c",
  greenInk: "#27630a",
} as const;

/**
 * Radius selaras landing page: kontrol 10px, panel 16px, baris 10px, tag 6px.
 */
export const RADIUS = {
  control: "rounded-[10px]",
  panel: "rounded-[16px]",
  row: "rounded-[10px]",
  tag: "rounded-[6px]",
} as const;

/** Cincin fokus keyboard yang sama di seluruh aplikasi (R-32). */
export const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-surface)] dark:focus-visible:ring-sky-400";

/** Cincin fokus untuk elemen bilah atas. */
export const FOCUS_ON_NAVY =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0093dd]";

/* ---------- Permukaan (Quiet Matte selaras landing page) ---------- */

/** Kartu/panel utama: tenang, batas lembut, tanpa bayangan berlebih. */
export const PANEL =
  "rounded-[16px] border border-neutral-200/80 bg-[var(--bg-surface)] dark:border-neutral-700/75";

/** Kartu/panel utama tanpa bingkai (dipisahkan oleh kontras permukaan). */
export const PANEL_BORDERLESS =
  "rounded-[16px] bg-[var(--bg-surface)]";

/** Daftar berpembatas di dalam satu panel (contoh: halaman Panduan). */
export const PANEL_LIST =
  "divide-y divide-neutral-200/70 rounded-[16px] border border-neutral-200/80 bg-[var(--bg-surface)] dark:divide-neutral-700/75 dark:border-neutral-700/75";

/** Elemen melayang (menu, popover). */
export const FLOATING =
  "rounded-[14px] border border-neutral-200/90 bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_8px_28px_rgba(0,0,0,0.08)] dark:border-neutral-700/75 dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)]";

/** Elemen melayang tanpa bingkai (menu, popover). */
export const FLOATING_BORDERLESS =
  "rounded-[14px] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_8px_28px_rgba(0,0,0,0.08)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)]";

/** Kotak catatan/pembeda tenang selaras permukaan quiet matte landing page. */
export const CALLOUT =
  "rounded-[12px] border border-neutral-200/80 border-l-[3px] border-l-neutral-400 bg-[var(--bg-app)] px-4 py-3.5 text-xs leading-relaxed text-[var(--text-secondary)] dark:border-neutral-700/75 dark:border-l-neutral-500 sm:text-sm";

/** Kotak catatan tanpa bingkai, mengandalkan perbedaan latar permukaan. */
export const CALLOUT_BORDERLESS =
  "rounded-[12px] bg-[var(--bg-app)] px-4 py-3.5 text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm";

/* ---------- Kontrol ---------- */

export const INPUT =
  "min-h-[46px] w-full rounded-[12px] border border-neutral-200/90 bg-[var(--bg-app)] px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/80 transition focus:border-neutral-400 dark:border-neutral-700/80 dark:focus:border-neutral-500 " +
  FOCUS;

/** Input tanpa bingkai dengan umpan balik permukaan lembut saat aktif. */
export const INPUT_BORDERLESS =
  "min-h-[46px] w-full rounded-[12px] bg-[var(--bg-app)] px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/80 transition focus:bg-[var(--bg-elevated)]/70 " +
  FOCUS;

export const FIELD_LABEL = "mb-1.5 block text-xs font-medium text-[var(--text-secondary)]";

export const BTN_PRIMARY =
  "inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[#003c80] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#002b6a] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none dark:bg-[#00669e] dark:hover:bg-[#0077b6] " +
  FOCUS;

export const BTN_NEUTRAL =
  "inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-neutral-200/80 bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition hover:border-neutral-300 hover:bg-[var(--bg-elevated)]/60 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none dark:border-neutral-700/75 dark:hover:border-neutral-600 " +
  FOCUS;

/** Tombol netral tanpa bingkai untuk halaman bergaya permukaan datar. */
export const BTN_NEUTRAL_BORDERLESS =
  "inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition hover:bg-neutral-200/80 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none dark:hover:bg-neutral-700/70 " +
  FOCUS;

/** Chip/tab pilihan lembut tanpa bingkai tebal (selaras mode chip landing page). */
export const CHIP =
  "inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3.5 text-xs font-medium transition motion-reduce:transition-none " +
  FOCUS;
export const CHIP_ON = "bg-[#003c80] text-white dark:bg-[#00669e]";
export const CHIP_OFF =
  "bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-neutral-200/80 dark:hover:bg-neutral-700/70";

/** Baris daftar yang bisa dipilih. */
export const LIST_ROW =
  "flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-[10px] bg-[var(--bg-app)] px-4 py-2.5 text-left text-sm transition hover:bg-[var(--bg-elevated)] motion-reduce:transition-none " +
  FOCUS;

/* ---------- Bilah atas (Minimalis ala Antigravity) ---------- */

export const HEADER_BAR =
  "sticky top-0 z-40 border-0 bg-[var(--bg-app)]/82 pt-[env(safe-area-inset-top)] text-[var(--text-primary)] backdrop-blur-xl transition-colors duration-200";
export const HEADER_INNER_BASE =
  "mx-auto flex h-[56px] items-center justify-between gap-2 px-3.5 sm:gap-4 sm:px-6 lg:px-8";
export const HEADER_BTN =
  "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)]/80 hover:text-[var(--text-primary)] motion-reduce:transition-none sm:px-3 " +
  FOCUS;

/* ---------- Tata letak halaman ---------- */

export const PAGE_BG =
  "flex min-h-screen flex-col bg-[var(--bg-app)] font-sans text-[var(--text-primary)]";
export const PAGE_WIDTH = {
  narrow: "max-w-4xl",
  wide: "max-w-[1280px]",
  full: "max-w-[1600px]",
} as const;
export const PAGE_MAIN_PADDING =
  "px-4 pt-8 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-10 sm:pb-16 lg:px-12";

/* ---------- Tipografi (Inter, selaras landing page) ---------- */

export const TEXT = {
  h1: "text-balance text-[1.45rem] font-semibold leading-tight tracking-tight text-[var(--text-primary)] sm:text-[2rem] sm:leading-[1.2]",
  h2: "text-base font-semibold tracking-tight text-[var(--text-primary)] sm:text-lg",
  h3: "text-xs font-medium text-[var(--text-secondary)]",
  body: "text-sm leading-relaxed text-[var(--text-primary)]",
  muted: "text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm",
  meta: "text-xs text-[var(--text-secondary)]",
  code: "font-sans text-xs font-semibold tabular-nums",
} as const;

/* ---------- Elemen Antigravity (Hairline Artifacts, Rail & Kbd) ---------- */

/** Kartu artefak ramping berbingkai hairline di dalam alur percakapan. */
export const ARTIFACT_CARD =
  "flex w-full cursor-pointer items-center justify-between gap-3 rounded-[12px] border border-neutral-200/90 bg-[var(--bg-app)]/70 px-3.5 py-3 text-left transition hover:border-neutral-300 hover:bg-[var(--bg-surface)] active:scale-[0.99] motion-reduce:transition-none dark:border-neutral-700/75 dark:hover:border-neutral-600 " +
  FOCUS;

/** Kontainer rel proses penelusuran agen yang seragam saat aktif maupun terlipat. */
export const THOUGHT_RAIL =
  "rounded-[12px] border border-neutral-200/80 bg-[var(--bg-app)]/65 dark:border-neutral-700/75";

/** Lencana tombol pintasan keyboard (Cmd/Ctrl+K, Esc, dll.). */
export const KBD_HINT =
  "inline-flex shrink-0 items-center justify-center rounded-[6px] border border-neutral-200/90 bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)] dark:border-neutral-700/80";
