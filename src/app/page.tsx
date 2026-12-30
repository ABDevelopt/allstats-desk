"use client";

import {
  ViewTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  BarChart2,
  Loader2,
  MessageSquare,
  Network,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelRightClose,
} from "lucide-react";
import { parseSlashCommand } from "@/lib/agent/slash-skills";
import { parseDynamicViewHash } from "@/lib/bps/dynamic-url-state";
import type {
  AgentProgressEvent,
  AgentResponsePayload,
  BpsChartSeries,
  BpsTableResult,
  ChatMessage,
} from "@/lib/bps/types";
import {
  ACTIVE_THREAD_SESSION_KEY,
  createThreadId,
  deleteThread,
  listThreads,
  loadThreadSnapshot,
  migrateLegacyLocalStorage,
  pruneChatHistory,
  RESULT_PANEL_HIDDEN_STORAGE_KEY,
  saveThreadSnapshot,
  SIDEBAR_HIDDEN_STORAGE_KEY,
  subscribeChatHistoryChanges,
  summarizePayloadCompact,
  togglePinThread,
  updateThreadResultView,
  type ChatThreadRecord,
} from "@/lib/chat/history-db";
import {
  MAX_HISTORY_TOKEN_CHARS,
  readOptionalString,
} from "@/lib/chat/storage-sanitize";
import { EMIL_EASE, EMIL_SPRING } from "@/lib/motion";
import {
  consumeInternalQueryNavigation,
  isTrustedExternalQueryReferrer,
  sanitizeBpsHref,
} from "@/lib/security/client-url";
import {
  AllstatsMark,
  AllstatsSendIcon,
  LandingModeIcon,
} from "@/components/AllstatsBrandIcons";
import { ChatHistorySidebar } from "@/components/ChatHistorySidebar";
import { ChatPanel, SlashCommandMenu, useSlashAutocomplete } from "@/components/ChatPanel";
import type {
  ResultTab,
  ResultTurnOption,
} from "@/components/ResultPanel";
import { ThemeToggle } from "@/components/ThemeToggle";

const ResultPanel = dynamic(
  () => import("@/components/ResultPanel").then((m) => m.ResultPanel),
);

const EmbeddedOntologyPanel = dynamic(
  () => import("@/components/EmbeddedOntologyPanel").then((m) => m.EmbeddedOntologyPanel),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="flex h-full min-h-[320px] items-center justify-center gap-2.5 bg-[var(--bg-app)] p-6 text-sm text-[var(--text-secondary)]"
      >
        <Loader2 className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
        <span>Memuat Knowledge Graph...</span>
      </div>
    ),
  },
);
import {
  openCommandPalette,
  PENDING_COMMAND_DRAFT_KEY,
  WORKSPACE_PALETTE_ACTION_EVENT,
  type WorkspacePaletteAction,
} from "@/lib/ui/command-palette-events";
import { FOCUS, KBD_HINT } from "@/lib/ui/styles";

const MAX_THREAD_MESSAGES = 60;
const MAX_HISTORY_MESSAGES = 6;
const MAX_QUERY_PARAM_CHARS = 2000;
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function createMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function saveActiveThreadSession(threadId: string | null): void {
  try {
    if (threadId) {
      sessionStorage.setItem(ACTIVE_THREAD_SESSION_KEY, threadId);
    } else {
      sessionStorage.removeItem(ACTIVE_THREAD_SESSION_KEY);
    }
  } catch {
    // Ignore restricted sessionStorage modes
  }
}

const LANDING_MODE_CHIPS: Array<{
  command: string;
  label: string;
}> = [
  { command: "/table", label: "Tabel" },
  { command: "/banding", label: "Bandingkan" },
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
  const [threads, setThreads] = useState<ChatThreadRecord[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [isSidebarHiddenDesktop, setIsSidebarHiddenDesktop] = useState(false);
  const [isResultPanelHiddenDesktop, setIsResultPanelHiddenDesktop] = useState(false);
  const [isResultPanelMaximized, setIsResultPanelMaximized] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [historyToken, setHistoryToken] = useState<string | null>(null);
  const [typingMessageId, setTypingMessageId] = useState<string | null>(null);
  const [hasHydratedStorage, setHasHydratedStorage] = useState(false);
  const [isPendingPortalHandoff, setIsPendingPortalHandoff] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [liveProgressEvents, setLiveProgressEvents] = useState<AgentProgressEvent[]>([]);
  const [heroInput, setHeroInput] = useState("");
  const [isHeroInputScrollable, setIsHeroInputScrollable] = useState(false);
  const [pendingChatDraft, setPendingChatDraft] = useState<string | null>(null);
  const heroInputRef = useRef<HTMLTextAreaElement>(null);
  const heroSlashMenu = useSlashAutocomplete(heroInput, setHeroInput, heroInputRef);
  const [mobilePane, setMobilePane] = useState<"chat" | "result">("chat");
  const [activeResultTab, setActiveResultTab] = useState<ResultTab>("tables");
  const [preserveResultTab, setPreserveResultTab] = useState(false);
  const [rightPaneOntologyConceptId, setRightPaneOntologyConceptId] = useState<string | null>(null);
  const [ontologyFocusKey, setOntologyFocusKey] = useState(0);
  const [chatPaneWidth, setChatPaneWidth] = useState<number>(42);
  const [isResizingPane, setIsResizingPane] = useState(false);
  const [animateStage, setAnimateStage] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeThreadIdRef = useRef<string | null>(null);
  activeThreadIdRef.current = activeThreadId;

  const refreshThreadsList = useCallback(async () => {
    const next = await listThreads();
    setThreads(next);
    return next;
  }, []);

  const persistCurrentThread = useCallback(
    async (
      threadId: string,
      nextMessages: ChatMessage[],
      nextActiveMessageId: string | null,
      nextTab: ResultTab,
      nextToken: string | null,
    ) => {
      const res = await saveThreadSnapshot({
        threadId,
        messages: nextMessages,
        activeMessageId: nextActiveMessageId,
        activeResultTab: nextTab,
        historyToken: nextToken,
      });
      if (res.quotaRecovered) {
        toast.info("Penyimpanan riwayat lama dipangkas otomatis untuk memberi ruang.");
      }
      await refreshThreadsList();
    },
    [refreshThreadsList],
  );

  // Hydrate sidebar preference + migrate legacy localStorage -> IndexedDB + restore active thread
  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      try {
        const savedHidden = localStorage.getItem(SIDEBAR_HIDDEN_STORAGE_KEY);
        if (savedHidden === "1") {
          setIsSidebarHiddenDesktop(true);
        }
        const savedResultHidden = localStorage.getItem(RESULT_PANEL_HIDDEN_STORAGE_KEY);
        if (savedResultHidden === "1") {
          setIsResultPanelHiddenDesktop(true);
        }
      } catch {
        // Ignore storage access errors
      }

      try {
        const migratedThreadId = await migrateLegacyLocalStorage();
        await pruneChatHistory();
        const storedThreads = await listThreads();
        if (cancelled) return;
        setThreads(storedThreads);

        let initialThreadId = migratedThreadId;
        if (!initialThreadId) {
          try {
            const sessionId = sessionStorage.getItem(ACTIVE_THREAD_SESSION_KEY);
            if (sessionId && storedThreads.some((t) => t.id === sessionId)) {
              initialThreadId = sessionId;
            }
          } catch {
            // Ignore sessionStorage restrictions
          }
        }

        if (initialThreadId) {
          const snapshot = await loadThreadSnapshot(initialThreadId);
          if (!cancelled && snapshot && snapshot.messages.length > 0) {
            setActiveThreadId(snapshot.thread.id);
            saveActiveThreadSession(snapshot.thread.id);
            setMessages(snapshot.messages);
            setActiveMessageId(snapshot.activeMessageId);
            setHistoryToken(snapshot.historyToken);
            if (snapshot.activeResultTab) {
              setPreserveResultTab(true);
              setActiveResultTab(snapshot.activeResultTab);
            }
          }
        }
      } finally {
        if (!cancelled) {
          setHasHydratedStorage(true);
        }
      }
    };

    void hydrate();

    const unsubscribe = subscribeChatHistoryChanges((evt) => {
      void refreshThreadsList();
      if (evt.kind === "cleared") {
        setActiveThreadId(null);
        saveActiveThreadSession(null);
        setMessages([]);
        setActiveMessageId(null);
        setHistoryToken(null);
      } else if (evt.kind === "deleted" && evt.threadId === activeThreadIdRef.current) {
        setActiveThreadId(null);
        saveActiveThreadSession(null);
        setMessages([]);
        setActiveMessageId(null);
        setHistoryToken(null);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      abortControllerRef.current?.abort();
    };
  }, [refreshThreadsList]);

  const handleToggleDesktopSidebar = useCallback((hide: boolean) => {
    setIsSidebarHiddenDesktop(hide);
    try {
      localStorage.setItem(SIDEBAR_HIDDEN_STORAGE_KEY, hide ? "1" : "0");
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handleToggleDesktopResultPanel = useCallback((hide: boolean) => {
    setIsResultPanelHiddenDesktop(hide);
    if (hide) {
      setIsResultPanelMaximized(false);
    }
    try {
      localStorage.setItem(RESULT_PANEL_HIDDEN_STORAGE_KEY, hide ? "1" : "0");
    } catch {
      // Ignore storage access errors
    }
  }, []);

  useIsomorphicLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawQ = params.get("q")?.trim();
    if (
      rawQ &&
      rawQ.length <= 500 &&
      params.get("source") === "bpsppu" &&
      isTrustedExternalQueryReferrer()
    ) {
      setIsPendingPortalHandoff(true);
    }
  }, []);

  const didRunQueryParamRef = useRef(false);
  useEffect(() => {
    if (!hasHydratedStorage || didRunQueryParamRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const rawQ = params.get("q")?.trim();
    const rawTab = params.get("tab")?.trim();
    const validTab: ResultTab | null =
      rawTab === "tables" || rawTab === "charts" || rawTab === "resources" || rawTab === "sources"
        ? rawTab
        : null;
    if (rawQ) {
      const q = rawQ.slice(0, MAX_QUERY_PARAM_CHARS);
      didRunQueryParamRef.current = true;
      window.history.replaceState({}, "", "/");
      if (validTab) {
        setPreserveResultTab(true);
        setActiveResultTab(validTab);
      }
      const isTrustedPortalHandoff =
        params.get("source") === "bpsppu" &&
        q.length <= 500 &&
        isTrustedExternalQueryReferrer();

      setIsPendingPortalHandoff(false);
      if (consumeInternalQueryNavigation(q) || isTrustedPortalHandoff) {
        void handleSendMessage(q);
      } else if (messages.length > 0) {
        setPendingChatDraft(q);
      } else {
        setHeroInput(q);
        requestAnimationFrame(() => {
          const el = heroInputRef.current;
          if (el) {
            el.focus();
            resizeHeroTextarea(el);
          }
        });
      }
      return;
    }

    if (params.has("theme") || params.has("source")) {
      window.history.replaceState({}, "", `${window.location.pathname}${window.location.hash}`);
    }

    try {
      const pendingDraft = sessionStorage.getItem(PENDING_COMMAND_DRAFT_KEY);
      if (pendingDraft) {
        sessionStorage.removeItem(PENDING_COMMAND_DRAFT_KEY);
        didRunQueryParamRef.current = true;
        if (messages.length > 0) {
          setPendingChatDraft(pendingDraft);
        } else {
          setHeroInput(pendingDraft);
          requestAnimationFrame(() => {
            const el = heroInputRef.current;
            if (el) {
              el.focus();
              resizeHeroTextarea(el);
            }
          });
        }
        return;
      }
    } catch {
      // Ignore sessionStorage restrictions
    }

    const dynHash = parseDynamicViewHash(window.location.hash);
    if (!dynHash) return;
    didRunQueryParamRef.current = true;

    const hydrateSharedDynamicTable = async () => {
      setIsLoading(true);
      setAnimateStage(true);
      try {
        const res = await fetch("/api/bps/dynamic", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            domain: dynHash.domain,
            varId: dynHash.varId,
            ...(dynHash.th ? { th: dynHash.th } : {}),
            ...(dynHash.vervar ? { vervar: dynHash.vervar } : {}),
            ...(dynHash.turvar ? { turvar: dynHash.turvar } : {}),
            ...(dynHash.turtahun ? { turtahun: dynHash.turtahun } : {}),
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          table?: BpsTableResult;
          chart?: BpsChartSeries | null;
          error?: string;
        } | null;

        if (!res.ok || !json?.table) {
          toast.error(json?.error || "Tautan tabel dinamis tidak dapat dimuat.");
          return;
        }

        const table = json.table;
        const safeOfficialUrl = sanitizeBpsHref(table.officialUrl);
        const payload: AgentResponsePayload = {
          answer: `Menampilkan tabel dinamis **${table.title}**${table.domainName ? ` (${table.domainName})` : ""} sesuai tautan yang dibagikan.`,
          tables: [table],
          charts: json.chart ? [json.chart] : [],
          resources: [],
          sources: [
            {
              id: table.id,
              title: table.title,
              sourceType: "webapi",
              resourceType: "dynamic",
              domain: table.domain,
              ...(table.domainName ? { domainName: table.domainName } : {}),
              ...(safeOfficialUrl ? { url: safeOfficialUrl } : {}),
            },
          ],
          mode: "fallback",
          preferredTab: "tables",
          activeSkill: "/dinamis",
        };

        const nowIso = new Date().toISOString();
        const userMsg: ChatMessage = {
          id: createMessageId(),
          role: "user",
          content: `/dinamis ${table.title}`,
          createdAt: nowIso,
        };
        const assistantMsg: ChatMessage = {
          id: createMessageId(),
          role: "assistant",
          content: payload.answer,
          createdAt: nowIso,
          payload,
        };

        const nextMessages = [...messages, userMsg, assistantMsg].slice(-MAX_THREAD_MESSAGES);
        const threadId = activeThreadId ?? createThreadId();
        setActiveThreadId(threadId);
        saveActiveThreadSession(threadId);
        setMessages(nextMessages);
        setActiveMessageId(assistantMsg.id);
        setPreserveResultTab(true);
        setActiveResultTab("tables");
        setMobilePane("result");
        void persistCurrentThread(threadId, nextMessages, assistantMsg.id, "tables", historyToken);
      } catch {
        toast.error("Gagal memuat tautan tabel dinamis.");
      } finally {
        setIsLoading(false);
      }
    };

    void hydrateSharedDynamicTable();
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

  const resultTurns: ResultTurnOption[] = useMemo(() => {
    const turns: ResultTurnOption[] = [];
    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      if (msg.role !== "assistant" || !msg.payload) continue;
      const prevUser = i > 0 && messages[i - 1]?.role === "user" ? messages[i - 1].content : "";
      const rawQuestion =
        prevUser.trim() ||
        msg.payload.tables[0]?.title ||
        msg.payload.resources[0]?.title ||
        `Hasil ${turns.length + 1}`;
      const question =
        rawQuestion.length > 72 ? `${rawQuestion.slice(0, 69)}...` : rawQuestion;
      turns.push({
        messageId: msg.id,
        turnIndex: turns.length + 1,
        question,
        summary: summarizePayloadCompact(msg.payload),
      });
    }
    return turns;
  }, [messages]);

  const resultBadgeCount = useMemo(() => {
    if (!activePayload) return 0;
    return (
      activePayload.tables.length +
      activePayload.charts.length +
      activePayload.resources.length
    );
  }, [activePayload]);

  const handleSendMessage = async (
    text: string,
    override?: { baseMessages?: ChatMessage[]; tokenOverride?: string | null },
  ) => {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;

    const baseMessages = override?.baseMessages ?? messages;
    const effectiveToken =
      override?.tokenOverride !== undefined ? override.tokenOverride : historyToken;
    const threadId = activeThreadId ?? createThreadId();
    if (!activeThreadId) {
      setActiveThreadId(threadId);
      saveActiveThreadSession(threadId);
    }

    const userMsg: ChatMessage = {
      id: createMessageId(),
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    // Server verifies signed `historyToken` for trusted turns and strips client-supplied
    // assistant turns on fallback, so only compact user turns are needed in the request body.
    const historyToSend: ChatMessage[] = baseMessages
      .filter((m) => !m.isError && m.role === "user")
      .slice(-MAX_HISTORY_MESSAGES)
      .map(({ id, role, content, createdAt }) => ({
        id,
        role,
        content: content.slice(0, 2000),
        createdAt,
      }));

    const messagesWithUser = [...baseMessages, userMsg].slice(-MAX_THREAD_MESSAGES);
    setAnimateStage(true);
    setMessages(messagesWithUser);
    setTypingMessageId(null);
    setPreserveResultTab(false);
    setRightPaneOntologyConceptId(null);
    setLiveProgressEvents([]);
    setIsLoading(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const requestStartedAt = performance.now();

    try {
      const pendingAssistantMessageId = createMessageId();
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          messageId: pendingAssistantMessageId,
          history: historyToSend,
          ...(effectiveToken ? { historyToken: effectiveToken } : {}),
        }),
      });

      const contentType = response.headers.get("content-type") ?? "";
      let data: (AgentResponsePayload & { historyToken?: unknown; error?: unknown }) | null = null;

      if (response.ok && contentType.includes("text/event-stream") && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let streamErr: string | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            if (!frame.trim()) continue;
            let eventName = "message";
            const dataLines: string[] = [];
            for (const line of frame.split(/\r?\n/)) {
              if (line.startsWith("event:")) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length === 0) continue;
            const rawData = dataLines.join("\n");
            let parsedEvt: Record<string, unknown> | null = null;
            try {
              parsedEvt = JSON.parse(rawData) as Record<string, unknown>;
            } catch {
              parsedEvt = null;
            }
            if (!parsedEvt) continue;
            if (eventName === "progress" && typeof parsedEvt.stage === "string") {
              const evt = parsedEvt as unknown as AgentProgressEvent;
              setLiveProgressEvents((prev) =>
                prev.at(-1)?.stage === evt.stage ? prev : [...prev, evt],
              );
            } else if (eventName === "done") {
              data = parsedEvt as unknown as AgentResponsePayload & { historyToken?: unknown };
            } else if (eventName === "error" && typeof parsedEvt.error === "string") {
              streamErr = parsedEvt.error;
            }
          }
        }
        if (streamErr && !data) {
          throw new Error(streamErr);
        }
      } else {
        data = await response.json().catch(() => null);
      }

      if (!response.ok || !data || typeof data.answer !== "string") {
        const errText =
          (data && typeof data.error === "string" && data.error) ||
          `Permintaan gagal diproses (HTTP ${response.status}).`;
        throw new Error(errText);
      }

      const { historyToken: nextHistoryToken, ...restPayload } = data as AgentResponsePayload & {
        historyToken?: unknown;
      };
      const sanitizedToken =
        readOptionalString(nextHistoryToken, MAX_HISTORY_TOKEN_CHARS) ?? effectiveToken ?? null;
      setHistoryToken(sanitizedToken);

      const responseDurationMs = Math.max(0, Math.round(performance.now() - requestStartedAt));
      const payload: AgentResponsePayload = {
        ...(restPayload as AgentResponsePayload),
        responseDurationMs,
      };
      const assistantMsg: ChatMessage = {
        id: pendingAssistantMessageId,
        role: "assistant",
        content: payload.answer,
        createdAt: new Date().toISOString(),
        payload,
      };

      const finalMessages = [...messagesWithUser, assistantMsg].slice(-MAX_THREAD_MESSAGES);
      const nextTab: ResultTab =
        payload.preferredTab ??
        (payload.tables.length > 0
          ? "tables"
          : payload.charts.length > 0
            ? "charts"
            : payload.resources.length > 0
              ? "resources"
              : "sources");
      setMessages(finalMessages);
      setActiveMessageId(assistantMsg.id);
      setTypingMessageId(assistantMsg.id);
      void persistCurrentThread(
        threadId,
        finalMessages,
        assistantMsg.id,
        nextTab,
        sanitizedToken,
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        toast.info("Pencarian dihentikan.");
        void persistCurrentThread(
          threadId,
          messagesWithUser,
          activeMessageId,
          activeResultTab,
          effectiveToken ?? null,
        );
        return;
      }
      if (error instanceof Error && error.name === "AbortError") {
        toast.info("Pencarian dihentikan.");
        void persistCurrentThread(
          threadId,
          messagesWithUser,
          activeMessageId,
          activeResultTab,
          effectiveToken ?? null,
        );
        return;
      }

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
      const withErr = [...messagesWithUser, errMsg].slice(-MAX_THREAD_MESSAGES);
      setMessages(withErr);
      void persistCurrentThread(
        threadId,
        withErr,
        activeMessageId,
        activeResultTab,
        effectiveToken ?? null,
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsLoading(false);
      setLiveProgressEvents([]);
    }
  };

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
  };

  const handleEditMessage = (messageId: string, content: string) => {
    if (isLoading) return;
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;

    const trimmedMessages = messages.slice(0, idx);
    const nextActiveId =
      [...trimmedMessages].reverse().find((m) => m.role === "assistant" && m.payload)?.id ??
      null;

    setMessages(trimmedMessages);
    setActiveMessageId(nextActiveId);
    setHistoryToken(null);
    setTypingMessageId(null);

    if (trimmedMessages.length === 0) {
      setHeroInput(content);
      requestAnimationFrame(() => {
        const el = heroInputRef.current;
        if (el) {
          el.focus();
          resizeHeroTextarea(el);
        }
      });
    } else {
      setPendingChatDraft(content);
      if (activeThreadId) {
        void persistCurrentThread(
          activeThreadId,
          trimmedMessages,
          nextActiveId,
          activeResultTab,
          null,
        );
      }
    }
  };

  const handleRegenerateMessage = (assistantMessageId: string) => {
    if (isLoading) return;
    const idx = messages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    const userMsg = messages[idx - 1];
    if (!userMsg || userMsg.role !== "user") return;

    const baseMessages = messages.slice(0, idx - 1);
    void handleSendMessage(userMsg.content, {
      baseMessages,
      tokenOverride: null,
    });
  };

  const handleFeedbackMessage = (
    messageId: string,
    feedback: "like" | "dislike" | undefined,
  ) => {
    const targetIdx = messages.findIndex((m) => m.id === messageId && m.role === "assistant");
    const targetMsg = targetIdx >= 0 ? messages[targetIdx] : undefined;
    const prevUserQuery =
      targetIdx > 0 && messages[targetIdx - 1]?.role === "user"
        ? messages[targetIdx - 1].content
        : undefined;

    const nextMessages = messages.map((m) => {
      if (m.id !== messageId || m.role !== "assistant") return m;
      if (!feedback) {
        const rest = { ...m };
        delete rest.feedback;
        return rest;
      }
      return { ...m, feedback };
    });
    setMessages(nextMessages);
    if (feedback) {
      toast.success("Terima kasih atas masukannya.");
    }
    void fetch("/api/telemetry/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messageId,
        rating: feedback ?? null,
        query: prevUserQuery,
        mode: targetMsg?.payload?.mode,
        activeSkill: targetMsg?.payload?.activeSkill,
      }),
      keepalive: true,
    }).catch(() => undefined);
    if (activeThreadId) {
      void persistCurrentThread(
        activeThreadId,
        nextMessages,
        activeMessageId,
        activeResultTab,
        historyToken,
      );
    }
  };

  const activeHeroSkillCommand = useMemo(() => {
    const parsed = parseSlashCommand(heroInput);
    return parsed.skill?.command ?? null;
  }, [heroInput]);

  const resizeHeroTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
    setIsHeroInputScrollable(el.scrollHeight > el.clientHeight + 2);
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
    setPreserveResultTab(false);
    setActiveMessageId(messageId);
    if (isResultPanelHiddenDesktop) {
      handleToggleDesktopResultPanel(false);
    }
    if (activeThreadId) {
      void updateThreadResultView(activeThreadId, messageId, activeResultTab);
    }
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobilePane("result");
    }
  };

  const handleSelectResultTurn = (messageId: string) => {
    setRightPaneOntologyConceptId(null);
    setPreserveResultTab(true);
    setActiveMessageId(messageId);
    if (activeThreadId) {
      void updateThreadResultView(activeThreadId, messageId, activeResultTab);
    }
  };

  const handleResultTabChange = (tab: ResultTab) => {
    setPreserveResultTab(true);
    setActiveResultTab(tab);
    if (activeThreadId) {
      void updateThreadResultView(activeThreadId, activeMessageId, tab);
    }
  };

  const handleOpenResultTab = (messageId: string, tab: ResultTab) => {
    setRightPaneOntologyConceptId(null);
    setPreserveResultTab(true);
    setActiveMessageId(messageId);
    setActiveResultTab(tab);
    if (isResultPanelHiddenDesktop) {
      handleToggleDesktopResultPanel(false);
    }
    if (activeThreadId) {
      void updateThreadResultView(activeThreadId, messageId, tab);
    }
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobilePane("result");
    }
  };

  const handleOpenOntologyConcept = (conceptId: string) => {
    setRightPaneOntologyConceptId(conceptId);
    setOntologyFocusKey((prev) => prev + 1);
    if (isResultPanelHiddenDesktop) {
      handleToggleDesktopResultPanel(false);
    }
    setMobilePane("result");
  };

  const handleAskFromEmbeddedOntology = (query: string) => {
    setRightPaneOntologyConceptId(null);
    setIsResultPanelMaximized(false);
    setMobilePane("chat");
    void handleSendMessage(query);
  };

  const handleSelectCitation = (messageId: string) => {
    handleOpenResultTab(messageId, "sources");
  };

  const handleSelectTables = (messageId: string) => {
    handleOpenResultTab(messageId, "tables");
  };

  const handleClearChat = () => {
    if (isLoading) return;
    if (messages.length > 0) {
      toast.info("Sesi pencarian baru dimulai");
    }
    setAnimateStage(true);
    setActiveThreadId(null);
    saveActiveThreadSession(null);
    setHeroInput("");
    setIsHeroInputScrollable(false);
    setPendingChatDraft(null);
    setMessages([]);
    setActiveMessageId(null);
    setHistoryToken(null);
    setTypingMessageId(null);
    setPreserveResultTab(false);
    setRightPaneOntologyConceptId(null);
    setIsResultPanelMaximized(false);
    setMobilePane("chat");
  };

  const handleSelectThread = async (threadId: string) => {
    if (isLoading || threadId === activeThreadId) return;
    const snapshot = await loadThreadSnapshot(threadId);
    if (!snapshot) {
      toast.error("Riwayat percakapan tidak ditemukan.");
      await refreshThreadsList();
      return;
    }

    setAnimateStage(true);
    setActiveThreadId(snapshot.thread.id);
    saveActiveThreadSession(snapshot.thread.id);
    setMessages(snapshot.messages);
    setActiveMessageId(snapshot.activeMessageId);
    setHistoryToken(snapshot.historyToken);
    setTypingMessageId(null);
    setPendingChatDraft(null);
    setRightPaneOntologyConceptId(null);
    if (snapshot.activeResultTab) {
      setPreserveResultTab(true);
      setActiveResultTab(snapshot.activeResultTab);
    } else {
      setPreserveResultTab(false);
    }
    setMobilePane("chat");
  };

  const handleDeleteThread = async (threadId: string) => {
    if (isLoading) return;
    await deleteThread(threadId);
    await refreshThreadsList();
    if (threadId === activeThreadId) {
      setActiveThreadId(null);
      saveActiveThreadSession(null);
      setMessages([]);
      setActiveMessageId(null);
      setHistoryToken(null);
      setTypingMessageId(null);
      setRightPaneOntologyConceptId(null);
      setMobilePane("chat");
    }
    toast.info("Percakapan dihapus dari riwayat.");
  };

  const handleTogglePinThread = async (threadId: string) => {
    if (isLoading) return;
    const pinned = await togglePinThread(threadId);
    if (pinned === null) return;
    await refreshThreadsList();
    toast.info(pinned ? "Percakapan disematkan." : "Sematan percakapan dilepas.");
  };

  const paletteHandlersRef = useRef({
    newChat: handleClearChat,
    selectThread: handleSelectThread,
    applyCommand: (command: string) => {
      const nextDraft = `${command} `;
      if (messages.length > 0 || isLoading) {
        setPendingChatDraft(nextDraft);
        setIsResultPanelMaximized(false);
        setMobilePane("chat");
      } else {
        setHeroInput(nextDraft);
        requestAnimationFrame(() => {
          const el = heroInputRef.current;
          if (el) {
            el.focus();
            resizeHeroTextarea(el);
          }
        });
      }
    },
    toggleSidebar: () => handleToggleDesktopSidebar(!isSidebarHiddenDesktop),
    toggleResultPanel: () => handleToggleDesktopResultPanel(!isResultPanelHiddenDesktop),
    toggleMaximizeResult: () => {
      if (isResultPanelHiddenDesktop) {
        handleToggleDesktopResultPanel(false);
      }
      setIsResultPanelMaximized((prev) => !prev);
    },
  });
  paletteHandlersRef.current = {
    newChat: handleClearChat,
    selectThread: handleSelectThread,
    applyCommand: (command: string) => {
      const nextDraft = `${command} `;
      if (messages.length > 0 || isLoading) {
        setPendingChatDraft(nextDraft);
        setIsResultPanelMaximized(false);
        setMobilePane("chat");
      } else {
        setHeroInput(nextDraft);
        requestAnimationFrame(() => {
          const el = heroInputRef.current;
          if (el) {
            el.focus();
            resizeHeroTextarea(el);
          }
        });
      }
    },
    toggleSidebar: () => handleToggleDesktopSidebar(!isSidebarHiddenDesktop),
    toggleResultPanel: () => handleToggleDesktopResultPanel(!isResultPanelHiddenDesktop),
    toggleMaximizeResult: () => {
      if (isResultPanelHiddenDesktop) {
        handleToggleDesktopResultPanel(false);
      }
      setIsResultPanelMaximized((prev) => !prev);
    },
  };

  useEffect(() => {
    const onPaletteAction = (event: Event) => {
      const custom = event as CustomEvent<WorkspacePaletteAction>;
      const action = custom.detail;
      if (!action) return;
      if (action.type === "new-chat") {
        paletteHandlersRef.current.newChat();
      } else if (action.type === "select-thread") {
        void paletteHandlersRef.current.selectThread(action.threadId);
      } else if (action.type === "apply-command") {
        paletteHandlersRef.current.applyCommand(action.command);
      } else if (action.type === "toggle-sidebar") {
        paletteHandlersRef.current.toggleSidebar();
      } else if (action.type === "toggle-result-panel") {
        paletteHandlersRef.current.toggleResultPanel();
      } else if (action.type === "toggle-maximize-result") {
        paletteHandlersRef.current.toggleMaximizeResult();
      }
    };

    const onWorkspaceShortcuts = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        paletteHandlersRef.current.toggleSidebar();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === ".") {
        if (messages.length > 0 || isLoading) {
          e.preventDefault();
          paletteHandlersRef.current.toggleResultPanel();
        }
        return;
      }
      if (e.key === "Escape" && isResultPanelMaximized) {
        e.preventDefault();
        setIsResultPanelMaximized(false);
      }
    };

    window.addEventListener(WORKSPACE_PALETTE_ACTION_EVENT, onPaletteAction);
    window.addEventListener("keydown", onWorkspaceShortcuts);
    return () => {
      window.removeEventListener(WORKSPACE_PALETTE_ACTION_EVENT, onPaletteAction);
      window.removeEventListener("keydown", onWorkspaceShortcuts);
    };
  }, [isLoading, isResultPanelMaximized, messages.length]);

  const isLanding = messages.length === 0 && !isLoading && !isPendingPortalHandoff;
  const shouldAnimate = animateStage && !prefersReducedMotion;

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden overscroll-none bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Mobile View Switcher when conversation is active (no top header) */}
      <AnimatePresence initial={false}>
        {!isLanding && (
          <motion.div
            key="mobile-switcher"
            initial={shouldAnimate ? { height: 0, opacity: 0 } : false}
            animate={{ height: "auto", opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.28, ease: EMIL_EASE }}
            className="relative z-10 shrink-0 overflow-hidden bg-[var(--bg-surface)] lg:hidden"
          >
            <div className="flex items-stretch border-b border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                aria-label="Buka sidebar riwayat"
                aria-expanded={isMobileSidebarOpen}
                title="Buka sidebar riwayat"
                className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center self-center ml-1.5 rounded-[10px] text-[var(--text-primary)] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:focus-visible:ring-sky-400"
              >
                <PanelLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <div className="grid flex-1 grid-cols-2">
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
                {rightPaneOntologyConceptId !== null ? (
                  <>
                    <Network className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Knowledge Graph</span>
                  </>
                ) : (
                  <>
                    <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Panel Hasil</span>
                    {resultBadgeCount > 0 && (
                      <span className="rounded-[6px] bg-[#003c80] px-2 py-0.5 text-[13px] tabular-nums text-white dark:bg-[#00669e]">
                        {resultBadgeCount}
                      </span>
                    )}
                  </>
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
              <div className="mr-1.5 flex shrink-0 items-center self-center">
                <ThemeToggle variant="adaptive" />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ViewTransition
        enter={{ "from-ontology": "vt-nav-back", default: "none" }}
        exit={{ "to-ontology": "vt-nav-forward", default: "none" }}
        default="none"
      >
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Top-right theme switcher on landing (desktop & mobile) */}
        {isLanding && (
          <div className="absolute top-2.5 right-3 z-40">
            <ThemeToggle variant="adaptive" />
          </div>
        )}

        {/* Mobile landing sidebar trigger (hidden once drawer opens, since drawer has its own single close button) */}
        {isLanding && !isMobileSidebarOpen && (
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(true)}
            aria-label="Buka sidebar riwayat"
            aria-expanded={false}
            title="Buka sidebar riwayat"
            className="absolute top-2.5 left-3 z-40 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] border border-neutral-200/80 bg-[var(--bg-surface)]/95 text-[var(--text-primary)] shadow-sm backdrop-blur-sm transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[var(--bg-elevated)] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:border-neutral-700/75 dark:focus-visible:ring-sky-400 lg:hidden"
          >
            <PanelLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        {/* Top-right desktop cluster when ResultPanel is hidden: reopen ResultPanel stacked above ThemeToggle */}
        {!isLanding && isResultPanelHiddenDesktop && (
          <div className="absolute top-2.5 right-3 z-40 hidden flex-col items-center gap-1.5 lg:inline-flex">
            <button
              type="button"
              onClick={() => handleToggleDesktopResultPanel(false)}
              aria-label="Tampilkan panel hasil"
              aria-expanded={false}
              title="Tampilkan panel hasil"
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[10px] border border-neutral-200/80 bg-[var(--bg-surface)]/95 text-[var(--text-primary)] shadow-sm backdrop-blur-sm transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:border-neutral-700/75 dark:focus-visible:ring-sky-400"
            >
              <PanelRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="rounded-[10px] border border-neutral-200/80 bg-[var(--bg-surface)]/95 shadow-sm backdrop-blur-sm dark:border-neutral-700/75">
              <ThemeToggle variant="adaptive" />
            </div>
          </div>
        )}

        <ChatHistorySidebar
          threads={threads}
          activeThreadId={activeThreadId}
          isDesktopHidden={isSidebarHiddenDesktop}
          isMobileOpen={isMobileSidebarOpen}
          isLoading={isLoading}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          onHideDesktopSidebar={() => handleToggleDesktopSidebar(true)}
          onShowDesktopSidebar={() => handleToggleDesktopSidebar(false)}
          onNewChat={handleClearChat}
          onSelectThread={(id) => void handleSelectThread(id)}
          onDeleteThread={(id) => void handleDeleteThread(id)}
          onTogglePinThread={(id) => void handleTogglePinThread(id)}
        />

        <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <AnimatePresence initial={false}>
        {isLanding ? (
          /* State 1: Full-Viewport Centered Canvas without Top Navbar */
          <motion.main
            key="landing"
            initial={shouldAnimate ? { opacity: 0, y: -14, scale: 0.988 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -26, scale: 0.982 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.3, ease: EMIL_EASE }}
            className={`absolute inset-0 z-10 flex flex-col overflow-x-hidden overflow-y-auto overscroll-none bg-[var(--bg-app)] ${
              isLanding ? "" : "pointer-events-none"
            }`}
          >
          <a
            href="https://bpsppu.com"
            className={`absolute top-2.5 left-16 z-30 inline-flex min-h-[44px] items-center gap-2 rounded-[8px] px-1.5 text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)] transition hover:opacity-80 motion-reduce:transition-none sm:text-sm lg:left-4 ${FOCUS}`}
          >
            <img
              src="/assets/logo-bps-black.png"
              alt="Logo BPS"
              width={661}
              height={512}
              className="h-6 w-auto shrink-0 dark:hidden"
            />
            <img
              src="/assets/logo-bps-white.png"
              alt="Logo BPS"
              width={661}
              height={512}
              className="hidden h-6 w-auto shrink-0 dark:block"
            />
            <span>BPS PPU</span>
          </a>

          <div className="relative z-10 mx-auto my-auto flex w-full max-w-[880px] flex-col px-4 pt-[calc(3.75rem+env(safe-area-inset-top))] pb-3 sm:px-8 sm:pt-12 sm:pb-12">
            {/* Editorial Greeting & Bespoke AllStats Search Prism Brand Mark */}
            <div className="mb-4 text-center sm:mb-8">
              <AllstatsMark
                aria-hidden="true"
                className="mx-auto mb-3 h-8 w-auto sm:mb-4 sm:h-10"
              />

              <h1 className="text-balance text-[1.45rem] font-semibold leading-tight tracking-tight text-[var(--text-primary)] sm:text-[2.1rem] sm:leading-[1.2]">
                Mau cari data statistik apa hari ini?
              </h1>

              <p className="mx-auto hidden max-w-xl text-pretty text-xs leading-relaxed text-[var(--text-secondary)] sm:mt-2.5 sm:block sm:text-sm">
                Tanyakan indikator, wilayah, tabel, grafik, publikasi PDF, atau Berita Resmi
                Statistik BPS.
              </p>
            </div>

            {/* Single Focal Point: Multi-line Composer Card with Rotating 3-Color BPS Aurora Neon Rim */}
            <form
              onSubmit={handleHeroSubmit}
              className={`w-full overscroll-none ${
                !heroSlashMenu.isOpen && !isHeroInputScrollable ? "touch-pan-x" : ""
              }`}
            >
              <div ref={heroSlashMenu.containerRef} className="relative">
                <div className="allstats-prompt-aurora-shell allstats-search-dock-vt shadow-[0_8px_28px_rgba(0,43,106,0.08)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.5)]">
                  <div className="allstats-prompt-aurora-glow" aria-hidden="true" />
                  <div className="allstats-prompt-aurora-ring" aria-hidden="true" />
                  <div className="allstats-prompt-aurora-card bg-[var(--bg-surface)] px-4 pt-3.5 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
                  <label
                    htmlFor="landing-prompt-input"
                    className="mb-1.5 block touch-none text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Pertanyaan data BPS
                  </label>

                  <textarea
                    id="landing-prompt-input"
                    ref={heroInputRef}
                    rows={3}
                    autoFocus
                    value={heroInput}
                    onFocus={() => {
                      if (typeof window !== "undefined" && window.scrollY !== 0) {
                        window.scrollTo(0, 0);
                      }
                    }}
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
                    aria-autocomplete="list"
                    aria-controls={heroSlashMenu.isOpen ? "hero-slash-command-menu" : undefined}
                    placeholder="Contoh: inflasi Kalimantan Timur terbaru, atau ketik / untuk perintah..."
                    className={`max-h-[200px] min-h-[58px] w-full resize-none overscroll-contain bg-transparent py-1 text-[15px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/80 focus:outline-none sm:max-h-[260px] sm:min-h-[96px] sm:text-[16.5px] ${
                      isHeroInputScrollable ? "touch-pan-y" : "touch-none"
                    }`}
                  />

                  {/* Integrated Mode Selector Bar (single horizontal swipe rail on mobile) & Symmetric Send Button */}
                  <div className="mt-3 flex items-center justify-between gap-2.5 border-t border-[var(--border-subtle)] pt-3">
                    <div
                      role="group"
                      aria-label="Pilih mode pencarian BPS"
                      className="no-scrollbar flex min-w-0 flex-1 touch-pan-x flex-nowrap items-center gap-1.5 overflow-x-auto overscroll-x-contain sm:flex-wrap"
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
                                : "bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-neutral-200/80 dark:hover:bg-neutral-700/70"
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
                      type="button"
                      onClick={openCommandPalette}
                      aria-label="Buka palet perintah cepat (Ctrl+K)"
                      title="Buka palet perintah cepat (Ctrl+K)"
                      className="hidden min-h-[44px] shrink-0 cursor-pointer items-center gap-1 rounded-[10px] px-2 text-xs text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] sm:inline-flex"
                    >
                      <kbd className={KBD_HINT}>Ctrl+K</kbd>
                    </button>

                    <button
                      type="submit"
                      disabled={!heroInput.trim()}
                      aria-label="Kirim pertanyaan"
                      title="Kirim pertanyaan (Enter)"
                      className="inline-flex h-11 min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#003c80] px-3 text-xs font-semibold text-white transition hover:bg-[#002b6a] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-500 dark:bg-[#00669e] dark:hover:bg-[#0077b6] dark:disabled:bg-neutral-800 dark:disabled:text-neutral-500 sm:rounded-[12px] sm:px-4"
                    >
                      <AllstatsSendIcon className="h-5 w-5" />
                      <span className="hidden sm:inline">Kirim</span>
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
            {/* <section aria-label="Contoh pertanyaan cepat" className="mt-4 sm:mt-5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-2.5">
                {LANDING_SUGGESTIONS.map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    onClick={() => void handleSendMessage(item.prompt)}
                    className="flex min-h-[52px] flex-col justify-center gap-0.5 rounded-[14px] border border-neutral-200/80 bg-[var(--bg-surface)]/80 px-3.5 py-2.5 text-left transition hover:border-[#003c80]/35 hover:bg-[var(--bg-surface)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:border-neutral-700/75 dark:bg-[var(--bg-surface)]/75 dark:hover:border-sky-400/40 dark:hover:bg-[var(--bg-surface)] dark:focus-visible:ring-sky-400 sm:min-h-[60px] sm:px-4 sm:py-3"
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
            </section> */}
          </div>

          {/* Slim Institutional Footer Anchored at Bottom (1-line compact on mobile) */}
          <footer className="relative z-10 mt-auto border-t border-[var(--border-subtle)] px-3 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] sm:px-7 sm:py-2.5">
            <div className="mx-auto flex max-w-[1600px] flex-row items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)] sm:gap-3 sm:text-xs">
              <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                <img
                  src="/assets/logo-bps.png"
                  alt="Logo Badan Pusat Statistik"
                  width={18}
                  height={18}
                  className="h-4 w-4 shrink-0 object-contain sm:h-[18px] sm:w-[18px]"
                />
                <span className="truncate">Badan Pusat Statistik</span>
              </div>
              <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
                <Link
                  href="/ontology"
                  prefetch={true}
                  transitionTypes={["to-ontology"]}
                  className="hidden min-h-[34px] items-center rounded-[8px] px-2.5 py-1 font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] sm:inline-flex"
                >
                  Knowledge Graph
                </Link>
                <Link
                  href="/help"
                  className="inline-flex min-h-[30px] items-center rounded-[8px] px-2 py-0.5 font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] sm:min-h-[34px] sm:px-2.5 sm:py-1"
                >
                  <span className="sm:hidden">Panduan</span>
                  <span className="hidden sm:inline">Panduan Penggunaan</span>
                </Link>
                <a
                  href="https://www.bps.go.id/id"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[30px] items-center rounded-[8px] px-2 py-0.5 font-semibold text-[#003c80] transition hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] dark:text-sky-300 sm:min-h-[34px] sm:px-2.5 sm:py-1"
                >
                  <span className="sm:hidden">bps.go.id</span>
                  <span className="hidden sm:inline">Portal bps.go.id</span>
                </a>
              </div>
            </div>
          </footer>
          </motion.main>
        ) : (
          /* State 2: Accessible Resizable Split-Pane Workspace with Smooth Entrance Choreography */
          <motion.main
            key="workspace"
            initial={shouldAnimate ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.28, ease: EMIL_EASE }}
            className={`relative z-20 flex min-h-0 min-w-0 flex-1 bg-[var(--bg-app)] ${
              isResizingPane ? "select-none" : ""
            } ${isLanding ? "pointer-events-none" : ""}`}
          >
            <div
              ref={workspaceRef}
              style={{ "--chat-pane-width": `${chatPaneWidth}%` } as React.CSSProperties}
              className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row"
            >
            <h1 className="sr-only">Ruang Kerja Pencarian dan Analisis Statistik BPS</h1>
            {/* Left Pane (Resizable desktop %, smoothly expands to 100% when ResultPanel is hidden): ChatPanel */}
            <motion.div
              initial={shouldAnimate ? { opacity: 0, y: 20 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: prefersReducedMotion ? 0.01 : 0.38,
                delay: shouldAnimate ? 0.05 : 0,
                ease: EMIL_EASE,
              }}
              className={`min-h-0 flex-1 flex-col lg:flex lg:flex-none ${
                !isResizingPane
                  ? "lg:transition-[width,opacity] lg:duration-300 lg:ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:lg:transition-none"
                  : ""
              } ${
                isResultPanelMaximized
                  ? "lg:pointer-events-none lg:w-0 lg:min-w-0 lg:overflow-hidden lg:opacity-0"
                  : isResultPanelHiddenDesktop
                    ? "lg:w-full"
                    : "lg:w-[var(--chat-pane-width)] lg:min-w-[280px]"
              } ${mobilePane === "chat" ? "flex" : "hidden"}`}
            >
              <div className="flex min-h-0 w-full flex-1 flex-col">
                <ChatPanel
                  threadKey={activeThreadId ?? "new"}
                  messages={messages}
                  activeMessageId={activeMessageId}
                  isLoading={isLoading}
                  progressEvents={liveProgressEvents}
                  typingMessageId={typingMessageId}
                  externalDraft={pendingChatDraft}
                  onExternalDraftConsumed={() => setPendingChatDraft(null)}
                  onTypingComplete={(id) =>
                    setTypingMessageId((prev) => (prev === id ? null : prev))
                  }
                  onSendMessage={handleSendMessage}
                  onStopGeneration={handleStopGeneration}
                  onEditMessage={handleEditMessage}
                  onRegenerateMessage={handleRegenerateMessage}
                  onFeedbackMessage={handleFeedbackMessage}
                  onSelectMessage={handleSelectMessage}
                  onSelectCitation={handleSelectCitation}
                  onSelectTables={handleSelectTables}
                  onOpenResultTab={handleOpenResultTab}
                  activeOntologyConceptId={rightPaneOntologyConceptId}
                  onOpenOntologyConcept={handleOpenOntologyConcept}
                  hasFloatingSidebarToggle={false}
                  hasFloatingResultToggle={isResultPanelHiddenDesktop}
                />
              </div>
            </motion.div>

            {/* Desktop Pane Divider & Drag Handle (smoothly collapses when ResultPanel is hidden or maximized) */}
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
              aria-hidden={isResultPanelHiddenDesktop || isResultPanelMaximized}
              aria-label="Atur lebar panel chat dan panel hasil"
              aria-valuemin={28}
              aria-valuemax={65}
              aria-valuenow={Math.round(chatPaneWidth)}
              tabIndex={isResultPanelHiddenDesktop || isResultPanelMaximized ? -1 : 0}
              title="Seret untuk mengatur lebar panel (klik ganda untuk reset 42%)"
              onPointerDown={(event) => {
                if (isResultPanelHiddenDesktop || isResultPanelMaximized) return;
                event.preventDefault();
                setIsResizingPane(true);
              }}
              onDoubleClick={() => setChatPaneWidth(42)}
              onKeyDown={(event) => {
                if (isResultPanelHiddenDesktop || isResultPanelMaximized) return;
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
              className={`group relative z-20 hidden shrink-0 select-none items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80] lg:flex ${
                !isResizingPane
                  ? "lg:transition-[width,opacity] lg:duration-300 lg:ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:lg:transition-none"
                  : ""
              } ${
                isResultPanelHiddenDesktop || isResultPanelMaximized
                  ? "pointer-events-none w-0 cursor-default overflow-hidden opacity-0"
                  : "w-px cursor-col-resize overflow-visible opacity-100"
              }`}
            >
              {!(isResultPanelHiddenDesktop || isResultPanelMaximized) && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 -left-2 -right-2 cursor-col-resize"
                />
              )}
              <span
                aria-hidden="true"
                className={`h-full transition-colors ${
                  isResizingPane
                    ? "w-[2px] bg-[#003c80] dark:bg-sky-400"
                    : "w-px bg-neutral-200 group-hover:w-[2px] group-hover:bg-[#003c80] dark:bg-neutral-700 dark:group-hover:bg-sky-400"
                }`}
              />
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute flex h-10 w-1.5 rounded-full transition-colors ${
                  isResizingPane
                    ? "bg-[#003c80] dark:bg-sky-400"
                    : "bg-neutral-300 group-hover:bg-[#003c80] dark:bg-neutral-600 dark:group-hover:bg-sky-400"
                }`}
              />
            </motion.div>

            {/* Right Pane (smoothly slides/collapses to 0px on desktop when hidden): ResultPanel */}
            <motion.div
              initial={shouldAnimate ? { opacity: 0, y: 16 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: prefersReducedMotion ? 0.01 : 0.42,
                delay: shouldAnimate ? 0.1 : 0,
                ease: EMIL_EASE,
              }}
              className={`min-h-0 flex-1 flex-col overflow-hidden lg:flex lg:flex-none ${
                !isResizingPane
                  ? "lg:transition-[width,opacity] lg:duration-300 lg:ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:lg:transition-none"
                  : ""
              } ${
                isResultPanelHiddenDesktop
                  ? "lg:pointer-events-none lg:w-0 lg:opacity-0"
                  : isResultPanelMaximized
                    ? "lg:w-full lg:opacity-100"
                    : "lg:w-[calc(100%-var(--chat-pane-width)-1px)] lg:opacity-100"
              } ${mobilePane === "result" ? "flex" : "hidden"}`}
            >
              <div
                className={`flex min-h-0 w-full flex-1 flex-col transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:min-w-[360px] ${
                  isResultPanelHiddenDesktop
                    ? "lg:translate-x-4 lg:opacity-0"
                    : "lg:translate-x-0 lg:opacity-100"
                }`}
              >
                {rightPaneOntologyConceptId !== null ? (
                  <EmbeddedOntologyPanel
                    conceptId={rightPaneOntologyConceptId}
                    focusRequestKey={ontologyFocusKey}
                    isMaximized={isResultPanelMaximized}
                    isResultPanelHiddenDesktop={isResultPanelHiddenDesktop}
                    onClose={() => setRightPaneOntologyConceptId(null)}
                    onToggleMaximize={() => setIsResultPanelMaximized((prev) => !prev)}
                    onToggleResultPanelDesktop={() =>
                      handleToggleDesktopResultPanel(!isResultPanelHiddenDesktop)
                    }
                    onAskQuery={handleAskFromEmbeddedOntology}
                  />
                ) : (
                  <ResultPanel
                    payload={activePayload}
                    isLoading={isLoading}
                    activeTab={activeResultTab}
                    onTabChange={handleResultTabChange}
                    resultTurns={resultTurns}
                    activeMessageId={activeMessageId}
                    onSelectResultTurn={handleSelectResultTurn}
                    preserveActiveTab={preserveResultTab}
                    isResultPanelHiddenDesktop={isResultPanelHiddenDesktop}
                    onToggleResultPanelDesktop={() =>
                      handleToggleDesktopResultPanel(!isResultPanelHiddenDesktop)
                    }
                    isMaximized={isResultPanelMaximized}
                    onToggleMaximize={() => setIsResultPanelMaximized((prev) => !prev)}
                  />
                )}
              </div>
            </motion.div>
            </div>
          </motion.main>
        )}
      </AnimatePresence>
        </div>
      </div>
      </ViewTransition>
    </div>
  );
}
