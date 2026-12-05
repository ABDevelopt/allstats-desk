import { isSafeBpsHttpsUrl } from "@/lib/security/client-url";
import { FALLBACK_DOMAINS } from "./domain-resolver";

const DEFAULT_BPS_BASE = "https://www.bps.go.id";

const GENERIC_EXACT_PATHS = new Set([
  "",
  "/",
  "/id",
  "/en",
  "/id/statistics-table",
  "/en/statistics-table",
  "/id/publication",
  "/en/publication",
  "/id/pressrelease",
  "/en/pressrelease",
  "/id/query-builder",
  "/en/query-builder",
]);

/**
 * Resolves the official portal origin (`https://...bps.go.id`) for a 4-digit domain code.
 */
export function resolveBpsDomainBase(domainId?: string, explicitDomainUrl?: string): string {
  const candidate = (explicitDomainUrl ?? "").trim();
  if (candidate) {
    const upgraded = /^http:\/\//i.test(candidate)
      ? candidate.replace(/^http:\/\//i, "https://")
      : candidate;
    if (isSafeBpsHttpsUrl(upgraded)) {
      return new URL(upgraded).origin;
    }
  }

  const rawId = (domainId ?? "").trim();
  if (!rawId || rawId.toLowerCase() === "all") {
    return DEFAULT_BPS_BASE;
  }
  const cleanId = rawId.padStart(4, "0");
  const matched = FALLBACK_DOMAINS.find((d) => d.domain_id === cleanId);
  if (matched?.domain_url) {
    return matched.domain_url.replace(/\/+$/, "");
  }
  return DEFAULT_BPS_BASE;
}

/**
 * Converts a BPS title into the lowercase ASCII hyphenated slug used on `bps.go.id`.
 */
export function slugifyBpsTitle(title: string): string {
  const strippedHtml = title.replace(/<[^>]+>/g, " ");
  return strippedHtml
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function tryDecodeTableHash(rawId: string): { tablesource: "1" | "2" | "3" } | null {
  const clean = rawId.trim();
  if (!clean || !/^[A-Za-z0-9+/=]+$/.test(clean) || clean.length % 4 !== 0) {
    return null;
  }
  try {
    const decoded = Buffer.from(clean, "base64").toString("utf8");
    const match = decoded.match(/^.+#([123])$/);
    if (match) {
      return { tablesource: match[1] as "1" | "2" | "3" };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Encodes a BPS table/variable ID and `tablesource` (`1` static, `2` dynamic, `3` yearbook)
 * into the base64 segment used by `/id/statistics-table/{tablesource}/{hash}/{slug}.html`.
 */
export interface ParsedBpsTableUrl {
  id: string;
  tablesource: "1" | "2" | "3";
  domain: string;
}

/**
 * Parses a canonical BPS statistics-table URL (`/id/statistics-table/{1|2|3}/{base64}/...`)
 * back into its `{ id, tablesource, domain }` so discovered links can be hydrated into real tables.
 */
export function parseBpsTableUrl(rawUrl: string | undefined | null): ParsedBpsTableUrl | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== "bps.go.id" && !host.endsWith(".bps.go.id")) return null;

    const match = /^\/(?:id|en)\/statistics-table\/([123])\/([^/]+)\//i.exec(parsed.pathname);
    if (!match) return null;

    const pathSource = match[1] as "1" | "2" | "3";
    const encodedHash = decodeURIComponent(match[2]);
    const padded = encodedHash + "=".repeat((4 - (encodedHash.length % 4)) % 4);
    const decoded = Buffer.from(padded, "base64").toString("utf8");
    const hashMatch = /^([^#]+)#([123])(?:#(\d{4}))?$/.exec(decoded);
    const id = (hashMatch ? hashMatch[1] : encodedHash).trim();
    const tablesource = (hashMatch ? hashMatch[2] : pathSource) as "1" | "2" | "3";
    const hashDomain = hashMatch?.[3];
    if (!id) return null;

    let domain = "0000";
    if (host !== "www.bps.go.id" && host !== "bps.go.id") {
      const matchedDomain = FALLBACK_DOMAINS.find((d) => {
        try {
          return new URL(d.domain_url).hostname.toLowerCase() === host;
        } catch {
          return false;
        }
      });
      if (matchedDomain?.domain_id) {
        domain = matchedDomain.domain_id;
      } else if (hashDomain) {
        domain = hashDomain;
      } else {
        // Never silently map an unknown regional subdomain (e.g. slemankab.bps.go.id)
        // to national "0000", because numeric var_id/table_id collides across domains!
        return null;
      }
    }

    return { id, tablesource, domain };
  } catch {
    return null;
  }
}

export function encodeBpsTableHash(
  id: string | number,
  tablesource: "1" | "2" | "3" = "1"
): { encoded: string; tablesource: "1" | "2" | "3" } {
  const raw = String(id).trim();
  const decoded = tryDecodeTableHash(raw);
  if (decoded) {
    return { encoded: raw, tablesource: decoded.tablesource };
  }
  return {
    encoded: Buffer.from(`${raw}#${tablesource}`, "utf8").toString("base64"),
    tablesource,
  };
}

/**
 * Builds the canonical `bps.go.id` HTML page URL for static (`1`), dynamic (`2`),
 * or yearbook (`3`) statistical tables. Returns `undefined` when inputs are insufficient.
 */
export function buildBpsTableUrl(options: {
  id?: string | number;
  hashId?: string;
  title?: string;
  tablesource?: "1" | "2" | "3";
  domain?: string;
  domainUrl?: string;
}): string | undefined {
  const slug = slugifyBpsTitle(options.title ?? "");
  const sourceToken = (options.hashId ?? "").trim() || (options.id !== undefined ? String(options.id).trim() : "");
  if (!slug || !sourceToken) {
    return undefined;
  }

  const { encoded, tablesource } = encodeBpsTableHash(
    sourceToken,
    options.tablesource ?? "1"
  );
  const base = resolveBpsDomainBase(options.domain, options.domainUrl);
  return `${base}/id/statistics-table/${tablesource}/${encoded}/${slug}.html`;
}

/**
 * Builds the canonical `bps.go.id` HTML page URL for a publication or BRS press release:
 * `https://{host}/id/{kind}/{YYYY}/{MM}/{DD}/{id}/{slug}.html`.
 */
export function buildBpsArticleUrl(
  kind: "publication" | "pressrelease",
  options: {
    id?: string | number;
    title?: string;
    releaseDate?: string;
    domain?: string;
    domainUrl?: string;
  }
): string | undefined {
  const rawId = options.id !== undefined ? String(options.id).trim() : "";
  const slug = slugifyBpsTitle(options.title ?? "");
  const dateMatch = (options.releaseDate ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (!rawId || !slug || !dateMatch) {
    return undefined;
  }

  const [, year, month, day] = dateMatch;
  const base = resolveBpsDomainBase(options.domain, options.domainUrl);
  return `${base}/id/${kind}/${year}/${month}/${day}/${encodeURIComponent(rawId)}/${slug}.html`;
}

/**
 * Returns true if the URL is invalid, non-HTTPS/non-BPS, or points only to a generic
 * BPS homepage or section index rather than a specific content article, table page,
 * or downloadable document.
 */
export function isGenericBpsUrl(url?: string): boolean {
  const raw = (url ?? "").trim();
  if (!raw || !isSafeBpsHttpsUrl(raw)) return true;

  try {
    const parsed = new URL(raw);
    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    if (GENERIC_EXACT_PATHS.has(normalizedPath)) {
      return true;
    }
    if (normalizedPath === "/id/statistics-table" && parsed.searchParams.has("keyword")) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Returns `url` only when it is a safe HTTPS BPS URL pointing to a concrete content page
 * or file; otherwise `undefined`.
 */
export function pickSpecificBpsUrl(url?: string): string | undefined {
  const trimmed = (url ?? "").trim();
  if (!trimmed || !isSafeBpsHttpsUrl(trimmed) || isGenericBpsUrl(trimmed)) {
    return undefined;
  }
  return trimmed;
}
