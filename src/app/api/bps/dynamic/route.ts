import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { FALLBACK_DOMAINS } from "@/lib/bps/domain-resolver";
import {
  dynamicDataToTableAndChart,
  getDynamicData,
  getDynamicDimensions,
  normalizeWebApiDomain,
} from "@/lib/bps/webapi";
import { createRequestLogger } from "@/lib/security/logger";
import {
  checkRateLimit,
  getClientIp,
  readJsonWithLimit,
} from "@/lib/security/rate-limit";

const VAR_ID_RE = /^\d{1,20}$/;
const DIM_FILTER_RE = /^[0-9A-Za-z_;-]{1,120}$/;
const MAX_TH_SELECTIONS = 10;
const MAX_DYNAMIC_BODY_BYTES = 16 * 1024;

const dynamicGetQuerySchema = z.object({
  action: z.string().trim().max(32).default("dimensions"),
  domain: z.string().trim().max(16).default("0000"),
  varId: z.string().trim().regex(VAR_ID_RE),
});

const dynamicPostBodySchema = z.object({
  domain: z.string().trim().max(16).optional(),
  varId: z.union([
    z.string().trim().regex(VAR_ID_RE),
    z.number().int().nonnegative().transform(String),
  ]),
  th: z.unknown().optional(),
  vervar: z.unknown().optional(),
  turvar: z.unknown().optional(),
  turtahun: z.unknown().optional(),
  yearCount: z.number().int().min(1).max(30).optional(),
});

function sanitizeDimFilter(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const trimmed = String(value).trim();
  if (!trimmed || trimmed === "all") return undefined;
  return DIM_FILTER_RE.test(trimmed) ? trimmed : undefined;
}

function sanitizeYearFilter(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    const cleaned = value
      .map((item) => String(item ?? "").trim())
      .filter((item) => /^[0-9A-Za-z_-]{1,40}$/.test(item))
      .slice(0, MAX_TH_SELECTIONS);
    return cleaned.length > 0 ? cleaned.join(";") : undefined;
  }
  const single = sanitizeDimFilter(value);
  if (!single) return undefined;
  const parts = single
    .split(";")
    .map((p) => p.trim())
    .filter((p) => /^[0-9A-Za-z_-]{1,40}$/.test(p))
    .slice(0, MAX_TH_SELECTIONS);
  return parts.length > 0 ? parts.join(";") : undefined;
}

function resolveDomainName(domainId: string): string | undefined {
  return FALLBACK_DOMAINS.find((d) => d.domain_id === domainId)?.domain_name;
}

/**
 * GET /api/bps/dynamic?action=dimensions&domain=0000&varId=70
 * Returns available dynamic dimensions (`vervar`, `turvar`, `th`, `turtahun`)
 * so the UI can let users adjust periods and sub-dimensions on demand.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const rateLimitRes = await checkRateLimit(request, "dynamic");
  if (rateLimitRes) return rateLimitRes;

  const parsed = dynamicGetQuerySchema.safeParse({
    action: request.nextUrl.searchParams.get("action")?.trim() || "dimensions",
    domain: request.nextUrl.searchParams.get("domain")?.trim() || "0000",
    varId: request.nextUrl.searchParams.get("varId")?.trim() ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Parameter 'varId' wajib berupa angka positif." },
      { status: 400 },
    );
  }

  const { action, domain: rawDomain, varId } = parsed.data;
  const domain = normalizeWebApiDomain(rawDomain);

  if (action !== "dimensions") {
    return NextResponse.json(
      { error: "Parameter 'action' hanya mendukung 'dimensions' pada metode GET." },
      { status: 400 },
    );
  }

  try {
    const dimensions = await getDynamicDimensions(domain, varId);
    return NextResponse.json(
      {
        domain,
        domainName: resolveDomainName(domain),
        varId,
        dimensions,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, max-age=600",
        },
      },
    );
  } catch (err) {
    const log = createRequestLogger({
      requestId: request.headers.get("x-request-id"),
      route: "/api/bps/dynamic",
      ip: getClientIp(request),
    });
    log.error(
      { method: "GET", err: err instanceof Error ? err.message : String(err) },
      "Failed to load dynamic dimensions",
    );
    return NextResponse.json(
      { error: "Gagal memuat daftar dimensi tabel dinamis." },
      { status: 502 },
    );
  }
}

/**
 * POST /api/bps/dynamic
 * Fetches a customized multidimensional BPS dynamic table directly without
 * triggering a new LLM chat turn, returning backdoor-clean table & chart payloads.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const rateLimitRes = await checkRateLimit(request, "dynamic");
  if (rateLimitRes) return rateLimitRes;

  const bodyResult = await readJsonWithLimit(request, MAX_DYNAMIC_BODY_BYTES);
  if (!bodyResult.ok) return bodyResult.response;

  const parsed = dynamicPostBodySchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Parameter 'varId' wajib berupa angka positif." },
      { status: 400 },
    );
  }

  const body = parsed.data;
  const varId = body.varId;
  const domain = normalizeWebApiDomain(body.domain ?? "0000");
  const th = sanitizeYearFilter(body.th);
  const vervar = sanitizeDimFilter(body.vervar);
  const turvar = sanitizeDimFilter(body.turvar);
  const turtahun = sanitizeDimFilter(body.turtahun);
  const rawYearCount = body.yearCount;

  try {
    const dynamicData = await getDynamicData(domain, varId, {
      ...(th ? { th } : {}),
      ...(vervar ? { vervar } : {}),
      ...(turvar ? { turvar } : {}),
      ...(turtahun ? { turtahun } : {}),
      ...(rawYearCount !== undefined ? { yearCount: rawYearCount } : {}),
    });

    if (!dynamicData) {
      return NextResponse.json(
        {
          error:
            "Data tabel dinamis tidak tersedia untuk kombinasi periode atau dimensi yang dipilih.",
        },
        { status: 404 },
      );
    }

    const domainName = resolveDomainName(domain);
    if (domainName && !dynamicData.domainName) {
      dynamicData.domainName = domainName;
    }

    const { table, chart } = dynamicDataToTableAndChart(dynamicData);
    // Strip internal backdoor endpoint before returning to browser UI
    const { apiEndpoint: _omitApiEndpoint, ...safeTable } = table;
    void _omitApiEndpoint;

    return NextResponse.json(
      {
        table: safeTable,
        chart: chart ?? null,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, max-age=300",
        },
      },
    );
  } catch (err) {
    const log = createRequestLogger({
      requestId: request.headers.get("x-request-id"),
      route: "/api/bps/dynamic",
      ip: getClientIp(request),
    });
    log.error(
      { method: "POST", err: err instanceof Error ? err.message : String(err) },
      "Failed to fetch dynamic table data",
    );
    return NextResponse.json(
      { error: "Gagal mengambil data tabel dinamis dari sumber statistik." },
      { status: 502 },
    );
  }
}
