import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashClientIp } from "@/lib/security/logger";
import { checkRateLimit, getClientIp, readJsonWithLimit } from "@/lib/security/rate-limit";
import {
  classifyUserAgent,
  recordVisitDb,
  sanitizeReferrerHost,
  sanitizeVisitPath,
} from "@/lib/telemetry/usage-db";

const visitSchema = z.object({
  path: z.string().min(1).max(256),
  referrer: z.string().max(1024).optional(),
});

export async function POST(request: NextRequest) {
  const limitRes = await checkRateLimit(request, "telemetry");
  if (limitRes) return limitRes;

  const body = await readJsonWithLimit(request, 2048);
  if (!body.ok) {
    return body.response;
  }
  const parsed = visitSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const safePath = sanitizeVisitPath(parsed.data.path);
  if (safePath === "/admin" || safePath.startsWith("/admin/") || safePath.startsWith("/api/")) {
    return NextResponse.json({ ok: true });
  }

  recordVisitDb({
    visitorHash: hashClientIp(getClientIp(request)),
    path: safePath,
    referrerHost: sanitizeReferrerHost(parsed.data.referrer),
    deviceGroup: classifyUserAgent(request.headers.get("user-agent")),
  });

  return NextResponse.json({ ok: true });
}
