import Dexie, { type Table } from "dexie";
import type {
  AgentPreferredTab,
  AgentResponsePayload,
  ChatMessage,
} from "@/lib/bps/types";
import {
  isPlainRecord,
  MAX_HISTORY_TOKEN_CHARS,
  readOptionalString,
  sanitizeStoredMessage,
  sanitizeStoredPayload,
  VALID_PREFERRED_TABS,
} from "./storage-sanitize";

export const LEGACY_CHAT_STORAGE_KEY = "allstats-chat-history-v1";
export const LEGACY_CHAT_STORAGE_VERSION = 1;
export const ACTIVE_THREAD_SESSION_KEY = "allstats-active-thread-id";
export const SIDEBAR_HIDDEN_STORAGE_KEY = "allstats-sidebar-hidden";
export const RESULT_PANEL_HIDDEN_STORAGE_KEY = "allstats-result-panel-hidden";
export const DEFAULT_MAX_THREADS = 40;
export const DEFAULT_MAX_AGE_DAYS = 30;
const BROADCAST_CHANNEL_NAME = "allstats-chat-sync-v1";

export interface ChatThreadRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  resultCount: number;
  isPinned?: boolean;
  pinnedAt?: number;
  lastDomainLabel?: string;
  activeMessageId?: string;
  activeResultTab?: AgentPreferredTab;
  historyToken?: string;
}

export interface ChatMessageRecord {
  id: string;
  threadId: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  order: number;
  isError?: boolean;
  feedback?: "like" | "dislike";
  hasPayload?: boolean;
  payloadSummary?: string;
}

export interface ChatPayloadRecord {
  messageId: string;
  threadId: string;
  payload: AgentResponsePayload;
  savedAt: number;
}

export interface LoadedThreadSnapshot {
  thread: ChatThreadRecord;
  messages: ChatMessage[];
  activeMessageId: string | null;
  activeResultTab: AgentPreferredTab | null;
  historyToken: string | null;
}

export interface SaveThreadSnapshotInput {
  threadId: string;
  messages: ChatMessage[];
  activeMessageId: string | null;
  activeResultTab?: AgentPreferredTab | null;
  historyToken: string | null;
  title?: string;
}

class AllstatsChatDatabase extends Dexie {
  threads!: Table<ChatThreadRecord, string>;
  messages!: Table<ChatMessageRecord, string>;
  payloads!: Table<ChatPayloadRecord, string>;

  constructor(dbName = "AllstatsDeskChatDB") {
    super(dbName);
    this.version(1).stores({
      threads: "id, updatedAt",
      messages: "id, threadId, [threadId+order]",
      payloads: "messageId, threadId, savedAt",
    });
  }
}

let dbInstance: AllstatsChatDatabase | null = null;
let persistenceRequested = false;

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function getDb(): AllstatsChatDatabase | null {
  if (!isIndexedDbAvailable()) return null;
  if (!dbInstance) {
    dbInstance = new AllstatsChatDatabase();
  }
  return dbInstance;
}

export function createThreadId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `thread-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function deriveThreadTitle(messages: ReadonlyArray<ChatMessage>): string {
  const firstUser = messages.find((m) => m.role === "user" && m.content.trim().length > 0);
  if (!firstUser) return "Pencarian Baru";
  const cleaned = firstUser.content.trim().replace(/\s+/g, " ");
  return cleaned.length > 76 ? `${cleaned.slice(0, 73)}...` : cleaned;
}

export function summarizePayloadCompact(payload: AgentResponsePayload): string {
  const parts: string[] = [];
  if (payload.tables.length > 0) parts.push(`${payload.tables.length} tabel`);
  if (payload.charts.length > 0) parts.push(`${payload.charts.length} grafik`);
  if (payload.resources.length > 0) parts.push(`${payload.resources.length} dokumen`);
  if (payload.sources.length > 0) parts.push(`${payload.sources.length} sumber`);
  return parts.length > 0 ? parts.join(", ") : "Ringkasan";
}

function deriveLastDomainLabel(messages: ReadonlyArray<ChatMessage>): string | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const domain = messages[i]?.payload?.resolvedDomain;
    if (domain?.domain_name && domain.domain_id !== "all") {
      return domain.domain_name.slice(0, 80);
    }
  }
  return undefined;
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: unknown; inner?: { name?: unknown } };
  return (
    e.name === "QuotaExceededError" ||
    e.inner?.name === "QuotaExceededError"
  );
}

async function requestPersistentStorageOnce(): Promise<void> {
  if (persistenceRequested) return;
  persistenceRequested = true;
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.persist) {
      const already = await navigator.storage.persisted?.();
      if (!already) {
        await navigator.storage.persist();
      }
    }
  } catch {
    // Ignore browser permission restrictions
  }
}

export function notifyChatHistoryChange(
  kind: "updated" | "deleted" | "cleared",
  threadId?: string,
): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    channel.postMessage({ kind, threadId, ts: Date.now() });
    channel.close();
  } catch {
    // Ignore restricted contexts
  }
}

export function subscribeChatHistoryChanges(
  handler: (event: { kind: "updated" | "deleted" | "cleared"; threadId?: string }) => void,
): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    channel.onmessage = (evt: MessageEvent) => {
      const data = evt.data as { kind?: unknown; threadId?: unknown } | null;
      if (
        data &&
        (data.kind === "updated" || data.kind === "deleted" || data.kind === "cleared")
      ) {
        handler({
          kind: data.kind,
          threadId: typeof data.threadId === "string" ? data.threadId : undefined,
        });
      }
    };
    return () => {
      channel.close();
    };
  } catch {
    return () => {};
  }
}

export function sortThreadRecords(threads: ReadonlyArray<ChatThreadRecord>): ChatThreadRecord[] {
  return [...threads].sort((a, b) => {
    const aPinned = Boolean(a.isPinned);
    const bPinned = Boolean(b.isPinned);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    if (aPinned && bPinned) {
      const aPinTime = a.pinnedAt ?? a.updatedAt;
      const bPinTime = b.pinnedAt ?? b.updatedAt;
      if (bPinTime !== aPinTime) return bPinTime - aPinTime;
    }
    return b.updatedAt - a.updatedAt;
  });
}

/**
 * Computes which thread IDs should be pruned due to age or capacity limits.
 * Pinned threads (`isPinned === true`) are always preserved and never consume unpinned slots.
 */
export function selectThreadIdsToPrune(
  threads: ReadonlyArray<ChatThreadRecord>,
  maxThreads = DEFAULT_MAX_THREADS,
  maxAgeDays = DEFAULT_MAX_AGE_DAYS,
  now = Date.now(),
): string[] {
  const threshold = now - maxAgeDays * 24 * 60 * 60 * 1000;
  const sortedByUpdated = [...threads].sort((a, b) => b.updatedAt - a.updatedAt);
  const idsToDelete: string[] = [];
  let unpinnedSeen = 0;

  for (const thread of sortedByUpdated) {
    if (thread.isPinned) {
      continue;
    }
    if (thread.updatedAt < threshold || unpinnedSeen >= maxThreads) {
      idsToDelete.push(thread.id);
    }
    unpinnedSeen += 1;
  }

  return idsToDelete;
}

export async function pruneChatHistory(
  maxThreads = DEFAULT_MAX_THREADS,
  maxAgeDays = DEFAULT_MAX_AGE_DAYS,
): Promise<number> {
  const db = getDb();
  if (!db) return 0;

  const allThreads = await db.threads.orderBy("updatedAt").reverse().toArray();
  const targetIds = selectThreadIdsToPrune(allThreads, maxThreads, maxAgeDays);
  if (targetIds.length === 0) return 0;

  await db.transaction("rw", db.threads, db.messages, db.payloads, async () => {
    await db.threads.bulkDelete(targetIds);
    await db.messages.where("threadId").anyOf(targetIds).delete();
    await db.payloads.where("threadId").anyOf(targetIds).delete();
  });

  return targetIds.length;
}

export async function listThreads(): Promise<ChatThreadRecord[]> {
  const db = getDb();
  if (!db) return [];
  try {
    const raw = await db.threads.orderBy("updatedAt").reverse().toArray();
    return sortThreadRecords(raw);
  } catch {
    return [];
  }
}

/**
 * Searches local IndexedDB thread titles, domains, message contents, and compact
 * payload summaries case-insensitively without sending history to the server.
 */
export async function searchThreadIds(query: string): Promise<string[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const db = getDb();
  if (!db) return [];

  try {
    const matched = new Set<string>();
    const threads = await db.threads.toArray();
    for (const t of threads) {
      if (
        t.title.toLowerCase().includes(q) ||
        (t.lastDomainLabel?.toLowerCase().includes(q) ?? false)
      ) {
        matched.add(t.id);
      }
    }
    await db.messages.each((m) => {
      if (matched.has(m.threadId)) return;
      if (
        m.content.toLowerCase().includes(q) ||
        (m.payloadSummary?.toLowerCase().includes(q) ?? false)
      ) {
        matched.add(m.threadId);
      }
    });
    return [...matched];
  } catch {
    return [];
  }
}

export async function loadThreadSnapshot(
  threadId: string,
): Promise<LoadedThreadSnapshot | null> {
  const db = getDb();
  if (!db) return null;

  try {
    const thread = await db.threads.get(threadId);
    if (!thread) return null;

    const [rawMessages, rawPayloads] = await Promise.all([
      db.messages.where("threadId").equals(threadId).sortBy("order"),
      db.payloads.where("threadId").equals(threadId).toArray(),
    ]);

    const payloadByMessageId = new Map<string, AgentResponsePayload>();
    for (const rec of rawPayloads) {
      const clean = sanitizeStoredPayload(rec.payload);
      if (clean) {
        payloadByMessageId.set(rec.messageId, clean);
      }
    }

    const messages: ChatMessage[] = rawMessages.map((m) => {
      const payload = payloadByMessageId.get(m.id);
      return {
        id: m.id,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt,
        ...(m.isError ? { isError: true } : {}),
        ...(m.role === "assistant" && (m.feedback === "like" || m.feedback === "dislike")
          ? { feedback: m.feedback }
          : {}),
        ...(payload ? { payload } : {}),
      };
    });

    const validActiveId =
      thread.activeMessageId &&
      messages.some((m) => m.id === thread.activeMessageId && Boolean(m.payload))
        ? thread.activeMessageId
        : [...messages].reverse().find((m) => m.role === "assistant" && Boolean(m.payload))
            ?.id ?? null;

    const activeResultTab =
      thread.activeResultTab && VALID_PREFERRED_TABS.has(thread.activeResultTab)
        ? thread.activeResultTab
        : null;

    return {
      thread,
      messages,
      activeMessageId: validActiveId,
      activeResultTab,
      historyToken: readOptionalString(thread.historyToken, MAX_HISTORY_TOKEN_CHARS) ?? null,
    };
  } catch {
    return null;
  }
}

async function writeThreadSnapshotTransaction(
  db: AllstatsChatDatabase,
  input: SaveThreadSnapshotInput,
): Promise<ChatThreadRecord> {
  const now = Date.now();
  const existing = await db.threads.get(input.threadId);
  const title = input.title?.trim()
    ? input.title.trim().slice(0, 80)
    : existing?.title && existing.title !== "Pencarian Baru"
      ? existing.title
      : deriveThreadTitle(input.messages);

  const messageRecords: ChatMessageRecord[] = [];
  const payloadRecords: ChatPayloadRecord[] = [];
  let resultCount = 0;

  input.messages.forEach((msg, index) => {
    const hasPayload = Boolean(msg.role === "assistant" && msg.payload);
    if (hasPayload && msg.payload) {
      resultCount += 1;
      payloadRecords.push({
        messageId: msg.id,
        threadId: input.threadId,
        payload: msg.payload,
        savedAt: now,
      });
    }
    messageRecords.push({
      id: msg.id,
      threadId: input.threadId,
      role: msg.role,
      content: msg.content,
      createdAt: msg.createdAt,
      order: index,
      ...(msg.isError ? { isError: true } : {}),
      ...(msg.role === "assistant" && (msg.feedback === "like" || msg.feedback === "dislike")
        ? { feedback: msg.feedback }
        : {}),
      ...(hasPayload ? { hasPayload: true } : {}),
      ...(hasPayload && msg.payload
        ? { payloadSummary: summarizePayloadCompact(msg.payload) }
        : {}),
    });
  });

  const lastDomainLabel = deriveLastDomainLabel(input.messages) ?? existing?.lastDomainLabel;
  const activeResultTab = input.activeResultTab ?? existing?.activeResultTab;
  const threadRecord: ChatThreadRecord = {
    id: input.threadId,
    title,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    messageCount: messageRecords.length,
    resultCount,
    ...(existing?.isPinned ? { isPinned: true } : {}),
    ...(existing?.isPinned && typeof existing.pinnedAt === "number"
      ? { pinnedAt: existing.pinnedAt }
      : {}),
    ...(lastDomainLabel ? { lastDomainLabel } : {}),
    ...(input.activeMessageId ? { activeMessageId: input.activeMessageId } : {}),
    ...(activeResultTab ? { activeResultTab } : {}),
    ...(input.historyToken
      ? { historyToken: input.historyToken.slice(0, MAX_HISTORY_TOKEN_CHARS) }
      : {}),
  };

  await db.transaction("rw", db.threads, db.messages, db.payloads, async () => {
    await db.threads.put(threadRecord);
    await db.messages.where("threadId").equals(input.threadId).delete();
    if (messageRecords.length > 0) {
      await db.messages.bulkPut(messageRecords);
    }
    const existingPayloadKeys = (await db.payloads
      .where("threadId")
      .equals(input.threadId)
      .primaryKeys()) as string[];
    const existingSet = new Set(existingPayloadKeys);
    const nextSet = new Set(payloadRecords.map((p) => p.messageId));
    const removedKeys = existingPayloadKeys.filter((k) => !nextSet.has(k));
    if (removedKeys.length > 0) {
      await db.payloads.bulkDelete(removedKeys);
    }
    const newPayloads = payloadRecords.filter((p) => !existingSet.has(p.messageId));
    if (newPayloads.length > 0) {
      await db.payloads.bulkPut(newPayloads);
    }
  });

  return threadRecord;
}

export async function saveThreadSnapshot(
  input: SaveThreadSnapshotInput,
): Promise<{ saved: boolean; quotaRecovered?: boolean; thread?: ChatThreadRecord }> {
  const db = getDb();
  if (!db) return { saved: false };
  if (input.messages.length === 0) return { saved: false };

  void requestPersistentStorageOnce();

  try {
    const thread = await writeThreadSnapshotTransaction(db, input);
    notifyChatHistoryChange("updated", input.threadId);
    return { saved: true, thread };
  } catch (err) {
    if (!isQuotaExceededError(err)) {
      return { saved: false };
    }
    // Emergency LRU prune: remove oldest 30% of threads (keep at least 5 recent) and retry once
    try {
      const existingCount = await db.threads.count();
      const targetCap = Math.max(5, Math.floor(existingCount * 0.7));
      await pruneChatHistory(targetCap, 14);
      const thread = await writeThreadSnapshotTransaction(db, input);
      notifyChatHistoryChange("updated", input.threadId);
      return { saved: true, quotaRecovered: true, thread };
    } catch {
      return { saved: false };
    }
  }
}

export async function updateThreadResultView(
  threadId: string,
  activeMessageId: string | null,
  activeResultTab: AgentPreferredTab,
): Promise<void> {
  const db = getDb();
  if (!db || !threadId) return;
  try {
    await db.threads.update(threadId, {
      ...(activeMessageId ? { activeMessageId } : {}),
      activeResultTab,
    });
  } catch {
    // Ignore non-critical view state persistence errors
  }
}

export async function togglePinThread(threadId: string): Promise<boolean | null> {
  const db = getDb();
  if (!db || !threadId) return null;
  const existing = await db.threads.get(threadId);
  if (!existing) return null;

  const nextPinned = !Boolean(existing.isPinned);
  await db.threads.update(threadId, {
    isPinned: nextPinned,
    pinnedAt: nextPinned ? Date.now() : undefined,
  });
  notifyChatHistoryChange("updated", threadId);
  return nextPinned;
}

export async function deleteThread(threadId: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  await db.transaction("rw", db.threads, db.messages, db.payloads, async () => {
    await db.threads.delete(threadId);
    await db.messages.where("threadId").equals(threadId).delete();
    await db.payloads.where("threadId").equals(threadId).delete();
  });
  notifyChatHistoryChange("deleted", threadId);
}

export async function clearAllThreads(): Promise<void> {
  const db = getDb();
  if (!db) return;
  await db.transaction("rw", db.threads, db.messages, db.payloads, async () => {
    await db.threads.clear();
    await db.messages.clear();
    await db.payloads.clear();
  });
  notifyChatHistoryChange("cleared");
}

/**
 * One-time migration from legacy single-thread localStorage (`allstats-chat-history-v1`)
 * into IndexedDB so returning users keep their existing conversation seamlessly.
 */
export async function migrateLegacyLocalStorage(): Promise<string | null> {
  if (typeof localStorage === "undefined") return null;
  const db = getDb();
  if (!db) return null;

  try {
    const raw = localStorage.getItem(LEGACY_CHAT_STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as unknown;
    localStorage.removeItem(LEGACY_CHAT_STORAGE_KEY);

    if (!isPlainRecord(parsed)) return null;
    if (parsed.version !== LEGACY_CHAT_STORAGE_VERSION) return null;
    if (!Array.isArray(parsed.messages)) return null;

    const cleanMessages = parsed.messages
      .map(sanitizeStoredMessage)
      .filter((m): m is ChatMessage => m !== null);
    if (cleanMessages.length === 0) return null;

    const threadId = createThreadId();
    const activeId =
      typeof parsed.activeMessageId === "string" &&
      cleanMessages.some((m) => m.id === parsed.activeMessageId)
        ? parsed.activeMessageId
        : [...cleanMessages].reverse().find((m) => m.role === "assistant" && m.payload)?.id ??
          null;
    const historyToken = readOptionalString(parsed.historyToken, MAX_HISTORY_TOKEN_CHARS) ?? null;

    const res = await saveThreadSnapshot({
      threadId,
      messages: cleanMessages,
      activeMessageId: activeId,
      historyToken,
    });

    return res.saved ? threadId : null;
  } catch {
    try {
      localStorage.removeItem(LEGACY_CHAT_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
    return null;
  }
}

/** Exposed for isolated unit testing with custom Dexie database names. */
export function _resetChatDbForTest(dbName?: string): AllstatsChatDatabase | null {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  persistenceRequested = false;
  if (dbName && isIndexedDbAvailable()) {
    dbInstance = new AllstatsChatDatabase(dbName);
    return dbInstance;
  }
  return null;
}
