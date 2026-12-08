import { describe, expect, it } from "vitest";
import {
  MAX_LATEX_LENGTH,
  renderLatexFormula,
  stripLatexDelimiters,
} from "@/lib/bps/ontology/latex";
import { CONCEPT_READING_GUIDES } from "@/lib/bps/ontology/learning-guides";

describe("Ontology LaTeX formula renderer & templates", () => {
  it("compiles all curated BPS formulaLatex templates cleanly via KaTeX", () => {
    const entries = Object.entries(CONCEPT_READING_GUIDES).filter(([, g]) =>
      Boolean(g.formulaLatex),
    );
    expect(entries.length).toBeGreaterThanOrEqual(15);

    for (const [conceptId, guide] of entries) {
      const result = renderLatexFormula(guide.formulaLatex!, { displayMode: true });
      expect(result.valid, `Invalid LaTeX for ${conceptId}: ${result.error}`).toBe(true);
      expect(result.html).toContain("katex");
    }
  });

  it("strips $...$ and $$...$$ wrappers cleanly before rendering", () => {
    expect(stripLatexDelimiters("$$x + y$$")).toBe("x + y");
    expect(stripLatexDelimiters("$a / b$")).toBe("a / b");
    expect(renderLatexFormula("$$G = 1 - \\sum x_i$$").valid).toBe(true);
  });

  it("returns safe validation errors on empty, malformed, or oversized LaTeX inputs", () => {
    expect(renderLatexFormula("   ").valid).toBe(false);
    expect(renderLatexFormula("\\frac{1}{").valid).toBe(false);
    expect(renderLatexFormula("x".repeat(MAX_LATEX_LENGTH + 1)).valid).toBe(false);
  });

  it("does not emit clickable links when trust is disabled", () => {
    const res = renderLatexFormula("\\href{javascript:alert(1)}{Klik}");
    expect(res.html).not.toMatch(/<a[\s>]/i);
    expect(res.html).not.toMatch(/\bhref\s*=/i);
  });
});
