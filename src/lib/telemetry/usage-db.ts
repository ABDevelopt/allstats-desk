/**
 * Server-Only SQLite Store for Privacy-Preserving Usage Telemetry
 * (Visits, Masked Search Keywords, and User Feedback).
 *
 * UU PDP / UU Statistik invariants:
 * - Zero raw IP addresses: stores only daily-rotated HMAC-SHA256 `visitor_hash`.
 * - Automatic masking of NIK (16 digits), emails, and phone numbers in logged queries.
 * - Never imported by client components (Node 24 built-in `node:sqlite`).
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const MAX_QUERY_CHARS = 200;
const MAX_RESPONSE_CHARS = 1500;
const MAX_PATH_CHARS = 120;
const MAX_REFERRER_CHARS = 120;
const DEFAULT_RETENTION_DAYS = 90;

export interface VisitRecordInput {
  visitorHash: string;
  path: string;
  referrerHost?: string;
  deviceGroup: "desktop" | "mobile" | "bot" | "other";
}

export interface SearchLogInput {
  visitorHash: string;
  messageId?: string;
  query: string;
  responseText?: string;
  domainCode?: string;
  mode?: string;
  activeSkill?: string;
  durationMs?: number;
  tableCount?: number;
  status: "ok" | "error" | "aborted";
}

export interface FeedbackLogInput {
  visitorHash: string;
  messageId: string;
  rating: "like" | "dislike";
  query?: string;
  mode?: string;
  activeSkill?: string;
}

export interface UsageSummary {
  available: boolean;
  days: number;
  totals: {
    visits: number;
    uniqueVisitors: number;
    searches: number;
    errorSearches: number;
    avgDurationMs: number;
    p95DurationMs: number;
    likes: number;
    dislikes: number;
  };
  topKeywords: Array<{ keyword: string; count: number }>;
  topPaths: Array<{ path: string; count: number }>;
  recentVisits: Array<{
    id: number;
    path: string;
    deviceGroup: string;
    referrerHost: string | null;
    createdAt: number;
  }>;
  recentSearches: Array<{
    id: number;
    messageId: string | null;
    queryText: string;
    responseText: string | null;
    feedback: "like" | "dislike" | null;
    domainCode: string | null;
    mode: string | null;
    activeSkill: string | null;
    durationMs: number | null;
    tableCount: number;
    status: string;
    createdAt: number;
  }>;
  recentFeedback: Array<{
    id: number;
    rating: "like" | "dislike";
    queryText: string | null;
    mode: string | null;
    activeSkill: string | null;
    createdAt: number;
  }>;
}

let cachedUsageDb: { dbPath: string; db: DatabaseSync } | null = null;

export function resolveUsageDbPath(): string {
  const explicit = process.env.USAGE_DB_PATH?.trim();
  if (explicit) return path.resolve(explicit);
  return path.join(process.cwd(), "data", "telemetry", "usage.sqlite");
}

function initUsageSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitor_hash TEXT NOT NULL,
      path TEXT NOT NULL,
      referrer_host TEXT,
      device_group TEXT NOT NULL DEFAULT 'other',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_visits_created ON visits(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_visits_path ON visits(path);

    CREATE TABLE IF NOT EXISTS search_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitor_hash TEXT NOT NULL,
      message_id TEXT,
      query_text TEXT NOT NULL,
      response_text TEXT,
      domain_code TEXT,
      mode TEXT,
      active_skill TEXT,
      duration_ms INTEGER,
      table_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ok',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_search_created ON search_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_search_query ON search_logs(query_text);

    CREATE TABLE IF NOT EXISTS feedback_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitor_hash TEXT NOT NULL,
      message_id TEXT NOT NULL,
      rating TEXT NOT NULL,
      query_text TEXT,
      mode TEXT,
      active_skill TEXT,
      created_at INTEGER NOT NULL,
      UNIQUE(visitor_hash, message_id)
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback_logs(created_at DESC);
  `);

  // Safe idempotent column migration for existing usage.sqlite databases
  const cols = new Set(
    (db.prepare("PRAGMA table_info(search_logs)").all() as Array<{ name: string }>).map(
      (c) => c.name,
    ),
  );
  if (!cols.has("message_id")) {
    db.exec("ALTER TABLE search_logs ADD COLUMN message_id TEXT");
  }
  if (!cols.has("response_text")) {
    db.exec("ALTER TABLE search_logs ADD COLUMN response_text TEXT");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_search_msg ON search_logs(visitor_hash, message_id)");
}

function getUsageDb(): DatabaseSync | null {
  const dbPath = resolveUsageDbPath();
  if (cachedUsageDb && cachedUsageDb.dbPath === dbPath) {
    return cachedUsageDb.db;
  }
  if (cachedUsageDb) {
    try {
      cachedUsageDb.db.close();
    } catch {
      // Ignore close errors while switching paths
    }
    cachedUsageDb = null;
  }
  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    initUsageSchema(db);
    cachedUsageDb = { dbPath, db };
    return db;
  } catch {
    return null;
  }
}

/**
 * Normalizes and masks obvious PII patterns (emails, 16-digit NIK, phone numbers)
 * before storing search keywords or feedback snippets.
 */
export function maskQueryPii(raw: string, maxChars = MAX_QUERY_CHARS): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  return collapsed
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\b\d{16}\b/g, "[nik]")
    .replace(/(?:\+62|62|0)8\d{7,11}\b/g, "[telp]")
    .slice(0, maxChars);
}

export function classifyUserAgent(
  ua: string | null | undefined,
): "desktop" | "mobile" | "bot" | "other" {
  const s = (ua ?? "").toLowerCase();
  if (!s) return "other";
  if (/(?:bot|crawler|spider|lighthouse|headlesschrome|curl|wget)/i.test(s)) return "bot";
  if (/(?:android|iphone|ipad|ipod|mobile|opera mini|iemobile)/i.test(s)) return "mobile";
  if (/(?:windows|macintosh|linux|x11|cros)/i.test(s)) return "desktop";
  return "other";
}

export function sanitizeVisitPath(rawPath: string): string {
  const trimmed = rawPath.split("?")[0]?.split("#")[0]?.trim() || "/";
  if (!trimmed.startsWith("/")) return "/";
  return trimmed.slice(0, MAX_PATH_CHARS);
}

export function sanitizeReferrerHost(rawReferrer: string | undefined): string | undefined {
  if (!rawReferrer) return undefined;
  try {
    const parsed = new URL(rawReferrer);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return parsed.hostname.toLowerCase().slice(0, MAX_REFERRER_CHARS) || undefined;
  } catch {
    return undefined;
  }
}

export function recordVisitDb(input: VisitRecordInput): boolean {
  const db = getUsageDb();
  if (!db) return false;
  try {
    db.prepare(
      `INSERT INTO visits (visitor_hash, path, referrer_host, device_group, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(
      input.visitorHash.slice(0, 32),
      sanitizeVisitPath(input.path),
      input.referrerHost?.slice(0, MAX_REFERRER_CHARS) ?? null,
      input.deviceGroup,
      Date.now(),
    );
    return true;
  } catch {
    return false;
  }
}

export function recordSearchDb(input: SearchLogInput): boolean {
  const db = getUsageDb();
  if (!db) return false;
  const masked = maskQueryPii(input.query, MAX_QUERY_CHARS);
  if (!masked) return false;
  const maskedResponse = input.responseText
    ? maskQueryPii(input.responseText, MAX_RESPONSE_CHARS)
    : "";
  try {
    db.prepare(
      `INSERT INTO search_logs (
         visitor_hash, message_id, query_text, response_text, domain_code, mode, active_skill,
         duration_ms, table_count, status, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.visitorHash.slice(0, 32),
      input.messageId ? input.messageId.slice(0, 128) : null,
      masked,
      maskedResponse || null,
      input.domainCode ? input.domainCode.slice(0, 16) : null,
      input.mode ? input.mode.slice(0, 32) : null,
      input.activeSkill ? input.activeSkill.slice(0, 32) : null,
      typeof input.durationMs === "number" && Number.isFinite(input.durationMs)
        ? Math.max(0, Math.round(input.durationMs))
        : null,
      typeof input.tableCount === "number" && Number.isFinite(input.tableCount)
        ? Math.max(0, Math.round(input.tableCount))
        : 0,
      input.status,
      Date.now(),
    );
    return true;
  } catch {
    return false;
  }
}

export function recordFeedbackDb(input: FeedbackLogInput): boolean {
  const db = getUsageDb();
  if (!db) return false;
  const maskedQuery = input.query ? maskQueryPii(input.query) : "";
  try {
    db.prepare(
      `INSERT INTO feedback_logs (
         visitor_hash, message_id, rating, query_text, mode, active_skill, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(visitor_hash, message_id) DO UPDATE SET
         rating = excluded.rating,
         query_text = COALESCE(excluded.query_text, feedback_logs.query_text),
         mode = COALESCE(excluded.mode, feedback_logs.mode),
         active_skill = COALESCE(excluded.active_skill, feedback_logs.active_skill),
         created_at = excluded.created_at`,
    ).run(
      input.visitorHash.slice(0, 32),
      input.messageId.slice(0, 128),
      input.rating,
      maskedQuery || null,
      input.mode ? input.mode.slice(0, 32) : null,
      input.activeSkill ? input.activeSkill.slice(0, 32) : null,
      Date.now(),
    );
    return true;
  } catch {
    return false;
  }
}

export function deleteFeedbackDb(visitorHash: string, messageId: string): boolean {
  const db = getUsageDb();
  if (!db) return false;
  try {
    const res = db
      .prepare("DELETE FROM feedback_logs WHERE visitor_hash = ? AND message_id = ?")
      .run(visitorHash.slice(0, 32), messageId.slice(0, 128));
    return Number(res.changes ?? 0) > 0;
  } catch {
    return false;
  }
}

export function pruneUsageDb(retentionDays = DEFAULT_RETENTION_DAYS): number {
  const db = getUsageDb();
  if (!db) return 0;
  const cutoff = Date.now() - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;
  try {
    let deleted = 0;
    deleted += Number(db.prepare("DELETE FROM visits WHERE created_at < ?").run(cutoff).changes ?? 0);
    deleted += Number(db.prepare("DELETE FROM search_logs WHERE created_at < ?").run(cutoff).changes ?? 0);
    deleted += Number(db.prepare("DELETE FROM feedback_logs WHERE created_at < ?").run(cutoff).changes ?? 0);
    return deleted;
  } catch {
    return 0;
  }
}

export function getUsageSummaryDb(days = 30): UsageSummary {
  const windowDays = Math.max(1, Math.min(365, Math.round(days)));
  const db = getUsageDb();
  if (!db) {
    return {
      available: false,
      days: windowDays,
      totals: {
        visits: 0,
        uniqueVisitors: 0,
        searches: 0,
        errorSearches: 0,
        avgDurationMs: 0,
        p95DurationMs: 0,
        likes: 0,
        dislikes: 0,
      },
      topKeywords: [],
      topPaths: [],
      recentVisits: [],
      recentSearches: [],
      recentFeedback: [],
    };
  }

  const since = Date.now() - windowDays * 24 * 60 * 60 * 1000;

  try {
    const visitTotals = db
      .prepare(
        `SELECT COUNT(*) AS total, COUNT(DISTINCT visitor_hash) AS uniq
         FROM visits WHERE created_at >= ?`,
      )
      .get(since) as Record<string, unknown>;

    const searchTotals = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errs,
                COALESCE(AVG(duration_ms), 0) AS avg_ms
         FROM search_logs WHERE created_at >= ?`,
      )
      .get(since) as Record<string, unknown>;

    const durationRows = db
      .prepare(
        `SELECT duration_ms FROM search_logs
         WHERE created_at >= ? AND duration_ms IS NOT NULL
         ORDER BY duration_ms ASC`,
      )
      .all(since) as Array<{ duration_ms: number }>;
    const p95DurationMs =
      durationRows.length > 0
        ? Number(durationRows[Math.min(durationRows.length - 1, Math.floor(durationRows.length * 0.95))]?.duration_ms ?? 0)
        : 0;

    const feedbackTotals = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN rating = 'like' THEN 1 ELSE 0 END), 0) AS likes,
                COALESCE(SUM(CASE WHEN rating = 'dislike' THEN 1 ELSE 0 END), 0) AS dislikes
         FROM feedback_logs WHERE created_at >= ?`,
      )
      .get(since) as Record<string, unknown>;

    const topKeywords = (
      db
        .prepare(
          `SELECT LOWER(query_text) AS kw, COUNT(*) AS cnt
           FROM search_logs WHERE created_at >= ?
           GROUP BY kw ORDER BY cnt DESC, kw ASC LIMIT 15`,
        )
        .all(since) as Array<{ kw: string; cnt: number }>
    ).map((r) => ({ keyword: r.kw, count: Number(r.cnt) }));

    const topPaths = (
      db
        .prepare(
          `SELECT path, COUNT(*) AS cnt
           FROM visits WHERE created_at >= ?
           GROUP BY path ORDER BY cnt DESC LIMIT 10`,
        )
        .all(since) as Array<{ path: string; cnt: number }>
    ).map((r) => ({ path: r.path, count: Number(r.cnt) }));

    const recentVisits = (
      db
        .prepare(
          `SELECT id, path, device_group, referrer_host, created_at
           FROM visits WHERE created_at >= ?
           ORDER BY created_at DESC LIMIT 40`,
        )
        .all(since) as Array<Record<string, unknown>>
    ).map((r) => ({
      id: Number(r.id),
      path: String(r.path ?? "/"),
      deviceGroup: String(r.device_group ?? "other"),
      referrerHost: typeof r.referrer_host === "string" ? r.referrer_host : null,
      createdAt: Number(r.created_at),
    }));

    const recentSearches = (
      db
        .prepare(
          `SELECT s.id, s.message_id, s.query_text, s.response_text, s.domain_code, s.mode,
                  s.active_skill, s.duration_ms, s.table_count, s.status, s.created_at,
                  f.rating AS feedback_rating
           FROM search_logs s
           LEFT JOIN feedback_logs f
             ON f.visitor_hash = s.visitor_hash
            AND f.message_id = s.message_id
            AND s.message_id IS NOT NULL
           WHERE s.created_at >= ?
           ORDER BY s.created_at DESC
           LIMIT 50`,
        )
        .all(since) as Array<Record<string, unknown>>
    ).map((r) => ({
      id: Number(r.id),
      messageId: typeof r.message_id === "string" ? r.message_id : null,
      queryText: String(r.query_text ?? ""),
      responseText: typeof r.response_text === "string" ? r.response_text : null,
      feedback:
        r.feedback_rating === "like"
          ? ("like" as const)
          : r.feedback_rating === "dislike"
            ? ("dislike" as const)
            : null,
      domainCode: typeof r.domain_code === "string" ? r.domain_code : null,
      mode: typeof r.mode === "string" ? r.mode : null,
      activeSkill: typeof r.active_skill === "string" ? r.active_skill : null,
      durationMs: typeof r.duration_ms === "number" ? r.duration_ms : null,
      tableCount: Number(r.table_count ?? 0),
      status: String(r.status ?? "ok"),
      createdAt: Number(r.created_at),
    }));

    const recentFeedback = (
      db
        .prepare(
          `SELECT id, rating, query_text, mode, active_skill, created_at
           FROM feedback_logs WHERE created_at >= ?
           ORDER BY created_at DESC LIMIT 40`,
        )
        .all(since) as Array<Record<string, unknown>>
    ).map((r) => ({
      id: Number(r.id),
      rating: r.rating === "dislike" ? ("dislike" as const) : ("like" as const),
      queryText: typeof r.query_text === "string" ? r.query_text : null,
      mode: typeof r.mode === "string" ? r.mode : null,
      activeSkill: typeof r.active_skill === "string" ? r.active_skill : null,
      createdAt: Number(r.created_at),
    }));

    return {
      available: true,
      days: windowDays,
      totals: {
        visits: Number(visitTotals?.total ?? 0),
        uniqueVisitors: Number(visitTotals?.uniq ?? 0),
        searches: Number(searchTotals?.total ?? 0),
        errorSearches: Number(searchTotals?.errs ?? 0),
        avgDurationMs: Math.round(Number(searchTotals?.avg_ms ?? 0)),
        p95DurationMs: Math.round(p95DurationMs),
        likes: Number(feedbackTotals?.likes ?? 0),
        dislikes: Number(feedbackTotals?.dislikes ?? 0),
      },
      topKeywords,
      topPaths,
      recentVisits,
      recentSearches,
      recentFeedback,
    };
  } catch {
    return {
      available: false,
      days: windowDays,
      totals: {
        visits: 0,
        uniqueVisitors: 0,
        searches: 0,
        errorSearches: 0,
        avgDurationMs: 0,
        p95DurationMs: 0,
        likes: 0,
        dislikes: 0,
      },
      topKeywords: [],
      topPaths: [],
      recentVisits: [],
      recentSearches: [],
      recentFeedback: [],
    };
  }
}

export type DeviceGroupFilter = "all" | "desktop" | "mobile" | "bot" | "other";

export interface VisitLogsFilter {
  days?: number;
  device?: DeviceGroupFilter;
  path?: string;
  search?: string;
  excludeBots?: boolean;
  page?: number;
  pageSize?: number;
}

export interface VisitLogRow {
  id: number;
  /** Pseudonymized 8-char daily-rotated visitor hash prefix (zero raw IP). */
  visitorId: string;
  path: string;
  deviceGroup: string;
  referrerHost: string | null;
  createdAt: number;
}

export interface VisitLogsResult {
  available: boolean;
  days: number;
  totals: {
    visits: number;
    uniqueVisitors: number;
    botVisits: number;
    directVisits: number;
    activeDays: number;
  };
  dailyVisits: Array<{
    date: string;
    visits: number;
    uniqueVisitors: number;
  }>;
  deviceBreakdown: Array<{
    deviceGroup: string;
    count: number;
  }>;
  topPaths: Array<{
    path: string;
    count: number;
    uniqueVisitors: number;
  }>;
  topReferrers: Array<{
    referrerHost: string;
    count: number;
  }>;
  rows: VisitLogRow[];
  totalRows: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const VALID_DEVICE_FILTERS = new Set<DeviceGroupFilter>([
  "all",
  "desktop",
  "mobile",
  "bot",
  "other",
]);

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

function buildUtcDateRange(windowDays: number, nowMs: number): string[] {
  const dates: string[] = [];
  const endDay = new Date(nowMs);
  endDay.setUTCHours(0, 0, 0, 0);
  for (let i = windowDays - 1; i >= 0; i -= 1) {
    const d = new Date(endDay.getTime() - i * 24 * 60 * 60 * 1000);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

/**
 * Returns privacy-preserving visit log analytics and paginated raw visit entries.
 * All date buckets use UTC to align with the daily-rotated HMAC-SHA256 visitor hash.
 */
export function getVisitLogsDb(filter: VisitLogsFilter = {}): VisitLogsResult {
  const windowDays = Math.max(1, Math.min(365, Math.round(filter.days ?? 30)));
  const pageSize = Math.max(1, Math.min(5000, Math.round(filter.pageSize ?? 25)));
  const requestedPage = Math.max(1, Math.round(filter.page ?? 1));
  const device: DeviceGroupFilter =
    filter.device && VALID_DEVICE_FILTERS.has(filter.device) ? filter.device : "all";
  const excludeBots = Boolean(filter.excludeBots);
  const pathFilter = filter.path?.trim() ? sanitizeVisitPath(filter.path) : "";
  const searchFilter = filter.search?.trim().slice(0, 80) ?? "";

  const emptyResult: VisitLogsResult = {
    available: false,
    days: windowDays,
    totals: {
      visits: 0,
      uniqueVisitors: 0,
      botVisits: 0,
      directVisits: 0,
      activeDays: 0,
    },
    dailyVisits: [],
    deviceBreakdown: [],
    topPaths: [],
    topReferrers: [],
    rows: [],
    totalRows: 0,
    page: 1,
    pageSize,
    totalPages: 1,
  };

  const db = getUsageDb();
  if (!db) return emptyResult;

  const nowMs = Date.now();
  const since = nowMs - windowDays * 24 * 60 * 60 * 1000;

  // Base window filter for overview KPIs and breakdowns
  const overviewClauses = ["created_at >= ?"];
  const overviewParams: Array<string | number> = [since];
  if (excludeBots) {
    overviewClauses.push("device_group != 'bot'");
  }
  const overviewWhere = overviewClauses.join(" AND ");

  // Row-level filter (includes device, path, and search term)
  const rowClauses = [...overviewClauses];
  const rowParams: Array<string | number> = [...overviewParams];
  if (device !== "all") {
    rowClauses.push("device_group = ?");
    rowParams.push(device);
  }
  if (pathFilter) {
    rowClauses.push("path = ?");
    rowParams.push(pathFilter);
  }
  if (searchFilter) {
    const pattern = `%${escapeLikePattern(searchFilter.toLowerCase())}%`;
    rowClauses.push(
      "(LOWER(path) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(referrer_host, 'langsung')) LIKE ? ESCAPE '\\' OR LOWER(SUBSTR(visitor_hash, 1, 8)) LIKE ? ESCAPE '\\')",
    );
    rowParams.push(pattern, pattern, pattern);
  }
  const rowWhere = rowClauses.join(" AND ");

  try {
    const totalRow = db
      .prepare(
        `SELECT
           COUNT(*) AS visits,
           COUNT(DISTINCT visitor_hash) AS uniq,
           COALESCE(SUM(CASE WHEN referrer_host IS NULL OR referrer_host = '' THEN 1 ELSE 0 END), 0) AS direct_visits,
           COUNT(DISTINCT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch')) AS active_days
         FROM visits
         WHERE ${overviewWhere}`,
      )
      .get(...overviewParams) as Record<string, unknown>;

    const botRow = db
      .prepare(
        `SELECT COUNT(*) AS bot_visits
         FROM visits
         WHERE created_at >= ? AND device_group = 'bot'`,
      )
      .get(since) as Record<string, unknown>;

    const dailyRaw = db
      .prepare(
        `SELECT
           strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day,
           COUNT(*) AS visits,
           COUNT(DISTINCT visitor_hash) AS uniq
         FROM visits
         WHERE ${overviewWhere}
         GROUP BY day
         ORDER BY day ASC`,
      )
      .all(...overviewParams) as Array<{ day: string; visits: number; uniq: number }>;

    const dailyMap = new Map(
      dailyRaw.map((r) => [
        r.day,
        { visits: Number(r.visits), uniqueVisitors: Number(r.uniq) },
      ]),
    );
    const dailyVisits = buildUtcDateRange(windowDays, nowMs).map((date) => {
      const hit = dailyMap.get(date);
      return {
        date,
        visits: hit?.visits ?? 0,
        uniqueVisitors: hit?.uniqueVisitors ?? 0,
      };
    });

    const deviceBreakdown = (
      db
        .prepare(
          `SELECT device_group, COUNT(*) AS cnt
           FROM visits
           WHERE created_at >= ?
           GROUP BY device_group
           ORDER BY cnt DESC`,
        )
        .all(since) as Array<{ device_group: string; cnt: number }>
    ).map((r) => ({
      deviceGroup: String(r.device_group || "other"),
      count: Number(r.cnt),
    }));

    const topPaths = (
      db
        .prepare(
          `SELECT path, COUNT(*) AS cnt, COUNT(DISTINCT visitor_hash) AS uniq
           FROM visits
           WHERE ${overviewWhere}
           GROUP BY path
           ORDER BY cnt DESC, path ASC
           LIMIT 10`,
        )
        .all(...overviewParams) as Array<{ path: string; cnt: number; uniq: number }>
    ).map((r) => ({
      path: String(r.path ?? "/"),
      count: Number(r.cnt),
      uniqueVisitors: Number(r.uniq),
    }));

    const topReferrers = (
      db
        .prepare(
          `SELECT COALESCE(NULLIF(referrer_host, ''), 'langsung') AS ref_host, COUNT(*) AS cnt
           FROM visits
           WHERE ${overviewWhere}
           GROUP BY ref_host
           ORDER BY cnt DESC, ref_host ASC
           LIMIT 10`,
        )
        .all(...overviewParams) as Array<{ ref_host: string; cnt: number }>
    ).map((r) => ({
      referrerHost: String(r.ref_host || "langsung"),
      count: Number(r.cnt),
    }));

    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM visits WHERE ${rowWhere}`)
      .get(...rowParams) as Record<string, unknown>;
    const totalRows = Number(countRow?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    const safePage = Math.min(requestedPage, totalPages);
    const offset = (safePage - 1) * pageSize;

    const rows = (
      db
        .prepare(
          `SELECT id, SUBSTR(visitor_hash, 1, 8) AS visitor_id, path, device_group, referrer_host, created_at
           FROM visits
           WHERE ${rowWhere}
           ORDER BY created_at DESC, id DESC
           LIMIT ? OFFSET ?`,
        )
        .all(...rowParams, pageSize, offset) as Array<Record<string, unknown>>
    ).map((r) => ({
      id: Number(r.id),
      visitorId: String(r.visitor_id ?? ""),
      path: String(r.path ?? "/"),
      deviceGroup: String(r.device_group ?? "other"),
      referrerHost: typeof r.referrer_host === "string" && r.referrer_host ? r.referrer_host : null,
      createdAt: Number(r.created_at),
    }));

    return {
      available: true,
      days: windowDays,
      totals: {
        visits: Number(totalRow?.visits ?? 0),
        uniqueVisitors: Number(totalRow?.uniq ?? 0),
        botVisits: Number(botRow?.bot_visits ?? 0),
        directVisits: Number(totalRow?.direct_visits ?? 0),
        activeDays: Number(totalRow?.active_days ?? 0),
      },
      dailyVisits,
      deviceBreakdown,
      topPaths,
      topReferrers,
      rows,
      totalRows,
      page: safePage,
      pageSize,
      totalPages,
    };
  } catch {
    return emptyResult;
  }
}

export function resetUsageDbForTest(): void {
  if (cachedUsageDb) {
    try {
      cachedUsageDb.db.close();
    } catch {
      // Ignore close errors during test teardown
    }
    cachedUsageDb = null;
  }
}
