/**
 * Server-Only Read-Only SQLite + FTS5 Store for Full-Scale BPS Statistical Ontology
 * (Contract B: Tier 1 Authoritative BPS Standards + Tier 2 XKOS Classifications).
 *
 * CRITICAL ARCHITECTURE INVARIANT:
 * - Never imported by client components (uses Node 24 built-in `node:sqlite`).
 * - Never alters Tier 0 `resolveBpsOntology()` or Stage-2 Cross-Encoder weights.
 * - Fails gracefully when `data/ontology/bps-ontology.sqlite` is absent.
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BPS_ONTOLOGY_CONCEPTS,
  getOntologyStats,
  normalizeOntologyText,
  resolveBpsOntology,
} from "./index";
import type {
  ClassificationLookupOptions,
  ClassificationLookupResult,
  ClassificationRecord,
  KnowledgeLookupOptions,
  KnowledgeLookupRecord,
  KnowledgeLookupResult,
  OntologyEntityKind,
  OntologyStoreStats,
  OntologyTier,
} from "./types";

interface CachedDbHandle {
  dbPath: string;
  mtimeMs: number;
  checkedAt: number;
  db: DatabaseSync;
  stats?: OntologyStoreStats;
  classificationSummary?: {
    kbli2025Categories: KbliCategorySummary[];
    kbji2026Groups: KbjiGroupSummary[];
  };
}

let cachedHandle: CachedDbHandle | null = null;
const STAT_CHECK_TTL_MS = 5_000;

function resolveDbPath(): string {
  const envPath = process.env.BPS_ONTOLOGY_DB_PATH?.trim();
  if (envPath) return envPath;
  return path.join(process.cwd(), "data", "ontology", "bps-ontology.sqlite");
}

function openReadOnlyDb(): { db: DatabaseSync; dbPath: string; handle: CachedDbHandle } | null {
  const dbPath = resolveDbPath();
  const now = Date.now();
  if (
    cachedHandle &&
    cachedHandle.dbPath === dbPath &&
    process.env.NODE_ENV !== "test" &&
    now - cachedHandle.checkedAt < STAT_CHECK_TTL_MS
  ) {
    return { db: cachedHandle.db, dbPath, handle: cachedHandle };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(/*turbopackIgnore: true*/ dbPath);
    if (!stat.isFile()) return null;
  } catch {
    return null;
  }

  if (
    cachedHandle &&
    cachedHandle.dbPath === dbPath &&
    cachedHandle.mtimeMs === stat.mtimeMs
  ) {
    cachedHandle.checkedAt = now;
    return { db: cachedHandle.db, dbPath, handle: cachedHandle };
  }

  if (cachedHandle) {
    try {
      cachedHandle.db.close();
    } catch {
      // Ignore close error on stale handle
    }
    cachedHandle = null;
  }

  try {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    cachedHandle = { dbPath, mtimeMs: stat.mtimeMs, checkedAt: now, db };
    return { db, dbPath, handle: cachedHandle };
  } catch {
    return null;
  }
}

/** Closes any open read-only SQLite handle (useful in tests when swapping DB files). */
export function closeOntologySqliteStore(): void {
  if (cachedHandle) {
    try {
      cachedHandle.db.close();
    } catch {
      // Ignore
    }
    cachedHandle = null;
  }
}

function buildFtsMatchQuery(rawQuery: string): string {
  const norm = normalizeOntologyText(rawQuery);
  if (!norm) return "";
  const tokens = norm
    .split(" ")
    .filter((t) => t.length >= 2)
    .slice(0, 8);
  if (tokens.length === 0) return "";
  // Prefix-match longer tokens while quoting each token safely for FTS5
  return tokens
    .map((t) => {
      const safe = t.replace(/"/g, "");
      return safe.length >= 4 ? `"${safe}"*` : `"${safe}"`;
    })
    .join(" AND ");
}

function buildFtsOrQuery(rawQuery: string): string {
  const norm = normalizeOntologyText(rawQuery);
  if (!norm) return "";
  const tokens = norm
    .split(" ")
    .filter((t) => t.length >= 2)
    .slice(0, 8);
  if (tokens.length === 0) return "";
  return tokens
    .map((t) => {
      const safe = t.replace(/"/g, "");
      return safe.length >= 4 ? `"${safe}"*` : `"${safe}"`;
    })
    .join(" OR ");
}

function safeParseJsonArray(val: unknown): string[] {
  if (typeof val !== "string" || !val.trim()) return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function normalizeBm25Score(bm25: number): number {
  // SQLite FTS5 bm25() returns negative numbers where more negative = better match
  const mag = Math.abs(Number.isFinite(bm25) ? bm25 : 0);
  const scaled = 1 - Math.exp(-mag / 6);
  return Math.round(Math.max(0.1, Math.min(0.95, 0.35 + scaled * 0.6)) * 1000) / 1000;
}

/**
 * Contract B: Multi-tier knowledge lookup across Tier 0 (in-memory) + Tier 1/2 (SQLite FTS5).
 * Designed for `resolve_bps_concept` tool, definitional grounding, and `GET /api/ontology`.
 */
export function lookupBpsKnowledge(
  query: string,
  options: KnowledgeLookupOptions = {},
): KnowledgeLookupResult {
  const limit = Math.max(1, Math.min(50, options.limit ?? 8));
  const includeTier0 = options.includeTier0 ?? true;
  const tiersFilter = options.tiers?.length ? new Set(options.tiers) : null;
  const schemesFilter = options.schemes?.length
    ? new Set(options.schemes.map((s) => s.toLowerCase()))
    : null;

  const records: KnowledgeLookupRecord[] = [];
  const seenIds = new Set<string>();

  // 1. Tier 0 in-memory curated core (when permitted by filters)
  if (
    includeTier0 &&
    (!tiersFilter || tiersFilter.has(0)) &&
    (!schemesFilter || schemesFilter.has("bps"))
  ) {
    const tier0 = resolveBpsOntology(query, { maxMatches: Math.min(4, limit) });
    for (const m of tier0.matches) {
      const c = m.concept;
      seenIds.add(c.id);
      records.push({
        id: c.id,
        tier: 0,
        scheme: c.scheme ?? "bps",
        entityKind: c.entityKind ?? "indicator",
        code: c.code ?? null,
        prefLabel: c.prefLabel,
        altLabels: Array.from(new Set([...c.acronyms, ...c.altLabels])),
        definition: c.plainDefinition,
        disambiguation: c.disambiguation ?? null,
        unit: c.unit ?? null,
        measure: c.measure ?? null,
        formula: c.formula ?? null,
        subjectCsa: c.catalogSubjects?.[0] ?? null,
        sourceSurvey: c.sourceSurvey ?? null,
        sourceRegistry: c.provenance?.sourceRegistry ?? "allstats-core",
        externalId: null,
        score: m.score,
      });
    }
  }

  // 2. Tier 1 / Tier 2 SQLite FTS5 store
  const handle = openReadOnlyDb();
  if (!handle) {
    return {
      query,
      storeAvailable: false,
      records: records.slice(0, limit),
    };
  }

  const remaining = limit - records.length;
  if (remaining <= 0) {
    return {
      query,
      storeAvailable: true,
      records: records.slice(0, limit),
    };
  }

  const ftsAnd = buildFtsMatchQuery(query);
  const ftsOr = buildFtsOrQuery(query);
  if (!ftsAnd) {
    return { query, storeAvailable: true, records };
  }

  const { db } = handle;
  const tierClause = tiersFilter
    ? `AND c.tier IN (${Array.from(tiersFilter)
        .filter((t) => Number.isInteger(t))
        .join(",")})`
    : "AND c.tier IN (1, 2)";

  const runSearch = (matchExpr: string, fetchLimit: number) => {
    const sql = `
      SELECT
        c.id, c.tier, c.scheme, c.entity_kind, c.code, c.pref_label,
        c.alt_labels_json, c.definition, c.disambiguation, c.unit,
        c.measure, c.formula, c.subject_csa, c.source_survey,
        c.source_registry, c.external_id,
        bm25(concepts_fts, 4.0, 2.5, 1.5, 1.0) AS rank_score
      FROM concepts_fts
      JOIN concepts c ON c.rowid = concepts_fts.rowid
      WHERE concepts_fts MATCH ?
        ${tierClause}
      ORDER BY c.tier ASC, rank_score ASC
      LIMIT ?
    `;
    try {
      return db.prepare(sql).all(matchExpr, fetchLimit) as Array<Record<string, unknown>>;
    } catch {
      return [];
    }
  };

  let rows = runSearch(ftsAnd, remaining * 3);
  if (rows.length < remaining && ftsOr && ftsOr !== ftsAnd) {
    const fallbackRows = runSearch(ftsOr, remaining * 3);
    const existingRowIds = new Set(rows.map((r) => String(r.id)));
    for (const fr of fallbackRows) {
      if (!existingRowIds.has(String(fr.id))) rows.push(fr);
    }
  }

  for (const row of rows) {
    if (records.length >= limit) break;
    const id = String(row.id ?? "");
    const scheme = String(row.scheme ?? "").toLowerCase();
    if (!id || seenIds.has(id)) continue;
    if (schemesFilter && !schemesFilter.has(scheme)) continue;

    seenIds.add(id);
    records.push({
      id,
      tier: Number(row.tier ?? 1) as OntologyTier,
      scheme: String(row.scheme ?? "sdsn"),
      entityKind: (String(row.entity_kind ?? "indicator") as OntologyEntityKind),
      code: row.code ? String(row.code) : null,
      prefLabel: String(row.pref_label ?? ""),
      altLabels: safeParseJsonArray(row.alt_labels_json),
      definition: String(row.definition ?? ""),
      disambiguation: row.disambiguation ? String(row.disambiguation) : null,
      unit: row.unit ? String(row.unit) : null,
      measure: row.measure ? String(row.measure) : null,
      formula: row.formula ? String(row.formula) : null,
      subjectCsa: row.subject_csa ? String(row.subject_csa) : null,
      sourceSurvey: row.source_survey ? String(row.source_survey) : null,
      sourceRegistry: row.source_registry ? String(row.source_registry) : null,
      externalId: row.external_id ? String(row.external_id) : null,
      score: normalizeBm25Score(Number(row.rank_score ?? 0)),
    });
  }

  return {
    query,
    storeAvailable: true,
    records,
  };
}

/**
 * Detects explicit classification scheme and code patterns in natural queries:
 * - KBLI 2025: "KBLI 05101", "kbli 47112", "kbli kategori K", "kode 47112"
 * - KBJI 2026: "KBJI 8342.01", "kbji 2330", "8342.01"
 * - HS-Code: "HS 1511", "kode hs 2701"
 * - SDSN: "SDS-..."
 */
export function parseClassificationQuery(
  raw: string,
  explicitScheme?: string,
): { scheme: string | null; code: string | null; textQuery: string } {
  const trimmed = raw.trim();
  const forcedScheme = explicitScheme?.trim().toLowerCase() || null;

  // Explicit KBJI 6-digit XXXX.XX
  const kbjiFull = trimmed.match(/\b(?:kbji(?:\s*20\d{2})?\s*)?(\d{4}\.\d{2})\b/i);
  if (kbjiFull) {
    return {
      scheme: forcedScheme ?? "kbji2026",
      code: kbjiFull[1],
      textQuery: trimmed,
    };
  }

  // Explicit KBLI + 2..5 digit code or single letter A..V
  const kbliExplicit = trimmed.match(
    /\bkbli(?:\s*(2025|2020))?\s+(?:kategori\s+|kode\s+)?([A-V]|\d{2,5})\b/i,
  );
  if (kbliExplicit) {
    const year = kbliExplicit[1];
    return {
      scheme: forcedScheme ?? (year === "2020" ? "kbli2020" : "kbli2025"),
      code: kbliExplicit[2].toUpperCase(),
      textQuery: trimmed,
    };
  }

  // Explicit KBJI + 1..4 digit code
  const kbjiExplicit = trimmed.match(
    /\bkbji(?:\s*(2026|2014))?\s+(?:golongan\s+pokok\s+|kode\s+)?(\d{1,4})\b/i,
  );
  if (kbjiExplicit) {
    return {
      scheme: forcedScheme ?? "kbji2026",
      code: kbjiExplicit[2],
      textQuery: trimmed,
    };
  }

  // Explicit HS code
  const hsExplicit = trimmed.match(/\b(?:kode\s+)?hs(?:\s*code)?\s+(\d{2,8})\b/i);
  if (hsExplicit) {
    return {
      scheme: forcedScheme ?? "hs",
      code: hsExplicit[1],
      textQuery: trimmed,
    };
  }

  // Bare code when explicit scheme is supplied (e.g. ?code=K&scheme=kbli2025, ?code=05&scheme=kbli2025, ?code=0&scheme=kbji2026, ?code=1511&scheme=hs)
  if (forcedScheme) {
    if (
      (forcedScheme === "kbli2025" || forcedScheme === "kbli2020") &&
      /^(?:[A-V]|\d{2,5})$/i.test(trimmed)
    ) {
      return { scheme: forcedScheme, code: trimmed.toUpperCase(), textQuery: trimmed };
    }
    if (
      (forcedScheme === "kbji2026" || forcedScheme === "kbji2014") &&
      /^(?:\d{1,4}|\d{4}\.\d{2})$/.test(trimmed)
    ) {
      return { scheme: forcedScheme, code: trimmed, textQuery: trimmed };
    }
    if (forcedScheme === "hs" && /^\d{2,8}$/.test(trimmed)) {
      return { scheme: forcedScheme, code: trimmed, textQuery: trimmed };
    }
  }

  // Bare 5-digit code (KBLI 2025 default when scheme is kbli or unspecified)
  const bareFive = trimmed.match(/^(\d{5})$/);
  if (bareFive) {
    return {
      scheme: forcedScheme ?? "kbli2025",
      code: bareFive[1],
      textQuery: trimmed,
    };
  }

  // Scheme hint without code (text search inside a classification scheme)
  if (!forcedScheme) {
    if (/\bkbli\s*2020\b/i.test(trimmed)) return { scheme: "kbli2020", code: null, textQuery: trimmed.replace(/\bkbli\s*2020\b/gi, "").trim() || trimmed };
    if (/\bkbli(?:\s*2025)?\b/i.test(trimmed)) return { scheme: "kbli2025", code: null, textQuery: trimmed.replace(/\bkbli(?:\s*2025)?\b/gi, "").trim() || trimmed };
    if (/\bkbji(?:\s*2026|\s*2014)?\b/i.test(trimmed)) return { scheme: "kbji2026", code: null, textQuery: trimmed.replace(/\bkbji(?:\s*2026|\s*2014)?\b/gi, "").trim() || trimmed };
    if (/\b(?:kode\s+hs|hs\s*code)\b/i.test(trimmed)) return { scheme: "hs", code: null, textQuery: trimmed.replace(/\b(?:kode\s+hs|hs\s*code)\b/gi, "").trim() || trimmed };
  }

  return { scheme: forcedScheme, code: null, textQuery: trimmed };
}

/**
 * Removes corrupted trailing curriculum dumps found in rare raw KBJI records
 * and caps displayed labels at a readable length.
 */
export function sanitizeClassificationLabel(raw: string): string {
  let clean = raw.replace(/\s+/g, " ").trim();
  const junkIdx = clean.search(/\bA\.\s*PENDIDIKAN\s+MENENGAH\s*:/i);
  if (junkIdx > 0) {
    clean = clean.slice(0, junkIdx).trim();
  }
  if (clean.length > 220) {
    clean = `${clean.slice(0, 217).trimEnd()}...`;
  }
  return clean;
}

function mapClassificationRow(
  row: Record<string, unknown>,
  score: number,
): ClassificationRecord {
  return {
    id: String(row.id ?? ""),
    scheme: String(row.scheme ?? ""),
    code: String(row.code ?? ""),
    level: String(row.level ?? ""),
    depth: Number(row.depth ?? 0),
    parentCode: row.parent_code ? String(row.parent_code) : null,
    label: sanitizeClassificationLabel(String(row.label ?? "")),
    description: row.description ? sanitizeClassificationLabel(String(row.description)) : null,
    correspondsTo: safeParseJsonArray(row.corresponds_to_json),
    score,
  };
}

/**
 * Contract B: Hierarchical XKOS classification lookup (KBLI 2025, KBJI 2026, HS-Code, SDSN Kategori).
 * Supports exact/prefix B-Tree code lookup and FTS5 label search.
 */
export function resolveBpsClassification(
  queryOrCode: string,
  options: ClassificationLookupOptions = {},
): ClassificationLookupResult {
  const limit = Math.max(1, Math.min(200, options.limit ?? 10));
  const includeHierarchy = options.includeHierarchy ?? true;
  const parsed = parseClassificationQuery(queryOrCode, options.scheme);

  const handle = openReadOnlyDb();
  if (!handle) {
    return {
      query: queryOrCode,
      detectedScheme: parsed.scheme,
      detectedCode: parsed.code,
      storeAvailable: false,
      exactMatch: null,
      parent: null,
      children: [],
      matches: [],
    };
  }

  const { db } = handle;
  let exactMatch: ClassificationRecord | null = null;
  let parent: ClassificationRecord | null = null;
  let children: ClassificationRecord[] = [];
  const matches: ClassificationRecord[] = [];

  if (parsed.code) {
    const schemeFilter = parsed.scheme ? "AND scheme = ?" : "";
    const exactParams = parsed.scheme
      ? [parsed.code, parsed.scheme]
      : [parsed.code];
    const exactRow = db
      .prepare(
        `SELECT * FROM classification_items WHERE code = ? ${schemeFilter} ORDER BY depth ASC LIMIT 1`,
      )
      .get(...exactParams) as Record<string, unknown> | undefined;

    if (exactRow) {
      exactMatch = mapClassificationRow(exactRow, 1.0);
      matches.push(exactMatch);

      if (includeHierarchy) {
        if (exactMatch.parentCode) {
          const pRow = db
            .prepare(
              `SELECT * FROM classification_items WHERE scheme = ? AND code = ? LIMIT 1`,
            )
            .get(exactMatch.scheme, exactMatch.parentCode) as
            | Record<string, unknown>
            | undefined;
          if (pRow) parent = mapClassificationRow(pRow, 0.9);
        }
        const cRows = db
          .prepare(
            `SELECT * FROM classification_items WHERE scheme = ? AND parent_code = ? ORDER BY code ASC LIMIT ?`,
          )
          .all(exactMatch.scheme, exactMatch.code, limit) as Array<
          Record<string, unknown>
        >;
        children = cRows.map((r) => mapClassificationRow(r, 0.85));
      }
    } else {
      // Prefix lookup (e.g. "051" -> "05101", "05102"; "8342" -> "8342.01", ...)
      const prefixParams = parsed.scheme
        ? [`${parsed.code}%`, parsed.scheme, limit]
        : [`${parsed.code}%`, limit];
      const prefixRows = db
        .prepare(
          `SELECT * FROM classification_items WHERE code LIKE ? ${schemeFilter} ORDER BY depth ASC, code ASC LIMIT ?`,
        )
        .all(...prefixParams) as Array<Record<string, unknown>>;
      for (const r of prefixRows) {
        matches.push(mapClassificationRow(r, 0.92));
      }
    }
  }

  // Text search fallback via FTS5 when no exact code matched or text search requested
  if (matches.length === 0) {
    const ftsAnd = buildFtsMatchQuery(parsed.textQuery);
    const ftsOr = buildFtsOrQuery(parsed.textQuery);
    const runClassFts = (expr: string) => {
      if (!expr) return [];
      const schemeClause = parsed.scheme ? "AND ci.scheme = ?" : "";
      const params = parsed.scheme ? [expr, parsed.scheme, limit] : [expr, limit];
      try {
        return db
          .prepare(
            `SELECT ci.*, bm25(classification_items_fts, 3.0, 2.0, 1.0) AS rank_score
             FROM classification_items_fts
             JOIN classification_items ci ON ci.rowid = classification_items_fts.rowid
             WHERE classification_items_fts MATCH ? ${schemeClause}
             ORDER BY rank_score ASC
             LIMIT ?`,
          )
          .all(...params) as Array<Record<string, unknown>>;
      } catch {
        return [];
      }
    };

    let rows = runClassFts(ftsAnd);
    if (rows.length === 0 && ftsOr && ftsOr !== ftsAnd) {
      rows = runClassFts(ftsOr);
    }
    for (const r of rows) {
      matches.push(mapClassificationRow(r, normalizeBm25Score(Number(r.rank_score ?? 0))));
    }
  }

  return {
    query: queryOrCode,
    detectedScheme: exactMatch?.scheme ?? parsed.scheme,
    detectedCode: parsed.code,
    storeAvailable: true,
    exactMatch,
    parent,
    children,
    matches: matches.slice(0, limit),
  };
}

/** Paginated listing of Tier 1/2 concepts or classifications for `GET /api/ontology`. */
export function listOntologyRecordsFromStore(options: {
  tier?: "standard" | "classification" | "all";
  scheme?: string;
  limit?: number;
  offset?: number;
}): {
  storeAvailable: boolean;
  total: number;
  limit: number;
  offset: number;
  items: Array<Record<string, unknown>>;
} {
  const limit = Math.max(1, Math.min(200, options.limit ?? 50));
  const offset = Math.max(0, options.offset ?? 0);
  const handle = openReadOnlyDb();
  if (!handle) {
    return { storeAvailable: false, total: 0, limit, offset, items: [] };
  }
  const { db } = handle;
  const scheme = options.scheme?.trim().toLowerCase() || null;

  if (options.tier === "classification" || (scheme && ["kbli2025", "kbli2020", "kbji2026", "kbki2015", "hs", "sdsn_klasifikasi"].includes(scheme))) {
    const where = scheme ? "WHERE scheme = ?" : "";
    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM classification_items ${where}`)
      .get(...(scheme ? [scheme] : [])) as { cnt: number };
    const rows = db
      .prepare(
        `SELECT id, scheme, code, level, depth, parent_code, label, description, corresponds_to_json
         FROM classification_items ${where}
         ORDER BY scheme ASC, code ASC
         LIMIT ? OFFSET ?`,
      )
      .all(...(scheme ? [scheme, limit, offset] : [limit, offset])) as Array<Record<string, unknown>>;
    return {
      storeAvailable: true,
      total: Number(countRow?.cnt ?? 0),
      limit,
      offset,
      items: rows.map((r) => ({
        id: r.id,
        scheme: r.scheme,
        code: r.code,
        level: r.level,
        depth: r.depth,
        parentCode: r.parent_code ?? null,
        label: sanitizeClassificationLabel(String(r.label ?? "")),
        description: r.description ? sanitizeClassificationLabel(String(r.description)) : null,
        correspondsTo: safeParseJsonArray(r.corresponds_to_json),
      })),
    };
  }

  const clauses: string[] = [];
  const params: Array<string | number> = [];
  if (options.tier === "standard") {
    clauses.push("tier = 1");
  }
  if (scheme) {
    clauses.push("scheme = ?");
    params.push(scheme);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM concepts ${where}`)
    .get(...params) as { cnt: number };
  const rows = db
    .prepare(
      `SELECT id, tier, scheme, entity_kind, code, pref_label, alt_labels_json,
              definition, unit, measure, formula, subject_csa, source_survey, source_registry
       FROM concepts ${where}
       ORDER BY tier ASC, id ASC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as Array<Record<string, unknown>>;

  return {
    storeAvailable: true,
    total: Number(countRow?.cnt ?? 0),
    limit,
    offset,
    items: rows.map((r) => ({
      id: r.id,
      tier: r.tier,
      scheme: r.scheme,
      entityKind: r.entity_kind,
      code: r.code ?? null,
      prefLabel: r.pref_label,
      altLabels: safeParseJsonArray(r.alt_labels_json),
      definition: r.definition,
      unit: r.unit ?? null,
      measure: r.measure ?? null,
      formula: r.formula ?? null,
      subjectCsa: r.subject_csa ?? null,
      sourceSurvey: r.source_survey ?? null,
      sourceRegistry: r.source_registry ?? null,
    })),
  };
}

/** Returns combined runtime statistics for Tier 0 in-memory + SQLite Tier 1/2 warehouse. */
export function getOntologyStoreStats(): OntologyStoreStats {
  const coreStats = getOntologyStats();
  const handle = openReadOnlyDb();
  if (!handle) {
    return {
      coreConcepts: coreStats.totalConcepts,
      coreRelations: coreStats.totalRelations,
      sqliteAvailable: false,
      sqlitePath: null,
      version: null,
      builtAt: null,
      totalSqliteConcepts: 0,
      totalClassificationItems: 0,
      byTier: { "0": coreStats.totalConcepts },
      byScheme: { bps: BPS_ONTOLOGY_CONCEPTS.length },
    };
  }

  const { db, dbPath, handle: activeHandle } = handle;
  if (activeHandle.stats) {
    return activeHandle.stats;
  }
  const metaRows = db
    .prepare(`SELECT key, value FROM metadata_manifest`)
    .all() as Array<{ key: string; value: string }>;
  const meta = Object.fromEntries(metaRows.map((r) => [r.key, r.value]));

  const conceptCount = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM concepts`).get() as { cnt: number }
  )?.cnt ?? 0;
  const classCount = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM classification_items`).get() as { cnt: number }
  )?.cnt ?? 0;

  const byTier: Record<string, number> = { "0": coreStats.totalConcepts };
  for (const r of db
    .prepare(`SELECT tier, COUNT(*) AS cnt FROM concepts GROUP BY tier`)
    .all() as Array<{ tier: number; cnt: number }>) {
    byTier[String(r.tier)] = Number(r.cnt);
  }
  if (classCount > 0) {
    byTier["2_classifications"] = Number(classCount);
  }

  const byScheme: Record<string, number> = { bps_core: coreStats.totalConcepts };
  for (const r of db
    .prepare(`SELECT scheme, COUNT(*) AS cnt FROM concepts GROUP BY scheme`)
    .all() as Array<{ scheme: string; cnt: number }>) {
    byScheme[r.scheme] = Number(r.cnt);
  }
  for (const r of db
    .prepare(`SELECT scheme, COUNT(*) AS cnt FROM classification_items GROUP BY scheme`)
    .all() as Array<{ scheme: string; cnt: number }>) {
    byScheme[r.scheme] = Number(r.cnt);
  }

  const computedStats: OntologyStoreStats = {
    coreConcepts: coreStats.totalConcepts,
    coreRelations: coreStats.totalRelations,
    sqliteAvailable: true,
    sqlitePath: dbPath,
    version: meta.version ?? null,
    builtAt: meta.built_at ?? null,
    totalSqliteConcepts: Number(conceptCount),
    totalClassificationItems: Number(classCount),
    byTier,
    byScheme,
  };
  activeHandle.stats = computedStats;
  return computedStats;
}

export interface KbliCategorySummary {
  code: string;
  label: string;
  correspondsTo: string[];
  groups5Digit: number;
}

export interface KbjiGroupSummary {
  code: string;
  label: string;
  jobs6Digit: number;
}

/** Returns top-level KBLI 2025 (22 categories A-V) and KBJI 2026 (10 GP 0-9) summaries for SSR. */
export function getOntologyClassificationSummary(): {
  kbli2025Categories: KbliCategorySummary[];
  kbji2026Groups: KbjiGroupSummary[];
} {
  const handle = openReadOnlyDb();
  if (!handle) {
    return { kbli2025Categories: [], kbji2026Groups: [] };
  }
  const { db, handle: activeHandle } = handle;
  if (activeHandle.classificationSummary) {
    return activeHandle.classificationSummary;
  }
  const kbliRows = db
    .prepare(
      `SELECT code, label, corresponds_to_json,
              (SELECT COUNT(*) FROM classification_items c2
               WHERE c2.scheme='kbli2025' AND c2.depth=5
                 AND c2.parent_code IN (
                   SELECT code FROM classification_items c3
                   WHERE c3.scheme='kbli2025' AND c3.parent_code=ci.code
                 )
              ) AS child_count
       FROM classification_items ci
       WHERE scheme='kbli2025' AND depth=1
       ORDER BY code ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  const kbjiRows = db
    .prepare(
      `SELECT code, label,
              (SELECT COUNT(*) FROM classification_items c2
               WHERE c2.scheme='kbji2026' AND c2.depth=6
                 AND substr(c2.code, 1, 1) = ci.code
              ) AS child_count
       FROM classification_items ci
       WHERE scheme='kbji2026' AND depth=1
       ORDER BY code ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  const summary = {
    kbli2025Categories: kbliRows.map((r) => ({
      code: String(r.code ?? ""),
      label: String(r.label ?? ""),
      correspondsTo: safeParseJsonArray(r.corresponds_to_json),
      groups5Digit: Number(r.child_count ?? 0),
    })),
    kbji2026Groups: kbjiRows.map((r) => ({
      code: String(r.code ?? ""),
      label: String(r.label ?? ""),
      jobs6Digit: Number(r.child_count ?? 0),
    })),
  };
  activeHandle.classificationSummary = summary;
  return summary;
}
