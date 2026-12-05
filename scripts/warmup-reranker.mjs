/**
 * Pre-warms and smoke-tests the local ONNX Transformer Cross-Encoder Reranker
 * (`onnx-community/bge-reranker-v2-m3-ONNX`, q8) in `.cache/transformers`.
 *
 * Usage:
 *   npm run reranker:warmup
 */

import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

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

process.env.BPS_RERANKER_ENABLED = "true";

const mod = await import(
  pathToFileURL(path.join(projectRoot, "src/lib/bps/semantic-reranker.ts")).href
);

console.log("Warming up local ONNX Cross-Encoder Reranker...");
const info = await mod.warmupSemanticReranker();
console.log(`Model ready: ${info.modelId} (dtype=${info.dtype}) in ${info.loadMs} ms`);

const query = "daya beli petani kalimantan timur (Nilai Tukar Petani)";
const docs = [
  "Luas Wilayah Menurut Kecamatan di Provinsi Kalimantan Timur",
  "Nilai Tukar Petani (NTP) Provinsi Kalimantan Timur Menurut Subsektor",
  "Jumlah Menara Telekomunikasi BTS di Kalimantan Timur",
];

const t0 = performance.now();
const scores = await mod.scorePairsWithCrossEncoder(query, docs, 15_000);
const inferMs = Math.round(performance.now() - t0);
const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

console.log(`Smoke inference (3 docs): ${inferMs} ms | RSS: ${rssMb} MB`);
docs.forEach((d, idx) => {
  console.log(`  [${(scores?.[idx] ?? 0).toFixed(4)}] ${d}`);
});

if (!scores || scores[1] <= scores[0] || scores[1] <= scores[2]) {
  console.error("Smoke test failed: relevant NTP doc did not outscore distractors.");
  process.exit(1);
}
console.log("Smoke test PASSED.");
