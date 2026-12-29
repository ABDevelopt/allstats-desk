const INLINE_ATOMIC_REGEX =
  /(<br\s*\/?>|\$\$[^\n]+?\$\$|\\\[[^\n]+?\\\]|\\\((?:\\.|[^\\\n])+?\\\)|(?<!\\|\$)\$(?!\s|\$)(?:[^\n$]*?[^\s$\\]|[^\s$\\])\$(?!\d|\$)|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/gi;

const BLOCK_MATH_ENV_OPEN_RE =
  /^\\begin\{(equation\*?|align\*?|aligned|gather\*?|gathered|cases|split|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix)\}/;

function isTableLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length >= 3;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!isTableLine(trimmed)) return false;
  const cells = trimmed
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function tokenizeLineIntoUnits(line: string): string[] {
  const prefixMatch = /^(\s*(?:#{1,4}\s+|[-*•]\s+|\d+\.\s+))(.*)$/.exec(line);
  const leadingPrefix = prefixMatch ? prefixMatch[1] : "";
  const rest = prefixMatch ? prefixMatch[2] : line;

  const rawUnits: string[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  INLINE_ATOMIC_REGEX.lastIndex = 0;

  while ((match = INLINE_ATOMIC_REGEX.exec(rest)) !== null) {
    if (match.index > lastIdx) {
      const plain = rest.slice(lastIdx, match.index);
      const wordChunks = plain.match(/\S+\s*|\s+/g);
      if (wordChunks) rawUnits.push(...wordChunks);
    }
    rawUnits.push(match[0]);
    lastIdx = INLINE_ATOMIC_REGEX.lastIndex;
  }

  if (lastIdx < rest.length) {
    const tail = rest.slice(lastIdx);
    const wordChunks = tail.match(/\S+\s*|\s+/g);
    if (wordChunks) rawUnits.push(...wordChunks);
  }

  if (rawUnits.length === 0) {
    return leadingPrefix ? [leadingPrefix] : [];
  }

  if (leadingPrefix) {
    rawUnits[0] = `${leadingPrefix}${rawUnits[0]}`;
  }

  return rawUnits;
}

/**
 * Splits Markdown assistant output into safe progressive-reveal chunks so the
 * typing animation never flashes broken Markdown links (`[label](url)`), raw
 * bold markers (`**...**`), orphan heading hashes (`###`), or half-formed table
 * separator pipes (`|---|---|`). Joining all returned chunks reproduces the
 * original content with normalized `\n` line endings.
 */
export function tokenizeMarkdownForTyping(content: string): string[] {
  if (!content) return [];

  const lines = content.split(/\r?\n/);
  const chunks: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isLastLine = i === lines.length - 1;
    const nl = isLastLine ? "" : "\n";
    const trimmedLine = line.trim();

    // Group multi-line display math ($$...$$, \[...\], \begin{env}...\end{env}) into one atomic chunk
    const envOpen = BLOCK_MATH_ENV_OPEN_RE.exec(trimmedLine);
    const blockClose =
      envOpen && !trimmedLine.includes(`\\end{${envOpen[1]}}`)
        ? `\\end{${envOpen[1]}}`
        : trimmedLine.startsWith("$$") && !(trimmedLine.endsWith("$$") && trimmedLine.length > 4)
          ? "$$"
          : trimmedLine.startsWith("\\[") && !(trimmedLine.endsWith("\\]") && trimmedLine.length > 4)
            ? "\\]"
            : null;
    if (blockClose) {
      let endIdx = i + 1;
      while (endIdx < lines.length) {
        const candidate = lines[endIdx].trim();
        if (envOpen ? candidate.includes(blockClose) : candidate.endsWith(blockClose)) {
          break;
        }
        endIdx += 1;
      }
      if (endIdx < lines.length) {
        const endIsLast = endIdx === lines.length - 1;
        chunks.push(`${lines.slice(i, endIdx + 1).join("\n")}${endIsLast ? "" : "\n"}`);
        i = endIdx;
        continue;
      }
    }

    // Pair Markdown table header + separator row into one atomic chunk so raw pipes never flash
    if (
      isTableLine(line) &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const nextIsLast = i + 1 === lines.length - 1;
      chunks.push(`${line}\n${lines[i + 1]}${nextIsLast ? "" : "\n"}`);
      i += 1;
      continue;
    }

    // Reveal each table data row cleanly as a complete row
    if (isTableLine(line)) {
      chunks.push(`${line}${nl}`);
      continue;
    }

    if (!line.trim()) {
      if (chunks.length > 0) {
        chunks[chunks.length - 1] += `${line}${nl}`;
      } else {
        chunks.push(`${line}${nl}`);
      }
      continue;
    }

    const units = tokenizeLineIntoUnits(line);
    if (units.length === 0) {
      chunks.push(`${line}${nl}`);
      continue;
    }

    units[units.length - 1] += nl;
    chunks.push(...units);
  }

  return chunks;
}

/**
 * Calculates an adaptive typing interval (ms per unit) so short answers feel
 * natural (~26ms/word) while long multi-table responses stay brisk (<= ~2.2s total).
 */
export function getTypingStepMs(totalChunks: number): number {
  if (totalChunks <= 0) return 0;
  const targetDurationMs = Math.min(2200, Math.max(450, totalChunks * 26));
  return Math.max(8, targetDurationMs / totalChunks);
}
