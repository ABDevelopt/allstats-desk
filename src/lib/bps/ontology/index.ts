/**
 * BPS Statistical Ontology Engine (In-Memory SKOS/XKOS Resolver & Exporter).
 *
 * Bridges layman Indonesian queries and difficult BPS technical acronyms/concepts
 * with <5 ms in-memory latency and strict pass-through for long-tail queries.
 */

import { AGRICULTURE_CONCEPTS } from "./concepts/agriculture";
import { BUSINESS_KBLI_CONCEPTS } from "./concepts/business-kbli";
import { DEMOGRAPHY_CONCEPTS } from "./concepts/demography";
import { HUMAN_DEV_CONCEPTS } from "./concepts/human-dev";
import { LABOR_CONCEPTS } from "./concepts/labor";
import { MACRO_ECONOMY_CONCEPTS } from "./concepts/macro-economy";
import { POVERTY_WELFARE_CONCEPTS } from "./concepts/poverty-welfare";
import { SOCIAL_ENVIRONMENT_CONCEPTS } from "./concepts/social-environment";
import { SURVEYS_ACTIVITIES_CONCEPTS } from "./concepts/surveys-activities";
import { TOURISM_TRADE_CONCEPTS } from "./concepts/tourism-trade";
import {
  BPS_DISSEMINATION_GUIDES,
  getDimensionProfileForConcept,
  getDisseminationBySurveyQuery,
  getDisseminationForConcept,
  type BpsDisseminationGuide,
  type ConceptDimensionProfile,
  type DimensionFrequency,
} from "./dissemination";
import type {
  BpsConceptNode,
  MatchedBpsConcept,
  OntologyMatchType,
  OntologyResolutionOptions,
  OntologyResolutionResult,
} from "./types";

export {
  BPS_DISSEMINATION_GUIDES,
  getDimensionProfileForConcept,
  getDisseminationBySurveyQuery,
  getDisseminationForConcept,
};
export type {
  BpsDisseminationGuide,
  ConceptDimensionProfile,
  DimensionFrequency,
} from "./dissemination";
export type {
  BpsConceptNode,
  BpsDomainId,
  MatchedBpsConcept,
  OntologyMatchType,
  OntologyResolutionOptions,
  OntologyResolutionResult,
} from "./types";

/** All curated BPS statistical ontology concepts (MVP + Phase 2 domain expansion). */
export const BPS_ONTOLOGY_CONCEPTS: readonly BpsConceptNode[] = [
  ...MACRO_ECONOMY_CONCEPTS,
  ...POVERTY_WELFARE_CONCEPTS,
  ...LABOR_CONCEPTS,
  ...HUMAN_DEV_CONCEPTS,
  ...DEMOGRAPHY_CONCEPTS,
  ...AGRICULTURE_CONCEPTS,
  ...TOURISM_TRADE_CONCEPTS,
  ...BUSINESS_KBLI_CONCEPTS,
  ...SOCIAL_ENVIRONMENT_CONCEPTS,
  ...SURVEYS_ACTIVITIES_CONCEPTS,
];

const CONCEPT_BY_ID = new Map<string, BpsConceptNode>(
  BPS_ONTOLOGY_CONCEPTS.map((c) => [c.id, c]),
);

/**
 * 2-letter alphabetic acronyms that collide with casual Indonesian words
 * (e.g. "gk" = gak, "dr" = dari, "ak" = aku) and therefore require exact
 * UPPERCASE appearance in the raw user query.
 */
const STRICT_UPPERCASE_ACRONYMS = new Set(["GK", "DR", "AK", "SP", "HS"]);

/**
 * Acronym collisions with Indonesian regions, universities, or everyday words
 * (e.g. NTB = Nusa Tenggara Barat, ITB/ITK = universities, AKI = everyday word)
 * that require a matching economic/statistical context token to trigger.
 */
const CONTEXTUAL_ACRONYM_HINTS: Record<string, string[]> = {
  ntb: [
    "nilai",
    "tambah",
    "bruto",
    "rasio",
    "output",
    "omzet",
    "usaha",
    "industri",
    "biaya",
    "antara",
    "gva",
    "se2026",
    "verif",
  ],
  itb: ["indeks", "tendensi", "bisnis", "optimisme", "pelaku", "usaha", "ekonomi", "triwulan"],
  itk: ["indeks", "tendensi", "konsumen", "kepercayaan", "ekonomi", "triwulan"],
  aki: ["kematian", "ibu", "melahirkan", "hamil", "kesehatan", "mmr", "sensus", "long", "form"],
};

const ONTOLOGY_STOPWORDS = new Set([
  "dan",
  "atau",
  "yang",
  "di",
  "ke",
  "dari",
  "untuk",
  "pada",
  "dengan",
  "dalam",
  "apa",
  "itu",
  "adalah",
  "berapa",
  "bagaimana",
  "kenapa",
  "mengapa",
  "apakah",
  "data",
  "bps",
  "angka",
  "statistik",
  "tahun",
  "terbaru",
  "terkini",
  "cari",
  "carikan",
  "tolong",
  "tampilkan",
  "lihat",
  "per",
  "si",
  "oleh",
  "antara",
  "saat",
  "ini",
  "sampai",
  "hingga",
  "vs",
  "dibanding",
  "terhadap",
]);

interface PrecomputedPhrase {
  raw: string;
  normalized: string;
  padded: string;
  contentTokens: string[];
  kind: "prefLabel" | "altLabel" | "layman";
}

interface IndexedConcept {
  concept: BpsConceptNode;
  acronyms: Array<{
    raw: string;
    normalized: string;
    padded: string;
    strictUpper: boolean;
  }>;
  phrases: PrecomputedPhrase[];
}

export function normalizeOntologyText(text: string): string {
  return text
    .toLowerCase()
    .replace(/y-on-y/g, "yoy")
    .replace(/m-to-m/g, "mtm")
    .replace(/y-to-d/g, "ytd")
    .replace(/q-to-q/g, "qtq")
    .replace(/c-to-c/g, "ctc")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractContentTokens(normalized: string): string[] {
  if (!normalized) return [];
  return normalized
    .split(" ")
    .filter((t) => t.length >= 2 && !ONTOLOGY_STOPWORDS.has(t));
}

function hasWordBoundaryPhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  return ` ${haystack} `.includes(` ${phrase} `);
}

/** Zero-allocation O(n) check for Levenshtein edit distance <= 1. */
function editDistanceAtMostOne(a: string, b: string): boolean {
  const lenA = a.length;
  const lenB = b.length;
  const diff = lenA - lenB;
  if (diff > 1 || diff < -1) return false;
  if (a === b) return true;
  // At distance <= 1, at least one of the first two characters must match
  if (a.charCodeAt(0) !== b.charCodeAt(0) && a.charCodeAt(1) !== b.charCodeAt(1)) {
    return false;
  }

  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < lenA && j < lenB) {
    if (a.charCodeAt(i) === b.charCodeAt(j)) {
      i++;
      j++;
    } else {
      if (++edits > 1) return false;
      if (lenA > lenB) {
        i++;
      } else if (lenB > lenA) {
        j++;
      } else {
        i++;
        j++;
      }
    }
  }
  return true;
}

function tokenFuzzyMatches(queryToken: string, candidateToken: string): boolean {
  if (queryToken === candidateToken) return true;
  if (queryToken.length >= 6 && candidateToken.length >= 6) {
    return editDistanceAtMostOne(queryToken, candidateToken);
  }
  return false;
}

function buildPrecomputedPhrases(concept: BpsConceptNode): PrecomputedPhrase[] {
  const list: PrecomputedPhrase[] = [];
  const seen = new Set<string>();
  const add = (raw: string, kind: PrecomputedPhrase["kind"]) => {
    const normalized = normalizeOntologyText(raw);
    if (!normalized || seen.has(`${kind}:${normalized}`)) return;
    seen.add(`${kind}:${normalized}`);
    list.push({
      raw,
      normalized,
      padded: ` ${normalized} `,
      contentTokens: extractContentTokens(normalized),
      kind,
    });
  };

  add(concept.prefLabel, "prefLabel");
  for (const alt of concept.altLabels) add(alt, "altLabel");
  for (const layman of concept.laymanTerms) add(layman, "layman");
  return list;
}

const INDEXED_CONCEPTS: readonly IndexedConcept[] = BPS_ONTOLOGY_CONCEPTS.map(
  (concept) => ({
    concept,
    acronyms: concept.acronyms.map((raw) => {
      const normalized = normalizeOntologyText(raw);
      return {
        raw,
        normalized,
        padded: ` ${normalized} `,
        strictUpper: STRICT_UPPERCASE_ACRONYMS.has(raw.toUpperCase()),
      };
    }),
    phrases: buildPrecomputedPhrases(concept),
  }),
);

/**
 * Inverted indexes for sub-millisecond candidate retrieval at 250-500+ Tier 0 concepts:
 * - `TOKEN_TO_CONCEPTS`: exact content token -> concept indices
 * - `ACRONYM_TO_CONCEPTS`: exact normalized acronym token -> concept indices
 * - `FUZZY_LEN_BUCKET`: token length -> list of { conceptIdx, token } for edit-distance <= 1
 */
const TOKEN_TO_CONCEPTS = new Map<string, number[]>();
const ACRONYM_TO_CONCEPTS = new Map<string, number[]>();
const FUZZY_CHAR0_BUCKET = new Map<string, number[]>();
const FUZZY_CHAR1_BUCKET = new Map<string, number[]>();

function pushIndexMap(map: Map<string, number[]>, key: string, idx: number): void {
  if (!key) return;
  let arr = map.get(key);
  if (!arr) {
    arr = [idx];
    map.set(key, arr);
  } else if (arr[arr.length - 1] !== idx) {
    arr.push(idx);
  }
}

INDEXED_CONCEPTS.forEach((entry, idx) => {
  for (const ac of entry.acronyms) {
    if (!ac.normalized) continue;
    pushIndexMap(ACRONYM_TO_CONCEPTS, ac.normalized, idx);
    for (const tok of ac.normalized.split(" ")) {
      if (tok) pushIndexMap(TOKEN_TO_CONCEPTS, tok, idx);
    }
  }
  for (const ph of entry.phrases) {
    const tokens =
      ph.contentTokens.length > 0
        ? ph.contentTokens
        : ph.normalized.split(" ").filter(Boolean);
    for (const tok of tokens) {
      pushIndexMap(TOKEN_TO_CONCEPTS, tok, idx);
      if (tok.length >= 6) {
        pushIndexMap(FUZZY_CHAR0_BUCKET, `${tok[0]}:${tok.length}`, idx);
        pushIndexMap(FUZZY_CHAR1_BUCKET, `${tok[1]}:${tok.length}`, idx);
      }
    }
  }
});

/** Small bounded LRU cache for repeated resolveBpsOntology calls on hot search/sort paths. */
const RESOLUTION_LRU_MAX = 256;
const RESOLUTION_LRU = new Map<string, OntologyResolutionResult>();

function getCachedResolution(cacheKey: string): OntologyResolutionResult | undefined {
  const hit = RESOLUTION_LRU.get(cacheKey);
  if (!hit) return undefined;
  RESOLUTION_LRU.delete(cacheKey);
  RESOLUTION_LRU.set(cacheKey, hit);
  return hit;
}

function setCachedResolution(cacheKey: string, value: OntologyResolutionResult): void {
  if (RESOLUTION_LRU.size >= RESOLUTION_LRU_MAX) {
    const oldestKey = RESOLUTION_LRU.keys().next().value;
    if (oldestKey !== undefined) RESOLUTION_LRU.delete(oldestKey);
  }
  RESOLUTION_LRU.set(cacheKey, value);
}

/** Clears the in-memory resolution LRU cache (useful for deterministic benchmarks/tests). */
export function clearOntologyResolutionCache(): void {
  RESOLUTION_LRU.clear();
}

function gatherCandidateConceptIndices(
  normalizedQuery: string,
  queryTokens: string[],
  rawUpperTokens: Set<string>,
): number[] {
  const candidates = new Set<number>();
  const addList = (arr: number[] | undefined) => {
    if (!arr) return;
    for (let i = 0; i < arr.length; i++) candidates.add(arr[i]);
  };

  for (const upper of rawUpperTokens) {
    addList(ACRONYM_TO_CONCEPTS.get(upper.toLowerCase()));
  }

  const allRawTokens = normalizedQuery.split(" ");
  for (let i = 0; i < allRawTokens.length; i++) {
    const tok = allRawTokens[i];
    if (!tok) continue;
    addList(ACRONYM_TO_CONCEPTS.get(tok));
    addList(TOKEN_TO_CONCEPTS.get(tok));
  }

  // Fuzzy recall invariant: editDistanceAtMostOne(a, b) requires |lenA-lenB| <= 1
  // AND (a[0] === b[0] || a[1] === b[1]). Querying both char0 and char1 across len-1..len+1
  // guarantees 100% mathematical equivalence with full linear scan.
  for (let i = 0; i < queryTokens.length; i++) {
    const qt = queryTokens[i];
    if (qt.length < 6) continue;
    const c0 = qt[0];
    const c1 = qt[1];
    for (let d = -1; d <= 1; d++) {
      const targetLen = qt.length + d;
      if (targetLen < 6) continue;
      addList(FUZZY_CHAR0_BUCKET.get(`${c0}:${targetLen}`));
      addList(FUZZY_CHAR1_BUCKET.get(`${c1}:${targetLen}`));
    }
  }

  return Array.from(candidates);
}

/** Looks up a BPS ontology concept node by canonical ID (e.g. "bps:gini_ratio"). */
export function getBpsConceptById(id: string): BpsConceptNode | undefined {
  return CONCEPT_BY_ID.get(id);
}

/** Collects 1-hop related concepts from narrower, components, confusedWith, and related links. */
export function getRelatedBpsConcepts(
  conceptIds: string[],
  limit = 6,
): BpsConceptNode[] {
  const excluded = new Set(conceptIds);
  const collected: BpsConceptNode[] = [];
  const seen = new Set<string>();

  const pushId = (id: string) => {
    if (excluded.has(id) || seen.has(id) || collected.length >= limit) return;
    const node = CONCEPT_BY_ID.get(id);
    if (node) {
      seen.add(id);
      collected.push(node);
    }
  };

  for (const cid of conceptIds) {
    const node = CONCEPT_BY_ID.get(cid);
    if (!node) continue;
    for (const id of node.components ?? []) pushId(id);
    for (const id of node.narrower ?? []) pushId(id);
    for (const id of node.confusedWith ?? []) pushId(id);
    for (const id of node.related ?? []) pushId(id);
    for (const id of node.broader ?? []) pushId(id);
  }

  return collected;
}

function buildCompactPromptContext(
  matches: MatchedBpsConcept[],
  relatedConcepts: BpsConceptNode[],
): string {
  if (matches.length === 0) return "";

  const lines: string[] = [
    "KONTEKS ONTOLOGI STATISTIK BPS (gunakan untuk memilih kata kunci katalog BPS yang tepat dan menjelaskan istilah teknis secara akurat & sederhana; jangan mengarang angka):",
  ];

  for (const m of matches) {
    const c = m.concept;
    const acronymTag = c.acronyms.length > 0 ? ` (${c.acronyms.join("/")})` : "";
    const parts = [
      `- **${c.prefLabel}${acronymTag}**: ${c.plainDefinition}`,
      `Kata kunci katalog: ${c.catalogKeywords.slice(0, 3).map((k) => `"${k}"`).join(", ")}.`,
    ];
    if (c.sourceSurvey) parts.push(`Sumber metodologi: ${c.sourceSurvey}.`);
    if (c.disambiguation) parts.push(`Pembeda penting: ${c.disambiguation}`);
    if (c.components && c.components.length > 0) {
      const compLabels = c.components
        .map((id) => CONCEPT_BY_ID.get(id)?.prefLabel)
        .filter(Boolean);
      if (compLabels.length > 0) {
        parts.push(`Komponen penyusun: ${compLabels.join(", ")}.`);
      }
    }
    lines.push(parts.join(" "));
  }

  if (relatedConcepts.length > 0) {
    const relLabels = relatedConcepts
      .slice(0, 4)
      .map((r) => (r.acronyms[0] ? `${r.prefLabel} (${r.acronyms[0]})` : r.prefLabel));
    lines.push(`Konsep terkait: ${relLabels.join(", ")}.`);
  }

  return lines.join("\n");
}

// Normalize user shorthand only, never rewrite published titles or region names.
function normalizeQueryTerms(query: string): string {
  return normalizeOntologyText(query.replace(/km²/gi, "km2"))
    .replace(/\bjmlh?\b/g, "jumlah")
    .replace(/\bpddk\b/g, "penduduk")
    .replace(/\borg\b/g, "orang")
    .replace(/\brata2\b/g, "rata rata")
    .replace(/\badh\s+([kb])\b/g, "adh$1")
    .replace(/\bipem\b/g, "ipm")
    .replace(/\b(?:berapa|jumlah) orang yang (?:tinggal|menetap) di\b/g, "jumlah penduduk di")
    .replace(/\b(?:persen|persentase) (?:orang )?(?:yang )?(?:nganggur|menganggur)\b/g, "tingkat pengangguran terbuka")
    .replace(/\b(?:persen|persentase) (?:orang|warga) miskin\b/g, "persentase penduduk miskin")
    .replace(/\b(?:orang|jiwa|penduduk) per (?:km2|kilometer persegi)\b/g, "kepadatan penduduk")
    .replace(/\bsepadat apa penduduk\b/g, "kepadatan penduduk")
    .replace(/\bambang (?:miskin|kemiskinan)\b/g, "garis kemiskinan")
    .replace(/\brasio cowok (?:dan|dengan) cewek\b/g, "rasio jenis kelamin");
}

// Allow vowel omissions in longer phrases, never in a standalone word or code.
function matchesAbbreviation(input: string, target: string): boolean {
  if (input[0] !== target[0] || TOKEN_TO_CONCEPTS.has(input)) return false;
  if (input.length + 1 === target.length) return editDistanceAtMostOne(input, target);
  if (input.length < 5 || input.length + 2 !== target.length) return false;
  let i = 0;
  for (const letter of target) {
    if (input[i] === letter) i++;
    else if (!"aiueo".includes(letter)) return false;
  }
  return i === input.length;
}

/** Resolve a user query against the ontology, passing unmatched terms through. */
export function resolveBpsOntology(
  query: string,
  options: OntologyResolutionOptions = {},
): OntologyResolutionResult {
  const maxMatches = options.maxMatches ?? 3;
  const minScore = options.minScore ?? 0.62;

  const emptyResult: OntologyResolutionResult = {
    activated: false,
    matches: [],
    expandedKeywords: [],
    rerankTerms: [],
    relatedConcepts: [],
    promptContext: "",
  };

  if (!query || !query.trim()) return emptyResult;

  const cacheKey = `${query}\u0000${maxMatches}\u0000${minScore}`;
  const cached = getCachedResolution(cacheKey);
  if (cached) return cached;

  const normalizedQuery = normalizeQueryTerms(query);
  if (!normalizedQuery) return emptyResult;
  const paddedQuery = ` ${normalizedQuery} `;

  const queryTokens = extractContentTokens(normalizedQuery);
  const queryTokenSet = new Set(queryTokens);
  const rawUpperTokens = new Set(
    (query.match(/\b[A-Z]{2,5}\b/g) ?? []).map((t) => t),
  );

  const candidateIndices = gatherCandidateConceptIndices(
    normalizedQuery,
    queryTokens,
    rawUpperTokens,
  );
  if (candidateIndices.length === 0) {
    setCachedResolution(cacheKey, emptyResult);
    return emptyResult;
  }

  const scored: MatchedBpsConcept[] = [];

  for (let ci = 0; ci < candidateIndices.length; ci++) {
    const entry = INDEXED_CONCEPTS[candidateIndices[ci]];
    let bestScore = 0;
    let bestType: OntologyMatchType = "layman";
    let bestPhrase = "";

    const updateBest = (
      score: number,
      type: OntologyMatchType,
      phrase: string,
    ) => {
      if (score > bestScore) {
        bestScore = score;
        bestType = type;
        bestPhrase = phrase;
      }
    };

    // 1. Acronym checks (exact word boundary, with collision guards)
    for (const ac of entry.acronyms) {
      if (!ac.normalized) continue;

      if (ac.strictUpper) {
        if (rawUpperTokens.has(ac.raw.toUpperCase())) {
          updateBest(0.92, "acronym", ac.raw);
        }
        continue;
      }

      if (paddedQuery.includes(ac.padded)) {
        const contextualHints = CONTEXTUAL_ACRONYM_HINTS[ac.normalized];
        if (contextualHints) {
          const hasContext = contextualHints.some((h) => queryTokenSet.has(h));
          if (!hasContext) continue;
          updateBest(0.95, "acronym", ac.raw);
        } else {
          updateBest(0.98, "acronym", ac.raw);
        }
      }
    }

    // 2. Exact phrase & flexible token-subset matching on prefLabel, altLabels, laymanTerms
    for (const ph of entry.phrases) {
      if (!ph.normalized) continue;

      if (paddedQuery.includes(ph.padded)) {
        const base =
          ph.kind === "prefLabel"
            ? 0.96
            : ph.kind === "altLabel"
              ? 0.92
              : 0.88;
        // Slightly prefer longer, more specific exact phrase matches
        const specificityBonus = Math.min(0.03, (ph.contentTokens.length - 1) * 0.01);
        updateBest(Math.min(0.99, base + specificityBonus), ph.kind, ph.raw);
        continue;
      }

      // Single-token fuzzy typo tolerance (only for long unambiguous terms >= 7 chars)
      if (ph.contentTokens.length === 1) {
        if (bestScore >= 0.76) continue;
        const target = ph.contentTokens[0];
        if (target.length >= 7) {
          const matchedTok = queryTokens.find((qt) =>
            tokenFuzzyMatches(qt, target),
          );
          if (matchedTok) {
            updateBest(0.76, "fuzzy", ph.raw);
          }
        }
        continue;
      }

      // Multi-token subset / flexible-order matching (e.g. "tingkat isian kamar hotel" -> "tingkat isian hotel")
      if (bestScore >= 0.86) continue;
      if (ph.contentTokens.length >= 2 && queryTokens.length >= 2) {
        let exactHits = 0;
        let fuzzyHits = 0;
        let longTokenHits = 0;

        for (const ct of ph.contentTokens) {
          if (queryTokenSet.has(ct)) {
            exactHits++;
            if (ct.length >= 4) longTokenHits++;
          } else if (
            ct.length >= 4 &&
            queryTokens.some((qt) => tokenFuzzyMatches(qt, ct) || matchesAbbreviation(qt, ct))
          ) {
            fuzzyHits++;
            longTokenHits++;
          }
        }

        const totalHits = exactHits + fuzzyHits;
        const coverage = totalHits / ph.contentTokens.length;

        // Short deletions require context. Never promote a lone typo to an acronym.
        if (coverage === 1 && totalHits >= 2 && (exactHits > 0 ||
          (longTokenHits >= 2 && ph.contentTokens.every(t => t.length >= 6)))) {
          const base =
            ph.kind === "prefLabel"
              ? 0.86
              : ph.kind === "altLabel"
                ? 0.84
                : 0.82;
          const penalty = fuzzyHits > 0 ? 0.05 : 0;
          updateBest(base - penalty, fuzzyHits > 0 ? "fuzzy" : ph.kind, ph.raw);
        } else if (
          ph.contentTokens.length >= 3 &&
          coverage >= 0.74 &&
          longTokenHits >= 2
        ) {
          updateBest(0.72, "fuzzy", ph.raw);
        }
      }
    }

    if (bestScore >= minScore) {
      scored.push({
        concept: entry.concept,
        score: Math.round(bestScore * 1000) / 1000,
        matchType: bestType,
        matchedPhrase: bestPhrase,
      });
    }
  }

  if (scored.length === 0) {
    setCachedResolution(cacheKey, emptyResult);
    return emptyResult;
  }

  // SKOS specificity boost: when both a broad parent (e.g. bps:pdb) and its
  // specific narrower/child concept (e.g. bps:pmtb) match the same query, prioritize
  // the specific child so specific indicators aren't overshadowed by broad parents.
  const matchedIdSet = new Set(scored.map((s) => s.concept.id));
  const overshadowedParents = new Set<string>();
  for (const s of scored) {
    for (const parentId of s.concept.broader ?? []) {
      if (matchedIdSet.has(parentId)) {
        overshadowedParents.add(parentId);
      }
    }
  }

  // Sort by specificity (non-overshadowed first), then confidence score desc, then longer phrase desc
  scored.sort((a, b) => {
    const aParent = overshadowedParents.has(a.concept.id) ? 1 : 0;
    const bParent = overshadowedParents.has(b.concept.id) ? 1 : 0;
    if (aParent !== bParent) return aParent - bParent;
    if (b.score !== a.score) return b.score - a.score;
    return b.matchedPhrase.length - a.matchedPhrase.length;
  });

  // Allow up to 4 matches when the user explicitly compares 3+ acronyms (e.g. "beda APM, APK, APS")
  const explicitAcronymMatches = scored.filter((s) => s.matchType === "acronym").length;
  const effectiveCap = Math.max(maxMatches, Math.min(4, explicitAcronymMatches));
  const topMatches = scored.slice(0, effectiveCap);

  // Build deduplicated catalog keyword expansions and rerank terms
  const expandedKeywords: string[] = [];
  const seenKw = new Set<string>();
  const pushKw = (kw: string) => {
    const clean = normalizeOntologyText(kw);
    if (clean && !seenKw.has(clean)) {
      seenKw.add(clean);
      expandedKeywords.push(kw.trim().toLowerCase());
    }
  };

  const rerankTerms: string[] = [];
  const seenRerank = new Set<string>();
  const pushRerank = (term: string) => {
    const clean = normalizeOntologyText(term);
    if (clean && clean.length >= 2 && !seenRerank.has(clean)) {
      seenRerank.add(clean);
      rerankTerms.push(clean);
    }
  };

  for (const m of topMatches) {
    const c = m.concept;
    for (const kw of c.catalogKeywords) pushKw(kw);
    pushRerank(c.prefLabel);
    for (const kw of c.catalogKeywords) pushRerank(kw);
    for (const ac of c.acronyms) {
      const acNorm = normalizeOntologyText(ac);
      if (
        !STRICT_UPPERCASE_ACRONYMS.has(ac.toUpperCase()) &&
        !(acNorm in CONTEXTUAL_ACRONYM_HINTS)
      ) {
        pushRerank(ac);
      }
    }
    for (const alt of c.altLabels.slice(0, 4)) pushRerank(alt);
    for (const subj of c.catalogSubjects ?? []) pushRerank(subj);
  }

  const relatedConcepts = getRelatedBpsConcepts(
    topMatches.map((m) => m.concept.id),
    6,
  );

  const promptContext = buildCompactPromptContext(topMatches, relatedConcepts);

  const result: OntologyResolutionResult = {
    activated: true,
    matches: topMatches,
    expandedKeywords: expandedKeywords.slice(0, 8),
    rerankTerms: rerankTerms.slice(0, 24),
    relatedConcepts,
    promptContext,
  };
  setCachedResolution(cacheKey, result);
  return result;
}

/**
 * Convenience helper returning deduplicated BPS catalog synonym expansions
 * for `webapi.ts` dynamic variable search and scoring.
 */
export function getOntologySynonymExpansions(
  query: string,
  preResolved?: OntologyResolutionResult,
): string[] {
  const res = preResolved ?? resolveBpsOntology(query);
  if (!res.activated) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const term of [...res.expandedKeywords, ...res.matches.map((m) => m.concept.prefLabel)]) {
    const norm = normalizeOntologyText(term);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

/**
 * Computes an ontology-aware semantic relevance score in 0..1 for a BPS table
 * or indicator metadata text against a resolved ontology result.
 */
export function scoreTextAgainstOntology(
  text: string,
  resolution: OntologyResolutionResult,
): number {
  if (!resolution.activated || !text.trim()) return 0;

  const normText = normalizeOntologyText(text);
  if (!normText) return 0;

  let best = 0;
  resolution.matches.forEach((m, matchIdx) => {
    const c = m.concept;
    // Top-ranked (most specific) concept carries full weight; secondary concepts decay mildly
    const rankDecay = matchIdx === 0 ? 1.0 : matchIdx === 1 ? 0.85 : 0.75;
    let conceptBest = 0;

    const prefNorm = normalizeOntologyText(c.prefLabel);
    if (prefNorm && hasWordBoundaryPhrase(normText, prefNorm)) {
      conceptBest = Math.max(conceptBest, 0.96);
    }

    for (const ac of c.acronyms) {
      const acNorm = normalizeOntologyText(ac);
      if (
        acNorm &&
        !STRICT_UPPERCASE_ACRONYMS.has(ac.toUpperCase()) &&
        !(acNorm in CONTEXTUAL_ACRONYM_HINTS) &&
        hasWordBoundaryPhrase(normText, acNorm)
      ) {
        conceptBest = Math.max(conceptBest, 0.92);
      }
    }

    for (const alt of c.altLabels) {
      const altNorm = normalizeOntologyText(alt);
      if (altNorm && hasWordBoundaryPhrase(normText, altNorm)) {
        conceptBest = Math.max(conceptBest, 0.9);
      }
    }

    c.catalogKeywords.forEach((kw, idx) => {
      const kwNorm = normalizeOntologyText(kw);
      if (!kwNorm || !hasWordBoundaryPhrase(normText, kwNorm)) return;
      const wordCount = kwNorm.split(" ").filter(Boolean).length;
      if (idx === 0 || wordCount >= 2) {
        conceptBest = Math.max(conceptBest, 0.88);
      } else {
        conceptBest = Math.max(conceptBest, 0.58);
      }
    });

    for (const subj of c.catalogSubjects ?? []) {
      const subjNorm = normalizeOntologyText(subj);
      if (subjNorm && hasWordBoundaryPhrase(normText, subjNorm)) {
        conceptBest = Math.max(conceptBest, 0.72);
      }
    }

    best = Math.max(best, conceptBest * rankDecay);
  });

  return Math.round(best * 1000) / 1000;
}

/**
 * Builds a canonical BPS fallback query when a user searches with everyday/layman phrasing
 * or an acronym that returned empty/weak results. Returns `null` when no better fallback exists.
 */
export function getOntologyFallbackQuery(
  rawQuery: string,
  resolution: OntologyResolutionResult,
  options: { preserveExtraTokens?: boolean; forceAlternate?: boolean } = {},
): string | null {
  if (!resolution.activated || resolution.expandedKeywords.length === 0) {
    return null;
  }

  const normRaw = normalizeOntologyText(rawQuery);
  if (!normRaw) return null;

  const primaryKw = resolution.expandedKeywords[0];
  const primaryNorm = normalizeOntologyText(primaryKw);

  // Pick the first canonical keyword not already identical to the raw query
  const chosenKw =
    normRaw === primaryNorm ||
    (!options.forceAlternate && hasWordBoundaryPhrase(normRaw, primaryNorm))
      ? options.forceAlternate
        ? resolution.expandedKeywords.find((kw) => {
            const kn = normalizeOntologyText(kw);
            return kn && kn !== normRaw;
          })
        : null
      : primaryKw;

  if (!chosenKw) return null;

  if (options.preserveExtraTokens && resolution.matches[0]?.matchedPhrase) {
    const matchedTokens = new Set(
      normalizeOntologyText(resolution.matches[0].matchedPhrase)
        .split(" ")
        .filter(Boolean),
    );
    const chosenTokens = new Set(
      normalizeOntologyText(chosenKw).split(" ").filter(Boolean),
    );
    const extraTokens = normRaw
      .split(" ")
      .filter(
        (tok) =>
          tok.length >= 2 &&
          !ONTOLOGY_STOPWORDS.has(tok) &&
          !matchedTokens.has(tok) &&
          !chosenTokens.has(tok),
      );
    if (extraTokens.length > 0 && extraTokens.length <= 4) {
      const combined = `${chosenKw} ${extraTokens.join(" ")}`.trim();
      if (normalizeOntologyText(combined) !== normRaw) {
        return combined;
      }
    }
  }

  return chosenKw;
}

/**
 * Stably reranks search results using ontology semantic scores so items matching
 * canonical BPS labels/acronyms rise above weak lexical matches.
 */
export function rerankByOntology<T>(
  items: T[],
  getText: (item: T) => string,
  resolution: OntologyResolutionResult,
): T[] {
  if (!resolution.activated || items.length <= 1) return items;

  const scored = items.map((item, idx) => ({
    item,
    idx,
    score: scoreTextAgainstOntology(getText(item), resolution),
  }));

  const hasAnySemanticMatch = scored.some((s) => s.score >= 0.72);
  if (!hasAnySemanticMatch) return items;

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.idx - b.idx;
    })
    .map((s) => s.item);
}

const TURTLE_PREFIX_MAP: Record<string, string> = {
  bps: "https://bps.go.id/ontology/concept/",
  sdsn: "https://bps.go.id/ontology/sdsn/",
  mskeg: "https://bps.go.id/ontology/activity/",
  csa: "https://bps.go.id/ontology/csa/",
  kbli2025: "https://bps.go.id/ontology/kbli2025/",
  kbli2020: "https://bps.go.id/ontology/kbli2020/",
  kbji2026: "https://bps.go.id/ontology/kbji2026/",
  kbki2015: "https://bps.go.id/ontology/kbki2015/",
  hs: "https://bps.go.id/ontology/hs/",
};

function formatTurtleTerm(id: string): string {
  const trimmed = id.trim();
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx > 0) {
    const prefix = trimmed.slice(0, colonIdx);
    const local = trimmed.slice(colonIdx + 1);
    if (prefix in TURTLE_PREFIX_MAP) {
      if (/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(local) && !local.endsWith(".")) {
        return `${prefix}:${local}`;
      }
      return `<${TURTLE_PREFIX_MAP[prefix]}${encodeURIComponent(local)}>`;
    }
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return `<${trimmed}>`;
  }
  return `<https://bps.go.id/ontology/resource/${encodeURIComponent(trimmed)}>`;
}

/**
 * Exports the BPS ontology graph in W3C SKOS + XKOS + PROV-O + BPS INDAH v3.0 JSON-LD format
 * for interoperability with Satu Data Indonesia (SDI), RDF/SPARQL stores, or external tools.
 */
export function exportOntologyAsSkosJsonLd(): Record<string, unknown> {
  const topConcepts = BPS_ONTOLOGY_CONCEPTS.filter(
    (c) => !c.broader || c.broader.length === 0,
  ).map((c) => c.id);

  return {
    "@context": {
      skos: "http://www.w3.org/2004/02/skos/core#",
      xkos: "http://rdf-vocabulary.ddialliance.org/xkos#",
      dcterms: "http://purl.org/dc/terms/",
      prov: "http://www.w3.org/ns/prov#",
      owl: "http://www.w3.org/2002/07/owl#",
      "bps-schema": "https://indah-dev.bps.go.id/sw-res/schema#",
      bps: "https://bps.go.id/ontology/concept/",
      sdsn: "https://bps.go.id/ontology/sdsn/",
      mskeg: "https://bps.go.id/ontology/activity/",
      kbli2025: "https://bps.go.id/ontology/kbli2025/",
      kbji2026: "https://bps.go.id/ontology/kbji2026/",
      prefLabel: { "@id": "skos:prefLabel", "@language": "id" },
      altLabel: { "@id": "skos:altLabel", "@language": "id" },
      hiddenLabel: { "@id": "skos:hiddenLabel", "@language": "id" },
      definition: { "@id": "skos:definition", "@language": "id" },
      scopeNote: { "@id": "skos:scopeNote", "@language": "id" },
      broader: { "@id": "skos:broader", "@type": "@id" },
      narrower: { "@id": "skos:narrower", "@type": "@id" },
      related: { "@id": "skos:related", "@type": "@id" },
      confusedWith: { "@id": "bps:confusedWith", "@type": "@id" },
      hasPart: { "@id": "dcterms:hasPart", "@type": "@id" },
      exactMatch: { "@id": "skos:exactMatch", "@type": "@id" },
      closeMatch: { "@id": "skos:closeMatch", "@type": "@id" },
      correspondsTo: { "@id": "xkos:correspondsTo", "@type": "@id" },
      source: { "@id": "dcterms:source" },
      publishedIn: { "@id": "bps-schema:publishedIn", "@language": "id" },
      tableKeyword: { "@id": "bps-schema:tableKeyword", "@language": "id" },
      dimensionFrequency: { "@id": "bps-schema:dimensionFrequency" },
      regionScope: { "@id": "bps-schema:regionScope", "@language": "id" },
      measurementUnit: { "@id": "bps-schema:measurementUnit" },
      subjectField: { "@id": "bps-schema:SubjectField" },
      deprecated: { "@id": "owl:deprecated" },
      isReplacedBy: { "@id": "dcterms:isReplacedBy", "@type": "@id" },
    },
    "@id": "https://bps.go.id/ontology/scheme/bps-statistics-v2",
    "@type": "skos:ConceptScheme",
    "dcterms:title": "Ontologi Statistik Badan Pusat Statistik (BPS) v2",
    "skos:hasTopConcept": topConcepts.map((id) => ({ "@id": id })),
    "@graph": BPS_ONTOLOGY_CONCEPTS.map((c) => {
      const lowerPref = c.prefLabel.trim().toLowerCase();
      const altLabel = Array.from(new Set([...c.acronyms, ...c.altLabels])).filter(
        (label) => label.trim().toLowerCase() !== lowerPref,
      );
      const lowerAltSet = new Set(altLabel.map((a) => a.trim().toLowerCase()));
      const hiddenLabel = c.laymanTerms.filter((l) => {
        const low = l.trim().toLowerCase();
        return low && low !== lowerPref && !lowerAltSet.has(low);
      });
      const dissem = getDisseminationForConcept(c.id);
      const dim = c.entityKind === "activity" ? undefined : getDimensionProfileForConcept(c.id);
      return {
        "@id": c.id,
        "@type": [
          "skos:Concept",
          c.entityKind === "activity"
            ? "bps-schema:StatisticalActivity"
            : "bps-schema:StatisticalIndicator",
        ],
        "skos:inScheme": { "@id": "https://bps.go.id/ontology/scheme/bps-statistics-v2" },
        prefLabel: c.prefLabel,
        altLabel,
        hiddenLabel,
        definition: c.plainDefinition,
        subjectField: c.domain,
        ...(c.unit ? { measurementUnit: c.unit } : {}),
        ...(c.disambiguation ? { scopeNote: c.disambiguation } : {}),
        ...(c.sourceSurvey ? { source: c.sourceSurvey } : {}),
        ...(dissem?.publicationSeries.length ? { publishedIn: dissem.publicationSeries } : {}),
        ...(dissem?.tables.length ? { tableKeyword: dissem.tables } : {}),
        ...(dim ? { dimensionFrequency: dim.frequencies, regionScope: dim.regionScope } : {}),
        ...(c.broader?.length ? { broader: c.broader } : {}),
        ...(c.narrower?.length ? { narrower: c.narrower } : {}),
        ...(c.components?.length ? { hasPart: c.components } : {}),
        ...(c.related?.length ? { related: c.related } : {}),
        ...(c.confusedWith?.length ? { confusedWith: c.confusedWith } : {}),
        ...(c.mappings?.exactMatch?.length ? { exactMatch: c.mappings.exactMatch } : {}),
        ...(c.mappings?.closeMatch?.length ? { closeMatch: c.mappings.closeMatch } : {}),
        ...(c.mappings?.correspondsTo?.length ? { correspondsTo: c.mappings.correspondsTo } : {}),
        ...(c.lifecycle?.deprecated ? { deprecated: true } : {}),
        ...(c.lifecycle?.replacedBy ? { isReplacedBy: c.lifecycle.replacedBy } : {}),
      };
    }),
  };
}

function escapeTurtleLiteral(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, " ");
}

/**
 * Exports the BPS Statistical Ontology as W3C SKOS + XKOS + BPS INDAH v3.0 RDF Turtle (.ttl),
 * ready for Protégé, Apache Jena Fuseki, GraphDB, or Satu Data Indonesia catalogs.
 */
export function exportOntologyAsTurtle(): string {
  const topConcepts = BPS_ONTOLOGY_CONCEPTS.filter(
    (c) => !c.broader || c.broader.length === 0,
  ).map((c) => formatTurtleTerm(c.id));

  const lines: string[] = [
    "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .",
    "@prefix xkos: <http://rdf-vocabulary.ddialliance.org/xkos#> .",
    "@prefix dcterms: <http://purl.org/dc/terms/> .",
    "@prefix prov: <http://www.w3.org/ns/prov#> .",
    "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
    "@prefix bps-schema: <https://indah-dev.bps.go.id/sw-res/schema#> .",
    "@prefix bps: <https://bps.go.id/ontology/concept/> .",
    "@prefix sdsn: <https://bps.go.id/ontology/sdsn/> .",
    "@prefix mskeg: <https://bps.go.id/ontology/activity/> .",
    "@prefix kbli2025: <https://bps.go.id/ontology/kbli2025/> .",
    "@prefix kbji2026: <https://bps.go.id/ontology/kbji2026/> .",
    "@prefix scheme: <https://bps.go.id/ontology/scheme/> .",
    "",
    "scheme:bps-statistics-v1 a skos:ConceptScheme ;",
    '  dcterms:title "Ontologi Statistik Badan Pusat Statistik (BPS) v2"@id ;',
    '  dcterms:creator "Badan Pusat Statistik (BPS)"@id ;',
    ...(topConcepts.length > 0
      ? [`  skos:hasTopConcept ${topConcepts.join(", ")} .`]
      : ['  dcterms:conformsTo <https://indah-dev.bps.go.id/sw-res/schema#> .']),
    "",
    "scheme:bps-statistics-v1 a owl:Ontology .",
    "bps:confusedWith a owl:ObjectProperty, owl:SymmetricProperty .",
    "bps-schema:publishedIn a owl:DatatypeProperty .",
    "bps-schema:tableKeyword a owl:DatatypeProperty .",
    "",
  ];

  for (const c of BPS_ONTOLOGY_CONCEPTS) {
    const dissem = getDisseminationForConcept(c.id);
    const predicates: string[] = [
      "a skos:Concept",
      "skos:inScheme scheme:bps-statistics-v1",
      `skos:prefLabel "${escapeTurtleLiteral(c.prefLabel)}"@id`,
    ];

    const lowerPref = c.prefLabel.trim().toLowerCase();
    const altAll = Array.from(new Set([...c.acronyms, ...c.altLabels])).filter(
      (label) => Boolean(label) && label.trim().toLowerCase() !== lowerPref,
    );
    if (altAll.length > 0) {
      predicates.push(
        `skos:altLabel ${altAll.map((a) => `"${escapeTurtleLiteral(a)}"@id`).join(", ")}`,
      );
    }

    const lowerAltSet = new Set(altAll.map((a) => a.trim().toLowerCase()));
    const cleanHidden = c.laymanTerms.filter((l) => {
      const low = l.trim().toLowerCase();
      return Boolean(low) && low !== lowerPref && !lowerAltSet.has(low);
    });
    if (cleanHidden.length > 0) {
      predicates.push(
        `skos:hiddenLabel ${cleanHidden.map((l) => `"${escapeTurtleLiteral(l)}"@id`).join(", ")}`,
      );
    }

    predicates.push(`skos:definition "${escapeTurtleLiteral(c.plainDefinition)}"@id`);
    predicates.push(`bps-schema:SubjectField "${escapeTurtleLiteral(c.domain)}"`);

    if (c.unit) {
      predicates.push(`bps-schema:measurementUnit "${escapeTurtleLiteral(c.unit)}"@id`);
    }
    if (c.disambiguation) {
      predicates.push(`skos:scopeNote "${escapeTurtleLiteral(c.disambiguation)}"@id`);
    }
    if (c.sourceSurvey) {
      predicates.push(`dcterms:source "${escapeTurtleLiteral(c.sourceSurvey)}"@id`);
    }
    if (dissem?.publicationSeries.length) {
      predicates.push(
        `bps-schema:publishedIn ${dissem.publicationSeries
          .map((p) => `"${escapeTurtleLiteral(p)}"@id`)
          .join(", ")}`,
      );
    }
    if (dissem?.tables.length) {
      predicates.push(
        `bps-schema:tableKeyword ${dissem.tables
          .map((t) => `"${escapeTurtleLiteral(t)}"@id`)
          .join(", ")}`,
      );
    }
    if (c.broader?.length) {
      predicates.push(`skos:broader ${c.broader.map(formatTurtleTerm).join(", ")}`);
    }
    if (c.narrower?.length) {
      predicates.push(`skos:narrower ${c.narrower.map(formatTurtleTerm).join(", ")}`);
    }
    if (c.components?.length) {
      predicates.push(`dcterms:hasPart ${c.components.map(formatTurtleTerm).join(", ")}`);
    }
    if (c.related?.length) {
      predicates.push(`skos:related ${c.related.map(formatTurtleTerm).join(", ")}`);
    }
    if (c.confusedWith?.length) {
      predicates.push(`bps:confusedWith ${c.confusedWith.map(formatTurtleTerm).join(", ")}`);
    }
    if (c.mappings?.exactMatch?.length) {
      predicates.push(`skos:exactMatch ${c.mappings.exactMatch.map(formatTurtleTerm).join(", ")}`);
    }
    if (c.mappings?.closeMatch?.length) {
      predicates.push(`skos:closeMatch ${c.mappings.closeMatch.map(formatTurtleTerm).join(", ")}`);
    }
    if (c.mappings?.correspondsTo?.length) {
      predicates.push(
        `xkos:correspondsTo ${c.mappings.correspondsTo.map(formatTurtleTerm).join(", ")}`,
      );
    }
    if (c.lifecycle?.deprecated) {
      predicates.push("owl:deprecated true");
    }
    if (c.lifecycle?.replacedBy) {
      predicates.push(`dcterms:isReplacedBy ${formatTurtleTerm(c.lifecycle.replacedBy)}`);
    }

    lines.push(formatTurtleTerm(c.id));
    predicates.forEach((pred, idx) => {
      const terminator = idx === predicates.length - 1 ? " ." : " ;";
      lines.push(`  ${pred}${terminator}`);
    });
    lines.push("");
  }

  return lines.join("\n");
}

/** Returns summary metrics of the loaded BPS ontology graph. */
export function getOntologyStats(): {
  totalConcepts: number;
  byDomain: Record<string, number>;
  totalRelations: number;
} {
  const byDomain: Record<string, number> = {};
  let totalRelations = 0;
  for (const c of BPS_ONTOLOGY_CONCEPTS) {
    byDomain[c.domain] = (byDomain[c.domain] ?? 0) + 1;
    totalRelations +=
      (c.broader?.length ?? 0) +
      (c.narrower?.length ?? 0) +
      (c.components?.length ?? 0) +
      (c.related?.length ?? 0) +
      (c.confusedWith?.length ?? 0);
  }
  return {
    totalConcepts: BPS_ONTOLOGY_CONCEPTS.length,
    byDomain,
    totalRelations,
  };
}
