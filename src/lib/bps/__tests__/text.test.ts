import { describe, expect, it } from "vitest";
import { cleanBpsText } from "../text";

describe("cleanBpsText", () => {
  it("strips BPS footnote superscripts from table titles while preserving unit powers", () => {
    expect(
      cleanBpsText("Tingkat Pengangguran Terbuka<sup>1</sup> Menurut Provinsi (Persen)"),
    ).toBe("Tingkat Pengangguran Terbuka Menurut Provinsi (Persen)");

    expect(
      cleanBpsText("Kepadatan Penduduk per km<sup>2</sup> dan Volume m<sup>3</sup><sup>*)</sup>"),
    ).toBe("Kepadatan Penduduk per km² dan Volume m³");
  });

  it("cleans raw and entity-escaped HTML bullet lists in BRS abstracts", () => {
    const escapedBrs =
      "&lt;ul&gt;\r\n\t&lt;li&gt;Pada Februari 2026 terjadi inflasi sebesar 0,5%.&lt;/li&gt;\r\n\t&lt;li&gt;Inflasi y-on-y sebesar 2,4%.&lt;/li&gt;\r\n&lt;/ul&gt;";
    expect(cleanBpsText(escapedBrs)).toBe(
      "• Pada Februari 2026 terjadi inflasi sebesar 0,5%. • Inflasi y-on-y sebesar 2,4%.",
    );

    const rawBrs = "<p>Perkembangan Indeks Harga Konsumen&nbsp;&amp; Inflasi</p><ul><li>Item 1</li><li>Item 2</li></ul>";
    expect(cleanBpsText(rawBrs)).toBe(
      "Perkembangan Indeks Harga Konsumen & Inflasi • Item 1 • Item 2",
    );
  });

  it("handles double-encoded entities, script/style tags, malformed tags, and math '<' safely", () => {
    expect(cleanBpsText(null)).toBe("");
    expect(cleanBpsText(undefined)).toBe("");
    expect(cleanBpsText("   ")).toBe("");
    expect(
      cleanBpsText("&amp;lt;sup&amp;gt;1&amp;lt;/sup&amp;gt; Inflasi <script>alert(1)</script>2026"),
    ).toBe("Inflasi 2026");
    expect(
      cleanBpsText("Inflasi <script type=\"text/javascript\">alert(1)</script >dan <style>x{}</style >stabil"),
    ).toBe("Inflasi dan stabil");
    expect(
      cleanBpsText("Teks <scr<script>ipt>aman</script> Pertumbuhan < 5%"),
    ).not.toContain("<script");
    expect(cleanBpsText("Pertumbuhan < 5% dan > 2%")).toBe("Pertumbuhan < 5% dan > 2%");
    expect(cleanBpsText("Data <script>unclosed")).toBe("Data");
  });

  it("normalizes common BPS Latin-1/UTF-8 mojibake artifacts inside dynamic variable notes", () => {
    const rawNote =
      "<p><br /></p><p>Sumber: BPS, Susenas.</p><p>Catatan:\u00c2\u00a0- Total rumah tangga\u00c2\u00a0di perkotaan - Nilai tahun 2017\u00e2\u20ac\u20122019 tidak tersedia</p>";
    expect(cleanBpsText(rawNote)).toBe(
      "Sumber: BPS, Susenas. Catatan: - Total rumah tangga di perkotaan - Nilai tahun 2017-2019 tidak tersedia",
    );
  });
});
