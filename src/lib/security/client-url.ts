/**
 * Pure browser-safe BPS URL validation and sanitization helpers.
 * Zero Node.js imports so this module can be imported safely in both
 * Client Components and Server Components / Route Handlers.
 */

const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;

/**
 * Validates that a URL is an HTTPS URL pointing strictly to `bps.go.id` or a
 * subdomain (`*.bps.go.id`), with no embedded credentials and no non-standard port.
 */
export function isSafeBpsHttpsUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  if (parsed.port !== "" && parsed.port !== "443") return false;

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname.startsWith(".") || hostname.includes("..")) {
    return false;
  }

  return hostname === "bps.go.id" || hostname.endsWith(".bps.go.id");
}

/**
 * Returns a trimmed HTTPS BPS URL if valid, or `undefined` otherwise.
 */
export function sanitizeBpsHref(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return isSafeBpsHttpsUrl(trimmed) ? trimmed : undefined;
}

/**
 * Validates image URLs for client rendering: allows same-origin relative paths
 * starting with a single `/` (excluding protocol-relative `//` or `/\`) or
 * safe HTTPS `*.bps.go.id` URLs.
 */
export function isSafeClientImageUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) return false;

  if (
    trimmed.startsWith("/") &&
    !trimmed.startsWith("//") &&
    !trimmed.startsWith("/\\")
  ) {
    return true;
  }

  return isSafeBpsHttpsUrl(trimmed);
}

/**
 * Returns a trimmed safe client image URL (relative `/` or HTTPS `*.bps.go.id`),
 * or `undefined` otherwise.
 */
export function sanitizeClientImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return isSafeClientImageUrl(trimmed) ? trimmed : undefined;
}

const INTERNAL_QUERY_STORAGE_KEY = "allstats-internal-query";
const INTERNAL_QUERY_TTL_MS = 60_000;

/**
 * Marks an internal navigation to `/?q=...` (e.g. from `/help` "Coba" buttons)
 * in `sessionStorage` so the home page knows it is safe to auto-submit.
 */
export function markInternalQueryNavigation(query: string): void {
  if (typeof window === "undefined") return;
  const trimmed = query.trim();
  if (!trimmed) return;
  try {
    window.sessionStorage.setItem(
      INTERNAL_QUERY_STORAGE_KEY,
      JSON.stringify({ q: trimmed, ts: Date.now() }),
    );
  } catch {
    // Ignore sessionStorage errors in restricted browsing modes
  }
}

/**
 * Consumes a short-lived internal query marker for `/?q=...`.
 * Returns `true` only when a matching, non-expired marker exists.
 */
export function consumeInternalQueryNavigation(query: string): boolean {
  if (typeof window === "undefined") return false;
  const trimmed = query.trim();
  if (!trimmed) return false;
  try {
    const raw = window.sessionStorage.getItem(INTERNAL_QUERY_STORAGE_KEY);
    if (!raw) return false;
    window.sessionStorage.removeItem(INTERNAL_QUERY_STORAGE_KEY);
    const parsed = JSON.parse(raw) as { q?: unknown; ts?: unknown };
    if (
      typeof parsed?.q !== "string" ||
      typeof parsed?.ts !== "number" ||
      !Number.isFinite(parsed.ts)
    ) {
      return false;
    }
    const age = Date.now() - parsed.ts;
    return parsed.q === trimmed && age >= 0 && age <= INTERNAL_QUERY_TTL_MS;
  } catch {
    try {
      window.sessionStorage.removeItem(INTERNAL_QUERY_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    return false;
  }
}

const TRUSTED_PORTAL_ORIGINS = new Set([
  "https://bpsppu.com",
  "https://www.bpsppu.com",
]);

/**
 * Checks whether an external `/?q=...` handoff originated from a trusted portal origin
 * (`https://bpsppu.com` or `https://www.bpsppu.com`, plus localhost in development).
 */
export function isTrustedExternalQueryReferrer(referrer?: string): boolean {
  const raw =
    referrer !== undefined
      ? referrer
      : typeof document !== "undefined"
        ? document.referrer
        : "";
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.username !== "" || parsed.password !== "") return false;

  if (TRUSTED_PORTAL_ORIGINS.has(parsed.origin.toLowerCase())) {
    return true;
  }

  if (
    process.env.NODE_ENV === "development" &&
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }

  return false;
}
