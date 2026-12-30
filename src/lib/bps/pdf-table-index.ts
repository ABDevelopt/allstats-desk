import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { isSafeBpsHttpsUrl } from "../security/url";
import {
  evaluateExtractedTableQuality,
  extractPublicationCatalogAndPrimaryTables,
  isAllowedBpsPdfUrl,
  tokenizeQuery,
} from "./pdf-extractor";
import {
  completePdfJobDb,
  enqueuePdfJobDb,
  failPdfJobDb,
  getPdfTableDbStats,
  getPublicationFromDb,
  resetPdfTableDbForTest,
  savePublicationToDb,
  searchPdfTablesFts,
  type PdfTableSaveMeta,
} from "./pdf-table-db";
import type { BpsPdfTableCatalogItem, BpsTableResult } from "./types";

export { getPdfTableDbStats, searchPdfTablesFts };

const DEFAULT_INDEX_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_MEMORY_ENTRIES = 40;
const MAX_INDEX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per publication index JSON
const MAX_PREINDEX_TABLES = 20;
const MAX_PENDING_QUEUE = 25;
const MAX_FAILED_KEYS = 200;
const MAX_MISSING_DISK_KEYS = 200;
const MISSING_DISK_TTL_MS = 15_000;

export type PdfPreindexStatus = "idle" | "indexing" | "indexed" | "failed";

export interface PdfTableIndexKeyInput {
  officialUrl?: string;
  pubId?: string;
  pdfUrl?: string;
}

export interface PdfTableIndexRecord {
  key: string;
  pubTitle: string;
  domain: string;
  domainName?: string;
  officialUrl?: string;
  totalPages: number;
  summary: string;
  catalog: BpsPdfTableCatalogItem[];
  tables: BpsTableResult[];
  matchedPageNumbers: number[];
  indexedAt: string;
}

export interface PdfTablePreindexJob extends PdfTableIndexKeyInput {
  pdfUrl: string;
  pubTitle: string;
  domain?: string;
  domainName?: string;
  query?: string;
  force?: boolean;
  /** Optional custom runner (for unit tests). */
  runner?: () => Promise<PdfTableIndexRecord | null>;
}

const memoryIndex = new Map<string, PdfTableIndexRecord>();
const missingDiskKeys = new Map<string, number>();
const inFlightKeys = new Set<string>();
const failedKeys = new Map<string, { at: number; message: string }>();
const pendingQueue: PdfTablePreindexJob[] = [];
let activeWorkers = 0;

const FAILED_RETRY_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

function getIndexDir(): string {
  const override = process.env.PDF_TABLE_INDEX_DIR?.trim();
  if (override) return path.resolve(override);
  return path.resolve(process.cwd(), "data", "pdf-table-index");
}

function normalizeUrlForKey(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!isSafeBpsHttpsUrl(trimmed)) return "";
  try {
    const parsed = new URL(trimmed);
    parsed.hash = "";
    // Strip rotating BPS download.php tokens so refreshed URLs share one index entry
    if (parsed.pathname.toLowerCase().endsWith("/download.php")) {
      return `${parsed.origin}${parsed.pathname}`;
    }
    return `${parsed.origin}${parsed.pathname}`.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Computes a stable canonical key for a BPS publication so refreshed `download.php?f=...`
 * tokens still hit the same pre-indexed table cache. Rejects unsafe/non-BPS URLs.
 */
export function buildPdfIndexKey(input: PdfTableIndexKeyInput): string {
  const officialNorm = input.officialUrl ? normalizeUrlForKey(input.officialUrl) : "";
  if (officialNorm && !officialNorm.endsWith("/download.php")) {
    return `url:${officialNorm}`;
  }
  const pubId = input.pubId?.trim();
  if (pubId) {
    return `pub:${pubId.toLowerCase()}`;
  }
  const pdfNorm = input.pdfUrl?.trim();
  if (pdfNorm && isAllowedBpsPdfUrl(pdfNorm)) {
    return `pdf:${createHash("sha256").update(pdfNorm).digest("hex").slice(0, 24)}`;
  }
  return "";
}

function indexFilePathForKey(key: string): string {
  const digest = createHash("sha256").update(key).digest("hex");
  return path.join(getIndexDir(), `${digest}.json`);
}

function storeInMemory(record: PdfTableIndexRecord): void {
  memoryIndex.delete(record.key);
  while (memoryIndex.size >= MAX_MEMORY_ENTRIES) {
    const oldest = memoryIndex.keys().next().value;
    if (!oldest) break;
    memoryIndex.delete(oldest);
  }
  memoryIndex.set(record.key, record);
}

function isFresh(record: PdfTableIndexRecord, now = Date.now()): boolean {
  const ts = Date.parse(record.indexedAt);
  if (!Number.isFinite(ts)) return false;
  return now - ts < DEFAULT_INDEX_TTL_MS;
}

function recordMissingDiskKey(key: string): void {
  missingDiskKeys.delete(key);
  while (missingDiskKeys.size >= MAX_MISSING_DISK_KEYS) {
    const oldest = missingDiskKeys.keys().next().value;
    if (!oldest) break;
    missingDiskKeys.delete(oldest);
  }
  missingDiskKeys.set(key, Date.now());
}

/**
 * Performs an O(1) synchronous lookup in the local PDF table pre-index
 * (in-memory LRU backed by SQLite + legacy JSON auto-migration). Never performs network I/O.
 */
export function getIndexedPdfTables(
  input: PdfTableIndexKeyInput,
): PdfTableIndexRecord | null {
  const key = buildPdfIndexKey(input);
  if (!key) return null;

  const mem = memoryIndex.get(key);
  if (mem && isFresh(mem)) {
    return mem;
  }

  const missingAt = missingDiskKeys.get(key);
  if (missingAt !== undefined && Date.now() - missingAt < MISSING_DISK_TTL_MS) {
    return null;
  }

  const fromDb = getPublicationFromDb(key);
  if (fromDb) {
    missingDiskKeys.delete(key);
    storeInMemory(fromDb);
    return fromDb;
  }

  try {
    const filePath = indexFilePathForKey(key);
    if (!fs.existsSync(filePath)) {
      recordMissingDiskKey(key);
      return null;
    }
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > MAX_INDEX_FILE_BYTES) {
      recordMissingDiskKey(key);
      return null;
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as PdfTableIndexRecord;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.key !== key ||
      !Array.isArray(parsed.tables) ||
      !Array.isArray(parsed.catalog)
    ) {
      recordMissingDiskKey(key);
      return null;
    }
    if (!isFresh(parsed)) {
      recordMissingDiskKey(key);
      return null;
    }
    // Opportunistically migrate legacy JSON index entry into SQLite + FTS5
    savePublicationToDb(parsed, {
      quality: parsed.tables.map(evaluateExtractedTableQuality),
      extractedBy: "deterministic",
    });
    missingDiskKeys.delete(key);
    storeInMemory(parsed);
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Atomically persists a pre-indexed PDF publication record to memory and SQLite FTS5
 * (falling back to atomic JSON only if SQLite is unavailable).
 */
export async function saveIndexedPdfTables(
  record: PdfTableIndexRecord,
  meta?: PdfTableSaveMeta,
): Promise<boolean> {
  if (!record.key) return false;
  const safeOfficialUrl =
    record.officialUrl && isSafeBpsHttpsUrl(record.officialUrl)
      ? record.officialUrl
      : undefined;
  const { officialUrl: _omitOfficial, ...restRecord } = record;
  void _omitOfficial;
  const normalized: PdfTableIndexRecord = {
    ...restRecord,
    ...(safeOfficialUrl ? { officialUrl: safeOfficialUrl } : {}),
    indexedAt: record.indexedAt || new Date().toISOString(),
  };

  const savedToDb = savePublicationToDb(normalized, {
    scannedPdf: meta?.scannedPdf,
    quality: meta?.quality ?? normalized.tables.map(evaluateExtractedTableQuality),
    extractedBy: meta?.extractedBy ?? "deterministic",
  });
  if (savedToDb) {
    storeInMemory(normalized);
    missingDiskKeys.delete(record.key);
    failedKeys.delete(record.key);
    return true;
  }

  let tmpPath = "";
  try {
    const serialized = JSON.stringify(normalized);
    if (Buffer.byteLength(serialized, "utf8") > MAX_INDEX_FILE_BYTES) {
      return false;
    }
    const dir = getIndexDir();
    await fsp.mkdir(dir, { recursive: true });
    const targetPath = indexFilePathForKey(record.key);
    tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(6).toString("hex")}.tmp`;
    await fsp.writeFile(tmpPath, serialized, "utf8");
    await fsp.rename(tmpPath, targetPath);
    tmpPath = "";
    storeInMemory(normalized);
    missingDiskKeys.delete(record.key);
    failedKeys.delete(record.key);
    return true;
  } catch {
    if (tmpPath) {
      await fsp.unlink(tmpPath).catch(() => {});
    }
    return false;
  }
}

/**
 * Merges newly extracted tables (e.g., from an explicit per-page request) into the
 * publication's existing index entry without discarding previously indexed tables.
 */
export async function mergeTablesIntoPdfIndex(options: {
  keyInput: PdfTableIndexKeyInput;
  pubTitle: string;
  domain: string;
  domainName?: string;
  officialUrl?: string;
  totalPages: number;
  incomingTables: BpsTableResult[];
  matchedPageNumbers: number[];
  meta?: PdfTableSaveMeta;
}): Promise<void> {
  const key = buildPdfIndexKey(options.keyInput);
  if (!key || options.incomingTables.length === 0) return;

  const existing = getIndexedPdfTables(options.keyInput);
  const mergedTables = existing ? [...existing.tables] : [];
  for (const tbl of options.incomingTables) {
    const idx = mergedTables.findIndex(
      (item) => item.title.toLowerCase() === tbl.title.toLowerCase(),
    );
    if (idx >= 0) mergedTables[idx] = tbl;
    else mergedTables.push(tbl);
  }

  const pageSet = new Set<number>([
    ...(existing?.matchedPageNumbers ?? []),
    ...options.matchedPageNumbers,
  ]);
  const updatedCatalog = (existing?.catalog ?? []).map((entry) =>
    pageSet.has(entry.pdfPage) ? { ...entry, extracted: true } : entry,
  );

  await saveIndexedPdfTables({
    key,
    pubTitle: existing?.pubTitle || options.pubTitle,
    domain: existing?.domain || options.domain,
    domainName: existing?.domainName || options.domainName,
    officialUrl: existing?.officialUrl || options.officialUrl,
    totalPages: Math.max(existing?.totalPages ?? 0, options.totalPages),
    summary: `Tersedia ${mergedTables.length} tabel terindeks dari publikasi PDF "${
      existing?.pubTitle || options.pubTitle
    }".`,
    catalog: updatedCatalog,
    tables: mergedTables,
    matchedPageNumbers: Array.from(pageSet).sort((a, b) => a - b),
    indexedAt: new Date().toISOString(),
  }, {
    scannedPdf: options.meta?.scannedPdf,
    extractedBy: options.meta?.extractedBy,
    quality: mergedTables.map(evaluateExtractedTableQuality),
  });
}

export function getPdfPreindexStatus(
  input: PdfTableIndexKeyInput,
  options?: { skipDiskCheck?: boolean },
): PdfPreindexStatus {
  const key = buildPdfIndexKey(input);
  if (!key) return "idle";
  if (options?.skipDiskCheck) {
    const mem = memoryIndex.get(key);
    if (mem && isFresh(mem)) return "indexed";
  } else if (getIndexedPdfTables(input)) {
    return "indexed";
  }
  if (inFlightKeys.has(key) || pendingQueue.some((j) => buildPdfIndexKey(j) === key)) {
    return "indexing";
  }
  const fail = failedKeys.get(key);
  if (fail && Date.now() - fail.at < FAILED_RETRY_COOLDOWN_MS) {
    return "failed";
  }
  return "idle";
}

/**
 * Ranks and filters pre-indexed tables for a user search query.
 * Returns all indexed tables when the query has no distinguishing tokens.
 */
export function filterIndexedTablesByQuery(
  tables: BpsTableResult[],
  query: string,
  pubTitle?: string,
): BpsTableResult[] {
  if (tables.length === 0) return [];
  const titleSet = new Set(pubTitle ? tokenizeQuery(pubTitle) : []);
  const allTokens = tokenizeQuery(query);
  const qTokens = allTokens.filter((t) => !titleSet.has(t));
  if (qTokens.length === 0) return tables;

  const scoreByTokens = (tokens: string[]) =>
    tables
      .map((table) => {
        const hay = `${table.title} ${table.headers.join(" ")} ${table.notes ?? ""}`.toLowerCase();
        let score = 0;
        for (const tok of tokens) {
          if (hay.includes(tok)) score += 1;
        }
        return { table, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

  const distinctMatches = scoreByTokens(qTokens);
  if (distinctMatches.length > 0) {
    return distinctMatches.map((entry) => entry.table);
  }

  // Check unexpanded non-year query words so ontology synonym expansion doesn't dilute
  // the match ratio when a topical BRS title mirrors the user's query.
  const rawNonYearTokens = [
    ...new Set(
      query
        .toLowerCase()
        .replace(/[^\p{L}\p{N}-]+/gu, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 3 && !/^\d{4}$/.test(t)),
    ),
  ];
  if (rawNonYearTokens.length === 0) return [];
  const minScore =
    rawNonYearTokens.length === 1 ? 1 : Math.ceil(rawNonYearTokens.length * 0.5);
  return scoreByTokens(rawNonYearTokens)
    .filter((entry) => entry.score >= minScore)
    .map((entry) => entry.table);
}

function recordFailedKey(key: string, message: string): void {
  const now = Date.now();
  for (const [k, entry] of failedKeys) {
    if (now - entry.at >= FAILED_RETRY_COOLDOWN_MS) {
      failedKeys.delete(k);
    }
  }
  failedKeys.delete(key);
  while (failedKeys.size >= MAX_FAILED_KEYS) {
    const oldest = failedKeys.keys().next().value;
    if (!oldest) break;
    failedKeys.delete(oldest);
  }
  failedKeys.set(key, { at: now, message });
}

async function runSingleJob(job: PdfTablePreindexJob): Promise<void> {
  const key = buildPdfIndexKey(job);
  if (!key) return;
  try {
    let record: PdfTableIndexRecord | null = null;
    let saveMeta: PdfTableSaveMeta | undefined;
    if (job.runner) {
      record = await job.runner();
    } else {
      if (!isAllowedBpsPdfUrl(job.pdfUrl)) return;
      const result = await extractPublicationCatalogAndPrimaryTables({
        pdfUrl: job.pdfUrl,
        cacheKey: job.officialUrl || job.pubId || job.pdfUrl,
        pubTitle: job.pubTitle,
        query: job.query || job.pubTitle,
        domain: job.domain || "0000",
        domainName: job.domainName,
        officialUrl: job.officialUrl || job.pdfUrl,
        maxTables: MAX_PREINDEX_TABLES,
        extractAll: true,
        skipGeminiFallback: true,
      });
      saveMeta = {
        scannedPdf: result.scannedPdf,
        quality: result.quality,
        extractedBy: "deterministic",
      };
      record = {
        key,
        pubTitle: job.pubTitle,
        domain: job.domain || "0000",
        ...(job.domainName ? { domainName: job.domainName } : {}),
        ...(job.officialUrl ? { officialUrl: job.officialUrl } : {}),
        totalPages: result.totalPages,
        summary: result.summary,
        catalog: result.catalog,
        tables: result.tables,
        matchedPageNumbers: result.matchedPageNumbers,
        indexedAt: new Date().toISOString(),
      };
    }

    if (record) {
      await saveIndexedPdfTables(record, saveMeta);
      if (!job.runner) completePdfJobDb(key);
    } else {
      recordFailedKey(key, "empty-result");
      if (!job.runner) failPdfJobDb(key, "empty-result");
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    recordFailedKey(key, message);
    if (!job.runner) failPdfJobDb(key, message);
  }
}

function pumpQueue(): void {
  if (activeWorkers >= 1) return;
  const next = pendingQueue.shift();
  if (!next) return;
  const key = buildPdfIndexKey(next);
  if (!key) {
    pumpQueue();
    return;
  }

  activeWorkers += 1;
  inFlightKeys.add(key);

  void runSingleJob(next).finally(() => {
    inFlightKeys.delete(key);
    activeWorkers = Math.max(0, activeWorkers - 1);
    if (pendingQueue.length > 0) {
      setImmediate(pumpQueue);
    }
  });
}

/**
 * Enqueues background PDF table pre-indexing without blocking the caller.
 * Deduplicates identical publications and enforces single-concurrency execution.
 */
export function enqueuePdfTablePreindex(job: PdfTablePreindexJob): PdfPreindexStatus {
  const key = buildPdfIndexKey(job);
  if (!key) return "idle";

  if (!job.force && getIndexedPdfTables(job)) {
    return "indexed";
  }

  if (inFlightKeys.has(key) || pendingQueue.some((j) => buildPdfIndexKey(j) === key)) {
    return "indexing";
  }

  if (!job.force) {
    const fail = failedKeys.get(key);
    if (fail && Date.now() - fail.at < FAILED_RETRY_COOLDOWN_MS) {
      return "failed";
    }
  }

  const isTestEnv = process.env.VITEST === "true" || process.env.NODE_ENV === "test";
  if (isTestEnv && !job.runner) {
    return "indexing";
  }

  if (!job.runner && !isAllowedBpsPdfUrl(job.pdfUrl)) {
    return "idle";
  }

  if (pendingQueue.length >= MAX_PENDING_QUEUE) {
    return "idle";
  }

  if (!job.runner) {
    enqueuePdfJobDb({
      key,
      pdfUrl: job.pdfUrl,
      pubTitle: job.pubTitle,
      domain: job.domain,
      domainName: job.domainName,
      query: job.query,
      officialUrl: job.officialUrl,
      pubId: job.pubId,
      force: job.force,
    });
  }
  pendingQueue.push(job);
  setImmediate(pumpQueue);
  return "indexing";
}

export function evictPdfIndexMemoryKey(key: string): void {
  memoryIndex.delete(key);
  missingDiskKeys.delete(key);
  failedKeys.delete(key);
}

export function resetPdfTableIndexForTest(): void {
  memoryIndex.clear();
  missingDiskKeys.clear();
  inFlightKeys.clear();
  failedKeys.clear();
  pendingQueue.length = 0;
  activeWorkers = 0;
  resetPdfTableDbForTest();
}
