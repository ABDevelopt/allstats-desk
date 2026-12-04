import { describe, expect, it } from "vitest";
import {
  buildBpsArticleUrl,
  buildBpsTableUrl,
  encodeBpsTableHash,
  isGenericBpsUrl,
  pickSpecificBpsUrl,
  resolveBpsDomainBase,
  slugifyBpsTitle,
} from "../url";

describe("url helpers", () => {
  describe("resolveBpsDomainBase", () => {
    it("defaults to https://www.bps.go.id for empty or 'all' domain", () => {
      expect(resolveBpsDomainBase()).toBe("https://www.bps.go.id");
      expect(resolveBpsDomainBase("")).toBe("https://www.bps.go.id");
      expect(resolveBpsDomainBase("all")).toBe("https://www.bps.go.id");
      expect(resolveBpsDomainBase("ALL")).toBe("https://www.bps.go.id");
      expect(resolveBpsDomainBase("0000")).toBe("https://www.bps.go.id");
    });

    it("resolves known provincial and regency domains and falls back cleanly for unknown IDs", () => {
      expect(resolveBpsDomainBase("6400")).toBe("https://kaltim.bps.go.id");
      expect(resolveBpsDomainBase("6409")).toBe("https://ppukab.bps.go.id");
      expect(resolveBpsDomainBase("9999")).toBe("https://www.bps.go.id");
    });

    it("upgrades explicit http bps.go.id domainUrl to https and strips trailing slashes", () => {
      expect(resolveBpsDomainBase("6409", "http://ppukab.bps.go.id///")).toBe(
        "https://ppukab.bps.go.id",
      );
      expect(resolveBpsDomainBase("6409", "https://evil.example.com")).toBe(
        "https://ppukab.bps.go.id",
      );
    });
  });

  describe("slugifyBpsTitle", () => {
    it("strips HTML, folds diacritics, and produces hyphenated lowercase ASCII slugs", () => {
      expect(slugifyBpsTitle("<em>Persentase</em> Penduduk Miskin (%) 2025/2026")).toBe(
        "persentase-penduduk-miskin-2025-2026",
      );
      expect(slugifyBpsTitle("Café & Indeks Harga")).toBe("cafe-indeks-harga");
      expect(slugifyBpsTitle("   ---   ")).toBe("");
    });
  });

  describe("encodeBpsTableHash", () => {
    it("encodes raw ID and tablesource into base64 when not already encoded", () => {
      expect(encodeBpsTableHash(1494, "1")).toEqual({
        encoded: Buffer.from("1494#1", "utf8").toString("base64"),
        tablesource: "1",
      });
      expect(encodeBpsTableHash("2263", "2")).toEqual({
        encoded: "MjI2MyMy",
        tablesource: "2",
      });
      expect(encodeBpsTableHash("yb-9", "3")).toEqual({
        encoded: Buffer.from("yb-9#3", "utf8").toString("base64"),
        tablesource: "3",
      });
    });

    it("preserves already-encoded base64 table hashes and extracts their tablesource", () => {
      expect(encodeBpsTableHash("MjI2MyMy", "1")).toEqual({
        encoded: "MjI2MyMy",
        tablesource: "2",
      });
      const ybHash = Buffer.from("42#3", "utf8").toString("base64");
      expect(encodeBpsTableHash(ybHash, "1")).toEqual({
        encoded: ybHash,
        tablesource: "3",
      });
    });
  });

  describe("buildBpsTableUrl", () => {
    it("returns undefined when slug or table identifier is missing", () => {
      expect(buildBpsTableUrl({ id: "10", title: "" })).toBeUndefined();
      expect(buildBpsTableUrl({ title: "Kemiskinan" })).toBeUndefined();
      expect(buildBpsTableUrl({ id: "   ", hashId: "", title: "Kemiskinan" })).toBeUndefined();
    });

    it("prefers hashId when provided and supports tablesource 1, 2, and 3", () => {
      expect(
        buildBpsTableUrl({
          id: 999,
          hashId: "MjI2MyMy",
          title: "Inflasi Year on Year",
          tablesource: "2",
          domain: "0000",
        }),
      ).toBe(
        "https://www.bps.go.id/id/statistics-table/2/MjI2MyMy/inflasi-year-on-year.html",
      );

      expect(
        buildBpsTableUrl({
          id: "77",
          title: "Produk Domestik Regional Bruto",
          tablesource: "3",
          domain: "6409",
        }),
      ).toBe(
        `https://ppukab.bps.go.id/id/statistics-table/3/${Buffer.from("77#3", "utf8").toString("base64")}/produk-domestik-regional-bruto.html`,
      );
    });
  });

  describe("buildBpsArticleUrl", () => {
    it("returns undefined when id, title, or YYYY-MM-DD releaseDate is missing or invalid", () => {
      expect(
        buildBpsArticleUrl("publication", { id: "1", title: "Publikasi", releaseDate: "2026" }),
      ).toBeUndefined();
      expect(
        buildBpsArticleUrl("pressrelease", { title: "BRS", releaseDate: "2026-12-01" }),
      ).toBeUndefined();
      expect(
        buildBpsArticleUrl("publication", { id: "1", title: "!!!", releaseDate: "2026-12-01" }),
      ).toBeUndefined();
    });

    it("builds canonical publication and pressrelease URLs", () => {
      expect(
        buildBpsArticleUrl("publication", {
          id: "pub 1",
          title: "Statistik Daerah PPU 2026",
          releaseDate: "2026-08-15T00:00:00Z",
          domain: "6409",
        }),
      ).toBe(
        "https://ppukab.bps.go.id/id/publication/2026/08/15/pub%201/statistik-daerah-ppu-2026.html",
      );

      expect(
        buildBpsArticleUrl("pressrelease", {
          id: "202",
          title: "Inflasi November 2026",
          releaseDate: "2026-12-01",
          domain: "all",
        }),
      ).toBe(
        "https://www.bps.go.id/id/pressrelease/2026/12/01/202/inflasi-november-2026.html",
      );
    });
  });

  describe("isGenericBpsUrl & pickSpecificBpsUrl", () => {
    it("rejects empty, invalid, homepage, and section-index URLs", () => {
      const generic = [
        undefined,
        "",
        "not-a-url",
        "https://www.bps.go.id",
        "https://www.bps.go.id/",
        "https://www.bps.go.id/id",
        "https://www.bps.go.id/en/",
        "https://www.bps.go.id/id/publication",
        "https://www.bps.go.id/en/publication",
        "https://www.bps.go.id/id/pressrelease",
        "https://www.bps.go.id/id/statistics-table",
        "https://www.bps.go.id/id/statistics-table?keyword=inflasi",
        "https://www.bps.go.id/id/query-builder",
      ];
      for (const candidate of generic) {
        expect(isGenericBpsUrl(candidate)).toBe(true);
        expect(pickSpecificBpsUrl(candidate)).toBeUndefined();
      }
    });

    it("accepts specific article, table, and downloadable document URLs", () => {
      const specific = [
        "https://www.bps.go.id/id/publication/2026/02/28/pub-1/statistik-indonesia-2026.html",
        "https://kaltim.bps.go.id/id/statistics-table/2/MTkyIzI=/kemiskinan.html",
        "https://webapi.bps.go.id/download.php?f=abc123",
      ];
      for (const candidate of specific) {
        expect(isGenericBpsUrl(candidate)).toBe(false);
        expect(pickSpecificBpsUrl(candidate)).toBe(candidate);
      }
    });
  });
});
