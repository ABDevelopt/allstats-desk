import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

export interface SignedHistoryTurn {
  role: "user" | "assistant";
  content: string;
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

const signedPayloadSchema = z.object({
  turns: z.array(signedTurnSchema).max(MAX_SIGNED_MESSAGES),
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

/**
 * Signs the last 3 conversation turns (up to 6 messages) into a compact HS256 JWS
 * with a 24-hour expiration.
 */
export async function signHistoryToken(
  turns: ReadonlyArray<{ role: string; content: string }>,
): Promise<string> {
  const sanitized = sanitizeTurnsForSigning(turns);
  return new SignJWT({ turns: sanitized })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(HISTORY_TOKEN_ISSUER)
    .setIssuedAt()
    .setExpirationTime(HISTORY_TOKEN_TTL)
    .sign(getSigningKey());
}

/**
 * Verifies a compact HS256 history token and returns the signed turns if valid,
 * or `null` if missing, malformed, expired, or forged.
 */
export async function verifyHistoryToken(
  token: unknown,
): Promise<SignedHistoryTurn[] | null> {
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
    return parsed.data.turns;
  } catch {
    return null;
  }
}
