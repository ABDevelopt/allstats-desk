import { NextRequest, NextResponse } from "next/server";
import {
  extractPdfRelevantPages,
  isAllowedBpsPdfUrl,
} from "@/lib/bps/pdf-extractor";

const MAX_PROXY_BYTES = 25 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url")?.trim() ?? "";
  const mode = request.nextUrl.searchParams.get("mode")?.trim() ?? "preview";
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  if (!rawUrl || !isAllowedBpsPdfUrl(rawUrl)) {
    return NextResponse.json(
      { error: "URL PDF harus berasal dari domain resmi *.bps.go.id." },
      { status: 400 },
    );
  }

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
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Gagal mengekstrak teks PDF publikasi BPS.",
        },
        { status: 502 },
      );
    }
  }

  const controller = new AbortController();
  const connectTimer = setTimeout(() => controller.abort(), 25000);

  try {
    const upstream = await fetch(rawUrl, {
      headers: {
        "User-Agent": "BpsDataAgent/1.0",
        Accept: "application/pdf,*/*",
      },
      signal: controller.signal,
    });
    clearTimeout(connectTimer);

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Gagal memuat PDF (${upstream.status}).` },
        { status: 502 },
      );
    }

    const contentLength = Number(upstream.headers.get("content-length") ?? "0");
    if (contentLength > MAX_PROXY_BYTES) {
      return NextResponse.json(
        { error: "Ukuran PDF melebihi batas pratinjau 25 MB." },
        { status: 413 },
      );
    }

    if (!upstream.body) {
      return NextResponse.json(
        { error: "Berkas PDF kosong dari server BPS." },
        { status: 502 },
      );
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="publikasi-bps.pdf"',
        "Cache-Control": "public, max-age=900",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    clearTimeout(connectTimer);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Gagal mengambil berkas PDF dari portal BPS.",
      },
      { status: 502 },
    );
  }
}
