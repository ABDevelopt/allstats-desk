import { describe, expect, it } from "vitest";
import { filterCommandPaletteItems } from "@/lib/ui/command-palette-events";

describe("Command Palette ranking and filtering", () => {
  const sampleItems = [
    {
      id: "1",
      label: "Buka Klasifikasi KBLI 2025",
      subtitle: "Telusuri 22 kategori lapangan usaha A-V",
      keywords: "kbli 2025 sektor usaha",
    },
    {
      id: "2",
      label: "Inflasi",
      subtitle: "Indeks Harga Konsumen bulanan dan tahunan",
      keywords: "bps:inflasi ihk",
    },
    {
      id: "3",
      label: "/banding (Bandingkan Data)",
      subtitle: "Bandingkan indikator antar wilayah",
      keywords: "/banding /compare",
    },
  ];

  it("returns all items unchanged when query is blank", () => {
    expect(filterCommandPaletteItems(sampleItems, "   ")).toHaveLength(3);
  });

  it("ranks exact or prefix matches higher than keyword/subtitle matches", () => {
    const res = filterCommandPaletteItems(sampleItems, "inflasi");
    expect(res.map((r) => r.id)).toEqual(["2"]);

    const kbli = filterCommandPaletteItems(sampleItems, "kbli 2025");
    expect(kbli.map((r) => r.id)).toEqual(["1"]);
  });

  it("requires all whitespace-separated query terms to match", () => {
    expect(filterCommandPaletteItems(sampleItems, "banding wilayah")).toHaveLength(1);
    expect(filterCommandPaletteItems(sampleItems, "banding kbli")).toHaveLength(0);
  });
});
