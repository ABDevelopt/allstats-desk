/**
 * SKOS/XKOS/PROV-O/BPS-INDAH-v3.0-aligned TypeScript contracts for the
 * full-scale 4-tier BPS Statistical Ontology Engine.
 *
 * Dual-Contract Architecture:
 * - Contract A (`resolveBpsOntology`): Tier 0 Core Strategic Gold in-memory (<1 ms),
 *   strict pass-through for long-tail queries, drives search expansion & Stage-2 weighting.
 * - Contract B (`lookupBpsKnowledge`, `resolveBpsClassification`): Tier 0 + Tier 1 + Tier 2
 *   read-only SQLite FTS5 & B-Tree code store (<5 ms) for definitions, standards, & XKOS codes
 *   without altering Stage-2 Cross-Encoder weights.
 */

export type BpsDomainId =
  | "macro-economy"
  | "poverty-welfare"
  | "labor"
  | "human-dev"
  | "demography"
  | "agriculture"
  | "tourism-trade"
  | "business-kbli"
  | "social-environment"
  | "surveys-activities";

export type OntologyTier = 0 | 1 | 2 | 3;

export type OntologyEntityKind =
  | "indicator"
  | "activity"
  | "classification"
  | "subject"
  | "variable";

export type OntologySchemeId =
  | "bps"
  | "sdsn"
  | "sirusa"
  | "msind"
  | "msvar"
  | "mskeg"
  | "csa"
  | "kbli2025"
  | "kbli2020"
  | "kbji2026"
  | "kbki2015"
  | "hs";

export interface BpsConceptProvenance {
  /** Authoritative source registry (e.g. "ms-sds", "sirusa", "mskeg", "buku-kode-sakernas-2026"). */
  sourceRegistry: string;
  /** External source IDs (e.g. `{ kodeSds: "SDS-001", indahId: "123" }`). */
  externalIds?: Record<string, string>;
  /** ISO date (YYYY-MM-DD) when this record was last verified. */
  lastVerifiedAt?: string;
}

export interface BpsConceptLifecycle {
  status: "active" | "candidate" | "deprecated";
  version?: string;
  deprecated?: boolean;
  replacedBy?: string;
}

export interface BpsConceptMappings {
  exactMatch?: string[];
  closeMatch?: string[];
  /** XKOS edition correspondence (e.g. kbli2025:05101 -> kbli2020:05100). */
  correspondsTo?: string[];
}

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

  /** v2 full-scale metadata extensions (optional for backwards compatibility; default Tier 0). */
  tier?: OntologyTier;
  scheme?: OntologySchemeId;
  entityKind?: OntologyEntityKind;
  code?: string;
  formula?: string;
  measure?: string;
  provenance?: BpsConceptProvenance;
  lifecycle?: BpsConceptLifecycle;
  mappings?: BpsConceptMappings;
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

/** Contract B: Multi-tier authoritative knowledge record (Tier 0 + Tier 1 + Tier 2 SQLite). */
export interface KnowledgeLookupRecord {
  id: string;
  tier: OntologyTier;
  scheme: string;
  entityKind: OntologyEntityKind;
  code?: string | null;
  prefLabel: string;
  altLabels: string[];
  definition: string;
  disambiguation?: string | null;
  unit?: string | null;
  measure?: string | null;
  formula?: string | null;
  subjectCsa?: string | null;
  sourceSurvey?: string | null;
  sourceRegistry?: string | null;
  externalId?: string | null;
  score: number;
}

export interface KnowledgeLookupOptions {
  limit?: number;
  tiers?: OntologyTier[];
  schemes?: string[];
  includeTier0?: boolean;
}

export interface KnowledgeLookupResult {
  query: string;
  storeAvailable: boolean;
  records: KnowledgeLookupRecord[];
}

/** Contract B: XKOS hierarchical classification record (KBLI 2025, KBJI 2026, HS, SDSN Kategori). */
export interface ClassificationRecord {
  id: string;
  scheme: string;
  code: string;
  level: string;
  depth: number;
  parentCode: string | null;
  label: string;
  description: string | null;
  correspondsTo?: string[];
  score: number;
}

export interface ClassificationLookupOptions {
  scheme?: string;
  limit?: number;
  includeHierarchy?: boolean;
}

export interface ClassificationLookupResult {
  query: string;
  detectedScheme: string | null;
  detectedCode: string | null;
  storeAvailable: boolean;
  exactMatch: ClassificationRecord | null;
  parent: ClassificationRecord | null;
  children: ClassificationRecord[];
  matches: ClassificationRecord[];
}

export interface OntologyStoreStats {
  coreConcepts: number;
  coreRelations: number;
  sqliteAvailable: boolean;
  sqlitePath: string | null;
  version: string | null;
  builtAt: string | null;
  totalSqliteConcepts: number;
  totalClassificationItems: number;
  byTier: Record<string, number>;
  byScheme: Record<string, number>;
}
