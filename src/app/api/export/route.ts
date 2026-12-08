import { NextResponse } from "next/server";
import { z } from "zod";
import { buildXlsxBuffer } from "@/lib/export/xlsx";
import {
  createSafeRecord,
  isUnsafePrototypeKey,
  neutralizeSpreadsheetFormula,
  safeObjectGet,
} from "@/lib/security/export-guard";
import {
  checkRateLimit,
  readJsonWithLimit,
} from "@/lib/security/rate-limit";

type ExportCell = string | number | null | undefined;
type ExportRowInput = Record<string, ExportCell> | ExportCell[];

const MAX_EXPORT_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_EXPORT_HEADERS = 100;
const MAX_EXPORT_ROWS = 10_000;

const exportCellSchema = z.union([z.string(), z.number(), z.null(), z.undefined()]);
const exportRowSchema = z.union([
  z.array(exportCellSchema),
  z.record(z.string(), exportCellSchema),
]);

const exportFormatSchema = z.enum(["csv", "json", "xlsx"]);
const exportMetadataSchema = z
  .object({
    source: z.string().max(300).optional(),
    domain: z.string().max(200).optional(),
    unit: z.string().max(150).optional(),
    updatedAt: z.string().max(150).optional(),
    notes: z.string().max(2000).optional(),
    officialUrl: z.string().max(1000).optional(),
  })
  .optional();
const exportHeadersSchema = z
  .array(z.string().max(200))
  .min(1)
  .max(MAX_EXPORT_HEADERS)
  .refine(
    (headers) => headers.every((h) => !isUnsafePrototypeKey(h)),
    "Header mengandung properti terlarang.",
  );
const exportRowsArraySchema = z.array(exportRowSchema).max(MAX_EXPORT_ROWS);
const exportTitleSchema = z.string().max(500).optional();

/**
 * Escapes a single cell according to RFC-4180 CSV rules and neutralizes
 * spreadsheet formula injection (CWE-1236) while preserving finite negative numbers.
 */
export function escapeCsvCell(value: ExportCell): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  const str = typeof value === "number" ? raw : neutralizeSpreadsheetFormula(raw);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildSafeFilename(title: unknown, ext: "csv" | "json" | "xlsx"): string {
  const base =
    typeof title === "string" && title.trim()
      ? title
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 64)
      : "bps-data";
  return `${base || "bps-data"}.${ext}`;
}

function normalizeRowToRecord(
  row: ExportRowInput,
  headers: string[],
): Record<string, string | number | null> {
  const record = createSafeRecord<string | number | null>();
  if (Array.isArray(row)) {
    headers.forEach((h, idx) => {
      if (isUnsafePrototypeKey(h)) return;
      const val = row[idx];
      record[h] = val === undefined ? null : val;
    });
    return record;
  }
  if (row && typeof row === "object") {
    for (const h of headers) {
      if (isUnsafePrototypeKey(h)) continue;
      const val = safeObjectGet(row, h);
      record[h] = val === undefined ? null : val;
    }
    return record;
  }
  for (const h of headers) {
    if (isUnsafePrototypeKey(h)) continue;
    record[h] = null;
  }
  return record;
}

export async function POST(req: Request): Promise<NextResponse> {
  const rateLimitRes = await checkRateLimit(req, "export");
  if (rateLimitRes) return rateLimitRes;

  const bodyResult = await readJsonWithLimit(req, MAX_EXPORT_BODY_BYTES);
  if (!bodyResult.ok) return bodyResult.response;

  const rawBody = bodyResult.data;
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Format JSON permintaan ekspor tidak valid." },
      { status: 400 },
    );
  }

  const bodyObj = rawBody as Record<string, unknown>;

  const formatParsed = exportFormatSchema.safeParse(safeObjectGet(bodyObj, "format"));
  if (!formatParsed.success) {
    return NextResponse.json(
      { error: "Parameter 'format' harus bernilai 'csv', 'json', atau 'xlsx'." },
      { status: 400 },
    );
  }

  const headersParsed = exportHeadersSchema.safeParse(safeObjectGet(bodyObj, "headers"));
  if (!headersParsed.success) {
    return NextResponse.json(
      {
        error:
          "Parameter 'headers' wajib berupa array string non-kosong (maksimal 100 kolom) tanpa properti terlarang.",
      },
      { status: 400 },
    );
  }

  const rawRows = safeObjectGet(bodyObj, "rows");
  if (!Array.isArray(rawRows)) {
    return NextResponse.json(
      { error: "Parameter 'rows' wajib berupa array." },
      { status: 400 },
    );
  }

  if (rawRows.length === 0) {
    return NextResponse.json(
      { error: "Data baris kosong tidak dapat diekspor." },
      { status: 400 },
    );
  }

  const rowsParsed = exportRowsArraySchema.safeParse(rawRows);
  if (!rowsParsed.success) {
    return NextResponse.json(
      {
        error: `Parameter 'rows' tidak valid atau melebihi batas maksimal ${MAX_EXPORT_ROWS} baris.`,
      },
      { status: 400 },
    );
  }

  const titleParsed = exportTitleSchema.safeParse(safeObjectGet(bodyObj, "title"));
  const safeTitle = titleParsed.success ? titleParsed.data : undefined;
  const metaParsed = exportMetadataSchema.safeParse(safeObjectGet(bodyObj, "metadata"));
  const safeMeta = metaParsed.success ? metaParsed.data : undefined;

  const format = formatParsed.data;
  const headers = headersParsed.data;
  const rows = rowsParsed.data;
  const filename = buildSafeFilename(safeTitle, format);

  if (format === "xlsx") {
    const matrix = rows.map((row) => {
      if (Array.isArray(row)) {
        return headers.map((_, idx) => row[idx] ?? null);
      }
      const rec = row && typeof row === "object" ? row : null;
      return headers.map((h) => safeObjectGet(rec, h) ?? null);
    });
    const xlsxBuf = buildXlsxBuffer(headers, matrix, {
      title: safeTitle,
      source: safeMeta?.source,
      domain: safeMeta?.domain,
      unit: safeMeta?.unit,
      updatedAt: safeMeta?.updatedAt,
      notes: safeMeta?.notes,
      officialUrl: safeMeta?.officialUrl,
      exportedAt: new Date().toISOString(),
    });
    return new NextResponse(new Uint8Array(xlsxBuf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (format === "csv") {
    const headerLine = headers.map((h) => escapeCsvCell(h)).join(",");
    const dataLines = rows.map((row) => {
      if (Array.isArray(row)) {
        return headers.map((_, idx) => escapeCsvCell(row[idx])).join(",");
      }
      const rec = row && typeof row === "object" ? row : null;
      return headers
        .map((h) => escapeCsvCell(safeObjectGet(rec, h)))
        .join(",");
    });

    const csvContent = `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`;
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const normalizedRows = rows.map((r) => normalizeRowToRecord(r, headers));
  const jsonPayload = JSON.stringify(
    {
      title: safeTitle,
      exportedAt: new Date().toISOString(),
      headers,
      rows: normalizedRows,
    },
    null,
    2,
  );

  return new NextResponse(jsonPayload, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
