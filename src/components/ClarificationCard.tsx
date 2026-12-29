"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, SendHorizontal, X } from "lucide-react";
import type { AgentClarificationCard } from "@/lib/bps/types";
import { BTN_PRIMARY, FOCUS, INPUT } from "@/lib/ui/styles";

interface ClarificationCardProps {
  card: AgentClarificationCard;
  onSelect: (value: string) => void;
  onDismiss?: () => void;
}

/**
 * Panel konfirmasi pertanyaan bertahap bergaya grill-me / Claude / Antigravity
 * yang menempel tepat di atas form input composer.
 */
export function ClarificationCard({
  card,
  onSelect,
  onDismiss,
}: ClarificationCardProps) {
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherText, setOtherText] = useState("");
  const otherInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setOtherOpen(false);
    setOtherText("");
  }, [card.step, card.question]);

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
      ? "grid grid-cols-2 gap-1.5 @[420px]:grid-cols-3"
      : card.gridColumns === 2
        ? "grid grid-cols-1 gap-1.5 @[420px]:grid-cols-2"
        : "flex flex-col gap-1.5";

  const handleOtherSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = otherText.trim();
    if (!trimmed) return;
    setOtherText("");
    setOtherOpen(false);
    onSelect(trimmed);
  };

  const otherIndex = card.options.length + 1;

  return (
    <section
      aria-label={`Konfirmasi spesifikasi ${card.topic}`}
      className="@container flex max-h-[min(50dvh,460px)] flex-col gap-2.5 overflow-hidden rounded-[18px] border border-neutral-200/90 bg-[var(--bg-surface)]/95 p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.08),0_2px_8px_rgba(0,0,0,0.04)] backdrop-blur-md dark:border-neutral-700/80 dark:shadow-[0_14px_38px_rgba(0,0,0,0.48)] sm:p-4"
    >
      {/* Header langkah, progres, dan tombol tutup */}
      <div className="shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold text-[#003c80] dark:text-sky-300">
              {card.topic}
            </span>
            <span aria-hidden="true" className="text-[var(--text-secondary)]/50">
              ·
            </span>
            <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
              Langkah {card.step} dari {card.totalSteps}
            </span>
          </div>

          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Tutup panel pilihan"
              title="Tutup panel pilihan"
              className={`-my-2 -mr-2 inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${FOCUS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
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
                className="inline-flex items-center gap-1 rounded-[7px] bg-[var(--bg-app)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] ring-1 ring-neutral-200/80 dark:ring-neutral-800"
              >
                <span>{item.label}:</span>
                <span className="font-semibold text-[var(--text-primary)]">{item.value}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Pertanyaan utama */}
      <div className="shrink-0">
        <h3 className="text-sm font-semibold leading-snug text-[var(--text-primary)] sm:text-[15px]">
          {card.question}
        </h3>
        {card.hint && (
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            {card.hint}
          </p>
        )}
      </div>

      {/* Daftar pilihan bernomor (scroll internal hanya jika tinggi layar sangat sempit) */}
      <div
        role="group"
        aria-label={card.question}
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5 ${gridClass}`}
      >
        {card.options.map((opt, idx) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onSelect(opt.value)}
            className={`group flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[11px] border border-neutral-200/80 bg-[var(--bg-app)]/70 px-3 py-1.5 text-left transition hover:border-neutral-300 hover:bg-[var(--bg-app)] active:scale-[0.99] dark:border-neutral-700/75 dark:hover:border-neutral-600 ${FOCUS}`}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bg-surface)] text-xs font-semibold tabular-nums text-[var(--text-secondary)] ring-1 ring-neutral-200/80 transition group-hover:bg-[#003c80] group-hover:text-white group-hover:ring-transparent dark:ring-neutral-700 dark:group-hover:bg-[#00669e]">
              {idx + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-xs font-semibold text-[var(--text-primary)] sm:text-[13px]">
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
            className={`group flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[11px] border border-dashed border-neutral-300/90 bg-[var(--bg-app)]/40 px-3 py-1.5 text-left transition hover:border-neutral-400 hover:bg-[var(--bg-app)] dark:border-neutral-700 dark:hover:border-neutral-500 ${
              card.gridColumns && card.gridColumns > 1 ? "col-span-full" : ""
            } ${FOCUS}`}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bg-surface)] text-xs font-semibold tabular-nums text-[var(--text-secondary)] ring-1 ring-neutral-200/80 transition group-hover:bg-[#003c80] group-hover:text-white group-hover:ring-transparent dark:ring-neutral-700 dark:group-hover:bg-[#00669e]">
              {otherIndex}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium text-[var(--text-primary)] sm:text-[13px]">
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
        <form onSubmit={handleOtherSubmit} className="flex shrink-0 flex-wrap items-center gap-2 pt-0.5">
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
              className={`${INPUT} bg-[var(--bg-app)]`}
            />
          </div>
          <button type="submit" disabled={!otherText.trim()} className={BTN_PRIMARY}>
            <SendHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lanjut</span>
          </button>
        </form>
      )}
    </section>
  );
}
