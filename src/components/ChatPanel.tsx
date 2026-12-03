"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { toast } from "sonner";
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MapPin,
  RotateCcw,
  Send,
  User,
} from "lucide-react";
import type { ChatMessage } from "@/lib/bps/types";
import { EMIL_ENTER } from "@/lib/motion";
import { AgentThinkingLoader } from "./AgentThinkingLoader";

const TOOL_STEP_LABELS: Record<string, string> = {
  resolve_region: "Mencocokkan cakupan wilayah BPS",
  get_strategic_indicators: "Mengambil indikator strategis resmi",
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

interface ChatPanelProps {
  messages: ChatMessage[];
  activeMessageId: string | null;
  isLoading: boolean;
  onSendMessage: (text: string) => void;
  onSelectMessage: (messageId: string) => void;
  onSelectCitation?: (messageId: string) => void;
}

export const STARTER_PROMPTS = [
  "Persentase penduduk miskin Indonesia terbaru",
  "Tingkat pengangguran Kalimantan Timur",
  "Publikasi ekspor impor BPS 2026",
  "Berita resmi statistik inflasi terbaru",
] as const;

function summarizePayload(payload: NonNullable<ChatMessage["payload"]>): string {
  const parts: string[] = [];
  if (payload.tables.length > 0) parts.push(`${payload.tables.length} tabel`);
  if (payload.charts.length > 0) parts.push(`${payload.charts.length} grafik`);
  if (payload.resources.length > 0) parts.push(`${payload.resources.length} dokumen/indikator`);
  if (parts.length === 0) return "Ringkasan jawaban";
  return parts.join(", ");
}

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokenRegex = /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
        parts.push(
          <a
            key={`${match.index}-link`}
            href={linkMatch[2]}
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
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <em key={`${match.index}-i`} className="italic text-[var(--text-primary)]">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith("`")) {
      parts.push(
        <code
          key={`${match.index}-c`}
          className="rounded-[6px] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[#003c80] dark:text-sky-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.map((node, idx) => <Fragment key={idx}>{node}</Fragment>);
}

function FormattedMessageBody({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: { ordered: boolean; text: string }[] = [];
  let tableRows: string[][] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const Tag = isOrdered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={`${keyPrefix}-list`}
        className={`my-1.5 space-y-1 pl-5 text-xs sm:text-[13px] ${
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
          key={`${keyPrefix}-tbl`}
          className="my-2.5 overflow-x-auto rounded-[10px] bg-[var(--bg-surface)] shadow-[var(--surface-shadow)]"
        >
          <table className="w-full border-collapse text-left text-xs">
            {headerRow && (
              <thead className="bg-[var(--bg-elevated)] font-semibold text-[var(--text-primary)]">
                <tr>
                  {headerRow.map((cell, cIdx) => (
                    <th key={cIdx} className="px-2.5 py-2">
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
                    <td key={cIdx} className="px-2.5 py-1.5 text-[var(--text-primary)]">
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
      blocks.push(<hr key={`hr-${idx}`} className="my-2.5 border-[var(--border-subtle)]" />);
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
          key={`h-${idx}`}
          className="mt-2.5 mb-1 text-xs font-bold tracking-tight text-[var(--text-primary)] sm:text-sm"
        >
          {renderInlineMarkdown(headingMatch[2])}
        </h3>
      );
      return;
    }

    blocks.push(
      <p key={`p-${idx}`} className="my-1 text-xs leading-relaxed sm:text-[13px]">
        {renderInlineMarkdown(line)}
      </p>
    );
  });

  flushTable("end");
  flushList("end");

  return <div className="space-y-0.5">{blocks}</div>;
}

export function ChatPanel({
  messages,
  activeMessageId,
  isLoading,
  onSendMessage,
  onSelectMessage,
  onSelectCitation,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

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
    onSendMessage(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <section
      aria-label="Panel Percakapan Allstats Desk"
      className="flex h-full min-h-0 flex-col bg-[var(--bg-surface)]"
    >
      {/* Scrollable Messages */}
      <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto bg-[var(--bg-app)] px-4 py-4 sm:px-6">
        {messages.length === 0 && !isLoading && (
          <div className="flex h-full flex-col justify-center py-4">
            <div className="rounded-[16px] bg-[var(--bg-elevated)] p-5">
              <h3 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
                Tanyakan Data Statistik Resmi Indonesia
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                Terhubung langsung ke Web API BPS dan Portal bps.go.id untuk data kemiskinan,
                ketenagakerjaan, inflasi, PDRB, ekspor-impor, publikasi, hingga BRS.
              </p>

              <div className="mt-4">
                <p className="mb-2 text-xs font-semibold text-[var(--text-secondary)]">
                  Contoh Pertanyaan Cepat
                </p>
                <div className="flex flex-col gap-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onSendMessage(prompt)}
                      className="flex min-h-[44px] items-center justify-between gap-2 rounded-[10px] bg-[var(--bg-surface)] px-3.5 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] shadow-[var(--surface-shadow)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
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
          const prevUserQuery =
            msg.isError && msgIdx > 0 && messages[msgIdx - 1]?.role === "user"
              ? messages[msgIdx - 1].content
              : null;

          if (isUser) {
            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={EMIL_ENTER}
                className="flex justify-end gap-3"
              >
                <div className="max-w-[85%] rounded-[16px] rounded-tr-[6px] bg-[#002b6a] px-4 py-3 text-white dark:bg-[#003c80]">
                  <p className="whitespace-pre-wrap text-xs leading-relaxed sm:text-[13.5px]">
                    {msg.content}
                  </p>
                </div>
                <div
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#003c80] text-white dark:bg-sky-700"
                  aria-hidden="true"
                >
                  <User className="h-3.5 w-3.5" />
                </div>
              </motion.div>
            );
          }

          return (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={EMIL_ENTER}
              className="flex items-start gap-3"
            >
              <div
                aria-hidden="true"
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--bg-elevated)] ${
                  msg.isError
                    ? "text-red-700 dark:text-red-300"
                    : "text-[#003c80] dark:text-sky-300"
                }`}
              >
                {msg.isError ? (
                  <AlertCircle className="h-4 w-4" />
                ) : (
                  <Bot className="h-4 w-4" />
                )}
              </div>

              <div
                className={`max-w-[90%] flex-1 rounded-[16px] rounded-tl-[6px] p-4 transition sm:p-5 ${
                  msg.isError
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--surface-shadow)]"
                    : isActive
                      ? "bg-[var(--bg-surface)] shadow-[var(--surface-shadow)]"
                      : "bg-[var(--bg-elevated)]"
                }`}
              >
                {/* Assistant Meta, Copy Action & Panel Selection */}
                {msg.payload && (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 pb-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2 py-1 font-semibold text-[var(--text-primary)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#003c80] dark:bg-sky-400" aria-hidden="true" />
                        {summarizePayload(msg.payload)}
                      </span>

                      {msg.payload.resolvedDomain && (
                        <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-elevated)] px-2 py-1 font-medium text-[var(--text-primary)]">
                          <MapPin className="h-3 w-3 text-[#27630a] dark:text-lime-300" aria-hidden="true" />
                          {msg.payload.resolvedDomain.domain_name} (
                          {msg.payload.resolvedDomain.domain_id})
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyMessage(msg.id, msg.content)}
                        aria-label="Salin ringkasan jawaban"
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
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

                      {isActive ? (
                        <span className="inline-flex min-h-[44px] items-center gap-1 px-1.5 font-semibold text-[var(--text-primary)]">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                          Aktif di Panel
                        </span>
                      ) : hasPayload ? (
                        <button
                          type="button"
                          onClick={() => onSelectMessage(msg.id)}
                          className="inline-flex min-h-[44px] items-center rounded-[10px] px-2.5 text-xs font-semibold text-[#003c80] underline decoration-[#003c80]/40 underline-offset-4 transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:text-sky-300"
                        >
                          Lihat Hasil
                        </button>
                      ) : null}
                    </div>
                  </div>
                )}

                <div className="text-[var(--text-primary)]">
                  <FormattedMessageBody content={msg.content} />
                </div>

                {msg.isError && prevUserQuery && (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => onSendMessage(prevUserQuery)}
                      disabled={isLoading}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] shadow-[var(--surface-shadow)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
                      Coba Lagi
                    </button>
                  </div>
                )}

                {/* Completed Chain-of-Thought Trace (inspired by assistant-ui / AI Elements) */}
                {msg.payload && formatHumanSteps(msg.payload.toolsCalled).length > 0 && (
                  <details className="mt-3 rounded-[10px] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs">
                    <summary className="inline-flex min-h-[44px] items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                      <span>Lihat {formatHumanSteps(msg.payload.toolsCalled).length} langkah penelusuran</span>
                    </summary>
                    <ol className="mt-1 space-y-1 pb-2 pl-4 text-[11px] text-[var(--text-secondary)] list-decimal">
                      {formatHumanSteps(msg.payload.toolsCalled).map((stepLabel) => (
                        <li key={stepLabel}>{stepLabel}</li>
                      ))}
                    </ol>
                  </details>
                )}

                {/* Clickable Source Citations (>=44px touch targets, max 2 displayed) */}
                {msg.payload && msg.payload.sources.length > 0 && (
                  <div className="mt-3.5 flex flex-wrap gap-2 pt-2">
                    {msg.payload.sources.slice(0, 2).map((src, idx) => {
                      const label =
                        src.title.length > 38 ? `${src.title.slice(0, 35)}...` : src.title;
                      const safeUrl = src.url && isSafeHttpUrl(src.url) ? src.url : null;

                      if (safeUrl) {
                        return (
                          <a
                            key={`${src.id ?? idx}-${idx}`}
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => onSelectMessage(msg.id)}
                            title={`${src.title} (${src.sourceType === "webapi" ? "Web API BPS" : "bps.go.id"})`}
                            className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] hover:text-[#003c80] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:hover:text-sky-300"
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
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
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
                        className="inline-flex min-h-[44px] cursor-pointer items-center rounded-[10px] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[#003c80] transition hover:bg-[var(--bg-app)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:text-sky-300"
                      >
                        +{msg.payload.sources.length - 2} sumber lainnya
                      </button>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          );
        })}

        {isLoading && (
          <div className="flex items-start gap-3">
            <div
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--bg-elevated)] text-[#003c80] dark:text-sky-300"
              aria-hidden="true"
            >
              <Bot className="h-4 w-4" />
            </div>
            <div className="max-w-[90%] flex-1">
              <AgentThinkingLoader
                query={messages.filter((m) => m.role === "user").at(-1)?.content}
              />
            </div>
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="bg-[var(--bg-surface)] p-3.5 sm:p-4"
      >
        <div className="flex items-end gap-2.5 rounded-[18px] bg-[var(--bg-app)] p-2 focus-within:bg-[var(--bg-elevated)] focus-within:ring-2 focus-within:ring-[#003c80]/30 dark:focus-within:ring-sky-400/35">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            placeholder="Tanyakan statistik BPS, misalnya: inflasi bulanan kab/kota menurut komoditas..."
            aria-label="Ketik pertanyaan statistik BPS"
            className="min-h-[44px] max-h-28 flex-1 resize-none bg-transparent px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none sm:text-[13.5px]"
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            aria-label="Kirim pertanyaan"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-[#003c80] px-4 text-xs font-semibold text-white transition hover:bg-[#002b6a] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] disabled:bg-slate-200 disabled:text-slate-700 dark:disabled:bg-slate-700 dark:disabled:text-slate-200"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Kirim</span>
          </button>
        </div>
      </form>
    </section>
  );
}
