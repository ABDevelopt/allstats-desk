/**
 * Local ONNX Transformer Cross-Encoder Semantic Reranker for Allstats Desk.
 *
 * Default model: `onnx-community/bge-reranker-v2-m3-ONNX` (dtype: `q8`, Apache 2.0),
 * overridable via `BPS_RERANKER_MODEL` and `BPS_RERANKER_DTYPE`.
 *
 * Architecture:
 * - Lazy HMR-safe singleton (`globalThis`) with strict timeout budget & graceful fallback
 * - Two-stage hybrid fusion: 55% Cross-Encoder + 25% Ontology/Lexical + 14% Recency + 6% Domain-Tier
 * - Automatically bypassed in Vitest unless explicitly enabled or mocked via `setRerankerScorerForTest`
 */

import os from "node:os";
import path from "node:path";
import pLimit from "p-limit";
import { resolveBpsOntology, type OntologyResolutionResult } from "./ontology";

const rerankQueueLimit = pLimit(1);
const MAX_QUEUED_RERANKS = 4;

export const DEFAULT_RERANKER_MODEL = "onnx-community/bge-reranker-v2-m3-ONNX";
export const DEFAULT_RERANKER_REVISION =
  "6f5ff65298512715a1e669753bc754d2bc8f367b";
export const DEFAULT_RERANKER_DTYPE = "q8";
export const DEFAULT_RERANKER_TIMEOUT_MS = 1_500;
export const DEFAULT_RERANKER_MAX_CANDIDATES = 8;

export type CrossEncoderScorerFn = (
  query: string,
  documents: string[],
) => Promise<number[]>;

export interface RerankCandidateStage1 {
  /** Candidate document text passed to the cross-encoder (title + snippet/subject). */
  text: string;
  /** Stage-1 ontology/lexical relevance score in 0..1. */
  heuristicScore: number;
  /** Stage-1 recency score in 0..1. */
  recencyScore: number;
  /** Stage-1 domain-tier score in 0..1. */
  domainTierScore: number;
}

export interface TransformerRerankOptions<T> {
  query: string;
  getStage1: (item: T) => RerankCandidateStage1;
  ontology?: OntologyResolutionResult;
  /** Max top candidates forwarded to the cross-encoder (default: 12). */
  maxCandidates?: number;
  /** Timeout budget in ms before gracefully falling back to Stage-1 order. */
  timeoutMs?: number;
}

interface LoadedCrossEncoder {
  modelId: string;
  dtype: string;
  score: CrossEncoderScorerFn;
}

interface GlobalRerankerHolder {
  __bpsCrossEncoderPromise?: Promise<LoadedCrossEncoder>;
  __bpsCrossEncoderKey?: string;
}

const globalHolder = globalThis as unknown as GlobalRerankerHolder;
let testScorerOverride: CrossEncoderScorerFn | null = null;
let activeInferenceCount = 0;

/** Computes numerically stable sigmoid mapping raw logits (-inf..+inf) to (0..1). */
export function sigmoid(logit: number): number {
  if (!Number.isFinite(logit)) return 0.5;
  if (logit >= 0) {
    const z = Math.exp(-logit);
    return 1 / (1 + z);
  }
  const z = Math.exp(logit);
  return z / (1 + z);
}

/** Test hook to inject a deterministic cross-encoder scorer without loading ONNX weights. */
export function setRerankerScorerForTest(fn: CrossEncoderScorerFn | null): void {
  testScorerOverride = fn;
}

export function getRerankerConfig(): {
  enabled: boolean;
  modelId: string;
  revision: string;
  dtype: string;
  timeoutMs: number;
  cacheDir: string;
  localOnly: boolean;
} {
  const rawEnabled = process.env.BPS_RERANKER_ENABLED?.trim().toLowerCase();
  const isTestEnv =
    process.env.VITEST === "true" || process.env.NODE_ENV === "test";

  const enabled =
    testScorerOverride !== null
      ? rawEnabled !== "false" && rawEnabled !== "0"
      : rawEnabled === "true" || rawEnabled === "1"
        ? true
        : rawEnabled === "false" || rawEnabled === "0"
          ? false
          : !isTestEnv;

  const modelId =
    process.env.BPS_RERANKER_MODEL?.trim() || DEFAULT_RERANKER_MODEL;
  const explicitRevision = process.env.BPS_RERANKER_REVISION?.trim();
  const revision =
    explicitRevision ||
    (modelId === DEFAULT_RERANKER_MODEL ? DEFAULT_RERANKER_REVISION : "main");
  const dtype =
    process.env.BPS_RERANKER_DTYPE?.trim() || DEFAULT_RERANKER_DTYPE;
  const parsedTimeout = Number(process.env.BPS_RERANKER_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0
      ? parsedTimeout
      : DEFAULT_RERANKER_TIMEOUT_MS;
  const cacheDir =
    process.env.BPS_RERANKER_CACHE_DIR?.trim() ||
    path.join(os.homedir(), ".cache", "allstats-transformers");
  const rawLocalOnly = process.env.BPS_RERANKER_LOCAL_ONLY?.trim().toLowerCase();
  const localOnly = rawLocalOnly === "1" || rawLocalOnly === "true";

  return { enabled, modelId, revision, dtype, timeoutMs, cacheDir, localOnly };
}

/**
 * Enriches everyday Indonesian queries with canonical BPS ontology `prefLabel`
 * (e.g. "daya beli petani" -> "daya beli petani (Nilai Tukar Petani)") before
 * cross-encoder scoring, while passing long-tail queries through untouched.
 */
export function buildEnrichedRerankerQuery(
  query: string,
  ontology?: OntologyResolutionResult,
): string {
  const clean = (query ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";

  const resolved = ontology ?? resolveBpsOntology(clean);
  if (!resolved.activated || resolved.matches.length === 0) {
    return clean;
  }

  const lower = clean.toLowerCase();
  // Enrich with at most ONE primary canonical label (avoiding slash/multi-concept
  // parenthetical noise that introduces spurious lexical overlap in Cross-Encoders).
  const top = resolved.matches[0];
  if (!top) return clean;
  const label = top.concept.prefLabel;
  if (lower.includes(label.toLowerCase())) return clean;
  return `${clean} (${label})`;
}

async function loadLocalOnnxCrossEncoder(
  modelId: string,
  revision: string,
  dtype: string,
  cacheDir: string,
  localOnly: boolean,
): Promise<LoadedCrossEncoder> {
  // Cap native OpenMP/BLAS/ONNX thread pools before importing onnxruntime-node so
  // shared-hosting CloudLinux NPROC limits (e.g. 100 threads/processes) are not exhausted.
  process.env.OMP_NUM_THREADS ||= "1";
  process.env.OPENBLAS_NUM_THREADS ||= "1";
  process.env.MKL_NUM_THREADS ||= "1";

  const transformers = await import("@huggingface/transformers");
  transformers.env.cacheDir = cacheDir;
  transformers.env.allowLocalModels = true;
  if (localOnly) {
    transformers.env.allowRemoteModels = false;
  }
  const onnxWasm = transformers.env.backends?.onnx?.wasm;
  if (onnxWasm) {
    onnxWasm.numThreads = 1;
    onnxWasm.proxy = false;
  }

  const [tokenizer, model] = await Promise.all([
    transformers.AutoTokenizer.from_pretrained(modelId, {
      revision,
      local_files_only: localOnly,
    }),
    transformers.AutoModelForSequenceClassification.from_pretrained(modelId, {
      dtype: dtype as "q8" | "fp32" | "fp16" | "q4" | "int8" | "uint8",
      revision,
      local_files_only: localOnly,
      session_options: {
        intraOpNumThreads: 1,
        interOpNumThreads: 1,
        executionMode: "sequential",
        enableCpuMemArena: false,
      },
    }),
  ]);

  const score: CrossEncoderScorerFn = async (
    query: string,
    documents: string[],
  ): Promise<number[]> => {
    if (documents.length === 0) return [];
    const clippedDocs = documents.map((d) =>
      d.replace(/\s+/g, " ").trim().slice(0, 320),
    );
    const queries = clippedDocs.map(() => query.slice(0, 160));
    const inputs = tokenizer(queries, {
      text_pair: clippedDocs,
      padding: true,
      truncation: true,
      max_length: 256,
    });
    const output = (await model(inputs)) as {
      logits?: { data?: Float32Array | number[]; dims?: number[] };
    };
    const logitsData = output.logits?.data;
    const dims = output.logits?.dims ?? [clippedDocs.length, 1];
    if (!logitsData || logitsData.length === 0) {
      return clippedDocs.map(() => 0.5);
    }

    const numClasses = dims.length >= 2 ? dims[dims.length - 1] : 1;
    const scores: number[] = [];
    for (let i = 0; i < clippedDocs.length; i++) {
      const rawLogit =
        numClasses >= 2
          ? Number(logitsData[i * numClasses + 1] ?? 0)
          : Number(logitsData[i] ?? 0);
      scores.push(Math.round(sigmoid(rawLogit) * 10000) / 10000);
    }
    return scores;
  };

  return { modelId, dtype, score };
}

function getOrLoadCrossEncoder(): Promise<LoadedCrossEncoder> {
  const { modelId, revision, dtype, cacheDir, localOnly } = getRerankerConfig();
  const key = `${modelId}::${revision}::${dtype}::${cacheDir}::${localOnly ? "local" : "remote"}`;

  if (globalHolder.__bpsCrossEncoderPromise && globalHolder.__bpsCrossEncoderKey === key) {
    return globalHolder.__bpsCrossEncoderPromise;
  }

  const promise = loadLocalOnnxCrossEncoder(
    modelId,
    revision,
    dtype,
    cacheDir,
    localOnly,
  ).catch(
    (err) => {
      // Reset failed promise so future calls can retry cleanly
      if (globalHolder.__bpsCrossEncoderKey === key) {
        delete globalHolder.__bpsCrossEncoderPromise;
        delete globalHolder.__bpsCrossEncoderKey;
      }
      throw err;
    },
  );

  globalHolder.__bpsCrossEncoderKey = key;
  globalHolder.__bpsCrossEncoderPromise = promise;
  return promise;
}

/** Explicitly pre-warms the configured ONNX cross-encoder into memory and local disk cache. */
export async function warmupSemanticReranker(): Promise<{
  modelId: string;
  dtype: string;
  loadMs: number;
}> {
  const t0 = performance.now();
  const loaded = await getOrLoadCrossEncoder();
  return {
    modelId: loaded.modelId,
    dtype: loaded.dtype,
    loadMs: Math.round(performance.now() - t0),
  };
}

/**
 * Scores `(query, document)` pairs using the configured local ONNX Cross-Encoder
 * (or test override), returning normalized `0..1` sigmoid probabilities.
 */
export async function scorePairsWithCrossEncoder(
  query: string,
  documents: string[],
  timeoutMs?: number,
): Promise<number[] | null> {
  const cfg = getRerankerConfig();
  if (!cfg.enabled || documents.length === 0 || !query.trim()) {
    return null;
  }

  // Serialize parallel search channels within a request via a shallow micro-queue (max 4 waiting)
  // instead of dropping sibling search channels, while still shedding excess burst load to Stage-1.
  if (!testScorerOverride && rerankQueueLimit.pendingCount >= MAX_QUEUED_RERANKS) {
    return null;
  }

  const effectiveTimeout = timeoutMs ?? cfg.timeoutMs;
  const runScoring = async (): Promise<number[]> => {
    if (testScorerOverride) {
      return testScorerOverride(query, documents);
    }
    return rerankQueueLimit(async () => {
      activeInferenceCount++;
      try {
        const loaded = await getOrLoadCrossEncoder();
        return await loaded.score(query, documents);
      } finally {
        activeInferenceCount = Math.max(0, activeInferenceCount - 1);
      }
    });
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const scores = await Promise.race<number[] | null>([
      runScoring(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), effectiveTimeout);
      }),
    ]);
    if (!scores || scores.length !== documents.length) {
      return null;
    }
    return scores.map((s) =>
      Number.isFinite(s) ? Math.max(0, Math.min(1, s)) : 0.5,
    );
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Computes the hybrid Stage-1 + Stage-2 fusion score.
 * - When BPS ontology is activated (verified BPS domain concept), uses domain-anchored fusion
 *   where the Cross-Encoder acts as semantic tie-breaker & secondary booster:
 *   `0.22 * transformer + 0.58 * heuristic + 0.14 * recency + 0.06 * domainTier`
 * - On open-domain / long-tail queries (ontology inactive), lets the Cross-Encoder lead:
 *   `0.55 * transformer + 0.25 * heuristic + 0.14 * recency + 0.06 * domainTier`
 */
export function computeHybridFusionScore(
  transformerScore: number,
  stage1: Omit<RerankCandidateStage1, "text">,
  ontologyActivated = false,
): number {
  const t = Math.max(0, Math.min(1, transformerScore));
  const h = Math.max(0, Math.min(1, stage1.heuristicScore));
  const r = Math.max(0, Math.min(1, stage1.recencyScore));
  const d = Math.max(0, Math.min(1, stage1.domainTierScore));
  const wT = ontologyActivated ? 0.22 : 0.55;
  const wH = ontologyActivated ? 0.58 : 0.25;
  return Math.round((wT * t + wH * h + 0.14 * r + 0.06 * d) * 10000) / 10000;
}

/**
 * Reranks top-K candidates using the local ONNX Transformer Cross-Encoder fused with
 * Stage-1 Ontology/Lexical, Recency, and Domain-Tier scores.
 *
 * Gracefully preserves original Stage-1 order when disabled, cold-starting past timeout,
 * or encountering any runtime error.
 */
export async function rerankCandidatesWithTransformer<T>(
  candidates: T[],
  options: TransformerRerankOptions<T>,
): Promise<T[]> {
  if (candidates.length <= 1) return candidates;
  const cfg = getRerankerConfig();
  if (!cfg.enabled) return candidates;

  const maxK = Math.max(2, options.maxCandidates ?? DEFAULT_RERANKER_MAX_CANDIDATES);
  const head = candidates.slice(0, maxK);
  const tail = candidates.slice(maxK);

  const resolvedOntology = options.ontology ?? resolveBpsOntology(options.query);
  const stage1Meta = head.map((item) => options.getStage1(item));
  // Feed clean natural query to Cross-Encoder (adding single canonical label only when
  // the top match is a pure layman translation with low lexical overlap).
  const topMatch = resolvedOntology.matches[0];
  const queryForCe =
    resolvedOntology.activated && topMatch?.matchType === "layman"
      ? buildEnrichedRerankerQuery(options.query, resolvedOntology)
      : options.query.replace(/\s+/g, " ").trim();
  const docs = stage1Meta.map((m) => m.text);

  const ceScores = await scorePairsWithCrossEncoder(
    queryForCe,
    docs,
    options.timeoutMs,
  );
  if (!ceScores) {
    return candidates;
  }

  // Only apply mild relative calibration when Cross-Encoder shows confident discrimination
  const minCe = Math.min(...ceScores);
  const maxCe = Math.max(...ceScores);
  const spanCe = maxCe - minCe;
  const calibratedCe = ceScores.map((raw) => {
    if (spanCe < 0.05 || maxCe < 0.2) return raw;
    const norm = (raw - minCe) / spanCe;
    return 0.75 * raw + 0.25 * norm;
  });

  const fused = head.map((item, idx) => ({
    item,
    idx,
    score: computeHybridFusionScore(
      calibratedCe[idx],
      stage1Meta[idx],
      resolvedOntology.activated,
    ),
  }));

  fused.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.0005) return b.score - a.score;
    return a.idx - b.idx;
  });

  return [...fused.map((f) => f.item), ...tail];
}
