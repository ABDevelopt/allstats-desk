import { GoogleGenAI } from "@google/genai";
import { PDFDocument } from "pdf-lib";
import { extractText } from "unpdf";
import type { BpsTableResult } from "./types";

const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB safety cap
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 8;

interface CachedPdfData {
  bytes: Uint8Array;
  pages: string[];
  fetchedAt: number;
}

const pdfCache = new Map<string, CachedPdfData>();

/** Validates that a PDF URL points strictly to an official BPS HTTPS domain (anti-SSRF). */
export function isAllowedBpsPdfUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "bps.go.id" || host.endsWith(".bps.go.id");
  } catch {
    return false;
  }
}

function tokenizeQuery(query: string): string[] {
  const stop = new Set([
    "cari",
    "data",
    "bps",
    "tabel",
    "publikasi",
    "pdf",
    "tentang",
    "yang",
    "dan",
    "atau",
    "di",
    "ke",
    "dari",
    "untuk",
    "pada",
    "menurut",
    "terbaru",
    "tahun",
    "indonesia",
    "kabupaten",
    "kota",
    "provinsi",
  ]);
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/gi, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !stop.has(t));
}

function isLikelyTocLine(line: string): boolean {
  return /\.{3,}\s*\d{1,4}\s*$/.test(line) || /\bdaftar\s+(isi|tabel|gambar)\b/i.test(line);
}

/**
 * Extracts referenced page numbers from Table of Contents / List of Tables lines
 * matching the query tokens (e.g. `Tabel 4.1 Penduduk Miskin ...... 112`).
 */
export function findTocReferencedPages(pages: string[], tokens: string[], totalPages: number): number[] {
  if (tokens.length === 0) return [];
  const referenced = new Set<number>();
  const scanLimit = Math.min(pages.length, 25);

  for (let i = 0; i < scanLimit; i++) {
    const lines = pages[i].split(/\r?\n/);
    for (const line of lines) {
      if (!isLikelyTocLine(line)) continue;
      const lower = line.toLowerCase();
      const hits = tokens.filter((t) => lower.includes(t)).length;
      if (hits === 0) continue;

      const pageMatch = line.match(/(\d{1,4})\s*$/);
      if (pageMatch) {
        const printedPage = Number.parseInt(pageMatch[1], 10);
        if (printedPage >= 1 && printedPage <= totalPages) {
          // Roman front-matter offsets printed page numbers slightly forward in PDF indices
          referenced.add(printedPage);
          if (printedPage + 10 <= totalPages) referenced.add(printedPage + 10);
        }
      }
    }
  }

  return [...referenced];
}

export function scorePageForQuery(
  pageText: string,
  pageNumberOneBased: number,
  tokens: string[],
  tocBoostPages: Set<number>
): number {
  const lower = pageText.toLowerCase();
  let score = 0;

  for (const token of tokens) {
    if (lower.includes(token)) {
      const occurrences = lower.split(token).length - 1;
      score += 10 + Math.min(occurrences, 5) * 2;
    }
  }

  if (score === 0 && !tocBoostPages.has(pageNumberOneBased)) {
    return 0;
  }

  if (tocBoostPages.has(pageNumberOneBased)) {
    score += 8;
  }

  // Boost pages that actually contain numeric tables (multiple numeric cells)
  const numericTokens = pageText.match(/\b\d+(?:[.,]\d+)?%?/g)?.length ?? 0;
  if (numericTokens >= 15) score += 6;
  if (/\btabel\s+\d+/i.test(pageText)) score += 5;

  // Slightly penalize pure TOC pages so content pages rank higher
  const tocLines = pageText.split(/\r?\n/).filter(isLikelyTocLine).length;
  if (tocLines >= 4) score = Math.max(1, score - 8);

  return score;
}

async function fetchAndCachePdf(pdfUrl: string): Promise<CachedPdfData> {
  const now = Date.now();
  const cached = pdfCache.get(pdfUrl);
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return cached;
  }

  const response = await fetch(pdfUrl, {
    headers: {
      Accept: "application/pdf,*/*",
      "User-Agent": "BpsDataAgent/1.0",
    },
    signal: AbortSignal.timeout(25_000),
  });

  if (!response.ok) {
    throw new Error(`Gagal mengunduh PDF BPS (HTTP ${response.status}).`);
  }

  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > MAX_PDF_BYTES) {
    throw new Error(`Ukuran PDF melebihi batas ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB.`);
  }

  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_PDF_BYTES) {
    throw new Error(`Ukuran PDF melebihi batas ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB.`);
  }

  const bytes = new Uint8Array(arrayBuffer);
  // Clone bytes for unpdf because PDF.js may detach underlying buffers
  const extracted = await extractText(bytes.slice(), { mergePages: false });
  const pages = Array.isArray(extracted.text)
    ? extracted.text
    : [String(extracted.text ?? "")];

  if (pdfCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = pdfCache.keys().next().value;
    if (oldestKey) pdfCache.delete(oldestKey);
  }

  const entry: CachedPdfData = { bytes, pages, fetchedAt: now };
  pdfCache.set(pdfUrl, entry);
  return entry;
}

export interface PdfRelevantPagesResult {
  totalPages: number;
  matchedPages: Array<{ page: number; text: string; score: number }>;
  slicedPdfBase64?: string;
}

/**
 * Downloads an official BPS PDF publication, indexes its pages with `unpdf`,
 * selects the top relevant pages for `query`, and slices them with `pdf-lib`.
 */
export async function extractPdfRelevantPages(
  pdfUrl: string,
  query: string,
  maxPages = 4
): Promise<PdfRelevantPagesResult> {
  if (!isAllowedBpsPdfUrl(pdfUrl)) {
    throw new Error("URL PDF harus berasal dari domain resmi *.bps.go.id.");
  }

  const { bytes, pages } = await fetchAndCachePdf(pdfUrl);
  const tokens = tokenizeQuery(query);
  const tocBoost = new Set(findTocReferencedPages(pages, tokens, pages.length));

  const scored = pages
    .map((text, idx) => ({
      page: idx + 1,
      text,
      score:
        tokens.length > 0
          ? scorePageForQuery(text, idx + 1, tokens, tocBoost)
          : idx < maxPages
            ? 1
            : 0,
    }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score);

  const selected = (scored.length > 0
    ? scored.slice(0, maxPages)
    : pages.slice(0, Math.min(maxPages, pages.length)).map((text, idx) => ({
        page: idx + 1,
        text,
        score: 1,
      }))
  ).sort((a, b) => a.page - b.page);

  let slicedPdfBase64: string | undefined;
  try {
    const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const outDoc = await PDFDocument.create();
    const indices = selected
      .map((s) => s.page - 1)
      .filter((i) => i >= 0 && i < srcDoc.getPageCount());
    if (indices.length > 0) {
      const copied = await outDoc.copyPages(srcDoc, indices);
      for (const p of copied) outDoc.addPage(p);
      const outBytes = await outDoc.save();
      slicedPdfBase64 = Buffer.from(outBytes).toString("base64");
    }
  } catch {
    // Non-fatal: text-only fallback still works via `matchedPages`
  }

  return {
    totalPages: pages.length,
    matchedPages: selected,
    slicedPdfBase64,
  };
}

export interface PdfExtractionOutput {
  summary: string;
  tables: BpsTableResult[];
  matchedPageNumbers: number[];
  totalPages: number;
  excerpts: Array<{ page: number; excerpt: string }>;
}

interface GeminiPdfTableSchema {
  summary?: string;
  tables?: Array<{
    title?: string;
    unit?: string;
    pageNumbers?: number[];
    headers?: string[];
    rows?: Array<Array<string | number | null>>;
    notes?: string;
  }>;
}

/**
 * Extracts structured statistical tables and grounded excerpts from an official BPS PDF
 * publication, using Gemini multimodal PDF inspection when `GEMINI_API_KEY` is configured
 * or falling back to clean page excerpts otherwise.
 */
export async function extractTableFromPublicationPdf(options: {
  pdfUrl: string;
  pubTitle: string;
  query: string;
  domain?: string;
  domainName?: string;
  officialUrl?: string;
  geminiApiKey?: string;
}): Promise<PdfExtractionOutput> {
  const {
    pdfUrl,
    pubTitle,
    query,
    domain = "0000",
    domainName = "BPS RI (Nasional)",
    officialUrl,
    geminiApiKey,
  } = options;

  const relevant = await extractPdfRelevantPages(pdfUrl, query, 4);
  const matchedPageNumbers = relevant.matchedPages.map((p) => p.page);
  const excerpts = relevant.matchedPages.map((p) => ({
    page: p.page,
    excerpt: p.text.replace(/\s+/g, " ").trim().slice(0, 900),
  }));

  const key = (geminiApiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
  if (key && relevant.slicedPdfBase64) {
    try {
      const ai = new GoogleGenAI({ apiKey: key });
      const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
      const pageList = matchedPageNumbers.join(", ");

      const prompt = `Anda adalah asisten ekstraktor tabel statistik resmi BPS.
Dari potongan halaman PDF publikasi "${pubTitle}" (halaman PDF: ${pageList}) untuk pertanyaan pengguna: "${query}",
ekstrak tabel statistik atau angka yang paling relevan secara PERSIS seperti tertulis di dokumen (JANGAN mengarang atau mengubah angka).

Balas HANYA dalam format JSON valid tanpa markdown fence:
{
  "summary": "Ringkasan singkat angka/temuan dari halaman PDF beserta nomor halamannya",
  "tables": [
    {
      "title": "Judul tabel sesuai PDF",
      "unit": "Satuan (misal Persen, Jiwa, Rupiah) atau kosong",
      "pageNumbers": [12],
      "headers": ["Kolom 1", "Kolom 2"],
      "rows": [["Baris 1", 12.34]],
      "notes": "Catatan kaki/sumber jika ada"
    }
  ]
}
Jika halaman yang diberikan tidak memuat data yang ditanyakan, isi "tables": [] dan jelaskan apa yang ada di halaman tersebut.`;

      const resp = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  mimeType: "application/pdf",
                  data: relevant.slicedPdfBase64,
                },
              },
              { text: prompt },
            ],
          },
        ],
      });

      const rawText = (resp.text ?? "").trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as GeminiPdfTableSchema;
        const tables: BpsTableResult[] = (parsed.tables ?? [])
          .filter((t) => Array.isArray(t.headers) && t.headers.length > 0 && Array.isArray(t.rows) && t.rows.length > 0)
          .map((t, idx) => ({
            id: `pdf-${Buffer.from(pubTitle).toString("base64url").slice(0, 12)}-${idx + 1}`,
            title: `${t.title || pubTitle} (Hal. PDF ${
              t.pageNumbers?.length ? t.pageNumbers.join(", ") : pageList
            })`,
            domain,
            domainName,
            source: "publication-pdf",
            ...(t.unit ? { unit: t.unit } : {}),
            headers: t.headers!,
            rows: t.rows!,
            notes: [
              t.notes,
              `Diekstrak dari PDF Publikasi "${pubTitle}" (halaman PDF: ${
                t.pageNumbers?.length ? t.pageNumbers.join(", ") : pageList
              } dari ${relevant.totalPages} hal.).`,
            ]
              .filter(Boolean)
              .join(" "),
            officialUrl: officialUrl ?? pdfUrl,
          }));

        return {
          summary:
            parsed.summary?.trim() ||
            `Berhasil mengekstrak ${tables.length} tabel dari publikasi PDF "${pubTitle}" (hal. ${pageList}).`,
          tables,
          matchedPageNumbers,
          totalPages: relevant.totalPages,
          excerpts,
        };
      }
    } catch {
      // Fall through cleanly to local text excerpt output
    }
  }

  return {
    summary: `Ditemukan ${relevant.matchedPages.length} halaman relevan (hal. ${matchedPageNumbers.join(
      ", "
    )} dari ${relevant.totalPages} hal.) pada publikasi PDF "${pubTitle}".`,
    tables: [],
    matchedPageNumbers,
    totalPages: relevant.totalPages,
    excerpts,
  };
}
