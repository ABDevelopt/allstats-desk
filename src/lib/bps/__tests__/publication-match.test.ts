import { describe, expect, it } from "vitest";
import {
  buildBpsCoverProxyUrl,
  findDirectPublicationMatch,
  formatIndonesianDate,
  parseBpsPublicationUrl,
  shouldSkipDataTableRecoveryForPublication,
} from "../publication-match";
import type { BpsResourceItem } from "../types";

const makePub = (overrides: Partial<BpsResourceItem>): BpsResourceItem => ({
  id: "pub-1",
  kind: "publication",
  title: "Profil Anak Usia Dini 2026",
  domain: "0000",
  domainName: "Indonesia",
  date: "2026-12-04",
  coverUrl: "https://webapi.bps.go.id/cover.php?f=sample",
  officialUrl:
    "https://www.bps.go.id/id/publication/2026/12/04/b75dfd9dc6b3e0f2fffc1996/profil-anak-usia-dini-2026.html",
  ...overrides,
});

describe("publication-match", () => {
  it("parses canonical national and regional BPS publication URLs", () => {
    const national = parseBpsPublicationUrl(
      "https://www.bps.go.id/id/publication/2026/12/04/b75dfd9dc6b3e0f2fffc1996/profil-anak-usia-dini-2026.html",
    );
    expect(national).toEqual({
      id: "b75dfd9dc6b3e0f2fffc1996",
      domain: "0000",
      domainName: "Indonesia",
      releaseDate: "2026-12-04",
    });

    const regional = parseBpsPublicationUrl(
      "https://ppukab.bps.go.id/id/publication/2025/02/28/abc12345/kabupaten-penajam-paser-utara-dalam-angka-2025.html",
    );
    expect(regional).toEqual({
      id: "abc12345",
      domain: "6409",
      domainName: "Kabupaten Penajam Paser Utara",
      releaseDate: "2025-02-28",
    });

    expect(parseBpsPublicationUrl("https://example.com/id/publication/2026/12/04/abc/test.html")).toBeNull();
    expect(parseBpsPublicationUrl("https://www.bps.go.id/id/statistics-table/2/123/test.html")).toBeNull();
  });

  it("matches exact publication title and edition year (Profil Anak Usia Dini 2026)", () => {
    const resources: BpsResourceItem[] = [
      makePub({
        id: "dea4ac1faa8b3e121c9fb925",
        title: "Profil Anak Usia Dini 2022",
        date: "2022-12-13",
        officialUrl:
          "https://www.bps.go.id/id/publication/2022/12/13/dea4ac1faa8b3e121c9fb925/profil-anak-usia-dini-2022.html",
      }),
      makePub({
        id: "b75dfd9dc6b3e0f2fffc1996",
        title: "Profil Anak Usia Dini 2026",
        date: "2026-12-04",
      }),
      {
        id: "search-other",
        kind: "search",
        title: "Statistik Pendidikan 2025",
        officialUrl: "https://www.bps.go.id/id/publication/2025/11/20/xyz/statistik-pendidikan-2025.html",
      },
    ];

    const matched = findDirectPublicationMatch("Profil Anak Usia Dini 2026", resources);
    expect(matched?.id).toBe("b75dfd9dc6b3e0f2fffc1996");
    expect(shouldSkipDataTableRecoveryForPublication("Profil Anak Usia Dini 2026", matched)).toBe(true);
  });

  it("matches near-exact regional yearbook even when administrative prefix is omitted", () => {
    const resources: BpsResourceItem[] = [
      makePub({
        id: "ppu-2025",
        title: "Kabupaten Penajam Paser Utara Dalam Angka 2025",
        domain: "6409",
        domainName: "Kabupaten Penajam Paser Utara",
        date: "2025-02-28",
        officialUrl:
          "https://ppukab.bps.go.id/id/publication/2025/02/28/ppu-2025/kabupaten-penajam-paser-utara-dalam-angka-2025.html",
      }),
      makePub({
        id: "ppu-2024",
        title: "Kabupaten Penajam Paser Utara Dalam Angka 2024",
        domain: "6409",
        date: "2024-02-28",
      }),
    ];

    const matched = findDirectPublicationMatch(
      "/publikasi Penajam Paser Utara Dalam Angka 2025",
      resources,
      { skillCommand: "/publikasi" },
    );
    expect(matched?.id).toBe("ppu-2025");
  });

  it("picks the newest edition when query names a single series without year", () => {
    const resources: BpsResourceItem[] = [
      makePub({
        id: "old-2022",
        title: "Profil Anak Usia Dini 2022",
        date: "2022-12-13",
      }),
      makePub({
        id: "new-2026",
        title: "Profil Anak Usia Dini 2026",
        date: "2026-12-04",
      }),
    ];

    const matched = findDirectPublicationMatch("Publikasi Profil Anak Usia Dini", resources);
    expect(matched?.id).toBe("new-2026");
  });

  it("rejects mismatched explicit year editions", () => {
    const resources: BpsResourceItem[] = [
      makePub({
        id: "old-2022",
        title: "Profil Anak Usia Dini 2022",
        date: "2022-12-13",
      }),
    ];

    expect(findDirectPublicationMatch("Profil Anak Usia Dini 2026", resources)).toBeNull();

    // A 2025 edition released in 2026 must NOT match an explicit 2026 request
    const ipm2025ReleasedIn2026: BpsResourceItem[] = [
      makePub({
        id: "ipm-sby-2025",
        title: "Indeks Pembangunan Manusia Kota Surabaya 2025",
        domain: "3578",
        domainName: "Kota Surabaya",
        date: "2026-06-30",
        officialUrl:
          "https://surabayakota.bps.go.id/id/publication/2026/06/30/b080a4eff4ac219cbc07c94e/indeks-pembangunan-manusia-kota-surabaya-2025.html",
      }),
    ];
    expect(
      findDirectPublicationMatch(
        "Indeks Pembangunan Manusia Kota Surabaya 2026",
        ipm2025ReleasedIn2026,
      ),
    ).toBeNull();
    expect(
      findDirectPublicationMatch(
        "Indeks Pembangunan Manusia Kota Surabaya 2025",
        ipm2025ReleasedIn2026,
      )?.id,
    ).toBe("ipm-sby-2025");
  });

  it("returns null for broad topic searches, quantitative indicator queries, and non-publication skills", () => {
    const broadResources: BpsResourceItem[] = [
      makePub({
        id: "exp-1",
        title: "Buletin Statistik Perdagangan Luar Negeri Ekspor Menurut HS 2026",
        date: "2026-03-01",
      }),
      makePub({
        id: "imp-1",
        title: "Buletin Statistik Perdagangan Luar Negeri Impor Menurut HS 2026",
        date: "2026-03-01",
      }),
    ];

    expect(findDirectPublicationMatch("Publikasi ekspor impor BPS 2026", broadResources)).toBeNull();

    const povertyResources: BpsResourceItem[] = [
      makePub({
        id: "pov-1",
        title: "Profil Kemiskinan di Indonesia 2025",
        date: "2025-07-15",
      }),
    ];

    expect(
      findDirectPublicationMatch("Persentase penduduk miskin Indonesia terbaru", povertyResources),
    ).toBeNull();

    expect(
      findDirectPublicationMatch("Profil Anak Usia Dini 2026", [makePub({})], {
        skillCommand: "/table",
      }),
    ).toBeNull();
  });

  it("formats ISO release dates into Indonesian readable format", () => {
    expect(formatIndonesianDate("2026-12-04")).toBe("4 Desember 2026");
    expect(formatIndonesianDate("2025-02-28")).toBe("28 Februari 2025");
    expect(formatIndonesianDate("4 Desember 2026")).toBe("4 Desember 2026");
    expect(formatIndonesianDate(undefined)).toBeUndefined();
  });

  it("builds same-origin /api/bps/cover proxy URLs for BPS publications and images", () => {
    const withCover = buildBpsCoverProxyUrl({
      coverUrl: "https://webapi.bps.go.id/cover.php?f=abc",
      pubId: "b75dfd9dc6b3e0f2fffc1996",
      domain: "0000",
      title: "Profil Anak Usia Dini 2026",
      kind: "publication",
    });
    expect(withCover).toBe(
      "/api/bps/cover?url=https%3A%2F%2Fwebapi.bps.go.id%2Fcover.php%3Ff%3Dabc&pubId=b75dfd9dc6b3e0f2fffc1996&domain=0000&title=Profil+Anak+Usia+Dini+2026",
    );

    const pubWithoutCover = buildBpsCoverProxyUrl({
      pubId: "b75dfd9dc6b3e0f2fffc1996",
      domain: "0000",
      title: "Profil Anak Usia Dini 2026",
      kind: "publication",
    });
    expect(pubWithoutCover).toBe(
      "/api/bps/cover?pubId=b75dfd9dc6b3e0f2fffc1996&domain=0000&title=Profil+Anak+Usia+Dini+2026",
    );

    expect(
      buildBpsCoverProxyUrl({
        coverUrl: "https://evil.example.com/cover.jpg",
        kind: "infographic",
      }),
    ).toBeNull();

    expect(
      buildBpsCoverProxyUrl({
        coverUrl: "/api/bps/cover?pubId=123",
        kind: "publication",
      }),
    ).toBe("/api/bps/cover?pubId=123");
  });
});
