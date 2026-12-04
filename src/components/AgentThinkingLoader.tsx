"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Loader2 } from "lucide-react";
import { EMIL_ENTER, EMIL_STAGE_TRANSITION } from "@/lib/motion";

interface AgentThinkingLoaderProps {
  query?: string;
  compact?: boolean;
}

const STAGES = [
  {
    title: "Memahami pertanyaan & cakupan wilayah",
    detail: "Mendeteksi topik indikator dan kode wilayah BPS terkait",
    delayMs: 0,
  },
  {
    title: "Menelusuri tabel, indikator & publikasi BPS",
    detail: "Mengambil seri data terbaru dan rujukan resmi dari portal BPS",
    delayMs: 1400,
  },
  {
    title: "Menyusun ringkasan angka & sitasi resmi",
    detail: "Menormalisasi tabel, grafik tren, dan tautan sumber terverifikasi",
    delayMs: 3800,
  },
] as const;

/**
 * Progressive AI agent thinking & chain-of-thought loading indicator
 * with crisp neutral surfaces and concentric Apple HIG radii.
 */
export function AgentThinkingLoader({ query, compact = false }: AgentThinkingLoaderProps) {
  const [stageIndex, setStageIndex] = useState(0);

  useEffect(() => {
    setStageIndex(0);
    const timers = STAGES.slice(1).map((stage, idx) =>
      setTimeout(() => {
        setStageIndex(idx + 1);
      }, stage.delayMs)
    );
    return () => {
      timers.forEach((id) => clearTimeout(id));
    };
  }, [query]);

  const activeStage = STAGES[stageIndex] ?? STAGES[0];

  return (
    <motion.div
      role="status"
      aria-live="polite"
      aria-label={activeStage.title}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={EMIL_ENTER}
      className="rounded-[16px] bg-[var(--bg-elevated)] p-5 sm:p-6"
    >
      <div className="flex items-center gap-3.5">
        {/* 3-bar BPS palette signal visualizer (minor color markers on neutral chip) */}
        <div
          className="flex h-7 items-end gap-1 rounded-[8px] bg-[var(--bg-surface)] px-2 py-1.5 shadow-[var(--surface-shadow)]"
          aria-hidden="true"
        >
          <span
            className="allstats-bar h-3.5 w-1 rounded-full bg-[#5dab2c]"
            style={{ animationDelay: "0ms" }}
          />
          <span
            className="allstats-bar h-4 w-1 rounded-full bg-[#e27303]"
            style={{ animationDelay: "180ms" }}
          />
          <span
            className="allstats-bar h-4 w-1 rounded-full bg-[#0093dd]"
            style={{ animationDelay: "360ms" }}
          />
        </div>

        <div className="min-w-0 flex-1 overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeStage.title}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={EMIL_STAGE_TRANSITION}
            >
              <p className="allstats-shimmer-text truncate text-xs font-bold sm:text-sm">
                {activeStage.title}
              </p>
              <p className="mt-0.5 text-[13.5px] text-[var(--text-secondary)]">
                {activeStage.detail}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {!compact && (
        <ol className="mt-4 space-y-2.5 pt-1">
          {STAGES.map((stage, idx) => {
            const isDone = idx < stageIndex;
            const isCurrent = idx === stageIndex;
            return (
              <li key={stage.title} className="flex items-center gap-2.5 text-xs">
                <span
                  aria-hidden="true"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bg-surface)] shadow-[var(--surface-shadow)]"
                >
                  {isDone ? (
                    <Check className="h-3 w-3 text-[#27630a] dark:text-lime-300" />
                  ) : isCurrent ? (
                    <Loader2 className="h-3 w-3 animate-spin text-[#003c80] dark:text-sky-300" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-secondary)] opacity-45" />
                  )}
                </span>
                <span
                  className={
                    isDone
                      ? "text-[var(--text-secondary)] line-through decoration-[var(--text-secondary)]/40"
                      : isCurrent
                        ? "font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] opacity-70"
                  }
                >
                  {stage.title}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </motion.div>
  );
}
