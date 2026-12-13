import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";
import { GET, POST } from "../route";
import {
  buildDynamicShareUrl,
  encodeDynamicViewHash,
  parseDynamicViewHash,
} from "@/lib/bps/dynamic-url-state";

describe("dynamic-url-state helpers", () => {
  it("round-trips valid dynamic table hash states and rejects malformed inputs", () => {
    const hash = encodeDynamicViewHash({
      domain: "6409",
      varId: "361",
      th: "123;124;125",
      turvar: "10",
      turtahun: "1",
      transposed: true,
      rowFilter: "Penajam",
    });

    expect(hash).toContain("#bps-dyn=");
    expect(parseDynamicViewHash(hash)).toEqual({
      domain: "6409",
      varId: "361",
      th: "123;124;125",
      turvar: "10",
      turtahun: "1",
      transposed: true,
      rowFilter: "Penajam",
    });

    expect(parseDynamicViewHash("#other=123")).toBeNull();
    expect(parseDynamicViewHash("#bps-dyn=domain=bad&var=abc")).toBeNull();
    expect(
      buildDynamicShareUrl("https://allstats.bps.go.id/#old", {
        domain: "0000",
        varId: "70",
        th: "124;125",
      }),
    ).toBe("https://allstats.bps.go.id/#bps-dyn=domain=0000&var=70&th=124%3B125");
  });
});

describe("/api/bps/dynamic route", () => {
  const originalKey = process.env.BPS_API_KEY;

  beforeEach(() => {
    process.env.BPS_API_KEY = createEphemeralTestCredential("bps");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalKey !== undefined) {
      process.env.BPS_API_KEY = originalKey;
    } else {
      delete process.env.BPS_API_KEY;
    }
  });

  it("validates varId on GET and returns dynamic dimensions", async () => {
    const badReq = new NextRequest("http://localhost/api/bps/dynamic?action=dimensions&varId=abc");
    const badRes = await GET(badReq);
    expect(badRes.status).toBe(400);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const u = String(url);
        if (u.includes("/model/th/")) {
          return new Response(
            JSON.stringify({
              status: "OK",
              "data-availability": "available",
              data: [
                { total: 2 },
                [
                  { th_id: 124, th: "2024" },
                  { th_id: 125, th: "2025" },
                ],
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            status: "OK",
            "data-availability": "available",
            data: [{ total: 0 }, []],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const okReq = new NextRequest(
      "http://localhost/api/bps/dynamic?action=dimensions&domain=0000&varId=70",
    );
    const okRes = await GET(okReq);
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.domain).toBe("0000");
    expect(body.varId).toBe("70");
    expect(body.dimensions.th).toEqual([
      { val: 124, label: "2024" },
      { val: 125, label: "2025" },
    ]);
  });

  it("POST returns sanitized dynamic table & chart without exposing apiEndpoint", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: "OK",
            "data-availability": "available",
            labelvervar: "38 Provinsi",
            var: [
              {
                val: 70,
                label: "Kepadatan Penduduk menurut Provinsi",
                unit: "Jiwa/km2",
                subj: "Kependudukan",
                note: "<p>Sumber: BPS.</p>",
              },
            ],
            vervar: [{ val: 1100, label: "ACEH" }],
            turvar: [{ val: 0, label: "Tidak ada" }],
            tahun: [
              { val: 124, label: "2024" },
              { val: 125, label: "2025" },
            ],
            turtahun: [{ val: 0, label: "Tahun" }],
            datacontent: {
              "11007001240": 95,
              "11007001250": 97,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const req = new NextRequest("http://localhost/api/bps/dynamic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        domain: "0000",
        varId: "70",
        th: ["124", "125"],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.table.headers).toEqual(["38 Provinsi", "2024", "2025"]);
    expect(json.table.rows).toEqual([["ACEH", 95, 97]]);
    expect(json.table.notes).toBe("Sumber: BPS.");
    expect(json.table.apiEndpoint).toBeUndefined();
    expect(json.chart?.chartType).toBe("line");
  });
});
