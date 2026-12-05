import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  extractPdfRelevantPages,
  isAllowedBpsPdfUrl,
} from "@/lib/bps/pdf-extractor";
import { createRequestLogger } from "@/lib/security/logger";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import {
  assertPdfMagicBytes,
  createByteLimitStream,
  DEFAULT_SAFE_FETCH_MAX_BYTES,
  DEFAULT_SAFE_FETCH_MAX_REDIRECTS,
  DEFAULT_SAFE_FETCH_TIMEOUT_MS,
  PDF_MAGIC_BYTES,
  SafeFetchError,
  safeFetchBpsUrl,
} from "@/lib/security/safe-fetch";
import { isSafeBpsHttpsUrl } from "@/lib/security/url";

const MAX_PROXY_BYTES = DEFAULT_SAFE_FETCH_MAX_BYTES; // 25 MB

const pdfQuerySchema = z.object({
  url: z.string().trim().min(1).max(2048),
  mode: z.enum(["preview", "text"]).default("preview"),
  q: z.string().trim().max(500).default(""),
});

/**
 * Peeks initial chunks from an upstream PDF stream until the 5-byte `%PDF-`
 * magic header can be verified, then returns a reconstructed ReadableStream
 * piped through `createByteLimitStream(maxBytes)`.
 */
async function buildVerifiedPdfStream(
  upstreamBody: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<ReadableStream<Uint8Array>> {
  const reader = upstreamBody.getReader();
  const initialChunks: Uint8Array[] = [];
  const magicBuffer = new Uint8Array(PDF_MAGIC_BYTES.byteLength);
  let magicCollected = 0;
  let initialBytes = 0;

  try {
    while (magicCollected < PDF_MAGIC_BYTES.byteLength) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      initialBytes += value.byteLength;
      if (initialBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
        throw new SafeFetchError(
          "PAYLOAD_TOO_LARGE",
          "Ukuran berkas PDF melebihi batas pratinjau.",
          413,
        );
      }

      const needed = PDF_MAGIC_BYTES.byteLength - magicCollected;
      const take = Math.min(needed, value.byteLength);
      magicBuffer.set(value.subarray(0, take), magicCollected);
      magicCollected += take;
      initialChunks.push(value);
    }

    if (magicCollected < PDF_MAGIC_BYTES.byteLength) {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
      throw new SafeFetchError(
        "INVALID_PDF",
        "Berkas PDF kosong atau tidak memiliki header %PDF-.",
        502,
      );
    }

    assertPdfMagicBytes(magicBuffer);
  } catch (err) {
    await reader.cancel().catch(() => undefined);
    try {
      reader.releaseLock();
    } catch {
      // Lock may already be released
    }
    throw err;
  }

  let chunkIndex = 0;
  const reconstructed = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (chunkIndex < initialChunks.length) {
        controller.enqueue(initialChunks[chunkIndex]);
        chunkIndex += 1;
        return;
      }
      try {
        const { done, value } = await reader.read();
        if (done) {
          reader.releaseLock();
          controller.close();
          return;
        }
        if (value && value.byteLength > 0) {
          controller.enqueue(value);
        }
      } catch (err) {
        try {
          reader.releaseLock();
        } catch {
          // Ignore already released lock
        }
        controller.error(err);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => undefined);
      try {
        reader.releaseLock();
      } catch {
        // Ignore already released lock
      }
    },
  });

  return reconstructed.pipeThrough(createByteLimitStream(maxBytes));
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const rawMode = request.nextUrl.searchParams.get("mode")?.trim() ?? "preview";
  const rateLimitRes = await checkRateLimit(
    request,
    rawMode === "text" ? "pdfText" : "pdfPreview",
  );
  if (rateLimitRes) return rateLimitRes;

  const parsed = pdfQuerySchema.safeParse({
    url: request.nextUrl.searchParams.get("url") ?? "",
    mode: request.nextUrl.searchParams.get("mode")?.trim() || "preview",
    q: request.nextUrl.searchParams.get("q") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Parameter permintaan PDF tidak valid." },
      { status: 400 },
    );
  }

  const { url: rawUrl, mode, q: query } = parsed.data;
  if (!isSafeBpsHttpsUrl(rawUrl) || !isAllowedBpsPdfUrl(rawUrl)) {
    return NextResponse.json(
      { error: "URL PDF harus berasal dari domain resmi *.bps.go.id." },
      { status: 400 },
    );
  }

  const log = createRequestLogger({
    requestId: request.headers.get("x-request-id"),
    route: "/api/bps/pdf",
    ip: getClientIp(request),
  });

  if (mode === "text") {
    try {
      const result = await extractPdfRelevantPages(rawUrl, query, 6);
      return NextResponse.json({
        totalPages: result.totalPages,
        pages: result.matchedPages.map((p) => ({
          page: p.page,
          text: p.text.slice(0, 6000),
        })),
      });
    } catch (error) {
      log.error(
        {
          mode: "text",
          errorCode: error instanceof SafeFetchError ? error.code : "EXTRACT_ERROR",
          err: error instanceof Error ? error.message : String(error),
        },
        "PDF text extraction failed",
      );
      if (error instanceof SafeFetchError && error.code === "PAYLOAD_TOO_LARGE") {
        return NextResponse.json(
          { error: "Ukuran PDF melebihi batas ekstraksi 25 MB." },
          { status: 413 },
        );
      }
      return NextResponse.json(
        { error: "Gagal mengekstrak teks PDF publikasi BPS." },
        { status: 502 },
      );
    }
  }

  try {
    const upstream = await safeFetchBpsUrl(rawUrl, {
      headers: {
        "User-Agent": "BpsDataAgent/1.0",
        Accept: "application/pdf,*/*",
      },
      timeoutMs: DEFAULT_SAFE_FETCH_TIMEOUT_MS,
      maxRedirects: DEFAULT_SAFE_FETCH_MAX_REDIRECTS,
      maxBytes: MAX_PROXY_BYTES,
    });

    if (!upstream.ok) {
      await upstream.body?.cancel().catch(() => undefined);
      log.warn({ upstreamStatus: upstream.status }, "Upstream BPS PDF returned non-OK");
      return NextResponse.json(
        { error: "Gagal memuat berkas PDF dari portal BPS." },
        { status: 502 },
      );
    }

    if (!upstream.body) {
      return NextResponse.json(
        { error: "Berkas PDF kosong dari server BPS." },
        { status: 502 },
      );
    }

    const verifiedStream = await buildVerifiedPdfStream(
      upstream.body,
      MAX_PROXY_BYTES,
    );

    return new NextResponse(verifiedStream, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="publikasi-bps.pdf"',
        "Cache-Control": "public, max-age=900",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'self'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    log.error(
      {
        mode: "preview",
        errorCode: error instanceof SafeFetchError ? error.code : "PROXY_ERROR",
        err: error instanceof Error ? error.message : String(error),
      },
      "PDF preview proxy failed",
    );

    if (error instanceof SafeFetchError) {
      if (error.code === "PAYLOAD_TOO_LARGE") {
        return NextResponse.json(
          { error: "Ukuran PDF melebihi batas pratinjau 25 MB." },
          { status: 413 },
        );
      }
      if (error.code === "INVALID_URL") {
        return NextResponse.json(
          { error: "URL PDF harus berasal dari domain resmi *.bps.go.id." },
          { status: 400 },
        );
      }
      if (error.code === "INVALID_PDF") {
        return NextResponse.json(
          { error: "Berkas yang diterima bukan dokumen PDF yang valid." },
          { status: 502 },
        );
      }
      if (error.code === "TIMEOUT") {
        return NextResponse.json(
          { error: "Waktu tunggu pengambilan berkas PDF dari portal BPS habis." },
          { status: 504 },
        );
      }
    }

    return NextResponse.json(
      { error: "Gagal mengambil berkas PDF dari portal BPS." },
      { status: 502 },
    );
  }
}
