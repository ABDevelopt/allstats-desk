import { describe, expect, it } from "vitest";
import { POST } from "../route";
import { escapeCsvCell } from "@/lib/export/csv";

describe("POST /api/export", () => {
  it("escapeCsvCell handles nullish values, numbers, quotes, commas, and newlines", () => {
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
    expect(escapeCsvCell(42.5)).toBe("42.5");
    expect(escapeCsvCell("biasa")).toBe("biasa");
    expect(escapeCsvCell("a,b")).toBe('"a,b"');
    expect(escapeCsvCell('kata "kuot"')).toBe('"kata ""kuot"""');
    expect(escapeCsvCell("baris1\r\nbaris2")).toBe('"baris1\r\nbaris2"');
  });

  it("returns 400 on malformed JSON body", async () => {
    const req = new Request("http://localhost/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("Format JSON");
  });

  it("returns 400 for unsupported format values", async () => {
    for (const badFormat of ["xml", "parquet", "", undefined, 123]) {
      const req = new Request("http://localhost/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: badFormat,
          headers: ["Wilayah"],
          rows: [["Indonesia"]],
        }),
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toContain("format");
    }
  });

  it("returns 400 when headers are missing, empty, or contain non-strings", async () => {
    for (const badHeaders of [undefined, [], ["Wilayah", 123], "Wilayah"]) {
      const req = new Request("http://localhost/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "csv",
          headers: badHeaders,
          rows: [],
        }),
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toContain("headers");
    }
  });

  it("returns 400 when rows is not an array", async () => {
    for (const badRows of [undefined, null, { a: 1 }, "row"]) {
      const req = new Request("http://localhost/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "json",
          headers: ["Wilayah"],
          rows: badRows,
        }),
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toContain("rows");
    }
  });

  it("returns 400 when rows is an empty array", async () => {
    for (const format of ["csv", "json"] as const) {
      const req = new Request("http://localhost/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format,
          headers: ["Wilayah"],
          rows: [],
        }),
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe("Data baris kosong tidak dapat diekspor.");
    }
  });

  it("exports array-based rows to CSV with UTF-8 BOM and sanitized fallback filename", async () => {
    const req = new Request("http://localhost/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format: "csv",
        title: "!!!",
        headers: ["Wilayah", "2024", "2025"],
        rows: [
          ["Indonesia", 9.03, null],
          ["Kalimantan, Timur", undefined, 5.78],
        ],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="bps-data.csv"',
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      await res.arrayBuffer(),
    );
    expect(text).toBe(
      '\uFEFFWilayah,2024,2025\r\nIndonesia,9.03,\r\n"Kalimantan, Timur",,5.78',
    );
  });

  it("exports array and object rows to JSON, filling missing cells with null and sanitizing filename", async () => {
    const req = new Request("http://localhost/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format: "json",
        title: "../Inflasi: Nasional (2026)!",
        headers: ["Bulan", "Nilai"],
        rows: [["November 2026", 3.01], { Bulan: "Desember 2026" }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="inflasi-nasional-2026.json"',
    );
    const payload = (await res.json()) as {
      title?: string;
      exportedAt: string;
      headers: string[];
      rows: Array<Record<string, string | number | null>>;
    };
    expect(payload.title).toBe("../Inflasi: Nasional (2026)!");
    expect(Number.isNaN(Date.parse(payload.exportedAt))).toBe(false);
    expect(payload.headers).toEqual(["Bulan", "Nilai"]);
    expect(payload.rows).toEqual([
      { Bulan: "November 2026", Nilai: 3.01 },
      { Bulan: "Desember 2026", Nilai: null },
    ]);
  });

  it("exports multi-sheet OOXML .xlsx with Data and Metadata sheets", async () => {
    const req = new Request("http://localhost/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format: "xlsx",
        title: "Kemiskinan Kalimantan Timur 2026",
        headers: ["Wilayah", "2025", "2026"],
        rows: [
          ["Kalimantan Timur", 5.78, 5.42],
          ["Indonesia", 8.57, 8.25],
        ],
        metadata: {
          source: "Badan Pusat Statistik (BPS)",
          domain: "Kalimantan Timur",
          unit: "Persen",
        },
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="kemiskinan-kalimantan-timur-2026.xlsx"',
    );

    const bytes = new Uint8Array(await res.arrayBuffer());
    // Standard ZIP local file header signature PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    const ascii = new TextDecoder("latin1").decode(bytes);
    expect(ascii).toContain("xl/worksheets/sheet1.xml");
    expect(ascii).toContain("xl/worksheets/sheet2.xml");
    expect(ascii).toContain("xl/workbook.xml");
  });
});
