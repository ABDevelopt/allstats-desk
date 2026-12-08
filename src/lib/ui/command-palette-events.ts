export type WorkspacePaletteAction =
  | { type: "new-chat" }
  | { type: "select-thread"; threadId: string }
  | { type: "apply-command"; command: string }
  | { type: "toggle-sidebar" }
  | { type: "toggle-result-panel" }
  | { type: "toggle-maximize-result" };

export const OPEN_COMMAND_PALETTE_EVENT = "allstats:open-command-palette";
export const WORKSPACE_PALETTE_ACTION_EVENT = "allstats:workspace-palette-action";
export const PENDING_COMMAND_DRAFT_KEY = "allstats-pending-command-draft";

export function openCommandPalette(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_COMMAND_PALETTE_EVENT));
}

export function dispatchWorkspacePaletteAction(action: WorkspacePaletteAction): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(WORKSPACE_PALETTE_ACTION_EVENT, { detail: action }));
}

export interface CommandPaletteSearchableItem {
  id: string;
  label: string;
  subtitle?: string;
  keywords?: string;
}

/**
 * Ranks and filters Command Palette entries cleanly against a user query.
 */
export function filterCommandPaletteItems<T extends CommandPaletteSearchableItem>(
  items: ReadonlyArray<T>,
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];

  const terms = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ item: T; score: number }> = [];

  for (const item of items) {
    const label = item.label.toLowerCase();
    const subtitle = (item.subtitle ?? "").toLowerCase();
    const keywords = (item.keywords ?? "").toLowerCase();
    const hay = `${label} ${subtitle} ${keywords}`;

    if (!terms.every((t) => hay.includes(t))) continue;

    let score = 0;
    if (label === q) score += 100;
    else if (label.startsWith(q)) score += 60;
    else if (label.includes(q)) score += 30;
    if (keywords.includes(q)) score += 20;
    if (subtitle.includes(q)) score += 10;

    scored.push({ item, score });
  }

  return scored.sort((a, b) => b.score - a.score).map((s) => s.item);
}
