import { afterEach, describe, expect, it, vi } from "vitest";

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

import { resetGeminiKeyCooldowns, runBpsDataAgent } from "../orchestrator";

describe("Direct publication matching & cover hydration", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    generateContentMock.mockReset();
    resetGeminiKeyCooldowns();
    vi.restoreAllMocks();
  });

  it("hydrates cover & metadata for an exact publication match and skips unrelated dynamic table recovery", async () => {
    process.env.GEMINI_API_KEY = "AIzaTestKeyForPublicationDirect123";
    process.env.BPS_API_KEY = "bps-test-key";

    generateContentMock
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "fc-pub-1",
            name: "search_bps_global",
            args: { query: "Profil Anak Usia Dini 2026", content: "publication" },
          },
        ],
      })
      .mockResolvedValueOnce({
        text:
          "Badan Pusat Statistik (BPS) telah merilis publikasi [Profil Anak Usia Dini 2026](https://www.bps.go.id/id/publication/2026/12/04/b75dfd9dc6b3e0f2fffc1996/profil-anak-usia-dini-2026.html) pada 4 Desember 2026.",
        functionCalls: [],
      });

    const calledUrls: string[] = [];
    const fetchMock = vi.fn(
      async (
        input: string | URL,
      ): Promise<{
        ok: boolean;
        status: number;
        text?: () => Promise<string>;
        json?: () => Promise<unknown>;
      }> => {
      const url = String(input);
      calledUrls.push(url);

      if (url.includes("searchengine.web.bps.go.id")) {
        return {
          ok: true,
          status: 200,
          text: async () => `
            <div class="card-result">
              <span class="badge">Publikasi</span>
              <h5 class="fw-medium">Profil Anak Usia Dini 2026</h5>
              <p class="col-12">Publikasi resmi kondisi anak usia dini di Indonesia.</p>
              <small>2026-12-04</small>
              <a class="text-body-tertiary" href="https://www.bps.go.id/id/publication/2026/12/04/b75dfd9dc6b3e0f2fffc1996/profil-anak-usia-dini-2026.html">Link</a>
            </div>
            <div class="card-result">
              <span class="badge">Publikasi</span>
              <h5 class="fw-medium">Profil Anak Usia Dini 2022</h5>
              <p class="col-12">Edisi 2022.</p>
              <small>2022-12-13</small>
              <a class="text-body-tertiary" href="https://www.bps.go.id/id/publication/2022/12/13/dea4ac1faa8b3e121c9fb925/profil-anak-usia-dini-2022.html">Link</a>
            </div>
          `,
        };
      }

      if (url.includes("/view/domain/0000/model/publication/") && url.includes("b75dfd9dc6b3e0f2fffc1996")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: {
              pub_id: "b75dfd9dc6b3e0f2fffc1996",
              title: "Profil Anak Usia Dini 2026",
              kat_no: "4103021",
              issn: "3089-4344",
              rl_date: "2026-12-04",
              size: "6.42 MB",
              abstract: "Kondisi anak usia dini di Indonesia berdasarkan Susenas.",
              cover: "https://webapi.bps.go.id/cover.php?f=profil-aud-2026",
              pdf: "https://webapi.bps.go.id/download.php?f=profil-aud-2026.pdf",
            },
          }),
        };
      }

      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "OK", "data-availability": "list-not-available", data: "" }),
      };
    });

    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const result = await runBpsDataAgent("Profil Anak Usia Dini 2026");

    expect(result.mode).toBe("gemini");
    expect(result.featuredPublication).toBeDefined();
    expect(result.featuredPublication?.id).toBe("b75dfd9dc6b3e0f2fffc1996");
    expect(result.featuredPublication?.title).toBe("Profil Anak Usia Dini 2026");
    expect(result.featuredPublication?.coverUrl).toBe(
      "https://webapi.bps.go.id/cover.php?f=profil-aud-2026",
    );
    expect(result.featuredPublication?.pdfUrl).toBe(
      "https://webapi.bps.go.id/download.php?f=profil-aud-2026.pdf",
    );
    expect(result.featuredPublication?.katNo).toBe("4103021");
    expect(result.featuredPublication?.issn).toBe("3089-4344");
    expect(result.resources[0]?.id).toBe("b75dfd9dc6b3e0f2fffc1996");
    expect(result.preferredTab).toBe("resources");
    expect(result.tables).toHaveLength(0);
    expect(calledUrls.some((u) => u.includes("/model/var/"))).toBe(false);
  });

  it("falls back to extracting og:image cover from the official BPS publication page when Web API cover is absent", async () => {
    process.env.GEMINI_API_KEY = "AIzaTestKeyForPublicationDirect456";
    delete process.env.BPS_API_KEY;

    generateContentMock
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "fc-pub-2",
            name: "search_bps_global",
            args: { query: "Profil Anak Usia Dini 2026", content: "publication" },
          },
        ],
      })
      .mockResolvedValueOnce({
        text:
          "Publikasi [Profil Anak Usia Dini 2026](https://www.bps.go.id/id/publication/2026/12/04/b75dfd9dc6b3e0f2fffc1996/profil-anak-usia-dini-2026.html) dirilis oleh BPS.",
        functionCalls: [],
      });

    const fetchMock = vi.fn(
      async (
        input: string | URL,
      ): Promise<{
        ok: boolean;
        status: number;
        text?: () => Promise<string>;
        json?: () => Promise<unknown>;
      }> => {
      const url = String(input);
      if (url.includes("searchengine.web.bps.go.id")) {
        return {
          ok: true,
          status: 200,
          text: async () => `
            <div class="card-result">
              <span class="badge">Publikasi</span>
              <h5 class="fw-medium">Profil Anak Usia Dini 2026</h5>
              <small>2026-12-04</small>
              <a class="text-body-tertiary" href="https://www.bps.go.id/id/publication/2026/12/04/b75dfd9dc6b3e0f2fffc1996/profil-anak-usia-dini-2026.html">Link</a>
            </div>
          `,
        };
      }
      if (url.includes("/id/publication/2026/12/04/b75dfd9dc6b3e0f2fffc1996/")) {
        return {
          ok: true,
          status: 200,
          text: async () => `
            <html><head>
              <meta property="og:image" content="https://www.bps.go.id/images/covers/profil-aud-2026.jpg" />
            </head><body></body></html>
          `,
        };
      }
      return { ok: false, status: 404, text: async () => "" };
    });

    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const result = await runBpsDataAgent("Profil Anak Usia Dini 2026");

    expect(result.featuredPublication?.coverUrl).toBe(
      "https://www.bps.go.id/images/covers/profil-aud-2026.jpg",
    );
    expect(result.preferredTab).toBe("resources");
  });

  it("populates featuredPublication with cover in fallback mode as well", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY_2;
    delete process.env.GEMINI_API_KEY_3;
    delete process.env.GEMINI_API_KEYS;
    process.env.BPS_API_KEY = "bps-test-key";

    const fetchMock = vi.fn(
      async (
        input: string | URL,
      ): Promise<{
        ok: boolean;
        status: number;
        text?: () => Promise<string>;
        json?: () => Promise<unknown>;
      }> => {
      const url = String(input);
      if (url.includes("/list/model/publication/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { page: 1, pages: 1, total: 1 },
              [
                {
                  pub_id: "b75dfd9dc6b3e0f2fffc1996",
                  title: "Profil Anak Usia Dini 2026",
                  kat_no: "4103021",
                  issn: "3089-4344",
                  rl_date: "2026-12-04",
                  size: "6.42 MB",
                  cover: "https://webapi.bps.go.id/cover.php?f=profil-aud-2026",
                  pdf: "https://webapi.bps.go.id/download.php?f=profil-aud-2026.pdf",
                },
              ],
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "OK", "data-availability": "list-not-available", data: "" }),
        text: async () => "",
      };
    });

    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const result = await runBpsDataAgent("Profil Anak Usia Dini 2026");

    expect(result.mode).toBe("fallback");
    expect(result.featuredPublication?.title).toBe("Profil Anak Usia Dini 2026");
    expect(result.featuredPublication?.coverUrl).toBe(
      "https://webapi.bps.go.id/cover.php?f=profil-aud-2026",
    );
    expect(result.preferredTab).toBe("resources");
  });

  it("falls back to listPublications when /view/model/publication returns HTTP 503", async () => {
    process.env.GEMINI_API_KEY = "AIzaTestKeyForPublication503Fallback";
    process.env.BPS_API_KEY = "bps-test-key";

    generateContentMock
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "fc-pub-503",
            name: "search_bps_global",
            args: { query: "Profil Anak Usia Dini 2026", content: "publication" },
          },
        ],
      })
      .mockResolvedValueOnce({
        text:
          "Publikasi [Profil Anak Usia Dini 2026](https://www.bps.go.id/id/publication/2026/12/04/b75dfd9dc6b3e0f2fffc1996/profil-anak-usia-dini-2026.html) dirilis oleh BPS.",
        functionCalls: [],
      });

    const fetchMock = vi.fn(
      async (
        input: string | URL,
      ): Promise<{
        ok: boolean;
        status: number;
        text?: () => Promise<string>;
        json?: () => Promise<unknown>;
      }> => {
      const url = String(input);
      if (url.includes("searchengine.web.bps.go.id")) {
        return {
          ok: true,
          status: 200,
          text: async () => `
            <div class="card-result">
              <span class="badge">Publikasi</span>
              <h5 class="fw-medium">Profil Anak Usia Dini 2026</h5>
              <small>2026-12-04</small>
              <a class="text-body-tertiary" href="https://www.bps.go.id/id/publication/2026/12/04/b75dfd9dc6b3e0f2fffc1996/profil-anak-usia-dini-2026.html">Link</a>
            </div>
          `,
        };
      }
      if (url.includes("/view/domain/0000/model/publication/")) {
        return { ok: false, status: 503, text: async () => "Service Unavailable" };
      }
      if (url.includes("/list/model/publication/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: "OK",
            "data-availability": "available",
            data: [
              { page: 1, pages: 1, total: 1 },
              [
                {
                  pub_id: "b75dfd9dc6b3e0f2fffc1996",
                  title: "Profil Anak Usia Dini 2026",
                  kat_no: "4103021",
                  issn: "3089-4344",
                  rl_date: "2026-12-04",
                  size: "24.36 MB",
                  cover: "https://webapi.bps.go.id/cover.php?f=fresh-list-cover",
                  pdf: "https://webapi.bps.go.id/download.php?f=fresh-list-pdf",
                },
              ],
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "OK", "data-availability": "list-not-available", data: "" }),
        text: async () => "",
      };
    });

    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);

    const result = await runBpsDataAgent("Profil Anak Usia Dini 2026");

    expect(result.featuredPublication?.coverUrl).toBe(
      "https://webapi.bps.go.id/cover.php?f=fresh-list-cover",
    );
    expect(result.featuredPublication?.pdfUrl).toBe(
      "https://webapi.bps.go.id/download.php?f=fresh-list-pdf",
    );
    expect(result.featuredPublication?.katNo).toBe("4103021");
  });
});
