"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Command,
  HelpCircle,
  MessageSquare,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Pin,
  Plus,
  Search,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import { SLASH_SKILLS } from "@/lib/agent/slash-skills";
import type { ChatThreadRecord } from "@/lib/chat/history-db";
import type { BpsConceptNode } from "@/lib/bps/ontology/types";

const ACTIVE_THREAD_SESSION_KEY = "allstats-active-thread-id";
import {
  dispatchWorkspacePaletteAction,
  filterCommandPaletteItems,
  OPEN_COMMAND_PALETTE_EVENT,
  PENDING_COMMAND_DRAFT_KEY,
} from "@/lib/ui/command-palette-events";
import { FLOATING, FOCUS, KBD_HINT } from "@/lib/ui/styles";

type PaletteGroup = "Aksi" | "Perintah" | "Riwayat" | "Knowledge Graph";

interface PaletteEntry {
  id: string;
  group: PaletteGroup;
  label: string;
  subtitle?: string;
  keywords?: string;
  shortcut?: string;
  pinned?: boolean;
  icon:
    | "new"
    | "theme"
    | "ontology"
    | "classification"
    | "help"
    | "sidebar"
    | "panel"
    | "slash"
    | "thread"
    | "concept";
  run: () => void;
}

function readCurrentThemeIsDark(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("dark");
}

function applyTheme(nextDark: boolean): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (nextDark) {
    root.classList.add("dark");
    root.setAttribute("data-theme", "dark");
  } else {
    root.classList.remove("dark");
    root.setAttribute("data-theme", "light");
  }
  try {
    localStorage.setItem("bps-theme", nextDark ? "dark" : "light");
  } catch {
    // Ignore storage quota restrictions
  }
}

export function CommandPalette() {
  const router = useRouter();
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [threads, setThreads] = useState<ChatThreadRecord[]>([]);
  const [contentMatchIds, setContentMatchIds] = useState<Set<string> | null>(null);
  const [concepts, setConcepts] = useState<readonly BpsConceptNode[]>([]);
  const [isDark, setIsDark] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const loadPaletteContext = useCallback(async () => {
    setIsDark(readCurrentThemeIsDark());
    const [loadedThreads, ontologyMod] = await Promise.all([
      import("@/lib/chat/history-db")
        .then((m) => m.listThreads())
        .catch(() => [] as ChatThreadRecord[]),
      concepts.length > 0
        ? Promise.resolve(null)
        : import("@/lib/bps/ontology").catch(() => null),
    ]);
    setThreads(loadedThreads);
    if (ontologyMod?.BPS_ONTOLOGY_CONCEPTS) {
      setConcepts(ontologyMod.BPS_ONTOLOGY_CONCEPTS);
    }
  }, [concepts.length]);

  const openPalette = useCallback(() => {
    setIsOpen(true);
    setQuery("");
    setActiveIndex(0);
    void loadPaletteContext();
  }, [loadPaletteContext]);

  const closePalette = useCallback(() => {
    setIsOpen(false);
    setQuery("");
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen((prev) => {
          if (prev) {
            setQuery("");
            return false;
          }
          setQuery("");
          setActiveIndex(0);
          void loadPaletteContext();
          return true;
        });
        return;
      }
      if (e.key === "Escape" && isOpen) {
        e.preventDefault();
        e.stopPropagation();
        closePalette();
      }
    };

    const handleCustomOpen = () => {
      openPalette();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, handleCustomOpen);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, handleCustomOpen);
    };
  }, [closePalette, isOpen, loadPaletteContext, openPalette]);

  useEffect(() => {
    if (!isOpen) return;
    const id = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [isOpen]);

  const navigateWithCommand = useCallback(
    (command: string) => {
      if (pathname === "/") {
        dispatchWorkspacePaletteAction({ type: "apply-command", command });
        return;
      }
      try {
        sessionStorage.setItem(PENDING_COMMAND_DRAFT_KEY, `${command} `);
      } catch {
        // Ignore session storage restrictions
      }
      router.push("/");
    },
    [pathname, router],
  );

  const allEntries = useMemo<PaletteEntry[]>(() => {
    const isHome = pathname === "/";
    const actions: PaletteEntry[] = [
      {
        id: "action-new-chat",
        group: "Aksi",
        label: "Pencarian Baru",
        subtitle: "Mulai sesi pencarian data statistik baru",
        keywords: "new chat reset bersihkan mulai",
        icon: "new",
        run: () => {
          if (isHome) {
            dispatchWorkspacePaletteAction({ type: "new-chat" });
          } else {
            try {
              sessionStorage.removeItem(ACTIVE_THREAD_SESSION_KEY);
            } catch {
              // Ignore
            }
            router.push("/");
          }
        },
      },
      {
        id: "action-toggle-theme",
        group: "Aksi",
        label: isDark ? "Ganti ke Mode Terang" : "Ganti ke Mode Gelap",
        subtitle: "Ubah tema tampilan antarmuka",
        keywords: "theme dark light gelap terang",
        icon: "theme",
        run: () => {
          applyTheme(!isDark);
          setIsDark(!isDark);
        },
      },
      ...(isHome
        ? [
            {
              id: "action-toggle-sidebar",
              group: "Aksi" as const,
              label: "Buka / Tutup Sidebar Riwayat",
              subtitle: "Tampilkan atau sembunyikan panel riwayat di kiri",
              keywords: "sidebar riwayat history kiri",
              shortcut: "Ctrl+Shift+S",
              icon: "sidebar" as const,
              run: () => dispatchWorkspacePaletteAction({ type: "toggle-sidebar" }),
            },
            {
              id: "action-toggle-result",
              group: "Aksi" as const,
              label: "Buka / Tutup Panel Hasil",
              subtitle: "Tampilkan atau sembunyikan panel tabel dan grafik di kanan",
              keywords: "panel hasil tabel grafik kanan",
              shortcut: "Ctrl+.",
              icon: "panel" as const,
              run: () => dispatchWorkspacePaletteAction({ type: "toggle-result-panel" }),
            },
          ]
        : []),
      {
        id: "action-ontology",
        group: "Aksi",
        label: "Buka Knowledge Graph Statistik BPS",
        subtitle: "Jelajahi graf semantik dan definisi indikator",
        keywords: "knowledge graph ontologi graf sdsn definisi indikator",
        icon: "ontology",
        run: () => router.push("/ontology"),
      },
      {
        id: "action-kbli",
        group: "Aksi",
        label: "Buka Klasifikasi KBLI 2025",
        subtitle: "Telusuri 22 kategori lapangan usaha A-V",
        keywords: "kbli 2025 lapangan usaha sektor ekonomi",
        icon: "classification",
        run: () => router.push("/ontology?tab=kbli"),
      },
      {
        id: "action-kbji",
        group: "Aksi",
        label: "Buka Klasifikasi KBJI 2026",
        subtitle: "Telusuri kelompok jabatan dan pekerjaan 6-digit",
        keywords: "kbji 2026 jabatan pekerjaan profesi",
        icon: "classification",
        run: () => router.push("/ontology?tab=kbji"),
      },
      {
        id: "action-help",
        group: "Aksi",
        label: "Buka Panduan Singkat",
        subtitle: "Contoh pertanyaan, perintah cepat, dan cara sitasi",
        keywords: "help bantuan panduan dokumentasi",
        icon: "help",
        run: () => router.push("/help"),
      },
    ];

    const slashEntries: PaletteEntry[] = SLASH_SKILLS.map((skill) => ({
      id: `slash-${skill.command}`,
      group: "Perintah",
      label: `${skill.command} (${skill.label})`,
      subtitle: skill.description,
      keywords: `${skill.command} ${skill.aliases.join(" ")} ${skill.label}`,
      icon: "slash",
      run: () => navigateWithCommand(skill.command),
    }));

    const threadEntries: PaletteEntry[] = threads.map((thread) => ({
      id: `thread-${thread.id}`,
      group: "Riwayat",
      label: thread.title,
      subtitle: [
        thread.lastDomainLabel,
        thread.resultCount > 0 ? `${thread.resultCount} hasil` : undefined,
      ]
        .filter(Boolean)
        .join(" · "),
      keywords: `${thread.title} ${thread.lastDomainLabel ?? ""}`,
      pinned: Boolean(thread.isPinned),
      icon: "thread",
      run: () => {
        if (isHome) {
          dispatchWorkspacePaletteAction({ type: "select-thread", threadId: thread.id });
        } else {
          try {
            sessionStorage.setItem(ACTIVE_THREAD_SESSION_KEY, thread.id);
          } catch {
            // Ignore
          }
          router.push("/");
        }
      },
    }));

    const conceptEntries: PaletteEntry[] = concepts.map((concept) => ({
      id: `concept-${concept.id}`,
      group: "Knowledge Graph",
      label: concept.prefLabel,
      subtitle: concept.plainDefinition,
      keywords: [
        concept.id,
        ...concept.acronyms,
        ...concept.altLabels,
        ...concept.laymanTerms,
        concept.domain,
      ].join(" "),
      icon: "concept",
      run: () => router.push(`/ontology?concept=${encodeURIComponent(concept.id)}`),
    }));

    return [...actions, ...slashEntries, ...threadEntries, ...conceptEntries];
  }, [concepts, isDark, navigateWithCommand, pathname, router, threads]);

  const visibleEntries = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      // At rest, surface Actions, top 4 recent/pinned threads, and slash commands concisely
      const actionItems = allEntries.filter((e) => e.group === "Aksi");
      const threadItems = allEntries.filter((e) => e.group === "Riwayat").slice(0, 4);
      const slashItems = allEntries.filter((e) => e.group === "Perintah").slice(0, 4);
      return [...actionItems, ...threadItems, ...slashItems];
    }

    const matchedIds = contentMatchIds;
    const baseFiltered = filterCommandPaletteItems(allEntries, trimmed);
    if (!matchedIds || matchedIds.size === 0) {
      return baseFiltered.slice(0, 20);
    }
    const existingIds = new Set(baseFiltered.map((e) => e.id));
    const extraThreads = allEntries.filter(
      (e) =>
        e.group === "Riwayat" &&
        !existingIds.has(e.id) &&
        matchedIds.has(e.id.replace(/^thread-/, "")),
    );
    return [...baseFiltered, ...extraThreads].slice(0, 20);
  }, [allEntries, contentMatchIds, query]);

  useEffect(() => {
    const q = query.trim();
    if (!isOpen || !q) {
      setContentMatchIds(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void import("@/lib/chat/history-db")
        .then((m) => m.searchThreadIds(q))
        .then((ids) => {
          if (!cancelled) setContentMatchIds(new Set(ids));
        })
        .catch(() => undefined);
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, query, threads]);

  const safeActiveIndex =
    visibleEntries.length > 0 ? Math.min(activeIndex, visibleEntries.length - 1) : 0;

  useEffect(() => {
    if (!isOpen || visibleEntries.length === 0) return;
    const container = listRef.current;
    const activeEl = container?.querySelector<HTMLElement>(
      `[data-palette-index="${safeActiveIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [isOpen, safeActiveIndex, visibleEntries.length]);

  const executeEntry = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    closePalette();
    entry.run();
  };

  if (!isOpen) return null;

  const renderIcon = (entry: PaletteEntry) => {
    switch (entry.icon) {
      case "new":
        return <Plus className="h-4 w-4 text-[#003c80] dark:text-sky-300" aria-hidden="true" />;
      case "theme":
        return isDark ? (
          <Sun className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
        ) : (
          <Moon className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
        );
      case "ontology":
        return <Network className="h-4 w-4 text-[#003c80] dark:text-sky-300" aria-hidden="true" />;
      case "classification":
        return <BookOpen className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />;
      case "help":
        return <HelpCircle className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />;
      case "sidebar":
        return <PanelLeft className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />;
      case "panel":
        return <PanelRight className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />;
      case "slash":
        return <Terminal className="h-4 w-4 text-[#003c80] dark:text-sky-300" aria-hidden="true" />;
      case "thread":
        return entry.pinned ? (
          <Pin className="h-4 w-4 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
        ) : (
          <MessageSquare className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
        );
      case "concept":
        return <Search className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-neutral-950/35 px-3 pt-[max(4rem,10vh)] backdrop-blur-[2px] sm:px-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          closePalette();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Palet perintah cepat Allstats Desk"
        className={`w-full max-w-[600px] overflow-hidden ${FLOATING}`}
      >
        {/* Top search input */}
        <div className="flex items-center gap-2.5 border-b border-neutral-200/80 px-4 py-2.5 dark:border-neutral-700/75">
          <Command className="h-4 w-4 shrink-0 text-[#003c80] dark:text-sky-300" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                if (visibleEntries.length > 0) {
                  setActiveIndex((prev) => (prev + 1) % visibleEntries.length);
                }
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                if (visibleEntries.length > 0) {
                  setActiveIndex(
                    (prev) => (prev - 1 + visibleEntries.length) % visibleEntries.length,
                  );
                }
                return;
              }
              if (e.key === "Enter") {
                e.preventDefault();
                executeEntry(visibleEntries[safeActiveIndex]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                closePalette();
              }
            }}
            placeholder="Cari aksi, perintah /, riwayat, atau konsep statistik..."
            aria-label="Cari aksi, perintah, riwayat, atau konsep statistik"
            className="min-h-[44px] w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/80 focus:outline-none"
          />
          <button
            type="button"
            onClick={closePalette}
            aria-label="Tutup palet perintah"
            className={`inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${FOCUS}`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Filterable command results */}
        <div
          ref={listRef}
          role="listbox"
          aria-label="Hasil palet perintah"
          className="max-h-[min(60vh,420px)] overflow-y-auto p-2"
        >
          {visibleEntries.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-secondary)]">
              Tidak ada aksi, riwayat, atau konsep yang cocok dengan pencarian Anda.
            </div>
          ) : (
            visibleEntries.map((entry, idx) => {
              const isSelected = idx === safeActiveIndex;
              const prevGroup = idx > 0 ? visibleEntries[idx - 1]?.group : null;
              const showGroupHeader = entry.group !== prevGroup;

              return (
                <div key={entry.id}>
                  {showGroupHeader && (
                    <p className="px-3 pt-2.5 pb-1 text-[11px] font-semibold text-[var(--text-secondary)] first:pt-1">
                      {entry.group}
                    </p>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-palette-index={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeEntry(entry)}
                    className={`flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2 text-left transition ${FOCUS} ${
                      isSelected
                        ? "bg-[#003c80]/10 text-[#003c80] dark:bg-sky-400/15 dark:text-sky-200"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/70"
                    }`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-neutral-200/80 bg-[var(--bg-app)] dark:border-neutral-700/75">
                      {renderIcon(entry)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold sm:text-[13px]">
                        {entry.label}
                      </span>
                      {entry.subtitle && (
                        <span className="mt-0.5 block truncate text-[11px] text-[var(--text-secondary)]">
                          {entry.subtitle}
                        </span>
                      )}
                    </span>
                    {entry.shortcut && <kbd className={KBD_HINT}>{entry.shortcut}</kbd>}
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer keyboard hints */}
        <div className="flex items-center justify-between gap-2 border-t border-neutral-200/80 bg-[var(--bg-app)]/70 px-4 py-2 text-[11px] text-[var(--text-secondary)] dark:border-neutral-700/75">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className={KBD_HINT}>↑↓</kbd>
              <span>Navigasi</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className={KBD_HINT}>Enter</kbd>
              <span>Jalankan</span>
            </span>
          </div>
          <span className="inline-flex items-center gap-1">
            <kbd className={KBD_HINT}>Esc</kbd>
            <span>Tutup</span>
          </span>
        </div>
      </div>
    </div>
  );
}
