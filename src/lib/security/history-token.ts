import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

export interface SignedHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ConversationWorkingMemory {
  activeDomainId?: string;
  activeDomainName?: string;
  activeYears?: string[];
  activeTopic?: string;
  activeIndicators?: string[];
  recentTableIds?: string[];
  topicSummary?: string;
}

export interface VerifiedHistorySession {
  turns: SignedHistoryTurn[];
  memory?: ConversationWorkingMemory;
}

const HISTORY_TOKEN_ISSUER = "allstats-desk";
const HISTORY_TOKEN_TTL = "24h";
const MAX_SIGNED_MESSAGES = 6; // Last 3 conversation turns (user + assistant)
const MAX_TURN_CONTENT_LENGTH = 2000;
const MAX_TOKEN_CHAR_LENGTH = 32_768;

const signedTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(MAX_TURN_CONTENT_LENGTH),
});

const workingMemorySchema = z
  .object({
    activeDomainId: z.string().regex(/^(?:all|\d{4})$/).optional(),
    activeDomainName: z.string().min(1).max(120).optional(),
    activeYears: z.array(z.string().regex(/^(?:19|20)\d{2}$/)).max(4).optional(),
    activeTopic: z.string().min(1).max(120).optional(),
    activeIndicators: z.array(z.string().min(1).max(80)).max(5).optional(),
    recentTableIds: z.array(z.string().min(1).max(80)).max(5).optional(),
    topicSummary: z.string().min(1).max(320).optional(),
  })
  .strict();

const signedPayloadSchema = z.object({
  turns: z.array(signedTurnSchema).max(MAX_SIGNED_MESSAGES),
  memory: workingMemorySchema.optional(),
});

let ephemeralSigningKey: Uint8Array | null = null;

function getSigningKey(): Uint8Array {
  const secret = process.env.SESSION_HMAC_SECRET?.trim();
  if (secret && secret.length > 0) {
    return new Uint8Array(createHash("sha256").update(secret).digest());
  }
  if (!ephemeralSigningKey) {
    ephemeralSigningKey = new Uint8Array(randomBytes(32));
  }
  return ephemeralSigningKey;
}

function sanitizeTurnsForSigning(
  turns: ReadonlyArray<{ role: string; content: string }>,
): SignedHistoryTurn[] {
  const cleaned: SignedHistoryTurn[] = [];
  for (const turn of turns) {
    if (turn.role !== "user" && turn.role !== "assistant") continue;
    const content =
      typeof turn.content === "string"
        ? turn.content.trim().slice(0, MAX_TURN_CONTENT_LENGTH)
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

function sanitizeWorkingMemory(
  memory?: ConversationWorkingMemory | null,
): ConversationWorkingMemory | undefined {
  if (!memory || typeof memory !== "object") return undefined;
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

  const next: ConversationWorkingMemory = {
    ...(activeDomainId ? { activeDomainId } : {}),
    ...(activeDomainName ? { activeDomainName } : {}),
    ...(activeYears ? { activeYears } : {}),
    ...(activeTopic ? { activeTopic } : {}),
    ...(activeIndicators ? { activeIndicators } : {}),
    ...(recentTableIds ? { recentTableIds } : {}),
    ...(topicSummary ? { topicSummary } : {}),
  };

  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Signs the last 3 conversation turns (up to 6 messages) plus compact structured
 * working memory into a HS256 JWS with a 24-hour expiration.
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

  try {
    const { payload } = await jwtVerify(trimmed, getSigningKey(), {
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
    return null;
  }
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
