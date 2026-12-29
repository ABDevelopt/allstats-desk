"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import { Check, Loader2 } from "lucide-react";
import { EMIL_ENTER, EMIL_STAGE_TRANSITION } from "@/lib/motion";
import type { AgentProgressEvent } from "@/lib/bps/types";
import { THOUGHT_RAIL } from "@/lib/ui/styles";
import { AllstatsMark } from "./AllstatsBrandIcons";

const AllstatsPrism3D = dynamic(
  () => import("./AllstatsPrism3D").then((m) => m.AllstatsPrism3D),
  {
    ssr: false,
    loading: () => <AllstatsMark className="h-6 w-auto" />,
  },
);

interface AgentThinkingLoaderProps {
  query?: string;
  compact?: boolean;
  progressEvents?: AgentProgressEvent[];
}

const STAGES = [
  {
    title: "Memahami pertanyaan & cakupan wilayah",
    detail: "Mendeteksi topik indikator dan kode wilayah BPS terkait",
    delayMs: 0,
  },
  {
    title: "Menelusuri tabel, indikator & publikasi BPS",
    detail: "Mengambil seri data terbaru dan rujukan dari portal BPS",
    delayMs: 1400,
  },
  {
    title: "Menyusun ringkasan angka & sitasi",
    detail: "Menormalisasi tabel, grafik tren, dan tautan sumber terverifikasi",
    delayMs: 3800,
  },
] as const;

/**
 * Progressive AI agent thinking & chain-of-thought loading indicator
 * with crisp neutral surfaces and concentric Apple HIG radii.
 */
export function AgentThinkingLoader({
  query,
  compact = false,
  progressEvents,
}: AgentThinkingLoaderProps) {
  const [stageIndex, setStageIndex] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const hasLiveEvents = Boolean(progressEvents && progressEvents.length > 0);

  useEffect(() => {
    const startedAt = Date.now();
    setElapsedMs(0);
    const id = setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 250);
    return () => clearInterval(id);
  }, [query]);

  useEffect(() => {
    if (hasLiveEvents) return;
    setStageIndex(0);
    const timers = STAGES.slice(1).map((stage, idx) =>
      setTimeout(() => {
        setStageIndex(idx + 1);
      }, stage.delayMs)
    );
    return () => {
      timers.forEach((id) => clearTimeout(id));
    };
  }, [query, hasLiveEvents]);

  const stagesList = hasLiveEvents
    ? progressEvents!.map((evt) => ({ title: evt.stage, detail: evt.detail }))
    : STAGES;
  const activeIndex = hasLiveEvents ? stagesList.length - 1 : stageIndex;
  const activeStage = stagesList[activeIndex] ?? stagesList[0];
  const elapsedLabel = `${(elapsedMs / 1000).toFixed(1).replace(".", ",")} dtk`;

  return (
    <motion.div
      role="status"
      aria-live="polite"
      aria-label={activeStage.title}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={EMIL_ENTER}
      className={`${THOUGHT_RAIL} p-4 sm:p-5`}
    >
      <div className="flex items-start gap-3">
        {/* 3D extruded AllStats prism thinking mark in hairline chip (single WebGL instance; compact secondary loader uses SVG) */}
        <div
          className="mt-0.5 flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-neutral-200/80 bg-[var(--bg-surface)] dark:border-neutral-700/75"
          aria-hidden="true"
        >
          {compact ? (
            <AllstatsMark className="h-6 w-auto" />
          ) : (
            <AllstatsPrism3D size={44} speed={1 + activeIndex * 0.12} />
          )}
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
              <div className="flex items-center justify-between gap-2">
                <p className="allstats-shimmer-text truncate text-xs font-semibold sm:text-sm">
                  {activeStage.title}
                </p>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                  {elapsedLabel}
                </span>
              </div>
              <p className="mt-0.5 text-[13px] leading-snug text-[var(--text-secondary)]">
                {activeStage.detail}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {!compact && (
        <ol className="mt-3.5 border-t border-[var(--border-subtle)] pt-3">
          {stagesList.map((stage, idx) => {
            const isDone = idx < activeIndex;
            const isCurrent = idx === activeIndex;
            const isLast = idx === stagesList.length - 1;
            return (
              <li key={`${idx}-${stage.title}`} className="flex items-stretch gap-3 text-xs">
                <div className="flex flex-col items-center" aria-hidden="true">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-1 ${
                      isDone
                        ? "bg-[#1f630e]/10 text-[#1f630e] ring-[#1f630e]/25 dark:bg-lime-400/15 dark:text-lime-300 dark:ring-lime-400/30"
                        : isCurrent
                          ? "bg-[#003c80]/10 text-[#003c80] ring-[#003c80]/25 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/30"
                          : "bg-[var(--bg-surface)] text-[var(--text-secondary)] ring-neutral-200/80 dark:ring-neutral-700"
                    }`}
                  >
                    {isDone ? (
                      <Check className="h-3 w-3 stroke-[2.5]" />
                    ) : isCurrent ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-45" />
                    )}
                  </span>
                  {!isLast && (
                    <span
                      className={`my-1 w-[1.5px] flex-1 min-h-[12px] rounded-full ${
                        isDone
                          ? "bg-[#1f630e]/35 dark:bg-lime-400/35"
                          : "bg-[var(--border-subtle)]"
                      }`}
                    />
                  )}
                </div>
                <div className={`min-w-0 flex-1 pt-0.5 ${isLast ? "pb-0.5" : "pb-2.5"}`}>
                  <p
                    className={
                      isDone
                        ? "text-[13px] leading-snug text-[var(--text-secondary)]"
                        : isCurrent
                          ? "text-[13px] font-medium leading-snug text-[var(--text-primary)]"
                          : "text-[13px] leading-snug text-[var(--text-secondary)] opacity-65"
                    }
                  >
                    {stage.title}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </motion.div>
  );
}
