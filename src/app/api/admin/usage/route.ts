import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAccess } from "@/lib/security/admin-auth";
import { getUsageSummaryDb } from "@/lib/telemetry/usage-db";

export async function GET(request: NextRequest) {
  const denied = await requireAdminApiAccess(request);
  if (denied) return denied;

  const rawDays = Number.parseInt(request.nextUrl.searchParams.get("days") ?? "30", 10);
  const days = Number.isFinite(rawDays) && rawDays >= 1 ? Math.min(365, rawDays) : 30;
  return NextResponse.json(getUsageSummaryDb(days));
}
