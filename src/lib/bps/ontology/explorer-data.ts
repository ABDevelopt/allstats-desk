import { BPS_ONTOLOGY_CONCEPTS } from "@/lib/bps/ontology";

export interface ExplorerNode {
  id: string;
  label: string;
  domain: string;
  entityKind: "indicator" | "activity";
  altLabels: string[];
  hiddenLabels: string[];
  definition: string;
  disambiguation: string | null;
  unit: string | null;
  sourceSurvey: string | null;
}

export interface ExplorerEdge {
  source: string;
  target: string;
  rel: "broader" | "narrower" | "hasPart" | "related" | "confusedWith";
}

/**
 * Builds normalized graph nodes and deduplicated edges from Tier 0 ontology concepts.
 * Safe for both SSR pages and client-side embedded panels (no Node-only imports).
 */
export function buildExplorerGraphData(): {
  nodes: ExplorerNode[];
  edges: ExplorerEdge[];
} {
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
  const addEdges = (
    from: string,
    list: string[] | undefined,
    rel: ExplorerEdge["rel"],
  ) => {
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

  return { nodes, edges };
}
