"use client";

import { useEffect, useMemo, useState } from "react";
import {
  MessageSquare,
  PanelLeftClose,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { ChatThreadRecord } from "@/lib/chat/history-db";
import { BTN_PRIMARY, FOCUS, INPUT } from "@/lib/ui/styles";

interface ChatHistorySidebarProps {
  threads: ChatThreadRecord[];
  activeThreadId: string | null;
  isDesktopHidden: boolean;
  isMobileOpen: boolean;
  isLoading?: boolean;
  onCloseMobile: () => void;
  onHideDesktopSidebar?: () => void;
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
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onTogglePinThread,
}: ChatHistorySidebarProps) {
  const [searchQuery, setSearchQuery] = useState("");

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
      return hay.includes(q);
    });
  }, [threads, searchQuery]);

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
      {/* Top action bar */}
      <div
        className={`flex min-h-[56px] items-center justify-between gap-2 border-b border-slate-200/80 py-2 pr-3 dark:border-slate-800 ${
          mode === "mobile" ? "pl-16" : "pl-4"
        }`}
      >
        <span className="truncate text-xs font-semibold tracking-tight text-[var(--text-primary)]">
          Riwayat Pencarian
        </span>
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
      </div>

      {/* Primary New Chat action + conditional search */}
      <div className="space-y-2.5 p-3">
        <button
          type="button"
          disabled={isLoading}
          onClick={() => {
            onNewChat();
            if (mode === "mobile") onCloseMobile();
          }}
          className={`${BTN_PRIMARY} w-full`}
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Chat Baru</span>
        </button>

        {threads.length > 5 && (
          <div className="relative">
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
                                : "pr-11 group-hover:pr-20 focus-within:pr-20"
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
      {/* Desktop permanent left sidebar: smoothly collapses width & slides inner body without moving the toggle button */}
      <aside
        aria-label="Sidebar riwayat percakapan"
        aria-hidden={isDesktopHidden}
        className={`hidden h-full shrink-0 overflow-hidden transition-[width,opacity,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:flex lg:flex-col ${
          isDesktopHidden
            ? "pointer-events-none w-0 border-r-0 opacity-0"
            : "w-[256px] border-r border-slate-200/80 opacity-100 dark:border-slate-800"
        }`}
      >
        <div
          className={`h-full w-[256px] shrink-0 transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            isDesktopHidden
              ? "-translate-x-4 opacity-0"
              : "translate-x-0 opacity-100"
          }`}
        >
          {renderSidebarBody("desktop")}
        </div>
      </aside>

      {/* Mobile / Tablet slide-over drawer anchored below header (same toggle position as desktop) */}
      <div
        className={`absolute inset-0 z-40 flex transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:hidden ${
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
          className="absolute inset-0 bg-slate-950/45 backdrop-blur-[1px]"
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
