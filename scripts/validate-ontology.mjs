/**
 * Automated Quality Gate for BPS Statistical Ontology (Tier 0 + SQLite Tier 1/2).
 *
 * Checks:
 * 1. Unique canonical IDs & valid URI prefix format
 * 2. W3C SKOS S13/S14 label disjointness (prefLabel != altLabel != hiddenLabel)
 * 3. Zero dangling graph relations (broader, narrower, components, related, confusedWith)
 * 4. Acyclic skos:broader hierarchy (no cycles)
 * 5. Collision & long-tail pass-through regression guards
 * 6. SQLite FTS5 warehouse integrity, row counts, & artifact size budget (< 25 MB)
 *
 * Run via: `npm run ontology:validate`
 */

import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier) &&
      context.parentURL?.startsWith("file:")
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const tsCandidate = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(tsCandidate)) {
        return { url: pathToFileURL(tsCandidate).href, shortCircuit: true };
      }
      const indexCandidate = path.resolve(parentDir, specifier, "index.ts");
      if (fs.existsSync(indexCandidate)) {
        return { url: pathToFileURL(indexCandidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const indexMod = await import(
  pathToFileURL(path.join(repoRoot, "src/lib/bps/ontology/index.ts")).href
);

const {
  BPS_ONTOLOGY_CONCEPTS,
  exportOntologyAsSkosJsonLd,
  exportOntologyAsTurtle,
  getBpsConceptById,
  getOntologyStats,
  resolveBpsOntology,
} = indexMod;

const errors = [];
const warnings = [];

// 1. Structural & SKOS S13/S14 checks on Tier 0
const seenIds = new Set();
const prefLabelsSeen = new Map();

for (const c of BPS_ONTOLOGY_CONCEPTS) {
  if (!c.id || !/^[a-z0-9_-]+:[A-Za-z0-9_.-]+$/.test(c.id)) {
    errors.push(`Invalid concept ID format: ${c.id}`);
  }
  if (seenIds.has(c.id)) {
    errors.push(`Duplicate concept ID: ${c.id}`);
  }
  seenIds.add(c.id);

  const prefLow = (c.prefLabel || "").trim().toLowerCase();
  if (!prefLow) {
    errors.push(`Empty prefLabel on ${c.id}`);
  } else if (prefLabelsSeen.has(prefLow)) {
    errors.push(`SKOS S14 duplicate prefLabel "${c.prefLabel}" on ${c.id} and ${prefLabelsSeen.get(prefLow)}`);
  } else {
    prefLabelsSeen.set(prefLow, c.id);
  }

  if (!c.plainDefinition || c.plainDefinition.trim().length < 20) {
    errors.push(`Definition too short on ${c.id}`);
  }
  if (!Array.isArray(c.catalogKeywords) || c.catalogKeywords.length === 0) {
    errors.push(`Missing catalogKeywords on ${c.id}`);
  }

  // Dangling relation check
  const allLinks = [
    ...(c.broader ?? []),
    ...(c.narrower ?? []),
    ...(c.components ?? []),
    ...(c.related ?? []),
    ...(c.confusedWith ?? []),
  ];
  for (const target of allLinks) {
    if (!getBpsConceptById(target)) {
      errors.push(`Dangling relation: ${c.id} -> ${target}`);
    }
    if (target === c.id) {
      errors.push(`Self-referential relation on ${c.id}`);
    }
  }
}

// 2. Acyclic skos:broader check (DFS 3-color)
const color = new Map(); // 0=unvisited, 1=visiting, 2=done
function hasCycle(id) {
  const st = color.get(id) ?? 0;
  if (st === 1) return true;
  if (st === 2) return false;
  color.set(id, 1);
  const node = getBpsConceptById(id);
  for (const parent of node?.broader ?? []) {
    if (hasCycle(parent)) return true;
  }
  color.set(id, 2);
  return false;
}
for (const c of BPS_ONTOLOGY_CONCEPTS) {
  if (hasCycle(c.id)) {
    errors.push(`Cycle detected in skos:broader starting at ${c.id}`);
  }
}

// 3. Export SKOS S13 check (JSON-LD & Turtle)
const jsonld = exportOntologyAsSkosJsonLd();
const graph = jsonld["@graph"] ?? [];
if (graph.length !== BPS_ONTOLOGY_CONCEPTS.length) {
  errors.push(`JSON-LD @graph size mismatch: ${graph.length} vs ${BPS_ONTOLOGY_CONCEPTS.length}`);
}
for (const node of graph) {
  const prefLow = String(node.prefLabel ?? "").trim().toLowerCase();
  const altSet = new Set((node.altLabel ?? []).map((x) => String(x).trim().toLowerCase()));
  if (altSet.has(prefLow)) {
    errors.push(`SKOS S13 violation in JSON-LD: prefLabel inside altLabel on ${node["@id"]}`);
  }
  for (const h of node.hiddenLabel ?? []) {
    const hLow = String(h).trim().toLowerCase();
    if (hLow === prefLow || altSet.has(hLow)) {
      errors.push(`SKOS S13 violation in JSON-LD: hiddenLabel "${h}" collides on ${node["@id"]}`);
    }
  }
}

const ttl = exportOntologyAsTurtle();
if (!ttl.includes("@prefix skos:") || !ttl.includes("@prefix bps-schema:")) {
  errors.push("Turtle export missing required SKOS/BPS-INDAH prefixes");
}

// 4. Long-tail pass-through & collision guard check
const MUST_PASSTHROUGH = [
  "jumlah menara bts di kalimantan timur",
  "luas kebun kelapa sawit penajam paser utara",
  "jumlah rumah sakit dan puskesmas 2024",
  "panjang jalan kabupaten menurut kondisi",
  "jumlah koperasi aktif menurut kecamatan",
  "banyaknya jembatan menurut jenis konstruksi",
  "jumlah mahasiswa perguruan tinggi negeri",
  "produksi buah durian menurut provinsi",
  "harga aki motor bekas di pasaran",
  "lokasi kampus ITK balikpapan",
];
for (const q of MUST_PASSTHROUGH) {
  const res = resolveBpsOntology(q);
  if (res.activated) {
    errors.push(
      `Pass-through guard failed for "${q}": unexpectedly matched ${res.matches.map((m) => m.concept.id).join(", ")}`,
    );
  }
}

// 5. SQLite warehouse integrity & size budget (when built)
const sqlitePath =
  process.env.BPS_ONTOLOGY_DB_PATH ||
  path.join(repoRoot, "data", "ontology", "bps-ontology.sqlite");
let sqliteSummary = "not built yet (optional before Fase 2)";
if (fs.existsSync(sqlitePath)) {
  const sizeBytes = fs.statSync(sqlitePath).size;
  const sizeMb = sizeBytes / (1024 * 1024);
  if (sizeMb > 25) {
    errors.push(`SQLite artifact exceeds 25 MB budget: ${sizeMb.toFixed(2)} MB`);
  }
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  const integrity = db.prepare("PRAGMA quick_check").get();
  if (integrity?.quick_check !== "ok") {
    errors.push(`SQLite quick_check failed: ${JSON.stringify(integrity)}`);
  }
  const cCount = db.prepare("SELECT COUNT(*) AS cnt FROM concepts").get()?.cnt ?? 0;
  const kCount = db.prepare("SELECT COUNT(*) AS cnt FROM classification_items").get()?.cnt ?? 0;
  const kbli2025Count =
    db
      .prepare("SELECT COUNT(*) AS cnt FROM classification_items WHERE scheme = 'kbli2025'")
      .get()?.cnt ?? 0;
  const kbji2026Count =
    db
      .prepare("SELECT COUNT(*) AS cnt FROM classification_items WHERE scheme = 'kbji2026'")
      .get()?.cnt ?? 0;
  if (cCount === 0) errors.push("SQLite concepts table is empty");
  if (kCount === 0) warnings.push("SQLite classification_items table is empty");
  sqliteSummary = `${sizeMb.toFixed(2)} MB | concepts=${cCount} | classifications=${kCount} (kbli2025=${kbli2025Count}, kbji2026=${kbji2026Count})`;
  db.close();
}

const stats = getOntologyStats();
console.log(
  `Ontology Validation Summary:\n` +
    `  Tier 0 Core : ${stats.totalConcepts} concepts, ${stats.totalRelations} relations, ${Object.keys(stats.byDomain).length} domains\n` +
    `  SQLite Store: ${sqliteSummary}\n` +
    `  Errors      : ${errors.length}\n` +
    `  Warnings    : ${warnings.length}`,
);

if (warnings.length > 0) {
  console.warn("\nWarnings:");
  for (const w of warnings) console.warn(`  - ${w}`);
}

if (errors.length > 0) {
  console.error("\nValidation FAILED:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log("\nOntology validation PASSED.");
