/**
 * SKOS/XKOS-aligned TypeScript contracts for the BPS Statistical Ontology Engine.
 * Designed for <5 ms in-memory semantic resolution, query expansion, reranking,
 * anti-hallucination definition grounding, and optional SKOS JSON-LD export.
 */

export type BpsDomainId =
  | "macro-economy"
  | "poverty-welfare"
  | "labor"
  | "human-dev"
  | "demography"
  | "agriculture"
  | "tourism-trade"
  | "business-kbli";

export interface BpsConceptNode {
  /** URI-style canonical ID (SKOS-ready), e.g. "bps:gini_ratio". */
  id: string;
  /** Statistical domain group. */
  domain: BpsDomainId;
  /** Canonical BPS Indonesian preferred label (skos:prefLabel). */
  prefLabel: string;
  /** Official BPS acronyms / short codes, e.g. ["NTP"], ["TPT"]. */
  acronyms: string[];
  /** Official alternate labels, synonyms, or English equivalents (skos:altLabel). */
  altLabels: string[];
  /** Everyday / layman phrases used by the public or policymakers that map to this concept. */
  laymanTerms: string[];
  /** Effective 1-2 word catalog search keywords for BPS tables, publications, and BRS. */
  catalogKeywords: string[];
  /** Optional BPS catalog subject names used as reranking signals. */
  catalogSubjects?: string[];

  /** SKOS/XKOS semantic graph relations (referencing other concept IDs). */
  broader?: string[];
  narrower?: string[];
  /** Composite index components (e.g. IPM -> AHH, HLS, RLS, Pengeluaran Riil per Kapita). */
  components?: string[];
  related?: string[];
  /** Concepts commonly confused with this concept by users. */
  confusedWith?: string[];

  /** Plain-language, methodologically accurate 1-2 sentence BPS definition. */
  plainDefinition: string;
  /** Concise note distinguishing this concept from commonly confused concepts. */
  disambiguation?: string;
  /** Typical measurement unit (e.g. "Persen", "Indeks (0-1)", "Rupiah"). */
  unit?: string;
  /** Authoritative BPS survey/census/compilation source. */
  sourceSurvey?: string;
  /** Frequent analytical breakdowns / dimensions. */
  commonDimensions?: string[];
}

export type OntologyMatchType =
  | "acronym"
  | "prefLabel"
  | "altLabel"
  | "layman"
  | "fuzzy";

export interface MatchedBpsConcept {
  concept: BpsConceptNode;
  /** Normalized match confidence score in 0..1. */
  score: number;
  matchType: OntologyMatchType;
  /** The specific normalized phrase or acronym that triggered the match. */
  matchedPhrase: string;
}

export interface OntologyResolutionOptions {
  /** Maximum number of top concepts returned (default: 3). */
  maxMatches?: number;
  /** Minimum confidence score required to activate ontology (default: 0.62). */
  minScore?: number;
}

export interface OntologyResolutionResult {
  /** True when at least one concept passes the threshold; false signals pure pass-through. */
  activated: boolean;
  /** Top matched concepts (capped for precision and token efficiency). */
  matches: MatchedBpsConcept[];
  /** Priority-ordered, deduplicated BPS catalog search keywords. */
  expandedKeywords: string[];
  /** Normalized semantic phrases used by ontology-aware rerankers. */
  rerankTerms: string[];
  /** 1-hop graph neighbors (narrower, components, confusedWith, related). */
  relatedConcepts: BpsConceptNode[];
  /** Compact (~150-280 tokens) grounding block for selective LLM prompt injection. */
  promptContext: string;
}
