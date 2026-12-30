/**
 * Fail-closed authentication & stealth guard for internal admin endpoints.
 *
 * Security invariants:
 * - Disabled by default: returns 404 unless `ADMIN_ENABLED === "true"` AND `ADMIN_ACCESS_KEY` is non-empty.
 * - Optional IP/CIDR allowlist via `ADMIN_ALLOWED_IPS` (comma-separated) evaluated with `ipaddr.js`.
 * - Session cookie (`HttpOnly`, `SameSite=Strict`, `Secure` in production) signed with `jose`
 *   using a key derived from `ADMIN_ACCESS_KEY`.
 * - Zero hardcoded secrets.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import ipaddr from "ipaddr.js";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getClientIp } from "./rate-limit";

export const ADMIN_COOKIE_NAME = "allstats_admin_session";
const ADMIN_JWT_ISSUER = "allstats-desk-admin";
const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours

export function isAdminEnabled(): boolean {
  return (
    process.env.ADMIN_ENABLED?.trim().toLowerCase() === "true" &&
    getAdminAccessKey().length >= 8
  );
}

export function getAdminAccessKey(): string {
  return process.env.ADMIN_ACCESS_KEY?.trim() ?? "";
}

function getSigningSecret(): Uint8Array {
  return createHash("sha256")
    .update(`allstats-admin-jwt:${getAdminAccessKey()}`)
    .digest();
}

export function verifyAdminKey(candidate: string): boolean {
  const expected = getAdminAccessKey();
  if (expected.length < 8 || typeof candidate !== "string") return false;
  const a = createHash("sha256").update(candidate.trim()).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function parseAllowlist(): string[] {
  const raw = process.env.ADMIN_ALLOWED_IPS?.trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function isIpInAdminAllowlist(ip: string): boolean {
  const allowlist = parseAllowlist();
  if (allowlist.length === 0) return true;
  if (!ipaddr.isValid(ip)) return false;

  const parsed = ipaddr.process(ip);
  for (const rule of allowlist) {
    try {
      if (rule.includes("/")) {
        const cidr = ipaddr.parseCIDR(rule);
        if (parsed.kind() === cidr[0].kind() && parsed.match(cidr)) {
          return true;
        }
      } else if (ipaddr.isValid(rule)) {
        const target = ipaddr.process(rule);
        if (parsed.toNormalizedString() === target.toNormalizedString()) {
          return true;
        }
      }
    } catch {
      // Skip malformed allowlist entries
    }
  }
  return false;
}

export function isAdminRequestIpAllowed(request: Request): boolean {
  const allowlist = parseAllowlist();
  if (allowlist.length === 0) return true;
  const clientIp = getClientIp(request);
  if (clientIp === "direct") {
    // Behind direct local server without proxy headers, allow only when loopback is explicitly permitted
    return isIpInAdminAllowlist("127.0.0.1") || isIpInAdminAllowlist("::1");
  }
  return isIpInAdminAllowlist(clientIp);
}

export async function signAdminSessionToken(): Promise<string> {
  return new SignJWT({ scope: "pdf-admin" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ADMIN_JWT_ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${ADMIN_SESSION_TTL_SECONDS}s`)
    .sign(getSigningSecret());
}

export async function verifyAdminSessionToken(token: string | undefined): Promise<boolean> {
  if (!token || !isAdminEnabled()) return false;
  try {
    const { payload } = await jwtVerify(token, getSigningSecret(), {
      issuer: ADMIN_JWT_ISSUER,
      algorithms: ["HS256"],
    });
    return payload.scope === "pdf-admin";
  } catch {
    return false;
  }
}

export function buildAdminCookieOptions(maxAge = ADMIN_SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

export function stealthNotFoundResponse(): NextResponse {
  return NextResponse.json({ error: "Not Found" }, { status: 404 });
}

export async function isCurrentRequestAdminAuthenticated(): Promise<boolean> {
  if (!isAdminEnabled()) return false;
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminSessionToken(token);
}

/**
 * Enforces all admin guard layers on `/api/admin/*` routes.
 * Returns a `NextResponse` (404 stealth or 401) if blocked, or `null` if authorized.
 */
export async function requireAdminApiAccess(request: Request): Promise<NextResponse | null> {
  if (!isAdminEnabled() || !isAdminRequestIpAllowed(request)) {
    return stealthNotFoundResponse();
  }
  const cookieHeader = request.headers.get("cookie") ?? "";
  const match = new RegExp(`(?:^|;\\s*)${ADMIN_COOKIE_NAME}=([^;]+)`).exec(cookieHeader);
  const rawToken = match ? decodeURIComponent(match[1]) : undefined;
  const valid = await verifyAdminSessionToken(rawToken);
  if (!valid) {
    return NextResponse.json({ error: "Autentikasi admin diperlukan." }, { status: 401 });
  }
  return null;
}
