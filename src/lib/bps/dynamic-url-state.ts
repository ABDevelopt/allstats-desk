/**
 * Compact URL hash serializer/parser for sharing and restoring customized
 * BPS dynamic table views without triggering a full LLM chat turn.
 *
 * Format: `#bps-dyn=domain=0000&var=70&th=122;123&turvar=10&turtahun=1&tr=1&q=aceh`
 */

export const DYNAMIC_VIEW_HASH_PREFIX = "#bps-dyn=";

export interface DynamicViewUrlState {
  domain: string;
  varId: string;
  th?: string;
  turvar?: string;
  turtahun?: string;
  vervar?: string;
  transposed?: boolean;
  rowFilter?: string;
}

const DOMAIN_RE = /^\d{4}$/;
const VAR_ID_RE = /^\d+$/;
const DIM_LIST_RE = /^[0-9A-Za-z_;-]{1,120}$/;

function cleanDimParam(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "all") return undefined;
  return DIM_LIST_RE.test(trimmed) ? trimmed : undefined;
}

/** Encodes a dynamic table view state into a compact `#bps-dyn=...` URL hash. */
export function encodeDynamicViewHash(state: DynamicViewUrlState): string {
  const domain = DOMAIN_RE.test(state.domain.trim()) ? state.domain.trim() : "0000";
  const varId = state.varId.trim();
  if (!VAR_ID_RE.test(varId)) return "";

  const params = new URLSearchParams();
  params.set("domain", domain);
  params.set("var", varId);

  const th = cleanDimParam(state.th);
  if (th) params.set("th", th);

  const turvar = cleanDimParam(state.turvar);
  if (turvar) params.set("turvar", turvar);

  const turtahun = cleanDimParam(state.turtahun);
  if (turtahun) params.set("turtahun", turtahun);

  const vervar = cleanDimParam(state.vervar);
  if (vervar) params.set("vervar", vervar);

  if (state.transposed) params.set("tr", "1");

  const filter = state.rowFilter?.trim().slice(0, 60);
  if (filter) params.set("q", filter);

  return `${DYNAMIC_VIEW_HASH_PREFIX}${params.toString()}`;
}

/** Parses and validates a `#bps-dyn=...` URL hash back into a `DynamicViewUrlState`. */
export function parseDynamicViewHash(rawHash: string | undefined | null): DynamicViewUrlState | null {
  if (!rawHash || typeof rawHash !== "string") return null;
  const trimmed = rawHash.trim();
  if (!trimmed.startsWith(DYNAMIC_VIEW_HASH_PREFIX)) return null;

  const queryPart = trimmed.slice(DYNAMIC_VIEW_HASH_PREFIX.length);
  if (!queryPart) return null;

  const params = new URLSearchParams(queryPart);
  const rawDomain = params.get("domain")?.trim() ?? "0000";
  const rawVarId = params.get("var")?.trim() ?? "";

  if (!DOMAIN_RE.test(rawDomain) || !VAR_ID_RE.test(rawVarId)) {
    return null;
  }

  const th = cleanDimParam(params.get("th"));
  const turvar = cleanDimParam(params.get("turvar"));
  const turtahun = cleanDimParam(params.get("turtahun"));
  const vervar = cleanDimParam(params.get("vervar"));
  const transposed = params.get("tr") === "1";
  const rowFilter = params.get("q")?.trim().slice(0, 60) || undefined;

  return {
    domain: rawDomain,
    varId: rawVarId,
    ...(th ? { th } : {}),
    ...(turvar ? { turvar } : {}),
    ...(turtahun ? { turtahun } : {}),
    ...(vervar ? { vervar } : {}),
    ...(transposed ? { transposed: true } : {}),
    ...(rowFilter ? { rowFilter } : {}),
  };
}

/** Builds an absolute shareable URL by replacing any existing hash with `#bps-dyn=...`. */
export function buildDynamicShareUrl(baseUrl: string, state: DynamicViewUrlState): string {
  const hash = encodeDynamicViewHash(state);
  if (!hash) return baseUrl;
  const withoutHash = baseUrl.split("#")[0];
  return `${withoutHash}${hash}`;
}
