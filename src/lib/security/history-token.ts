import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

export interface SignedHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface RecentTopicMemory {
  topic: string;
  domainId?: string;
  domainName?: string;
  years?: string[];
  recentTableIds?: string[];
  updatedAt?: number;
}

export interface ConversationWorkingMemory {
  pendingData?: z.infer<typeof pendingDataSchema>;
  comparisonDomainIds?: string[];
  activeDomainId?: string;
  activeDomainName?: string;
  activeYears?: string[];
  activeTopic?: string;
  activeIndicators?: string[];
  recentTableIds?: string[];
  topicSummary?: string;
  recentTopics?: RecentTopicMemory[];
}

export interface VerifiedHistorySession {
  turns: SignedHistoryTurn[];
  memory?: ConversationWorkingMemory;
}

const HISTORY_TOKEN_ISSUER = "allstats-desk";
// Matches IndexedDB default thread retention (30 days) so reopened threads retain signed working memory.
const HISTORY_TOKEN_TTL = "30d";
const MAX_SIGNED_MESSAGES = 6; // Last 3 conversation turns (user + assistant)
const MAX_TURN_CONTENT_LENGTH = 2000;
const MAX_SIGNED_ASSISTANT_LENGTH = 1000;
const MAX_TOKEN_CHAR_LENGTH = 32_768;
const MAX_RECENT_TOPICS = 3;

const signedTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(MAX_TURN_CONTENT_LENGTH),
});

const recentTopicSchema = z
  .object({
    topic: z.string().min(1).max(120),
    domainId: z.string().regex(/^(?:all|\d{4})$/).optional(),
    domainName: z.string().min(1).max(120).optional(),
    years: z.array(z.string().regex(/^(?:19|20)\d{2}$/)).max(4).optional(),
    recentTableIds: z.array(z.string().min(1).max(80)).max(3).optional(),
    updatedAt: z.number().int().positive().optional(),
  })
  .strict();

const pendingDataSchema = z.object({
  concept: z.string().max(80),
  region: z.string().max(120).optional(),
  frequency: z.string().max(24).optional(),
  basis: z.string().max(40).optional(),
  year: z.string().max(4).optional(),
  period: z.string().max(24).optional(),
  latest: z.boolean().optional(),
}).strict();

const workingMemorySchema = z
  .object({
    pendingData: pendingDataSchema.optional(),
    comparisonDomainIds: z.array(z.string().regex(/^\d{4}$/)).min(2).max(4).optional(),
    activeDomainId: z.string().regex(/^(?:all|\d{4})$/).optional(),
    activeDomainName: z.string().min(1).max(120).optional(),
    activeYears: z.array(z.string().regex(/^(?:19|20)\d{2}$/)).max(4).optional(),
    activeTopic: z.string().min(1).max(120).optional(),
    activeIndicators: z.array(z.string().min(1).max(80)).max(5).optional(),
    recentTableIds: z.array(z.string().min(1).max(80)).max(5).optional(),
    topicSummary: z.string().min(1).max(320).optional(),
    recentTopics: z.array(recentTopicSchema).max(MAX_RECENT_TOPICS).optional(),
  })
  .strict();

const signedPayloadSchema = z.object({
  turns: z.array(signedTurnSchema).max(MAX_SIGNED_MESSAGES),
  memory: workingMemorySchema.optional(),
});

let ephemeralSigningKey: Uint8Array | null = null;
let warnedMissingSecret = false;

function deriveSigningKey(secret: string): Uint8Array {
  return new Uint8Array(createHash("sha256").update(secret).digest());
}

function getSigningKey(): Uint8Array {
  const secret = process.env.SESSION_HMAC_SECRET?.trim();
  if (secret && secret.length > 0) {
    return deriveSigningKey(secret);
  }
  if (!warnedMissingSecret && process.env.NODE_ENV === "production") {
    warnedMissingSecret = true;
    console.warn(
      "[history-token] SESSION_HMAC_SECRET belum disetel; token riwayat akan tidak valid setelah server restart.",
    );
  }
  if (!ephemeralSigningKey) {
    ephemeralSigningKey = new Uint8Array(randomBytes(32));
  }
  return ephemeralSigningKey;
}

function getVerificationKeys(): Uint8Array[] {
  const keys: Uint8Array[] = [getSigningKey()];
  const prevRaw = process.env.SESSION_HMAC_SECRET_PREVIOUS?.trim();
  if (prevRaw) {
    for (const part of prevRaw.split(",")) {
      const trimmed = part.trim();
      if (trimmed) keys.push(deriveSigningKey(trimmed));
    }
  }
  return keys;
}

/**
 * Strips trailing citation boilerplate blocks (e.g. `### Sumber BPS` or standalone
 * `Sumber:` lines/lists) without truncating unrelated prose that follows a blank line.
 */
export function stripTrailingSourceSection(content: string): string {
  return content
    .replace(/\n{1,2}#{1,4}\s*Sumber(?:\s+Resmi)?\s+BPS\b[\s\S]*?(?=\n#{1,4}\s|$)/gi, "")
    .replace(
      /\n{1,2}(?:\*\*)?Sumber(?:\s+(?:Resmi\s+)?BPS)?(?::\*\*|\*\*:|:)[^\n]*(?:\n[ \t]*[-*•][^\n]*)*(?=\n{2,}|$)/gi,
      "",
    )
    .trim();
}

function compactAssistantTurnForToken(raw: string): string {
  const base = stripTrailingSourceSection(raw) || raw.trim();
  return base.slice(0, MAX_SIGNED_ASSISTANT_LENGTH);
}

function sanitizeTurnsForSigning(
  turns: ReadonlyArray<{ role: string; content: string }>,
): SignedHistoryTurn[] {
  const cleaned: SignedHistoryTurn[] = [];
  for (const turn of turns) {
    if (turn.role !== "user" && turn.role !== "assistant") continue;
    const content =
      typeof turn.content === "string"
        ? turn.role === "assistant"
          ? compactAssistantTurnForToken(turn.content)
          : turn.content.trim().slice(0, MAX_TURN_CONTENT_LENGTH)
        : "";
    if (!content) continue;
    cleaned.push({ role: turn.role, content });
  }
  return cleaned.slice(-MAX_SIGNED_MESSAGES);
}

function sanitizeStringList(
  values: ReadonlyArray<string> | undefined,
  maxItems: number,
  maxLen: number,
  pattern?: RegExp,
): string[] | undefined {
  if (!Array.isArray(values) || values.length === 0) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const cleaned = raw.trim().slice(0, maxLen);
    if (!cleaned) continue;
    if (pattern && !pattern.test(cleaned)) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeRecentTopics(
  topics: ReadonlyArray<RecentTopicMemory> | undefined,
): RecentTopicMemory[] | undefined {
  if (!Array.isArray(topics) || topics.length === 0) return undefined;
  const seen = new Set<string>();
  const out: RecentTopicMemory[] = [];
  for (const entry of topics) {
    if (!entry || typeof entry !== "object") continue;
    const topic =
      typeof entry.topic === "string" ? entry.topic.trim().slice(0, 120) : "";
    if (!topic) continue;
    const key = topic.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const domainId =
      typeof entry.domainId === "string" && /^(?:all|\d{4})$/.test(entry.domainId.trim())
        ? entry.domainId.trim()
        : undefined;
    const domainName =
      typeof entry.domainName === "string" && entry.domainName.trim()
        ? entry.domainName.trim().slice(0, 120)
        : undefined;
    const years = sanitizeStringList(entry.years, 4, 4, /^(?:19|20)\d{2}$/);
    const recentTableIds = sanitizeStringList(entry.recentTableIds, 3, 80);
    const updatedAt =
      typeof entry.updatedAt === "number" && Number.isInteger(entry.updatedAt) && entry.updatedAt > 0
        ? entry.updatedAt
        : undefined;

    out.push({
      topic,
      ...(domainId ? { domainId } : {}),
      ...(domainName ? { domainName } : {}),
      ...(years ? { years } : {}),
      ...(recentTableIds ? { recentTableIds } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    });
    if (out.length >= MAX_RECENT_TOPICS) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizePendingData(
  raw: ConversationWorkingMemory["pendingData"],
): ConversationWorkingMemory["pendingData"] {
  if (!raw || typeof raw !== "object") return undefined;
  const concept =
    typeof raw.concept === "string" ? raw.concept.trim().slice(0, 80) : "";
  if (!concept) return undefined;
  const region =
    typeof raw.region === "string" && raw.region.trim()
      ? raw.region.trim().slice(0, 120)
      : undefined;
  const frequency =
    typeof raw.frequency === "string" && raw.frequency.trim()
      ? raw.frequency.trim().slice(0, 24)
      : undefined;
  const basis =
    typeof raw.basis === "string" && raw.basis.trim()
      ? raw.basis.trim().slice(0, 40)
      : undefined;
  const year =
    typeof raw.year === "string" && /^(?:19|20)\d{2}$/.test(raw.year.trim())
      ? raw.year.trim()
      : undefined;
  const period =
    typeof raw.period === "string" && raw.period.trim()
      ? raw.period.trim().slice(0, 24)
      : undefined;
  const latest = typeof raw.latest === "boolean" ? raw.latest : undefined;

  return {
    concept,
    ...(region ? { region } : {}),
    ...(frequency ? { frequency } : {}),
    ...(basis ? { basis } : {}),
    ...(year ? { year } : {}),
    ...(period ? { period } : {}),
    ...(latest !== undefined ? { latest } : {}),
  };
}

function sanitizeWorkingMemory(
  memory?: ConversationWorkingMemory | null,
): ConversationWorkingMemory | undefined {
  if (!memory || typeof memory !== "object") return undefined;
  const pendingData = sanitizePendingData(memory.pendingData);
  const activeDomainId =
    typeof memory.activeDomainId === "string" &&
    /^(?:all|\d{4})$/.test(memory.activeDomainId.trim())
      ? memory.activeDomainId.trim()
      : undefined;
  const activeDomainName =
    typeof memory.activeDomainName === "string" && memory.activeDomainName.trim()
      ? memory.activeDomainName.trim().slice(0, 120)
      : undefined;
  const activeYears = sanitizeStringList(memory.activeYears, 4, 4, /^(?:19|20)\d{2}$/);
  const activeTopic =
    typeof memory.activeTopic === "string" && memory.activeTopic.trim()
      ? memory.activeTopic.trim().slice(0, 120)
      : undefined;
  const activeIndicators = sanitizeStringList(memory.activeIndicators, 5, 80);
  const recentTableIds = sanitizeStringList(memory.recentTableIds, 5, 80);
  const topicSummary =
    typeof memory.topicSummary === "string" && memory.topicSummary.trim()
      ? memory.topicSummary.trim().slice(0, 320)
      : undefined;
  const recentTopics = sanitizeRecentTopics(memory.recentTopics);
  const comparisonDomainIds = sanitizeStringList(memory.comparisonDomainIds, 4, 4, /^\d{4}$/);

  const next: ConversationWorkingMemory = {
    ...(pendingData ? { pendingData } : {}),
    ...(comparisonDomainIds && comparisonDomainIds.length >= 2 ? { comparisonDomainIds } : {}),
    ...(activeDomainId ? { activeDomainId } : {}),
    ...(activeDomainName ? { activeDomainName } : {}),
    ...(activeYears ? { activeYears } : {}),
    ...(activeTopic ? { activeTopic } : {}),
    ...(activeIndicators ? { activeIndicators } : {}),
    ...(recentTableIds ? { recentTableIds } : {}),
    ...(topicSummary ? { topicSummary } : {}),
    ...(recentTopics ? { recentTopics } : {}),
  };

  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Signs the last 3 conversation turns (up to 6 messages) plus compact structured
 * working memory into a HS256 JWS with a 30-day expiration aligned with IndexedDB retention.
 */
export async function signHistoryToken(
  turns: ReadonlyArray<{ role: string; content: string }>,
  memory?: ConversationWorkingMemory | null,
): Promise<string> {
  const sanitized = sanitizeTurnsForSigning(turns);
  const sanitizedMemory = sanitizeWorkingMemory(memory);
  return new SignJWT({
    turns: sanitized,
    ...(sanitizedMemory ? { memory: sanitizedMemory } : {}),
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(HISTORY_TOKEN_ISSUER)
    .setIssuedAt()
    .setExpirationTime(HISTORY_TOKEN_TTL)
    .sign(getSigningKey());
}

/**
 * Verifies a compact HS256 history token and returns both the signed turns and
 * structured working memory, or `null` if missing, malformed, expired, or forged.
 */
export async function verifyHistorySession(
  token: unknown,
): Promise<VerifiedHistorySession | null> {
  if (typeof token !== "string") return null;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > MAX_TOKEN_CHAR_LENGTH) return null;

  const verifyKeys = getVerificationKeys();
  for (const key of verifyKeys) {
    try {
      const { payload } = await jwtVerify(trimmed, key, {
        algorithms: ["HS256"],
        issuer: HISTORY_TOKEN_ISSUER,
      });
      const parsed = signedPayloadSchema.safeParse(payload);
      if (!parsed.success) return null;
      return {
        turns: parsed.data.turns,
        ...(parsed.data.memory ? { memory: parsed.data.memory } : {}),
      };
    } catch {
      // Try next configured key (supports zero-downtime secret rotation)
    }
  }
  return null;
}

/**
 * Verifies a compact HS256 history token and returns the signed turns if valid,
 * or `null` if missing, malformed, expired, or forged.
 */
export async function verifyHistoryToken(
  token: unknown,
): Promise<SignedHistoryTurn[] | null> {
  const session = await verifyHistorySession(token);
  return session ? session.turns : null;
}
