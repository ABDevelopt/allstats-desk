/**
 * Server-Only SQLite + FTS5 Store for Extracted BPS Publication PDF Tables.
 *
 * Uses Node 24 built-in `node:sqlite` (zero new dependencies). Never imported by
 * client components. Stores extracted tables, publication catalog metadata,
 * quality scores, full-text search index (FTS5), and persistent pre-index jobs.
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isSafeBpsHttpsUrl } from "../security/url";
import type { PdfTableQualityReport } from "./pdf-extractor";
import type { PdfTableIndexRecord } from "./pdf-table-index";
import type { BpsPdfTableCatalogItem, BpsTableResult } from "./types";

const DEFAULT_INDEX_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_JOB_ATTEMPTS = 3;
const JOB_RETRY_BACKOFF_MS = 5 * 60 * 1000; // 5 minutes
const FTS_STOP_WORDS = new Set([
  "dan",
  "atau",
  "yang",
  "dari",
  "untuk",
  "pada",
  "di",
  "ke",
  "dengan",
  "tahun",
  "tabel",
  "table",
  "bps",
  "data",
  "and",
  "or",
  "not",
  "near",
]);

export interface PdfTableSaveMeta {
  scannedPdf?: boolean;
  quality?: PdfTableQualityReport[];
  extractedBy?: "deterministic" | "ai";
}

export interface PdfFtsSearchHit {
  pubKey: string;
  pubTitle: string;
  domain: string;
  domainName?: string;
  officialUrl?: string;
  qualityScore?: number;
  isLowConfidence: boolean;
  extractedBy: "deterministic" | "ai";
  rank: number;
  table: BpsTableResult;
}

export interface PdfIndexJobRow {
  pubKey: string;
  pdfUrl: string;
  pubTitle: string;
  domain: string;
  domainName?: string;
  query?: string;
  officialUrl?: string;
  pubId?: string;
  priority: number;
  status: "queued" | "running" | "done" | "failed";
  attempts: number;
  maxAttempts: number;
  lastError?: string;
}

export interface PdfTableDbStats {
  available: boolean;
  dbPath: string;
  publications: number;
  scannedPublications: number;
  tables: number;
  lowConfidenceTables: number;
  catalogEntries: number;
  jobs: {
    queued: number;
    running: number;
    done: number;
    failed: number;
  };
}

interface CachedPdfDb {
  dbPath: string;
  db: DatabaseSync;
}

let cachedDb: CachedPdfDb | null = null;

export function resolvePdfTableDbPath(): string {
  const explicit = process.env.PDF_TABLE_DB_PATH?.trim();
  if (explicit) return path.resolve(explicit);
  const indexDirOverride = process.env.PDF_TABLE_INDEX_DIR?.trim();
  if (indexDirOverride) {
    return path.join(path.resolve(indexDirOverride), "bps-pdf-tables.sqlite");
  }
  return path.join(process.cwd(), "data", "pdf-tables", "bps-pdf-tables.sqlite");
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS publications (
      pub_key TEXT PRIMARY KEY,
      pub_title TEXT NOT NULL,
      domain TEXT NOT NULL,
      domain_name TEXT,
      official_url TEXT,
      total_pages INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      scanned_pdf INTEGER NOT NULL DEFAULT 0,
      matched_pages_json TEXT NOT NULL DEFAULT '[]',
      indexed_at TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_publications_domain ON publications(domain);
    CREATE INDEX IF NOT EXISTS idx_publications_updated ON publications(updated_at DESC);

    CREATE TABLE IF NOT EXISTS pdf_catalog (
      pub_key TEXT NOT NULL,
      seq INTEGER NOT NULL,
      table_number TEXT,
      title TEXT NOT NULL,
      section TEXT,
      printed_page INTEGER,
      pdf_page INTEGER NOT NULL,
      extracted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (pub_key, seq),
      FOREIGN KEY (pub_key) REFERENCES publications(pub_key) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pdf_tables (
      pub_key TEXT NOT NULL,
      table_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      table_number TEXT,
      title TEXT NOT NULL,
      page_start INTEGER,
      page_end INTEGER,
      unit TEXT,
      headers_json TEXT NOT NULL,
      rows_json TEXT NOT NULL,
      notes TEXT,
      quality_score REAL,
      is_low_confidence INTEGER NOT NULL DEFAULT 0,
      extracted_by TEXT NOT NULL DEFAULT 'deterministic',
      official_url TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (pub_key, table_id),
      FOREIGN KEY (pub_key) REFERENCES publications(pub_key) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_pdf_tables_pub_seq ON pdf_tables(pub_key, seq);
    CREATE INDEX IF NOT EXISTS idx_pdf_tables_quality ON pdf_tables(is_low_confidence, quality_score);

    CREATE VIRTUAL TABLE IF NOT EXISTS pdf_tables_fts USING fts5(
      pub_key UNINDEXED,
      table_id UNINDEXED,
      pub_title,
      title,
      headers,
      notes,
      stub_labels,
      tokenize = 'unicode61 remove_diacritics 2'
    );

    CREATE TABLE IF NOT EXISTS pdf_index_jobs (
      pub_key TEXT PRIMARY KEY,
      pdf_url TEXT NOT NULL,
      pub_title TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT '0000',
      domain_name TEXT,
      query TEXT,
      official_url TEXT,
      pub_id TEXT,
      priority INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT ${MAX_JOB_ATTEMPTS},
      last_error TEXT,
      next_retry_at INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pdf_jobs_queue
      ON pdf_index_jobs(status, next_retry_at, priority DESC, created_at ASC);
  `);
}

function getDb(): DatabaseSync | null {
  const dbPath = resolvePdfTableDbPath();
  if (cachedDb && cachedDb.dbPath === dbPath) {
    return cachedDb.db;
  }
  if (cachedDb) {
    try {
      cachedDb.db.close();
    } catch {
      // Ignore close errors while switching db paths
    }
    cachedDb = null;
  }

  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    initSchema(db);
    cachedDb = { dbPath, db };
    return db;
  } catch {
    return null;
  }
}

function parseTableNumber(title: string): string | null {
  const m = /\b(?:Tabel|Table)\s+([0-9]+(?:\.[0-9]+)*[a-zA-Z]?)\b/i.exec(title);
  return m ? m[1] : null;
}

function parsePageRange(title: string): { start: number | null; end: number | null } {
  const m = /\(Hal\.\s*PDF\s+(\d+)(?:\s*[-–]\s*(\d+))?\)/i.exec(title);
  if (!m) return { start: null, end: null };
  const start = Number.parseInt(m[1], 10);
  const end = m[2] ? Number.parseInt(m[2], 10) : start;
  return {
    start: Number.isFinite(start) ? start : null,
    end: Number.isFinite(end) ? end : null,
  };
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildFtsTokens(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !FTS_STOP_WORDS.has(t));
  return Array.from(new Set(tokens)).slice(0, 8);
}

function formatFtsMatchExpression(tokens: string[], mode: "AND" | "OR"): string {
  return tokens.map((t) => `"${t.replace(/"/g, "")}"*`).join(` ${mode} `);
}

function rowToTable(row: Record<string, unknown>, domain: string, domainName?: string): BpsTableResult | null {
  const id = typeof row.table_id === "string" ? row.table_id : "";
  const title = typeof row.title === "string" ? row.title : "";
  if (!id || !title) return null;
  const headers = safeJsonParse<string[]>(row.headers_json, []);
  const rows = safeJsonParse<(string | number | null)[][]>(row.rows_json, []);
  if (!Array.isArray(headers) || headers.length === 0 || !Array.isArray(rows)) {
    return null;
  }
  const unit = typeof row.unit === "string" && row.unit ? row.unit : undefined;
  const notes = typeof row.notes === "string" && row.notes ? row.notes : undefined;
  const rawUrl = typeof row.official_url === "string" ? row.official_url : undefined;
  const officialUrl = rawUrl && isSafeBpsHttpsUrl(rawUrl) ? rawUrl : undefined;

  return {
    id,
    title,
    domain,
    ...(domainName ? { domainName } : {}),
    source: "publication-pdf",
    ...(unit ? { unit } : {}),
    headers,
    rows,
    ...(notes ? { notes } : {}),
    ...(officialUrl ? { officialUrl } : {}),
  };
}

/**
 * Loads a fresh pre-indexed publication record from SQLite. Returns `null` if absent or expired.
 */
export function getPublicationFromDb(
  pubKey: string,
  options?: { allowStale?: boolean },
): PdfTableIndexRecord | null {
  if (!pubKey) return null;
  const db = getDb();
  if (!db) return null;

  try {
    const pub = db
      .prepare(
        `SELECT pub_key, pub_title, domain, domain_name, official_url, total_pages, summary,
                matched_pages_json, indexed_at
         FROM publications
         WHERE pub_key = ?`,
      )
      .get(pubKey) as Record<string, unknown> | undefined;
    if (!pub) return null;

    const indexedAt = typeof pub.indexed_at === "string" ? pub.indexed_at : "";
    const ts = Date.parse(indexedAt);
    if (!options?.allowStale && (!Number.isFinite(ts) || Date.now() - ts >= DEFAULT_INDEX_TTL_MS)) {
      return null;
    }

    const domain = typeof pub.domain === "string" ? pub.domain : "0000";
    const domainName = typeof pub.domain_name === "string" && pub.domain_name ? pub.domain_name : undefined;
    const rawOfficial = typeof pub.official_url === "string" ? pub.official_url : undefined;
    const officialUrl = rawOfficial && isSafeBpsHttpsUrl(rawOfficial) ? rawOfficial : undefined;

    const catalogRows = db
      .prepare(
        `SELECT table_number, title, section, printed_page, pdf_page, extracted
         FROM pdf_catalog
         WHERE pub_key = ?
         ORDER BY seq ASC`,
      )
      .all(pubKey) as Array<Record<string, unknown>>;

    const catalog: BpsPdfTableCatalogItem[] = catalogRows.map((c) => ({
      ...(typeof c.table_number === "string" && c.table_number ? { number: c.table_number } : {}),
      title: String(c.title ?? ""),
      ...(typeof c.section === "string" && c.section ? { section: c.section } : {}),
      ...(typeof c.printed_page === "number" ? { printedPage: c.printed_page } : {}),
      pdfPage: typeof c.pdf_page === "number" ? c.pdf_page : 1,
      extracted: Boolean(c.extracted),
    }));

    const tableRows = db
      .prepare(
        `SELECT table_id, title, unit, headers_json, rows_json, notes, official_url
         FROM pdf_tables
         WHERE pub_key = ?
         ORDER BY seq ASC`,
      )
      .all(pubKey) as Array<Record<string, unknown>>;

    const tables: BpsTableResult[] = [];
    for (const r of tableRows) {
      const tbl = rowToTable(r, domain, domainName);
      if (tbl) tables.push(tbl);
    }

    const matchedPageNumbers = safeJsonParse<number[]>(pub.matched_pages_json, []).filter(
      (n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0,
    );

    return {
      key: pubKey,
      pubTitle: String(pub.pub_title ?? ""),
      domain,
      ...(domainName ? { domainName } : {}),
      ...(officialUrl ? { officialUrl } : {}),
      totalPages: typeof pub.total_pages === "number" ? pub.total_pages : 0,
      summary: String(pub.summary ?? ""),
      catalog,
      tables,
      matchedPageNumbers,
      indexedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Atomically upserts a publication record, its catalog, extracted tables, and FTS5 index rows.
 */
export function savePublicationToDb(
  record: PdfTableIndexRecord,
  meta?: PdfTableSaveMeta,
): boolean {
  if (!record.key) return false;
  const db = getDb();
  if (!db) return false;

  const now = Date.now();
  const safeOfficialUrl =
    record.officialUrl && isSafeBpsHttpsUrl(record.officialUrl) ? record.officialUrl : null;
  const indexedAt = record.indexedAt || new Date(now).toISOString();
  const extractedBy = meta?.extractedBy ?? "deterministic";

  try {
    db.exec("BEGIN");
    db.prepare(
      `INSERT INTO publications (
         pub_key, pub_title, domain, domain_name, official_url, total_pages, summary,
         scanned_pdf, matched_pages_json, indexed_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(pub_key) DO UPDATE SET
         pub_title = excluded.pub_title,
         domain = excluded.domain,
         domain_name = excluded.domain_name,
         official_url = excluded.official_url,
         total_pages = excluded.total_pages,
         summary = excluded.summary,
         scanned_pdf = excluded.scanned_pdf,
         matched_pages_json = excluded.matched_pages_json,
         indexed_at = excluded.indexed_at,
         updated_at = excluded.updated_at`,
    ).run(
      record.key,
      record.pubTitle,
      record.domain,
      record.domainName ?? null,
      safeOfficialUrl,
      record.totalPages,
      record.summary,
      meta?.scannedPdf ? 1 : 0,
      JSON.stringify(record.matchedPageNumbers ?? []),
      indexedAt,
      now,
    );

    db.prepare("DELETE FROM pdf_catalog WHERE pub_key = ?").run(record.key);
    const insertCatalog = db.prepare(
      `INSERT INTO pdf_catalog (pub_key, seq, table_number, title, section, printed_page, pdf_page, extracted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    record.catalog.forEach((entry, seq) => {
      insertCatalog.run(
        record.key,
        seq,
        entry.number ?? null,
        entry.title,
        entry.section ?? null,
        typeof entry.printedPage === "number" ? entry.printedPage : null,
        entry.pdfPage,
        entry.extracted ? 1 : 0,
      );
    });

    db.prepare("DELETE FROM pdf_tables WHERE pub_key = ?").run(record.key);
    db.prepare("DELETE FROM pdf_tables_fts WHERE pub_key = ?").run(record.key);

    const insertTable = db.prepare(
      `INSERT INTO pdf_tables (
         pub_key, table_id, seq, table_number, title, page_start, page_end, unit,
         headers_json, rows_json, notes, quality_score, is_low_confidence, extracted_by,
         official_url, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertFts = db.prepare(
      `INSERT INTO pdf_tables_fts (pub_key, table_id, pub_title, title, headers, notes, stub_labels)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );

    const seenIds = new Set<string>();
    record.tables.forEach((tbl, seq) => {
      const baseId = tbl.id || `tbl-${seq + 1}`;
      const tableId = seenIds.has(baseId) ? `${baseId}-${seq + 1}` : baseId;
      seenIds.add(tableId);
      const { start, end } = parsePageRange(tbl.title);
      const q = meta?.quality?.[seq];
      const safeTableUrl =
        tbl.officialUrl && isSafeBpsHttpsUrl(tbl.officialUrl) ? tbl.officialUrl : safeOfficialUrl;

      insertTable.run(
        record.key,
        tableId,
        seq,
        parseTableNumber(tbl.title),
        tbl.title,
        start,
        end,
        tbl.unit ?? null,
        JSON.stringify(tbl.headers),
        JSON.stringify(tbl.rows),
        tbl.notes ?? null,
        q ? q.score : null,
        q?.isLowConfidence ? 1 : 0,
        extractedBy,
        safeTableUrl,
        now,
      );

      const stubLabels = tbl.rows
        .slice(0, 60)
        .map((r) => String(r[0] ?? "").trim())
        .filter(Boolean)
        .join(" ");

      insertFts.run(
        record.key,
        tableId,
        record.pubTitle,
        tbl.title,
        tbl.headers.join(" "),
        tbl.notes ?? "",
        stubLabels,
      );
    });

    db.exec("COMMIT");
    return true;
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore rollback error
    }
    return false;
  }
}

/**
 * Full-text searches extracted PDF tables across all indexed BPS publications using FTS5.
 */
export function searchPdfTablesFts(
  query: string,
  options?: { domain?: string; limit?: number },
): PdfFtsSearchHit[] {
  const tokens = buildFtsTokens(query);
  if (tokens.length === 0) return [];
  const db = getDb();
  if (!db) return [];

  const limit = Math.max(1, Math.min(50, options?.limit ?? 15));
  const domainFilter =
    options?.domain && /^\d{4}$/.test(options.domain) && options.domain !== "0000"
      ? options.domain
      : null;

  const runMatch = (expr: string): Array<Record<string, unknown>> => {
    const sql = domainFilter
      ? `SELECT t.pub_key, p.pub_title, p.domain, p.domain_name, p.official_url AS pub_official_url,
                t.table_id, t.title, t.unit, t.headers_json, t.rows_json, t.notes, t.official_url,
                t.quality_score, t.is_low_confidence, t.extracted_by, bm25(pdf_tables_fts) AS rank
         FROM pdf_tables_fts
         JOIN pdf_tables t ON t.pub_key = pdf_tables_fts.pub_key AND t.table_id = pdf_tables_fts.table_id
         JOIN publications p ON p.pub_key = t.pub_key
         WHERE pdf_tables_fts MATCH ? AND p.domain = ?
         ORDER BY rank ASC, t.is_low_confidence ASC
         LIMIT ?`
      : `SELECT t.pub_key, p.pub_title, p.domain, p.domain_name, p.official_url AS pub_official_url,
                t.table_id, t.title, t.unit, t.headers_json, t.rows_json, t.notes, t.official_url,
                t.quality_score, t.is_low_confidence, t.extracted_by, bm25(pdf_tables_fts) AS rank
         FROM pdf_tables_fts
         JOIN pdf_tables t ON t.pub_key = pdf_tables_fts.pub_key AND t.table_id = pdf_tables_fts.table_id
         JOIN publications p ON p.pub_key = t.pub_key
         WHERE pdf_tables_fts MATCH ?
         ORDER BY rank ASC, t.is_low_confidence ASC
         LIMIT ?`;
    const stmt = db.prepare(sql);
    return (
      domainFilter ? stmt.all(expr, domainFilter, limit) : stmt.all(expr, limit)
    ) as Array<Record<string, unknown>>;
  };

  try {
    let rows = runMatch(formatFtsMatchExpression(tokens, "AND"));
    if (rows.length === 0 && tokens.length >= 2) {
      rows = runMatch(formatFtsMatchExpression(tokens, "OR"));
    }

    const hits: PdfFtsSearchHit[] = [];
    for (const r of rows) {
      const domain = typeof r.domain === "string" ? r.domain : "0000";
      const domainName = typeof r.domain_name === "string" && r.domain_name ? r.domain_name : undefined;
      const tbl = rowToTable(r, domain, domainName);
      if (!tbl) continue;
      const rawPubUrl = typeof r.pub_official_url === "string" ? r.pub_official_url : undefined;
      hits.push({
        pubKey: String(r.pub_key ?? ""),
        pubTitle: String(r.pub_title ?? ""),
        domain,
        ...(domainName ? { domainName } : {}),
        ...(rawPubUrl && isSafeBpsHttpsUrl(rawPubUrl) ? { officialUrl: rawPubUrl } : {}),
        ...(typeof r.quality_score === "number" ? { qualityScore: r.quality_score } : {}),
        isLowConfidence: Boolean(r.is_low_confidence),
        extractedBy: r.extracted_by === "ai" ? "ai" : "deterministic",
        rank: typeof r.rank === "number" ? r.rank : 0,
        table: tbl,
      });
    }
    return hits;
  } catch {
    return [];
  }
}

/**
 * Computes a numeric queue priority favoring newest BPS publications first
 * (e.g. `2026-12` -> 202612, `2025-02` -> 202502, title-year fallback -> `year * 100`).
 */
export function computePublicationPriority(pub: {
  title?: string;
  rl_date?: string;
}): number {
  const rl = (pub.rl_date ?? "").trim();
  const dateMatch = /^(\d{4})-(\d{2})/.exec(rl);
  if (dateMatch) {
    const year = Number.parseInt(dateMatch[1], 10);
    const month = Number.parseInt(dateMatch[2], 10);
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12) {
      return year * 100 + month;
    }
  }
  const years = (pub.title ?? "").match(/\b(19|20)\d{2}\b/g);
  if (years && years.length > 0) {
    const latestYear = Math.max(...years.map((y) => Number.parseInt(y, 10)));
    if (Number.isFinite(latestYear)) return latestYear * 100;
  }
  return 0;
}

export function enqueuePdfJobDb(job: {
  key: string;
  pdfUrl: string;
  pubTitle: string;
  domain?: string;
  domainName?: string;
  query?: string;
  officialUrl?: string;
  pubId?: string;
  priority?: number;
  force?: boolean;
}): boolean {
  if (!job.key || !job.pdfUrl) return false;
  const db = getDb();
  if (!db) return false;
  const now = Date.now();
  const safeOfficial = job.officialUrl && isSafeBpsHttpsUrl(job.officialUrl) ? job.officialUrl : null;

  try {
    db.prepare(
      `INSERT INTO pdf_index_jobs (
         pub_key, pdf_url, pub_title, domain, domain_name, query, official_url, pub_id,
         priority, status, attempts, max_attempts, last_error, next_retry_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?, NULL, 0, ?, ?)
       ON CONFLICT(pub_key) DO UPDATE SET
         pdf_url = excluded.pdf_url,
         pub_title = excluded.pub_title,
         domain = excluded.domain,
         domain_name = excluded.domain_name,
         query = excluded.query,
         official_url = excluded.official_url,
         pub_id = excluded.pub_id,
         priority = MAX(pdf_index_jobs.priority, excluded.priority),
         status = CASE
           WHEN ? = 1 OR pdf_index_jobs.status IN ('done', 'failed') THEN 'queued'
           ELSE pdf_index_jobs.status
         END,
         attempts = CASE WHEN ? = 1 THEN 0 ELSE pdf_index_jobs.attempts END,
         next_retry_at = CASE WHEN ? = 1 THEN 0 ELSE pdf_index_jobs.next_retry_at END,
         updated_at = excluded.updated_at`,
    ).run(
      job.key,
      job.pdfUrl,
      job.pubTitle,
      job.domain ?? "0000",
      job.domainName ?? null,
      job.query ?? null,
      safeOfficial,
      job.pubId ?? null,
      job.priority ?? 0,
      MAX_JOB_ATTEMPTS,
      now,
      now,
      job.force ? 1 : 0,
      job.force ? 1 : 0,
      job.force ? 1 : 0,
    );
    return true;
  } catch {
    return false;
  }
}

export function claimNextPdfJobDb(): PdfIndexJobRow | null {
  const db = getDb();
  if (!db) return null;
  const now = Date.now();
  try {
    const row = db
      .prepare(
        `SELECT pub_key, pdf_url, pub_title, domain, domain_name, query, official_url, pub_id,
                priority, status, attempts, max_attempts, last_error
         FROM pdf_index_jobs
         WHERE status = 'queued' AND next_retry_at <= ? AND attempts < max_attempts
         ORDER BY priority DESC, created_at ASC
         LIMIT 1`,
      )
      .get(now) as Record<string, unknown> | undefined;
    if (!row) return null;
    const pubKey = String(row.pub_key ?? "");
    const res = db
      .prepare(
        `UPDATE pdf_index_jobs
         SET status = 'running', attempts = attempts + 1, updated_at = ?
         WHERE pub_key = ? AND status = 'queued'`,
      )
      .run(now, pubKey);
    if (!res.changes) return null;
    return {
      pubKey,
      pdfUrl: String(row.pdf_url ?? ""),
      pubTitle: String(row.pub_title ?? ""),
      domain: String(row.domain ?? "0000"),
      ...(typeof row.domain_name === "string" && row.domain_name ? { domainName: row.domain_name } : {}),
      ...(typeof row.query === "string" && row.query ? { query: row.query } : {}),
      ...(typeof row.official_url === "string" && row.official_url ? { officialUrl: row.official_url } : {}),
      ...(typeof row.pub_id === "string" && row.pub_id ? { pubId: row.pub_id } : {}),
      priority: Number(row.priority ?? 0),
      status: "running",
      attempts: Number(row.attempts ?? 0) + 1,
      maxAttempts: Number(row.max_attempts ?? MAX_JOB_ATTEMPTS),
      ...(typeof row.last_error === "string" && row.last_error ? { lastError: row.last_error } : {}),
    };
  } catch {
    return null;
  }
}

export function completePdfJobDb(pubKey: string): void {
  const db = getDb();
  if (!db || !pubKey) return;
  try {
    db.prepare(
      `UPDATE pdf_index_jobs
       SET status = 'done', last_error = NULL, updated_at = ?
       WHERE pub_key = ?`,
    ).run(Date.now(), pubKey);
  } catch {
    // Non-fatal job bookkeeping
  }
}

export function failPdfJobDb(pubKey: string, errorMessage: string): void {
  const db = getDb();
  if (!db || !pubKey) return;
  const now = Date.now();
  try {
    db.prepare(
      `UPDATE pdf_index_jobs
       SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'queued' END,
           last_error = ?,
           next_retry_at = ?,
           updated_at = ?
       WHERE pub_key = ?`,
    ).run(errorMessage.slice(0, 500), now + JOB_RETRY_BACKOFF_MS, now, pubKey);
  } catch {
    // Non-fatal job bookkeeping
  }
}

export function getPdfTableDbStats(): PdfTableDbStats {
  const dbPath = resolvePdfTableDbPath();
  const db = getDb();
  if (!db) {
    return {
      available: false,
      dbPath,
      publications: 0,
      scannedPublications: 0,
      tables: 0,
      lowConfidenceTables: 0,
      catalogEntries: 0,
      jobs: { queued: 0, running: 0, done: 0, failed: 0 },
    };
  }
  try {
    const pubRow = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(scanned_pdf), 0) AS scanned FROM publications`,
      )
      .get() as Record<string, unknown>;
    const tblRow = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(is_low_confidence), 0) AS low_conf FROM pdf_tables`,
      )
      .get() as Record<string, unknown>;
    const catRow = db.prepare(`SELECT COUNT(*) AS total FROM pdf_catalog`).get() as Record<string, unknown>;
    const jobRows = db
      .prepare(`SELECT status, COUNT(*) AS cnt FROM pdf_index_jobs GROUP BY status`)
      .all() as Array<Record<string, unknown>>;

    const jobs = { queued: 0, running: 0, done: 0, failed: 0 };
    for (const r of jobRows) {
      const s = String(r.status ?? "");
      const cnt = Number(r.cnt ?? 0);
      if (s === "queued" || s === "running" || s === "done" || s === "failed") {
        jobs[s] = cnt;
      }
    }

    return {
      available: true,
      dbPath,
      publications: Number(pubRow?.total ?? 0),
      scannedPublications: Number(pubRow?.scanned ?? 0),
      tables: Number(tblRow?.total ?? 0),
      lowConfidenceTables: Number(tblRow?.low_conf ?? 0),
      catalogEntries: Number(catRow?.total ?? 0),
      jobs,
    };
  } catch {
    return {
      available: false,
      dbPath,
      publications: 0,
      scannedPublications: 0,
      tables: 0,
      lowConfidenceTables: 0,
      catalogEntries: 0,
      jobs: { queued: 0, running: 0, done: 0, failed: 0 },
    };
  }
}

export interface PdfPublicationSummaryRow {
  pubKey: string;
  pubTitle: string;
  domain: string;
  domainName?: string;
  officialUrl?: string;
  totalPages: number;
  scannedPdf: boolean;
  indexedAt: string;
  tableCount: number;
  lowConfidenceCount: number;
  aiExtractedCount: number;
  catalogCount: number;
}

export function listIndexedPublicationsDb(limit = 50): PdfPublicationSummaryRow[] {
  const db = getDb();
  if (!db) return [];
  const cap = Math.max(1, Math.min(200, limit));
  try {
    const rows = db
      .prepare(
        `SELECT p.pub_key, p.pub_title, p.domain, p.domain_name, p.official_url,
                p.total_pages, p.scanned_pdf, p.indexed_at,
                COUNT(DISTINCT t.table_id) AS table_count,
                COALESCE(SUM(CASE WHEN t.is_low_confidence = 1 THEN 1 ELSE 0 END), 0) AS low_conf_count,
                COALESCE(SUM(CASE WHEN t.extracted_by = 'ai' THEN 1 ELSE 0 END), 0) AS ai_count,
                (SELECT COUNT(*) FROM pdf_catalog c WHERE c.pub_key = p.pub_key) AS catalog_count
         FROM publications p
         LEFT JOIN pdf_tables t ON t.pub_key = p.pub_key
         GROUP BY p.pub_key
         ORDER BY p.updated_at DESC
         LIMIT ?`,
      )
      .all(cap) as Array<Record<string, unknown>>;

    return rows
      .map((r) => {
        const rawUrl = typeof r.official_url === "string" ? r.official_url : undefined;
        return {
          pubKey: String(r.pub_key ?? ""),
          pubTitle: String(r.pub_title ?? ""),
          domain: String(r.domain ?? "0000"),
          ...(typeof r.domain_name === "string" && r.domain_name ? { domainName: r.domain_name } : {}),
          ...(rawUrl && isSafeBpsHttpsUrl(rawUrl) ? { officialUrl: rawUrl } : {}),
          totalPages: Number(r.total_pages ?? 0),
          scannedPdf: Boolean(r.scanned_pdf),
          indexedAt: String(r.indexed_at ?? ""),
          tableCount: Number(r.table_count ?? 0),
          lowConfidenceCount: Number(r.low_conf_count ?? 0),
          aiExtractedCount: Number(r.ai_count ?? 0),
          catalogCount: Number(r.catalog_count ?? 0),
        };
      })
      .sort((a, b) => {
        const pDiff =
          computePublicationPriority({ title: b.pubTitle }) -
          computePublicationPriority({ title: a.pubTitle });
        return pDiff !== 0 ? pDiff : b.indexedAt.localeCompare(a.indexedAt);
      });
  } catch {
    return [];
  }
}

export function listPdfJobsDb(limit = 50): PdfIndexJobRow[] {
  const db = getDb();
  if (!db) return [];
  const cap = Math.max(1, Math.min(200, limit));
  try {
    const rows = db
      .prepare(
        `SELECT pub_key, pdf_url, pub_title, domain, domain_name, query, official_url, pub_id,
                priority, status, attempts, max_attempts, last_error
         FROM pdf_index_jobs
         ORDER BY CASE status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 WHEN 'failed' THEN 2 ELSE 3 END,
                  updated_at DESC
         LIMIT ?`,
      )
      .all(cap) as Array<Record<string, unknown>>;

    return rows.map((row) => {
      const rawStatus = String(row.status ?? "queued");
      const status: PdfIndexJobRow["status"] =
        rawStatus === "running" || rawStatus === "done" || rawStatus === "failed"
          ? rawStatus
          : "queued";
      return {
        pubKey: String(row.pub_key ?? ""),
        pdfUrl: String(row.pdf_url ?? ""),
        pubTitle: String(row.pub_title ?? ""),
        domain: String(row.domain ?? "0000"),
        ...(typeof row.domain_name === "string" && row.domain_name ? { domainName: row.domain_name } : {}),
        ...(typeof row.query === "string" && row.query ? { query: row.query } : {}),
        ...(typeof row.official_url === "string" && row.official_url ? { officialUrl: row.official_url } : {}),
        ...(typeof row.pub_id === "string" && row.pub_id ? { pubId: row.pub_id } : {}),
        priority: Number(row.priority ?? 0),
        status,
        attempts: Number(row.attempts ?? 0),
        maxAttempts: Number(row.max_attempts ?? MAX_JOB_ATTEMPTS),
        ...(typeof row.last_error === "string" && row.last_error ? { lastError: row.last_error } : {}),
      };
    });
  } catch {
    return [];
  }
}

export function retryFailedPdfJobsDb(): number {
  const db = getDb();
  if (!db) return 0;
  try {
    const res = db
      .prepare(
        `UPDATE pdf_index_jobs
         SET status = 'queued', attempts = 0, next_retry_at = 0, updated_at = ?
         WHERE status = 'failed'`,
      )
      .run(Date.now());
    return Number(res.changes ?? 0);
  } catch {
    return 0;
  }
}

export function deletePublicationFromDb(pubKey: string): boolean {
  if (!pubKey) return false;
  const db = getDb();
  if (!db) return false;
  try {
    db.exec("BEGIN");
    db.prepare("DELETE FROM pdf_tables_fts WHERE pub_key = ?").run(pubKey);
    const res = db.prepare("DELETE FROM publications WHERE pub_key = ?").run(pubKey);
    db.exec("COMMIT");
    return Number(res.changes ?? 0) > 0;
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore rollback error
    }
    return false;
  }
}

export function resetPdfTableDbForTest(): void {
  if (cachedDb) {
    try {
      cachedDb.db.close();
    } catch {
      // Ignore close errors during test teardown
    }
    cachedDb = null;
  }
}
