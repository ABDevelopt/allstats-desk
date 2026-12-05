import type { Metadata } from "next";
import { BPS_ONTOLOGY_CONCEPTS } from "@/lib/bps/ontology";
import {
  getOntologyClassificationSummary,
  getOntologyStoreStats,
} from "@/lib/bps/ontology/sqlite-store";
import {
  OntologyExplorer,
  type ExplorerEdge,
  type ExplorerNode,
} from "@/components/OntologyExplorer";

export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "Ontologi Statistik BPS | Allstats Desk",
  description:
    "Visualisasi graf semantik konsep statistik BPS, standar data nasional (SDSN), klasifikasi KBLI 2025 (22 kategori A-V), dan KBJI 2026 (6-digit).",
};

export default function OntologyPage() {
  const nodes: ExplorerNode[] = BPS_ONTOLOGY_CONCEPTS.map((c) => ({
    id: c.id,
    label: c.prefLabel,
    domain: c.domain,
    entityKind: c.entityKind === "activity" ? "activity" : "indicator",
    altLabels: Array.from(new Set([...c.acronyms, ...c.altLabels])).filter(
      (a) => a.trim().toLowerCase() !== c.prefLabel.trim().toLowerCase(),
    ),
    hiddenLabels: c.laymanTerms,
    definition: c.plainDefinition,
    disambiguation: c.disambiguation ?? null,
    unit: c.unit ?? null,
    sourceSurvey: c.sourceSurvey ?? null,
  }));

  const edges: ExplorerEdge[] = [];
  const seen = new Set<string>();
  const addEdges = (from: string, list: string[] | undefined, rel: ExplorerEdge["rel"]) => {
    for (const to of list ?? []) {
      const key =
        rel === "related" || rel === "confusedWith"
          ? `${[from, to].sort().join("|")}|${rel}`
          : `${from}|${to}|${rel}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push({ source: from, target: to, rel });
      }
    }
  };

  for (const c of BPS_ONTOLOGY_CONCEPTS) {
    addEdges(c.id, c.broader, "broader");
    addEdges(c.id, c.narrower, "narrower");
    addEdges(c.id, c.components, "hasPart");
    addEdges(c.id, c.related, "related");
    addEdges(c.id, c.confusedWith, "confusedWith");
  }

  const stats = getOntologyStoreStats();
  const { kbli2025Categories, kbji2026Groups } = getOntologyClassificationSummary();

  return (
    <OntologyExplorer
      nodes={nodes}
      edges={edges}
      stats={{
        coreConcepts: stats.coreConcepts,
        coreRelations: stats.coreRelations,
        sqliteAvailable: stats.sqliteAvailable,
        totalSqliteConcepts: stats.totalSqliteConcepts,
        totalClassificationItems: stats.totalClassificationItems,
        byScheme: stats.byScheme,
      }}
      kbli2025Categories={kbli2025Categories}
      kbji2026Groups={kbji2026Groups}
    />
  );
}
