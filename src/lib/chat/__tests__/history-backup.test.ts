import { describe, expect, it } from "vitest";
import {
  selectThreadIdsToPrune,
  sortThreadRecords,
  type ChatThreadRecord,
} from "@/lib/chat/history-db";

function makeThread(
  id: string,
  updatedAt: number,
  overrides: Partial<ChatThreadRecord> = {},
): ChatThreadRecord {
  return {
    id,
    title: `Sesi ${id}`,
    createdAt: updatedAt - 1000,
    updatedAt,
    messageCount: 2,
    resultCount: 1,
    ...overrides,
  };
}

describe("Chat history pinning and retention rules", () => {
  it("sorts pinned threads above unpinned threads ordered by pinnedAt then updatedAt", () => {
    const threads: ChatThreadRecord[] = [
      makeThread("u-new", 5000),
      makeThread("p-old", 1000, { isPinned: true, pinnedAt: 2000 }),
      makeThread("u-old", 2000),
      makeThread("p-new", 1500, { isPinned: true, pinnedAt: 6000 }),
    ];

    const sorted = sortThreadRecords(threads);
    expect(sorted.map((t) => t.id)).toEqual(["p-new", "p-old", "u-new", "u-old"]);
  });

  it("keeps pinned threads immune to age and capacity pruning without consuming unpinned slots", () => {
    const now = 1_750_000_000_000;
    const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;
    const oneHourMs = 60 * 60 * 1000;

    const threads: ChatThreadRecord[] = [
      makeThread("pinned-ancient", now - sixtyDaysMs, { isPinned: true, pinnedAt: now - sixtyDaysMs }),
      makeThread("u-1", now - oneHourMs),
      makeThread("u-2", now - 2 * oneHourMs),
      makeThread("u-3-over-cap", now - 3 * oneHourMs),
      makeThread("u-4-too-old", now - sixtyDaysMs),
    ];

    const toDelete = selectThreadIdsToPrune(threads, 2, 30, now);
    expect(toDelete).not.toContain("pinned-ancient");
    expect(toDelete).not.toContain("u-1");
    expect(toDelete).not.toContain("u-2");
    expect(toDelete).toEqual(expect.arrayContaining(["u-3-over-cap", "u-4-too-old"]));
    expect(toDelete).toHaveLength(2);
  });
});
