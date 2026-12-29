import katex from "katex";

export const MAX_LATEX_LENGTH = 1500;

export interface LatexRenderResult {
  html: string;
  valid: boolean;
  cleanTex: string;
  error?: string;
}

/**
 * Strips optional `$...$`, `$$...$$`, `\(...\)`, or `\[...\]` delimiters when rendering LaTeX formulas.
 */
export function stripLatexDelimiters(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim();
  }
  if (trimmed.startsWith("\\[") && trimmed.endsWith("\\]") && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim();
  }
  if (trimmed.startsWith("\\(") && trimmed.endsWith("\\)") && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim();
  }
  if (trimmed.startsWith("$") && trimmed.endsWith("$") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export interface LatexSegment {
  type: "text" | "math";
  value: string;
}

const MATH_MARKER_RE = /[\\^_{}=+\-*/<>()]/;
const NUMERIC_LIST_MATH_RE = /^\d+(?:[.,]\d+)?(?:\s*[,;]\s*-?\d+(?:[.,]\d+)?)+$/;

/** Guards against treating currency/prose such as "$100 dan $200" as inline math. */
function isLikelyInlineDollarMath(inner: string): boolean {
  if (!inner || inner.includes("\n")) return false;
  if (/^\d/.test(inner) && !MATH_MARKER_RE.test(inner) && !NUMERIC_LIST_MATH_RE.test(inner)) {
    return false;
  }
  return true;
}

/**
 * Splits a single line of text into plain/markdown chunks and inline LaTeX formulas
 * (`$...$` or `\(...\)`), leaving backtick code spans untouched.
 */
export function splitInlineLatexSegments(text: string): LatexSegment[] {
  if (!text.includes("$") && !text.includes("\\(")) {
    return [{ type: "text", value: text }];
  }

  const tokenRe =
    /(`[^`]+`|\\\((?:\\.|[^\\\n])+?\\\)|(?<!\\|\$)\$(?!\s|\$)([^\n$]*?[^\s$\\])\$(?!\d|\$)|(?<!\\|\$)\$([^\s$\\])\$(?!\d|\$))/g;
  const out: LatexSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const pushText = (chunk: string) => {
    if (!chunk) return;
    if (out.length > 0 && out[out.length - 1].type === "text") {
      out[out.length - 1].value += chunk;
    } else {
      out.push({ type: "text", value: chunk });
    }
  };

  while ((match = tokenRe.exec(text)) !== null) {
    pushText(text.slice(lastIndex, match.index));
    const token = match[0];

    if (token.startsWith("`")) {
      pushText(token);
    } else if (token.startsWith("\\(")) {
      const inner = token.slice(2, -2).trim();
      if (inner) out.push({ type: "math", value: inner });
      else pushText(token);
    } else {
      const inner = (match[2] ?? match[3] ?? "").trim();
      if (isLikelyInlineDollarMath(inner)) {
        out.push({ type: "math", value: inner });
      } else {
        pushText(token);
      }
    }

    lastIndex = tokenRe.lastIndex;
  }

  pushText(text.slice(lastIndex));
  return out;
}

const LATEX_ENV_NAMES =
  "equation\\*?|align\\*?|aligned|gather\\*?|gathered|cases|split|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix";

const OPEN_ENV_RE = new RegExp(`^\\\\begin\\{(${LATEX_ENV_NAMES})\\}`);
const INLINE_BLOCK_MATH_RE = /(\$\$[^\n]+?\$\$|\\\[[^\n]+?\\\])/g;

/**
 * Splits a single line that contains embedded `$$...$$` or `\[...\]` along with prose/punctuation.
 */
function splitEmbeddedBlockMathLine(line: string): LatexSegment[] {
  const out: LatexSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  INLINE_BLOCK_MATH_RE.lastIndex = 0;

  while ((match = INLINE_BLOCK_MATH_RE.exec(line)) !== null) {
    const before = line.slice(lastIndex, match.index);
    if (before.trim()) out.push({ type: "text", value: before.trim() });
    const inner = match[0].slice(2, -2).trim();
    if (inner) out.push({ type: "math", value: inner });
    lastIndex = INLINE_BLOCK_MATH_RE.lastIndex;
  }

  const after = line.slice(lastIndex);
  if (after.trim()) out.push({ type: "text", value: after.trim() });
  return out;
}

/**
 * Splits markdown content into text/markdown sections and display LaTeX blocks
 * (`$$...$$`, `\[...\]`, or standalone `\begin{env}...\end{env}`), skipping fenced code blocks.
 */
export function splitBlockMathSegments(content: string): LatexSegment[] {
  if (!content.includes("$$") && !content.includes("\\[") && !content.includes("\\begin{")) {
    return [{ type: "text", value: content }];
  }

  const lines = content.split(/\r?\n/);
  const out: LatexSegment[] = [];
  let textBuf: string[] = [];
  let mathBuf: string[] = [];
  let mathClosing: string | null = null;
  let includeClosingLine = false;
  let inFence = false;

  const flushText = () => {
    if (textBuf.length === 0) return;
    const joined = textBuf.join("\n");
    if (joined.trim().length > 0) {
      out.push({ type: "text", value: joined });
    }
    textBuf = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (mathClosing) {
      if (includeClosingLine) {
        mathBuf.push(rawLine);
        if (trimmed.includes(mathClosing)) {
          const formula = mathBuf.join("\n").trim();
          if (formula) out.push({ type: "math", value: formula });
          mathBuf = [];
          mathClosing = null;
          includeClosingLine = false;
        }
        continue;
      }

      if (trimmed.endsWith(mathClosing)) {
        const before = trimmed.slice(0, -mathClosing.length).trim();
        if (before) mathBuf.push(before);
        const formula = mathBuf.join("\n").trim();
        if (formula) out.push({ type: "math", value: formula });
        mathBuf = [];
        mathClosing = null;
      } else {
        mathBuf.push(rawLine);
      }
      continue;
    }

    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      textBuf.push(rawLine);
      continue;
    }

    if (inFence) {
      textBuf.push(rawLine);
      continue;
    }

    // Embedded or single-line display math: "$$E=mc^2$$", "Rumus: $$E=mc^2$$.", "\[...\]"
    INLINE_BLOCK_MATH_RE.lastIndex = 0;
    if (INLINE_BLOCK_MATH_RE.test(trimmed)) {
      flushText();
      for (const part of splitEmbeddedBlockMathLine(trimmed)) {
        out.push(part);
      }
      continue;
    }

    // Standalone LaTeX environment without $$ / \[ wrapper (e.g. \begin{aligned}...\end{aligned})
    const envMatch = OPEN_ENV_RE.exec(trimmed);
    if (envMatch) {
      const endToken = `\\end{${envMatch[1]}}`;
      flushText();
      if (trimmed.includes(endToken)) {
        out.push({ type: "math", value: trimmed });
      } else {
        mathClosing = endToken;
        includeClosingLine = true;
        mathBuf = [rawLine];
      }
      continue;
    }

    // Opening line of multi-line display math
    if (trimmed === "$$" || trimmed.startsWith("$$")) {
      const after = trimmed.slice(2).trim();
      flushText();
      mathClosing = "$$";
      includeClosingLine = false;
      mathBuf = after ? [after] : [];
      continue;
    }
    if (trimmed === "\\[" || trimmed.startsWith("\\[")) {
      const after = trimmed.slice(2).trim();
      flushText();
      mathClosing = "\\]";
      includeClosingLine = false;
      mathBuf = after ? [after] : [];
      continue;
    }

    textBuf.push(rawLine);
  }

  // Unclosed delimiter (e.g., while streaming): keep raw text gracefully
  if (mathClosing) {
    if (includeClosingLine) {
      textBuf.push(...mathBuf);
    } else {
      textBuf.push(mathClosing === "$$" ? "$$" : "\\[", ...mathBuf);
    }
  }

  flushText();
  return out.length > 0 ? out : [{ type: "text", value: content }];
}

/** Quick check for whether a message likely contains LaTeX delimiters or environments. */
export function hasLatexDelimiters(text: string): boolean {
  return (
    /\$\$|\\\[|\\\(|(?<!\\|\$)\$(?!\s|\$)[^\n$]+?[^\s$\\]\$(?!\d|\$)|(?<!\\|\$)\$([^\s$\\])\$(?!\d|\$)/.test(
      text,
    ) || new RegExp(`\\\\begin\\{(${LATEX_ENV_NAMES})\\}`).test(text)
  );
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
