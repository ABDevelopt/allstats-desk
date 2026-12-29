import type { BpsDomain } from "./types";

const BPS_WEBAPI_BASE = "https://webapi.bps.go.id/v1/api";
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

/** Global cross-domain descriptor when searching across all BPS units (`all`). */
export const ALL_DOMAIN: BpsDomain = {
  domain_id: "all",
  domain_name: "Semua Domain BPS",
  domain_url: "https://www.bps.go.id",
  level: "all",
};

/**
 * Built-in fallback list of key BPS domains:
 * National (0000), all 38 Indonesian provinces, and key regencies/cities (including PPU 6409).
 */
export const FALLBACK_DOMAINS: BpsDomain[] = [
  { domain_id: "0000", domain_name: "Indonesia", domain_url: "https://www.bps.go.id", level: "national" },
  { domain_id: "1100", domain_name: "Aceh", domain_url: "https://aceh.bps.go.id", level: "province" },
  { domain_id: "1200", domain_name: "Sumatera Utara", domain_url: "https://sumut.bps.go.id", level: "province" },
  { domain_id: "1300", domain_name: "Sumatera Barat", domain_url: "https://sumbar.bps.go.id", level: "province" },
  { domain_id: "1400", domain_name: "Riau", domain_url: "https://riau.bps.go.id", level: "province" },
  { domain_id: "1500", domain_name: "Jambi", domain_url: "https://jambi.bps.go.id", level: "province" },
  { domain_id: "1600", domain_name: "Sumatera Selatan", domain_url: "https://sumsel.bps.go.id", level: "province" },
  { domain_id: "1700", domain_name: "Bengkulu", domain_url: "https://bengkulu.bps.go.id", level: "province" },
  { domain_id: "1800", domain_name: "Lampung", domain_url: "https://lampung.bps.go.id", level: "province" },
  { domain_id: "1900", domain_name: "Kepulauan Bangka Belitung", domain_url: "https://babel.bps.go.id", level: "province" },
  { domain_id: "2100", domain_name: "Kepulauan Riau", domain_url: "https://kepri.bps.go.id", level: "province" },
  { domain_id: "3100", domain_name: "DKI Jakarta", domain_url: "https://jakarta.bps.go.id", level: "province" },
  { domain_id: "3200", domain_name: "Jawa Barat", domain_url: "https://jabar.bps.go.id", level: "province" },
  { domain_id: "3300", domain_name: "Jawa Tengah", domain_url: "https://jateng.bps.go.id", level: "province" },
  { domain_id: "3400", domain_name: "DI Yogyakarta", domain_url: "https://yogyakarta.bps.go.id", level: "province" },
  { domain_id: "3500", domain_name: "Jawa Timur", domain_url: "https://jatim.bps.go.id", level: "province" },
  { domain_id: "3600", domain_name: "Banten", domain_url: "https://banten.bps.go.id", level: "province" },
  { domain_id: "5100", domain_name: "Bali", domain_url: "https://bali.bps.go.id", level: "province" },
  { domain_id: "5200", domain_name: "Nusa Tenggara Barat", domain_url: "https://ntb.bps.go.id", level: "province" },
  { domain_id: "5300", domain_name: "Nusa Tenggara Timur", domain_url: "https://ntt.bps.go.id", level: "province" },
  { domain_id: "6100", domain_name: "Kalimantan Barat", domain_url: "https://kalbar.bps.go.id", level: "province" },
  { domain_id: "6200", domain_name: "Kalimantan Tengah", domain_url: "https://kalteng.bps.go.id", level: "province" },
  { domain_id: "6300", domain_name: "Kalimantan Selatan", domain_url: "https://kalsel.bps.go.id", level: "province" },
  { domain_id: "6400", domain_name: "Kalimantan Timur", domain_url: "https://kaltim.bps.go.id", level: "province" },
  { domain_id: "6500", domain_name: "Kalimantan Utara", domain_url: "https://kaltara.bps.go.id", level: "province" },
  { domain_id: "7100", domain_name: "Sulawesi Utara", domain_url: "https://sulut.bps.go.id", level: "province" },
  { domain_id: "7200", domain_name: "Sulawesi Tengah", domain_url: "https://sulteng.bps.go.id", level: "province" },
  { domain_id: "7300", domain_name: "Sulawesi Selatan", domain_url: "https://sulsel.bps.go.id", level: "province" },
  { domain_id: "7400", domain_name: "Sulawesi Tenggara", domain_url: "https://sultra.bps.go.id", level: "province" },
  { domain_id: "7500", domain_name: "Gorontalo", domain_url: "https://gorontalo.bps.go.id", level: "province" },
  { domain_id: "7600", domain_name: "Sulawesi Barat", domain_url: "https://sulbar.bps.go.id", level: "province" },
  { domain_id: "8100", domain_name: "Maluku", domain_url: "https://maluku.bps.go.id", level: "province" },
  { domain_id: "8200", domain_name: "Maluku Utara", domain_url: "https://malut.bps.go.id", level: "province" },
  { domain_id: "9100", domain_name: "Papua Barat", domain_url: "https://papuabarat.bps.go.id", level: "province" },
  { domain_id: "9200", domain_name: "Papua Barat Daya", domain_url: "https://papuabaratdaya.bps.go.id", level: "province" },
  { domain_id: "9400", domain_name: "Papua", domain_url: "https://papua.bps.go.id", level: "province" },
  { domain_id: "9500", domain_name: "Papua Selatan", domain_url: "https://papuaselatan.bps.go.id", level: "province" },
  { domain_id: "9600", domain_name: "Papua Tengah", domain_url: "https://papuatengah.bps.go.id", level: "province" },
  { domain_id: "9700", domain_name: "Papua Pegunungan", domain_url: "https://papuapegunungan.bps.go.id", level: "province" },
  // Kalimantan Timur regencies & cities
  { domain_id: "6401", domain_name: "Kabupaten Paser", domain_url: "https://paserkab.bps.go.id", level: "regency", province_id: "6400" },
  { domain_id: "6402", domain_name: "Kabupaten Kutai Barat", domain_url: "https://kubarkab.bps.go.id", level: "regency", province_id: "6400" },
  { domain_id: "6403", domain_name: "Kabupaten Kutai Kartanegara", domain_url: "https://kukarkab.bps.go.id", level: "regency", province_id: "6400" },
  { domain_id: "6404", domain_name: "Kabupaten Kutai Timur", domain_url: "https://kutimkab.bps.go.id", level: "regency", province_id: "6400" },
  { domain_id: "6405", domain_name: "Kabupaten Berau", domain_url: "https://beraukab.bps.go.id", level: "regency", province_id: "6400" },
  { domain_id: "6409", domain_name: "Kabupaten Penajam Paser Utara", domain_url: "https://ppukab.bps.go.id", level: "regency", province_id: "6400" },
  { domain_id: "6411", domain_name: "Kabupaten Mahakam Ulu", domain_url: "https://mahulukab.bps.go.id", level: "regency", province_id: "6400" },
  { domain_id: "6471", domain_name: "Kota Balikpapan", domain_url: "https://balikpapankota.bps.go.id", level: "regency", province_id: "6400" },
  { domain_id: "6472", domain_name: "Kota Samarinda", domain_url: "https://samarindakota.bps.go.id", level: "regency", province_id: "6400" },
  { domain_id: "6474", domain_name: "Kota Bontang", domain_url: "https://bontangkota.bps.go.id", level: "regency", province_id: "6400" },
  // Major cities outside Kaltim
  { domain_id: "1275", domain_name: "Kota Medan", domain_url: "https://medankota.bps.go.id", level: "regency", province_id: "1200" },
  { domain_id: "3273", domain_name: "Kota Bandung", domain_url: "https://bandungkota.bps.go.id", level: "regency", province_id: "3200" },
  { domain_id: "3374", domain_name: "Kota Semarang", domain_url: "https://semarangkota.bps.go.id", level: "regency", province_id: "3300" },
  { domain_id: "3578", domain_name: "Kota Surabaya", domain_url: "https://surabayakota.bps.go.id", level: "regency", province_id: "3500" },
  { domain_id: "7371", domain_name: "Kota Makassar", domain_url: "https://makassarkota.bps.go.id", level: "regency", province_id: "7300" },
];

/** Common Indonesian regional abbreviations and aliases mapped to 4-digit BPS domain IDs. */
const DOMAIN_ALIASES: Array<{ terms: string[]; domainId: string }> = [
  // Regency / city level first (higher specificity)
  { terms: ["penajam paser utara", "kabupaten penajam paser utara", "kab penajam paser utara", "ppu", "penajam"], domainId: "6409" },
  { terms: ["kutai kartanegara", "kukar"], domainId: "6403" },
  { terms: ["kutai timur", "kutim"], domainId: "6404" },
  { terms: ["kutai barat", "kubar"], domainId: "6402" },
  { terms: ["mahakam ulu", "mahulu"], domainId: "6411" },
  { terms: ["balikpapan"], domainId: "6471" },
  { terms: ["samarinda"], domainId: "6472" },
  { terms: ["bontang"], domainId: "6474" },
  { terms: ["paser"], domainId: "6401" },
  { terms: ["berau"], domainId: "6405" },
  { terms: ["kota bandung", "bandung"], domainId: "3273" },
  { terms: ["surabaya"], domainId: "3578" },
  { terms: ["medan"], domainId: "1275" },
  { terms: ["semarang"], domainId: "3374" },
  { terms: ["makassar"], domainId: "7371" },

  // Province level
  { terms: ["kalimantan timur", "kaltim"], domainId: "6400" },
  { terms: ["kalimantan selatan", "kalsel"], domainId: "6300" },
  { terms: ["kalimantan barat", "kalbar"], domainId: "6100" },
  { terms: ["kalimantan tengah", "kalteng"], domainId: "6200" },
  { terms: ["kalimantan utara", "kaltara"], domainId: "6500" },
  { terms: ["dki jakarta", "jakarta", "dki"], domainId: "3100" },
  { terms: ["jawa barat", "jabar"], domainId: "3200" },
  { terms: ["jawa tengah", "jateng"], domainId: "3300" },
  { terms: ["di yogyakarta", "yogyakarta", "yogya", "jogja", "diy"], domainId: "3400" },
  { terms: ["jawa timur", "jatim"], domainId: "3500" },
  { terms: ["banten"], domainId: "3600" },
  { terms: ["aceh", "nad"], domainId: "1100" },
  { terms: ["sumatera utara", "sumut"], domainId: "1200" },
  { terms: ["sumatera barat", "sumbar"], domainId: "1300" },
  { terms: ["riau"], domainId: "1400" },
  { terms: ["jambi"], domainId: "1500" },
  { terms: ["sumatera selatan", "sumsel"], domainId: "1600" },
  { terms: ["bengkulu"], domainId: "1700" },
  { terms: ["lampung"], domainId: "1800" },
  { terms: ["bangka belitung", "babel"], domainId: "1900" },
  { terms: ["kepulauan riau", "kepri"], domainId: "2100" },
  { terms: ["bali"], domainId: "5100" },
  { terms: ["nusa tenggara barat", "ntb"], domainId: "5200" },
  { terms: ["nusa tenggara timur", "ntt"], domainId: "5300" },
  { terms: ["sulawesi utara", "sulut"], domainId: "7100" },
  { terms: ["sulawesi tengah", "sulteng"], domainId: "7200" },
  { terms: ["sulawesi selatan", "sulsel"], domainId: "7300" },
  { terms: ["sulawesi tenggara", "sultra"], domainId: "7400" },
  { terms: ["gorontalo"], domainId: "7500" },
  { terms: ["sulawesi barat", "sulbar"], domainId: "7600" },
  { terms: ["maluku utara", "malut"], domainId: "8200" },
  { terms: ["maluku"], domainId: "8100" },
  { terms: ["papua barat daya"], domainId: "9200" },
  { terms: ["papua barat"], domainId: "9100" },
  { terms: ["papua selatan"], domainId: "9500" },
  { terms: ["papua tengah"], domainId: "9600" },
  { terms: ["papua pegunungan"], domainId: "9700" },
  { terms: ["papua"], domainId: "9400" },

  // National level
  { terms: ["indonesia", "nasional", "bps pusat", "pusat"], domainId: "0000" },

  // Explicit all-domains keywords
  { terms: ["semua domain", "seluruh domain", "all domain"], domainId: "all" },
];

interface DomainCache {
  domains: BpsDomain[];
  expiresAt: number;
}

let domainCache: DomainCache | null = null;

/** Clears the in-memory domain cache (useful for testing). */
export function clearDomainCache(): void {
  domainCache = null;
}

function classifyDomain(raw: {
  domain_id: string | number;
  domain_name: string;
  domain_url?: string;
}): BpsDomain {
  const id = String(raw.domain_id).padStart(4, "0");
  let url = (raw.domain_url || "").trim();
  if (url && !/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }
  if (!url) {
    url = id === "0000" ? "https://www.bps.go.id" : "https://www.bps.go.id";
  }

  let level: BpsDomain["level"] = "regency";
  let province_id: string | undefined;

  if (id === "0000") {
    level = "national";
  } else if (id.endsWith("00")) {
    level = "province";
  } else {
    level = "regency";
    province_id = `${id.slice(0, 2)}00`;
  }

  return {
    domain_id: id,
    domain_name: String(raw.domain_name || id).trim(),
    domain_url: url,
    level,
    ...(province_id ? { province_id } : {}),
  };
}

/**
 * Fetches all BPS domains from `/domain/type/all/key/{token}/` with 1-hour in-memory TTL caching.
 * Falls back cleanly to the built-in domain list if `BPS_API_KEY` is missing or the API is offline.
 */
export async function getAllDomains(apiKey?: string): Promise<BpsDomain[]> {
  const now = Date.now();
  if (domainCache && domainCache.expiresAt > now) {
    return domainCache.domains;
  }

  const resolvedKey = (apiKey ?? process.env.BPS_API_KEY ?? "").trim();
  if (!resolvedKey) {
    return FALLBACK_DOMAINS;
  }

  const url = `${BPS_WEBAPI_BASE}/domain/type/all/key/${encodeURIComponent(resolvedKey)}/`;
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return FALLBACK_DOMAINS;
    }

    const json = (await response.json()) as {
      status?: string;
      "data-availability"?: string;
      data?: [unknown, Array<{ domain_id: string | number; domain_name: string; domain_url?: string }>] | unknown[];
    };

    const rawList = Array.isArray(json.data) && Array.isArray(json.data[1]) ? json.data[1] : null;
    if (json.status !== "OK" || !rawList || rawList.length === 0) {
      return FALLBACK_DOMAINS;
    }

    const parsed = rawList.map(classifyDomain);
    // Ensure national 0000 is present
    if (!parsed.some((d) => d.domain_id === "0000")) {
      parsed.unshift(FALLBACK_DOMAINS[0]);
    }

    domainCache = {
      domains: parsed,
      expiresAt: now + CACHE_TTL_MS,
    };
    return parsed;
  } catch {
    return FALLBACK_DOMAINS;
  }
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripRegionPrefix(name: string): string {
  return normalizeText(name)
    .replace(/^(provinsi|prov|kabupaten|kab|kota|daerah istimewa|dki)\s+/i, "")
    .trim();
}

function containsWholePhrase(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, "i");
  return regex.test(haystack);
}

function levelWeight(level?: BpsDomain["level"]): number {
  if (level === "regency") return 3;
  if (level === "province") return 2;
  return 1;
}

function levenshteinDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = dp[j]!;
      dp[j] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j]!, dp[j - 1]!);
      prev = temp;
    }
  }
  return dp[b.length]!;
}

/**
 * Matches multi-word regional names with a minor typo in one long token
 * (e.g. "kamantan timur" -> "kalimantan timur") while requiring every other token to match.
 */
function matchMultiWordPhraseWithTypo(
  queryTokens: string[],
  phrase: string,
): string | null {
  const phraseTokens = phrase.split(" ").filter(Boolean);
  if (phraseTokens.length < 2 || queryTokens.length < phraseTokens.length) return null;
  for (let start = 0; start <= queryTokens.length - phraseTokens.length; start += 1) {
    let typoCount = 0;
    for (let offset = 0; offset < phraseTokens.length; offset += 1) {
      const qt = queryTokens[start + offset]!;
      const pt = phraseTokens[offset]!;
      if (qt === pt) continue;
      if (pt.length >= 6 && qt.length >= 5 && typoCount === 0 && levenshteinDistance(qt, pt) <= 2) {
        typoCount += 1;
        continue;
      }
      typoCount = 99;
      break;
    }
    if (typoCount === 1) {
      return queryTokens.slice(start, start + phraseTokens.length).join(" ");
    }
  }
  return null;
}

function getActiveLocalDomains(): BpsDomain[] {
  return domainCache && domainCache.expiresAt > Date.now()
    ? domainCache.domains
    : FALLBACK_DOMAINS;
}

/**
 * Synchronous, zero-network domain hint resolver using cached `getAllDomains()` when fresh
 * or built-in `FALLBACK_DOMAINS` (Indonesia 0000, all 38 provinces, and major regencies/cities).
 */
export function resolveLocalDomainFromQuery(
  query: string
): { domain: BpsDomain; matchedTerm?: string } {
  const activeDomains = getActiveLocalDomains();
  const allSearchDomains = [ALL_DOMAIN, ...activeDomains];
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) {
    return { domain: ALL_DOMAIN };
  }

  const codeMatches = query.match(/\b(\d{4})\b/g) ?? [];
  for (const code of codeMatches) {
    const found = activeDomains.find((d) => d.domain_id === code);
    if (found) {
      return { domain: found, matchedTerm: code };
    }
  }

  let bestAliasMatch: { domain: BpsDomain; term: string; score: number } | null = null;
  for (const entry of DOMAIN_ALIASES) {
    const domain = allSearchDomains.find((d) => d.domain_id === entry.domainId);
    if (!domain) continue;
    for (const term of entry.terms) {
      if (containsWholePhrase(normalizedQuery, term)) {
        const score = levelWeight(domain.level) * 1000 + term.length;
        if (!bestAliasMatch || score > bestAliasMatch.score) {
          bestAliasMatch = { domain, term, score };
        }
      }
    }
  }
  if (bestAliasMatch) {
    return { domain: bestAliasMatch.domain, matchedTerm: bestAliasMatch.term };
  }

  let bestFuzzyMatch: { domain: BpsDomain; term: string; score: number } | null = null;
  for (const domain of activeDomains) {
    const fullNormalized = normalizeText(domain.domain_name);
    const stripped = stripRegionPrefix(domain.domain_name);
    if (fullNormalized.length >= 3 && containsWholePhrase(normalizedQuery, fullNormalized)) {
      const score = levelWeight(domain.level) * 1000 + fullNormalized.length + 50;
      if (!bestFuzzyMatch || score > bestFuzzyMatch.score) {
        bestFuzzyMatch = { domain, term: domain.domain_name, score };
      }
      continue;
    }
    if (stripped.length >= 4 && containsWholePhrase(normalizedQuery, stripped)) {
      const score = levelWeight(domain.level) * 1000 + stripped.length;
      if (!bestFuzzyMatch || score > bestFuzzyMatch.score) {
        bestFuzzyMatch = { domain, term: domain.domain_name, score };
      }
    }
  }
  if (bestFuzzyMatch) {
    return { domain: bestFuzzyMatch.domain, matchedTerm: bestFuzzyMatch.term };
  }

  // Fallback typo match restricted to multi-word province/alias phrases (e.g. "kamantan timur")
  const queryTokens = normalizedQuery.split(" ").filter(Boolean);
  for (const entry of DOMAIN_ALIASES) {
    const domain = allSearchDomains.find((d) => d.domain_id === entry.domainId);
    if (!domain) continue;
    for (const term of entry.terms) {
      const typoSpan = matchMultiWordPhraseWithTypo(queryTokens, term);
      if (typoSpan) {
        return { domain, matchedTerm: typoSpan };
      }
    }
  }

  return { domain: ALL_DOMAIN };
}

/**
 * Resolves a BPS domain from a natural-language user query using:
 * 1. Explicit 4-digit domain IDs (or "all" / "semua domain")
 * 2. Regional alias matching (e.g. "jabar", "kaltim", "ppu", "indonesia")
 * 3. Substring / fuzzy matching against `getAllDomains()`
 * Defaults to `ALL_DOMAIN` ("all" / Semua Domain BPS) when no regional hint is found.
 */
export async function resolveDomainFromQuery(
  query: string,
  apiKey?: string
): Promise<{ domain: BpsDomain; matchedTerm?: string }> {
  const domains = await getAllDomains(apiKey);
  const allSearchDomains = [ALL_DOMAIN, ...domains];

  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) {
    return { domain: ALL_DOMAIN };
  }

  // 1. Check explicit 4-digit domain code (e.g., 6409, 3200, 0000) that is not a year like 2024/2025/2026
  const codeMatches = query.match(/\b(\d{4})\b/g) ?? [];
  for (const code of codeMatches) {
    const found = domains.find((d) => d.domain_id === code);
    if (found) {
      return { domain: found, matchedTerm: code };
    }
  }

  // 2. Check alias table (collect all matches, pick highest specificity: regency > province > national, then longest term)
  let bestAliasMatch: { domain: BpsDomain; term: string; score: number } | null = null;
  for (const entry of DOMAIN_ALIASES) {
    const domain = allSearchDomains.find((d) => d.domain_id === entry.domainId);
    if (!domain) continue;

    for (const term of entry.terms) {
      if (containsWholePhrase(normalizedQuery, term)) {
        const score = levelWeight(domain.level) * 1000 + term.length;
        if (!bestAliasMatch || score > bestAliasMatch.score) {
          bestAliasMatch = { domain, term, score };
        }
      }
    }
  }

  if (bestAliasMatch) {
    return { domain: bestAliasMatch.domain, matchedTerm: bestAliasMatch.term };
  }

  // 3. Fuzzy / substring matching against domain names from getAllDomains()
  let bestFuzzyMatch: { domain: BpsDomain; term: string; score: number } | null = null;
  for (const domain of domains) {
    const fullNormalized = normalizeText(domain.domain_name);
    const stripped = stripRegionPrefix(domain.domain_name);

    // Prefer exact full name match (e.g. "kota bandung" vs "kabupaten bandung")
    if (fullNormalized.length >= 3 && containsWholePhrase(normalizedQuery, fullNormalized)) {
      const score = levelWeight(domain.level) * 1000 + fullNormalized.length + 50;
      if (!bestFuzzyMatch || score > bestFuzzyMatch.score) {
        bestFuzzyMatch = { domain, term: domain.domain_name, score };
      }
      continue;
    }

    if (stripped.length >= 4 && containsWholePhrase(normalizedQuery, stripped)) {
      const score = levelWeight(domain.level) * 1000 + stripped.length;
      if (!bestFuzzyMatch || score > bestFuzzyMatch.score) {
        bestFuzzyMatch = { domain, term: domain.domain_name, score };
      }
    }
  }

  if (bestFuzzyMatch) {
    return { domain: bestFuzzyMatch.domain, matchedTerm: bestFuzzyMatch.term };
  }

  // 4. Default to all BPS domains without matchedTerm
  return { domain: ALL_DOMAIN };
}

/**
 * Extracts all distinct regional BPS domains mentioned in a comparative query
 * (e.g. "bandingkan kemiskinan Kalimantan Timur dan Indonesia" -> [6400, 0000]).
 * Preserves specificity (longer/more specific matches take precedence on overlapping phrases).
 */
export function resolveAllLocalDomainsFromQuery(
  query: string,
  maxDomains = 4,
): Array<{ domain: BpsDomain; matchedTerm: string }> {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return [];

  const activeDomains = getActiveLocalDomains();
  const candidates: Array<{ domain: BpsDomain; term: string; pos: number; score: number }> = [];

  for (const entry of DOMAIN_ALIASES) {
    if (entry.domainId === "all") continue;
    const domain = activeDomains.find((d) => d.domain_id === entry.domainId);
    if (!domain) continue;
    for (const term of entry.terms) {
      if (containsWholePhrase(normalizedQuery, term)) {
        const idx = normalizedQuery.indexOf(term);
        candidates.push({
          domain,
          term,
          pos: idx >= 0 ? idx : 9999,
          score: levelWeight(domain.level) * 1000 + term.length,
        });
      }
    }
  }

  for (const domain of activeDomains) {
    const fullNormalized = normalizeText(domain.domain_name);
    const stripped = stripRegionPrefix(domain.domain_name);
    for (const candidateTerm of [fullNormalized, stripped]) {
      if (candidateTerm.length >= 4 && containsWholePhrase(normalizedQuery, candidateTerm)) {
        const idx = normalizedQuery.indexOf(candidateTerm);
        candidates.push({
          domain,
          term: candidateTerm,
          pos: idx >= 0 ? idx : 9999,
          score: levelWeight(domain.level) * 1000 + candidateTerm.length,
        });
      }
    }
  }

  // Sort by specificity first to drop overlapping parent aliases (e.g. "kalimantan timur" inside "kutai timur" won't collide, or "jawa barat" vs "bandung"), then by position in query
  candidates.sort((a, b) => b.score - a.score || a.pos - b.pos);
  const picked: Array<{ domain: BpsDomain; matchedTerm: string; pos: number }> = [];
  const seenIds = new Set<string>();
  const usedTerms: string[] = [];

  for (const c of candidates) {
    if (seenIds.has(c.domain.domain_id)) continue;
    const overlapsUsed = usedTerms.some(
      (t) => t.includes(c.term) || c.term.includes(t),
    );
    if (overlapsUsed) continue;
    seenIds.add(c.domain.domain_id);
    usedTerms.push(c.term);
    picked.push({ domain: c.domain, matchedTerm: c.term, pos: c.pos });
    if (picked.length >= maxDomains) break;
  }

  picked.sort((a, b) => a.pos - b.pos);
  return picked.map(({ domain, matchedTerm }) => ({ domain, matchedTerm }));
}
