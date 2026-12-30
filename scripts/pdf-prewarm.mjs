/**
 * Pre-warms and maintains the local SQLite + FTS5 PDF Table Database
 * (`data/pdf-tables/bps-pdf-tables.sqlite`).
 *
 * 1. Migrates any legacy `data/pdf-table-index/*.json` entries into SQLite + FTS5.
 * 2. Processes pending jobs in `pdf_index_jobs` (one worker, gentle delay).
 * 3. Optional: fetches & pre-extracts recent publications for selected domains
 *    when `--domains=0000,6400` is passed (uses BPS_API_KEY from `.env.local` if set).
 *
 * Usage:
 *   npm run pdf:prewarm
 *   node scripts/pdf-prewarm.mjs --domains=0000,6400 --limit=5 --delay-ms=1200
 *   node scripts/pdf-prewarm.mjs --migrate-only
 */

import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return {
        url: pathToFileURL(path.join(projectRoot, "node_modules/next/server.js")).href,
        shortCircuit: true,
      };
    }
    let target = null;
    if (specifier.startsWith("@/")) {
      target = path.resolve(projectRoot, "src", specifier.slice(2));
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier) &&
      context.parentURL?.startsWith("file:")
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      target = path.resolve(parentDir, specifier);
    }

    if (target) {
      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        return { url: pathToFileURL(target).href, shortCircuit: true };
      }
      const tsCandidate = `${target}.ts`;
      if (fs.existsSync(tsCandidate)) {
        return { url: pathToFileURL(tsCandidate).href, shortCircuit: true };
      }
      const indexCandidate = path.join(target, "index.ts");
      if (fs.existsSync(indexCandidate)) {
        return { url: pathToFileURL(indexCandidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

function loadLocalEnv() {
  for (const name of [".env.local", ".env"]) {
    const filePath = path.join(projectRoot, name);
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!key || process.env[key] !== undefined) continue;
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  }
}

function parseArgs(argv) {
  const opts = {
    migrateOnly: false,
    domains: [],
    limitPerDomain: 3,
    delayMs: 1200,
    maxTables: 20,
    maxJobs: 20,
  };
  for (const arg of argv) {
    if (arg === "--migrate-only") opts.migrateOnly = true;
    else if (arg.startsWith("--domains=")) {
      opts.domains = arg
        .slice("--domains=".length)
        .split(",")
        .map((d) => d.trim())
        .filter((d) => /^\d{4}$/.test(d));
    } else if (arg.startsWith("--limit=")) {
      const n = Number.parseInt(arg.slice("--limit=".length), 10);
      if (Number.isInteger(n) && n >= 1 && n <= 20) opts.limitPerDomain = n;
    } else if (arg.startsWith("--delay-ms=")) {
      const n = Number.parseInt(arg.slice("--delay-ms=".length), 10);
      if (Number.isInteger(n) && n >= 0 && n <= 15000) opts.delayMs = n;
    } else if (arg.startsWith("--max-jobs=")) {
      const n = Number.parseInt(arg.slice("--max-jobs=".length), 10);
      if (Number.isInteger(n) && n >= 0 && n <= 100) opts.maxJobs = n;
    }
  }
  return opts;
}

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

loadLocalEnv();
const opts = parseArgs(process.argv.slice(2));

const extractor = await import(
  pathToFileURL(path.join(projectRoot, "src/lib/bps/pdf-extractor.ts")).href
);
const pdfIndex = await import(
  pathToFileURL(path.join(projectRoot, "src/lib/bps/pdf-table-index.ts")).href
);
const pdfDb = await import(
  pathToFileURL(path.join(projectRoot, "src/lib/bps/pdf-table-db.ts")).href
);

// 1. Migrate legacy JSON index entries into SQLite + FTS5
const legacyDir = process.env.PDF_TABLE_INDEX_DIR?.trim()
  ? path.resolve(process.env.PDF_TABLE_INDEX_DIR.trim())
  : path.join(projectRoot, "data", "pdf-table-index");

let migrated = 0;
let skippedLegacy = 0;
if (fs.existsSync(legacyDir)) {
  const files = fs.readdirSync(legacyDir).filter((f) => f.endsWith(".json"));
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(legacyDir, file), "utf8"));
      if (
        !parsed ||
        typeof parsed !== "object" ||
        typeof parsed.key !== "string" ||
        !Array.isArray(parsed.tables) ||
        !Array.isArray(parsed.catalog)
      ) {
        skippedLegacy += 1;
        continue;
      }
      const existing = pdfDb.getPublicationFromDb(parsed.key, { allowStale: true });
      if (existing) {
        skippedLegacy += 1;
        continue;
      }
      const ok = pdfDb.savePublicationToDb(parsed, {
        quality: parsed.tables.map(extractor.evaluateExtractedTableQuality),
        extractedBy: "deterministic",
      });
      if (ok) migrated += 1;
      else skippedLegacy += 1;
    } catch {
      skippedLegacy += 1;
    }
  }
}

console.log(`Legacy JSON migration: migrated=${migrated}, skipped=${skippedLegacy}`);

// 2. Optionally discover & enqueue recent BPS publications for selected domains
let enqueued = 0;
if (!opts.migrateOnly && opts.domains.length > 0) {
  const webapi = await import(
    pathToFileURL(path.join(projectRoot, "src/lib/bps/webapi.ts")).href
  );
  for (const domain of opts.domains) {
    try {
      const pubs = await webapi.listPublications(domain, "Dalam Angka", 1);
      const sortedPubs = (Array.isArray(pubs) ? [...pubs] : []).sort(
        (a, b) =>
          pdfDb.computePublicationPriority(b) - pdfDb.computePublicationPriority(a),
      );
      for (const pub of sortedPubs.slice(0, opts.limitPerDomain)) {
        if (!pub?.pdf || !extractor.isAllowedBpsPdfUrl(pub.pdf)) continue;
        const key = pdfIndex.buildPdfIndexKey({
          officialUrl: pub.officialUrl,
          pubId: pub.pub_id,
          pdfUrl: pub.pdf,
        });
        if (!key || pdfDb.getPublicationFromDb(key)) continue;
        const queued = pdfDb.enqueuePdfJobDb({
          key,
          pdfUrl: pub.pdf,
          pubTitle: pub.title || `Publikasi BPS ${domain}`,
          domain,
          domainName: pub.domainName,
          query: pub.title || "Dalam Angka",
          officialUrl: pub.officialUrl,
          pubId: pub.pub_id,
          priority: pdfDb.computePublicationPriority(pub),
        });
        if (queued) enqueued += 1;
      }
    } catch (err) {
      console.error(`Domain ${domain} discovery failed:`, err instanceof Error ? err.message : String(err));
    }
  }
  console.log(`Discovered & queued publications: ${enqueued}`);
}

// 3. Drain persistent queue (1 worker at a time with gentle delay)
let processed = 0;
let succeeded = 0;
let failed = 0;
if (!opts.migrateOnly && opts.maxJobs > 0) {
  while (processed < opts.maxJobs) {
    const job = pdfDb.claimNextPdfJobDb();
    if (!job) break;
    processed += 1;
    const t0 = performance.now();
    try {
      const result = await extractor.extractPublicationCatalogAndPrimaryTables({
        pdfUrl: job.pdfUrl,
        cacheKey: job.officialUrl || job.pubId || job.pdfUrl,
        pubTitle: job.pubTitle,
        query: job.query || job.pubTitle,
        domain: job.domain,
        domainName: job.domainName,
        officialUrl: job.officialUrl || job.pdfUrl,
        maxTables: opts.maxTables,
        extractAll: true,
        skipGeminiFallback: true,
      });
      const ok = pdfDb.savePublicationToDb(
        {
          key: job.pubKey,
          pubTitle: job.pubTitle,
          domain: job.domain,
          ...(job.domainName ? { domainName: job.domainName } : {}),
          ...(job.officialUrl ? { officialUrl: job.officialUrl } : {}),
          totalPages: result.totalPages,
          summary: result.summary,
          catalog: result.catalog,
          tables: result.tables,
          matchedPageNumbers: result.matchedPageNumbers,
          indexedAt: new Date().toISOString(),
        },
        {
          scannedPdf: result.scannedPdf,
          quality: result.quality,
          extractedBy: "deterministic",
        },
      );
      if (ok) {
        pdfDb.completePdfJobDb(job.pubKey);
        succeeded += 1;
        console.log(
          `[OK] ${job.pubTitle} (${job.domain}): ${result.tables.length} tables, ${result.totalPages} hal., ${Math.round(performance.now() - t0)} ms`,
        );
      } else {
        pdfDb.failPdfJobDb(job.pubKey, "sqlite-save-failed");
        failed += 1;
        console.log(`[FAIL] ${job.pubTitle}: sqlite-save-failed`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pdfDb.failPdfJobDb(job.pubKey, msg);
      failed += 1;
      console.log(`[FAIL] ${job.pubTitle}: ${msg}`);
    }
    if (processed < opts.maxJobs) await sleep(opts.delayMs);
  }
}

const stats = pdfDb.getPdfTableDbStats();
console.log(
  `Jobs: processed=${processed}, ok=${succeeded}, failed=${failed} | DB: pubs=${stats.publications}, tables=${stats.tables}, lowConf=${stats.lowConfidenceTables}, scanned=${stats.scannedPublications}, catalog=${stats.catalogEntries}`,
);
console.log(
  `Queue: queued=${stats.jobs.queued}, running=${stats.jobs.running}, done=${stats.jobs.done}, failed=${stats.jobs.failed}`,
);
