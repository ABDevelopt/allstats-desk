import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  evaluateExtractedTableQuality,
  extractPdfRelevantPages,
  extractPublicationCatalogAndPrimaryTables,
  extractTableFromPublicationPdf,
  isAllowedBpsPdfUrl,
} from "@/lib/bps/pdf-extractor";
import {
  buildPdfIndexKey,
  enqueuePdfTablePreindex,
  filterIndexedTablesByQuery,
  getIndexedPdfTables,
  getPdfPreindexStatus,
  getPdfTableDbStats,
  mergeTablesIntoPdfIndex,
  saveIndexedPdfTables,
  searchPdfTablesFts,
} from "@/lib/bps/pdf-table-index";
import { parseBpsPublicationUrl } from "@/lib/bps/publication-match";
import { resolvePublicationMetadata } from "@/lib/bps/webapi";
import { createRequestLogger } from "@/lib/security/logger";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import {
  assertPdfMagicBytes,
  DEFAULT_SAFE_FETCH_MAX_BYTES,
  DEFAULT_SAFE_FETCH_MAX_REDIRECTS,
  PDF_MAGIC_BYTES,
  readStreamWithByteLimit,
  SafeFetchError,
  safeFetchBpsUrl,
} from "@/lib/security/safe-fetch";
import { isSafeBpsHttpsUrl } from "@/lib/security/url";

const MAX_PROXY_BYTES = DEFAULT_SAFE_FETCH_MAX_BYTES; // 25 MB
const PDF_PROXY_TIMEOUT_MS = 65_000;
const PDF_IFRAME_CSP =
  "default-src 'none'; object-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'self'";

const pdfQuerySchema = z.object({
  url: z.string().trim().max(2048).optional().default(""),
  mode: z.enum(["preview", "text", "tables", "search"]).default("preview"),
  q: z.string().trim().max(500).default(""),
  pages: z.string().trim().max(64).optional().default(""),
  force: z.enum(["0", "1"]).optional().default("0"),
  ai: z.enum(["0", "1"]).optional().default("0"),
  pubId: z.string().trim().max(128).optional().default(""),
  domain: z.string().trim().max(16).optional().default(""),
  title: z.string().trim().max(300).optional().default(""),
  officialUrl: z.string().trim().max(2048).optional().default(""),
});

function parseRequestedPdfPages(raw: string): number[] {
  if (!raw.trim()) return [];
  return Array.from(
    new Set(
      raw
        .split(/[,\s;]+/)
        .map((token) => Number.parseInt(token.trim(), 10))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 2000),
    ),
  ).slice(0, 4);
}

async function resolveFreshBpsPdfUrl(options: {
  pubId?: string;
  domain?: string;
  title?: string;
  officialUrl?: string;
}): Promise<string | null> {
  const parsedOfficial =
    options.officialUrl && isSafeBpsHttpsUrl(options.officialUrl)
      ? parseBpsPublicationUrl(options.officialUrl)
      : null;

  const effectiveDomain =
    options.domain && /^\d{4}$/.test(options.domain)
      ? options.domain
      : parsedOfficial?.domain && /^\d{4}$/.test(parsedOfficial.domain)
        ? parsedOfficial.domain
        : "0000";
  const effectivePubId = options.pubId || parsedOfficial?.id || "";

  if (effectivePubId || options.title) {
    const resolved = await resolvePublicationMetadata(effectiveDomain, {
      pubId: effectivePubId || undefined,
      title: options.title || undefined,
    }).catch(() => null);
    if (resolved?.pdf && isSafeBpsHttpsUrl(resolved.pdf) && isAllowedBpsPdfUrl(resolved.pdf)) {
      return resolved.pdf;
    }
  }

  // Fallback: extract fresh download.php?f=... token directly from the official BPS publication page
  if (options.officialUrl && isSafeBpsHttpsUrl(options.officialUrl)) {
    try {
      const pageRes = await safeFetchBpsUrl(options.officialUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; BpsDataAgent/1.0)",
          Accept: "text/html,application/xhtml+xml",
        },
        timeoutMs: 15_000,
        maxBytes: 2 * 1024 * 1024,
      });
      if (pageRes.ok && pageRes.body) {
        const htmlBytes = await readStreamWithByteLimit(pageRes.body, 2 * 1024 * 1024);
        const html = new TextDecoder().decode(htmlBytes);
        const matches = [
          ...html.matchAll(
            /https:\\\/\\\/webapi\.bps\.go\.id\\\/download\.php\?f=[^"\\]+|https:\/\/webapi\.bps\.go\.id\/download\.php\?f=[^"'\s<>\\]+/gi,
          ),
        ]
          .map((m) => m[0].replace(/\\\//g, "/").replace(/&amp;/g, "&"))
          .filter((u) => isSafeBpsHttpsUrl(u) && isAllowedBpsPdfUrl(u))
          .sort((a, b) => b.length - a.length);
        if (matches[0]) return matches[0];
      }
    } catch {
      // Ignore fallback scrape failure
    }
  }

  return null;
}

async function fetchVerifiedPdfPreviewStream(pdfUrl: string): Promise<ReadableStream<Uint8Array>> {
  const upstream = await safeFetchBpsUrl(pdfUrl, {
    headers: {
      "User-Agent": "BpsDataAgent/1.0",
      Accept: "application/pdf,*/*",
    },
    timeoutMs: PDF_PROXY_TIMEOUT_MS,
    maxRedirects: DEFAULT_SAFE_FETCH_MAX_REDIRECTS,
    maxBytes: MAX_PROXY_BYTES,
  });

  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => undefined);
    throw new SafeFetchError(
      "UPSTREAM_ERROR",
      `Upstream BPS PDF returned HTTP ${upstream.status}`,
      upstream.status,
    );
  }

  if (!upstream.body) {
    throw new SafeFetchError("INVALID_PDF", "Berkas PDF kosong dari server BPS.", 502);
  }

  return buildVerifiedPdfStream(upstream.body, MAX_PROXY_BYTES);
}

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

  return reconstructed;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const rawMode = request.nextUrl.searchParams.get("mode")?.trim() ?? "preview";
  const rawForce = request.nextUrl.searchParams.get("force")?.trim() ?? "0";
  const rawPagesParam = request.nextUrl.searchParams.get("pages")?.trim() ?? "";
  const isHeavyPdfExtract =
    rawMode === "text" ||
    (rawMode === "tables" && (rawForce === "1" || rawPagesParam.length > 0));
  const rateLimitRes = await checkRateLimit(
    request,
    isHeavyPdfExtract ? "pdfText" : "pdfPreview",
  );
  if (rateLimitRes) return rateLimitRes;

  const parsed = pdfQuerySchema.safeParse({
    url: request.nextUrl.searchParams.get("url") ?? "",
    mode: request.nextUrl.searchParams.get("mode")?.trim() || "preview",
    q: request.nextUrl.searchParams.get("q") ?? "",
    pages: request.nextUrl.searchParams.get("pages") ?? "",
    force: request.nextUrl.searchParams.get("force")?.trim() === "1" ? "1" : "0",
    pubId: request.nextUrl.searchParams.get("pubId") ?? "",
    domain: request.nextUrl.searchParams.get("domain") ?? "",
    title: request.nextUrl.searchParams.get("title") ?? "",
    officialUrl: request.nextUrl.searchParams.get("officialUrl") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Parameter permintaan PDF tidak valid." },
      { status: 400 },
    );
  }

  const {
    url: rawUrl,
    mode,
    q: query,
    pages: rawPages,
    force,
    ai,
    pubId,
    domain,
    title,
    officialUrl,
  } = parsed.data;
  if (mode === "search") {
    if (!query.trim()) {
      const stats = getPdfTableDbStats();
      return NextResponse.json({
        hits: [],
        tables: [],
        stats: {
          publications: stats.publications,
          tables: stats.tables,
          lowConfidenceTables: stats.lowConfidenceTables,
        },
      });
    }
    const domainFilter = domain && /^\d{4}$/.test(domain) ? domain : undefined;
    const hits = searchPdfTablesFts(query, { domain: domainFilter, limit: 15 });
    return NextResponse.json({
      query,
      hits: hits.map((h) => ({
        pubTitle: h.pubTitle,
        domain: h.domain,
        domainName: h.domainName,
        officialUrl: h.officialUrl,
        qualityScore: h.qualityScore,
        isLowConfidence: h.isLowConfidence,
        extractedBy: h.extractedBy,
        tableId: h.table.id,
        tableTitle: h.table.title,
      })),
      tables: hits.map((h) => h.table),
    });
  }

  if (!rawUrl || !isSafeBpsHttpsUrl(rawUrl) || !isAllowedBpsPdfUrl(rawUrl)) {
    return NextResponse.json(
      { error: "URL PDF harus berasal dari domain *.bps.go.id." },
      { status: 400 },
    );
  }
  if (officialUrl && !isSafeBpsHttpsUrl(officialUrl)) {
    return NextResponse.json(
      { error: "URL halaman publikasi harus berasal dari domain *.bps.go.id." },
      { status: 400 },
    );
  }
  // Prevent cross-subdomain cache poisoning (e.g., pairing PDF from region B with officialUrl of region A)
  if (mode === "tables" && officialUrl) {
    const pdfHost = new URL(rawUrl).hostname.toLowerCase();
    const officialHost = new URL(officialUrl).hostname.toLowerCase();
    const isSharedCentralPdfHost =
      pdfHost === "webapi.bps.go.id" || pdfHost === "www.bps.go.id";
    if (pdfHost !== officialHost && !isSharedCentralPdfHost) {
      return NextResponse.json(
        { error: "Domain URL PDF harus selaras dengan domain halaman publikasi BPS." },
        { status: 400 },
      );
    }
  }

  const log = createRequestLogger({
    requestId: request.headers.get("x-request-id"),
    route: "/api/bps/pdf",
    ip: getClientIp(request),
  });

  const canRefreshToken = Boolean(pubId || title || officialUrl);

  if (mode === "text") {
    try {
      let result;
      try {
        result = await extractPdfRelevantPages(rawUrl, query, 6);
      } catch (firstErr) {
        if (
          !canRefreshToken ||
          (firstErr instanceof SafeFetchError &&
            (firstErr.code === "PAYLOAD_TOO_LARGE" || firstErr.code === "SSRF_BLOCKED"))
        ) {
          throw firstErr;
        }
        const freshUrl = await resolveFreshBpsPdfUrl({ pubId, domain, title, officialUrl });
        if (!freshUrl || freshUrl === rawUrl) {
          throw firstErr;
        }
        result = await extractPdfRelevantPages(freshUrl, query, 6);
      }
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
      if (error instanceof SafeFetchError && error.code === "TIMEOUT") {
        return NextResponse.json(
          { error: "Waktu tunggu ekstraksi teks PDF dari portal BPS habis." },
          { status: 504 },
        );
      }
      return NextResponse.json(
        { error: "Gagal mengekstrak teks PDF publikasi BPS." },
        { status: 502 },
      );
    }
  }

  if (mode === "tables") {
    const requestedPages = parseRequestedPdfPages(rawPages);
    const effectiveDomain = domain && /^\d{4}$/.test(domain) ? domain : "0000";
    const pubTitle = title || "Publikasi BPS";
    const keyInput = { officialUrl: officialUrl || undefined, pubId: pubId || undefined, pdfUrl: rawUrl };
    const indexKey = buildPdfIndexKey(keyInput);

    // Index-first: serve pre-indexed tables instantly; if missing, enqueue background pre-indexing.
    if (requestedPages.length === 0 && force !== "1" && ai !== "1") {
      const indexed = getIndexedPdfTables(keyInput);
      if (indexed) {
        const filtered = query.trim()
          ? filterIndexedTablesByQuery(indexed.tables, query, indexed.pubTitle || pubTitle)
          : indexed.tables;
        return NextResponse.json({
          indexed: true,
          status: "indexed",
          fromIndex: true,
          indexedAt: indexed.indexedAt,
          totalPages: indexed.totalPages,
          summary: query.trim()
            ? `Menampilkan ${filtered.length} tabel terindeks yang cocok untuk "${query.trim()}" dari ${indexed.tables.length} tabel (${indexed.totalPages} hal.).`
            : indexed.summary,
          tables: filtered,
          quality: filtered.map(evaluateExtractedTableQuality),
          catalog: indexed.catalog,
          matchedPageNumbers: indexed.matchedPageNumbers,
        });
      }

      // Enqueueing a brand-new background extraction consumes the stricter pdfText bucket (6/min)
      // while status polling during "indexing" stays on pdfPreview (20/min).
      if (getPdfPreindexStatus(keyInput, { skipDiskCheck: true }) === "idle") {
        const enqueueLimitRes = await checkRateLimit(request, "pdfText");
        if (enqueueLimitRes) return enqueueLimitRes;
      }

      const bgStatus = enqueuePdfTablePreindex({
        ...keyInput,
        pdfUrl: rawUrl,
        pubTitle,
        query: query || pubTitle,
        domain: effectiveDomain,
      });
      return NextResponse.json({
        indexed: false,
        status: bgStatus === "failed" ? "failed" : "indexing",
        fromIndex: false,
        totalPages: null,
        summary:
          bgStatus === "failed"
            ? "Pra-indeks otomatis belum berhasil. Anda dapat menekan Ekstrak Sekarang untuk mencoba langsung."
            : "Indeks tabel publikasi sedang diproses di latar belakang agar pembukaan berikutnya instan.",
        tables: [],
        catalog: [],
        matchedPageNumbers: [],
      });
    }

    const runExtract = async (targetPdfUrl: string) => {
      if (requestedPages.length > 0) {
        const res = await extractTableFromPublicationPdf({
          pdfUrl: targetPdfUrl,
          pubTitle,
          query: query || pubTitle,
          domain: effectiveDomain,
          ...(officialUrl ? { officialUrl } : {}),
          pageNumbers: requestedPages,
          maxPages: 4,
          forceAi: ai === "1",
        });
        if (res.tables.length > 0) {
          await mergeTablesIntoPdfIndex({
            keyInput,
            pubTitle,
            domain: effectiveDomain,
            officialUrl: officialUrl || undefined,
            totalPages: res.totalPages,
            incomingTables: res.tables,
            matchedPageNumbers: res.matchedPageNumbers,
            meta: {
              scannedPdf: res.scannedPdf,
              quality: res.quality,
              extractedBy: ai === "1" ? "ai" : "deterministic",
            },
          });
        }
        return {
          indexed: true,
          status: "indexed",
          fromIndex: false,
          totalPages: res.totalPages,
          summary: res.summary,
          tables: res.tables,
          quality: res.quality ?? res.tables.map(evaluateExtractedTableQuality),
          scannedPdf: Boolean(res.scannedPdf),
          matchedPageNumbers: res.matchedPageNumbers,
        };
      }
      const res = await extractPublicationCatalogAndPrimaryTables({
        pdfUrl: targetPdfUrl,
        cacheKey: officialUrl || pubId || undefined,
        pubTitle,
        query: query || pubTitle,
        domain: effectiveDomain,
        ...(officialUrl ? { officialUrl } : {}),
        maxTables: 20,
        extractAll: true,
        skipGeminiFallback: false,
        forceAi: ai === "1",
      });
      if (indexKey) {
        await saveIndexedPdfTables(
          {
            key: indexKey,
            pubTitle,
            domain: effectiveDomain,
            ...(officialUrl ? { officialUrl } : {}),
            totalPages: res.totalPages,
            summary: res.summary,
            catalog: res.catalog,
            tables: res.tables,
            matchedPageNumbers: res.matchedPageNumbers,
            indexedAt: new Date().toISOString(),
          },
          {
            scannedPdf: res.scannedPdf,
            quality: res.quality,
            extractedBy: ai === "1" ? "ai" : "deterministic",
          },
        );
      }
      return {
        indexed: true,
        status: "indexed",
        fromIndex: false,
        totalPages: res.totalPages,
        summary: res.summary,
        tables: res.tables,
        quality: res.quality ?? res.tables.map(evaluateExtractedTableQuality),
        scannedPdf: Boolean(res.scannedPdf),
        catalog: res.catalog,
        matchedPageNumbers: res.matchedPageNumbers,
      };
    };

    try {
      let payload;
      try {
        payload = await runExtract(rawUrl);
      } catch (firstErr) {
        if (
          !canRefreshToken ||
          (firstErr instanceof SafeFetchError &&
            (firstErr.code === "PAYLOAD_TOO_LARGE" || firstErr.code === "SSRF_BLOCKED"))
        ) {
          throw firstErr;
        }
        const freshUrl = await resolveFreshBpsPdfUrl({ pubId, domain, title, officialUrl });
        if (!freshUrl || freshUrl === rawUrl) {
          throw firstErr;
        }
        payload = await runExtract(freshUrl);
      }
      return NextResponse.json(payload);
    } catch (error) {
      log.error(
        {
          mode: "tables",
          errorCode: error instanceof SafeFetchError ? error.code : "EXTRACT_TABLES_ERROR",
          err: error instanceof Error ? error.message : String(error),
        },
        "PDF table extraction failed",
      );
      if (error instanceof SafeFetchError && error.code === "PAYLOAD_TOO_LARGE") {
        return NextResponse.json(
          { error: "Ukuran PDF melebihi batas ekstraksi 25 MB." },
          { status: 413 },
        );
      }
      if (error instanceof SafeFetchError && error.code === "TIMEOUT") {
        return NextResponse.json(
          { error: "Waktu tunggu ekstraksi tabel PDF dari portal BPS habis." },
          { status: 504 },
        );
      }
      return NextResponse.json(
        { error: "Gagal mengekstrak tabel dari publikasi PDF BPS." },
        { status: 502 },
      );
    }
  }

  try {
    let verifiedStream: ReadableStream<Uint8Array>;
    try {
      verifiedStream = await fetchVerifiedPdfPreviewStream(rawUrl);
    } catch (firstErr) {
      const shouldRetryWithFreshUrl =
        canRefreshToken &&
        !(
          firstErr instanceof SafeFetchError &&
          (firstErr.code === "PAYLOAD_TOO_LARGE" ||
            firstErr.code === "SSRF_BLOCKED" ||
            firstErr.code === "INVALID_URL")
        );
      if (!shouldRetryWithFreshUrl) {
        throw firstErr;
      }
      const freshUrl = await resolveFreshBpsPdfUrl({ pubId, domain, title, officialUrl });
      if (!freshUrl || freshUrl === rawUrl) {
        throw firstErr;
      }
      log.info({ refreshed: true }, "Retrying BPS PDF preview with refreshed download URL");
      verifiedStream = await fetchVerifiedPdfPreviewStream(freshUrl);
    }

    return new NextResponse(verifiedStream, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="publikasi-bps.pdf"',
        "Cache-Control": "public, max-age=900",
        "Content-Security-Policy": PDF_IFRAME_CSP,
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
          { error: "URL PDF harus berasal dari domain *.bps.go.id." },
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
