import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashClientIp } from "@/lib/security/logger";
import { checkRateLimit, getClientIp, readJsonWithLimit } from "@/lib/security/rate-limit";
import { deleteFeedbackDb, recordFeedbackDb } from "@/lib/telemetry/usage-db";

const feedbackSchema = z.object({
  messageId: z.string().trim().min(1).max(128),
  rating: z.enum(["like", "dislike"]).nullable(),
  query: z.string().max(1000).optional(),
  mode: z.string().max(32).optional(),
  activeSkill: z.string().max(32).optional(),
});

export async function POST(request: NextRequest) {
  const limitRes = await checkRateLimit(request, "telemetry");
  if (limitRes) return limitRes;

  const body = await readJsonWithLimit(request, 4096);
  if (!body.ok) {
    return body.response;
  }
  const parsed = feedbackSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const visitorHash = hashClientIp(getClientIp(request));
  if (parsed.data.rating === null) {
    deleteFeedbackDb(visitorHash, parsed.data.messageId);
  } else {
    recordFeedbackDb({
      visitorHash,
      messageId: parsed.data.messageId,
      rating: parsed.data.rating,
      query: parsed.data.query,
      mode: parsed.data.mode,
      activeSkill: parsed.data.activeSkill,
    });
  }

  return NextResponse.json({ ok: true });
}
