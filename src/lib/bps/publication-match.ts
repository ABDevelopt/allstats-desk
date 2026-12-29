/**
 * High-confidence publication matching, URL parsing, and display helpers
 * for rendering an exact or near-exact BPS publication directly in chat.
 */

import { FALLBACK_DOMAINS } from "./domain-resolver";
import { extractItemRecencyTimestamp } from "./search-utils";
import type { BpsDomain, BpsResourceItem } from "./types";
import { isSafeBpsHttpsUrl, sanitizeClientImageUrl } from "@/lib/security/client-url";

const QUERY_WRAPPER_WORDS = new Set([
  "cari",
  "carikan",
  "tolong",
  "mohon",
  "tampilkan",
  "lihat",
  "liat",
  "buka",
  "bukakan",
  "minta",
  "unduh",
  "mengunduh",
  "mendapatkan",
  "mana",
  "saya",
  "bisa",
  "perlu",
  "butuh",
  "download",
  "baca",
  "ringkasan",
  "ringkas",
  "rangkuman",
  "sinopsis",
  "abstrak",
  "detail",
  "info",
  "informasi",
  "publikasi",
  "buku",
  "laporan",
  "dokumen",
  "katalog",
  "file",
  "pdf",
  "bps",
  "resmi",
  "terbaru",
  "terkini",
  "tahun",
  "thn",
  "edisi",
  "seri",
  "tentang",
  "mengenai",
  "dong",
  "ya",
  "please",
  "find",
  "search",
  "show",
  "publication",
  "book",
  "report",
  "latest",
]);

const CONNECTOR_WORDS = new Set([
  "di",
  "ke",
  "dari",
  "yang",
  "untuk",
  "pada",
  "dan",
  "atau",
  "dengan",
  "serta",
  "oleh",
  "of",
  "the",
  "in",
  "and",
  "for",
  "to",
]);

const OPTIONAL_ADMIN_WORDS = new Set([
  "kabupaten",
  "kab",
  "kota",
  "provinsi",
  "prov",
  "republik",
  "indonesia",
]);

const QUANTITATIVE_INTENT_RE =
  /^(?:berapa|berapakah|persentase|tingkat|jumlah|angka|rasio|pertumbuhan|perkembangan|tren|grafik|tabel|bandingkan|perbandingan|indikator\s+strategis|indikator\s+makro|berita\s+resmi|brs|infografis|apa\s+bedanya|apa\s+itu|jelaskan\s+perbedaan)\b/i;

const EXPLICIT_PUBLICATION_INTENT_RE =
  /\b(?:publikasi|buku|laporan|dalam\s+angka|profil\s+|statistik\s+indonesia|katalog|pdf|unduh|download)\b/i;

export interface ParsedBpsPublicationUrl {
  id: string;
  domain: string;
  domainName?: string;
  releaseDate?: string;
}

/**
 * Parses a canonical BPS publication URL:
 * `https://{host}/id/publication/{YYYY}/{MM}/{DD}/{pubId}/{slug}.html`
 */
export function parseBpsPublicationUrl(
  rawUrl: string | undefined | null,
): ParsedBpsPublicationUrl | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== "bps.go.id" && !host.endsWith(".bps.go.id")) return null;

    const match =
      /^\/(?:id|en)\/publication\/(\d{4})\/(\d{2})\/(\d{2})\/([a-zA-Z0-9_-]+)(?:\/|$)/i.exec(
        parsed.pathname,
      );
    if (!match) return null;

    const releaseDate = `${match[1]}-${match[2]}-${match[3]}`;
    const id = match[4];

    let domain = "0000";
    let domainName: string | undefined = "Indonesia";
    if (host !== "www.bps.go.id" && host !== "bps.go.id") {
      const matched = FALLBACK_DOMAINS.find((d) => {
        try {
          return new URL(d.domain_url).hostname.toLowerCase() === host;
        } catch {
          return false;
        }
      });
      if (matched) {
        domain = matched.domain_id;
        domainName = matched.domain_name;
      } else {
        domain = "all";
        domainName = undefined;
      }
    }

    return {
      id,
      domain,
      ...(domainName ? { domainName } : {}),
      releaseDate,
    };
  } catch {
    return null;
  }
}

export function isPublicationResource(item: BpsResourceItem): boolean {
  if (item.kind === "publication") return true;
  if (item.officialUrl && /\/(?:id|en)\/publication\//i.test(item.officialUrl)) {
    return true;
  }
  return false;
}

export function isPressReleasePdfResource(item: BpsResourceItem): boolean {
  if (item.kind === "pressrelease") {
    return Boolean(item.pdfUrl) || /\/(?:id|en)\/pressrelease\//i.test(item.officialUrl ?? "");
  }
  if (item.officialUrl && /\/(?:id|en)\/pressrelease\//i.test(item.officialUrl)) {
    return true;
  }
  return false;
}

function normalizePhrase(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractYears(text: string): number[] {
  const matches = text.match(/\b(199\d|20[0-3]\d)\b/g);
  if (!matches) return [];
  return Array.from(new Set(matches.map(Number))).sort((a, b) => b - a);
}

function tokenizeQueryTitle(query: string): string[] {
  const norm = normalizePhrase(query);
  if (!norm) return [];
  return norm
    .split(" ")
    .filter(
      (tok) =>
        tok.length > 1 &&
        !/^\d{4}$/.test(tok) &&
        !QUERY_WRAPPER_WORDS.has(tok) &&
        !CONNECTOR_WORDS.has(tok),
    );
}

function tokenizePublicationTitle(title: string): {
  allTokens: string[];
  coreTokens: string[];
  seriesKey: string;
} {
  const norm = normalizePhrase(title);
  if (!norm) return { allTokens: [], coreTokens: [], seriesKey: "" };
  const raw = norm
    .split(" ")
    .filter((tok) => tok.length > 1 && !/^\d{4}$/.test(tok) && !CONNECTOR_WORDS.has(tok));
  const core = raw.filter((tok) => !OPTIONAL_ADMIN_WORDS.has(tok));
  const chosenCore = core.length > 0 ? core : raw;
  return {
    allTokens: raw,
    coreTokens: chosenCore,
    seriesKey: chosenCore.join(" "),
  };
}

function tokenMatchesList(tok: string, candidates: string[]): boolean {
  if (candidates.includes(tok)) return true;
  if (tok.length >= 5) {
    return candidates.some((c) => c.length >= 5 && (c.includes(tok) || tok.includes(c)));
  }
  return false;
}

export interface PublicationMatchScore {
  item: BpsResourceItem;
  score: number;
  queryCoverage: number;
  titleCoverage: number;
  exactTitleMatch: boolean;
  yearStatus: "exact" | "none" | "mismatch";
  bestYear: number;
  bestDateKey: number;
  seriesKey: string;
}

export interface DirectPublicationMatchOptions {
  skillCommand?: string;
  answerText?: string;
  resolvedDomain?: BpsDomain;
}

/**
 * Evaluates how strongly a single BPS publication matches the user's prompt.
 */
export function scorePublicationMatch(
  query: string,
  item: BpsResourceItem,
  options: DirectPublicationMatchOptions = {},
): PublicationMatchScore {
  const cleanQuery = query.replace(/^\/[a-zA-Z0-9_-]+\s*/, "").trim();
  const qTokensRaw = tokenizeQueryTitle(cleanQuery);
  const qCore = qTokensRaw.filter((t) => !OPTIONAL_ADMIN_WORDS.has(t));
  const qTokens = qCore.length > 0 ? qCore : qTokensRaw;

  const { allTokens: tAll, coreTokens: tCore, seriesKey } = tokenizePublicationTitle(
    item.title,
  );

  const queryYears = extractYears(cleanQuery);
  const titleYears = extractYears(item.title);
  const dateYears = extractYears(item.date ?? "");
  const effectiveYears = titleYears.length > 0 ? titleYears : dateYears;
  const bestYear = [...effectiveYears].sort((a, b) => b - a)[0] ?? 0;
  const bestDateKey = extractItemRecencyTimestamp({ title: item.title, date: item.date });

  // Prefer edition/data year(s) in the title over release date so a 2025 edition
  // published in 2026 never masquerades as a 2026 match.
  let yearStatus: "exact" | "none" | "mismatch" = "none";
  if (queryYears.length > 0) {
    if (queryYears.some((y) => effectiveYears.includes(y))) {
      yearStatus = "exact";
    } else if (effectiveYears.length > 0) {
      yearStatus = "mismatch";
    }
  }

  if (qTokens.length === 0 || tCore.length === 0) {
    return {
      item,
      score: 0,
      queryCoverage: 0,
      titleCoverage: 0,
      exactTitleMatch: false,
      yearStatus,
      bestYear,
      bestDateKey,
      seriesKey,
    };
  }

  const matchedQuery = qTokens.filter((tok) => tokenMatchesList(tok, tAll)).length;
  const queryCoverage = matchedQuery / qTokens.length;

  const matchedTitleCore = tCore.filter((tok) => tokenMatchesList(tok, qTokensRaw)).length;
  const titleCoverage = matchedTitleCore / tCore.length;

  const normQCore = qTokens.join(" ");
  const normTCore = tCore.join(" ");
  const exactTitleMatch =
    normQCore === normTCore ||
    normalizePhrase(cleanQuery) === normalizePhrase(item.title);

  const f1 =
    queryCoverage + titleCoverage > 0
      ? (2 * queryCoverage * titleCoverage) / (queryCoverage + titleCoverage)
      : 0;

  let score = f1;
  if (exactTitleMatch) {
    score = Math.max(score, 0.96);
  }
  if (yearStatus === "exact") {
    score = Math.min(1, score + 0.06);
  } else if (yearStatus === "mismatch") {
    score *= 0.35;
  }

  // Slight boost if the assistant explicitly linked this exact publication URL in its answer
  if (
    options.answerText &&
    item.officialUrl &&
    options.answerText.includes(item.officialUrl)
  ) {
    score = Math.min(1, score + 0.03);
  }

  // Prefer matching explicit domain if resolvedDomain is 4-digit
  if (
    options.resolvedDomain &&
    /^\d{4}$/.test(options.resolvedDomain.domain_id) &&
    item.domain &&
    /^\d{4}$/.test(item.domain)
  ) {
    if (item.domain === options.resolvedDomain.domain_id) {
      score = Math.min(1, score + 0.02);
    } else if (item.domain !== "0000") {
      score *= 0.82;
    }
  }

  return {
    item,
    score: Math.round(score * 1000) / 1000,
    queryCoverage: Math.round(queryCoverage * 1000) / 1000,
    titleCoverage: Math.round(titleCoverage * 1000) / 1000,
    exactTitleMatch,
    yearStatus,
    bestYear,
    bestDateKey,
    seriesKey,
  };
}

/**
 * Selects a single publication when the user's prompt almost certainly refers
 * to that exact publication (or the latest edition of that exact publication series).
 * Returns `null` for broad searches, ambiguous matches, or non-publication data queries.
 */
export function findDirectPublicationMatch(
  query: string,
  resources: BpsResourceItem[],
  options: DirectPublicationMatchOptions = {},
): BpsResourceItem | null {
  const { skillCommand } = options;
  if (
    skillCommand &&
    ["/table", "/dinamis", "/infographic", "/indikator"].includes(skillCommand)
  ) {
    return null;
  }

  const cleanQuery = query.replace(/^\/[a-zA-Z0-9_-]+\s*/, "").trim();
  if (!cleanQuery) return null;

  const qTokensRaw = tokenizeQueryTitle(cleanQuery);
  const qCore = qTokensRaw.filter((t) => !OPTIONAL_ADMIN_WORDS.has(t));
  const effectiveTokens = qCore.length > 0 ? qCore : qTokensRaw;
  if (effectiveTokens.length === 0) return null;

  // Reject single short generic words (e.g. "inflasi", "ekspor", "pdrb")
  if (effectiveTokens.length === 1 && effectiveTokens[0].length < 6) {
    return null;
  }

  const pubCandidates = resources.filter((item) => {
    if (skillCommand === "/publikasi") return isPublicationResource(item);
    if (skillCommand === "/brs") return isPressReleasePdfResource(item);
    return isPublicationResource(item) || isPressReleasePdfResource(item);
  });
  if (pubCandidates.length === 0) return null;

  const isQuantitativeLead =
    QUANTITATIVE_INTENT_RE.test(cleanQuery) &&
    !EXPLICIT_PUBLICATION_INTENT_RE.test(cleanQuery) &&
    skillCommand !== "/publikasi" &&
    skillCommand !== "/brs";

  const scored = pubCandidates
    .map((item) => scorePublicationMatch(cleanQuery, item, options))
    .filter((s) => s.yearStatus !== "mismatch");

  if (scored.length === 0) return null;

  scored.sort((a, b) => {
    // Primary: higher match score (with tolerance for same-series year/month editions)
    const sameSeries = a.seriesKey && a.seriesKey === b.seriesKey;
    if (sameSeries) {
      if (a.yearStatus === "exact" && b.yearStatus !== "exact") return -1;
      if (b.yearStatus === "exact" && a.yearStatus !== "exact") return 1;
      if (b.bestDateKey !== a.bestDateKey) return b.bestDateKey - a.bestDateKey;
      if (b.bestYear !== a.bestYear) return b.bestYear - a.bestYear;
    }
    if (Math.abs(b.score - a.score) > 0.015) return b.score - a.score;
    if (b.bestDateKey !== a.bestDateKey) return b.bestDateKey - a.bestDateKey;
    if (b.bestYear !== a.bestYear) return b.bestYear - a.bestYear;
    // Tie-breaker: richer publication metadata (cover + pdf)
    const richA = Number(Boolean(a.item.coverUrl)) + Number(Boolean(a.item.pdfUrl));
    const richB = Number(Boolean(b.item.coverUrl)) + Number(Boolean(b.item.pdfUrl));
    return richB - richA;
  });

  const top = scored[0];

  // For quantitative-phrased prompts (e.g. "Persentase penduduk miskin Indonesia terbaru"),
  // require a near-identical title match before surfacing a direct publication card.
  if (isQuantitativeLead) {
    if (!top.exactTitleMatch && (top.queryCoverage < 0.95 || top.titleCoverage < 0.9)) {
      return null;
    }
  } else {
    const passesThreshold =
      top.exactTitleMatch ||
      (top.queryCoverage >= 0.8 && top.titleCoverage >= 0.72 && top.score >= 0.78) ||
      (top.queryCoverage >= 0.85 && top.titleCoverage >= 0.65 && top.score >= 0.82);

    if (!passesThreshold) {
      return null;
    }
  }

  // Uniqueness check: if another *different* publication series also matches nearly as well,
  // treat the query as multi-result / ambiguous rather than forcing one publication.
  const competingDifferentSeries = scored.find(
    (other, idx) =>
      idx > 0 &&
      other.item.id !== top.item.id &&
      other.seriesKey !== top.seriesKey &&
      (!other.item.officialUrl || other.item.officialUrl !== top.item.officialUrl) &&
      other.score >= 0.78 &&
      top.score - other.score < 0.08 &&
      !top.exactTitleMatch,
  );

  if (competingDifferentSeries) {
    return null;
  }

  return top.item;
}

/**
 * Returns true when a direct publication match should suppress automatic
 * unrelated data-table recovery (e.g. user searched "Profil Anak Usia Dini 2026").
 */
export function shouldSkipDataTableRecoveryForPublication(
  query: string,
  featuredPublication: BpsResourceItem | null,
  skillCommand?: string,
): boolean {
  if (!featuredPublication) return false;
  if (skillCommand === "/table" || skillCommand === "/dinamis" || skillCommand === "/pdf") {
    return false;
  }
  const cleanQuery = query.replace(/^\/[a-zA-Z0-9_-]+\s*/, "").trim();
  if (
    /\b(?:berapa|tabel|grafik|tren|persentase|angka|jumlah|nilai|ekstrak|data\s+tabel)\b/i.test(
      cleanQuery,
    )
  ) {
    return false;
  }
  return true;
}

const INDONESIAN_MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

/** Formats an ISO `YYYY-MM-DD` date string into Indonesian display form (e.g. `4 Desember 2026`). */
export function formatIndonesianDate(rawDate: string | undefined): string | undefined {
  if (!rawDate) return undefined;
  const trimmed = rawDate.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(trimmed);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return trimmed;
  return `${day} ${INDONESIAN_MONTHS[monthIdx]} ${year}`;
}

/**
 * Builds a same-origin `/api/bps/cover` proxy URL for BPS cover/infographic images
 * so covers load reliably in browsers without cross-origin cookie/WAF issues and
 * can auto-refresh expired `cover.php` tokens for publications.
 */
export function buildBpsCoverProxyUrl(options: {
  coverUrl?: string;
  pubId?: string;
  domain?: string;
  title?: string;
  kind?: BpsResourceItem["kind"];
}): string | null {
  const safeImage = sanitizeClientImageUrl(options.coverUrl);
  if (safeImage && safeImage.startsWith("/")) {
    return safeImage;
  }

  const params = new URLSearchParams();
  if (safeImage && isSafeBpsHttpsUrl(safeImage)) {
    params.set("url", safeImage);
  }

  const isPub = options.kind === "publication";
  const cleanId = options.pubId?.trim();
  if (isPub && cleanId && !cleanId.startsWith("search-")) {
    params.set("pubId", cleanId);
  }
  const cleanDomain = options.domain?.trim();
  if (isPub && cleanDomain && /^\d{4}$/.test(cleanDomain)) {
    params.set("domain", cleanDomain);
  }
  const cleanTitle = options.title?.trim();
  if (isPub && cleanTitle) {
    params.set("title", cleanTitle.slice(0, 160));
  }

  if (!params.has("url") && !(isPub && (params.has("pubId") || params.has("title")))) {
    return null;
  }

  return `/api/bps/cover?${params.toString()}`;
}
