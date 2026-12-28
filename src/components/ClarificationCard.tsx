"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, SendHorizontal } from "lucide-react";
import type { AgentClarificationCard } from "@/lib/bps/types";
import { BTN_PRIMARY, FOCUS, INPUT } from "@/lib/ui/styles";

interface ClarificationCardProps {
  card: AgentClarificationCard;
  isInteractive: boolean;
  onSelect: (value: string) => void;
}

/**
 * Kartu konfirmasi pertanyaan bertahap bergaya grill-me / ask_question:
 * opsi bernomor, deskripsi ringkas, penanda direkomendasikan, dan baris "Lainnya" inline.
 */
export function ClarificationCard({
  card,
  isInteractive,
  onSelect,
}: ClarificationCardProps) {
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherText, setOtherText] = useState("");
  const otherInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (otherOpen) {
      otherInputRef.current?.focus();
    }
  }, [otherOpen]);

  const progressPct = Math.min(
    100,
    Math.max(12, Math.round((card.step / Math.max(1, card.totalSteps)) * 100)),
  );

  const gridClass =
    card.gridColumns === 3
      ? "grid grid-cols-2 gap-2 sm:grid-cols-3"
      : card.gridColumns === 2
        ? "grid grid-cols-1 gap-2 sm:grid-cols-2"
        : "flex flex-col gap-2";

  const handleOtherSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = otherText.trim();
    if (!trimmed || !isInteractive) return;
    setOtherText("");
    setOtherOpen(false);
    onSelect(trimmed);
  };

  if (!isInteractive) {
    return (
      <div className="rounded-[12px] border border-slate-200/70 bg-[var(--bg-app)]/70 px-4 py-3 text-xs text-[var(--text-secondary)] dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)]">{card.topic}</span>
          <span aria-hidden="true">·</span>
          <span>{card.question}</span>
        </div>
      </div>
    );
  }

  const otherIndex = card.options.length + 1;

  return (
    <section
      aria-label={`Konfirmasi spesifikasi ${card.topic}`}
      className="space-y-4 rounded-[14px] border border-slate-200/80 bg-[var(--bg-app)] p-4 sm:p-5 dark:border-slate-800"
    >
      {/* Header langkah & progres */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#003c80] dark:text-sky-300">
            {card.topic}
          </span>
          <span className="tabular-nums text-[var(--text-secondary)]">
            Langkah {card.step} dari {card.totalSteps}
          </span>
        </div>

        <div
          className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full bg-[#003c80] transition-all duration-300 motion-reduce:transition-none dark:bg-sky-400"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {card.selectedSummary.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {card.selectedSummary.map((item) => (
              <span
                key={`${item.label}-${item.value}`}
                className="inline-flex items-center gap-1 rounded-[7px] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] ring-1 ring-slate-200/80 dark:ring-slate-800"
              >
                <span>{item.label}:</span>
                <span className="font-semibold text-[var(--text-primary)]">{item.value}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Pertanyaan utama */}
      <div>
        <h3 className="text-sm font-semibold leading-snug text-[var(--text-primary)] sm:text-[15.5px]">
          {card.question}
        </h3>
        {card.hint && (
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            {card.hint}
          </p>
        )}
      </div>

      {/* Daftar pilihan bernomor */}
      <div role="group" aria-label={card.question} className={gridClass}>
        {card.options.map((opt, idx) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onSelect(opt.value)}
            className={`group flex min-h-[46px] w-full cursor-pointer items-center gap-3 rounded-[12px] border border-slate-200/80 bg-[var(--bg-surface)] px-3.5 py-2.5 text-left transition hover:border-[#003c80]/40 hover:bg-[var(--bg-surface)] active:scale-[0.99] dark:border-slate-800 dark:hover:border-sky-400/45 ${FOCUS}`}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bg-elevated)] text-xs font-semibold tabular-nums text-[var(--text-secondary)] transition group-hover:bg-[#003c80] group-hover:text-white dark:group-hover:bg-[#00669e]">
              {idx + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-xs font-semibold text-[var(--text-primary)] sm:text-[13.5px]">
                  {opt.label}
                </span>
                {opt.recommended && (
                  <span className="text-[11px] font-medium text-[#003c80] dark:text-sky-300">
                    Direkomendasikan
                  </span>
                )}
              </span>
              {opt.description && (
                <span className="mt-0.5 block text-[11.5px] leading-snug text-[var(--text-secondary)]">
                  {opt.description}
                </span>
              )}
            </span>
            {card.gridColumns !== 3 && (
              <ChevronRight
                className="h-4 w-4 shrink-0 text-[var(--text-secondary)]/60 transition group-hover:translate-x-0.5 group-hover:text-[#003c80] dark:group-hover:text-sky-300"
                aria-hidden="true"
              />
            )}
          </button>
        ))}

        {card.allowOther && !otherOpen && (
          <button
            type="button"
            onClick={() => setOtherOpen(true)}
            className={`group flex min-h-[46px] w-full cursor-pointer items-center gap-3 rounded-[12px] border border-dashed border-slate-300/90 bg-[var(--bg-surface)]/60 px-3.5 py-2.5 text-left transition hover:border-[#003c80]/45 hover:bg-[var(--bg-surface)] dark:border-slate-700 dark:hover:border-sky-400/45 ${
              card.gridColumns && card.gridColumns > 1 ? "sm:col-span-full" : ""
            } ${FOCUS}`}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bg-elevated)] text-xs font-semibold tabular-nums text-[var(--text-secondary)] transition group-hover:bg-[#003c80] group-hover:text-white dark:group-hover:bg-[#00669e]">
              {otherIndex}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium text-[var(--text-primary)] sm:text-[13.5px]">
                Lainnya...
              </span>
              {card.otherPlaceholder && (
                <span className="mt-0.5 block text-[11.5px] text-[var(--text-secondary)]">
                  {card.otherPlaceholder}
                </span>
              )}
            </span>
          </button>
        )}
      </div>

      {card.allowOther && otherOpen && (
        <form onSubmit={handleOtherSubmit} className="flex flex-wrap items-center gap-2 pt-0.5">
          <div className="min-w-[200px] flex-1">
            <label htmlFor={`clarify-other-${card.step}`} className="sr-only">
              Jawaban lainnya
            </label>
            <input
              id={`clarify-other-${card.step}`}
              ref={otherInputRef}
              type="text"
              value={otherText}
              onChange={(e) => setOtherText(e.target.value)}
              placeholder={card.otherPlaceholder ?? "Ketik pilihan spesifik Anda..."}
              className={`${INPUT} bg-[var(--bg-surface)]`}
            />
          </div>
          <button
            type="submit"
            disabled={!otherText.trim()}
            className={BTN_PRIMARY}
          >
            <SendHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lanjut</span>
          </button>
        </form>
      )}
    </section>
  );
}
