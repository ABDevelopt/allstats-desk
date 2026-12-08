const NAMED_HTML_ENTITIES: Record<string, string> = Object.assign(
  Object.create(null) as Record<string, string>,
  {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "-",
    mdash: "-",
    lsquo: "'",
    rsquo: "'",
    ldquo: '"',
    rdquo: '"',
    hellip: "...",
    times: "x",
    deg: "°",
    plusmn: "±",
  },
);

function decodeHtmlEntitiesOnce(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const cp = Number.parseInt(entity.slice(2), 16);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
        return cp === 160 ? " " : String.fromCodePoint(cp);
      }
      return match;
    }
    if (entity.startsWith("#")) {
      const cp = Number.parseInt(entity.slice(1), 10);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
        return cp === 160 ? " " : String.fromCodePoint(cp);
      }
      return match;
    }
    const lower = entity.toLowerCase();
    return Object.hasOwn(NAMED_HTML_ENTITIES, lower)
      ? NAMED_HTML_ENTITIES[lower]
      : match;
  });
}

function decodeHtmlEntities(input: string): string {
  let current = input;
  for (let pass = 0; pass < 2; pass++) {
    const next = decodeHtmlEntitiesOnce(current);
    if (next === current) break;
    current = next;
  }
  return current;
}

function normalizeBpsMojibake(input: string): string {
  return input
    .replace(/\u00c2\u00a0/g, " ")
    .replace(/\u00c2(?=\s)/g, " ")
    .replace(/\u00e2\u20ac[\u2012\u2013\u2014]/g, "-")
    .replace(/\u00e2\u20ac[\u2018\u2019]/g, "'")
    .replace(/\u00e2\u20ac[\u201c\u201d]/g, '"')
    .replace(/\u00e2\u20ac\u00a6/g, "...");
}

const BLOCK_OR_BREAK_TAGS = new Set([
  "br",
  "p",
  "div",
  "ul",
  "ol",
  "tr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
]);

function findTagCloseIndex(input: string, startIndex: number): number {
  let quote: '"' | "'" | null = null;
  for (let i = startIndex; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ">") {
      return i;
    }
  }
  return -1;
}

function findClosingRawTag(
  lowerInput: string,
  tagName: string,
  fromIndex: number,
): number {
  const needle = `</${tagName}`;
  let pos = lowerInput.indexOf(needle, fromIndex);
  while (pos !== -1) {
    const afterName = pos + needle.length;
    const nextCh = lowerInput[afterName] ?? "";
    if (nextCh === ">" || /\s/.test(nextCh)) {
      const closeGt = lowerInput.indexOf(">", afterName);
      return closeGt === -1 ? lowerInput.length : closeGt + 1;
    }
    pos = lowerInput.indexOf(needle, pos + 1);
  }
  return lowerInput.length;
}

function stripHtmlWithScanner(input: string): string {
  const lowerInput = input.toLowerCase();
  let out = "";
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1] ?? "";
    if (ch === "<" && /[a-zA-Z/!?]/.test(next)) {
      const tagEnd = findTagCloseIndex(input, i + 1);
      if (tagEnd === -1) {
        break;
      }

      const rawTag = input.slice(i + 1, tagEnd).trim();
      const isClosing = rawTag.startsWith("/");
      const tagName = rawTag
        .replace(/^[/?!]+/, "")
        .split(/[\s/>]/, 1)[0]
        ?.toLowerCase() ?? "";

      if (!isClosing && (tagName === "script" || tagName === "style")) {
        out += " ";
        i = findClosingRawTag(lowerInput, tagName, tagEnd + 1);
        continue;
      }

      if (!isClosing && tagName === "sup") {
        const closeStart = lowerInput.indexOf("</sup", tagEnd + 1);
        if (closeStart !== -1) {
          const closeGt = lowerInput.indexOf(">", closeStart + 5);
          if (closeGt !== -1) {
            const supBody = input.slice(tagEnd + 1, closeStart).trim();
            if (
              (supBody === "2" || supBody === "3") &&
              /\b(km|m|cm|mm|dm)\s*$/i.test(out)
            ) {
              out = out.replace(/\s+$/, "");
              out += supBody === "2" ? "²" : "³";
              i = closeGt + 1;
              continue;
            }
            if (/^(?:\*+\)?|\d+(?:\s*[,/-]\s*\d+)*\)*)$/.test(supBody)) {
              i = closeGt + 1;
              continue;
            }
          }
        }
        i = tagEnd + 1;
        continue;
      }

      if (!isClosing && tagName === "li") {
        out += " • ";
        i = tagEnd + 1;
        continue;
      }

      if ((isClosing && tagName === "li") || BLOCK_OR_BREAK_TAGS.has(tagName)) {
        out += " ";
        i = tagEnd + 1;
        continue;
      }

      i = tagEnd + 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Strips raw or entity-escaped HTML markup commonly returned by BPS Web API
 * metadata fields (such as `<sup>1</sup>` footnotes in table titles and
 * `<ul><li>...</li></ul>` lists in BRS abstracts) into clean, readable text.
 */
export function cleanBpsText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  let text = normalizeBpsMojibake(String(raw));
  if (!text.trim()) return "";

  text = decodeHtmlEntities(text);
  text = stripHtmlWithScanner(text);

  // Clean up spacing and stray leading/duplicate bullets
  text = text
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/(?:•\s*){2,}/g, "• ")
    .replace(/^•\s*$/, "")
    .trim();

  return text;
}

/**
 * Parses numeric strings (including Indonesian/international thousands and decimal
 * formatting such as "1.234,56", "8,45", or "8.45%") while ignoring non-numeric text.
 */
export function parseBpsNumericValue(cell: string | number | null | undefined): number | null {
  if (typeof cell === "number") {
    return Number.isFinite(cell) ? cell : null;
  }
  if (cell === null || cell === undefined) return null;

  const trimmed = String(cell).trim();
  if (!trimmed || trimmed === "-" || trimmed === "–" || trimmed.toLowerCase() === "n/a") {
    return null;
  }

  const cleaned = trimmed.replace(/\s*%$/, "").trim();
  if (!/^-?[\d.,]+$/.test(cleaned)) {
    return null;
  }

  const hasDot = cleaned.includes(".");
  const hasComma = cleaned.includes(",");

  let normalized = cleaned;
  if (hasDot && hasComma) {
    if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length !== 3) {
      normalized = cleaned.replace(",", ".");
    } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3) {
      normalized = parts[0] === "0" ? cleaned.replace(",", ".") : cleaned.replace(",", "");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  } else if (hasDot) {
    const parts = cleaned.split(".");
    if (parts.length > 2) {
      normalized = cleaned.replace(/\./g, "");
    }
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}
