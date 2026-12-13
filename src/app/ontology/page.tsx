import type { Metadata } from "next";
import { buildExplorerGraphData } from "@/lib/bps/ontology/explorer-data";
import {
  getOntologyClassificationSummary,
  getOntologyStoreStats,
} from "@/lib/bps/ontology/sqlite-store";
import { OntologyExplorer } from "@/components/OntologyExplorer";

export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "Knowledge Graph Statistik BPS | Allstats Desk",
  description:
    "Visualisasi knowledge graph konsep statistik BPS, standar data nasional (SDSN), klasifikasi KBLI 2025 (22 kategori A-V), dan KBJI 2026 (6-digit).",
};

interface OntologyPageProps {
  searchParams?: Promise<{
    tab?: string;
    concept?: string;
    q?: string;
    kbli?: string;
    kbji?: string;
  }>;
}

export default async function OntologyPage({ searchParams }: OntologyPageProps) {
  const params = (await searchParams) ?? {};
  const { nodes, edges } = buildExplorerGraphData();

  const stats = getOntologyStoreStats();
  const { kbli2025Categories, kbji2026Groups } = getOntologyClassificationSummary();

  const rawTab = params.tab === "standards" ? "search" : params.tab;
  const validTabs = new Set(["graph", "search", "kbli", "kbji"]);
  const initialTab =
    rawTab && validTabs.has(rawTab)
      ? (rawTab as "graph" | "search" | "kbli" | "kbji")
      : undefined;
  const initialConceptId =
    params.concept && nodes.some((n) => n.id === params.concept)
      ? params.concept
      : undefined;
  const initialQuery = params.q?.trim().slice(0, 120) || undefined;
  const initialKbliCat =
    params.kbli && kbli2025Categories.some((c) => c.code === params.kbli)
      ? params.kbli
      : undefined;
  const initialKbjiGroup =
    params.kbji && kbji2026Groups.some((g) => g.code === params.kbji)
      ? params.kbji
      : undefined;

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
      initialTab={initialTab}
      initialConceptId={initialConceptId}
      initialQuery={initialQuery}
      initialKbliCat={initialKbliCat}
      initialKbjiGroup={initialKbjiGroup}
    />
  );
}
