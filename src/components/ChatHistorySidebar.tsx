"use client";

import { useEffect, useMemo, useState } from "react";
import Link, { useLinkStatus } from "next/link";
import {
  HelpCircle,
  MessageSquare,
  Network,
  PanelLeft,
  PanelLeftClose,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { AllstatsMark } from "@/components/AllstatsBrandIcons";
import { searchThreadIds, type ChatThreadRecord } from "@/lib/chat/history-db";
import { FOCUS, INPUT } from "@/lib/ui/styles";

function OntologyLinkContent({ iconOnly = false }: { iconOnly?: boolean }) {
  const { pending } = useLinkStatus();
  return (
    <>
      <Network
        className={`${iconOnly ? "h-4 w-4" : "h-3.5 w-3.5"} shrink-0 transition-opacity duration-200 ${
          pending ? "opacity-65 motion-safe:animate-pulse" : ""
        }`}
        aria-hidden="true"
      />
      {!iconOnly && <span>Knowledge Graph</span>}
    </>
  );
}

interface ChatHistorySidebarProps {
  threads: ChatThreadRecord[];
  activeThreadId: string | null;
  isDesktopHidden: boolean;
  isMobileOpen: boolean;
  isLoading?: boolean;
  onCloseMobile: () => void;
  onHideDesktopSidebar?: () => void;
  onShowDesktopSidebar?: () => void;
  onNewChat: () => void;
  onSelectThread: (threadId: string) => void;
  onDeleteThread: (threadId: string) => void;
  onTogglePinThread?: (threadId: string) => void;
}

type ThreadGroupKey = "pinned" | "today" | "week" | "older";

const GROUP_LABELS: Record<ThreadGroupKey, string> = {
  pinned: "Disematkan",
  today: "Hari ini",
  week: "7 hari terakhir",
  older: "Lebih lama",
};

function getThreadGroup(updatedAt: number, now: number): ThreadGroupKey {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  if (updatedAt >= startOfToday.getTime()) return "today";
  const sevenDaysAgo = startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000;
  if (updatedAt >= sevenDaysAgo) return "week";
  return "older";
}

function formatCompactTime(updatedAt: number, now: number): string {
  const date = new Date(updatedAt);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  if (updatedAt >= startOfToday.getTime()) {
    return date.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
  });
}

export function ChatHistorySidebar({
  threads,
  activeThreadId,
  isDesktopHidden,
  isMobileOpen,
  isLoading = false,
  onCloseMobile,
  onHideDesktopSidebar,
  onShowDesktopSidebar,
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onTogglePinThread,
}: ChatHistorySidebarProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [contentMatchIds, setContentMatchIds] = useState<Set<string> | null>(null);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setContentMatchIds(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchThreadIds(q).then((ids) => {
        if (!cancelled) {
          setContentMatchIds(new Set(ids));
        }
      });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, threads]);

  useEffect(() => {
    if (!isMobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseMobile();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMobileOpen, onCloseMobile]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => {
      const hay = `${t.title} ${t.lastDomainLabel ?? ""}`.toLowerCase();
      return hay.includes(q) || (contentMatchIds?.has(t.id) ?? false);
    });
  }, [threads, searchQuery, contentMatchIds]);

  const groupedThreads = useMemo(() => {
    const now = Date.now();
    const groups: Record<ThreadGroupKey, ChatThreadRecord[]> = {
      pinned: [],
      today: [],
      week: [],
      older: [],
    };
    for (const thread of filteredThreads) {
      if (thread.isPinned) {
        groups.pinned.push(thread);
      } else {
        groups[getThreadGroup(thread.updatedAt, now)].push(thread);
      }
    }
    return { now, groups };
  }, [filteredThreads]);

  const renderSidebarBody = (mode: "desktop" | "mobile") => (
    <div className="flex h-full min-h-0 w-full flex-col bg-[var(--bg-surface)] text-[var(--text-primary)]">
      {/* Top bar: Logo Allstats Desk + collapse/close toggle */}
      <div className="flex min-h-[56px] items-center justify-between gap-2 py-2 pr-2.5 pl-3">
        <div className="flex min-h-[44px] min-w-0 items-center gap-2.5 px-1.5">
          <AllstatsMark aria-hidden="true" className="h-6 w-auto shrink-0" />
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            Allstats Desk
          </span>
        </div>
        {mode === "desktop" && onHideDesktopSidebar && (
          <button
            type="button"
            onClick={onHideDesktopSidebar}
            aria-label="Sembunyikan sidebar riwayat"
            title="Sembunyikan sidebar riwayat"
            className={`inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] ${FOCUS}`}
          >
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        {mode === "mobile" && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Tutup sidebar riwayat"
            title="Tutup sidebar riwayat"
            className={`inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] ${FOCUS}`}
          >
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Primary New Chat + minimal sidebar navigation + conditional search */}
      <div className="flex flex-col items-start gap-1 px-2.5 pt-2.5 pb-2">
        <button
          type="button"
          disabled={isLoading}
          onClick={() => {
            onNewChat();
            if (mode === "mobile") onCloseMobile();
          }}
          className={`inline-flex min-h-[34px] cursor-pointer items-center justify-start gap-2 rounded-[8px] bg-[#003c80] px-2.5 py-1 text-xs font-medium text-white transition hover:bg-[#002b6a] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none dark:bg-[#00669e] dark:hover:bg-[#0077b6] ${FOCUS}`}
        >
          <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Chat Baru</span>
        </button>

        <div className="flex w-full flex-col gap-0.5">
          <Link
            href="/ontology"
            prefetch={true}
            transitionTypes={["to-ontology"]}
            onMouseEnter={() => {
              void import("@/components/OntologyGraph3D").catch(() => {});
            }}
            onFocus={() => {
              void import("@/components/OntologyGraph3D").catch(() => {});
            }}
            onTouchStart={() => {
              void import("@/components/OntologyGraph3D").catch(() => {});
            }}
            onClick={() => {
              if (mode === "mobile") onCloseMobile();
            }}
            className={`flex min-h-[34px] w-full items-center gap-2 rounded-[8px] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${FOCUS}`}
          >
            <OntologyLinkContent />
          </Link>
          <Link
            href="/help"
            onClick={() => {
              if (mode === "mobile") onCloseMobile();
            }}
            className={`flex min-h-[34px] w-full items-center gap-2 rounded-[8px] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${FOCUS}`}
          >
            <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Panduan</span>
          </Link>
        </div>

        {threads.length > 5 && (
          <div className="relative w-full">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari riwayat..."
              aria-label="Cari riwayat percakapan"
              className={`${INPUT} min-h-[44px] py-2 pr-9 pl-9 text-xs`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Hapus kata kunci riwayat"
                className="absolute top-1/2 right-0.5 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Thread list */}
      <nav
        aria-label="Daftar riwayat percakapan"
        className="flex-1 space-y-4 overflow-y-auto px-2.5 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {filteredThreads.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <MessageSquare
              className="mx-auto mb-2.5 h-6 w-6 text-[var(--text-secondary)] opacity-55"
              aria-hidden="true"
            />
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {threads.length === 0
                ? "Belum ada riwayat percakapan."
                : "Tidak ada sesi yang cocok."}
            </p>
          </div>
        ) : (
          (["pinned", "today", "week", "older"] as ThreadGroupKey[]).map((groupKey) => {
            const items = groupedThreads.groups[groupKey];
            if (items.length === 0) return null;
            return (
              <div key={groupKey} className="space-y-1">
                <p className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                  {GROUP_LABELS[groupKey]}
                </p>
                <ul className="space-y-1">
                  {items.map((thread) => {
                    const isActive = thread.id === activeThreadId;
                    const metaParts: string[] = [];
                    if (thread.lastDomainLabel) {
                      metaParts.push(thread.lastDomainLabel);
                    }
                    if (thread.resultCount > 0) {
                      metaParts.push(`${thread.resultCount} hasil`);
                    }
                    metaParts.push(formatCompactTime(thread.updatedAt, groupedThreads.now));

                    return (
                      <li key={thread.id} className="group relative flex items-center">
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={() => {
                            onSelectThread(thread.id);
                            if (mode === "mobile") onCloseMobile();
                          }}
                          aria-current={isActive ? "page" : undefined}
                          className={`flex min-h-[44px] w-full min-w-0 cursor-pointer flex-col justify-center rounded-[10px] py-2 pl-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS} ${
                            onTogglePinThread
                              ? thread.isPinned
                                ? "pr-20"
                                : "pr-20 lg:pr-11 lg:group-hover:pr-20 lg:focus-within:pr-20"
                              : "pr-11"
                          } ${
                            isActive
                              ? "bg-[#003c80]/10 text-[#003c80] dark:bg-sky-400/15 dark:text-sky-200"
                              : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                          }`}
                        >
                          <span className="truncate text-xs font-medium leading-snug">
                            {thread.title}
                          </span>
                          <span className="mt-0.5 truncate text-[11px] tabular-nums text-[var(--text-secondary)]">
                            {metaParts.join(" · ")}
                          </span>
                        </button>
                        {onTogglePinThread && (
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePinThread(thread.id);
                            }}
                            aria-label={
                              thread.isPinned
                                ? `Lepas sematan ${thread.title}`
                                : `Sematkan percakapan ${thread.title}`
                            }
                            aria-pressed={Boolean(thread.isPinned)}
                            title={thread.isPinned ? "Lepas sematan" : "Sematkan percakapan"}
                            className={`absolute right-10 inline-flex h-11 w-9 cursor-pointer items-center justify-center rounded-[8px] transition focus-visible:opacity-100 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS} ${
                              thread.isPinned
                                ? "text-[#003c80] opacity-85 hover:bg-[#003c80]/10 dark:text-sky-300 dark:hover:bg-sky-400/15"
                                : "text-[var(--text-secondary)] opacity-75 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] lg:opacity-0 lg:group-hover:opacity-100"
                            }`}
                          >
                            {thread.isPinned ? (
                              <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteThread(thread.id);
                          }}
                          aria-label={`Hapus percakapan ${thread.title}`}
                          title="Hapus percakapan"
                          className={`absolute right-0.5 inline-flex h-11 w-9 cursor-pointer items-center justify-center rounded-[8px] text-[var(--text-secondary)] opacity-75 transition hover:bg-red-50 hover:text-red-700 focus-visible:opacity-100 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-red-950/50 dark:hover:text-red-300 lg:opacity-0 lg:group-hover:opacity-100 ${FOCUS}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })
        )}
      </nav>
    </div>
  );

  return (
    <>
      {/* Desktop permanent left sidebar: expands to 256px or collapses into slim 56px vertical icon rail */}
      <aside
        aria-label="Sidebar riwayat percakapan"
        className={`hidden h-full shrink-0 overflow-hidden border-r border-neutral-200/80 bg-[var(--bg-surface)] transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none dark:border-neutral-700/75 lg:flex lg:flex-col ${
          isDesktopHidden ? "w-[56px]" : "w-[256px]"
        }`}
      >
        {isDesktopHidden ? (
          <div className="flex h-full w-[56px] flex-col items-center gap-1 py-2.5 text-[var(--text-primary)]">
            {onShowDesktopSidebar && (
              <button
                type="button"
                onClick={onShowDesktopSidebar}
                aria-label="Tampilkan sidebar riwayat"
                title="Tampilkan sidebar riwayat"
                className={`inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${FOCUS}`}
              >
                <PanelLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <div
              title="Allstats Desk"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center"
            >
              <AllstatsMark aria-hidden="true" className="h-6 w-auto" />
            </div>

            <div aria-hidden="true" className="my-0.5 h-px w-6 bg-[var(--border-subtle)]" />

            <Link
              href="/ontology"
              prefetch={true}
              transitionTypes={["to-ontology"]}
              onMouseEnter={() => {
                void import("@/components/OntologyGraph3D").catch(() => {});
              }}
              onFocus={() => {
                void import("@/components/OntologyGraph3D").catch(() => {});
              }}
              onTouchStart={() => {
                void import("@/components/OntologyGraph3D").catch(() => {});
              }}
              aria-label="Knowledge Graph"
              title="Knowledge Graph"
              className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${FOCUS}`}
            >
              <OntologyLinkContent iconOnly />
            </Link>

            <Link
              href="/help"
              aria-label="Panduan"
              title="Panduan"
              className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${FOCUS}`}
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="h-full w-[256px] shrink-0">
            {renderSidebarBody("desktop")}
          </div>
        )}
      </aside>

      {/* Mobile / Tablet full-height slide-over drawer */}
      <div
        className={`fixed inset-0 z-50 flex transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:hidden ${
          isMobileOpen
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0"
        }`}
        role="dialog"
        aria-modal={isMobileOpen}
        aria-hidden={!isMobileOpen}
        aria-label="Riwayat percakapan"
      >
        <div
          aria-hidden="true"
          onClick={onCloseMobile}
          className="absolute inset-0 bg-neutral-950/45 backdrop-blur-[1px]"
        />
        <aside
          className={`relative z-10 flex h-full w-[min(86vw,300px)] flex-col shadow-xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            isMobileOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {renderSidebarBody("mobile")}
        </aside>
      </div>
    </>
  );
}
