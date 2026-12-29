"use client";

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { motion } from "motion/react";
import { toast } from "sonner";
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  Network,
  Pencil,
  RotateCcw,
  Square,
  Table2,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { filterSlashSkills, type SlashSkillDef } from "@/lib/agent/slash-skills";
import {
  hasLatexDelimiters,
  splitBlockMathSegments,
  splitInlineLatexSegments,
} from "@/lib/bps/ontology/latex";
import { formatRegionLabel } from "@/lib/bps/region-label";
import type { AgentPreferredTab, AgentProgressEvent, AgentResponsePayload, ChatMessage } from "@/lib/bps/types";
import { getTypingStepMs, tokenizeMarkdownForTyping } from "@/lib/chat/typing";
import { EMIL_ENTER } from "@/lib/motion";
import { sanitizeBpsHref } from "@/lib/security/client-url";
import { openCommandPalette } from "@/lib/ui/command-palette-events";
import { ARTIFACT_CARD, CHIP, CHIP_OFF, KBD_HINT, THOUGHT_RAIL } from "@/lib/ui/styles";
import { AllstatsSendIcon } from "./AllstatsBrandIcons";
import { AgentThinkingLoader } from "./AgentThinkingLoader";
import { ClarificationCard } from "./ClarificationCard";
import { InlinePdfTables } from "./InlinePdfTables";
import { InlinePublicationCard } from "./InlinePublicationCard";

const LatexFormula = dynamic(() => import("./LatexFormula").then((m) => m.LatexFormula));
const InlineLatexFormula = dynamic(() =>
  import("./LatexFormula").then((m) => m.InlineLatexFormula),
);

function getSlashQueryPrefix(value: string): string | null {
  const trimmedStart = value.trimStart();
  if (!trimmedStart.startsWith("/") || /\s/.test(trimmedStart)) {
    return null;
  }
  return trimmedStart;
}

export function useSlashAutocomplete(
  value: string,
  onChange: (nextValue: string) => void,
  inputRef: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>,
) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedValue, setDismissedValue] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const slashPrefix = getSlashQueryPrefix(value);
  const matchedSkills = useMemo(
    () => (slashPrefix !== null ? filterSlashSkills(slashPrefix) : []),
    [slashPrefix],
  );
  const isOpen =
    slashPrefix !== null && matchedSkills.length > 0 && dismissedValue !== value;
  const safeActiveIndex =
    matchedSkills.length > 0 ? Math.min(activeIndex, matchedSkills.length - 1) : 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [slashPrefix]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setDismissedValue(value);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [isOpen, value]);

  const selectSkill = (skill: SlashSkillDef) => {
    onChange(`${skill.command} `);
    setDismissedValue(null);
    setActiveIndex(0);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        if (el instanceof HTMLTextAreaElement) {
          el.style.height = "auto";
          el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
        }
      }
    });
  };

  const handleSlashKeyDown = (e: React.KeyboardEvent): boolean => {
    if (!isOpen) return false;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % matchedSkills.length);
      return true;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + matchedSkills.length) % matchedSkills.length);
      return true;
    }
    if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      const targetSkill = matchedSkills[safeActiveIndex];
      if (targetSkill) {
        selectSkill(targetSkill);
      }
      return true;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setDismissedValue(value);
      return true;
    }
    return false;
  };

  return {
    containerRef,
    isOpen,
    matchedSkills,
    activeIndex: safeActiveIndex,
    setActiveIndex,
    selectSkill,
    handleSlashKeyDown,
  };
}

interface SlashCommandMenuProps {
  id: string;
  skills: SlashSkillDef[];
  activeIndex: number;
  onSelect: (skill: SlashSkillDef) => void;
  onHoverIndex: (index: number) => void;
  placement?: "top" | "bottom";
}

export function SlashCommandMenu({
  id,
  skills,
  activeIndex,
  onSelect,
  onHoverIndex,
  placement = "top",
}: SlashCommandMenuProps) {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  if (skills.length === 0) return null;

  return (
    <div
      id={id}
      role="listbox"
      aria-label="Daftar perintah cepat"
      className={`absolute left-0 right-0 z-30 max-h-[296px] overflow-y-auto rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-left shadow-[0_14px_34px_rgba(0,0,0,0.16)] ${
        placement === "top" ? "bottom-full mb-2" : "top-full mt-2"
      }`}
    >
      {skills.map((skill, idx) => {
        const isSelected = idx === activeIndex;
        return (
          <button
            key={skill.command}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            id={`${id}-option-${idx}`}
            type="button"
            role="option"
            aria-selected={isSelected}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => onHoverIndex(idx)}
            onClick={() => onSelect(skill)}
            className={`flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2 text-left transition ${
              isSelected
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/70"
            }`}
          >
            <span className="shrink-0 rounded-[6px] bg-[#003c80]/10 px-2 py-1 font-mono text-xs font-bold text-[#003c80] dark:bg-sky-400/15 dark:text-sky-300">
              {skill.command}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                {skill.label}
              </span>
              <span className="block truncate text-xs text-[var(--text-secondary)]">
                {skill.description}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

const TOOL_STEP_LABELS: Record<string, string> = {
  resolve_region: "Mencocokkan cakupan wilayah BPS",
  get_strategic_indicators: "Mengambil indikator strategis BPS",
  get_static_tables: "Mencari tabel statistik BPS",
  get_static_table_detail: "Membaca rincian kolom dan baris tabel",
  get_dynamic_variables: "Mencari variabel data multidimensi",
  get_dynamic_data: "Mengunduh seri data multidimensi",
  get_yearbook_tables: "Mencari tabel buku tahunan BPS",
  get_publications: "Menelusuri katalog publikasi BPS",
  read_publication_pdf: "Mengekstrak data dari dokumen PDF",
  get_press_releases: "Memeriksa Berita Resmi Statistik (BRS)",
  search_bps_deep: "Melakukan pencarian mendalam konten BPS",
  search_bps_global: "Menelusuri arsip portal bps.go.id",
};

function formatHumanSteps(toolsCalled: string[] | undefined): string[] {
  if (!toolsCalled || toolsCalled.length === 0) return [];
  const unique: string[] = [];
  for (const t of toolsCalled) {
    const label = TOOL_STEP_LABELS[t];
    if (label && !unique.includes(label)) {
      unique.push(label);
    }
  }
  return unique;
}

interface PrimaryArtifactSummary {
  tab: AgentPreferredTab;
  title: string;
  meta: string;
}

function stripPlainTitle(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function describePrimaryArtifact(payload: AgentResponsePayload): PrimaryArtifactSummary | null {
  const pref = payload.preferredTab;
  const hasTables = payload.tables.length > 0;
  const hasCharts = payload.charts.length > 0;
  const hasResources = payload.resources.length > 0;

  if (!hasTables && !hasCharts && !hasResources) return null;

  const targetTab: AgentPreferredTab =
    pref === "charts" && hasCharts
      ? "charts"
      : pref === "resources" && hasResources
        ? "resources"
        : hasTables
          ? "tables"
          : hasCharts
            ? "charts"
            : "resources";

  if (targetTab === "tables") {
    const first = payload.tables[0]!;
    const extras: string[] = [`${first.rows.length} baris`];
    if (payload.tables.length > 1) extras.push(`${payload.tables.length} tabel`);
    if (hasCharts) extras.push(`${payload.charts.length} grafik`);
    return {
      tab: "tables",
      title: stripPlainTitle(first.title) || "Tabel Statistik BPS",
      meta: extras.join(" · "),
    };
  }

  if (targetTab === "charts") {
    const first = payload.charts[0]!;
    const extras: string[] = [`${first.data.length} titik data`];
    if (payload.charts.length > 1) extras.push(`${payload.charts.length} grafik`);
    return {
      tab: "charts",
      title: stripPlainTitle(first.title) || "Grafik Statistik BPS",
      meta: extras.join(" · "),
    };
  }

  const first = payload.resources[0]!;
  return {
    tab: "resources",
    title: stripPlainTitle(first.title) || "Publikasi & Rujukan BPS",
    meta: `${payload.resources.length} dokumen`,
  };
}

interface ChatPanelProps {
  threadKey?: string;
  messages: ChatMessage[];
  activeMessageId: string | null;
  isLoading: boolean;
  progressEvents?: AgentProgressEvent[];
  typingMessageId?: string | null;
  externalDraft?: string | null;
  onExternalDraftConsumed?: () => void;
  onTypingComplete?: (messageId: string) => void;
  onSendMessage: (text: string) => void;
  onStopGeneration?: () => void;
  onEditMessage?: (messageId: string, content: string) => void;
  onRegenerateMessage?: (assistantMessageId: string) => void;
  onFeedbackMessage?: (messageId: string, feedback: "like" | "dislike" | undefined) => void;
  onSelectMessage: (messageId: string) => void;
  onSelectCitation?: (messageId: string) => void;
  onSelectTables?: (messageId: string) => void;
  onOpenResultTab?: (messageId: string, tab: AgentPreferredTab) => void;
  activeOntologyConceptId?: string | null;
  onOpenOntologyConcept?: (conceptId: string) => void;
  hasFloatingSidebarToggle?: boolean;
  hasFloatingResultToggle?: boolean;
}

export const STARTER_PROMPTS = [
  "Persentase penduduk miskin Indonesia terbaru",
  "Tingkat pengangguran Kalimantan Timur",
  "Publikasi ekspor impor BPS 2026",
  "Berita resmi statistik inflasi terbaru",
] as const;

function formatResponseDuration(ms: number): string {
  const safeMs = Math.max(0, ms);
  if (safeMs >= 60_000) {
    const totalSec = Math.round(safeMs / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins} mnt ${secs} dtk`;
  }
  return `${(safeMs / 1000).toFixed(1).replace(".", ",")} dtk`;
}

function summarizePayload(payload: NonNullable<ChatMessage["payload"]>): string {
  if (payload.clarification) return "Pilih spesifikasi data";
  const parts: string[] = [];
  if (payload.tables.length > 0) parts.push(`${payload.tables.length} tabel`);
  if (payload.charts.length > 0) parts.push(`${payload.charts.length} grafik`);
  if (payload.resources.length > 0) parts.push(`${payload.resources.length} dokumen/indikator`);
  if (parts.length === 0) return "Ringkasan jawaban";
  return parts.join(", ");
}

function safeDecodeUriSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function buildVerifiedBpsHref(raw: unknown): string | null {
  const sanitized = sanitizeBpsHref(raw);
  if (!sanitized) return null;

  let parsed: URL;
  try {
    parsed = new URL(sanitized);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  let safeHost: string;
  if (host === "bps.go.id") {
    safeHost = "bps.go.id";
  } else if (host.endsWith(".bps.go.id")) {
    const prefix = host.slice(0, -".bps.go.id".length);
    const labels = prefix.split(".");
    if (
      labels.length === 0 ||
      labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    ) {
      return null;
    }
    safeHost = `${labels.map((label) => encodeURIComponent(label)).join(".")}.bps.go.id`;
  } else {
    return null;
  }

  const safePath = parsed.pathname
    .split("/")
    .map((seg) => encodeURIComponent(safeDecodeUriSegment(seg)).replace(/%3D/gi, "="))
    .join("/");

  const queryPairs: string[] = [];
  parsed.searchParams.forEach((value, key) => {
    queryPairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  });
  const safeSearch = queryPairs.length > 0 ? `?${queryPairs.join("&")}` : "";

  const safeHash = parsed.hash
    ? `#${encodeURIComponent(safeDecodeUriSegment(parsed.hash.slice(1)))}`
    : "";

  return `https://${safeHost}${safePath}${safeSearch}${safeHash}`;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokenRegex =
    /(<br\s*\/?>|`[^`]+`|\\\((?:\\.|[^\\\n])+?\\\)|(?<!\\|\$)\$(?!\s|\$)([^\n$]*?[^\s$\\])\$(?!\d|\$)|(?<!\\|\$)\$([^\s$\\])\$(?!\d|\$)|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/gi;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (/^<br\s*\/?>$/i.test(token)) {
      parts.push(<br key={`${match.index}-br`} />);
    } else if (token.startsWith("`")) {
      parts.push(
        <code
          key={`${match.index}-c`}
          className="rounded-[6px] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[13.5px] text-[#003c80] dark:text-sky-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("\\(") || token.startsWith("$")) {
      const segs = splitInlineLatexSegments(token);
      if (segs.length === 1 && segs[0].type === "math") {
        parts.push(<InlineLatexFormula key={`${match.index}-m`} formula={segs[0].value} />);
      } else {
        parts.push(token);
      }
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      const verifiedHref = linkMatch ? buildVerifiedBpsHref(linkMatch[2]) : null;
      if (linkMatch && verifiedHref) {
        parts.push(
          <a
            key={`${match.index}-link`}
            href={verifiedHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-semibold text-[#003c80] underline decoration-[#003c80]/40 underline-offset-2 hover:text-[#002b6a] dark:text-sky-300 dark:hover:text-sky-200"
          >
            {linkMatch[1]}
            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith("**")) {
      parts.push(
        <strong key={`${match.index}-b`} className="font-semibold text-[var(--text-primary)]">
          {renderInlineMarkdown(token.slice(2, -2))}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <em key={`${match.index}-i`} className="italic text-[var(--text-primary)]">
          {renderInlineMarkdown(token.slice(1, -1))}
        </em>
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.map((node, idx) => <Fragment key={idx}>{node}</Fragment>);
}

function renderUserTextWithLatex(content: string): React.ReactNode {
  const blocks = splitBlockMathSegments(content);
  return (
    <div className="space-y-2 text-xs leading-relaxed sm:text-[16px]">
      {blocks.map((seg, bIdx) => {
        if (seg.type === "math") {
          return (
            <LatexFormula
              key={`um-${bIdx}`}
              formula={seg.value}
              displayMode
              showCopy={false}
              variant="bubble"
              className="my-1.5"
            />
          );
        }
        return (
          <p key={`ut-${bIdx}`} className="whitespace-pre-wrap">
            {seg.value.split(/\r?\n/).map((line, lIdx, arr) => {
              const inlineSegs = splitInlineLatexSegments(line);
              return (
                <Fragment key={lIdx}>
                  {inlineSegs.map((inSeg, iIdx) =>
                    inSeg.type === "math" ? (
                      <InlineLatexFormula key={iIdx} formula={inSeg.value} />
                    ) : (
                      <Fragment key={iIdx}>{inSeg.value}</Fragment>
                    )
                  )}
                  {lIdx < arr.length - 1 ? "\n" : null}
                </Fragment>
              );
            })}
          </p>
        );
      })}
    </div>
  );
}

const FormattedMessageBody = memo(function FormattedMessageBody({
  content,
  showCaret = false,
}: {
  content: string;
  showCaret?: boolean;
}) {
  const normalizedContent = content.replace(/^\s*<br\s*\/?>\s*$/gim, "");
  const segments = splitBlockMathSegments(normalizedContent);
  const blocks: React.ReactNode[] = [];

  segments.forEach((seg, segIdx) => {
    if (seg.type === "math") {
      blocks.push(
        <LatexFormula
          key={`math-${segIdx}`}
          formula={seg.value}
          displayMode
          className="my-3 shadow-[var(--surface-shadow)]"
        />
      );
      return;
    }

    const lines = seg.value.split(/\r?\n/);
    const prefix = `s${segIdx}`;
    let listItems: { ordered: boolean; text: string }[] = [];
    let tableRows: string[][] = [];

    const flushList = (keyPrefix: string) => {
      if (listItems.length === 0) return;
      const isOrdered = listItems[0].ordered;
      const Tag = isOrdered ? "ol" : "ul";
      blocks.push(
        <Tag
          key={`${prefix}-${keyPrefix}-list`}
          className={`my-2.5 space-y-1.5 pl-5 text-xs sm:text-[15.5px] ${
            isOrdered ? "list-decimal" : "list-disc"
          }`}
        >
          {listItems.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineMarkdown(item.text)}
            </li>
          ))}
        </Tag>
      );
      listItems = [];
    };

    const flushTable = (keyPrefix: string) => {
      if (tableRows.length === 0) return;
      const isSeparatorRow = (cells: string[]) =>
        cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));

      const cleaned = tableRows.filter((row) => !isSeparatorRow(row));
      if (cleaned.length > 0) {
        const hasHeader = tableRows.length >= 2 && isSeparatorRow(tableRows[1]);
        const headerRow = hasHeader ? cleaned[0] : null;
        const bodyRows = hasHeader ? cleaned.slice(1) : cleaned;
        blocks.push(
          <div
            key={`${prefix}-${keyPrefix}-tbl`}
            className="my-3.5 overflow-x-auto rounded-[10px] bg-[var(--bg-surface)] shadow-[var(--surface-shadow)]"
          >
            <table className="w-full border-collapse text-left text-xs">
              {headerRow && (
                <thead className="bg-[var(--bg-elevated)] font-semibold text-[var(--text-primary)]">
                  <tr>
                    {headerRow.map((cell, cIdx) => (
                      <th key={cIdx} className="px-3.5 py-2.5">
                        {renderInlineMarkdown(cell)}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {bodyRows.map((row, rIdx) => (
                  <tr key={rIdx} className="odd:bg-[var(--bg-surface)] even:bg-[var(--bg-elevated)]/60">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3.5 py-2 text-[var(--text-primary)]">
                        {renderInlineMarkdown(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      tableRows = [];
    };

    lines.forEach((rawLine, idx) => {
      const line = rawLine.trim();

      if (line.startsWith("|") && line.endsWith("|") && line.length >= 3) {
        flushList(`tbl-${idx}`);
        const cells = line
          .slice(1, -1)
          .split("|")
          .map((c) => c.trim());
        tableRows.push(cells);
        return;
      }

      flushTable(`before-${idx}`);

      if (!line) {
        flushList(`line-${idx}`);
        return;
      }

      if (/^(-{3,}|\*{3,})$/.test(line)) {
        flushList(`hr-${idx}`);
        blocks.push(<hr key={`${prefix}-hr-${idx}`} className="my-3.5 border-[var(--border-subtle)]" />);
        return;
      }

      const bulletMatch = /^[-*•]\s+(.*)$/.exec(line);
      const orderedMatch = /^\d+\.\s+(.*)$/.exec(line);

      if (bulletMatch) {
        if (listItems.length > 0 && listItems[0].ordered) flushList(`switch-${idx}`);
        listItems.push({ ordered: false, text: bulletMatch[1] });
        return;
      }

      if (orderedMatch) {
        if (listItems.length > 0 && !listItems[0].ordered) flushList(`switch-${idx}`);
        listItems.push({ ordered: true, text: orderedMatch[1] });
        return;
      }

      flushList(`before-${idx}`);

      const headingMatch = /^(#{1,4})\s+(.*)$/.exec(line);
      if (headingMatch) {
        blocks.push(
          <h3
            key={`${prefix}-h-${idx}`}
            className="mt-3.5 mb-1.5 text-xs font-bold tracking-tight text-[var(--text-primary)] sm:text-sm"
          >
            {renderInlineMarkdown(headingMatch[2])}
          </h3>
        );
        return;
      }

      blocks.push(
        <p key={`${prefix}-p-${idx}`} className="my-2 text-xs leading-relaxed sm:text-[15.5px]">
          {renderInlineMarkdown(line)}
        </p>
      );
    });

    flushTable("end");
    flushList("end");
  });

  return (
    <div className="space-y-2">
      {blocks}
      {showCaret && (
        <span
          aria-hidden="true"
          className="inline-block h-4 w-[2px] animate-pulse rounded-full bg-[#003c80] align-middle dark:bg-sky-400"
        />
      )}
    </div>
  );
});

function TypedMessageBody({
  content,
  isAnimating,
  onProgress,
  onComplete,
}: {
  content: string;
  isAnimating: boolean;
  onProgress?: () => void;
  onComplete?: () => void;
}) {
  const chunks = useMemo(() => tokenizeMarkdownForTyping(content), [content]);
  const [visibleCount, setVisibleCount] = useState<number>(() =>
    isAnimating ? Math.min(1, chunks.length) : chunks.length,
  );
  const onProgressRef = useRef(onProgress);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onProgressRef.current = onProgress;
    onCompleteRef.current = onComplete;
  }, [onProgress, onComplete]);

  useEffect(() => {
    if (!isAnimating) {
      setVisibleCount(chunks.length);
      return;
    }

    if (chunks.length <= 1) {
      setVisibleCount(chunks.length);
      onCompleteRef.current?.();
      return;
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      setVisibleCount(chunks.length);
      onCompleteRef.current?.();
      return;
    }

    const stepMs = getTypingStepMs(chunks.length);
    const minFrameIntervalMs = 30;
    const startTime = performance.now();
    let rafId = 0;
    let lastCount = 1;
    let lastCommitTime = startTime;
    setVisibleCount(1);

    const tick = (now: number) => {
      const elapsed = Math.max(0, now - startTime);
      const nextCount = Math.min(chunks.length, Math.max(1, Math.floor(elapsed / stepMs) + 1));

      if (
        nextCount !== lastCount &&
        (nextCount >= chunks.length || now - lastCommitTime >= minFrameIntervalMs)
      ) {
        lastCount = nextCount;
        lastCommitTime = now;
        setVisibleCount(nextCount);
        onProgressRef.current?.();
      }

      if (nextCount >= chunks.length) {
        onCompleteRef.current?.();
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [chunks, isAnimating]);

  const isStillTyping = isAnimating && visibleCount < chunks.length;
  const visibleContent = isStillTyping
    ? chunks.slice(0, visibleCount).join("")
    : content;

  return <FormattedMessageBody content={visibleContent} showCaret={isStillTyping} />;
}

export function ChatPanel({
  threadKey = "default",
  messages,
  activeMessageId,
  isLoading,
  progressEvents,
  typingMessageId,
  externalDraft,
  onExternalDraftConsumed,
  onTypingComplete,
  onSendMessage,
  onStopGeneration,
  onEditMessage,
  onRegenerateMessage,
  onFeedbackMessage,
  onSelectMessage,
  onSelectCitation,
  onSelectTables,
  onOpenResultTab,
  activeOntologyConceptId = null,
  onOpenOntologyConcept,
  hasFloatingSidebarToggle = false,
  hasFloatingResultToggle = false,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [isInputScrollable, setIsInputScrollable] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dismissedClarificationId, setDismissedClarificationId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const activeClarification = useMemo(() => {
    if (isLoading) return null;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant" || !last.payload?.clarification) return null;
    if (dismissedClarificationId === last.id) return null;
    return { messageId: last.id, card: last.payload.clarification };
  }, [messages, isLoading, dismissedClarificationId]);

  const slashMenu = useSlashAutocomplete(input, setInput, textareaRef);

  useEffect(() => {
    if (!externalDraft || !externalDraft.trim()) return;
    setInput(externalDraft);
    onExternalDraftConsumed?.();
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
        setIsInputScrollable(el.scrollHeight > el.clientHeight + 2);
      }
    });
  }, [externalDraft, onExternalDraftConsumed]);

  const handleTypingProgress = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 120) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success("Ringkasan jawaban disalin ke papan klip");
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      toast.error("Tidak dapat menyalin ke papan klip");
    }
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, isLoading]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;
    setInput("");
    setIsInputScrollable(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    onSendMessage(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashMenu.handleSlashKeyDown(e)) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const horizontalGutterClass = `transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
    hasFloatingSidebarToggle
      ? "pl-3 sm:pl-4 lg:pl-[60px]"
      : "pl-3 sm:pl-4"
  } ${hasFloatingResultToggle ? "pr-3 sm:pr-4 lg:pr-[64px]" : "pr-3 sm:pr-4"}`;

  return (
    <section
      aria-label="Panel Percakapan Allstats Desk"
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-app)]"
    >
      {/* Scrollable Messages (strictly constrained above anchored composer so input never lifts on mobile scroll) */}
      <div
        ref={scrollRef}
        className={`min-h-0 flex-1 overflow-y-auto overscroll-y-contain bg-[var(--bg-app)] pt-3 pb-3 [scrollbar-gutter:stable] sm:pt-4 sm:pb-4 ${horizontalGutterClass}`}
      >
        <motion.div
          key={threadKey}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={EMIL_ENTER}
          className="mx-auto flex min-h-full w-full max-w-[880px] flex-col space-y-4 sm:space-y-5"
        >
        {messages.length === 0 && !isLoading && (
          <div className="my-auto flex flex-col justify-center py-4">
            <div className="rounded-[16px] bg-[var(--bg-elevated)] p-6 sm:p-7">
              <h3 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
                Tanyakan Data Statistik Indonesia
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                Terhubung langsung ke layanan dan Portal BPS untuk data kemiskinan,
                ketenagakerjaan, inflasi, PDRB, ekspor-impor, publikasi, hingga BRS.
              </p>

              <div className="mt-6">
                <p className="mb-3 text-xs font-semibold text-[var(--text-secondary)]">
                  Contoh Pertanyaan Cepat
                </p>
                <div className="flex flex-col gap-2.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onSendMessage(prompt)}
                      className="flex min-h-[44px] items-center justify-between gap-2 rounded-[10px] bg-[var(--bg-surface)] px-4 py-3 text-left text-xs font-medium text-[var(--text-primary)] shadow-[var(--surface-shadow)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                    >
                      <span>{prompt}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {messages.map((msg, msgIdx) => {
          const isUser = msg.role === "user";
          const isActive = !isUser && msg.id === activeMessageId && !!msg.payload;
          const hasPayload = !isUser && !!msg.payload;
          const isCurrentlyTyping =
            !isUser && !msg.isError && !msg.payload?.clarification && msg.id === typingMessageId;
          const isLastMessage = msgIdx === messages.length - 1;
          const prevUserQuery =
            msg.isError && msgIdx > 0 && messages[msgIdx - 1]?.role === "user"
              ? messages[msgIdx - 1].content
              : null;

          if (isUser) {
            const showEdit = Boolean(onEditMessage && !isLoading);
            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={EMIL_ENTER}
                className={`group flex flex-col items-end gap-0.5 ${
                  showEdit ? "-mb-1.5 sm:-mb-2" : ""
                }`}
              >
                <div className="max-w-[90%] rounded-[16px] rounded-tr-[6px] bg-[#002b6a] px-3.5 py-2.5 text-white dark:bg-[#003c80] sm:max-w-[85%] sm:px-5 sm:py-3.5">
                  {hasLatexDelimiters(msg.content) ? (
                    renderUserTextWithLatex(msg.content)
                  ) : (
                    <p className="whitespace-pre-wrap text-xs leading-relaxed sm:text-[16px]">
                      {msg.content}
                    </p>
                  )}
                </div>
                {showEdit && (
                  <button
                    type="button"
                    onClick={() => onEditMessage!(msg.id, msg.content)}
                    aria-label="Edit pertanyaan ini"
                    className="relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11px] font-medium text-[var(--text-secondary)] opacity-80 transition after:absolute after:-inset-x-1 after:-inset-y-1.5 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                )}
              </motion.div>
            );
          }

          return (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={EMIL_ENTER}
              className="flex justify-start"
            >
              <div
                className={`w-full rounded-[16px] rounded-tl-[6px] p-3.5 transition sm:p-6 ${
                  msg.isError
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--surface-shadow)]"
                    : isActive
                      ? "bg-[var(--bg-surface)] shadow-[var(--surface-shadow)]"
                      : "bg-[var(--bg-elevated)]"
                }`}
              >
                {msg.isError && (
                  <div className="mb-3 inline-flex items-center gap-2 rounded-[8px] bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 dark:bg-red-950/60 dark:text-red-200">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Kendala Permintaan</span>
                  </div>
                )}

                {/* Assistant Meta, Copy Action & Panel Selection */}
                {msg.payload && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 pb-2.5 text-[13.5px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-primary)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#003c80] dark:bg-sky-400" aria-hidden="true" />
                        {summarizePayload(msg.payload)}
                      </span>

                      {msg.payload.resolvedDomain && (
                        <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                          <MapPin className="h-3.5 w-3.5 text-[#27630a] dark:text-lime-300" aria-hidden="true" />
                          Wilayah: {msg.payload.comparisonRegions?.join(" dan ") || formatRegionLabel(
                            msg.payload.resolvedDomain.domain_id,
                            msg.payload.resolvedDomain.domain_name,
                          )}
                        </span>
                      )}

                      {typeof msg.payload.responseDurationMs === "number" && (
                        <span
                          aria-label={`Waktu respons ${formatResponseDuration(msg.payload.responseDurationMs)}`}
                          title="Waktu proses jawaban"
                          className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[12px] tabular-nums text-[var(--text-secondary)]"
                        >
                          <Clock className="h-3 w-3 shrink-0 opacity-80" aria-hidden="true" />
                          <span>{formatResponseDuration(msg.payload.responseDurationMs)}</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {isCurrentlyTyping && (
                        <button
                          type="button"
                          onClick={() => onTypingComplete?.(msg.id)}
                          className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[10px] px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                        >
                          Tampilkan langsung
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCopyMessage(msg.id, msg.content)}
                        aria-label="Salin ringkasan jawaban"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#27630a] dark:text-lime-300" aria-hidden="true" />
                            <span className="text-[#27630a] dark:text-lime-300">Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Salin</span>
                          </>
                        )}
                      </button>

                      {isLastMessage && !isLoading && !isCurrentlyTyping && onRegenerateMessage && (
                        <button
                          type="button"
                          onClick={() => onRegenerateMessage(msg.id)}
                          aria-label="Buat ulang jawaban ini"
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Buat Ulang</span>
                        </button>
                      )}

                      {isActive ? (
                        <button
                          type="button"
                          onClick={() => onSelectMessage(msg.id)}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-semibold text-[#003c80] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:text-sky-300"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Aktif di Panel</span>
                        </button>
                      ) : hasPayload ? (
                        <button
                          type="button"
                          onClick={() => onSelectMessage(msg.id)}
                          className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[10px] px-3 text-xs font-semibold text-[#003c80] underline decoration-[#003c80]/40 underline-offset-4 transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:text-sky-300"
                        >
                          Lihat Hasil
                        </button>
                      ) : null}
                    </div>
                  </div>
                )}

                {msg.payload?.featuredPublication && (
                  <InlinePublicationCard publication={msg.payload.featuredPublication} />
                )}

                <div className="text-[var(--text-primary)]">
                  <TypedMessageBody
                    content={msg.content}
                    isAnimating={isCurrentlyTyping}
                    onProgress={handleTypingProgress}
                    onComplete={() => onTypingComplete?.(msg.id)}
                  />
                </div>

                {!isCurrentlyTyping && msg.payload && (
                  <InlinePdfTables
                    tables={msg.payload.tables}
                    catalog={msg.payload.pdfTableCatalog}
                    onOpenTablesTab={() => {
                      onSelectMessage(msg.id);
                      onSelectTables?.(msg.id);
                    }}
                  />
                )}

                {msg.isError && prevUserQuery && (
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => onSendMessage(prevUserQuery)}
                      disabled={isLoading}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] shadow-[var(--surface-shadow)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                      Coba Lagi
                    </button>
                  </div>
                )}

                {!isCurrentlyTyping && msg.payload && (() => {
                  const primaryArtifact = describePrimaryArtifact(msg.payload);
                  if (!primaryArtifact) return null;
                  const ArtifactIcon =
                    primaryArtifact.tab === "charts"
                      ? BarChart3
                      : primaryArtifact.tab === "resources"
                        ? BookOpen
                        : Table2;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectMessage(msg.id);
                        if (onOpenResultTab) {
                          onOpenResultTab(msg.id, primaryArtifact.tab);
                        } else if (primaryArtifact.tab === "tables") {
                          onSelectTables?.(msg.id);
                        }
                      }}
                      className={`mt-4 ${ARTIFACT_CARD}`}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border border-neutral-200/80 bg-[var(--bg-surface)] text-[#003c80] dark:border-neutral-700/75 dark:text-sky-300">
                          <ArtifactIcon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold text-[var(--text-primary)] sm:text-[13px]">
                            {primaryArtifact.title}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] tabular-nums text-[var(--text-secondary)]">
                            {primaryArtifact.meta}
                          </span>
                        </span>
                      </span>
                      <ChevronRight
                        className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })()}

                {/* Completed Chain-of-Thought Trace (unified Antigravity vertical rail) */}
                {!isCurrentlyTyping && (() => {
                  const steps = msg.payload ? formatHumanSteps(msg.payload.toolsCalled) : [];
                  if (steps.length === 0) return null;
                  return (
                    <details className={`${THOUGHT_RAIL} group mt-3.5 px-3.5 py-1 text-xs transition-colors`}>
                      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
                        <span className="inline-flex items-center gap-2">
                          <CheckCircle2
                            className="h-4 w-4 shrink-0 text-[#1f630e] dark:text-lime-400"
                            aria-hidden="true"
                          />
                          <span>Ditelusuri dalam {steps.length} langkah</span>
                        </span>
                        <ChevronDown
                          className="h-4 w-4 shrink-0 opacity-70 transition-transform duration-200 group-open:rotate-180"
                          aria-hidden="true"
                        />
                      </summary>
                      <ol className="mt-1 mb-2.5 border-t border-[var(--border-subtle)] pt-3">
                        {steps.map((stepLabel, idx) => {
                          const isLast = idx === steps.length - 1;
                          return (
                            <li key={stepLabel} className="flex items-stretch gap-3">
                              <div className="flex flex-col items-center" aria-hidden="true">
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1f630e]/10 text-[#1f630e] ring-1 ring-[#1f630e]/25 dark:bg-lime-400/15 dark:text-lime-300 dark:ring-lime-400/30">
                                  <Check className="h-3 w-3 stroke-[2.5]" />
                                </span>
                                {!isLast && (
                                  <span className="my-1 w-[1.5px] flex-1 min-h-[12px] rounded-full bg-[#1f630e]/35 dark:bg-lime-400/35" />
                                )}
                              </div>
                              <div className={`min-w-0 flex-1 pt-0.5 ${isLast ? "pb-0.5" : "pb-2.5"}`}>
                                <p className="text-[13px] leading-snug text-[var(--text-primary)]">
                                  {stepLabel}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    </details>
                  );
                })()}

                {/* Clickable Source Citations (>=44px touch targets, max 2 displayed) */}
                {!isCurrentlyTyping && msg.payload && msg.payload.sources.length > 0 && (
                  <div className="mt-5 flex flex-wrap gap-2.5 pt-2.5">
                    {msg.payload.sources.slice(0, 2).map((src, idx) => {
                      const label =
                        src.title.length > 38 ? `${src.title.slice(0, 35)}...` : src.title;
                      const safeUrl = buildVerifiedBpsHref(src.url);

                      if (safeUrl) {
                        return (
                          <a
                            key={`${src.id ?? idx}-${idx}`}
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => onSelectMessage(msg.id)}
                            title={`${src.title} (Portal BPS)`}
                            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] hover:text-[#003c80] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:hover:text-sky-300"
                          >
                            <span className="truncate max-w-[210px]">{label}</span>
                            <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                          </a>
                        );
                      }

                      return (
                        <button
                          key={`${src.id ?? idx}-${idx}`}
                          type="button"
                          onClick={() => {
                            onSelectMessage(msg.id);
                            onSelectCitation?.(msg.id);
                          }}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                        >
                          <span className="truncate max-w-[210px]">{label}</span>
                        </button>
                      );
                    })}
                    {msg.payload.sources.length > 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectMessage(msg.id);
                          onSelectCitation?.(msg.id);
                        }}
                        className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs font-semibold text-[#003c80] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:text-sky-300"
                      >
                        +{msg.payload.sources.length - 2} sumber lainnya
                      </button>
                    )}
                  </div>
                )}

                {isLastMessage &&
                  !isLoading &&
                  !isCurrentlyTyping &&
                  !msg.payload?.clarification &&
                  msg.payload?.choices?.length && (
                  <div
                    role="group"
                    aria-label="Pilihan spesifikasi data"
                    className="mt-3 flex flex-wrap gap-2"
                  >
                    {msg.payload.choices.map((choice) => (
                      <button
                        key={choice}
                        type="button"
                        className={`${CHIP} ${CHIP_OFF}`}
                        onClick={() => onSendMessage(choice)}
                      >
                        {choice}
                      </button>
                    ))}
                  </div>
                )}
                {/* Contextual links to related BPS statistical ontology concepts */}
                {!isCurrentlyTyping &&
                  msg.payload?.relatedConcepts &&
                  msg.payload.relatedConcepts.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {msg.payload.relatedConcepts.slice(0, 2).map((concept) =>
                        onOpenOntologyConcept ? (
                          <button
                            key={concept.id}
                            type="button"
                            onClick={() => onOpenOntologyConcept(concept.id)}
                            aria-pressed={activeOntologyConceptId === concept.id}
                            title={concept.summary || `Lihat definisi ${concept.label} di Knowledge Graph BPS`}
                            className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] border px-3 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                              activeOntologyConceptId === concept.id
                                ? "border-neutral-400 bg-[var(--bg-elevated)] text-[#003c80] dark:border-neutral-500 dark:text-sky-200"
                                : "border-neutral-200/80 bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-neutral-300 hover:text-[var(--text-primary)] dark:border-neutral-700/75 dark:hover:border-neutral-600 dark:hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <Network className="h-3.5 w-3.5 shrink-0 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                            <span>Konsep: {concept.label}</span>
                          </button>
                        ) : (
                          <Link
                            key={concept.id}
                            href={`/ontology?concept=${encodeURIComponent(concept.id)}`}
                            transitionTypes={["to-ontology"]}
                            title={concept.summary || `Lihat definisi ${concept.label} di Knowledge Graph BPS`}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-neutral-200/80 bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:border-neutral-300 hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:border-neutral-700/75 dark:hover:border-neutral-600 dark:hover:text-[var(--text-primary)]"
                          >
                            <Network className="h-3.5 w-3.5 shrink-0 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                            <span>Konsep: {concept.label}</span>
                          </Link>
                        ),
                      )}
                    </div>
                  )}

                {!isCurrentlyTyping && !msg.isError && msg.payload && onFeedbackMessage && (
                  <div
                    className="mt-3 flex items-center gap-0.5"
                    role="group"
                    aria-label="Penilaian jawaban"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onFeedbackMessage(
                          msg.id,
                          msg.feedback === "like" ? undefined : "like",
                        )
                      }
                      aria-label="Suka jawaban ini"
                      aria-pressed={msg.feedback === "like"}
                      title="Jawaban membantu"
                      className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-[10px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                        msg.feedback === "like"
                          ? "bg-[#eef7e8] text-[#27630a] dark:bg-lime-950/60 dark:text-lime-300"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onFeedbackMessage(
                          msg.id,
                          msg.feedback === "dislike" ? undefined : "dislike",
                        )
                      }
                      aria-label="Tidak suka jawaban ini"
                      aria-pressed={msg.feedback === "dislike"}
                      title="Jawaban kurang membantu"
                      className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-[10px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] ${
                        msg.feedback === "dislike"
                          ? "bg-[#fff3e6] text-[#9e4700] dark:bg-orange-950/60 dark:text-orange-300"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          );
        })}

        {isLoading && (
          <AgentThinkingLoader
            query={messages.filter((m) => m.role === "user").at(-1)?.content}
            progressEvents={progressEvents}
          />
        )}
        </motion.div>
      </div>

      {/* Bottom-Anchored Dock: Optional Grill-Me Clarification Card + Floating Composer */}
      <div
        className={`relative z-20 shrink-0 overscroll-none bg-gradient-to-t from-[var(--bg-app)] via-[var(--bg-app)]/95 to-transparent pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] [scrollbar-gutter:stable] sm:pt-3 sm:pb-3 ${horizontalGutterClass}`}
      >
        <div className="mx-auto w-full max-w-[880px]">
          {activeClarification && !slashMenu.isOpen && (
            <motion.div
              key={`${activeClarification.messageId}-${activeClarification.card.step}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={EMIL_ENTER}
              className="mb-2.5"
            >
              <ClarificationCard
                card={activeClarification.card}
                onSelect={onSendMessage}
                onDismiss={() => setDismissedClarificationId(activeClarification.messageId)}
              />
            </motion.div>
          )}

          <form
            onSubmit={handleSubmit}
            className={!slashMenu.isOpen && !isInputScrollable ? "touch-none" : ""}
          >
            <div ref={slashMenu.containerRef} className="relative">
          {slashMenu.isOpen && (
            <SlashCommandMenu
              id="chat-slash-command-menu"
              skills={slashMenu.matchedSkills}
              activeIndex={slashMenu.activeIndex}
              onSelect={slashMenu.selectSkill}
              onHoverIndex={slashMenu.setActiveIndex}
              placement="top"
            />
          )}
          <div className="flex w-full flex-col rounded-[22px] border border-neutral-200/90 bg-[var(--bg-surface)]/95 px-4 pt-3.5 pb-2 shadow-[0_12px_36px_rgba(0,0,0,0.08),0_2px_8px_rgba(0,0,0,0.04)] backdrop-blur-md transition focus-within:border-neutral-400 focus-within:bg-[var(--bg-surface)] focus-within:ring-2 focus-within:ring-neutral-400/15 dark:border-neutral-700/80 dark:shadow-[0_14px_40px_rgba(0,0,0,0.45)] dark:focus-within:border-neutral-500 dark:focus-within:ring-neutral-500/20 sm:px-5 sm:pt-4 sm:pb-2.5">
            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onFocus={() => {
                if (typeof window !== "undefined" && window.scrollY !== 0) {
                  window.scrollTo(0, 0);
                }
              }}
              onChange={(e) => {
                setInput(e.target.value);
                e.currentTarget.style.height = "auto";
                e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 220)}px`;
                setIsInputScrollable(e.currentTarget.scrollHeight > e.currentTarget.clientHeight + 2);
              }}
              onKeyDown={handleKeyDown}
              disabled={isLoading}
              aria-autocomplete="list"
              aria-controls={slashMenu.isOpen ? "chat-slash-command-menu" : undefined}
              placeholder="Tanyakan statistik BPS atau ketik / untuk perintah..."
              aria-label="Ketik pertanyaan statistik BPS"
              className={`min-h-[54px] max-h-[220px] w-full resize-none overscroll-contain bg-transparent py-1 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/85 focus:outline-none sm:min-h-[64px] sm:text-[15.5px] ${
                isInputScrollable ? "touch-pan-y" : "touch-none"
              }`}
            />
            <div className="mt-1.5 flex touch-none items-center justify-between gap-2 border-t border-[var(--border-subtle)]/70 pt-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    const nextVal = input.trimStart().startsWith("/")
                      ? input
                      : `/${input.trimStart()}`;
                    setInput(nextVal);
                    requestAnimationFrame(() => {
                      const el = textareaRef.current;
                      if (el) {
                        el.focus();
                        el.setSelectionRange(nextVal.length, nextVal.length);
                      }
                    });
                  }}
                  aria-label="Buka daftar perintah cepat slash"
                  className="group inline-flex min-h-[44px] shrink-0 cursor-pointer items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-1 rounded-[7px] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition group-hover:bg-neutral-200/80 group-hover:text-[var(--text-primary)] dark:group-hover:bg-neutral-700/70">
                    <span className="font-mono font-bold text-[#003c80] dark:text-sky-300">/</span>
                    <span>Perintah</span>
                  </span>
                </button>
                <span className="hidden truncate text-[11px] text-[var(--text-secondary)]/80 md:inline">
                  Enter kirim · Shift+Enter baris baru
                </span>
                <button
                  type="button"
                  onClick={openCommandPalette}
                  aria-label="Buka palet perintah cepat (Ctrl+K)"
                  title="Buka palet perintah cepat (Ctrl+K)"
                  className="hidden min-h-[32px] cursor-pointer items-center gap-1 rounded-[8px] px-1.5 text-[11px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] sm:inline-flex"
                >
                  <kbd className={KBD_HINT}>Ctrl+K</kbd>
                </button>
              </div>

              {isLoading && onStopGeneration ? (
                <button
                  type="button"
                  onClick={onStopGeneration}
                  aria-label="Hentikan pencarian"
                  title="Hentikan pencarian"
                  className="inline-flex h-11 min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[12px] bg-neutral-800 px-4 text-xs font-semibold text-white transition hover:bg-neutral-900 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:bg-neutral-200 dark:text-neutral-900 dark:hover:bg-white"
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Hentikan</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isLoading || !input.trim()}
                  aria-label="Kirim pertanyaan"
                  className="inline-flex h-11 min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[12px] bg-[#003c80] px-4 text-xs font-semibold text-white transition hover:bg-[#002b6a] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-600 dark:bg-[#00669e] dark:hover:bg-[#0077b6] dark:disabled:bg-neutral-700 dark:disabled:text-neutral-300"
                >
                  <AllstatsSendIcon className="h-[18px] w-[18px]" />
                  <span>Kirim</span>
                </button>
              )}
            </div>
          </div>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
