"use client";

import { useEffect, useMemo, useState } from "react";
import { buildExplorerGraphData } from "@/lib/bps/ontology/explorer-data";
import {
  OntologyExplorer,
  type ExplorerKbliCat,
  type ExplorerKbjiGroup,
  type ExplorerStats,
} from "@/components/OntologyExplorer";

interface OntologySummaryPayload {
  stats: ExplorerStats;
  kbli2025Categories: ExplorerKbliCat[];
  kbji2026Groups: ExplorerKbjiGroup[];
}

let cachedSummary: OntologySummaryPayload | null = null;

export interface EmbeddedOntologyPanelProps {
  conceptId: string;
  focusRequestKey: number;
  isMaximized?: boolean;
  isResultPanelHiddenDesktop?: boolean;
  onClose: () => void;
  onToggleMaximize?: () => void;
  onToggleResultPanelDesktop?: () => void;
  onAskQuery?: (query: string) => void;
}

/**
 * Lazy client container rendering the full BPS Knowledge Graph inside the
 * right-hand workspace pane without blocking initial chat page hydration.
 */
export function EmbeddedOntologyPanel({
  conceptId,
  focusRequestKey,
  isMaximized,
  isResultPanelHiddenDesktop,
  onClose,
  onToggleMaximize,
  onToggleResultPanelDesktop,
  onAskQuery,
}: EmbeddedOntologyPanelProps) {
  const { nodes, edges } = useMemo(() => buildExplorerGraphData(), []);
  const [summary, setSummary] = useState<OntologySummaryPayload | null>(() => cachedSummary);

  useEffect(() => {
    if (cachedSummary) {
      setSummary(cachedSummary);
      return;
    }

    const controller = new AbortController();
    fetch("/api/ontology?summary=1", { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<OntologySummaryPayload>) : null))
      .then((data) => {
        if (!data) return;
        cachedSummary = data;
        setSummary(data);
      })
      .catch(() => {
        // Ignore aborts/network hiccups; Tier 0 graph still renders immediately
      });

    return () => {
      controller.abort();
    };
  }, []);

  const stats: ExplorerStats = summary?.stats ?? {
    coreConcepts: nodes.length,
    coreRelations: edges.length,
    sqliteAvailable: false,
    totalSqliteConcepts: 0,
    totalClassificationItems: 0,
    byScheme: {},
  };

  return (
    <OntologyExplorer
      embedded
      nodes={nodes}
      edges={edges}
      stats={stats}
      kbli2025Categories={summary?.kbli2025Categories ?? []}
      kbji2026Groups={summary?.kbji2026Groups ?? []}
      initialTab="graph"
      initialConceptId={conceptId}
      focusRequestKey={focusRequestKey}
      isMaximized={isMaximized}
      isResultPanelHiddenDesktop={isResultPanelHiddenDesktop}
      onCloseEmbedded={onClose}
      onToggleMaximize={onToggleMaximize}
      onToggleResultPanelDesktop={onToggleResultPanelDesktop}
      onAskQuery={onAskQuery}
    />
  );
}
