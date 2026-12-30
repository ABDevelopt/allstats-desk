import { NextRequest, NextResponse } from "next/server";
import { escapeCsvCell } from "@/lib/export/csv";
import { requireAdminApiAccess } from "@/lib/security/admin-auth";
import {
  getVisitLogsDb,
  type DeviceGroupFilter,
} from "@/lib/telemetry/usage-db";

const ALLOWED_DEVICES = new Set<DeviceGroupFilter>([
  "all",
  "desktop",
  "mobile",
  "bot",
  "other",
]);

function parsePositiveInt(raw: string | null, fallback: number, max: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(max, parsed);
}

export async function GET(request: NextRequest) {
  const denied = await requireAdminApiAccess(request);
  if (denied) return denied;

  const params = request.nextUrl.searchParams;
  const days = parsePositiveInt(params.get("days"), 30, 365);
  const rawDevice = (params.get("device") ?? "all").trim().toLowerCase() as DeviceGroupFilter;
  const device: DeviceGroupFilter = ALLOWED_DEVICES.has(rawDevice) ? rawDevice : "all";
  const pathFilter = params.get("path")?.trim() || undefined;
  const search = params.get("search")?.trim() || undefined;
  const excludeBots = params.get("excludeBots") === "true" || params.get("excludeBots") === "1";
  const format = params.get("format")?.trim().toLowerCase();

  if (format === "csv") {
    const data = getVisitLogsDb({
      days,
      device,
      path: pathFilter,
      search,
      excludeBots,
      page: 1,
      pageSize: 5000,
    });
    const lines = [
      ["Waktu (ISO)", "ID Pengunjung", "Halaman", "Perangkat", "Sumber Rujukan"].join(","),
      ...data.rows.map((row) =>
        [
          escapeCsvCell(new Date(row.createdAt).toISOString()),
          escapeCsvCell(row.visitorId),
          escapeCsvCell(row.path),
          escapeCsvCell(row.deviceGroup),
          escapeCsvCell(row.referrerHost ?? "langsung"),
        ].join(","),
      ),
    ];

    return new NextResponse(lines.join("\r\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="log-kunjungan-${days}h.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const page = parsePositiveInt(params.get("page"), 1, 10000);
  const pageSize = parsePositiveInt(params.get("pageSize"), 25, 200);

  return NextResponse.json(
    getVisitLogsDb({
      days,
      device,
      path: pathFilter,
      search,
      excludeBots,
      page,
      pageSize,
    }),
    { headers: { "Cache-Control": "no-store" } },
  );
}
