import { DomUtils, ElementType, parseDocument } from "htmlparser2";
import { selectAll, selectOne } from "css-select";

type HtmlElement = Extract<
  ReturnType<typeof parseDocument>["children"][number],
  { attribs: Record<string, string> }
>;

function isTagElement(node: unknown): node is HtmlElement {
  return (
    typeof node === "object" &&
    node !== null &&
    "type" in node &&
    ElementType.isTag(node as { type: ElementType.ElementType })
  );
}
import { recordSearchFailure } from "./search-health";
import { FALLBACK_DOMAINS } from "./domain-resolver";
import type {
  BpsPressRelease,
  BpsPublication,
  BpsSearchResult,
} from "./types";
import {
  buildBpsArticleUrl,
  buildBpsTableUrl,
  pickSpecificBpsUrl,
} from "./url";
import { normalizeBpsCoverUrl } from "./webapi";
import { cleanBpsText } from "./text";
import {
  getOntologyFallbackQuery,
  resolveBpsOntology,
  scoreTextAgainstOntology,
} from "./ontology";
import {
  cleanSearchResultTitle,
  extractItemRecencyTimestamp,
  extractQueryYearFilter,
  fetchWithDedupAndRetry,
  rankSearchResults,
  scoreSearchResultStage1,
} from "./search-utils";
import { rerankCandidatesWithTransformer } from "./semantic-reranker";

const BPS_SITE_BASE = "https://www.bps.go.id";
const BPS_SEARCH_BASE = "https://searchengine.web.bps.go.id/search";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const RSC_ACTIONS = {
  listPublications: {
    actionId: "604b8f70fcc713ce71092aed9f805c7fee22c5112e",
    stateTree:
      "%5B%22%22%2C%7B%22children%22%3A%5B%5B%22lang%22%2C%22id%22%2C%22d%22%2Cnull%5D%2C%7B%22children%22%3A%5B%22publication%22%2C%7B%22children%22%3A%5B%22__PAGE__%22%2C%7B%7D%2Cnull%2Cnull%2C8354%5D%7D%2Cnull%2Cnull%2C8290%5D%7D%2Cnull%2Cnull%2C8290%5D%7D%2Cnull%2Cnull%2C8274%5D",
  },
  listPressReleases: {
    actionId: "60fea1e816ac129f4eaa44e7e7a1858c8e38159d76",
    stateTree:
      "%5B%22%22%2C%7B%22children%22%3A%5B%5B%22lang%22%2C%22id%22%2C%22d%22%2Cnull%5D%2C%7B%22children%22%3A%5B%22pressrelease%22%2C%7B%22children%22%3A%5B%22__PAGE__%22%2C%7B%7D%2Cnull%2Cnull%2C8354%5D%7D%2Cnull%2Cnull%2C8290%5D%7D%2Cnull%2Cnull%2C8290%5D%7D%2Cnull%2Cnull%2C8274%5D",
  },
  listStatisticsTables: {
    actionId: "401392d1f64d31594668a793d124087509819e57fb",
    stateTree:
      "%5B%22%22%2C%7B%22children%22%3A%5B%5B%22lang%22%2C%22id%22%2C%22d%22%2Cnull%5D%2C%7B%22children%22%3A%5B%22statistics-table%22%2C%7B%22children%22%3A%5B%22__PAGE__%22%2C%7B%7D%2Cnull%2Cnull%2C8354%5D%7D%2Cnull%2Cnull%2C8294%5D%7D%2Cnull%2Cnull%2C8298%5D%7D%2Cnull%2Cnull%2C8282%5D",
  },
  getReleaseCalendar: {
    actionId: "60d3807c422be08384c5c23a4d2f3a882eb2daed7a",
    stateTree:
      "%5B%22%22%2C%7B%22children%22%3A%5B%5B%22lang%22%2C%22id%22%2C%22d%22%2Cnull%5D%2C%7B%22children%22%3A%5B%22arc%22%2C%7B%22children%22%3A%5B%22__PAGE__%22%2C%7B%7D%2Cnull%2Cnull%2C8354%5D%7D%2Cnull%2Cnull%2C8290%5D%7D%2Cnull%2Cnull%2C8290%5D%7D%2Cnull%2Cnull%2C8274%5D",
  },
} as const;

function normalizeAbsoluteBpsUrl(href: string): string {
  const trimmed = href.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (trimmed.startsWith("/")) return `${BPS_SITE_BASE}${trimmed}`;
  return `${BPS_SITE_BASE}/${trimmed}`;
}

function inferCategoryFromUrl(url: string): string | undefined {
  const lower = url.toLowerCase();
  if (lower.includes("/publication")) return "Publikasi";
  if (lower.includes("/pressrelease")) return "BRS";
  if (lower.includes("/statistics-table") || lower.includes("/table")) return "Tabel Statistik";
  if (lower.includes("/news")) return "Berita";
  if (lower.includes("/infographic")) return "Infografis";
  return undefined;
}

const DOMAIN_BY_HOSTNAME = (() => {
  const map = new Map<string, { domain: string; domainName: string }>();
  for (const d of FALLBACK_DOMAINS) {
    try {
      map.set(new URL(d.domain_url).hostname.toLowerCase(), {
        domain: d.domain_id,
        domainName: d.domain_name,
      });
    } catch {
      // Skip invalid URL in fallback registry
    }
  }
  return map;
})();

function inferDomainFromUrl(url: string): { domain: string; domainName?: string } {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    const matched = DOMAIN_BY_HOSTNAME.get(hostname);
    if (matched) {
      return matched;
    }
  } catch {
    // Ignore invalid URL
  }
  return { domain: "all" };
}

function extractIdFromUrl(url: string): string | undefined {
  const match = url.match(/\/(?:publication|pressrelease|statistics-table|news)\/\d{4}\/\d{2}\/\d{2}\/([a-zA-Z0-9_-]+)\//);
  if (match) return match[1];
  const tableMatch = url.match(/\/(?:table|statictable)\/([a-zA-Z0-9_-]+)/);
  if (tableMatch) return tableMatch[1];
  return undefined;
}

/**
 * Parses `div.card-result` cards from `searchengine.web.bps.go.id` HTML responses.
 */
export function parseSearchHtml(html: string): BpsSearchResult[] {
  if (!html || !html.trim()) return [];

  const doc = parseDocument(html);
  const results: BpsSearchResult[] = [];

  selectAll("div.card-result", doc.children).forEach(el => {
    if (!isTagElement(el)) return;
    const first = (selector: string) => {
      const node = selectOne(selector, el.children);
      return node && isTagElement(node) ? node : null;
    };
    const text = (selector: string) => {
      const node = first(selector);
      return node ? DomUtils.textContent(node) : "";
    };
    const rawTitle =
      text("h5.fw-medium").trim() ||
      text("h5, h4").trim() ||
      text("a").trim();

    const rawUrl =
      first("a.text-body-tertiary")?.attribs["href"] ||
      first("a[href]")?.attribs["href"] ||
      "";
    const url = normalizeAbsoluteBpsUrl(rawUrl);

    if (!rawTitle && !url) return;

    const snippet =
      text("p.col-12").replace(/\s+/g, " ").trim() ||
      text("p").replace(/\s+/g, " ").trim() ||
      undefined;

    const badgeText = text(".badge").trim();
    const category = badgeText || inferCategoryFromUrl(url);

    const rawDateText =
      text("time").trim() ||
      text("small, .text-muted, .text-secondary").trim() ||
      undefined;

    const { title, date: dateText } = cleanSearchResultTitle(rawTitle, rawDateText);

    const id = extractIdFromUrl(url);
    const inferredDomain = inferDomainFromUrl(url);
    const rawImg =
      first("img")?.attribs["src"] ||
      first("img")?.attribs["data-src"] ||
      "";
    const coverUrl = normalizeBpsCoverUrl(
      rawImg,
      inferredDomain.domain,
      url || BPS_SITE_BASE,
    );

    results.push({
      ...(id ? { id } : {}),
      title: title || url,
      ...(category ? { category } : {}),
      ...(snippet ? { snippet } : {}),
      domain: inferredDomain.domain,
      ...(inferredDomain.domainName ? { domainName: inferredDomain.domainName } : {}),
      ...(dateText ? { date: dateText } : {}),
      url: pickSpecificBpsUrl(url) ?? "",
      ...(coverUrl ? { coverUrl } : {}),
      source: "scraper",
    });
  });

  return results;
}

const MAX_RSC_REF_DEPTH = 32;
const FORBIDDEN_RSC_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function resolveRscRefs(
  value: unknown,
  chunks: Map<string, unknown>,
  visited = new Set<string>(),
  depth = 0
): unknown {
  if (depth > MAX_RSC_REF_DEPTH) {
    return undefined;
  }

  if (typeof value === "string") {
    if (value === "$undefined") return undefined;
    if (value === "$NaN" || value === "$Infinity" || value === "$-Infinity") return null;

    const refMatch = value.match(/^\$@?([0-9a-zA-Z]+)$/);
    if (refMatch) {
      const refId = refMatch[1];
      if (chunks.has(refId) && !visited.has(refId)) {
        const nextVisited = new Set(visited);
        nextVisited.add(refId);
        return resolveRscRefs(chunks.get(refId), chunks, nextVisited, depth + 1);
      }
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => {
      const resolved = resolveRscRefs(item, chunks, visited, depth + 1);
      return resolved === undefined ? null : resolved;
    });
  }

  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_RSC_KEYS.has(k)) {
        continue;
      }
      const resolved = resolveRscRefs(v, chunks, visited, depth + 1);
      if (resolved !== undefined) {
        Object.defineProperty(out, k, {
          value: resolved,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
    return out;
  }

  return value;
}

/**
 * Parses Next.js RSC (`text/x-component`) Flight responses, locating chunk `1:{...}` or `1:[...]`
 * and resolving `$<id>` references such as `2:T439,<text>`.
 */
export function parseRscComponentJson<T = unknown>(text: string): T | null {
  if (!text || !text.trim()) return null;

  const chunks = new Map<string, unknown>();
  const buf = Buffer.from(text, "utf8");
  let offset = 0;

  while (offset < buf.length) {
    // Skip leading CR/LF
    while (offset < buf.length && (buf[offset] === 0x0a || buf[offset] === 0x0d)) {
      offset++;
    }
    if (offset >= buf.length) break;

    const colonIdx = buf.indexOf(0x3a, offset); // ':'
    if (colonIdx === -1) break;

    const newlineBeforeColon = buf.indexOf(0x0a, offset);
    if (newlineBeforeColon !== -1 && newlineBeforeColon < colonIdx) {
      offset = newlineBeforeColon + 1;
      continue;
    }

    const chunkId = buf.subarray(offset, colonIdx).toString("utf8").trim();
    if (!/^[0-9a-zA-Z]+$/.test(chunkId)) {
      const nextNl = buf.indexOf(0x0a, offset);
      offset = nextNl === -1 ? buf.length : nextNl + 1;
      continue;
    }

    const payloadStart = colonIdx + 1;

    // Check for RSC text chunk: `T<hexLen>,`
    const prefixSnippet = buf.subarray(payloadStart, Math.min(payloadStart + 32, buf.length)).toString("utf8");
    const textChunkMatch = prefixSnippet.match(/^T([0-9a-fA-F]+),/);

    if (textChunkMatch) {
      const hexLen = Number.parseInt(textChunkMatch[1], 16);
      const textStart = payloadStart + Buffer.byteLength(textChunkMatch[0], "utf8");
      const exactEnd = textStart + hexLen;

      if (
        !Number.isNaN(hexLen) &&
        exactEnd <= buf.length &&
        (exactEnd === buf.length ||
          buf[exactEnd] === 0x0a ||
          (buf[exactEnd] === 0x0d && buf[exactEnd + 1] === 0x0a))
      ) {
        const strVal = buf.subarray(textStart, exactEnd).toString("utf8");
        chunks.set(chunkId, strVal);
        offset = exactEnd + 1;
        continue;
      }

      // Fallback for synthetic/non-exact byte lengths: read until next chunk header or EOF
      let searchPos = textStart;
      let chunkEnd = buf.length;
      while (searchPos < buf.length) {
        const nl = buf.indexOf(0x0a, searchPos);
        if (nl === -1) break;
        const nextLinePreview = buf.subarray(nl + 1, Math.min(nl + 32, buf.length)).toString("utf8");
        if (/^[0-9a-zA-Z]+:/.test(nextLinePreview)) {
          chunkEnd = nl;
          break;
        }
        searchPos = nl + 1;
      }
      let strVal = buf.subarray(textStart, chunkEnd).toString("utf8");
      if (strVal.endsWith("\r")) {
        strVal = strVal.slice(0, -1);
      }
      chunks.set(chunkId, strVal);
      offset = chunkEnd + 1;
      continue;
    }

    // Standard single-line JSON/Flight chunk
    const nextNl = buf.indexOf(0x0a, payloadStart);
    const lineEnd = nextNl === -1 ? buf.length : nextNl;
    const rawLine = buf.subarray(payloadStart, lineEnd).toString("utf8").replace(/\r$/, "").trim();

    if (rawLine.startsWith("{") || rawLine.startsWith("[") || rawLine.startsWith('"')) {
      try {
        chunks.set(chunkId, JSON.parse(rawLine));
      } catch {
        // Ignore non-JSON chunk lines
      }
    }

    offset = lineEnd + 1;
  }

  if (!chunks.has("1")) {
    return null;
  }

  const root = chunks.get("1");
  if (root === null || (typeof root !== "object" && !Array.isArray(root))) {
    return null;
  }

  return resolveRscRefs(root, chunks) as T;
}

async function postRscAction<T = unknown>(
  url: string,
  referer: string,
  action: { actionId: string; stateTree: string },
  bodyPayload: unknown
): Promise<T | null> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        accept: "text/x-component",
        "accept-language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        "content-type": "text/plain;charset=UTF-8",
        "next-action": action.actionId,
        "next-router-state-tree": action.stateTree,
        origin: BPS_SITE_BASE,
        referer,
        "user-agent": DEFAULT_USER_AGENT,
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      if (response.status !== 404) recordSearchFailure();
      return null;
    }
    const text = await response.text();
    return parseRscComponentJson<T>(text);
  } catch {
    recordSearchFailure();
    return null;
  }
}

async function fetchGlobalSearchPage(
  q: string,
  content: "all" | "table" | "publication" | "pressrelease" | "news" | "infographic",
  page: number,
  mfd: string,
  titleOnly: boolean,
  sort: "relevansi" | "terbaru" = "relevansi"
): Promise<BpsSearchResult[]> {
  const url = new URL(BPS_SEARCH_BASE);
  url.searchParams.set("mfd", mfd);
  url.searchParams.set("q", q.trim());
  url.searchParams.set("content", content);
  url.searchParams.set("page", String(page));
  url.searchParams.set("title", titleOnly ? "1" : "0");
  url.searchParams.set("from", "all");
  url.searchParams.set("to", "all");
  url.searchParams.set("sort", sort);

  const reqUrl = url.toString();
  try {
    const res = await fetchWithDedupAndRetry(`se:${reqUrl}`, async () => {
      const response = await fetch(reqUrl, {
        headers: {
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "accept-language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
          "user-agent": DEFAULT_USER_AGENT,
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        return { status: response.status, data: [] as BpsSearchResult[] };
      }
      const html = await response.text();
      const parsed = parseSearchHtml(html);
      const scoped =
        mfd === "all"
          ? parsed
          : parsed.map((item) => ({
              ...item,
              domain: mfd,
            }));
      return { status: response.status, data: scoped };
    });
    if (res.status && res.status >= 400 && res.status !== 404) recordSearchFailure();
    return res.data;
  } catch {
    recordSearchFailure();
    return [];
  }
}

function mergeUniqueSearchResults(
  base: BpsSearchResult[],
  extra: BpsSearchResult[]
): BpsSearchResult[] {
  if (extra.length === 0) return base;
  const seen = new Set(base.map((item) => (item.url || item.title).toLowerCase()));
  return [
    ...base,
    ...extra.filter((item) => {
      const key = (item.url || item.title).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  ];
}

function areAllDatedResultsStale(
  items: BpsSearchResult[],
  explicitYears: number[]
): boolean {
  if (items.length === 0) return false;
  if (explicitYears.some((y) => y < 2020)) return false;
  let datedCount = 0;
  let newestYear = 0;
  for (const item of items) {
    const m = `${item.date ?? ""} ${item.title}`.match(/\b(19\d{2}|20\d{2})\b/g);
    if (!m) continue;
    datedCount++;
    for (const y of m) {
      const n = Number(y);
      if (n > newestYear) newestYear = n;
    }
  }
  return datedCount > 0 && newestYear > 0 && newestYear < 2020;
}

/**
 * Queries `searchengine.web.bps.go.id` (AllStats Search / Deep Search) for BPS content
 * across tables, publications, press releases, news, and infographics, scoped by `mfd` domain.
 * Applies year hygiene, ontology-guided fallback rewriting, recency fallback (`sort=terbaru`),
 * Stage-1 Hybrid Ranking, and Stage-2 Transformer Cross-Encoder Reranking.
 */
export async function globalSearchBps(
  q: string,
  content: "all" | "table" | "publication" | "pressrelease" | "news" | "infographic" = "all",
  page = 1,
  domain = "all",
  titleOnly = false
): Promise<BpsSearchResult[]> {
  const rawDomain = domain.trim().toLowerCase();
  const mfd = /^\d{4}$/.test(rawDomain) ? rawDomain : "all";
  const yearFilter = extractQueryYearFilter(q);
  const effectiveQ = yearFilter.cleanedQuery || q.trim();

  const primary = await fetchGlobalSearchPage(
    effectiveQ,
    content,
    page,
    mfd,
    titleOnly,
    "relevansi"
  );

  const ontology = resolveBpsOntology(q);
  let merged = primary;

  // 1. Ontology fallback for layman/technical phrases when primary missed strong hits
  if (page === 1 && ontology.activated) {
    const fallbackQ = getOntologyFallbackQuery(effectiveQ, ontology, {
      preserveExtraTokens: mfd === "all",
      forceAlternate: primary.length === 0,
    });
    if (fallbackQ) {
      const hasStrongHit = primary.some(
        (item) =>
          scoreTextAgainstOntology(
            `${item.title} ${item.snippet ?? ""} ${item.category ?? ""}`,
            ontology
          ) >= 0.72
      );
      if (!hasStrongHit) {
        const extra = await fetchGlobalSearchPage(
          fallbackQ,
          content,
          page,
          mfd,
          titleOnly,
          "relevansi"
        );
        merged = mergeUniqueSearchResults(merged, extra);
      }
    }
  }

  // 2. Recency supplement: when user did NOT specify a year and `sort=relevansi` lacks
  // fresh current/prior-year hits (or all dated results are stale), supplement with `sort=terbaru`.
  const currentRefYear = Math.max(2026, new Date().getFullYear());
  const recentHitCount =
    yearFilter.explicitYears.length === 0
      ? merged.filter((item) => {
          const ts = extractItemRecencyTimestamp(item);
          return ts > 0 && Math.floor(ts / 10000) >= currentRefYear - 1;
        }).length
      : 0;
  const needsRecencySupplement =
    page === 1 &&
    (areAllDatedResultsStale(merged, yearFilter.explicitYears) ||
      (yearFilter.explicitYears.length === 0 && merged.length > 0 && recentHitCount === 0));

  if (needsRecencySupplement) {
    const newestHits = await fetchGlobalSearchPage(
      effectiveQ,
      content,
      page,
      mfd,
      titleOnly,
      "terbaru"
    );
    merged = mergeUniqueSearchResults(merged, newestHits);
  }

  if (merged.length <= 1) return merged;

  const rankOpts = {
    query: q,
    requestedDomain: mfd,
    ontology,
    explicitYears: yearFilter.explicitYears,
  };
  const stage1 = rankSearchResults(merged, rankOpts);
  return rerankCandidatesWithTransformer(stage1, {
    query: q,
    ontology,
    getStage1: (item) => {
      const b = scoreSearchResultStage1(item, rankOpts);
      return {
        text: `${item.title}. ${item.snippet ?? item.category ?? ""}`,
        heuristicScore: b.heuristicScore,
        recencyScore: b.recencyScore,
        domainTierScore: b.domainTierScore,
      };
    },
  });
}

function extractRscDataList(parsed: unknown): Record<string, unknown>[] {
  if (!parsed) return [];
  if (Array.isArray(parsed)) {
    return parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"));
  }
  if (typeof parsed === "object") {
    const obj = parsed as { data?: unknown };
    if (Array.isArray(obj.data)) {
      if (obj.data.length >= 2 && Array.isArray(obj.data[1])) {
        return obj.data[1].filter(
          (x): x is Record<string, unknown> => Boolean(x && typeof x === "object")
        );
      }
      return obj.data.filter(
        (x): x is Record<string, unknown> => Boolean(x && typeof x === "object" && ("title" in x || "id" in x))
      );
    }
  }
  return [];
}

/**
 * Scrapes statistics tables from `bps.go.id/id/statistics-table` via Next.js RSC action,
 * falling back to `globalSearchBps(..., "table")` if the RSC action returns empty.
 */
export async function scrapeStatisticsTables(
  keyword: string,
  subject?: number
): Promise<
  Array<{
    id: string;
    title: string;
    oldest_period?: number;
    latest_period?: number;
    subject?: string;
    last_update?: string;
    url?: string;
  }>
> {
  const params = new URLSearchParams();
  if (subject !== undefined) params.set("subject", String(subject));
  if (keyword.trim()) params.set("keyword", keyword.trim());
  params.set("sortBy", "date,title");
  params.set("sortOrder", "desc,asc");

  const targetUrl = `${BPS_SITE_BASE}/id/statistics-table?${params.toString()}`;
  const parsed = await postRscAction(targetUrl, targetUrl, RSC_ACTIONS.listStatisticsTables, [
    {
      locale: "id",
      keyword: keyword.trim() || "$undefined",
      subject: subject ?? "$undefined",
      page: 1,
      perpage: 20,
      sortBy: "date,title",
      sortOrder: "desc,asc",
    },
  ]);

  const items = extractRscDataList(parsed);
  if (items.length > 0) {
    return items.map((item) => {
      const id = String(item.id ?? "");
      const title = cleanBpsText(item.title);
      const subjectText = cleanBpsText(item.subject);
      const tsRaw = String(item.tablesource ?? "1");
      const tablesource: "1" | "2" | "3" =
        tsRaw === "2" || tsRaw === "3" ? tsRaw : "1";
      const contentUrl = buildBpsTableUrl({
        id,
        title,
        tablesource,
        domain: "0000",
      });
      return {
        id,
        title,
        ...(item.oldest_period !== undefined ? { oldest_period: Number(item.oldest_period) } : {}),
        ...(item.latest_period !== undefined ? { latest_period: Number(item.latest_period) } : {}),
        ...(subjectText ? { subject: subjectText } : {}),
        ...(item.last_update ? { last_update: String(item.last_update) } : {}),
        ...(contentUrl ? { url: contentUrl } : {}),
      };
    });
  }

  // Fallback to BPS global search engine for tables
  if (keyword.trim()) {
    const searchHits = await globalSearchBps(keyword, "table", 1);
    return searchHits.map((hit, idx) => ({
      id: hit.id ?? `search-tbl-${idx + 1}`,
      title: hit.title,
      ...(hit.category ? { subject: hit.category } : {}),
      ...(hit.date ? { last_update: hit.date } : {}),
      url: hit.url,
    }));
  }

  return [];
}

/**
 * Scrapes publications from `bps.go.id/id/publication` via Next.js RSC action,
 * falling back to `globalSearchBps(..., "publication")` if needed.
 */
export async function scrapePublications(keyword: string): Promise<BpsPublication[]> {
  const encodedKw = encodeURIComponent(keyword.trim());
  const targetUrl = `${BPS_SITE_BASE}/id/publication?keyword=${encodedKw}`;

  const parsed = await postRscAction(targetUrl, targetUrl, RSC_ACTIONS.listPublications, [
    "id",
    {
      page: 1,
      keyword: keyword.trim(),
      sort: "$undefined",
      onlyTitle: true,
      year: "$undefined",
    },
  ]);

  const items = extractRscDataList(parsed);
  if (items.length > 0) {
    return items.map((item) => {
      const pubId = String(item.pub_id ?? item.id ?? "");
      const title = cleanBpsText(item.title);
      const abstract = cleanBpsText(item.abstract);
      const rlDate = item.rl_date ? String(item.rl_date) : undefined;
      const schDate = item.sch_date ? String(item.sch_date) : undefined;
      const pdfUrl = item.pdf ? String(item.pdf) : undefined;
      const coverUrl = normalizeBpsCoverUrl(
        item.cover ?? item.thumbnail,
        "0000",
        BPS_SITE_BASE,
      );
      const officialUrl =
        buildBpsArticleUrl("publication", {
          id: pubId,
          title,
          releaseDate: rlDate ?? schDate,
          domain: "0000",
        }) ?? pdfUrl;

      return {
        pub_id: pubId,
        title,
        domain: "0000",
        ...(abstract ? { abstract } : {}),
        ...(item.kat_no ? { kat_no: String(item.kat_no) } : {}),
        ...(item.issn ? { issn: String(item.issn) } : {}),
        ...(rlDate ? { rl_date: rlDate } : {}),
        ...(item.size ? { size: String(item.size) } : {}),
        ...(pdfUrl ? { pdf: pdfUrl } : {}),
        ...(coverUrl ? { cover: coverUrl } : {}),
        ...(officialUrl ? { officialUrl } : {}),
      };
    });
  }

  if (keyword.trim()) {
    const searchHits = await globalSearchBps(keyword, "publication", 1);
    return searchHits.map((hit, idx) => ({
      pub_id: hit.id ?? `search-pub-${idx + 1}`,
      title: hit.title,
      domain: hit.domain ?? "0000",
      ...(hit.snippet ? { abstract: hit.snippet } : {}),
      ...(hit.date ? { rl_date: hit.date } : {}),
      ...(hit.coverUrl ? { cover: hit.coverUrl } : {}),
      officialUrl: hit.url,
    }));
  }

  return [];
}

/**
 * Scrapes Berita Resmi Statistik (BRS) from `bps.go.id/id/pressrelease` via Next.js RSC action,
 * falling back to `globalSearchBps(..., "pressrelease")` if needed.
 */
export async function scrapePressReleases(keyword: string): Promise<BpsPressRelease[]> {
  const encodedKw = encodeURIComponent(keyword.trim());
  const targetUrl = `${BPS_SITE_BASE}/id/pressrelease?keyword=${encodedKw}`;

  const parsed = await postRscAction(targetUrl, targetUrl, RSC_ACTIONS.listPressReleases, [
    "id",
    {
      page: 1,
      keyword: keyword.trim(),
      month: "$undefined",
      year: "$undefined",
      onlyTitle: false,
      sort: "$undefined",
    },
  ]);

  const items = extractRscDataList(parsed);
  if (items.length > 0) {
    return items.map((item) => {
      const brsId = String(item.brs_id ?? item.id ?? "");
      const title = cleanBpsText(item.title);
      const abstract = cleanBpsText(item.abstract);
      const rlDate = item.rl_date ? String(item.rl_date) : undefined;
      const pdfUrl = item.pdf ? String(item.pdf) : undefined;
      const slideUrl = item.slide ? String(item.slide) : undefined;
      const thumbnailUrl = normalizeBpsCoverUrl(
        item.thumbnail ?? item.cover,
        "0000",
        BPS_SITE_BASE,
      );
      const officialUrl =
        buildBpsArticleUrl("pressrelease", {
          id: brsId,
          title,
          releaseDate: rlDate,
          domain: "0000",
        }) ??
        pdfUrl ??
        slideUrl;

      return {
        brs_id: brsId,
        title,
        domain: "0000",
        ...(abstract ? { abstract } : {}),
        ...(rlDate ? { rl_date: rlDate } : {}),
        ...(item.size ? { size: String(item.size) } : {}),
        ...(pdfUrl ? { pdf: pdfUrl } : {}),
        ...(slideUrl ? { slide: slideUrl } : {}),
        ...(thumbnailUrl ? { thumbnail: thumbnailUrl } : {}),
        ...(officialUrl ? { officialUrl } : {}),
      };
    });
  }

  if (keyword.trim()) {
    const searchHits = await globalSearchBps(keyword, "pressrelease", 1);
    return searchHits.map((hit, idx) => ({
      brs_id: hit.id ?? `search-brs-${idx + 1}`,
      title: hit.title,
      domain: hit.domain ?? "0000",
      ...(hit.snippet ? { abstract: hit.snippet } : {}),
      ...(hit.date ? { rl_date: hit.date } : {}),
      ...(hit.coverUrl ? { thumbnail: hit.coverUrl } : {}),
      officialUrl: hit.url,
    }));
  }

  return [];
}

/**
 * Scrapes the BPS Advance Release Calendar (ARC) from `bps.go.id/id/arc`.
 */
export async function scrapeReleaseCalendar(
  year?: string
): Promise<
  Array<{ id: string; title: string; type: string; date: string; url: string; status: string }>
> {
  const targetYear = year?.trim() || String(new Date().getFullYear());
  const targetUrl = `${BPS_SITE_BASE}/id/arc`;

  const parsed = await postRscAction(targetUrl, targetUrl, RSC_ACTIONS.getReleaseCalendar, [
    "id",
    targetYear,
  ]);

  const items = extractRscDataList(parsed);
  return items.map((item, idx) => ({
    id: String(item.id ?? idx + 1),
    title: String(item.title ?? "").trim(),
    type: String(item.type ?? ""),
    date: String(item.date ?? ""),
    url: item.url ? normalizeAbsoluteBpsUrl(String(item.url)) : targetUrl,
    status: String(item.status ?? ""),
  }));
}
