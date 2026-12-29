import { describe, expect, it } from "vitest";
import { getTypingStepMs, tokenizeMarkdownForTyping } from "../typing";

describe("tokenizeMarkdownForTyping", () => {
  it("reconstructs exact content while keeping markdown links, bold text, and heading prefixes intact", () => {
    const md = [
      "### Ringkasan Inflasi",
      "Inflasi **Kalimantan Timur** tercatat 2,45% menurut [BPS RI](https://www.bps.go.id/id/pressrelease/2025/02/03/inflasi.html).",
    ].join("\n");

    const chunks = tokenizeMarkdownForTyping(md);
    expect(chunks.join("")).toBe(md);
    expect(chunks[0]).toBe("### Ringkasan ");
    expect(chunks.some((c) => c.includes("**Kalimantan Timur**"))).toBe(true);
    expect(
      chunks.some((c) =>
        c.includes("[BPS RI](https://www.bps.go.id/id/pressrelease/2025/02/03/inflasi.html)"),
      ),
    ).toBe(true);
    // No partial broken markdown link syntax in any progressive prefix
    let acc = "";
    for (const chunk of chunks) {
      acc += chunk;
      expect(acc).not.toMatch(/\[[^\]]+\]\([^)]*$/);
    }
  });

  it("pairs markdown table headers with separator lines and reveals data rows one by one", () => {
    const md = [
      "Berikut datanya:",
      "| Provinsi | 2024 | 2025 |",
      "| :--- | ---: | ---: |",
      "| Aceh | 5.12 | 4.98 |",
      "| Bali | 2.35 | 2.80 |",
    ].join("\n");

    const chunks = tokenizeMarkdownForTyping(md);
    expect(chunks.join("")).toBe(md);
    expect(chunks).toContain("| Provinsi | 2024 | 2025 |\n| :--- | ---: | ---: |\n");
    expect(chunks).toContain("| Aceh | 5.12 | 4.98 |\n");
    expect(chunks).toContain("| Bali | 2.35 | 2.80 |");
  });

  it("keeps pacing snappy for both short and long responses", () => {
    const shortStep = getTypingStepMs(20);
    const longStep = getTypingStepMs(200);
    expect(shortStep).toBeGreaterThanOrEqual(20);
    expect(longStep * 200).toBeLessThanOrEqual(2300);
  });

  it("keeps inline and multi-line LaTeX formulas atomic so partial TeX never flashes mid-typing", () => {
    const md = [
      "Nilai rata-rata $\\bar{x} = \\frac{1}{n} \\sum x_i$ dihitung dengan:",
      "$$",
      "s^2 = \\frac{\\sum (x_i - \\bar{x})^2}{n - 1}",
      "$$",
      "Selesai.",
    ].join("\n");
    const chunks = tokenizeMarkdownForTyping(md);
    expect(chunks.join("")).toBe(md);
    expect(chunks.some((c) => c.includes("$\\bar{x} = \\frac{1}{n} \\sum x_i$"))).toBe(true);
    expect(chunks.some((c) => c.includes("$$\ns^2 = \\frac{\\sum (x_i - \\bar{x})^2}{n - 1}\n$$"))).toBe(
      true,
    );
  });
});
