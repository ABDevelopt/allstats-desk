import type { SVGProps } from "react";

/**
 * Vector prism brand mark derived directly from the AllStats Search logo
 * (slanted isometric parallelograms in BPS Blue #0093DD, Green #68B92E, Orange #EC8A1C).
 */
export function AllstatsMark({
  className = "h-8 w-auto",
  ...props
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 68 58"
      fill="none"
      className={className}
      {...props}
    >
      <path d="M2 14L15 5V29L2 38V14Z" fill="#0093DD" />
      <path d="M19 5L32 14V40L19 31V5Z" fill="#0093DD" />
      <path d="M19 35L32 44V55L19 46V35Z" fill="#68B92E" />
      <path d="M36 24L49 15V46L36 55V24Z" fill="#EC8A1C" />
      <path d="M53 15L66 24V37L53 28V15Z" fill="#EC8A1C" />
    </svg>
  );
}

/**
 * Symmetrically centered upward-arrow Send icon for balanced alignment inside
 * circular and rounded composer submit buttons (ChatGPT / Grok / Gemini ergonomics).
 */
export function AllstatsSendIcon({
  className = "h-5 w-5",
  ...props
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 20 20"
      fill="none"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <path
        d="M10 15.5V4.5M5.25 9.25L10 4.5L14.75 9.25"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Custom sharp-angled BPS geometric icon for `/table` (Tabel Statis). */
export function ModeTableIcon({ className = "h-4 w-4", ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="2" y="2.5" width="14" height="3.5" rx="1" fill="currentColor" opacity="0.95" />
      <rect x="2" y="7.5" width="6" height="3.2" rx="0.75" fill="currentColor" opacity="0.5" />
      <rect x="9.5" y="7.5" width="6.5" height="3.2" rx="0.75" fill="currentColor" opacity="0.8" />
      <rect x="2" y="12.2" width="6" height="3.2" rx="0.75" fill="currentColor" opacity="0.5" />
      <rect x="9.5" y="12.2" width="6.5" height="3.2" rx="0.75" fill="currentColor" opacity="0.8" />
    </svg>
  );
}

/** Custom sharp-angled BPS geometric icon for `/dinamis` (Tabel Dinamis & Grafik). */
export function ModeDynamicIcon({ className = "h-4 w-4", ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true" {...props}>
      <path d="M2.5 11.5L6 9.2V15.5H2.5V11.5Z" fill="currentColor" opacity="0.55" />
      <path d="M7.3 7.8L10.8 5.5V15.5H7.3V7.8Z" fill="currentColor" opacity="0.8" />
      <path d="M12.1 4.2L15.6 2V15.5H12.1V4.2Z" fill="currentColor" />
    </svg>
  );
}

/** Custom sharp-angled BPS geometric icon for `/infographic` (Infografis). */
export function ModeInfographicIcon({ className = "h-4 w-4", ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="2" y="2" width="14" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M4.5 12.8L7.5 9.2L10 11.2L13.5 6.8V13.5H4.5V12.8Z" fill="currentColor" opacity="0.85" />
      <rect x="5" y="5" width="2.4" height="2.4" rx="0.6" fill="currentColor" />
    </svg>
  );
}

/** Custom sharp-angled BPS geometric icon for `/pdf` (Ekstrak Publikasi PDF). */
export function ModePdfIcon({ className = "h-4 w-4", ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true" {...props}>
      <path
        d="M4 2.2H11L14.5 5.7V15.8H4V2.2Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M10.5 2.4V6H14.2" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="6.2" y="8.6" width="5.6" height="1.5" rx="0.5" fill="currentColor" />
      <rect x="6.2" y="11.4" width="4" height="1.5" rx="0.5" fill="currentColor" opacity="0.7" />
    </svg>
  );
}

/** Custom sharp-angled BPS geometric icon for `/brs` (Berita Resmi Statistik). */
export function ModeBrsIcon({ className = "h-4 w-4", ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="2.2" y="2.8" width="13.6" height="12.4" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <rect x="4.6" y="5.4" width="4.4" height="4.4" rx="0.8" fill="currentColor" opacity="0.9" />
      <rect x="10.4" y="5.6" width="3.2" height="1.4" rx="0.5" fill="currentColor" />
      <rect x="10.4" y="8.2" width="3.2" height="1.4" rx="0.5" fill="currentColor" opacity="0.7" />
      <rect x="4.6" y="11.4" width="9" height="1.5" rx="0.5" fill="currentColor" opacity="0.75" />
    </svg>
  );
}

export function ModeCompareIcon({ className = "h-4 w-4", ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true" {...props}>
      <rect x="2.2" y="4" width="5.2" height="10.5" rx="1" fill="currentColor" opacity="0.65" />
      <rect x="10.6" y="2.5" width="5.2" height="12" rx="1" fill="currentColor" />
      <path d="M8.9 2.5V15.5" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" opacity="0.6" />
    </svg>
  );
}

export function LandingModeIcon({
  command,
  className = "h-4 w-4 shrink-0",
}: {
  command: string;
  className?: string;
}) {
  switch (command) {
    case "/table":
      return <ModeTableIcon className={className} />;
    case "/dinamis":
      return <ModeDynamicIcon className={className} />;
    case "/infographic":
      return <ModeInfographicIcon className={className} />;
    case "/pdf":
      return <ModePdfIcon className={className} />;
    case "/brs":
      return <ModeBrsIcon className={className} />;
    case "/banding":
      return <ModeCompareIcon className={className} />;
    default:
      return <ModeTableIcon className={className} />;
  }
}
