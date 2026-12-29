import { describe, expect, it } from "vitest";
import {
  hasLatexDelimiters,
  MAX_LATEX_LENGTH,
  renderLatexFormula,
  splitBlockMathSegments,
  splitInlineLatexSegments,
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

  it("strips $...$, $$...$$, \\(...\\), and \\[...\\] wrappers cleanly before rendering", () => {
    expect(stripLatexDelimiters("$$x + y$$")).toBe("x + y");
    expect(stripLatexDelimiters("$a / b$")).toBe("a / b");
    expect(stripLatexDelimiters("\\[a^2 + b^2\\]")).toBe("a^2 + b^2");
    expect(stripLatexDelimiters("\\(f_i\\)")).toBe("f_i");
    expect(renderLatexFormula("$$G = 1 - \\sum x_i$$").valid).toBe(true);
  });

  it("parses block and inline LaTeX formulas in chat messages while ignoring currency and code", () => {
    const sample = [
      "Rumus rata-rata hitung adalah jumlah nilai dibagi banyaknya data ($n$).",
      "",
      "$$\\bar{x} = \\frac{\\sum_{i=1}^{n} x_i}{n}$$",
      "",
      "- $\\bar{x}$ = Rata-rata hitung (mean)",
      "- $x_i$ = Nilai data ke-$i$",
      "- $\\sum x_i$ = Jumlah seluruh nilai data",
      "- $n$ = Banyaknya data",
      "",
      "$$",
      "\\bar{x} = \\frac{\\sum (f_i \\cdot x_i)}{\\sum f_i}",
      "$$",
    ].join("\n");

    expect(hasLatexDelimiters(sample)).toBe(true);
    const blocks = splitBlockMathSegments(sample);
    const mathBlocks = blocks.filter((b) => b.type === "math");
    expect(mathBlocks).toHaveLength(2);
    for (const mb of mathBlocks) {
      expect(renderLatexFormula(mb.value, { displayMode: true }).valid).toBe(true);
    }

    const inlineLine = splitInlineLatexSegments("- $x_i$ = Nilai data ke-$i$");
    expect(inlineLine.filter((s) => s.type === "math").map((s) => s.value)).toEqual(["x_i", "i"]);

    // Currency prose and backtick code must remain plain text, while numeric tuples render as math
    const currency = splitInlineLatexSegments("Harga US$100 dan US$200, kode `$n$`");
    expect(currency.filter((s) => s.type === "math")).toHaveLength(0);
    expect(hasLatexDelimiters("Harga US$100 dan US$200")).toBe(false);
    const numericList = splitInlineLatexSegments("Data sampel (kg): $50, 60, 70$.");
    expect(numericList.filter((s) => s.type === "math")).toEqual([{ type: "math", value: "50, 60, 70" }]);

    // Unclosed $$ inside fenced code must stay untouched
    const fenced = splitBlockMathSegments("```tex\n$$x + y$$\n```");
    expect(fenced.filter((b) => b.type === "math")).toHaveLength(0);

    // Display math via \[ ... \] also works
    const bracketMath = splitBlockMathSegments("Teks\n\\[\n\\sigma = \\sqrt{V}\n\\]");
    expect(bracketMath.filter((b) => b.type === "math")).toEqual([
      { type: "math", value: "\\sigma = \\sqrt{V}" },
    ]);

    // Universal formulas: embedded $$...$$ with punctuation & standalone LaTeX environments
    const embedded = splitBlockMathSegments("Rumus Einstein: $$E = mc^2$$.");
    expect(embedded).toEqual([
      { type: "text", value: "Rumus Einstein:" },
      { type: "math", value: "E = mc^2" },
      { type: "text", value: "." },
    ]);

    const universalEnv = [
      "Sistem persamaan:",
      "\\begin{aligned}",
      "a &= b + c \\\\",
      "d &= \\int_0^1 x^2\\,dx",
      "\\end{aligned}",
      "Selesai.",
    ].join("\n");
    expect(hasLatexDelimiters(universalEnv)).toBe(true);
    const envSegs = splitBlockMathSegments(universalEnv);
    const envMath = envSegs.filter((s) => s.type === "math");
    expect(envMath).toHaveLength(1);
    expect(renderLatexFormula(envMath[0].value, { displayMode: true }).valid).toBe(true);

    // Sample formulas across calculus, linear algebra, piecewise, probability, and physics
    const universalFormulas = [
      "\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}",
      "\\lim_{n \\to \\infty} \\left(1 + \\frac{1}{n}\\right)^n = e",
      "A = \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix},\\quad \\det(A) = ad - bc",
      "f(x) = \\begin{cases} x^2 & x \\ge 0 \\\\ -x & x < 0 \\end{cases}",
      "P(X=k) = \\binom{n}{k} p^k (1-p)^{n-k}",
      "\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}",
    ];
    for (const tex of universalFormulas) {
      expect(renderLatexFormula(tex, { displayMode: true }).valid, tex).toBe(true);
    }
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
