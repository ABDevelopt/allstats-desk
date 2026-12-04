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
import { TOURISM_TRADE_CONCEPTS } from "./concepts/tourism-trade";
import type {
  BpsConceptNode,
  MatchedBpsConcept,
  OntologyMatchType,
  OntologyResolutionOptions,
  OntologyResolutionResult,
} from "./types";

export type {
  BpsConceptNode,
  BpsDomainId,
  MatchedBpsConcept,
  OntologyMatchType,
  OntologyResolutionOptions,
  OntologyResolutionResult,
} from "./types";

/** All curated MVP Phase 1 BPS statistical ontology concepts. */
export const BPS_ONTOLOGY_CONCEPTS: readonly BpsConceptNode[] = [
  ...MACRO_ECONOMY_CONCEPTS,
  ...POVERTY_WELFARE_CONCEPTS,
  ...LABOR_CONCEPTS,
  ...HUMAN_DEV_CONCEPTS,
  ...DEMOGRAPHY_CONCEPTS,
  ...AGRICULTURE_CONCEPTS,
  ...TOURISM_TRADE_CONCEPTS,
  ...BUSINESS_KBLI_CONCEPTS,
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
 * Acronym collisions with Indonesian regions (e.g. NTB = Nusa Tenggara Barat)
 * that require an economic/statistical context token to trigger as a concept.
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

/**
 * Resolves a user query against the in-memory BPS Statistical Ontology.
 * Returns `activated: false` (pure pass-through) when no concept passes `minScore`.
 */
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

  const normalizedQuery = normalizeOntologyText(query);
  if (!normalizedQuery) return emptyResult;
  const paddedQuery = ` ${normalizedQuery} `;

  const queryTokens = extractContentTokens(normalizedQuery);
  const queryTokenSet = new Set(queryTokens);
  const rawUpperTokens = new Set(
    (query.match(/\b[A-Z]{2,5}\b/g) ?? []).map((t) => t),
  );

  const scored: MatchedBpsConcept[] = [];

  for (const entry of INDEXED_CONCEPTS) {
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
            ct.length >= 6 &&
            queryTokens.some((qt) => tokenFuzzyMatches(qt, ct))
          ) {
            fuzzyHits++;
            longTokenHits++;
          }
        }

        const totalHits = exactHits + fuzzyHits;
        const coverage = totalHits / ph.contentTokens.length;

        if (coverage === 1 && totalHits >= 2) {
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

  if (scored.length === 0) return emptyResult;

  // Sort by confidence score desc, then longer matched phrase desc for specificity
  scored.sort((a, b) => {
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
      if (!STRICT_UPPERCASE_ACRONYMS.has(ac.toUpperCase()) && ac.toLowerCase() !== "ntb") {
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

  return {
    activated: true,
    matches: topMatches,
    expandedKeywords: expandedKeywords.slice(0, 8),
    rerankTerms: rerankTerms.slice(0, 24),
    relatedConcepts,
    promptContext,
  };
}

/**
 * Convenience helper returning deduplicated BPS catalog synonym expansions
 * for `webapi.ts` dynamic variable search and scoring.
 */
export function getOntologySynonymExpansions(query: string): string[] {
  const res = resolveBpsOntology(query);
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
  for (const m of resolution.matches) {
    const c = m.concept;
    const prefNorm = normalizeOntologyText(c.prefLabel);
    if (prefNorm && hasWordBoundaryPhrase(normText, prefNorm)) {
      best = Math.max(best, 0.95);
      continue;
    }

    for (const ac of c.acronyms) {
      const acNorm = normalizeOntologyText(ac);
      if (
        acNorm &&
        !STRICT_UPPERCASE_ACRONYMS.has(ac.toUpperCase()) &&
        acNorm !== "ntb" &&
        hasWordBoundaryPhrase(normText, acNorm)
      ) {
        best = Math.max(best, 0.9);
      }
    }

    for (const kw of c.catalogKeywords) {
      const kwNorm = normalizeOntologyText(kw);
      if (kwNorm && hasWordBoundaryPhrase(normText, kwNorm)) {
        best = Math.max(best, 0.88);
      }
    }

    for (const alt of c.altLabels) {
      const altNorm = normalizeOntologyText(alt);
      if (altNorm && hasWordBoundaryPhrase(normText, altNorm)) {
        best = Math.max(best, 0.85);
      }
    }

    for (const subj of c.catalogSubjects ?? []) {
      const subjNorm = normalizeOntologyText(subj);
      if (subjNorm && hasWordBoundaryPhrase(normText, subjNorm)) {
        best = Math.max(best, 0.72);
      }
    }
  }

  return Math.round(best * 1000) / 1000;
}

/**
 * Exports the entire BPS ontology graph in W3C SKOS-compliant JSON-LD format
 * for interoperability with Satu Data Indonesia (SDI), RDF/SPARQL stores, or external tools.
 */
export function exportOntologyAsSkosJsonLd(): Record<string, unknown> {
  return {
    "@context": {
      skos: "http://www.w3.org/2004/02/skos/core#",
      xkos: "http://rdf-vocabulary.ddialliance.org/xkos#",
      dcterms: "http://purl.org/dc/terms/",
      bps: "https://bps.go.id/ontology/concept/",
      prefLabel: { "@id": "skos:prefLabel", "@language": "id" },
      altLabel: { "@id": "skos:altLabel", "@language": "id" },
      hiddenLabel: { "@id": "skos:hiddenLabel", "@language": "id" },
      definition: { "@id": "skos:definition", "@language": "id" },
      scopeNote: { "@id": "skos:scopeNote", "@language": "id" },
      broader: { "@id": "skos:broader", "@type": "@id" },
      narrower: { "@id": "skos:narrower", "@type": "@id" },
      related: { "@id": "skos:related", "@type": "@id" },
      hasPart: { "@id": "dcterms:hasPart", "@type": "@id" },
      source: { "@id": "dcterms:source" },
    },
    "@id": "https://bps.go.id/ontology/scheme/bps-statistics-v1",
    "@type": "skos:ConceptScheme",
    "dcterms:title": "Ontologi Statistik Badan Pusat Statistik (BPS) v1",
    "@graph": BPS_ONTOLOGY_CONCEPTS.map((c) => ({
      "@id": c.id,
      "@type": "skos:Concept",
      "skos:inScheme": { "@id": "https://bps.go.id/ontology/scheme/bps-statistics-v1" },
      prefLabel: c.prefLabel,
      altLabel: [...c.acronyms, ...c.altLabels],
      hiddenLabel: c.laymanTerms,
      definition: c.plainDefinition,
      ...(c.disambiguation ? { scopeNote: c.disambiguation } : {}),
      ...(c.sourceSurvey ? { source: c.sourceSurvey } : {}),
      ...(c.broader?.length ? { broader: c.broader } : {}),
      ...(c.narrower?.length ? { narrower: c.narrower } : {}),
      ...(c.components?.length ? { hasPart: c.components } : {}),
      ...(c.related?.length ? { related: c.related } : {}),
    })),
  };
}
