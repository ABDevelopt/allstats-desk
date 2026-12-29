/**
 * Shared real-time search utilities for Allstats Desk:
 * 1. In-flight request deduplication + 1x transient retry (zero TTL cache, 100% real-time)
 * 2. Infographic/search title hygiene & embedded ISO date extraction
 * 3. Query year & range extraction (YYYY-MM-DD for Deep Search, YYYY for /list/)
 * 4. Stage-1 Hybrid Ranking (Relevance + Recency + Domain-Tier Boost)
 */

import {
  normalizeOntologyText,
  resolveBpsOntology,
  scoreTextAgainstOntology,
  type OntologyResolutionResult,
} from "./ontology";
import type { BpsSearchResult } from "./types";

const TRANSIENT_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_RESPONSE_CACHE_ENTRIES = 256;
const inFlightRequests = new Map<string, Promise<unknown>>();
const responseCache = new Map<string, { expiresAt: number; result: RetryableFetchResult<unknown> }>();

export interface RetryableFetchResult<T> {
  status?: number;
  data: T;
}

export interface DedupRetryOptions {
  /** Maximum number of retries on transient network/5xx errors (default: 1). */
  retries?: number;
  /** Backoff delay in ms before retrying (default: 250). */
  retryDelayMs?: number;
  /** Optional short-lived LRU response TTL in ms for successful non-null reads (default: 0 / disabled). */
  ttlMs?: number;
}

function isTransientError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof TypeError) return true;
  if (err instanceof Error) {
    const msg = `${err.name} ${err.message}`.toLowerCase();
    return (
      msg.includes("timeout") ||
      msg.includes("abort") ||
      msg.includes("network") ||
      msg.includes("fetch failed") ||
      msg.includes("econnreset") ||
      msg.includes("etimedout") ||
      msg.includes("eai_again") ||
      msg.includes("socket")
    );
  }
  return false;
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Deduplicates concurrent in-flight calls sharing the same key and retries transient
 * network or HTTP 429/5xx failures up to `retries` times.
 *
 * Strictly uses ZERO TTL caching: entries are removed immediately in `finally`
 * so sequential requests always fetch fresh real-time data from BPS.
 */
export async function fetchWithDedupAndRetry<T>(
  key: string,
  fetcher: () => Promise<RetryableFetchResult<T>>,
  options: DedupRetryOptions = {},
): Promise<RetryableFetchResult<T>> {
  const ttlMs = Math.max(0, options.ttlMs ?? 0);
  if (ttlMs > 0) {
    const cached = responseCache.get(key);
    if (cached) {
      if (cached.expiresAt > Date.now()) {
        // Refresh LRU recency order
        responseCache.delete(key);
        responseCache.set(key, cached);
        return cached.result as RetryableFetchResult<T>;
      }
      responseCache.delete(key);
    }
  }

  const existing = inFlightRequests.get(key) as Promise<RetryableFetchResult<T>> | undefined;
  if (existing) {
    return existing;
  }

  const maxRetries = Math.max(0, options.retries ?? 1);
  const retryDelayMs = options.retryDelayMs ?? 250;

  const task = (async (): Promise<RetryableFetchResult<T>> => {
    let attempt = 0;
    while (true) {
      try {
        const result = await fetcher();
        if (
          attempt < maxRetries &&
          result.status !== undefined &&
          TRANSIENT_HTTP_STATUSES.has(result.status)
        ) {
          attempt++;
          await delay(retryDelayMs);
          continue;
        }
        if (
          ttlMs > 0 &&
          (result.status === undefined || (result.status >= 200 && result.status < 300)) &&
          result.data !== null &&
          result.data !== undefined
        ) {
          if (responseCache.size >= MAX_RESPONSE_CACHE_ENTRIES) {
            const oldestKey = responseCache.keys().next().value;
            if (oldestKey !== undefined) responseCache.delete(oldestKey);
          }
          responseCache.set(key, {
            expiresAt: Date.now() + ttlMs,
            result: result as RetryableFetchResult<unknown>,
          });
        }
        return result;
      } catch (err) {
        if (attempt < maxRetries && isTransientError(err)) {
          attempt++;
          await delay(retryDelayMs);
          continue;
        }
        throw err;
      }
    }
  })().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, task);
  return task;
}

/** Clears opt-in TTL response cache entries (useful in isolated tests). */
export function clearDedupResponseCache(): void {
  responseCache.clear();
}

/** Exposed for unit tests to assert zero leaked in-flight entries. */
export function getInFlightRequestCount(): number {
  return inFlightRequests.size;
}

/**
 * Cleans BPS search engine infographic titles that concatenate trailing
 * sequence markers and ISO dates (e.g. "...Oktober 2025(1)2025-11-03")
 * while preserving legitimate years in normal titles (e.g. "Statistik Indonesia 2026",
 * "NTP (2018=100)", "PDRB 2020-2025").
 */
export function cleanSearchResultTitle(
  rawTitle: string,
  existingDate?: string,
): { title: string; date?: string } {
  let cleaned = (rawTitle ?? "").replace(/\s+/g, " ").trim();
  let extractedDate: string | undefined;

  // Pattern 1: "...Oktober 2025(1)2025-11-03" or "...(2) 2026-01-05"
  const stickyInfographicMatch = cleaned.match(
    /\s*\(\d{1,3}\)\s*((?:19|20)\d{2}-\d{2}-\d{2})\s*$/,
  );
  if (stickyInfographicMatch) {
    extractedDate = stickyInfographicMatch[1];
    cleaned = cleaned.slice(0, stickyInfographicMatch.index).trim();
  } else {
    // Pattern 2: trailing standalone ISO date "...2025-11-03" (not a year range like 2020-2025)
    const trailingIsoMatch = cleaned.match(/\s+((?:19|20)\d{2}-\d{2}-\d{2})\s*$/);
    if (trailingIsoMatch) {
      extractedDate = trailingIsoMatch[1];
      cleaned = cleaned.slice(0, trailingIsoMatch.index).trim();
    }
  }

  cleaned = cleaned.replace(/\s+/g, " ").trim();
  const cleanExisting = existingDate?.trim() || undefined;

  return {
    title: cleaned || rawTitle.trim(),
    ...(cleanExisting ?? extractedDate ? { date: cleanExisting ?? extractedDate } : {}),
  };
}

/**
 * Normalizes a date or 4-digit year string into strict `YYYY-MM-DD` format
 * required by `/v1/searching/content/` (`from` / `to`), returning `undefined` for invalid inputs.
 */
export function normalizeBpsDateParam(
  value: string | undefined | null,
  bound: "from" | "to",
): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  if (/^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(trimmed)) {
    return trimmed;
  }

  if (/^(?:19|20)\d{2}$/.test(trimmed)) {
    return bound === "from" ? `${trimmed}-01-01` : `${trimmed}-12-31`;
  }

  return undefined;
}

export interface ExtractedQueryYearFilter {
  /** Query text with extracted year filter tokens cleanly removed (falls back to original if empty). */
  cleanedQuery: string;
  /** Single 4-digit year string (for `/list/.../year/{YYYY}/`) when exactly one year is specified. */
  year?: string;
  /** Strict `YYYY-MM-DD` start date (for `/v1/searching/content/?from=...`). */
  fromDate?: string;
  /** Strict `YYYY-MM-DD` end date (for `/v1/searching/content/?to=...`). */
  toDate?: string;
  /** All explicit release/period filter years detected in the query. */
  explicitYears: number[];
}

/**
 * Extracts explicit period/release years or year ranges from a user search query,
 * while ignoring methodological base years (e.g. "seri 2010", "2018=100", "tahun dasar 2010",
 * "kbli 2020", "kbji 2026").
 */
export function extractQueryYearFilter(query: string): ExtractedQueryYearFilter {
  const original = (query ?? "").trim();
  if (!original) {
    return { cleanedQuery: "", explicitYears: [] };
  }

  // Mask methodological base years / classification editions so they are never treated as release filters
  const masked = original
    .replace(/\b(?:seri|tahun\s+dasar|dasar|kbli|kbji|kbki|se|st|sp)\s*(?:19|20)\d{2}\b/gi, (m) =>
      " ".repeat(m.length),
    )
    .replace(/\b(?:19|20)\d{2}\s*=\s*100\b/gi, (m) => " ".repeat(m.length));

  // 1. Check explicit year range (e.g. "2020-2024", "2021 sampai 2025", "2022 s.d. 2026")
  const rangeRe =
    /\b((?:199\d|20[0-3]\d))\s*(?:-|–|—|sampai(?:\s+dengan)?|hingga|s\.?d\.?|to)\s*((?:199\d|20[0-3]\d))\b/i;
  const rangeMatch = masked.match(rangeRe);
  if (rangeMatch && rangeMatch.index !== undefined) {
    const y1 = Number(rangeMatch[1]);
    const y2 = Number(rangeMatch[2]);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const before = original.slice(0, rangeMatch.index);
    const after = original.slice(rangeMatch.index + rangeMatch[0].length);
    const cleaned = `${before} ${after}`
      .replace(/\b(?:tahun|thn|periode)\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();

    return {
      cleanedQuery: cleaned || original,
      fromDate: `${minY}-01-01`,
      toDate: `${maxY}-12-31`,
      explicitYears: minY === maxY ? [minY] : [minY, maxY],
      ...(minY === maxY ? { year: String(minY) } : {}),
    };
  }

  // 2. Check standalone 4-digit year(s)
  const yearRe = /\b(199\d|20[0-3]\d)\b/g;
  const found: Array<{ year: number; index: number; len: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = yearRe.exec(masked)) !== null) {
    found.push({ year: Number(m[1]), index: m.index, len: m[0].length });
  }

  if (found.length === 0) {
    return { cleanedQuery: original, explicitYears: [] };
  }

  const years = Array.from(new Set(found.map((f) => f.year))).sort((a, b) => a - b);
  const minY = years[0];
  const maxY = years[years.length - 1];

  // Remove matched year tokens from cleanedQuery (right-to-left to preserve indices)
  let cleaned = original;
  for (let i = found.length - 1; i >= 0; i--) {
    const item = found[i];
    cleaned = `${cleaned.slice(0, item.index)} ${cleaned.slice(item.index + item.len)}`;
  }
  cleaned = cleaned
    .replace(/\b(?:tahun|thn|periode)\b(?=\s*$)/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  return {
    cleanedQuery: cleaned || original,
    ...(years.length === 1 ? { year: String(minY) } : {}),
    fromDate: `${minY}-01-01`,
    toDate: `${maxY}-12-31`,
    explicitYears: years,
  };
}

const RANK_STOPWORDS = new Set([
  "dan",
  "atau",
  "yang",
  "di",
  "ke",
  "dari",
  "untuk",
  "pada",
  "dengan",
  "dalam",
  "data",
  "bps",
  "statistik",
  "tabel",
  "publikasi",
  "brs",
  "tahun",
  "terbaru",
  "terkini",
  "indonesia",
  "nasional",
  "provinsi",
  "kabupaten",
  "kota",
]);

const MONTH_NUMBER_MAP: Record<string, number> = {
  januari: 1,
  january: 1,
  jan: 1,
  februari: 2,
  february: 2,
  feb: 2,
  maret: 3,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mei: 5,
  may: 5,
  juni: 6,
  june: 6,
  jun: 6,
  juli: 7,
  july: 7,
  jul: 7,
  agustus: 8,
  august: 8,
  ags: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  october: 10,
  okt: 10,
  oct: 10,
  november: 11,
  nov: 11,
  desember: 12,
  december: 12,
  des: 12,
  dec: 12,
};

/**
 * Extracts a comparable numeric date key (`YYYYMMDD`) from an item's `date` and/or `title`
 * so monthly/daily releases (e.g. November 2026 vs Oktober 2026) sort accurately newest-first.
 */
export function extractItemRecencyTimestamp(
  item: { title?: string; date?: string },
): number {
  let best = 0;

  const updateBest = (year: number, month = 0, day = 0) => {
    if (year < 1970 || year > 2035) return;
    const key = year * 10000 + month * 100 + day;
    if (key > best) best = key;
  };

  const inspect = (text?: string) => {
    if (!text) return;
    const cleaned = text
      .replace(/\b(?:19|20)\d{2}\s*=\s*100\b/gi, " ")
      .replace(/\bseri\s*(?:19|20)\d{2}\b/gi, " ");

    // ISO date: YYYY-MM-DD
    for (const m of cleaned.matchAll(/\b(19\d{2}|20\d{2})-(\d{2})-(\d{2})\b/g)) {
      updateBest(Number(m[1]), Number(m[2]), Number(m[3]));
    }
    // Day Month Year: "4 Desember 2026"
    for (const m of cleaned.matchAll(
      /\b(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|january|february|march|may|june|july|august|october|december|jan|feb|mar|apr|jun|jul|ags|aug|sep|sept|okt|oct|nov|des|dec)\.?\s+(19\d{2}|20\d{2})\b/gi,
    )) {
      const month = MONTH_NUMBER_MAP[m[2].toLowerCase()] ?? 0;
      updateBest(Number(m[3]), month, Number(m[1]));
    }
    // Month Year: "November 2026"
    for (const m of cleaned.matchAll(
      /\b(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|january|february|march|may|june|july|august|october|december|jan|feb|mar|apr|jun|jul|ags|aug|sep|sept|okt|oct|nov|des|dec)\.?\s+(19\d{2}|20\d{2})\b/gi,
    )) {
      const month = MONTH_NUMBER_MAP[m[1].toLowerCase()] ?? 0;
      updateBest(Number(m[2]), month, 0);
    }
    // Standalone year
    for (const m of cleaned.matchAll(/\b(19\d{2}|20\d{2})\b/g)) {
      updateBest(Number(m[1]), 0, 0);
    }
  };

  inspect(item.date);
  inspect(item.title);
  return best;
}

function extractItemBestYear(item: Pick<BpsSearchResult, "title" | "date">): number | null {
  const titleTs = extractItemRecencyTimestamp({ title: item.title });
  if (titleTs > 0) return Math.floor(titleTs / 10000);
  const dateTs = extractItemRecencyTimestamp({ title: "", date: item.date });
  return dateTs > 0 ? Math.floor(dateTs / 10000) : null;
}

function computeLexicalScore(query: string, title: string, snippet?: string): number {
  const normQuery = normalizeOntologyText(query);
  if (!normQuery) return 0;

  const tokens = normQuery
    .split(" ")
    .filter((t) => t.length >= 2 && !RANK_STOPWORDS.has(t) && !/^\d{4}$/.test(t));
  if (tokens.length === 0) return 0;

  const normTitle = normalizeOntologyText(title);
  const normSnippet = normalizeOntologyText(snippet ?? "");
  const paddedTitle = ` ${normTitle} `;
  const paddedSnippet = ` ${normSnippet} `;

  let total = 0;
  for (const tok of tokens) {
    if (paddedTitle.includes(` ${tok} `) || (tok.length >= 4 && normTitle.includes(tok))) {
      total += 1.0;
    } else if (
      paddedSnippet.includes(` ${tok} `) ||
      (tok.length >= 4 && normSnippet.includes(tok))
    ) {
      total += 0.55;
    }
  }

  let score = total / tokens.length;
  if (normTitle.includes(tokens.join(" ")) && tokens.length > 1) {
    score = Math.min(1, score + 0.15);
  }
  return Math.min(1, Math.round(score * 1000) / 1000);
}

export interface Stage1ScoreBreakdown {
  heuristicScore: number;
  recencyScore: number;
  domainTierScore: number;
  combinedScore: number;
  detectedYear: number | null;
}

export interface RankSearchOptions {
  query: string;
  requestedDomain?: string;
  ontology?: OntologyResolutionResult;
  explicitYears?: number[];
  /** Reference "current" year for recency scoring (default: current year, min 2026). */
  referenceYear?: number;
}

/**
 * Computes Stage-1 Hybrid Ranking sub-scores (`0..1`) for a BPS search result:
 * Relevance (ontology + lexical) + Recency (with relevance gate & historical year guard)
 * + Domain-Tier Boost (`0000` > province > random regency when `requestedDomain === "all"`).
 */
export function scoreSearchResultStage1(
  item: Pick<BpsSearchResult, "title" | "snippet" | "category" | "date" | "domain">,
  options: RankSearchOptions,
): Stage1ScoreBreakdown {
  const ontology = options.ontology ?? resolveBpsOntology(options.query);
  const yearFilter = options.explicitYears
    ? { cleanedQuery: options.query, explicitYears: options.explicitYears }
    : extractQueryYearFilter(options.query);

  const combinedText = `${item.title} ${item.snippet ?? ""} ${item.category ?? ""}`;
  const titleText = `${item.title} ${item.category ?? ""}`;

  const lexical = computeLexicalScore(yearFilter.cleanedQuery, item.title, item.snippet);
  const ontTitle = ontology.activated ? scoreTextAgainstOntology(titleText, ontology) : 0;
  const ontBody =
    ontology.activated && ontTitle < 0.8
      ? scoreTextAgainstOntology(combinedText, ontology) * 0.85
      : 0;
  const ontScore = Math.max(ontTitle, ontBody);

  const heuristicScore = Math.max(lexical, ontScore);
  const detectedYear = extractItemBestYear(item);

  // Recency score with Relevance Gate (irrelevant recent docs cannot hijack ranking)
  let recencyScore = 0.35;
  if (heuristicScore < 0.25) {
    recencyScore = 0;
  } else if (yearFilter.explicitYears.length > 0) {
    const minExp = Math.min(...yearFilter.explicitYears);
    const maxExp = Math.max(...yearFilter.explicitYears);
    if (detectedYear !== null && detectedYear >= minExp && detectedYear <= maxExp) {
      recencyScore = 1.0;
    } else if (detectedYear !== null) {
      recencyScore = 0.25;
    } else {
      recencyScore = 0.4;
    }
  } else if (detectedYear !== null) {
    const refYear = options.referenceYear ?? Math.max(2026, new Date().getFullYear());
    const age = refYear - detectedYear;
    if (age <= 0) recencyScore = 1.0; // Current year (2026+)
    else if (age === 1) recencyScore = 0.85; // Previous year (2025)
    else if (age === 2) recencyScore = 0.64; // 2024
    else if (age <= 4) recencyScore = 0.4; // 2022-2023
    else if (age <= 6) recencyScore = 0.22; // 2020-2021
    else if (age <= 8) recencyScore = 0.1; // 2018-2019
    else recencyScore = 0.04; // < 2018 (stale)
  }

  // Domain-tier boost ONLY when searching across all domains ("all")
  let domainTierScore = 0.5;
  const reqDomain = (options.requestedDomain ?? "all").trim().toLowerCase();
  if (reqDomain === "all" && heuristicScore >= 0.25) {
    const d = (item.domain ?? "").trim();
    if (d === "0000") domainTierScore = 1.0;
    else if (/^\d{2}00$/.test(d)) domainTierScore = 0.65;
    else if (/^\d{4}$/.test(d)) domainTierScore = 0.35;
  }

  // When the user does NOT specify a year, give recency strong weight so latest data surfaces first
  const hasExplicitYear = yearFilter.explicitYears.length > 0;
  const wHeuristic = hasExplicitYear ? 0.62 : 0.48;
  const wRecency = hasExplicitYear ? 0.26 : 0.44;
  const wDomain = hasExplicitYear ? 0.12 : 0.08;

  const combinedScore =
    Math.round(
      (wHeuristic * heuristicScore + wRecency * recencyScore + wDomain * domainTierScore) * 1000,
    ) / 1000;

  return {
    heuristicScore,
    recencyScore,
    domainTierScore,
    combinedScore,
    detectedYear,
  };
}

/**
 * Stably sorts search results using Stage-1 Hybrid Relevance + Recency + Domain-Tier scoring.
 * When the user omits a year, relevant candidates within a close relevance band prefer the newest release date.
 */
export function rankSearchResults<
  T extends Pick<BpsSearchResult, "title" | "snippet" | "category" | "date" | "domain">,
>(items: T[], options: RankSearchOptions): T[] {
  if (items.length <= 1) return items;

  const ontology = options.ontology ?? resolveBpsOntology(options.query);
  const yearFilter = options.explicitYears
    ? { cleanedQuery: options.query, explicitYears: options.explicitYears }
    : extractQueryYearFilter(options.query);
  const hasExplicitYear = yearFilter.explicitYears.length > 0;

  const scored = items.map((item, idx) => ({
    item,
    idx,
    recencyTs: extractItemRecencyTimestamp(item),
    breakdown: scoreSearchResultStage1(item, {
      ...options,
      ontology,
      explicitYears: yearFilter.explicitYears,
    }),
  }));

  return scored
    .sort((a, b) => {
      const diff = b.breakdown.combinedScore - a.breakdown.combinedScore;
      if (!hasExplicitYear && Math.abs(diff) <= 0.08) {
        const tsDiff = b.recencyTs - a.recencyTs;
        if (tsDiff !== 0) return tsDiff;
      }
      if (Math.abs(diff) > 0.001) return diff;
      return a.idx - b.idx;
    })
    .map((s) => s.item);
}
