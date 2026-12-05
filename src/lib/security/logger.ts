import { createHmac, randomBytes } from "node:crypto";
import pino, { type Logger } from "pino";

let ephemeralHashSecret: string | null = null;

function getDailyIpHashSecret(): string {
  const configured = process.env.SESSION_HMAC_SECRET?.trim();
  const base =
    configured && configured.length > 0
      ? configured
      : (ephemeralHashSecret ??= randomBytes(32).toString("hex"));
  const utcDate = new Date().toISOString().slice(0, 10);
  return `${base}:ip-hash:${utcDate}`;
}

/**
 * Structured JSON logger writing directly to stdout (no worker transport)
 * for CloudLinux/Phusion Passenger and Next.js server compatibility.
 */
export const logger: Logger = pino({
  level:
    process.env.LOG_LEVEL ??
    (process.env.NODE_ENV === "test" || process.env.VITEST ? "silent" : "info"),
  base: {
    service: "allstats-desk",
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "headers.authorization",
      "headers.cookie",
      "*.authorization",
      "*.cookie",
      "*.apiKey",
      "*.api_key",
      "*.key",
      "*.token",
      "*.historyToken",
      "*.secret",
      "*.password",
    ],
    censor: "[REDACTED]",
  },
});

/**
 * Produces a daily-rotated HMAC-SHA256 pseudonymized hash of a client IP
 * address for privacy-preserving operational logging (UU PDP compliant).
 */
export function hashClientIp(ip: string): string {
  const normalized = ip.trim() || "unknown";
  return createHmac("sha256", getDailyIpHashSecret())
    .update(normalized)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Creates a request-scoped child logger with correlation ID and hashed IP.
 */
export function createRequestLogger(bindings: {
  requestId?: string | null;
  route?: string;
  ip?: string;
}): Logger {
  return logger.child({
    ...(bindings.requestId ? { requestId: bindings.requestId } : {}),
    ...(bindings.route ? { route: bindings.route } : {}),
    ...(bindings.ip ? { ipHash: hashClientIp(bindings.ip) } : {}),
  });
}
