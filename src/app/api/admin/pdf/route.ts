import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  extractPublicationCatalogAndPrimaryTables,
  isAllowedBpsPdfUrl,
} from "@/lib/bps/pdf-extractor";
import {
  claimNextPdfJobDb,
  completePdfJobDb,
  computePublicationPriority,
  deletePublicationFromDb,
  enqueuePdfJobDb,
  failPdfJobDb,
  getPdfTableDbStats,
  getPublicationFromDb,
  listIndexedPublicationsDb,
  listPdfJobsDb,
  retryFailedPdfJobsDb,
  savePublicationToDb,
} from "@/lib/bps/pdf-table-db";
import {
  buildPdfIndexKey,
  evictPdfIndexMemoryKey,
  saveIndexedPdfTables,
} from "@/lib/bps/pdf-table-index";
import { parseBpsPublicationUrl } from "@/lib/bps/publication-match";
import { listPublications, resolvePublicationMetadata } from "@/lib/bps/webapi";
import { requireAdminApiAccess } from "@/lib/security/admin-auth";
import { createRequestLogger } from "@/lib/security/logger";
import { getClientIp, readJsonWithLimit } from "@/lib/security/rate-limit";
import { isSafeBpsHttpsUrl } from "@/lib/security/url";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("discover"),
    domain: z.string().regex(/^\d{4}$/),
    keyword: z.string().trim().max(120).optional().default("Dalam Angka"),
    limit: z.number().int().min(1).max(15).optional().default(5),
  }),
  z.object({
    action: z.literal("enqueue"),
    pdfUrl: z.string().trim().min(1).max(2048),
    pubTitle: z.string().trim().min(1).max(300),
    domain: z.string().regex(/^\d{4}$/).optional().default("0000"),
    officialUrl: z.string().trim().max(2048).optional(),
    pubId: z.string().trim().max(128).optional(),
    priority: z.number().int().min(0).max(100).optional().default(20),
    force: z.boolean().optional().default(false),
  }),
  z.object({
    action: z.literal("process_next"),
    useAiFallback: z.boolean().optional().default(true),
    forceAi: z.boolean().optional().default(false),
    maxTables: z.number().int().min(1).max(20).optional().default(20),
  }),
  z.object({
    action: z.literal("reextract"),
    pubKey: z.string().trim().min(1).max(2048),
    pdfUrl: z.string().trim().max(2048).optional(),
    useAiFallback: z.boolean().optional().default(true),
    forceAi: z.boolean().optional().default(true),
    maxTables: z.number().int().min(1).max(20).optional().default(20),
  }),
  z.object({
    action: z.literal("retry_failed"),
  }),
  z.object({
    action: z.literal("delete"),
    pubKey: z.string().trim().min(1).max(2048),
  }),
]);

function isGeminiConfigured(): boolean {
  return Boolean(
    process.env.GEMINI_API_KEY?.trim() ||
      process.env.GOOGLE_API_KEY?.trim() ||
      process.env.GEMINI_API_KEYS?.trim(),
  );
}

function resolveSnapshot() {
  return {
    stats: getPdfTableDbStats(),
    publications: listIndexedPublicationsDb(60),
    jobs: listPdfJobsDb(60),
    geminiConfigured: isGeminiConfigured(),
  };
}

export async function GET(request: NextRequest) {
  const denied = await requireAdminApiAccess(request);
  if (denied) return denied;
  return NextResponse.json(resolveSnapshot());
}

export async function POST(request: NextRequest) {
  const denied = await requireAdminApiAccess(request);
  if (denied) return denied;

  const log = createRequestLogger({
    requestId: request.headers.get("x-request-id"),
    route: "/api/admin/pdf",
    ip: getClientIp(request),
  });
  const body = await readJsonWithLimit(request, 16 * 1024);
  if (!body.ok) {
    return body.response;
  }
  const parsed = actionSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Parameter aksi admin tidak valid." },
      { status: 400 },
    );
  }

  const input = parsed.data;

  try {
    if (input.action === "retry_failed") {
      const resetCount = retryFailedPdfJobsDb();
      return NextResponse.json({
        ok: true,
        message: `${resetCount} job gagal dikembalikan ke antrian.`,
        ...resolveSnapshot(),
      });
    }

    if (input.action === "delete") {
      const deleted = deletePublicationFromDb(input.pubKey);
      evictPdfIndexMemoryKey(input.pubKey);
      return NextResponse.json({
        ok: deleted,
        message: deleted
          ? "Publikasi dihapus dari database lokal."
          : "Publikasi tidak ditemukan.",
        ...resolveSnapshot(),
      });
    }

    if (input.action === "enqueue") {
      if (!isSafeBpsHttpsUrl(input.pdfUrl) || !isAllowedBpsPdfUrl(input.pdfUrl)) {
        return NextResponse.json(
          { error: "URL PDF harus berasal dari HTTPS *.bps.go.id." },
          { status: 400 },
        );
      }
      if (input.officialUrl && !isSafeBpsHttpsUrl(input.officialUrl)) {
        return NextResponse.json(
          { error: "URL publikasi harus berasal dari HTTPS *.bps.go.id." },
          { status: 400 },
        );
      }
      const key = buildPdfIndexKey({
        officialUrl: input.officialUrl,
        pubId: input.pubId,
        pdfUrl: input.pdfUrl,
      });
      if (!key) {
        return NextResponse.json({ error: "Kunci publikasi tidak valid." }, { status: 400 });
      }
      enqueuePdfJobDb({
        key,
        pdfUrl: input.pdfUrl,
        pubTitle: input.pubTitle,
        domain: input.domain,
        officialUrl: input.officialUrl,
        pubId: input.pubId,
        priority: input.priority,
        force: input.force,
      });
      return NextResponse.json({
        ok: true,
        message: `Publikasi "${input.pubTitle}" dimasukkan ke antrian.`,
        ...resolveSnapshot(),
      });
    }

    if (input.action === "discover") {
      const pubs = await listPublications(input.domain, input.keyword, 1);
      const sortedPubs = [...pubs].sort(
        (a, b) => computePublicationPriority(b) - computePublicationPriority(a),
      );
      let queued = 0;
      let skipped = 0;
      for (const pub of sortedPubs.slice(0, input.limit)) {
        if (!pub.pdf || !isAllowedBpsPdfUrl(pub.pdf)) {
          skipped += 1;
          continue;
        }
        const key = buildPdfIndexKey({
          officialUrl: pub.officialUrl,
          pubId: pub.pub_id,
          pdfUrl: pub.pdf,
        });
        if (!key || getPublicationFromDb(key)) {
          skipped += 1;
          continue;
        }
        const ok = enqueuePdfJobDb({
          key,
          pdfUrl: pub.pdf,
          pubTitle: pub.title || `Publikasi BPS ${input.domain}`,
          domain: input.domain,
          domainName: pub.domainName,
          query: pub.title || input.keyword,
          officialUrl: pub.officialUrl,
          pubId: pub.pub_id,
          priority: computePublicationPriority(pub),
        });
        if (ok) queued += 1;
      }
      return NextResponse.json({
        ok: true,
        message: `${queued} publikasi baru diantrekan (${skipped} dilewati/sudah terindeks).`,
        ...resolveSnapshot(),
      });
    }

    if (input.action === "process_next") {
      const job = claimNextPdfJobDb();
      if (!job) {
        return NextResponse.json({
          ok: true,
          processed: false,
          message: "Tidak ada job menunggu di antrian.",
          ...resolveSnapshot(),
        });
      }

      const t0 = performance.now();
      try {
        const result = await extractPublicationCatalogAndPrimaryTables({
          pdfUrl: job.pdfUrl,
          cacheKey: job.officialUrl || job.pubId || job.pdfUrl,
          pubTitle: job.pubTitle,
          query: job.query || job.pubTitle,
          domain: job.domain,
          domainName: job.domainName,
          officialUrl: job.officialUrl || job.pdfUrl,
          maxTables: input.maxTables,
          extractAll: true,
          skipGeminiFallback: !input.useAiFallback && !input.forceAi,
          forceAi: input.forceAi,
        });
        const usedAi = input.forceAi || Boolean(result.tables.some((t) => /diekstrak dengan ai/i.test(t.notes ?? "")));
        const saved = await saveIndexedPdfTables(
          {
            key: job.pubKey,
            pubTitle: job.pubTitle,
            domain: job.domain,
            ...(job.domainName ? { domainName: job.domainName } : {}),
            ...(job.officialUrl ? { officialUrl: job.officialUrl } : {}),
            totalPages: result.totalPages,
            summary: result.summary,
            catalog: result.catalog,
            tables: result.tables,
            matchedPageNumbers: result.matchedPageNumbers,
            indexedAt: new Date().toISOString(),
          },
          {
            scannedPdf: result.scannedPdf,
            quality: result.quality,
            extractedBy: usedAi ? "ai" : "deterministic",
          },
        );
        if (!saved) {
          throw new Error("Gagal menyimpan hasil ekstraksi ke SQLite.");
        }
        completePdfJobDb(job.pubKey);
        return NextResponse.json({
          ok: true,
          processed: true,
          message: `Selesai: "${job.pubTitle}" (${result.tables.length} tabel, ${Math.round(
            performance.now() - t0,
          )} ms, mode: ${usedAi ? "AI" : "Teks"}).`,
          ...resolveSnapshot(),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        failPdfJobDb(job.pubKey, msg);
        log.warn({ pubKey: job.pubKey, err: msg }, "Admin process_next failed");
        return NextResponse.json({
          ok: false,
          processed: true,
          message: `Job "${job.pubTitle}" gagal: ${msg.slice(0, 180)}`,
          ...resolveSnapshot(),
        });
      }
    }

    // action === "reextract"
    const existing = getPublicationFromDb(input.pubKey, { allowStale: true });
    if (!existing) {
      return NextResponse.json(
        { error: "Publikasi tidak ditemukan di database." },
        { status: 404 },
      );
    }
    let targetPdfUrl =
      input.pdfUrl && isSafeBpsHttpsUrl(input.pdfUrl) && isAllowedBpsPdfUrl(input.pdfUrl)
        ? input.pdfUrl
        : "";

    if (!targetPdfUrl) {
      const parsedOfficial = existing.officialUrl
        ? parseBpsPublicationUrl(existing.officialUrl)
        : null;
      const resolved = await resolvePublicationMetadata(existing.domain, {
        pubId: parsedOfficial?.id,
        title: existing.pubTitle,
      }).catch(() => null);
      if (resolved?.pdf && isSafeBpsHttpsUrl(resolved.pdf) && isAllowedBpsPdfUrl(resolved.pdf)) {
        targetPdfUrl = resolved.pdf;
      }
    }

    if (!targetPdfUrl) {
      return NextResponse.json(
        {
          error:
            "Tautan unduhan PDF terbaru tidak ditemukan otomatis. Masukkan URL PDF BPS secara manual jika diperlukan.",
        },
        { status: 422 },
      );
    }

    const t0 = performance.now();
    const result = await extractPublicationCatalogAndPrimaryTables({
      pdfUrl: targetPdfUrl,
      cacheKey: existing.officialUrl || existing.key,
      pubTitle: existing.pubTitle,
      query: existing.pubTitle,
      domain: existing.domain,
      domainName: existing.domainName,
      officialUrl: existing.officialUrl || targetPdfUrl,
      maxTables: input.maxTables,
      extractAll: true,
      skipGeminiFallback: !input.useAiFallback && !input.forceAi,
      forceAi: input.forceAi,
    });
    const usedAi =
      input.forceAi ||
      Boolean(result.tables.some((t) => /diekstrak dengan ai/i.test(t.notes ?? "")));
    savePublicationToDb(
      {
        key: existing.key,
        pubTitle: existing.pubTitle,
        domain: existing.domain,
        ...(existing.domainName ? { domainName: existing.domainName } : {}),
        ...(existing.officialUrl ? { officialUrl: existing.officialUrl } : {}),
        totalPages: result.totalPages,
        summary: result.summary,
        catalog: result.catalog,
        tables: result.tables,
        matchedPageNumbers: result.matchedPageNumbers,
        indexedAt: new Date().toISOString(),
      },
      {
        scannedPdf: result.scannedPdf,
        quality: result.quality,
        extractedBy: usedAi ? "ai" : "deterministic",
      },
    );
    evictPdfIndexMemoryKey(existing.key);

    return NextResponse.json({
      ok: true,
      message: `Ekstraksi ulang "${existing.pubTitle}" selesai (${result.tables.length} tabel, ${Math.round(
        performance.now() - t0,
      )} ms, mode: ${usedAi ? "AI" : "Teks"}).`,
      ...resolveSnapshot(),
    });
  } catch (err) {
    log.error({ action: input.action, err: err instanceof Error ? err.message : String(err) }, "Admin PDF action failed");
    return NextResponse.json(
      { error: "Operasi ekstraksi admin gagal dijalankan." },
      { status: 500 },
    );
  }
}
