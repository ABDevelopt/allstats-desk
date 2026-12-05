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

  // Drop embedded script/style blocks completely
  text = text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");

  // Convert common metric area/volume powers to Unicode superscripts before footnote cleanup
  text = text
    .replace(/\b(km|m|cm|mm|dm)\s*<sup\b[^>]*>\s*2\s*<\/sup>/gi, "$1²")
    .replace(/\b(km|m|cm|mm|dm)\s*<sup\b[^>]*>\s*3\s*<\/sup>/gi, "$1³");

  // Remove BPS title footnote superscript markers such as <sup>1</sup>, <sup>1,2</sup>, <sup>*)</sup>
  text = text.replace(
    /<sup\b[^>]*>\s*(?:\*+\)?|\d+(?:\s*[,/-]\s*\d+)*\)*)\s*<\/sup>/gi,
    "",
  );

  // Preserve readability for bullet lists and block breaks in BRS/publication abstracts
  text = text
    .replace(/<li\b[^>]*>/gi, " • ")
    .replace(/<\/li>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(?:p|div|ul|ol|tr|h[1-6]|blockquote)>/gi, " ")
    .replace(/<(?:p|div|ul|ol|tr|h[1-6]|blockquote)\b[^>]*>/gi, " ");

  // Strip any remaining HTML tags
  text = text.replace(/<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^<>]*)?\/?>/g, "");

  // Decode any residual entities uncovered after tag removal
  text = decodeHtmlEntities(text);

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
