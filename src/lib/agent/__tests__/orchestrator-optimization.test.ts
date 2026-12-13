import { afterEach, describe, expect, it, vi } from "vitest";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";

const generateContentMock = vi.fn();

vi.mock("@google/genai", async () => {
  const actual = await vi.importActual<typeof import("@google/genai")>("@google/genai");
  return {
    ...actual,
    GoogleGenAI: class MockGoogleGenAI {
      models = {
        generateContent: generateContentMock,
      };
    },
  };
});

import {
  findUngroundedNumbers,
  isConceptualOnlyQuery,
  resetGeminiKeyCooldowns,
  runBpsDataAgent,
} from "../orchestrator";
import { parseBpsTableUrl } from "@/lib/bps/url";

describe("Layer 4: Orchestrator Pre-Resolved Region Hint & Smart Auto-Table Recovery", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    generateContentMock.mockReset();
    resetGeminiKeyCooldowns();
    vi.restoreAllMocks();
  });

  it("distinguishes conceptual definition queries from quantitative data queries", () => {
    expect(isConceptualOnlyQuery("apa bedanya PDRB ADHB dan ADHK?")).toBe(true);
    expect(isConceptualOnlyQuery("apa itu ICOR?")).toBe(true);
    expect(isConceptualOnlyQuery("apa beda KBJI dan KBLI?")).toBe(true);
    expect(isConceptualOnlyQuery("komponen penyusun IPM")).toBe(true);

    expect(isConceptualOnlyQuery("berapa PDRB Kaltim 2025?", true)).toBe(false);
    expect(isConceptualOnlyQuery("daya beli petani kalimantan timur", true)).toBe(false);
    expect(isConceptualOnlyQuery("data kemiskinan terbaru")).toBe(false);
    expect(isConceptualOnlyQuery("inflasi 2025")).toBe(false);
  });

  it("pre-resolves explicit region 'indonesia' -> 0000 and bypasses Auto-Table Recovery for conceptual questions", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    process.env.BPS_API_KEY = createEphemeralTestCredential("bps");

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    // 1. Conceptual-only query -> 0 tool calls, 0 recovery fetches
    generateContentMock.mockResolvedValueOnce({
      text: "PDRB ADHB menggunakan harga tahun berjalan, sedangkan PDRB ADHK menggunakan harga tahun dasar tetap.",
      functionCalls: [],
    });

    const conceptRes = await runBpsDataAgent("apa bedanya PDRB ADHB dan ADHK?");
    expect(conceptRes.mode).toBe("gemini");
    expect(conceptRes.tables).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();

    // 2. Explicit 'indonesia' region is pre-resolved to 0000 even if Gemini skips resolve_region
    generateContentMock.mockResolvedValueOnce({
      text: "Ringkasan ketimpangan pengeluaran Indonesia tersedia di portal resmi BPS.",
      functionCalls: [],
    });

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: "OK",
        "data-availability": "list-not-available",
        data: "",
      }),
    });

    const indoRes = await runBpsDataAgent("kesenjangan kaya miskin indonesia");
    expect(indoRes.resolvedDomain?.domain_id).toBe("0000");
    expect(indoRes.resolvedDomain?.domain_name).toBe("Indonesia");
    // System instruction received the Pre-Resolved Region Hint
    const sysInst = String(generateContentMock.mock.calls[1][0]?.config?.systemInstruction ?? "");
    expect(sysInst).toContain('domain="0000"');
  });

  it("triggers Smart Auto-Table Recovery when Gemini stops at infographics with 0 tables on a data query", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    process.env.BPS_API_KEY = createEphemeralTestCredential("bps");

    // Simulate Case 1: Gemini only calls search_bps_global (infographics) and returns text with 0 tables
    generateContentMock
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "fc-1",
            name: "search_bps_global",
            args: { query: "nilai tukar petani kalimantan timur", domain: "6400" },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: "Daya beli petani Kalimantan Timur diukur melalui Nilai Tukar Petani (NTP) BPS.",
        functionCalls: [],
      });

    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("searchengine.web.bps.go.id")) {
        return {
          ok: true,
          status: 200,
          text: async () => `
            <div class="card-result">
              <h5 class="fw-medium">Perkembangan Nilai Tukar Petani Provinsi Kalimantan Timur Januari 2026(1)2026-02-02</h5>
              <p class="col-12">Infografis NTP Kaltim.</p>
              <a class="text-body-tertiary" href="https://kaltim.bps.go.id/id/infographic?id=581">Link</a>
            </div>
          `,
        };
      }
      if (url.includes("/list/model/var/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [
                {
                  var_id: 68,
                  title: "Nilai Tukar Petani (NTP)",
                  sub_name: "Nilai Tukar Petani",
                  unit: "Indeks",
                },
              ],
            ],
          }),
        };
      }
      if (url.includes("/list/model/th/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [{ total: 2 }, [{ th_id: 125, th: "2025" }, { th_id: 126, th: "2026" }]],
          }),
        };
      }
      if (url.includes("/list/model/data/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            var: [{ val: 68, label: "Nilai Tukar Petani (NTP)", unit: "Indeks", subj: "Nilai Tukar Petani" }],
            vervar: [{ val: 1, label: "Kalimantan Timur" }],
            turvar: [{ val: 0, label: "Tidak Ada" }],
            tahun: [
              { val: 125, label: "2025" },
              { val: 126, label: "2026" },
            ],
            turtahun: [{ val: 0, label: "Tahunan" }],
            datacontent: {
              "16801250": 144.32,
              "16801260": 149.08,
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: "OK",
          "data-availability": "list-not-available",
          data: "",
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const res = await runBpsDataAgent("daya beli petani kalimantan timur");
    expect(res.resolvedDomain?.domain_id).toBe("6400");
    expect(res.tables.length).toBeGreaterThanOrEqual(1);
    expect(res.tables[0].title).toContain("Nilai Tukar Petani");
    expect(res.charts.length).toBeGreaterThanOrEqual(1);
    expect(res.answer).toContain("149.08");
    expect(res.answer).not.toMatch(/Web API BPS/i);

    const groundedCorpus = [
      res.tables.map((t) => `${t.title} ${t.headers.join(" ")} ${t.rows.flat().join(" ")}`).join(" "),
    ].join(" ");
    expect(findUngroundedNumbers(res.answer, groundedCorpus, "daya beli petani kalimantan timur")).toEqual([]);
  });

  it("prevents unknown regency subdomains from colliding into national domain 0000 in parseBpsTableUrl", () => {
    // Unknown subdomain without embedded domain in base64 -> returns null (never silently 0000!)
    const dynamicHash = Buffer.from("123#2", "utf8").toString("base64");
    expect(
      parseBpsTableUrl(
        `https://slemankab.bps.go.id/id/statistics-table/2/${dynamicHash}/jumlah-menara-bts.html`,
      ),
    ).toBeNull();

    // CSA hash with explicit 3rd #domain segment -> extracts exact domain
    const csaHash = Buffer.from("abc#3#3404", "utf8").toString("base64");
    expect(
      parseBpsTableUrl(
        `https://slemankab.bps.go.id/id/statistics-table/3/${csaHash}/jumlah-menara-bts.html`,
      ),
    ).toEqual({ id: "abc", tablesource: "3", domain: "3404" });
  });

  it("prunes blatantly off-topic tables (Q15 BTS vs Rumah Siap Huni) and supersedes stale 2010-2014 static tables (Q07 IPM)", async () => {
    process.env.GEMINI_API_KEY = createEphemeralTestCredential("gemini");
    process.env.BPS_API_KEY = createEphemeralTestCredential("bps");

    // Case A (Q15): Off-topic table returned for BTS query must be pruned
    generateContentMock
      .mockResolvedValueOnce({
        functionCalls: [
          { id: "fc-bts", name: "get_dynamic_data", args: { domain: "0000", varId: "123" } },
        ],
      })
      .mockResolvedValueOnce({
        text: "Data jumlah menara telekomunikasi BTS tersedia pada publikasi daerah BPS.",
        functionCalls: [],
      });

    const fetchMockA = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/list/model/th/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [{ total: 1 }, [{ th_id: 125, th: "2025" }]],
          }),
        };
      }
      if (url.includes("/list/model/data/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            var: [{ val: 123, label: "Realisasi Pembangunan Rumah Siap Huni (RSH) oleh Perum Perumnas", unit: "Unit" }],
            vervar: [{ val: 1, label: "Indonesia" }],
            turvar: [{ val: 0, label: "Tidak Ada" }],
            tahun: [{ val: 125, label: "2025" }],
            turtahun: [{ val: 0, label: "Tahunan" }],
            datacontent: { "112301250": 5000 },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "OK", "data-availability": "list-not-available", data: "" }),
      };
    });
    vi.stubGlobal("fetch", fetchMockA as unknown as typeof fetch);

    const btsRes = await runBpsDataAgent("jumlah menara telekomunikasi bts");
    expect(btsRes.tables).toHaveLength(0);

    // Case B (Q07): Stale 2010-2014 static table gets superseded at tables[0] by fresh 2025 dynamic IPM table
    generateContentMock.mockReset();
    generateContentMock
      .mockResolvedValueOnce({
        functionCalls: [
          { id: "fc-ipm", name: "get_static_table_detail", args: { domain: "6409", tableId: "old-ipm" } },
        ],
      })
      .mockResolvedValueOnce({
        text: "Berikut perkembangan Indeks Pembangunan Manusia (IPM) Kabupaten Penajam Paser Utara.",
        functionCalls: [],
      });

    const fetchMockB = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/view/") && url.includes("statictable")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: {
              table_id: "old-ipm",
              title: "Indeks Pembangunan Manusia, Menurut Kabupaten / Kota 2010 - 2014",
              updt_date: "2018-06-05",
              table: "<table><tr><th>Wilayah</th><th>2014</th></tr><tr><td>PPU</td><td>68.5</td></tr></table>",
            },
          }),
        };
      }
      if (url.includes("/list/model/var/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { total: 1 },
              [{ var_id: 413, title: "Indeks Pembangunan Manusia (IPM)", sub_name: "IPM", unit: "Indeks" }],
            ],
          }),
        };
      }
      if (url.includes("/list/model/th/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [{ total: 1 }, [{ th_id: 125, th: "2025" }]],
          }),
        };
      }
      if (url.includes("/list/model/data/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            var: [{ val: 413, label: "Indeks Pembangunan Manusia (IPM)", unit: "Indeks" }],
            vervar: [{ val: 1, label: "Penajam Paser Utara" }],
            turvar: [{ val: 0, label: "Tidak Ada" }],
            tahun: [{ val: 125, label: "2025" }],
            turtahun: [{ val: 0, label: "Tahunan" }],
            datacontent: { "141301250": 74.82 },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "OK", "data-availability": "list-not-available", data: "" }),
      };
    });
    vi.stubGlobal("fetch", fetchMockB as unknown as typeof fetch);

    const ipmRes = await runBpsDataAgent("berapa nilai IPM kabupaten penajam paser utara");
    expect(ipmRes.tables.length).toBeGreaterThanOrEqual(1);
    expect(ipmRes.tables[0].title).toBe("Indeks Pembangunan Manusia (IPM)");
    expect(ipmRes.tables[0].headers).toContain("2025");
  });
});
