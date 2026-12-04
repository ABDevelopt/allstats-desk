"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import { BarChart2, HelpCircle, MessageSquare } from "lucide-react";
import { parseSlashCommand } from "@/lib/agent/slash-skills";
import type { AgentResponsePayload, ChatMessage } from "@/lib/bps/types";
import { EMIL_EASE, EMIL_SPRING } from "@/lib/motion";
import {
  AllstatsMark,
  AllstatsSendIcon,
  LandingModeIcon,
} from "@/components/AllstatsBrandIcons";
import { ChatPanel, SlashCommandMenu, useSlashAutocomplete } from "@/components/ChatPanel";
import { ResultPanel, type ResultTab } from "@/components/ResultPanel";
import { ThemeToggle } from "@/components/ThemeToggle";

const CHAT_STORAGE_KEY = "allstats-chat-history-v1";
const CHAT_STORAGE_VERSION = 1;
const CHAT_STORAGE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PERSISTED_MESSAGES = 12;
const MAX_HISTORY_MESSAGES = 6;
const MAX_HISTORY_ASSISTANT_CHARS = 1200;

function createMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function persistChatSnapshot(
  snapshotMessages: ChatMessage[],
  currentActiveId: string | null,
): void {
  try {
    if (snapshotMessages.length === 0) {
      localStorage.removeItem(CHAT_STORAGE_KEY);
      return;
    }

    const savedAt = Date.now();
    const trimmed = snapshotMessages.slice(-MAX_PERSISTED_MESSAGES);
    try {
      localStorage.setItem(
        CHAT_STORAGE_KEY,
        JSON.stringify({
          version: CHAT_STORAGE_VERSION,
          savedAt,
          messages: trimmed,
          activeMessageId: currentActiveId,
        }),
      );
      return;
    } catch {
      const latestPayloadId =
        currentActiveId ??
        [...trimmed].reverse().find((m) => m.role === "assistant" && m.payload)?.id ??
        null;

      const compactPayloads = trimmed.map((m) =>
        m.id === latestPayloadId
          ? m
          : {
              id: m.id,
              role: m.role,
              content: m.content,
              createdAt: m.createdAt,
              ...(m.isError ? { isError: true } : {}),
            },
      );

      try {
        localStorage.setItem(
          CHAT_STORAGE_KEY,
          JSON.stringify({
            version: CHAT_STORAGE_VERSION,
            savedAt,
            messages: compactPayloads,
            activeMessageId: currentActiveId,
          }),
        );
        return;
      } catch {
        const textOnly = trimmed.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content.slice(0, MAX_HISTORY_ASSISTANT_CHARS),
          createdAt: m.createdAt,
          ...(m.isError ? { isError: true } : {}),
        }));
        localStorage.setItem(
          CHAT_STORAGE_KEY,
          JSON.stringify({
            version: CHAT_STORAGE_VERSION,
            savedAt,
            messages: textOnly,
            activeMessageId: null,
          }),
        );
      }
    }
  } catch {
    // Ignore storage access errors in restricted browsing modes
  }
}

const LANDING_MODE_CHIPS: Array<{
  command: string;
  label: string;
}> = [
  { command: "/table", label: "Tabel" },
  { command: "/dinamis", label: "Dinamis" },
  { command: "/infographic", label: "Infografis" },
  { command: "/pdf", label: "PDF" },
  { command: "/brs", label: "BRS" },
];

const LANDING_SUGGESTIONS: Array<{
  label: string;
  prompt: string;
}> = [
  {
    label: "Tabel & Grafik",
    prompt: "Persentase penduduk miskin Indonesia terbaru",
  },
  {
    label: "Tabel Statis",
    prompt: "Inflasi Kota Surabaya tahun 2021",
  },
  {
    label: "Tabel Dinamis",
    prompt: "Tingkat pengangguran Kalimantan Timur",
  },
  {
    label: "Publikasi PDF",
    prompt: "Publikasi Penajam Paser Utara Dalam Angka 2025",
  },
];

export default function HomePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [typingMessageId, setTypingMessageId] = useState<string | null>(null);
  const [hasHydratedStorage, setHasHydratedStorage] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [heroInput, setHeroInput] = useState("");
  const heroInputRef = useRef<HTMLTextAreaElement>(null);
  const heroSlashMenu = useSlashAutocomplete(heroInput, setHeroInput, heroInputRef);
  const [mobilePane, setMobilePane] = useState<"chat" | "result">("chat");
  const [activeResultTab, setActiveResultTab] = useState<ResultTab>("tables");
  const [chatPaneWidth, setChatPaneWidth] = useState<number>(42);
  const [isResizingPane, setIsResizingPane] = useState(false);
  const [animateStage, setAnimateStage] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const workspaceRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CHAT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          version?: unknown;
          savedAt?: unknown;
          messages?: unknown;
          activeMessageId?: unknown;
        };
        const isValidVersion = parsed?.version === CHAT_STORAGE_VERSION;
        const isFresh =
          typeof parsed?.savedAt === "number" &&
          Date.now() - parsed.savedAt <= CHAT_STORAGE_TTL_MS;

        if (!isValidVersion || !isFresh || !Array.isArray(parsed.messages)) {
          localStorage.removeItem(CHAT_STORAGE_KEY);
        } else {
          const validMessages = parsed.messages
            .filter(
              (m): m is ChatMessage =>
                Boolean(m) &&
                typeof m === "object" &&
                typeof (m as ChatMessage).id === "string" &&
                ((m as ChatMessage).role === "user" ||
                  (m as ChatMessage).role === "assistant") &&
                typeof (m as ChatMessage).content === "string",
            )
            .slice(-MAX_PERSISTED_MESSAGES);
          if (validMessages.length > 0) {
            setMessages(validMessages);
            if (
              typeof parsed.activeMessageId === "string" &&
              validMessages.some((m) => m.id === parsed.activeMessageId)
            ) {
              setActiveMessageId(parsed.activeMessageId);
            }
          }
        }
      }
    } catch {
      try {
        localStorage.removeItem(CHAT_STORAGE_KEY);
      } catch {
        // Ignore storage access errors in restricted browsing modes
      }
    } finally {
      setHasHydratedStorage(true);
    }
  }, []);

  useEffect(() => {
    if (!hasHydratedStorage) return;
    persistChatSnapshot(messages, activeMessageId);
  }, [hasHydratedStorage, messages, activeMessageId]);

  const didRunQueryParamRef = useRef(false);
  useEffect(() => {
    if (!hasHydratedStorage || didRunQueryParamRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q")?.trim();
    if (!q) return;
    didRunQueryParamRef.current = true;
    window.history.replaceState({}, "", "/");
    void handleSendMessage(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasHydratedStorage]);

  useEffect(() => {
    if (!isResizingPane) return;

    const previousCursor = document.body.style.cursor;
    document.body.style.cursor = "col-resize";

    const handlePointerMove = (event: PointerEvent) => {
      const container = workspaceRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPercent = ((event.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(65, Math.max(28, rawPercent));
      setChatPaneWidth(Math.round(clamped * 10) / 10);
    };

    const stopResize = () => {
      setIsResizingPane(false);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResize);
    window.addEventListener("pointercancel", stopResize);

    return () => {
      document.body.style.cursor = previousCursor;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResize);
      window.removeEventListener("pointercancel", stopResize);
    };
  }, [isResizingPane]);

  const activePayload: AgentResponsePayload | null = useMemo(() => {
    if (activeMessageId) {
      const found = messages.find((m) => m.id === activeMessageId && m.payload);
      if (found?.payload) return found.payload;
    }
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "assistant" && messages[i].payload) {
        return messages[i].payload ?? null;
      }
    }
    return null;
  }, [messages, activeMessageId]);

  const resultBadgeCount = useMemo(() => {
    if (!activePayload) return 0;
    return (
      activePayload.tables.length +
      activePayload.charts.length +
      activePayload.resources.length
    );
  }, [activePayload]);

  const handleSendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;

    const userMsg: ChatMessage = {
      id: createMessageId(),
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    const historyToSend: ChatMessage[] = messages
      .filter((m) => !m.isError)
      .slice(-MAX_HISTORY_MESSAGES)
      .map(({ id, role, content, createdAt }) => ({
        id,
        role,
        content:
          role === "assistant"
            ? content.slice(0, MAX_HISTORY_ASSISTANT_CHARS)
            : content.slice(0, 2000),
        createdAt,
      }));

    setAnimateStage(true);
    setMessages((prev) => [...prev, userMsg].slice(-MAX_PERSISTED_MESSAGES));
    setTypingMessageId(null);
    setIsLoading(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          history: historyToSend,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok || !data || typeof data.answer !== "string") {
        const errText =
          (data && typeof data.error === "string" && data.error) ||
          `Permintaan gagal diproses (HTTP ${response.status}).`;
        throw new Error(errText);
      }

      const payload = data as AgentResponsePayload;
      const assistantMsg: ChatMessage = {
        id: createMessageId(),
        role: "assistant",
        content: payload.answer,
        createdAt: new Date().toISOString(),
        payload,
      };

      setMessages((prev) => [...prev, assistantMsg].slice(-MAX_PERSISTED_MESSAGES));
      setActiveMessageId(assistantMsg.id);
      setTypingMessageId(assistantMsg.id);
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : "Terjadi gangguan jaringan saat menghubungi server Allstats Desk.";
      const errMsg: ChatMessage = {
        id: createMessageId(),
        role: "assistant",
        content: `Maaf, permintaan tidak dapat diselesaikan: ${errorMessage}`,
        createdAt: new Date().toISOString(),
        isError: true,
      };
      setMessages((prev) => [...prev, errMsg].slice(-MAX_PERSISTED_MESSAGES));
    } finally {
      setIsLoading(false);
    }
  };

  const activeHeroSkillCommand = useMemo(() => {
    const parsed = parseSlashCommand(heroInput);
    return parsed.skill?.command ?? null;
  }, [heroInput]);

  const resizeHeroTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  };

  const handleToggleLandingMode = (command: string) => {
    const { skill, cleanQuery } = parseSlashCommand(heroInput);
    const nextValue =
      skill?.command === command
        ? cleanQuery
        : cleanQuery
          ? `${command} ${cleanQuery}`
          : `${command} `;
    setHeroInput(nextValue);
    requestAnimationFrame(() => {
      const el = heroInputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextValue.length, nextValue.length);
        resizeHeroTextarea(el);
      }
    });
  };

  const handleHeroSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = heroInput.trim();
    if (!trimmed || isLoading) return;
    void handleSendMessage(trimmed);
  };

  const handleSelectMessage = (messageId: string) => {
    setActiveMessageId(messageId);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobilePane("result");
    }
  };

  const handleSelectCitation = (messageId: string) => {
    setActiveMessageId(messageId);
    setActiveResultTab("sources");
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobilePane("result");
    }
  };

  const handleClearChat = () => {
    if (isLoading) return;
    if (messages.length > 0) {
      toast.info("Sesi pencarian baru dimulai");
    }
    setAnimateStage(true);
    setHeroInput("");
    setMessages([]);
    setActiveMessageId(null);
    setTypingMessageId(null);
    setMobilePane("chat");
    try {
      localStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {
      // Ignore storage access errors in restricted browsing modes
    }
  };

  const isLanding = messages.length === 0 && !isLoading;
  const shouldAnimate = animateStage && !prefersReducedMotion;

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Cross-dissolving Header: Transparent Liquid Glass on Landing -> Official Solid BPS Navy in Workspace */}
      <header
        className={`relative z-30 shrink-0 pt-[env(safe-area-inset-top)] transition-colors duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isLanding ? "text-[var(--text-primary)] dark:text-white" : "text-white"
        }`}
      >
        {/* Surface Layer 1: Taka UI Liquid Glass (Landing) */}
        <div
          aria-hidden="true"
          className={`taka-liquid-glass-header pointer-events-none absolute inset-0 transition-opacity duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isLanding ? "opacity-100" : "opacity-0"
          }`}
        />
        {/* Surface Layer 2: Official BPS Navy (Workspace) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-[#002b6a] shadow-sm transition-opacity duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isLanding ? "opacity-0" : "opacity-100"
          }`}
        />

        <div className="relative z-10 mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-2.5 px-3.5 sm:h-[72px] sm:gap-4 sm:px-8 lg:px-12">
          <button
            type="button"
            onClick={handleClearChat}
            disabled={isLoading || isLanding}
            aria-label={isLanding ? "Allstats Desk" : "Kembali ke halaman pencarian utama"}
            className="flex min-h-[44px] min-w-0 items-center gap-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0093dd] disabled:cursor-default sm:gap-3"
          >
            <AnimatePresence mode="wait" initial={false}>
              {isLanding ? (
                <motion.span
                  key="brand-landing"
                  initial={shouldAnimate ? { opacity: 0, y: 4 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: prefersReducedMotion ? 0.01 : 0.16, ease: EMIL_EASE }}
                  className="flex min-w-0 items-center gap-2.5 sm:gap-3"
                >
                  <AllstatsMark aria-hidden="true" className="h-6 w-auto shrink-0 sm:h-8" />
                  <span className="min-w-0 leading-tight">
                    <span className="block truncate text-sm font-semibold tracking-tight text-[var(--text-primary)] dark:text-white">
                      Allstats Desk
                    </span>
                    <span className="hidden truncate text-[13px] text-[var(--text-secondary)] min-[380px]:block dark:text-white/75">
                      Badan Pusat Statistik
                    </span>
                  </span>
                </motion.span>
              ) : (
                <motion.span
                  key="brand-workspace"
                  initial={shouldAnimate ? { opacity: 0, y: 4 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: prefersReducedMotion ? 0.01 : 0.18, ease: EMIL_EASE }}
                  className="flex min-w-0 items-center gap-2.5 sm:gap-3"
                >
                  <img
                    src="/assets/logo-allstats-search.png"
                    alt="AllStats Search"
                    width={336}
                    height={106}
                    fetchPriority="high"
                    className="h-6 w-auto shrink-0 object-contain sm:h-8"
                  />
                  <span className="hidden h-5 w-px bg-white/20 sm:block" aria-hidden="true" />
                  <span className="hidden leading-tight sm:block">
                    <span className="block text-sm font-semibold tracking-tight text-white">
                      Allstats Desk
                    </span>
                    <span className="block text-[13.5px] text-white/75">
                      Badan Pusat Statistik
                    </span>
                  </span>
                </motion.span>
              )}
            </AnimatePresence>
          </button>

          <nav aria-label="Navigasi utama" className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/help"
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-2.5 py-2 text-xs font-semibold transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0093dd] sm:px-3 ${
                isLanding
                  ? "taka-liquid-glass-pill text-[var(--text-primary)] dark:text-white/90"
                  : "text-white/90 hover:bg-white/10 hover:text-white"
              }`}
            >
              <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Panduan</span>
            </Link>
            <div className={isLanding ? "taka-liquid-glass-pill rounded-[10px]" : ""}>
              <ThemeToggle variant={isLanding ? "adaptive" : "navy"} />
            </div>
          </nav>
        </div>

        {/* Mobile View Switcher when conversation is active */}
        <AnimatePresence initial={false}>
          {!isLanding && (
            <motion.div
              key="mobile-switcher"
              initial={shouldAnimate ? { height: 0, opacity: 0 } : false}
              animate={{ height: "auto", opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.28, ease: EMIL_EASE }}
              className="relative z-10 overflow-hidden bg-[var(--bg-surface)] lg:hidden"
            >
              <div className="grid grid-cols-2 border-b border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setMobilePane("chat")}
                  className={`relative flex min-h-[44px] items-center justify-center gap-2 py-3 text-xs font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#003c80] ${
                    mobilePane === "chat"
                      ? "text-[#003c80] dark:text-sky-300"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Percakapan</span>
                  {messages.length > 0 && (
                    <span className="rounded-[6px] bg-[var(--bg-elevated)] px-2 py-0.5 text-[13px] tabular-nums text-[var(--text-primary)]">
                      {messages.length}
                    </span>
                  )}
                  {mobilePane === "chat" && (
                    <motion.span
                      layoutId="mobile-pane-underline"
                      transition={EMIL_SPRING}
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 h-[3px] w-full rounded-full bg-[#003c80] dark:bg-sky-400"
                    />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setMobilePane("result")}
                  className={`relative flex min-h-[44px] items-center justify-center gap-2 py-3 text-xs font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#003c80] ${
                    mobilePane === "result"
                      ? "text-[#003c80] dark:text-sky-300"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Panel Hasil</span>
                  {resultBadgeCount > 0 && (
                    <span className="rounded-[6px] bg-[#003c80] px-2 py-0.5 text-[13px] tabular-nums text-white dark:bg-[#00669e]">
                      {resultBadgeCount}
                    </span>
                  )}
                  {mobilePane === "result" && (
                    <motion.span
                      layoutId="mobile-pane-underline"
                      transition={EMIL_SPRING}
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 h-[3px] w-full rounded-full bg-[#003c80] dark:bg-sky-400"
                    />
                  )}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <AnimatePresence initial={false}>
        {isLanding ? (
          /* State 1: Full-Viewport Centered Canvas flowing cleanly behind Transparent Liquid Glass Header */
          <motion.main
            key="landing"
            initial={shouldAnimate ? { opacity: 0, y: -14, scale: 0.988 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -26, scale: 0.982 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.3, ease: EMIL_EASE }}
            className={`absolute inset-0 z-10 flex flex-col overflow-x-hidden overflow-y-auto bg-[var(--bg-app)] ${
              isLanding ? "" : "pointer-events-none"
            }`}
          >
          <div className="relative z-10 mx-auto my-auto flex w-full max-w-[760px] flex-col px-3.5 pt-[calc(4.75rem+env(safe-area-inset-top))] pb-6 sm:px-6 sm:pt-28 sm:pb-12">
            {/* Editorial Greeting & Bespoke AllStats Search Prism Brand Mark */}
            <div className="mb-5 text-center sm:mb-8">
              <AllstatsMark
                aria-hidden="true"
                className="mx-auto mb-3 h-8 w-auto sm:mb-4 sm:h-10"
              />

              <h1 className="text-balance text-[1.45rem] font-semibold leading-tight tracking-tight text-[var(--text-primary)] sm:text-[2.1rem] sm:leading-[1.2]">
                Mau cari data statistik apa hari ini?
              </h1>

              <p className="mx-auto mt-2 max-w-xl text-pretty text-xs leading-relaxed text-[var(--text-secondary)] sm:mt-2.5 sm:text-sm">
                Tanyakan indikator, wilayah, tabel, grafik, publikasi PDF, atau Berita Resmi
                Statistik BPS.
              </p>
            </div>

            {/* Single Focal Point: Multi-line Composer Card with Rotating 3-Color BPS Aurora Neon Rim */}
            <form onSubmit={handleHeroSubmit} className="w-full">
              <div ref={heroSlashMenu.containerRef} className="relative">
                <div className="allstats-prompt-aurora-shell shadow-[0_8px_28px_rgba(0,43,106,0.08)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.5)]">
                  <div className="allstats-prompt-aurora-glow" aria-hidden="true" />
                  <div className="allstats-prompt-aurora-ring" aria-hidden="true" />
                  <div className="relative z-10 rounded-[23px] bg-[var(--bg-surface)] px-3.5 pt-3 pb-2.5 sm:px-5 sm:pt-4 sm:pb-3.5">
                  <label
                    htmlFor="landing-prompt-input"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Pertanyaan data BPS
                  </label>

                  <textarea
                    id="landing-prompt-input"
                    ref={heroInputRef}
                    rows={2}
                    autoFocus
                    value={heroInput}
                    onChange={(e) => {
                      setHeroInput(e.target.value);
                      resizeHeroTextarea(e.target);
                    }}
                    onKeyDown={(e) => {
                      if (heroSlashMenu.handleSlashKeyDown(e)) return;
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleHeroSubmit();
                      }
                    }}
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={heroSlashMenu.isOpen}
                    aria-controls={heroSlashMenu.isOpen ? "hero-slash-command-menu" : undefined}
                    aria-activedescendant={
                      heroSlashMenu.isOpen
                        ? `hero-slash-command-menu-option-${heroSlashMenu.activeIndex}`
                        : undefined
                    }
                    placeholder="Contoh: inflasi Kalimantan Timur terbaru, atau ketik / untuk perintah..."
                    className="max-h-[160px] min-h-[48px] w-full resize-none bg-transparent py-1 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/80 focus:outline-none sm:max-h-[180px] sm:min-h-[54px] sm:text-base"
                  />

                  {/* Integrated Mode Selector Bar (single horizontal swipe rail on mobile) & Symmetric Send Button */}
                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                    <div
                      role="group"
                      aria-label="Pilih mode pencarian BPS"
                      className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto sm:flex-wrap"
                    >
                      {LANDING_MODE_CHIPS.map((chip) => {
                        const isSelected = activeHeroSkillCommand === chip.command;
                        return (
                          <button
                            key={chip.command}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => handleToggleLandingMode(chip.command)}
                            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:focus-visible:ring-sky-400 ${
                              isSelected
                                ? "bg-[#003c80] text-white dark:bg-[#00669e]"
                                : "bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-slate-200/80 dark:hover:bg-slate-700/70"
                            }`}
                          >
                            <LandingModeIcon
                              command={chip.command}
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isSelected
                                  ? "text-white"
                                  : "text-[#003c80] dark:text-sky-300"
                              }`}
                            />
                            <span>{chip.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="submit"
                      disabled={!heroInput.trim()}
                      aria-label="Kirim pertanyaan"
                      title="Kirim pertanyaan (Enter)"
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#003c80] text-white transition hover:bg-[#002b6a] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] disabled:bg-slate-200 disabled:text-slate-500 dark:bg-[#00669e] dark:hover:bg-[#0077b6] dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                    >
                      <AllstatsSendIcon className="h-5 w-5" />
                    </button>
                  </div>
                  </div>
                </div>

                {heroSlashMenu.isOpen && (
                  <SlashCommandMenu
                    id="hero-slash-command-menu"
                    skills={heroSlashMenu.matchedSkills}
                    activeIndex={heroSlashMenu.activeIndex}
                    onSelect={heroSlashMenu.selectSkill}
                    onHoverIndex={heroSlashMenu.setActiveIndex}
                    placement="bottom"
                  />
                )}
              </div>
            </form>

            {/* Quiet Matte Quick-Prompt Suggestions */}
            <section aria-label="Contoh pertanyaan cepat" className="mt-4 sm:mt-5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-2.5">
                {LANDING_SUGGESTIONS.map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    onClick={() => void handleSendMessage(item.prompt)}
                    className="flex min-h-[52px] flex-col justify-center gap-0.5 rounded-[14px] border border-slate-200/80 bg-[var(--bg-surface)]/80 px-3.5 py-2.5 text-left transition hover:border-[#003c80]/35 hover:bg-[var(--bg-surface)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:border-slate-800 dark:bg-[var(--bg-surface)]/75 dark:hover:border-sky-400/40 dark:hover:bg-[var(--bg-surface)] dark:focus-visible:ring-sky-400 sm:min-h-[60px] sm:px-4 sm:py-3"
                  >
                    <span className="text-xs font-medium leading-snug text-[var(--text-primary)] sm:text-sm">
                      {item.prompt}
                    </span>
                    <span className="text-[13px] text-[var(--text-secondary)] sm:text-xs">
                      {item.label}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>

          {/* Slim Institutional Footer Anchored at Bottom */}
          <footer className="relative z-10 mt-auto border-t border-[var(--border-subtle)] px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-8 sm:py-3.5">
            <div className="mx-auto flex max-w-[1600px] flex-col items-center gap-1.5 text-center text-xs text-[var(--text-secondary)] sm:flex-row sm:justify-between sm:gap-3 sm:text-left">
              <div className="flex items-center gap-2">
                <img
                  src="/assets/logo-bps.png"
                  alt="Logo Badan Pusat Statistik"
                  width={20}
                  height={20}
                  className="h-5 w-5 shrink-0 object-contain"
                />
                <span>Sumber data resmi Badan Pusat Statistik.</span>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-1">
                <Link
                  href="/help"
                  className="inline-flex min-h-[44px] items-center rounded-[10px] px-3 font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
                >
                  Panduan Penggunaan
                </Link>
                <a
                  href="https://www.bps.go.id/id"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center rounded-[10px] px-3 font-semibold text-[#003c80] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:text-sky-300"
                >
                  Portal bps.go.id
                </a>
              </div>
            </div>
          </footer>
          </motion.main>
        ) : (
          /* State 2: Accessible Resizable Split-Pane Workspace with Smooth Entrance Choreography */
          <motion.main
            key="workspace"
            ref={workspaceRef}
            style={{ "--chat-pane-width": `${chatPaneWidth}%` } as React.CSSProperties}
            initial={shouldAnimate ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.28, ease: EMIL_EASE }}
            className={`relative z-20 flex min-h-0 flex-1 flex-col bg-[var(--bg-app)] lg:flex-row ${
              isResizingPane ? "select-none" : ""
            } ${isLanding ? "pointer-events-none" : ""}`}
          >
            <h1 className="sr-only">Ruang Kerja Pencarian dan Analisis Statistik BPS</h1>
            {/* Left Pane (Resizable desktop %): ChatPanel */}
            <motion.div
              initial={shouldAnimate ? { opacity: 0, y: 20 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: prefersReducedMotion ? 0.01 : 0.38,
                delay: shouldAnimate ? 0.05 : 0,
                ease: EMIL_EASE,
              }}
              className={`min-h-0 flex-1 lg:flex lg:w-[var(--chat-pane-width)] lg:min-w-[280px] lg:flex-none ${
                mobilePane === "chat" ? "flex" : "hidden"
              }`}
            >
              <div className="h-full w-full">
                <ChatPanel
                  messages={messages}
                  activeMessageId={activeMessageId}
                  isLoading={isLoading}
                  typingMessageId={typingMessageId}
                  onTypingComplete={(id) =>
                    setTypingMessageId((prev) => (prev === id ? null : prev))
                  }
                  onSendMessage={handleSendMessage}
                  onSelectMessage={handleSelectMessage}
                  onSelectCitation={handleSelectCitation}
                />
              </div>
            </motion.div>

            {/* Desktop Pane Divider & Drag Handle */}
            <motion.div
              initial={shouldAnimate ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              transition={{
                duration: prefersReducedMotion ? 0.01 : 0.26,
                delay: shouldAnimate ? 0.14 : 0,
                ease: EMIL_EASE,
              }}
              role="separator"
              aria-orientation="vertical"
              aria-label="Atur lebar panel chat dan panel hasil"
              aria-valuemin={28}
              aria-valuemax={65}
              aria-valuenow={Math.round(chatPaneWidth)}
              tabIndex={0}
              title="Seret untuk mengatur lebar panel (klik ganda untuk reset 42%)"
              onPointerDown={(event) => {
                event.preventDefault();
                setIsResizingPane(true);
              }}
              onDoubleClick={() => setChatPaneWidth(42)}
              onKeyDown={(event) => {
                const step = event.shiftKey ? 5 : 2;
                if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  setChatPaneWidth((prev) => Math.max(28, prev - step));
                } else if (event.key === "ArrowRight") {
                  event.preventDefault();
                  setChatPaneWidth((prev) => Math.min(65, prev + step));
                } else if (event.key === "Home") {
                  event.preventDefault();
                  setChatPaneWidth(42);
                }
              }}
              className="group relative hidden w-4 shrink-0 cursor-col-resize select-none items-center justify-center bg-[var(--bg-app)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] lg:flex"
            >
              <span
                aria-hidden="true"
                className={`h-full transition-colors ${
                  isResizingPane
                    ? "w-[2px] bg-[#003c80] dark:bg-sky-400"
                    : "w-px bg-slate-200 group-hover:w-[2px] group-hover:bg-[#003c80] dark:bg-slate-700 dark:group-hover:bg-sky-400"
                }`}
              />
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute flex h-10 w-1.5 rounded-full transition-colors ${
                  isResizingPane
                    ? "bg-[#003c80] dark:bg-sky-400"
                    : "bg-slate-300 group-hover:bg-[#003c80] dark:bg-slate-600 dark:group-hover:bg-sky-400"
                }`}
              />
            </motion.div>

            {/* Right Pane (Remaining flex-1 desktop): ResultPanel */}
            <motion.div
              initial={shouldAnimate ? { opacity: 0, y: 16 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: prefersReducedMotion ? 0.01 : 0.42,
                delay: shouldAnimate ? 0.1 : 0,
                ease: EMIL_EASE,
              }}
              className={`min-h-0 flex-1 lg:flex lg:min-w-0 lg:flex-1 ${
                mobilePane === "result" ? "flex" : "hidden"
              }`}
            >
              <div className="h-full w-full">
                <ResultPanel
                  payload={activePayload}
                  isLoading={isLoading}
                  activeTab={activeResultTab}
                  onTabChange={setActiveResultTab}
                />
              </div>
            </motion.div>
          </motion.main>
        )}
      </AnimatePresence>
    </div>
  );
}
