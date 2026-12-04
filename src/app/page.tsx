"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { toast } from "sonner";
import { BarChart2, HelpCircle, MessageSquare, Search } from "lucide-react";
import type { AgentResponsePayload, ChatMessage } from "@/lib/bps/types";
import { EMIL_SPRING } from "@/lib/motion";
import { ChatPanel, SlashCommandMenu, useSlashAutocomplete } from "@/components/ChatPanel";
import { LandingPreviewShowcase } from "@/components/LandingPreviewShowcase";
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

const FEATURED_TOPIC = {
  category: "Harga & Indeks Konsumen",
  prompt: "Cari inflasi bulanan kabupaten/kota menurut kelompok komoditas",
  note: "Lihat angka bulanan, bandingkan per komoditas, atau unduh tabel siap olah ke Excel/CSV.",
};

const QUICK_TOPICS: Array<{
  category: string;
  prompt: string;
}> = [
  {
    category: "Sosial & Kemiskinan",
    prompt: "Persentase penduduk miskin Indonesia terbaru",
  },
  {
    category: "Ketenagakerjaan Wilayah",
    prompt: "Tingkat pengangguran Kalimantan Timur",
  },
  {
    category: "Perdagangan Luar Negeri",
    prompt: "Publikasi ekspor impor BPS 2026",
  },
];

export default function HomePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [hasHydratedStorage, setHasHydratedStorage] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [heroInput, setHeroInput] = useState("");
  const heroInputRef = useRef<HTMLInputElement>(null);
  const heroSlashMenu = useSlashAutocomplete(heroInput, setHeroInput, heroInputRef);
  const [mobilePane, setMobilePane] = useState<"chat" | "result">("chat");
  const [activeResultTab, setActiveResultTab] = useState<ResultTab>("tables");
  const [chatPaneWidth, setChatPaneWidth] = useState<number>(42);
  const [isResizingPane, setIsResizingPane] = useState(false);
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

    setMessages((prev) => [...prev, userMsg].slice(-MAX_PERSISTED_MESSAGES));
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

  const handleHeroSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = heroInput.trim();
    if (!trimmed || isLoading) return;
    setHeroInput("");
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
    setMessages([]);
    setActiveMessageId(null);
    setMobilePane("chat");
    try {
      localStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {
      // Ignore storage access errors in restricted browsing modes
    }
  };

  const isLanding = messages.length === 0 && !isLoading;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Authentic bps.go.id Dark Navy Header */}
      <header className="shrink-0 bg-[#002b6a] text-white">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-4 px-5 sm:h-[72px] sm:px-8 lg:px-12">
          <button
            type="button"
            onClick={handleClearChat}
            disabled={isLoading || isLanding}
            aria-label={isLanding ? "Allstats Desk" : "Kembali ke halaman pencarian utama"}
            className="flex min-h-[44px] items-center gap-3.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0093dd] disabled:cursor-default"
          >
            <img
              src="/assets/logo-allstats-search.png"
              alt="AllStats Search"
              width={336}
              height={106}
              className="h-7 w-auto shrink-0 object-contain sm:h-8"
            />
            <span className="hidden h-5 w-px bg-white/20 sm:block" aria-hidden="true" />
            <div className="hidden leading-tight sm:block">
              <span className="block text-sm font-semibold tracking-tight text-white">
                Allstats Desk
              </span>
              <span className="block text-[13.5px] text-white/75">
                Badan Pusat Statistik
              </span>
            </div>
          </button>

          <nav aria-label="Navigasi utama" className="flex items-center gap-2">
            <Link
              href="/help"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-3 py-2 text-xs font-semibold text-white/90 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0093dd]"
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              <span>Panduan</span>
            </Link>
            <ThemeToggle />
          </nav>
        </div>

        {/* Mobile View Switcher when conversation is active */}
        {!isLanding && (
          <div className="grid grid-cols-2 bg-[var(--bg-surface)] lg:hidden">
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
        )}
      </header>

      {isLanding ? (
        /* State 1: Authentic bps.go.id Hero Scenery & Spacious Discovery */
        <main className="flex-1 overflow-y-auto">
          <section className="bps-hero-backdrop relative z-20 px-5 py-14 sm:px-8 sm:py-20 lg:py-24">
            <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
              <img
                src="/assets/bg-scenery.png"
                alt=""
                width={1920}
                height={751}
                fetchPriority="high"
                className="h-full w-full object-cover object-right-top opacity-75"
              />
              <div className="absolute inset-0 bg-[#002b6a]/55" />
            </div>

            <div className="relative z-10 mx-auto max-w-3xl text-center">
              <h1 className="text-balance text-2xl font-bold leading-snug tracking-tight text-white sm:text-3xl lg:text-[2.32rem] lg:leading-[1.25]">
                Cari Data, Tabel, dan Publikasi Resmi BPS
              </h1>

              <p className="mx-auto mt-4 max-w-xl text-pretty text-sm leading-relaxed text-white/90 sm:text-base">
                Tulis indikator, nama daerah, atau topik statistik yang Anda butuhkan. Dapatkan
                angka resmi beserta tabel, grafik, dan rujukan siap unduh.
              </p>

              {/* Concentric Apple-style Pill Search Box (20px outer - 8px padding = 12px inner button) */}
              <form onSubmit={handleHeroSubmit} className="mx-auto mt-8 max-w-2xl sm:mt-10">
                <div ref={heroSlashMenu.containerRef} className="relative">
                  <div className="flex items-center gap-3 rounded-[20px] bg-white p-2.5 ps-5 shadow-[0_10px_28px_rgba(0,18,51,0.22)] focus-within:ring-4 focus-within:ring-[#0093dd]/60 sm:ps-6">
                    <Search
                      className="h-5 w-5 shrink-0 text-[#003c80]"
                      aria-hidden="true"
                    />
                    <input
                      ref={heroInputRef}
                      type="text"
                      autoFocus
                      value={heroInput}
                      onChange={(e) => setHeroInput(e.target.value)}
                      onKeyDown={(e) => {
                        heroSlashMenu.handleSlashKeyDown(e);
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
                      placeholder="Contoh: inflasi Kalimantan Timur atau ketik / untuk perintah..."
                      aria-label="Cari data statistik BPS"
                      className="min-h-[44px] min-w-0 flex-1 bg-transparent py-2 text-sm text-[#111111] placeholder:text-slate-600 focus:outline-none sm:text-base"
                    />
                    <button
                      type="submit"
                      disabled={!heroInput.trim()}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#003c80] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#002b6a] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] focus-visible:ring-offset-2 disabled:bg-slate-200 disabled:text-slate-700"
                    >
                      Cari Data
                    </button>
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
            </div>
          </section>

          {/* Editorial Discovery Section with clear hierarchy & bps.go.id card styling */}
          <section className="mx-auto max-w-5xl px-5 py-12 sm:px-8 sm:py-16">
            <div className="mb-7">
              <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                Contoh Penelusuran Populer
              </h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                Pilih topik untuk langsung menampilkan tabel data, grafik tren, dan sitasi resmi BPS.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
              {/* Primary Highlight Query */}
              <button
                type="button"
                onClick={() => void handleSendMessage(FEATURED_TOPIC.prompt)}
                className="flex min-h-[44px] flex-col justify-between rounded-[16px] bg-[var(--bg-surface)] p-6 text-left shadow-[var(--surface-shadow)] transition hover:bg-[var(--bg-elevated)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] sm:p-7 lg:col-span-5"
              >
                <p className="text-base font-semibold leading-snug text-[var(--text-primary)]">
                  {FEATURED_TOPIC.prompt}
                </p>
                <div className="mt-6 space-y-2">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#e27303]" aria-hidden="true" />
                    {FEATURED_TOPIC.category}
                  </p>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {FEATURED_TOPIC.note}
                  </p>
                </div>
              </button>

              {/* Secondary Topics Directory List */}
              <div className="flex flex-col gap-3 sm:gap-3.5 lg:col-span-7">
                {QUICK_TOPICS.map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    onClick={() => void handleSendMessage(item.prompt)}
                    className="flex min-h-[64px] w-full flex-col justify-center gap-1 rounded-[16px] bg-[var(--bg-surface)] px-6 py-4 text-left shadow-[var(--surface-shadow)] transition hover:bg-[var(--bg-elevated)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:focus-visible:ring-sky-400"
                  >
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {item.prompt}
                    </span>
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      {item.category}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <LandingPreviewShowcase
              onRunSampleQuery={(q) => void handleSendMessage(q)}
            />

            <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-6 text-xs text-[var(--text-secondary)] sm:mt-14">
              <div className="flex items-center gap-2.5">
                <img
                  src="/assets/logo-bps.png"
                  alt="Logo Badan Pusat Statistik"
                  width={24}
                  height={24}
                  className="h-6 w-6 shrink-0 object-contain"
                />
                <span>Terintegrasi dengan layanan resmi Badan Pusat Statistik.</span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <a
                  href="https://www.bps.go.id/id"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center rounded-md px-2.5 font-semibold text-[#003c80] underline decoration-[#003c80]/40 underline-offset-4 hover:bg-[var(--bg-elevated)] dark:text-sky-300"
                >
                  Portal bps.go.id
                </a>
              </div>
            </footer>
          </section>
        </main>
      ) : (
        /* State 2: Accessible Resizable Split-Pane Workspace */
        <main
          ref={workspaceRef}
          style={{ "--chat-pane-width": `${chatPaneWidth}%` } as React.CSSProperties}
          className={`flex min-h-0 flex-1 flex-col lg:flex-row ${
            isResizingPane ? "select-none" : ""
          }`}
        >
          <h1 className="sr-only">Ruang Kerja Pencarian dan Analisis Statistik BPS</h1>
          {/* Left Pane (Resizable desktop %): ChatPanel */}
          <div
            className={`min-h-0 flex-1 lg:flex lg:w-[var(--chat-pane-width)] lg:min-w-[280px] lg:flex-none ${
              mobilePane === "chat" ? "flex" : "hidden"
            }`}
          >
            <div className="h-full w-full">
              <ChatPanel
                messages={messages}
                activeMessageId={activeMessageId}
                isLoading={isLoading}
                onSendMessage={handleSendMessage}
                onSelectMessage={handleSelectMessage}
                onSelectCitation={handleSelectCitation}
              />
            </div>
          </div>

          {/* Desktop Pane Divider & Drag Handle */}
          <div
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
          </div>

          {/* Right Pane (Remaining flex-1 desktop): ResultPanel */}
          <div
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
          </div>
        </main>
      )}
    </div>
  );
}
