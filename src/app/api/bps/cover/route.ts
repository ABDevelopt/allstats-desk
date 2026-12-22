import { detectImageMimeFromBytes } from "@/lib/bps/image-mime";
import { NextRequest, NextResponse } from "next/server";
import {
  normalizeBpsCoverUrl,
  resolvePublicationMetadata,
} from "@/lib/bps/webapi";
import { createRequestLogger } from "@/lib/security/logger";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import {
  readStreamWithByteLimit,
  SafeFetchError,
  safeFetchBpsUrl,
} from "@/lib/security/safe-fetch";
import { isSafeBpsHttpsUrl } from "@/lib/security/url";

const MAX_COVER_BYTES = 5 * 1024 * 1024;
const COVER_FETCH_TIMEOUT_MS = 15_000;

async function fetchVerifiedImage(
  imageUrl: string,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (!isSafeBpsHttpsUrl(imageUrl)) return null;

  const upstream = await safeFetchBpsUrl(imageUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    },
    timeoutMs: COVER_FETCH_TIMEOUT_MS,
    maxBytes: MAX_COVER_BYTES,
  });

  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel().catch(() => undefined);
    return null;
  }

  const bytes = await readStreamWithByteLimit(upstream.body, MAX_COVER_BYTES);
  const detectedMime = detectImageMimeFromBytes(bytes);
  if (!detectedMime) {
    return null;
  }

  return { bytes, contentType: detectedMime };
}

async function resolveFreshPublicationCoverUrl(options: {
  pubId?: string;
  domain?: string;
  title?: string;
}): Promise<string | null> {
  const domain =
    options.domain && /^\d{4}$/.test(options.domain) ? options.domain : "0000";
  const resolved = await resolvePublicationMetadata(domain, {
    pubId: options.pubId,
    title: options.title,
  }).catch(() => null);

  if (!resolved?.cover) return null;
  return normalizeBpsCoverUrl(resolved.cover, domain) ?? null;
}

export async function GET(request: NextRequest) {
  const rateLimited = await checkRateLimit(request, "cover");
  if (rateLimited) return rateLimited;

  const rawUrl = request.nextUrl.searchParams.get("url")?.trim() ?? "";
  const pubId = request.nextUrl.searchParams.get("pubId")?.trim() ?? "";
  const domain = request.nextUrl.searchParams.get("domain")?.trim() ?? "";
  const title = request.nextUrl.searchParams.get("title")?.trim() ?? "";

  if (!rawUrl && !pubId && !title) {
    return NextResponse.json(
      { error: "Parameter 'url' atau metadata publikasi wajib diisi." },
      { status: 400 },
    );
  }

  if (rawUrl && !isSafeBpsHttpsUrl(rawUrl)) {
    return NextResponse.json(
      { error: "URL gambar sampul harus berasal dari domain resmi HTTPS *.bps.go.id." },
      { status: 400 },
    );
  }

  const log = createRequestLogger({
    requestId: request.headers.get("x-request-id"),
    route: "/api/bps/cover",
    ip: getClientIp(request),
  });

  try {
    let imageResult: { bytes: Uint8Array; contentType: string } | null = null;

    if (rawUrl) {
      imageResult = await fetchVerifiedImage(rawUrl).catch((err) => {
        if (err instanceof SafeFetchError && err.code === "SSRF_BLOCKED") {
          throw err;
        }
        return null;
      });
    }

    // Auto-refresh expired/missing publication cover URL via BPS catalog
    if (!imageResult && (pubId || title)) {
      const freshUrl = await resolveFreshPublicationCoverUrl({
        pubId,
        domain,
        title,
      });
      if (freshUrl && freshUrl !== rawUrl) {
        imageResult = await fetchVerifiedImage(freshUrl).catch(() => null);
      }
    }

    if (!imageResult) {
      return NextResponse.json(
        { error: "Gambar sampul publikasi tidak tersedia." },
        { status: 404 },
      );
    }

    const bodyBytes = new Uint8Array(imageResult.bytes);

    return new NextResponse(bodyBytes, {
      status: 200,
      headers: {
        "Content-Type": imageResult.contentType,
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof SafeFetchError) {
      log.warn({ code: err.code }, "BPS cover fetch blocked or failed");
      return NextResponse.json(
        { error: "Gambar sampul tidak dapat dimuat." },
        { status: err.status ?? 502 },
      );
    }
    log.error({ err: err instanceof Error ? err.message : String(err) }, "BPS cover proxy failed");
    return NextResponse.json(
      { error: "Gagal memuat gambar sampul publikasi BPS." },
      { status: 502 },
    );
  }
}
