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

/**
 * Detects an image MIME type strictly from binary magic bytes (JPEG, PNG, GIF, WebP)
 * so non-image HTML/JSON/SVG responses are never served as images.
 */
export function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.byteLength < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // GIF87a / GIF89a: 47 49 46 38 (37|39) 61
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "image/gif";
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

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
