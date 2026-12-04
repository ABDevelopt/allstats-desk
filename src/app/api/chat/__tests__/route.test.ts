import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentResponsePayload } from "@/lib/bps/types";

const mockRunBpsDataAgent = vi.fn();

vi.mock("@/lib/agent/orchestrator", () => ({
  runBpsDataAgent: (...args: unknown[]) => mockRunBpsDataAgent(...args),
  sanitizeErrorMessage: (err: unknown) =>
    err instanceof Error ? err.message.replace(/secret/gi, "[REDACTED]") : "error",
}));

import { POST } from "../route";

const SAMPLE_RESPONSE: AgentResponsePayload = {
  answer: "Data inflasi tersedia.",
  tables: [],
  charts: [],
  resources: [],
  sources: [],
  mode: "fallback",
};

describe("POST /api/chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRunBpsDataAgent.mockResolvedValue(SAMPLE_RESPONSE);
  });

  it("returns 400 for malformed JSON body", async () => {
    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{invalid-json",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain("Format JSON");
  });

  it("returns 400 when message is missing, non-string, blank, or >2000 characters", async () => {
    const invalidPayloads = [
      {},
      { message: 123 },
      { message: null },
      { message: "   \n\t  " },
      { message: "a".repeat(2001) },
    ];

    for (const payload of invalidPayloads) {
      const req = new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
    }
    expect(mockRunBpsDataAgent).not.toHaveBeenCalled();
  });

  it("normalizes valid history entries, skips invalid/error turns, caps to 10 items, and passes trimmed message", async () => {
    const longHistory: Array<{
      id: string;
      role: string;
      content: string;
      createdAt: string;
      isError?: boolean;
    }> = Array.from({ length: 24 }, (_, idx) => ({
      id: `id-${idx}`,
      role: idx % 2 === 0 ? "user" : "assistant",
      content: `  pesan ${idx}  `,
      createdAt: "2026-12-03T00:00:00Z",
    }));
    longHistory.push(
      { id: "bad-role", role: "system", content: "ignored", createdAt: "" },
      { id: "empty", role: "user", content: "   ", createdAt: "" },
      { id: "err-msg", role: "assistant", content: "error bubble", createdAt: "", isError: true },
    );

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "  Inflasi nasional terbaru  ",
        history: longHistory,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(SAMPLE_RESPONSE);

    expect(mockRunBpsDataAgent).toHaveBeenCalledTimes(1);
    const [passedMsg, passedHistory] = mockRunBpsDataAgent.mock.calls[0] as [
      string,
      Array<{ role: string; content: string }>,
    ];
    expect(passedMsg).toBe("Inflasi nasional terbaru");
    // 3 invalid/error entries are skipped first, then capped to the last 10 valid messages -> pesan 14..23
    expect(passedHistory).toHaveLength(10);
    expect(passedHistory[0].content).toBe("pesan 14");
    expect(passedHistory[9].content).toBe("pesan 23");
    expect(passedHistory.every((h) => h.role === "user" || h.role === "assistant")).toBe(
      true,
    );
  });

  it("returns sanitized 500 error if orchestrator throws", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockRunBpsDataAgent.mockRejectedValueOnce(new Error("Upstream secret failure"));

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Data kemiskinan" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(500);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Terjadi kesalahan saat menelusuri data BPS.");
    expect(consoleSpy).toHaveBeenCalledWith(
      "[/api/chat] Orchestrator error:",
      "Upstream [REDACTED] failure",
    );
    consoleSpy.mockRestore();
  });
});
