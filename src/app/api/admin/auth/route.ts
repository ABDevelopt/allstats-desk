import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_COOKIE_NAME,
  buildAdminCookieOptions,
  isAdminEnabled,
  isAdminRequestIpAllowed,
  signAdminSessionToken,
  stealthNotFoundResponse,
  verifyAdminKey,
  verifyAdminSessionToken,
} from "@/lib/security/admin-auth";
import { checkRateLimit, readJsonWithLimit } from "@/lib/security/rate-limit";

const loginSchema = z.object({
  key: z.string().min(1).max(256),
});

export async function GET(request: NextRequest) {
  if (!isAdminEnabled() || !isAdminRequestIpAllowed(request)) {
    return stealthNotFoundResponse();
  }
  const token = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const authenticated = await verifyAdminSessionToken(token);
  return NextResponse.json({ authenticated });
}

export async function POST(request: NextRequest) {
  if (!isAdminEnabled() || !isAdminRequestIpAllowed(request)) {
    return stealthNotFoundResponse();
  }

  const limitRes = await checkRateLimit(request, "adminAuth");
  if (limitRes) return limitRes;

  const body = await readJsonWithLimit(request, 2048);
  if (!body.ok) {
    return body.response;
  }
  const parsed = loginSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json({ error: "Kunci akses wajib diisi." }, { status: 400 });
  }

  if (!verifyAdminKey(parsed.data.key)) {
    return NextResponse.json({ error: "Kunci akses admin tidak valid." }, { status: 401 });
  }

  const token = await signAdminSessionToken();
  const res = NextResponse.json({ authenticated: true });
  res.cookies.set(ADMIN_COOKIE_NAME, token, buildAdminCookieOptions());
  return res;
}

export async function DELETE(request: NextRequest) {
  if (!isAdminEnabled() || !isAdminRequestIpAllowed(request)) {
    return stealthNotFoundResponse();
  }
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(ADMIN_COOKIE_NAME, "", buildAdminCookieOptions(0));
  return res;
}
