import katex from "katex";

export const MAX_LATEX_LENGTH = 1500;

export interface LatexRenderResult {
  html: string;
  valid: boolean;
  cleanTex: string;
  error?: string;
}

/**
 * Strips optional `$...$` or `$$...$$` delimiters when rendering LaTeX formulas.
 */
export function stripLatexDelimiters(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim();
  }
  if (trimmed.startsWith("$") && trimmed.endsWith("$") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Renders LaTeX mathematical formulas safely via KaTeX with `trust: false`
 * (preventing raw HTML/script links) and graceful error handling for live editors.
 */
export function renderLatexFormula(
  rawFormula: string,
  options: { displayMode?: boolean } = {},
): LatexRenderResult {
  const cleanTex = stripLatexDelimiters(rawFormula);
  if (!cleanTex) {
    return { html: "", valid: false, cleanTex: "", error: "Rumus masih kosong." };
  }
  if (cleanTex.length > MAX_LATEX_LENGTH) {
    return {
      html: "",
      valid: false,
      cleanTex: cleanTex.slice(0, MAX_LATEX_LENGTH),
      error: `Panjang rumus melebihi batas ${MAX_LATEX_LENGTH} karakter.`,
    };
  }

  try {
    const html = katex.renderToString(cleanTex, {
      displayMode: options.displayMode ?? true,
      throwOnError: true,
      strict: "ignore",
      trust: false,
      output: "htmlAndMathml",
      maxExpand: 200,
      maxSize: 10,
    });
    return { html, valid: true, cleanTex };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "Sintaks LaTeX tidak valid.";
    const cleanMsg = rawMsg.replace(/^KaTeX parse error:\s*/i, "").trim();
    return {
      html: "",
      valid: false,
      cleanTex,
      error: cleanMsg || "Sintaks LaTeX tidak valid.",
    };
  }
}
