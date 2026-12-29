"use client";

import {
  ViewTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import {
  ArrowLeft,
  ChevronDown,
  Download,
  ExternalLink,
  Loader2,
  Maximize2,
  Minimize2,
  Network,
  PanelRightClose,
  RotateCcw,
  Search,
} from "lucide-react";
import { markInternalQueryNavigation } from "@/lib/security/client-url";
import type {
  ExplorerEdge,
  ExplorerNode,
} from "@/lib/bps/ontology/explorer-data";
import { AppHeader } from "@/components/AppHeader";
import { LatexFormula } from "@/components/LatexFormula";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  CONCEPT_READING_GUIDES,
  KBLI_2025_MIGRATION_HIGHLIGHTS,
  KBLI_EVERYDAY_CASES,
  KBJI_EVERYDAY_CASES,
} from "@/lib/bps/ontology/learning-guides";
import {
  getDimensionProfileForConcept,
  getDisseminationForConcept,
} from "@/lib/bps/ontology/dissemination";

const OntologyGraph3D = dynamic(
  () => import("@/components/OntologyGraph3D").then((m) => m.OntologyGraph3D),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="allstats-skeleton flex h-[420px] items-center justify-center gap-2.5 text-sm text-[var(--text-secondary)] sm:h-[560px]"
      >
        <span className="inline-flex items-center gap-2.5 rounded-[10px] bg-[var(--bg-surface)]/85 px-4 py-2 backdrop-blur-sm">
          <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
          <span>Memuat graf 3D...</span>
        </span>
      </div>
    ),
  },
);
import {
  BTN_NEUTRAL,
  BTN_PRIMARY,
  CALLOUT,
  CHIP,
  CHIP_OFF,
  CHIP_ON,
  FIELD_LABEL,
  FLOATING,
  FOCUS,
  HEADER_BTN,
  INPUT,
  LIST_ROW,
  PAGE_BG,
  PAGE_MAIN_PADDING,
  PAGE_WIDTH,
  PANEL,
  TEXT,
} from "@/lib/ui/styles";

export type { ExplorerEdge, ExplorerNode };

export interface ExplorerKbliCat {
  code: string;
  label: string;
  correspondsTo: string[];
  groups5Digit: number;
}

export interface ExplorerKbjiGroup {
  code: string;
  label: string;
  jobs6Digit: number;
}

export interface ExplorerStats {
  coreConcepts: number;
  coreRelations: number;
  sqliteAvailable: boolean;
  totalSqliteConcepts: number;
  totalClassificationItems: number;
  byScheme: Record<string, number>;
}

interface LiveKnowledgeRecord {
  id: string;
  tier: number;
  scheme: string;
  code?: string | null;
  prefLabel: string;
  definition: string;
  unit?: string | null;
  measure?: string | null;
  subjectCsa?: string | null;
  sourceSurvey?: string | null;
}

interface LiveClassRecord {
  id: string;
  scheme: string;
  code: string;
  level: string;
  depth: number;
  parentCode: string | null;
  label: string;
  description: string | null;
  correspondsTo?: string[];
}

interface LiveCoreMatch {
  id: string;
  prefLabel: string;
  plainDefinition: string;
  unit?: string | null;
}

interface OntologyExplorerProps {
  nodes: ExplorerNode[];
  edges: ExplorerEdge[];
  stats: ExplorerStats;
  kbli2025Categories: ExplorerKbliCat[];
  kbji2026Groups: ExplorerKbjiGroup[];
  initialTab?: ActiveTab;
  initialConceptId?: string;
  initialQuery?: string;
  initialKbliCat?: string;
  initialKbjiGroup?: string;
  embedded?: boolean;
  focusRequestKey?: number;
  isMaximized?: boolean;
  isResultPanelHiddenDesktop?: boolean;
  onCloseEmbedded?: () => void;
  onToggleMaximize?: () => void;
  onToggleResultPanelDesktop?: () => void;
  onAskQuery?: (query: string) => void;
}

const GROUPS = {
  ekonomi: { label: "Ekonomi & Usaha", light: "#003c80", dark: "#7aa7ff" },
  sosial: { label: "Sosial & Penduduk", light: "#00669e", dark: "#22d3ee" },
  pertanian: { label: "Pertanian", light: "#3b7a17", dark: "#a3e635" },
  sensus: { label: "Sensus & Survei", light: "#b45309", dark: "#fb923c" },
} as const;
type GroupId = keyof typeof GROUPS;
type GroupFilter = "all" | GroupId;

const DOMAIN_META: Record<string, { label: string; group: GroupId }> = {
  "macro-economy": { label: "Ekonomi Makro", group: "ekonomi" },
  "business-kbli": { label: "Usaha & Klasifikasi", group: "ekonomi" },
  "tourism-trade": { label: "Pariwisata & Dagang", group: "ekonomi" },
  "poverty-welfare": { label: "Kemiskinan & Kesejahteraan", group: "sosial" },
  labor: { label: "Ketenagakerjaan", group: "sosial" },
  "human-dev": { label: "Pembangunan Manusia", group: "sosial" },
  demography: { label: "Kependudukan", group: "sosial" },
  "social-environment": { label: "Sosial & Lingkungan", group: "sosial" },
  agriculture: { label: "Pertanian", group: "pertanian" },
  "surveys-activities": { label: "Sensus & Survei", group: "sensus" },
};

type ActiveTab = "graph" | "search" | "kbli" | "kbji";
type RelFilter = "all" | "hierarchy" | "confusedWith" | "related";

const TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: "graph", label: "Graf Konsep 3D" },
  { id: "search", label: "Cari Standar" },
  { id: "kbli", label: "KBLI 2025" },
  { id: "kbji", label: "KBJI 2026" },
];

const REL_LABELS: Record<ExplorerEdge["rel"], string> = {
  broader: "Induk",
  narrower: "Turunan",
  hasPart: "Komponen",
  confusedWith: "Sering tertukar",
  related: "Terkait",
};

const SCHEME_CHIPS = [
  { id: "all", label: "Semua" },
  { id: "sdsn", label: "SDSN" },
  { id: "sirusa", label: "SIRUSA" },
  { id: "kbli2025", label: "KBLI 2025" },
  { id: "kbji2026", label: "KBJI 2026" },
];

const SEARCH_SUGGESTIONS: Array<{ query: string; hint: string }> = [
  { query: "garis kemiskinan", hint: "Konsep & standar statistik" },
  { query: "KBLI 05101", hint: "Kelompok usaha 5-digit" },
  { query: "KBJI 0111.01", hint: "Jabatan 6-digit Sakernas" },
  { query: "pertambangan batu bara", hint: "Klasifikasi & metadata" },
];

function groupOfDomain(domain: string): GroupId {
  return DOMAIN_META[domain]?.group ?? "ekonomi";
}

function groupColor(domain: string, dark: boolean): string {
  const g = GROUPS[groupOfDomain(domain)];
  return dark ? g.dark : g.light;
}

async function copyCode(code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    toast.success(`Kode ${code} disalin.`);
  } catch {
    toast.error("Gagal menyalin kode.");
  }
}

function Spinner() {
  return (
    <Loader2
      className="h-4 w-4 shrink-0 motion-safe:animate-spin"
      aria-hidden="true"
    />
  );
}

function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className={`${PANEL} flex flex-wrap items-center justify-between gap-4 p-5 text-sm`}
    >
      <span className="text-[var(--text-primary)]">{message}</span>
      <button type="button" onClick={onRetry} className={BTN_NEUTRAL}>
        Coba lagi
      </button>
    </div>
  );
}

function OntologyQueryAction({
  query,
  className,
  onAskQuery,
  children,
}: {
  query: string;
  className: string;
  onAskQuery?: (query: string) => void;
  children: ReactNode;
}) {
  if (onAskQuery) {
    return (
      <button type="button" onClick={() => onAskQuery(query)} className={className}>
        {children}
      </button>
    );
  }
  return (
    <Link
      href={`/?q=${encodeURIComponent(query)}`}
      onClick={() => markInternalQueryNavigation(query)}
      className={className}
    >
      {children}
    </Link>
  );
}

function DrillPanel({
  scheme,
  rootCode,
  title,
  middleHint,
  onAskQuery,
}: {
  scheme: "kbli2025" | "kbji2026";
  rootCode: string;
  title: string;
  middleHint: string;
  onAskQuery?: (query: string) => void;
}) {
  const [middle, setMiddle] = useState<LiveClassRecord[] | null>(null);
  const [middleError, setMiddleError] = useState(false);
  const [open, setOpen] = useState<Record<string, LiveClassRecord[] | "loading" | "error">>({});

  const loadMiddle = useCallback(async () => {
    setMiddle(null);
    setMiddleError(false);
    try {
      const res = await fetch(
        `/api/ontology?code=${encodeURIComponent(rootCode)}&scheme=${scheme}&limit=200`,
      );
      if (!res.ok) throw new Error("http");
      const data = (await res.json()) as { children?: LiveClassRecord[] };
      setMiddle(data.children ?? []);
    } catch {
      setMiddleError(true);
    }
  }, [rootCode, scheme]);

  useEffect(() => {
    void loadMiddle();
  }, [loadMiddle]);

  const toggle = useCallback(
    async (code: string) => {
      if (open[code] && open[code] !== "error") {
        setOpen((prev) => {
          const next = { ...prev };
          delete next[code];
          return next;
        });
        return;
      }
      setOpen((prev) => ({ ...prev, [code]: "loading" }));
      try {
        const res = await fetch(
          `/api/ontology?code=${encodeURIComponent(code)}&scheme=${scheme}&limit=200`,
        );
        if (!res.ok) throw new Error("http");
        const data = (await res.json()) as { children?: LiveClassRecord[] };
        setOpen((prev) => ({ ...prev, [code]: data.children ?? [] }));
      } catch {
        setOpen((prev) => ({ ...prev, [code]: "error" }));
      }
    },
    [open, scheme],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className={TEXT.h2}>{title}</h2>
          <p className={`mt-1 ${TEXT.meta}`}>{middleHint}</p>
        </div>
        <OntologyQueryAction
          query={title.replace(/^Kategori\s+[A-Z]:\s*|^Golongan pokok\s+\d+:\s*/i, "")}
          onAskQuery={onAskQuery}
          className={`${BTN_NEUTRAL} shrink-0`}
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Cari data terkait</span>
        </OntologyQueryAction>
      </div>

      {middleError && (
        <ErrorBox
          message="Rincian klasifikasi gagal dimuat dari server."
          onRetry={() => void loadMiddle()}
        />
      )}

      {!middleError && middle === null && (
        <div role="status" className="flex items-center gap-2.5 py-2 text-sm text-[var(--text-secondary)]">
          <Spinner />
          <span>Memuat rincian...</span>
        </div>
      )}

      {middle && middle.length === 0 && (
        <p className="py-2 text-sm text-[var(--text-secondary)]">
          Tidak ada turunan untuk kode ini. Pilih kategori lain di sebelah kiri.
        </p>
      )}

      {middle && middle.length > 0 && (
        <ul className="space-y-2">
          {middle.map((mid) => {
            const state = open[mid.code];
            const isOpen = Array.isArray(state) || state === "loading";
            return (
              <li key={mid.id}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => void toggle(mid.code)}
                  className={`flex min-h-[46px] w-full cursor-pointer items-center gap-3 rounded-[12px] bg-[var(--bg-app)] px-4 py-3 text-left text-sm font-medium transition hover:bg-[var(--bg-elevated)] motion-reduce:transition-none ${FOCUS}`}
                >
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform motion-reduce:transition-none ${isOpen ? "" : "-rotate-90"}`}
                    aria-hidden="true"
                  />
                  <span className="shrink-0 font-semibold tabular-nums text-[#003c80] dark:text-sky-300">
                    {mid.code}
                  </span>
                  <span className="flex-1 text-[var(--text-primary)]">{mid.label}</span>
                </button>

                {state === "loading" && (
                  <div
                    role="status"
                    className="flex items-center gap-2 px-4 py-2.5 text-xs text-[var(--text-secondary)]"
                  >
                    <Spinner />
                    <span>Memuat kode rinci...</span>
                  </div>
                )}
                {state === "error" && (
                  <div className="px-4 py-2.5">
                    <ErrorBox
                      message={`Kode rinci ${mid.code} gagal dimuat.`}
                      onRetry={() => void toggle(mid.code)}
                    />
                  </div>
                )}
                {Array.isArray(state) && (
                  <ul className="mt-1.5 space-y-1.5 pl-5">
                    {state.length === 0 && (
                      <li className="px-4 py-2 text-xs text-[var(--text-secondary)]">
                        Tidak ada kode rinci di bawah {mid.code}.
                      </li>
                    )}
                    {state.map((leaf) => (
                      <li key={leaf.id}>
                        <button
                          type="button"
                          onClick={() => void copyCode(leaf.code)}
                          aria-label={`Salin kode ${leaf.code}: ${leaf.label}`}
                          className={`flex min-h-[44px] w-full cursor-pointer items-baseline gap-3 rounded-[10px] border border-transparent px-4 py-2.5 text-left text-sm transition hover:border-slate-200/90 hover:bg-[var(--bg-app)] motion-reduce:transition-none dark:hover:border-slate-700 ${FOCUS}`}
                        >
                          <span className="shrink-0 font-semibold tabular-nums text-[var(--text-primary)]">
                            {leaf.code}
                          </span>
                          <span className="flex-1 text-[var(--text-secondary)]">{leaf.label}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className={TEXT.meta}>Klik kode rinci untuk menyalin ke papan klip.</p>
    </div>
  );
}

export function OntologyExplorer({
  nodes: rawNodes,
  edges: rawEdges,
  stats,
  kbli2025Categories,
  kbji2026Groups,
  initialTab,
  initialConceptId,
  initialQuery,
  initialKbliCat,
  initialKbjiGroup,
  embedded = false,
  focusRequestKey,
  isMaximized = false,
  isResultPanelHiddenDesktop = false,
  onCloseEmbedded,
  onToggleMaximize,
  onToggleResultPanelDesktop,
  onAskQuery,
}: OntologyExplorerProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialTab ?? "graph");
  const [downloadOpen, setDownloadOpen] = useState(false);

  // Graf 3D
  const [graphSearch, setGraphSearch] = useState(
    initialTab === "graph" || !initialTab ? (initialQuery ?? "") : "",
  );
  const [activeGroup, setActiveGroup] = useState<GroupFilter>("all");
  const [relFilter, setRelFilter] = useState<RelFilter>("all");
  const [selectedId, setSelectedId] = useState<string>(initialConceptId ?? "bps:ipm");
  const [graphSummary, setGraphSummary] = useState<string>(
    `${rawNodes.length} konsep · ${rawEdges.length} relasi`,
  );
  const [fitSignal, setFitSignal] = useState(0);

  // Pencarian standar
  const [liveQuery, setLiveQuery] = useState(
    initialTab === "search" ? (initialQuery ?? "") : "",
  );
  const [liveScheme, setLiveScheme] = useState("all");
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState(false);
  const [liveKnowledge, setLiveKnowledge] = useState<LiveKnowledgeRecord[]>([]);
  const [liveClasses, setLiveClasses] = useState<LiveClassRecord[]>([]);
  const [liveCoreMatches, setLiveCoreMatches] = useState<LiveCoreMatch[]>([]);
  const [liveSearched, setLiveSearched] = useState<string | null>(null);
  const liveRequestRef = useRef(0);

  // KBLI / KBJI
  const [kbliFilter, setKbliFilter] = useState(
    initialTab === "kbli" ? (initialQuery ?? "") : "",
  );
  const [showKbliMigration, setShowKbliMigration] = useState(false);
  const [selectedKbliCat, setSelectedKbliCat] = useState<string | null>(
    initialKbliCat ?? kbli2025Categories[0]?.code ?? null,
  );
  const [selectedKbjiGp, setSelectedKbjiGp] = useState<string | null>(
    initialKbjiGroup ?? kbji2026Groups[0]?.code ?? null,
  );
  const kbliPanelRef = useRef<HTMLDivElement | null>(null);
  const kbjiPanelRef = useRef<HTMLDivElement | null>(null);
  const downloadWrapRef = useRef<HTMLDivElement | null>(null);
  const downloadTriggerRef = useRef<HTMLButtonElement | null>(null);

  const nodeMap = useMemo(
    () => new Map<string, ExplorerNode>(rawNodes.map((n) => [n.id, n])),
    [rawNodes],
  );

  // Pitfall guard 2: allow parent chat buttons to refocus a concept while embedded panel is open
  const prevConceptFocusRef = useRef<{ id?: string; key?: number }>({
    id: initialConceptId,
    key: focusRequestKey,
  });
  useEffect(() => {
    const prev = prevConceptFocusRef.current;
    if (prev.id === initialConceptId && prev.key === focusRequestKey) return;
    prevConceptFocusRef.current = { id: initialConceptId, key: focusRequestKey };
    if (initialConceptId && nodeMap.has(initialConceptId)) {
      setSelectedId(initialConceptId);
      setActiveTab("graph");
      setActiveGroup("all");
      setGraphSearch("");
      setRelFilter("all");
    }
  }, [initialConceptId, focusRequestKey, nodeMap]);

  // Pitfall guard 3: select default KBLI/KBJI categories once async summary finishes loading
  useEffect(() => {
    if (selectedKbliCat === null && kbli2025Categories.length > 0) {
      setSelectedKbliCat(kbli2025Categories[0]!.code);
    }
  }, [selectedKbliCat, kbli2025Categories]);

  useEffect(() => {
    if (selectedKbjiGp === null && kbji2026Groups.length > 0) {
      setSelectedKbjiGp(kbji2026Groups[0]!.code);
    }
  }, [selectedKbjiGp, kbji2026Groups]);

  useEffect(() => {
    if (embedded || typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (activeTab !== "graph") {
      params.set("tab", activeTab);
    }
    if (activeTab === "graph" && selectedId && selectedId !== "bps:ipm") {
      params.set("concept", selectedId);
    }
    if (activeTab === "graph" && graphSearch.trim()) {
      params.set("q", graphSearch.trim());
    } else if (activeTab === "search" && (liveSearched ?? liveQuery).trim()) {
      params.set("q", (liveSearched ?? liveQuery).trim());
    } else if (activeTab === "kbli") {
      if (selectedKbliCat) params.set("kbli", selectedKbliCat);
      if (kbliFilter.trim()) params.set("q", kbliFilter.trim());
    } else if (activeTab === "kbji" && selectedKbjiGp) {
      params.set("kbji", selectedKbjiGp);
    }
    const qs = params.toString();
    const nextUrl = qs ? `/ontology?${qs}` : "/ontology";
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [
    embedded,
    activeTab,
    selectedId,
    graphSearch,
    liveSearched,
    liveQuery,
    selectedKbliCat,
    kbliFilter,
    selectedKbjiGp,
  ]);

  useEffect(() => {
    if (!downloadOpen) return;
    const firstItem = downloadWrapRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
    firstItem?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDownloadOpen(false);
        downloadTriggerRef.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!downloadWrapRef.current?.contains(e.target as Node)) setDownloadOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [downloadOpen]);

  const visibleNodeIds = useMemo(() => {
    const q = graphSearch.trim().toLowerCase();
    const ids = new Set<string>();
    for (const n of rawNodes) {
      if (activeGroup !== "all" && groupOfDomain(n.domain) !== activeGroup) continue;
      if (
        q &&
        !n.id.toLowerCase().includes(q) &&
        !n.label.toLowerCase().includes(q) &&
        !n.altLabels.some((a) => a.toLowerCase().includes(q)) &&
        !n.hiddenLabels.some((h) => h.toLowerCase().includes(q))
      ) {
        continue;
      }
      ids.add(n.id);
    }
    return ids;
  }, [rawNodes, activeGroup, graphSearch]);

  useEffect(() => {
    setFitSignal((s) => s + 1);
  }, [activeGroup]);

  const runLiveSearch = useCallback(async (q: string, scheme: string) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setLiveKnowledge([]);
      setLiveClasses([]);
      setLiveCoreMatches([]);
      setLiveSearched(null);
      setLiveError(false);
      return;
    }
    const requestId = ++liveRequestRef.current;
    setLiveLoading(true);
    setLiveError(false);
    try {
      const params = new URLSearchParams({ q: trimmed, tier: "all", limit: "15" });
      if (scheme !== "all") params.set("scheme", scheme);
      const res = await fetch(`/api/ontology?${params.toString()}`);
      if (!res.ok) throw new Error("http");
      const data = (await res.json()) as {
        matches?: LiveCoreMatch[];
        knowledgeRecords?: LiveKnowledgeRecord[];
        classification?: { matches?: LiveClassRecord[] };
      };
      if (requestId !== liveRequestRef.current) return;
      const coreMatches = data.matches ?? [];
      const coreIds = new Set(coreMatches.map((m) => m.id));
      setLiveCoreMatches(coreMatches);
      setLiveKnowledge((data.knowledgeRecords ?? []).filter((r) => !coreIds.has(r.id)));
      setLiveClasses(data.classification?.matches ?? []);
      setLiveSearched(trimmed);
    } catch {
      if (requestId !== liveRequestRef.current) return;
      setLiveError(true);
      setLiveSearched(trimmed);
    } finally {
      if (requestId === liveRequestRef.current) setLiveLoading(false);
    }
  }, []);

  const didAutoLiveSearchRef = useRef(false);
  useEffect(() => {
    if (didAutoLiveSearchRef.current) return;
    if (initialTab === "search" && initialQuery) {
      didAutoLiveSearchRef.current = true;
      void runLiveSearch(initialQuery, "all");
    }
  }, [initialTab, initialQuery, runLiveSearch]);

  const scrollPanelIntoView = (ref: { current: HTMLDivElement | null }) => {
    if (typeof window === "undefined" || window.innerWidth >= 1024) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.requestAnimationFrame(() =>
      ref.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }),
    );
  };

  const selectedNode = nodeMap.get(selectedId) ?? rawNodes[0];
  const selectedNeighbors = useMemo(() => {
    if (!selectedNode) return [];
    const out: Array<{ target: ExplorerNode; rel: ExplorerEdge["rel"] }> = [];
    for (const e of rawEdges) {
      if (e.source === selectedNode.id) {
        const target = nodeMap.get(e.target);
        if (target) out.push({ target, rel: e.rel });
      } else if (e.target === selectedNode.id) {
        const target = nodeMap.get(e.source);
        if (target) {
          const inv: ExplorerEdge["rel"] =
            e.rel === "broader" ? "narrower" : e.rel === "narrower" ? "broader" : e.rel;
          out.push({ target, rel: inv });
        }
      }
    }
    return out;
  }, [selectedNode, rawEdges, nodeMap]);

  const selectedOtherTerms = useMemo(() => {
    if (!selectedNode) return [];
    return Array.from(new Set([...selectedNode.altLabels, ...selectedNode.hiddenLabels]));
  }, [selectedNode]);

  const selectedGuide = selectedNode ? CONCEPT_READING_GUIDES[selectedNode.id] : undefined;
  const selectedDissemination = selectedNode
    ? getDisseminationForConcept(selectedNode.id)
    : undefined;
  const selectedDimensions =
    selectedNode && selectedNode.entityKind !== "activity"
      ? getDimensionProfileForConcept(selectedNode.id)
      : null;

  const filteredKbliCats = useMemo(() => {
    const q = kbliFilter.trim().toLowerCase();
    if (!q) return kbli2025Categories;
    return kbli2025Categories.filter(
      (c) => c.code.toLowerCase() === q || c.label.toLowerCase().includes(q),
    );
  }, [kbliFilter, kbli2025Categories]);

  const totalKbjiJobs = kbji2026Groups.reduce((s, g) => s + g.jobs6Digit, 0);
  const selectedKbliLabel =
    kbli2025Categories.find((c) => c.code === selectedKbliCat)?.label ?? "";
  const selectedKbjiLabel = kbji2026Groups.find((g) => g.code === selectedKbjiGp)?.label ?? "";
  const hasGraphFilter = activeGroup !== "all" || relFilter !== "all" || Boolean(graphSearch.trim());

  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
    let target = -1;
    if (e.key === "ArrowRight") target = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") target = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") target = 0;
    else if (e.key === "End") target = TABS.length - 1;
    if (target < 0) return;
    e.preventDefault();
    setActiveTab(TABS[target].id);
    document.getElementById(`tab-${TABS[target].id}`)?.focus();
  };

  const useWideSplit = !embedded || Boolean(isMaximized);

  const tabButtonsBar = (
    <div
      role="tablist"
      aria-label="Tampilan knowledge graph"
      className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto sm:flex-wrap"
    >
      {TABS.map((tab, idx) => (
        <button
          key={tab.id}
          id={`tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          aria-controls={`panel-${tab.id}`}
          tabIndex={activeTab === tab.id ? 0 : -1}
          onClick={() => setActiveTab(tab.id)}
          onKeyDown={(e) => onTabKeyDown(e, idx)}
          className={`${CHIP} font-semibold ${activeTab === tab.id ? CHIP_ON : CHIP_OFF}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );

  const explorerPanels = (
    <>

        {/* TAB 1: GRAF KONSEP */}
        {(embedded || activeTab === "graph") && (
          <section
            id="panel-graph"
            role={embedded ? undefined : "tabpanel"}
            aria-labelledby={embedded ? "embedded-ontology-concept-title" : "tab-graph"}
            className="space-y-5 sm:space-y-6"
          >
            {!embedded && (
              <div className={`${PANEL} space-y-4 p-5 sm:p-6`}>
                <div className="flex flex-wrap items-end gap-3 sm:gap-4">
                  <div className="min-w-[220px] flex-1">
                    <label htmlFor="graph-search" className={FIELD_LABEL}>
                      Cari konsep
                    </label>
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                      <input
                        id="graph-search"
                        type="search"
                        value={graphSearch}
                        onChange={(e) => {
                          const val = e.target.value;
                          setGraphSearch(val);
                          const q = val.trim().toLowerCase();
                          if (q) {
                            const hit = rawNodes.find(
                              (n) =>
                                n.label.toLowerCase().includes(q) ||
                                n.altLabels.some((a) => a.toLowerCase().includes(q)) ||
                                n.hiddenLabels.some((h) => h.toLowerCase().includes(q)),
                            );
                            if (hit) setSelectedId(hit.id);
                          }
                        }}
                        placeholder="Contoh: IPM, inflasi, NTP, Susenas..."
                        className={`${INPUT} pl-10`}
                      />
                    </div>
                  </div>

                  <div className="w-full sm:w-52">
                    <label htmlFor="rel-filter" className={FIELD_LABEL}>
                      Jenis relasi
                    </label>
                    <select
                      id="rel-filter"
                      value={relFilter}
                      onChange={(e) => setRelFilter(e.target.value as RelFilter)}
                      className={`${INPUT} cursor-pointer`}
                    >
                      <option value="all">Semua relasi</option>
                      <option value="hierarchy">Hierarki & komponen</option>
                      <option value="confusedWith">Sering tertukar</option>
                      <option value="related">Terkait</option>
                    </select>
                  </div>

                  {hasGraphFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveGroup("all");
                        setGraphSearch("");
                        setRelFilter("all");
                        setFitSignal((s) => s + 1);
                      }}
                      className={BTN_NEUTRAL}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                <div
                  role="group"
                  aria-label="Kelompok konsep"
                  className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto sm:flex-wrap"
                >
                  <button
                    type="button"
                    aria-pressed={activeGroup === "all"}
                    onClick={() => setActiveGroup("all")}
                    className={`${CHIP} ${activeGroup === "all" ? CHIP_ON : CHIP_OFF}`}
                  >
                    Semua
                  </button>
                  {(Object.keys(GROUPS) as GroupId[]).map((g) => (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={activeGroup === g}
                      onClick={() => setActiveGroup(g)}
                      className={`${CHIP} ${activeGroup === g ? CHIP_ON : CHIP_OFF}`}
                    >
                      <span
                        className={`h-2 w-2 shrink-0 ${g === "sensus" ? "rotate-45" : "rounded-full"}`}
                        style={{
                          backgroundColor: activeGroup === g ? "#ffffff" : GROUPS[g].light,
                        }}
                        aria-hidden="true"
                      />
                      <span>{GROUPS[g].label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className={useWideSplit ? "grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6" : "grid grid-cols-1 gap-4"}>
              <div className={`${PANEL} overflow-hidden ${useWideSplit ? "order-1 lg:order-2 lg:col-span-8" : ""}`}>
                <OntologyGraph3D
                  nodes={rawNodes}
                  edges={rawEdges}
                  visibleNodeIds={visibleNodeIds}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  relFilter={relFilter}
                  searchQuery={graphSearch}
                  fitSignal={fitSignal}
                  getNodeColor={groupColor}
                  onSummaryChange={setGraphSummary}
                  compact={embedded && !isMaximized}
                />

                <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-slate-200/70 px-5 py-3.5 text-xs text-[var(--text-secondary)] dark:border-slate-800">
                  <ul className="flex flex-wrap items-center gap-x-5 gap-y-1.5" aria-label="Legenda garis">
                    <li className="flex items-center gap-2">
                      <span className="inline-block h-0.5 w-4 bg-[#003c80] dark:bg-[#7aa7ff]" aria-hidden="true" />
                      <span>Hierarki</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="inline-block h-0.5 w-4 bg-[#b45309] dark:bg-orange-400" aria-hidden="true" />
                      <span>Komponen</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span
                        className="inline-block h-0.5 w-4 border-t-2 border-dashed border-red-600 dark:border-red-400"
                        aria-hidden="true"
                      />
                      <span>Sering tertukar</span>
                    </li>
                  </ul>
                  <span className="tabular-nums text-[var(--text-secondary)]" aria-live="polite">
                    {graphSummary}
                  </span>
                </div>
                <p className="sr-only" aria-live="polite">
                  Konsep terpilih: {selectedNode?.label}
                </p>
              </div>

              {/* Inspektor konsep */}
              <aside
                aria-label="Detail konsep terpilih"
                className={`${PANEL} space-y-5 overflow-y-auto p-5 sm:p-6 ${
                  useWideSplit ? "order-2 lg:order-1 lg:col-span-4 lg:max-h-[632px] sm:p-7" : ""
                }`}
              >
                {selectedNode && (
                  <>
                    <div>
                      <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: groupColor(selectedNode.domain, false) }}
                          aria-hidden="true"
                        />
                        <span>{DOMAIN_META[selectedNode.domain]?.label ?? selectedNode.domain}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {selectedNode.entityKind === "activity" ? "Kegiatan" : "Indikator"}
                        </span>
                      </div>
                      <h2 className="mt-2 text-lg font-semibold leading-snug tracking-tight text-[var(--text-primary)] sm:text-xl">
                        {selectedNode.label}
                      </h2>
                    </div>

                    <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                      {selectedNode.definition}
                    </p>

                    {selectedNode.disambiguation && (
                      <div className={CALLOUT}>
                        <span className="mb-1 block text-xs font-semibold text-[#003c80] dark:text-sky-300">
                          Pembeda penting
                        </span>
                        <p>{selectedNode.disambiguation}</p>
                      </div>
                    )}

                    {selectedGuide && (
                      <div className="space-y-2.5 rounded-[12px] bg-[var(--bg-app)] p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
                        <span className="block font-semibold text-[var(--text-primary)]">
                          Cara membaca angka
                        </span>
                        <p>{selectedGuide.howToRead}</p>
                        {selectedGuide.formulaLatex && (
                          <LatexFormula
                            formula={selectedGuide.formulaLatex}
                            displayMode
                          />
                        )}
                        {selectedGuide.formula && (
                          <p>
                            <span className="font-medium text-[var(--text-primary)]">Rumus: </span>
                            {selectedGuide.formula}
                          </p>
                        )}
                        {selectedGuide.watchOut && (
                          <p>
                            <span className="font-medium text-[var(--text-primary)]">
                              Perlu diperhatikan:{" "}
                            </span>
                            {selectedGuide.watchOut}
                          </p>
                        )}
                      </div>
                    )}

                    {selectedGuide?.surveyProfile ? (
                      <div className="space-y-3 rounded-[12px] bg-[var(--bg-app)] p-4 text-xs">
                        <span className="block font-semibold text-[var(--text-primary)]">
                          Profil kegiatan statistik
                        </span>
                        <dl className="space-y-2 text-[var(--text-secondary)]">
                          <div>
                            <dt className="font-medium text-[var(--text-primary)]">Frekuensi</dt>
                            <dd>{selectedGuide.surveyProfile.frequency}</dd>
                          </div>
                          <div>
                            <dt className="font-medium text-[var(--text-primary)]">
                              Unit pencacahan
                            </dt>
                            <dd>{selectedGuide.surveyProfile.unit}</dd>
                          </div>
                          <div>
                            <dt className="font-medium text-[var(--text-primary)]">Cakupan</dt>
                            <dd>{selectedGuide.surveyProfile.scope}</dd>
                          </div>
                        </dl>

                        {selectedGuide.surveyProfile.produces.length > 0 && (
                          <div className="border-t border-slate-200/70 pt-3 dark:border-slate-800">
                            <span className="mb-2 block font-medium text-[var(--text-primary)]">
                              Indikator yang dihasilkan
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedGuide.surveyProfile.produces.map((indId) => {
                                const ind = nodeMap.get(indId);
                                if (!ind) return null;
                                return (
                                  <button
                                    key={indId}
                                    type="button"
                                    onClick={() => setSelectedId(indId)}
                                    className="inline-flex min-h-[36px] cursor-pointer items-center rounded-[8px] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                                  >
                                    {ind.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <dl className="grid grid-cols-2 gap-3 text-xs">
                        <div className="rounded-[12px] bg-[var(--bg-app)] p-3.5">
                          <dt className="text-[var(--text-secondary)]">Satuan</dt>
                          <dd className="mt-1 font-medium text-[var(--text-primary)]">
                            {selectedNode.unit ?? "-"}
                          </dd>
                        </div>
                        <div className="rounded-[12px] bg-[var(--bg-app)] p-3.5">
                          <dt className="text-[var(--text-secondary)]">Sumber</dt>
                          <dd className="mt-1 font-medium text-[var(--text-primary)]">
                            {selectedNode.sourceSurvey ?? "-"}
                          </dd>
                        </div>
                      </dl>
                    )}

                    {selectedDissemination && (
                      <div className="space-y-3 rounded-[12px] bg-[var(--bg-app)] p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
                        <span className="block font-semibold text-[var(--text-primary)]">
                          Publikasi, tabel, dan cakupan
                        </span>

                        {selectedNode.entityKind !== "activity" && (
                          <div>
                            <span className="font-medium text-[var(--text-primary)]">
                              Survei / kegiatan:{" "}
                            </span>
                            {selectedDissemination.activityId &&
                            nodeMap.has(selectedDissemination.activityId) ? (
                              <button
                                type="button"
                                onClick={() => setSelectedId(selectedDissemination.activityId!)}
                                className="cursor-pointer font-medium text-[#003c80] underline decoration-[#003c80]/40 underline-offset-2 hover:text-[#002b6a] dark:text-sky-300"
                              >
                                {selectedDissemination.survey}
                              </button>
                            ) : (
                              <span>{selectedDissemination.survey}</span>
                            )}
                          </div>
                        )}

                        <div>
                          <span className="block font-medium text-[var(--text-primary)]">
                            {selectedNode.entityKind === "activity"
                              ? "Dipublikasikan ke:"
                              : "Seri publikasi dan BRS:"}
                          </span>
                          <ul className="mt-1 list-disc space-y-1 pl-4">
                            {selectedDissemination.publicationSeries.map((pub) => (
                              <li key={pub}>{pub}</li>
                            ))}
                          </ul>
                          {selectedDissemination.url && (
                            <a
                              href={selectedDissemination.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-2 inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[#003c80] underline decoration-[#003c80]/40 underline-offset-2 hover:text-[#002b6a] dark:text-sky-300"
                            >
                              <span className="line-clamp-1">{selectedDissemination.title}</span>
                              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            </a>
                          )}
                        </div>

                        {selectedDissemination.tables.length > 0 && (
                          <div className="border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                            <span className="mb-1.5 block font-medium text-[var(--text-primary)]">
                              Pola tabel terkait:
                            </span>
                            <div className="flex flex-col gap-1.5">
                              {selectedDissemination.tables.slice(0, 3).map((tbl) => (
                                <OntologyQueryAction
                                  key={tbl}
                                  query={tbl}
                                  onAskQuery={onAskQuery}
                                  className="inline-flex min-h-[38px] items-center gap-2 rounded-[8px] bg-[var(--bg-surface)] px-3 py-1.5 text-left text-xs text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)]"
                                >
                                  <Search
                                    className="h-3.5 w-3.5 shrink-0 text-[#003c80] dark:text-sky-300"
                                    aria-hidden="true"
                                  />
                                  <span className="leading-snug">{tbl}</span>
                                </OntologyQueryAction>
                              ))}
                            </div>
                          </div>
                        )}

                        {selectedDimensions && (
                          <p className="border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                            <span className="font-medium text-[var(--text-primary)]">
                              Dimensi:{" "}
                            </span>
                            {[
                              selectedDimensions.frequencies
                                .map((f) =>
                                  f === "monthly"
                                    ? "Bulanan"
                                    : f === "quarterly"
                                      ? "Triwulanan"
                                      : f === "semiannual"
                                        ? `Semesteran (${selectedDimensions.semiannualPeriods?.join("/") ?? ""})`
                                        : "Tahunan",
                                )
                                .join(" / "),
                              selectedDimensions.basisChoices?.length
                                ? selectedDimensions.basisChoices.join(", ")
                                : "",
                              selectedDimensions.regionScope,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </div>
                    )}

                    {selectedOtherTerms.length > 0 && (
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        <span className="font-medium text-[var(--text-primary)]">
                          Istilah lain:{" "}
                        </span>
                        {selectedOtherTerms.join(", ")}
                      </p>
                    )}

                    <OntologyQueryAction
                      query={selectedNode.label}
                      onAskQuery={onAskQuery}
                      className={`${BTN_PRIMARY} w-full`}
                    >
                      Cari data{" "}
                      {selectedNode.altLabels[0] && selectedNode.altLabels[0].length <= 10
                        ? selectedNode.altLabels[0]
                        : "ini"}{" "}
                      di Allstats
                    </OntologyQueryAction>

                    {selectedGuide?.samplePrompts && selectedGuide.samplePrompts.length > 0 && (
                      <div className="border-t border-slate-200/70 pt-5 dark:border-slate-800">
                        <h3 className="mb-2.5 text-xs font-medium text-[var(--text-secondary)]">
                          Tanya data nyata di Allstats
                        </h3>
                        <ul className="space-y-2">
                          {selectedGuide.samplePrompts.map((prompt) => (
                            <li key={prompt}>
                              <OntologyQueryAction
                                query={prompt}
                                onAskQuery={onAskQuery}
                                className={`${LIST_ROW} text-xs`}
                              >
                                <Search
                                  className="h-3.5 w-3.5 shrink-0 text-[#003c80] dark:text-sky-300"
                                  aria-hidden="true"
                                />
                                <span className="leading-snug text-[var(--text-primary)]">
                                  {prompt}
                                </span>
                              </OntologyQueryAction>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="border-t border-slate-200/70 pt-5 dark:border-slate-800">
                      <h3 className="mb-2.5 text-xs font-medium text-[var(--text-secondary)]">
                        Konsep terkait ({selectedNeighbors.length})
                      </h3>
                      {selectedNeighbors.length === 0 ? (
                        <p className="text-xs text-[var(--text-secondary)]">
                          Belum ada relasi tercatat.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {selectedNeighbors.map((nb, idx) => (
                            <li key={`${nb.target.id}-${nb.rel}-${idx}`}>
                              <button
                                type="button"
                                onClick={() => setSelectedId(nb.target.id)}
                                className={`${LIST_ROW} justify-between text-xs`}
                              >
                                <span className="truncate font-medium text-[var(--text-primary)]">
                                  {nb.target.label}
                                </span>
                                <span className="shrink-0 text-[var(--text-secondary)]">
                                  {REL_LABELS[nb.rel]}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </aside>
            </div>
          </section>
        )}

        {/* TAB 2: CARI STANDAR */}
        {activeTab === "search" && (
          <section
            id="panel-search"
            role="tabpanel"
            aria-labelledby="tab-search"
            className="mx-auto max-w-4xl space-y-6"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runLiveSearch(liveQuery, liveScheme);
              }}
              className={`${PANEL} space-y-4 p-5 sm:p-6`}
            >
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[240px] flex-1">
                  <label htmlFor="live-search" className={FIELD_LABEL}>
                    Kata kunci atau kode standar
                  </label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                      aria-hidden="true"
                    />
                    <input
                      id="live-search"
                      type="search"
                      value={liveQuery}
                      onChange={(e) => setLiveQuery(e.target.value)}
                      placeholder="Contoh: KBLI 05101, KBJI 0111.01, garis kemiskinan..."
                      className={`${INPUT} pl-10`}
                    />
                  </div>
                </div>
                <button type="submit" disabled={liveLoading} className={BTN_PRIMARY}>
                  {liveLoading && <Spinner />}
                  <span>Cari</span>
                </button>
              </div>

              <div
                role="group"
                aria-label="Filter sumber"
                className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto sm:flex-wrap"
              >
                {SCHEME_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={liveScheme === chip.id}
                    onClick={() => {
                      setLiveScheme(chip.id);
                      if (liveQuery.trim()) void runLiveSearch(liveQuery, chip.id);
                    }}
                    className={`${CHIP} ${liveScheme === chip.id ? CHIP_ON : CHIP_OFF}`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </form>

            {liveSearched === null && !liveLoading && !liveError && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {SEARCH_SUGGESTIONS.map((item) => (
                  <button
                    key={item.query}
                    type="button"
                    onClick={() => {
                      setLiveQuery(item.query);
                      void runLiveSearch(item.query, liveScheme);
                    }}
                    className={`flex min-h-[64px] cursor-pointer flex-col justify-center gap-1 rounded-[14px] border border-slate-200/80 bg-[var(--bg-surface)]/80 px-5 py-3.5 text-left transition hover:border-[#003c80]/35 hover:bg-[var(--bg-surface)] active:scale-[0.99] dark:border-slate-800 dark:bg-[var(--bg-surface)]/75 dark:hover:border-sky-400/40 dark:hover:bg-[var(--bg-surface)] ${FOCUS}`}
                  >
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      {item.query}
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">{item.hint}</span>
                  </button>
                ))}
              </div>
            )}

            {liveLoading && (
              <div role="status" className={`${PANEL} flex items-center gap-3 p-6 text-sm`}>
                <Spinner />
                <span className="text-[var(--text-secondary)]">
                  Mencari di {stats.totalSqliteConcepts.toLocaleString("id-ID")} standar dan{" "}
                  {stats.totalClassificationItems.toLocaleString("id-ID")} klasifikasi...
                </span>
              </div>
            )}

            {liveError && !liveLoading && (
              <ErrorBox
                message="Pencarian gagal diproses oleh server. Periksa koneksi lalu ulangi."
                onRetry={() => void runLiveSearch(liveQuery, liveScheme)}
              />
            )}

            {liveSearched !== null && !liveLoading && !liveError && (
              <div className="space-y-6">
                {liveClasses.length > 0 && (
                  <div className="space-y-3">
                    <h2 className={TEXT.h2}>
                      Klasifikasi ({liveClasses.length})
                    </h2>
                    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {liveClasses.map((cl) => (
                        <li key={cl.id} className={`${PANEL} p-5`}>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold tabular-nums text-[#003c80] dark:text-sky-300">
                              {cl.scheme.toUpperCase()} {cl.code}
                            </span>
                            <span className="text-[var(--text-secondary)]">{cl.level}</span>
                          </div>
                          <div className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                            {cl.label}
                          </div>
                          {cl.description && (
                            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                              {cl.description}
                            </p>
                          )}
                          <div className="mt-3">
                            <OntologyQueryAction
                              query={cl.label}
                              onAskQuery={onAskQuery}
                              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-medium text-[#003c80] transition hover:bg-[var(--bg-app)] dark:text-sky-300"
                            >
                              <Search className="h-3 w-3" aria-hidden="true" />
                              <span>Cari data terkait</span>
                            </OntologyQueryAction>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(liveCoreMatches.length > 0 || liveKnowledge.length > 0) && (
                  <div className="space-y-3">
                    <h2 className={TEXT.h2}>
                      Konsep & standar ({liveCoreMatches.length + liveKnowledge.length})
                    </h2>
                    <ul className="space-y-3">
                      {liveCoreMatches.map((m) => (
                        <li key={m.id} className={`${PANEL} p-5 sm:p-6`}>
                          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                            <span className="font-semibold text-[#003c80] dark:text-sky-300">
                              Konsep Inti
                            </span>
                            {m.unit && <span>{m.unit}</span>}
                          </div>
                          <div className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                            {m.prefLabel}
                          </div>
                          <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                            {m.plainDefinition}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <OntologyQueryAction
                              query={m.prefLabel}
                              onAskQuery={onAskQuery}
                              className={BTN_NEUTRAL}
                            >
                              <Search className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Cari data di Allstats Desk</span>
                            </OntologyQueryAction>
                          </div>
                        </li>
                      ))}
                      {liveKnowledge.map((rec) => (
                        <li key={rec.id} className={`${PANEL} p-5 sm:p-6`}>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                            <span className="font-medium tabular-nums">
                              {rec.scheme.toUpperCase()}
                              {rec.code ? ` · ${rec.code}` : ""}
                            </span>
                            <span>
                              {[rec.unit, rec.sourceSurvey].filter(Boolean).join(" · ")}
                            </span>
                          </div>
                          <div className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                            {rec.prefLabel}
                          </div>
                          <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                            {rec.definition}
                          </p>
                          <div className="mt-3">
                            <OntologyQueryAction
                              query={rec.prefLabel}
                              onAskQuery={onAskQuery}
                              className={BTN_NEUTRAL}
                            >
                              <Search className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Cari data di Allstats Desk</span>
                            </OntologyQueryAction>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {liveCoreMatches.length === 0 &&
                  liveKnowledge.length === 0 &&
                  liveClasses.length === 0 && (
                    <div className={`${PANEL} space-y-3 p-6`}>
                      <p className="text-sm font-medium text-[var(--text-primary)]">
                        Tidak ditemukan hasil untuk &ldquo;{liveSearched}&rdquo;
                        {liveScheme !== "all" ? ` pada ${liveScheme.toUpperCase()}` : ""}.
                      </p>
                      <p className={TEXT.meta}>
                        Coba kata kunci yang lebih umum atau cari di semua sumber.
                      </p>
                      {liveScheme !== "all" && (
                        <button
                          type="button"
                          onClick={() => {
                            setLiveScheme("all");
                            void runLiveSearch(liveQuery, "all");
                          }}
                          className={BTN_NEUTRAL}
                        >
                          Cari di semua sumber
                        </button>
                      )}
                    </div>
                  )}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: KBLI 2025 */}
        {activeTab === "kbli" && (
          <section
            id="panel-kbli"
            role="tabpanel"
            aria-labelledby="tab-kbli"
            className="space-y-5 sm:space-y-6"
          >
            <div className={`${PANEL} space-y-4 p-5 sm:p-6`}>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="max-w-2xl space-y-2">
                  <p className={TEXT.muted}>
                    <strong className="font-semibold text-[var(--text-primary)]">KBLI 2025</strong>{" "}
                    mencakup 22 kategori (A sampai V) dan 1.559 kelompok usaha 5-digit.
                  </p>
                  <button
                    type="button"
                    aria-expanded={showKbliMigration}
                    onClick={() => setShowKbliMigration((v) => !v)}
                    className={BTN_NEUTRAL}
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${showKbliMigration ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                    <span>Apa yang berubah dari KBLI 2020?</span>
                  </button>
                </div>

                <div className="w-full sm:w-72">
                  <label htmlFor="kbli-filter" className={FIELD_LABEL}>
                    Filter kategori
                  </label>
                  <input
                    id="kbli-filter"
                    type="search"
                    value={kbliFilter}
                    onChange={(e) => setKbliFilter(e.target.value)}
                    placeholder="Cari huruf atau nama kategori..."
                    className={INPUT}
                  />
                </div>
              </div>

              {showKbliMigration && (
                <div className="grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-4 dark:border-slate-800 md:grid-cols-3">
                  {KBLI_2025_MIGRATION_HIGHLIGHTS.map((item) => (
                    <div
                      key={item.from}
                      className="rounded-[12px] bg-[var(--bg-app)] p-4 text-xs leading-relaxed"
                    >
                      <p className="font-semibold text-[#003c80] dark:text-sky-300">
                        {item.from} → {item.to}
                      </p>
                      <p className="mt-1 text-[var(--text-secondary)]">{item.summary}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 border-t border-slate-200/70 pt-4 dark:border-slate-800">
                <p className={TEXT.meta}>
                  Contoh usaha sehari-hari (klik untuk membuka kategori dan menyalin kode 5-digit):
                </p>
                <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto sm:flex-wrap">
                  {KBLI_EVERYDAY_CASES.map((item) => (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => {
                        setKbliFilter("");
                        setSelectedKbliCat(item.rootCode);
                        scrollPanelIntoView(kbliPanelRef);
                        void navigator.clipboard
                          ?.writeText(item.code)
                          .then(() =>
                            toast.success(`KBLI ${item.code} disalin (Kategori ${item.rootCode})`, {
                              description: item.officialLabel,
                            }),
                          )
                          .catch(() =>
                            toast.message(`KBLI ${item.code} (Kategori ${item.rootCode})`, {
                              description: item.officialLabel,
                            }),
                          );
                      }}
                      className={`${CHIP} ${CHIP_OFF}`}
                    >
                      <span>{item.everydayTerm}</span>
                      <span className="font-semibold tabular-nums text-[#003c80] dark:text-sky-300">
                        {item.code}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className={useWideSplit ? "grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6" : "grid grid-cols-1 gap-4"}>
              <div className={useWideSplit ? "lg:col-span-5" : ""}>
                {filteredKbliCats.length === 0 ? (
                  <div className={`${PANEL} space-y-3 p-6`}>
                    <p className="text-sm text-[var(--text-primary)]">
                      Tidak ada kategori yang cocok dengan &ldquo;{kbliFilter}&rdquo;.
                    </p>
                    <button type="button" onClick={() => setKbliFilter("")} className={BTN_NEUTRAL}>
                      Hapus filter
                    </button>
                  </div>
                ) : (
                  <ul className={`space-y-2 ${useWideSplit ? "lg:max-h-[640px] lg:overflow-y-auto lg:pr-1" : "max-h-[360px] overflow-y-auto pr-1"}`}>
                    {filteredKbliCats.map((cat) => {
                      const shifted =
                        Boolean(cat.correspondsTo[0]) &&
                        cat.correspondsTo[0] !== `kbli2020:${cat.code}`;
                      const isOpen = selectedKbliCat === cat.code;
                      return (
                        <li key={cat.code}>
                          <button
                            type="button"
                            aria-pressed={isOpen}
                            onClick={() => {
                              setSelectedKbliCat(cat.code);
                              scrollPanelIntoView(kbliPanelRef);
                            }}
                            className={`flex w-full cursor-pointer items-center justify-between gap-4 rounded-[14px] border p-4 text-left transition motion-reduce:transition-none ${FOCUS} ${
                              isOpen
                                ? "border-[#003c80] bg-[var(--bg-surface)] ring-1 ring-[#003c80]/20 dark:border-sky-400 dark:ring-sky-400/20"
                                : "border-slate-200/80 bg-[var(--bg-surface)]/80 hover:border-[#003c80]/30 hover:bg-[var(--bg-surface)] dark:border-slate-800 dark:hover:border-sky-400/35"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-3.5">
                              <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-sm font-semibold tabular-nums ${
                                  isOpen
                                    ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                                    : "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                }`}
                              >
                                {cat.code}
                              </span>
                              <span className="text-sm font-medium leading-snug text-[var(--text-primary)]">
                                {cat.label}
                              </span>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
                                {cat.groups5Digit}
                              </div>
                              {shifted && cat.correspondsTo[0] && (
                                <div className="text-xs font-medium text-[#9e4700] dark:text-orange-300">
                                  2020: {cat.correspondsTo[0].replace("kbli2020:", "")}
                                </div>
                              )}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div
                ref={kbliPanelRef}
                className={`${PANEL} p-5 sm:p-6 ${
                  useWideSplit ? "lg:sticky lg:top-24 lg:col-span-7 lg:max-h-[640px] lg:self-start lg:overflow-y-auto sm:p-7" : ""
                }`}
              >
                {selectedKbliCat ? (
                  <DrillPanel
                    key={selectedKbliCat}
                    scheme="kbli2025"
                    rootCode={selectedKbliCat}
                    title={`Kategori ${selectedKbliCat}: ${selectedKbliLabel}`}
                    middleHint="Klik golongan pokok 2-digit untuk membuka kelompok usaha 5-digit."
                    onAskQuery={onAskQuery}
                  />
                ) : (
                  <p className="text-sm text-[var(--text-secondary)]">
                    Pilih salah satu kategori di sebelah kiri untuk melihat rinciannya.
                  </p>
                )}
              </div>
            </div>
          </section>
        )}

        {/* TAB 4: KBJI 2026 */}
        {activeTab === "kbji" && (
          <section
            id="panel-kbji"
            role="tabpanel"
            aria-labelledby="tab-kbji"
            className="space-y-5 sm:space-y-6"
          >
            <div className={`${PANEL} space-y-4 p-5 sm:p-6`}>
              <p className={TEXT.muted}>
                <strong className="font-semibold text-[var(--text-primary)]">KBJI 2026</strong>{" "}
                mencakup 10 golongan pokok (0 sampai 9) dan{" "}
                <span className="tabular-nums">{totalKbjiJobs.toLocaleString("id-ID")}</span>{" "}
                rincian jabatan 6-digit.
              </p>

              <div className="space-y-2 border-t border-slate-200/70 pt-4 dark:border-slate-800">
                <p className={TEXT.meta}>
                  Contoh pekerjaan sehari-hari (klik untuk membuka golongan pokok dan menyalin kode
                  6-digit):
                </p>
                <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto sm:flex-wrap">
                  {KBJI_EVERYDAY_CASES.map((item) => (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => {
                        setSelectedKbjiGp(item.rootCode);
                        scrollPanelIntoView(kbjiPanelRef);
                        void navigator.clipboard
                          ?.writeText(item.code)
                          .then(() =>
                            toast.success(`KBJI ${item.code} disalin (Golongan ${item.rootCode})`, {
                              description: item.officialLabel,
                            }),
                          )
                          .catch(() =>
                            toast.message(`KBJI ${item.code} (Golongan ${item.rootCode})`, {
                              description: item.officialLabel,
                            }),
                          );
                      }}
                      className={`${CHIP} ${CHIP_OFF}`}
                    >
                      <span>{item.everydayTerm}</span>
                      <span className="font-semibold tabular-nums text-[#003c80] dark:text-sky-300">
                        {item.code}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className={useWideSplit ? "grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6" : "grid grid-cols-1 gap-4"}>
              <ul className={`space-y-2 ${useWideSplit ? "lg:col-span-5" : ""}`}>
                {kbji2026Groups.map((gp) => {
                  const isOpen = selectedKbjiGp === gp.code;
                  return (
                    <li key={gp.code}>
                      <button
                        type="button"
                        aria-pressed={isOpen}
                        onClick={() => {
                          setSelectedKbjiGp(gp.code);
                          scrollPanelIntoView(kbjiPanelRef);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between gap-4 rounded-[14px] border p-4 text-left transition motion-reduce:transition-none ${FOCUS} ${
                          isOpen
                            ? "border-[#003c80] bg-[var(--bg-surface)] ring-1 ring-[#003c80]/20 dark:border-sky-400 dark:ring-sky-400/20"
                            : "border-slate-200/80 bg-[var(--bg-surface)]/80 hover:border-[#003c80]/30 hover:bg-[var(--bg-surface)] dark:border-slate-800 dark:hover:border-sky-400/35"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-sm font-semibold tabular-nums ${
                              isOpen
                                ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                                : "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                            }`}
                          >
                            {gp.code}
                          </span>
                          <span className="text-sm font-medium leading-snug text-[var(--text-primary)]">
                            {gp.label}
                          </span>
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                          {gp.jobs6Digit}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div
                ref={kbjiPanelRef}
                className={`${PANEL} p-5 sm:p-6 ${
                  useWideSplit ? "lg:sticky lg:top-24 lg:col-span-7 lg:max-h-[640px] lg:self-start lg:overflow-y-auto sm:p-7" : ""
                }`}
              >
                {selectedKbjiGp ? (
                  <DrillPanel
                    key={selectedKbjiGp}
                    scheme="kbji2026"
                    rootCode={selectedKbjiGp}
                    title={`Golongan pokok ${selectedKbjiGp}: ${selectedKbjiLabel}`}
                    middleHint="Klik unit jabatan 4-digit untuk membuka kode jabatan 6-digit."
                    onAskQuery={onAskQuery}
                  />
                ) : (
                  <p className="text-sm text-[var(--text-secondary)]">
                    Pilih salah satu golongan pokok di sebelah kiri untuk melihat rinciannya.
                  </p>
                )}
              </div>
            </div>
          </section>
        )}
    </>
  );

  if (embedded) {
    return (
      <section
        aria-label="Knowledge Graph Statistik BPS"
        className="flex h-full min-h-0 flex-col bg-[var(--bg-app)]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-[var(--bg-surface)] py-1.5 pr-3 pl-3 dark:border-slate-800 sm:pl-4">
          <div className="flex min-w-0 items-center gap-1.5">
            {onCloseEmbedded && (
              <button
                type="button"
                onClick={onCloseEmbedded}
                aria-label="Kembali ke Panel Hasil"
                title="Kembali ke Panel Hasil"
                className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-semibold text-[#003c80] transition hover:bg-[var(--bg-elevated)] dark:text-sky-300 ${FOCUS}`}
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Panel Hasil</span>
              </button>
            )}
            <span
              aria-hidden="true"
              className="hidden h-4 w-px bg-slate-200 dark:bg-slate-700 sm:inline-block"
            />
            <span className="hidden min-w-0 items-center gap-1.5 truncate text-xs font-semibold text-[var(--text-secondary)] sm:inline-flex">
              <Network
                className="h-3.5 w-3.5 shrink-0 text-[#003c80] dark:text-sky-300"
                aria-hidden="true"
              />
              <span className="truncate">Knowledge Graph</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <Link
              href={`/ontology?concept=${encodeURIComponent(selectedId)}`}
              transitionTypes={["to-ontology"]}
              aria-label="Buka Knowledge Graph di halaman penuh"
              title="Buka halaman penuh"
              className={`inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] ${FOCUS}`}
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </Link>

            {onToggleMaximize && (
              <button
                type="button"
                onClick={onToggleMaximize}
                aria-label={
                  isMaximized
                    ? "Kembalikan tampilan terbagi"
                    : "Perluas penuh Knowledge Graph"
                }
                aria-pressed={isMaximized}
                title={
                  isMaximized
                    ? "Kembalikan tampilan terbagi (Esc)"
                    : "Perluas penuh panel"
                }
                className={`hidden h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] lg:inline-flex ${FOCUS}`}
              >
                {isMaximized ? (
                  <Minimize2
                    className="h-4 w-4 text-[#003c80] dark:text-sky-300"
                    aria-hidden="true"
                  />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}

            {onToggleResultPanelDesktop && (
              <button
                type="button"
                onClick={onToggleResultPanelDesktop}
                aria-label={
                  isResultPanelHiddenDesktop
                    ? "Tampilkan panel kanan"
                    : "Sembunyikan panel kanan"
                }
                aria-expanded={!isResultPanelHiddenDesktop}
                title="Sembunyikan panel kanan"
                className={`hidden h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] lg:inline-flex ${FOCUS}`}
              >
                <PanelRightClose className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <div className="hidden shrink-0 lg:inline-flex">
              <ThemeToggle variant="adaptive" />
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-4 sm:px-5 sm:py-5">
          <div className="space-y-4 sm:space-y-5">
            {selectedNode && (
              <div className="flex items-center gap-2.5">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: groupColor(selectedNode.domain, false) }}
                  aria-hidden="true"
                />
                <h2
                  id="embedded-ontology-concept-title"
                  className="min-w-0 truncate text-lg font-semibold leading-snug tracking-tight text-[var(--text-primary)] sm:text-xl"
                >
                  {selectedNode.label}
                </h2>
              </div>
            )}
            {explorerPanels}
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className={PAGE_BG}>
      <AppHeader
        subtitle="Knowledge Graph Statistik"
        navLabel="Navigasi knowledge graph"
        homeTransitionTypes={["from-ontology"]}
      >
        <div className="relative" ref={downloadWrapRef}>
          {downloadOpen && (
            <div
              id="download-menu"
              role="menu"
              aria-label="Format unduhan"
              className={`${FLOATING} absolute right-0 mt-2 w-52 p-2`}
            >
              <a
                role="menuitem"
                href="/api/ontology?format=jsonld&download=1"
                onClick={() => setDownloadOpen(false)}
                className={`flex min-h-[44px] cursor-pointer items-center rounded-[10px] px-3.5 text-xs font-medium hover:bg-[var(--bg-elevated)] focus-visible:bg-[var(--bg-elevated)] ${FOCUS}`}
              >
                SKOS JSON-LD (.jsonld)
              </a>
              <a
                role="menuitem"
                href="/api/ontology?format=turtle&download=1"
                onClick={() => setDownloadOpen(false)}
                className={`flex min-h-[44px] cursor-pointer items-center rounded-[10px] px-3.5 text-xs font-medium hover:bg-[var(--bg-elevated)] focus-visible:bg-[var(--bg-elevated)] ${FOCUS}`}
              >
                RDF Turtle (.ttl)
              </a>
            </div>
          )}
        </div>

        <Link href="/" transitionTypes={["from-ontology"]} className={HEADER_BTN}>
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Pencarian</span>
          <span className="sr-only sm:hidden">Kembali ke pencarian</span>
        </Link>
      </AppHeader>

      <ViewTransition
        enter={{ "to-ontology": "vt-nav-forward", default: "vt-reveal" }}
        exit={{ "from-ontology": "vt-nav-back", default: "none" }}
        default="none"
      >
        <div className="allstats-page-enter flex flex-1 flex-col">
      <main className={`mx-auto w-full flex-1 ${PAGE_WIDTH.wide} space-y-6 sm:space-y-8 ${PAGE_MAIN_PADDING}`}>
        {/* Tajuk ringkas selaras landing page */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <h1 className={TEXT.h1}>Knowledge Graph Statistik BPS</h1>
            <p className={`mt-2 ${TEXT.muted}`}>
              Jelajahi hubungan konsep statistik, standar metadata, KBLI 2025, dan KBJI 2026.
            </p>
          </div>

          {tabButtonsBar}
        </div>

        {explorerPanels}
      </main>

      {/* Footer ringkas selaras landing page */}
      <footer className="mt-auto border-t border-[var(--border-subtle)] px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-8 sm:py-3.5 lg:px-12">
        <div className="mx-auto flex max-w-[1600px] flex-col items-center gap-1.5 text-center text-xs text-[var(--text-secondary)] sm:flex-row sm:justify-between sm:gap-3 sm:text-left">
          <div className="flex items-center gap-2">
            <img
              src="/assets/logo-bps.png"
              alt="Logo Badan Pusat Statistik"
              width={20}
              height={20}
              className="h-5 w-5 shrink-0 object-contain"
            />
            <span>Badan Pusat Statistik</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1">
            <Link
              href="/help"
              className={`inline-flex min-h-[44px] items-center rounded-[10px] px-3 font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${FOCUS}`}
            >
              Panduan Penggunaan
            </Link>
            <a
              href="https://www.bps.go.id/id"
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex min-h-[44px] items-center rounded-[10px] px-3 font-semibold text-[#003c80] transition hover:bg-[var(--bg-elevated)] dark:text-sky-300 ${FOCUS}`}
            >
              Portal bps.go.id
            </a>
          </div>
        </div>
      </footer>
        </div>
      </ViewTransition>
    </div>
  );
}
