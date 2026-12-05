/**
 * Zero-dependency CLI exporter for the BPS Statistical Ontology.
 * Outputs W3C SKOS JSON-LD (.jsonld) and RDF Turtle (.ttl) files for
 * documentation, Protégé/Jena import, and cross-team sharing at BPS.
 *
 * Usage:
 *   npm run ontology:export
 *   node scripts/export-ontology.mjs [outputDir]
 */

import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

// Resolve extensionless TypeScript relative imports natively in Node 22.15+/24+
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

const ontologyModuleUrl = pathToFileURL(
  path.join(projectRoot, "src", "lib", "bps", "ontology", "index.ts"),
).href;

const {
  exportOntologyAsSkosJsonLd,
  exportOntologyAsTurtle,
  getOntologyStats,
} = await import(ontologyModuleUrl);

const outDir = path.resolve(
  projectRoot,
  process.argv[2] || path.join("docs", "ontology"),
);
fs.mkdirSync(outDir, { recursive: true });

const jsonLdPath = path.join(outDir, "bps-ontology.jsonld");
const turtlePath = path.join(outDir, "bps-ontology.ttl");

const jsonLd = exportOntologyAsSkosJsonLd();
const turtle = exportOntologyAsTurtle();
const stats = getOntologyStats();

fs.writeFileSync(jsonLdPath, `${JSON.stringify(jsonLd, null, 2)}\n`, "utf8");
fs.writeFileSync(turtlePath, `${turtle}\n`, "utf8");

console.log(
  `Exported BPS Statistical Ontology (${stats.totalConcepts} concepts, ${stats.totalRelations} relations):`,
);
console.log(`  - ${path.relative(projectRoot, jsonLdPath)}`);
console.log(`  - ${path.relative(projectRoot, turtlePath)}`);
