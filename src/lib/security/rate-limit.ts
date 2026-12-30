import ipaddr from "ipaddr.js";
import { NextResponse } from "next/server";
import pLimit from "p-limit";
import { RateLimiterMemory, type RateLimiterRes } from "rate-limiter-flexible";

export type RateLimitPreset =
  | "chatMinute"
  | "chatHour"
  | "pdfPreview"
  | "pdfText"
  | "cover"
  | "dynamic"
  | "export"
  | "ontology"
  | "adminAuth"
  | "telemetry";

interface RateLimitConfig {
  points: number;
  duration: number;
  keyPrefix: string;
}

const PRESET_CONFIGS: Record<RateLimitPreset, RateLimitConfig> = {
  chatMinute: { points: 10, duration: 60, keyPrefix: "rl:chat:m" },
  chatHour: { points: 60, duration: 3600, keyPrefix: "rl:chat:h" },
  pdfPreview: { points: 20, duration: 60, keyPrefix: "rl:pdf:preview" },
  pdfText: { points: 6, duration: 60, keyPrefix: "rl:pdf:text" },
  cover: { points: 60, duration: 60, keyPrefix: "rl:cover" },
  dynamic: { points: 30, duration: 60, keyPrefix: "rl:dynamic" },
  export: { points: 20, duration: 60, keyPrefix: "rl:export" },
  ontology: { points: 60, duration: 60, keyPrefix: "rl:ontology" },
  adminAuth: { points: 5, duration: 60, keyPrefix: "rl:admin:auth" },
  telemetry: { points: 30, duration: 60, keyPrefix: "rl:telemetry" },
};

function createLimiters(): Record<RateLimitPreset, RateLimiterMemory> {
  return {
    chatMinute: new RateLimiterMemory(PRESET_CONFIGS.chatMinute),
    chatHour: new RateLimiterMemory(PRESET_CONFIGS.chatHour),
    pdfPreview: new RateLimiterMemory(PRESET_CONFIGS.pdfPreview),
    pdfText: new RateLimiterMemory(PRESET_CONFIGS.pdfText),
    cover: new RateLimiterMemory(PRESET_CONFIGS.cover),
    dynamic: new RateLimiterMemory(PRESET_CONFIGS.dynamic),
    export: new RateLimiterMemory(PRESET_CONFIGS.export),
    ontology: new RateLimiterMemory(PRESET_CONFIGS.ontology),
    adminAuth: new RateLimiterMemory(PRESET_CONFIGS.adminAuth),
    telemetry: new RateLimiterMemory(PRESET_CONFIGS.telemetry),
  };
}

let limiters: Record<RateLimitPreset, RateLimiterMemory> = createLimiters();

/** Concurrency limiters to protect upstream quotas and server memory. */
export const chatConcurrencyLimit = pLimit(6);
export const pdfConcurrencyLimit = pLimit(3);

function extractValidIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Strip optional brackets for IPv6 literals like [::1]
  const unwrapped =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;
  return ipaddr.isValid(unwrapped) ? unwrapped : null;
}

function getRightmostForwardedIp(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const parts = headerValue.split(",");
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const candidate = extractValidIp(parts[i]);
    if (candidate) return candidate;
  }
  return null;
}

/**
 * Resolves the client IP address according to `TRUST_PROXY`:
 * - `cloudflare`: trusts `CF-Connecting-IP` (fallback: rightmost `X-Forwarded-For`)
 * - `single-proxy`: trusts rightmost `X-Forwarded-For` (fallback: `X-Real-IP`)
 * - `none` (default): ignores spoofable proxy headers and returns `"direct"`
 */
export function getClientIp(req: Request): string {
  const mode = (process.env.TRUST_PROXY ?? "none").trim().toLowerCase();

  if (mode === "cloudflare") {
    const cfIp = extractValidIp(req.headers.get("cf-connecting-ip"));
    if (cfIp) return cfIp;
    const xffIp = getRightmostForwardedIp(req.headers.get("x-forwarded-for"));
    if (xffIp) return xffIp;
    return "unknown";
  }

  if (mode === "single-proxy") {
    const xffIp = getRightmostForwardedIp(req.headers.get("x-forwarded-for"));
    if (xffIp) return xffIp;
    const realIp = extractValidIp(req.headers.get("x-real-ip"));
    if (realIp) return realIp;
    return "unknown";
  }

  return "direct";
}

function isRateLimiterRes(value: unknown): value is RateLimiterRes {
  return (
    typeof value === "object" &&
    value !== null &&
    "msBeforeNext" in value &&
    typeof (value as RateLimiterRes).msBeforeNext === "number"
  );
}

/**
 * Enforces one or more rate limit presets for the incoming request.
 * Returns a 429 `NextResponse` with `Retry-After` when exceeded, or `null` if allowed.
 */
export async function checkRateLimit(
  req: Request,
  preset: RateLimitPreset | RateLimitPreset[],
  keyOverride?: string,
): Promise<NextResponse | null> {
  if (process.env.DISABLE_RATE_LIMIT === "1") {
    return null;
  }

  const key = keyOverride?.trim() || getClientIp(req);
  const presets = Array.isArray(preset) ? preset : [preset];

  for (const name of presets) {
    const limiter = limiters[name];
    try {
      await limiter.consume(key, 1);
    } catch (err) {
      const msBeforeNext = isRateLimiterRes(err) ? err.msBeforeNext : 60_000;
      const retryAfter = Math.max(1, Math.ceil(msBeforeNext / 1000));
      return NextResponse.json(
        {
          error:
            "Terlalu banyak permintaan. Silakan tunggu beberapa saat sebelum mencoba lagi.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfter),
            "Cache-Control": "no-store",
          },
        },
      );
    }
  }

  return null;
}

/**
 * Resets all in-memory rate limit buckets. Intended for unit tests.
 */
export function resetRateLimitersForTest(): void {
  limiters = createLimiters();
}

export type ReadJsonResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse };

/**
 * Reads a JSON request body with a hard streaming byte limit before JSON.parse.
 * Returns 413 if the body exceeds `maxBytes`, or 400 if the JSON is malformed.
 */
export async function readJsonWithLimit<T = unknown>(
  req: Request,
  maxBytes: number,
): Promise<ReadJsonResult<T>> {
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Ukuran permintaan melebihi batas yang diizinkan." },
          { status: 413 },
        ),
      };
    }
  }

  let rawText = "";

  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return {
            ok: false,
            response: NextResponse.json(
              { error: "Ukuran permintaan melebihi batas yang diizinkan." },
              { status: 413 },
            ),
          };
        }
        chunks.push(value);
      }
    } catch {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Format JSON permintaan tidak valid." },
          { status: 400 },
        ),
      };
    } finally {
      reader.releaseLock();
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawText = new TextDecoder("utf-8", { fatal: false }).decode(combined);
  } else {
    try {
      rawText = await req.text();
    } catch {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Format JSON permintaan tidak valid." },
          { status: 400 },
        ),
      };
    }
    if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Ukuran permintaan melebihi batas yang diizinkan." },
          { status: 413 },
        ),
      };
    }
  }

  try {
    const parsed = JSON.parse(rawText) as T;
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Format JSON permintaan tidak valid." },
        { status: 400 },
      ),
    };
  }
}
