import { NextResponse } from "next/server";

type ExportCell = string | number | null | undefined;
type ExportRowInput = Record<string, ExportCell> | ExportCell[];

interface ExportRequestBody {
  format?: unknown;
  title?: unknown;
  headers?: unknown;
  rows?: unknown;
}

/** Escapes a single cell according to RFC-4180 CSV rules. */
export function escapeCsvCell(value: ExportCell): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildSafeFilename(title: unknown, ext: "csv" | "json"): string {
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
  const record: Record<string, string | number | null> = {};
  if (Array.isArray(row)) {
    headers.forEach((h, idx) => {
      const val = row[idx];
      record[h] = val === undefined ? null : val;
    });
    return record;
  }
  if (row && typeof row === "object") {
    for (const h of headers) {
      const val = row[h];
      record[h] = val === undefined ? null : val;
    }
    return record;
  }
  for (const h of headers) {
    record[h] = null;
  }
  return record;
}

export async function POST(req: Request): Promise<NextResponse> {
  let body: ExportRequestBody;
  try {
    body = (await req.json()) as ExportRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Format JSON permintaan ekspor tidak valid." },
      { status: 400 },
    );
  }

  const format = body?.format;
  if (format !== "csv" && format !== "json") {
    return NextResponse.json(
      { error: "Parameter 'format' harus bernilai 'csv' atau 'json'." },
      { status: 400 },
    );
  }

  if (
    !Array.isArray(body.headers) ||
    body.headers.length === 0 ||
    !body.headers.every((h) => typeof h === "string")
  ) {
    return NextResponse.json(
      { error: "Parameter 'headers' wajib berupa array string non-kosong." },
      { status: 400 },
    );
  }

  if (!Array.isArray(body.rows)) {
    return NextResponse.json(
      { error: "Parameter 'rows' wajib berupa array." },
      { status: 400 },
    );
  }

  if (body.rows.length === 0) {
    return NextResponse.json(
      { error: "Data baris kosong tidak dapat diekspor." },
      { status: 400 },
    );
  }

  const headers = body.headers as string[];
  const rows = body.rows as ExportRowInput[];
  const filename = buildSafeFilename(body.title, format);

  if (format === "csv") {
    const headerLine = headers.map((h) => escapeCsvCell(h)).join(",");
    const dataLines = rows.map((row) => {
      if (Array.isArray(row)) {
        return headers.map((_, idx) => escapeCsvCell(row[idx])).join(",");
      }
      const rec = row && typeof row === "object" ? row : {};
      return headers.map((h) => escapeCsvCell(rec[h])).join(",");
    });

    const csvContent = `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`;
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const normalizedRows = rows.map((r) => normalizeRowToRecord(r, headers));
  const jsonPayload = JSON.stringify(
    {
      title: typeof body.title === "string" ? body.title : undefined,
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
    },
  });
}
