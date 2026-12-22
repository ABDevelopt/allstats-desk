import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";

const { safeFetchMock } = vi.hoisted(() => ({
  safeFetchMock: vi.fn(),
}));

vi.mock("@/lib/security/safe-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/security/safe-fetch")>(
    "@/lib/security/safe-fetch",
  );
  return {
    ...actual,
    safeFetchBpsUrl: safeFetchMock,
  };
});

import { GET } from "../route";
import { detectImageMimeFromBytes } from "@/lib/bps/image-mime";

const JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

describe("/api/bps/cover route", () => {
  const originalKey = process.env.BPS_API_KEY;

  afterEach(() => {
    safeFetchMock.mockReset();
    vi.restoreAllMocks();
    if (originalKey !== undefined) {
      process.env.BPS_API_KEY = originalKey;
    } else {
      delete process.env.BPS_API_KEY;
    }
  });

  it("detects valid binary image magic bytes and rejects non-images", () => {
    expect(detectImageMimeFromBytes(JPEG_BYTES)).toBe("image/jpeg");
    expect(
      detectImageMimeFromBytes(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
      ),
    ).toBe("image/png");
    expect(
      detectImageMimeFromBytes(new TextEncoder().encode("<html><body>404</body></html>")),
    ).toBeNull();
  });

  it("rejects missing params or non-BPS cover URLs with HTTP 400", async () => {
    const emptyReq = new NextRequest("http://localhost/api/bps/cover");
    expect((await GET(emptyReq)).status).toBe(400);

    const evilReq = new NextRequest(
      "http://localhost/api/bps/cover?url=https%3A%2F%2Fevil.example.com%2Fcover.jpg",
    );
    expect((await GET(evilReq)).status).toBe(400);
    expect(safeFetchMock).not.toHaveBeenCalled();
  });

  it("streams verified BPS cover image bytes with nosniff header", async () => {
    safeFetchMock.mockResolvedValueOnce(
      new Response(JPEG_BYTES, {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      }),
    );

    const req = new NextRequest(
      "http://localhost/api/bps/cover?url=https%3A%2F%2Fwebapi.bps.go.id%2Fcover.php%3Ff%3Dvalid",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const body = new Uint8Array(await res.arrayBuffer());
    expect(body).toEqual(JPEG_BYTES);
  });

  it("auto-refreshes expired cover.php URLs via listPublications fallback", async () => {
    process.env.BPS_API_KEY = createEphemeralTestCredential("bps");

    // 1. Stale URL returns 404 JSON
    safeFetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "expired" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }),
    );
    // 2. Fresh URL from listPublications returns valid JPEG
    safeFetchMock.mockResolvedValueOnce(
      new Response(JPEG_BYTES, {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      }),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const u = String(input);
        if (u.includes("/view/")) {
          return new Response("Service Unavailable", { status: 503 });
        }
        if (u.includes("/list/model/publication/")) {
          return new Response(
            JSON.stringify({
              status: "OK",
              "data-availability": "available",
              data: [
                { page: 1, pages: 1, total: 1 },
                [
                  {
                    pub_id: "b75dfd9dc6b3e0f2fffc1996",
                    title: "Profil Anak Usia Dini 2026",
                    cover: "https://webapi.bps.go.id/cover.php?f=fresh-token",
                  },
                ],
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("", { status: 404 });
      }),
    );

    const req = new NextRequest(
      "http://localhost/api/bps/cover?url=https%3A%2F%2Fwebapi.bps.go.id%2Fcover.php%3Ff%3Dstale&pubId=b75dfd9dc6b3e0f2fffc1996&domain=0000&title=Profil+Anak+Usia+Dini+2026",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(safeFetchMock).toHaveBeenCalledTimes(2);
    expect(safeFetchMock.mock.calls[1][0]).toBe(
      "https://webapi.bps.go.id/cover.php?f=fresh-token",
    );
  });
});
