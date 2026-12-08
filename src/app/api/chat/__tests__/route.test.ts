import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentResponsePayload } from "@/lib/bps/types";
import { logger } from "@/lib/security/logger";
import { resetRateLimitersForTest } from "@/lib/security/rate-limit";

const mockRunBpsDataAgent = vi.fn();

vi.mock("@/lib/agent/orchestrator", () => ({
  runBpsDataAgent: (...args: unknown[]) => mockRunBpsDataAgent(...args),
  isAbortError: (err: unknown) =>
    Boolean(err && typeof err === "object" && (err as { name?: unknown }).name === "AbortError"),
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
    resetRateLimitersForTest();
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
    const json = (await res.json()) as AgentResponsePayload & { historyToken?: string };
    expect(json).toMatchObject(SAMPLE_RESPONSE);
    expect(typeof json.historyToken).toBe("string");

    expect(mockRunBpsDataAgent).toHaveBeenCalledTimes(1);
    const [passedMsg, passedHistory] = mockRunBpsDataAgent.mock.calls[0] as [
      string,
      Array<{ role: string; content: string }>,
    ];
    expect(passedMsg).toBe("Inflasi nasional terbaru");
    // Without a signed historyToken, client-supplied assistant/system/invalid/error turns are stripped;
    // the 12 valid user entries (pesan 0, 2, ..., 22) are capped to the last 10 -> pesan 4..22.
    expect(passedHistory).toHaveLength(10);
    expect(passedHistory[0].content).toBe("pesan 4");
    expect(passedHistory[9].content).toBe("pesan 22");
    expect(passedHistory.every((h) => h.role === "user")).toBe(true);
  });

  it("returns sanitized 500 error if orchestrator throws", async () => {
    const errorSpy = vi.fn();
    const childSpy = vi
      .spyOn(logger, "child")
      .mockReturnValue({ error: errorSpy } as unknown as ReturnType<typeof logger.child>);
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
    expect(errorSpy).toHaveBeenCalledWith(
      { err: "Upstream [REDACTED] failure" },
      "Chat orchestrator failed",
    );
    childSpy.mockRestore();
  });

  it("streams progress and done events over SSE when Accept includes text/event-stream", async () => {
    mockRunBpsDataAgent.mockImplementationOnce(
      async (
        _msg: string,
        _history: unknown,
        opts?: { onProgress?: (e: { stage: string; detail: string; timestamp: number }) => void },
      ) => {
        opts?.onProgress?.({
          stage: "Memahami pertanyaan",
          detail: "Mendeteksi wilayah",
          timestamp: 1000,
        });
        return SAMPLE_RESPONSE;
      },
    );

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ message: "Inflasi terbaru" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");

    const text = await res.text();
    expect(text).toContain("event: progress");
    expect(text).toContain("Memahami pertanyaan");
    expect(text).toContain("event: done");
    expect(text).toContain("Data inflasi tersedia.");
  });

  it("streams sanitized error event over SSE when orchestrator fails mid-stream", async () => {
    const errorSpy = vi.fn();
    const childSpy = vi
      .spyOn(logger, "child")
      .mockReturnValue({ error: errorSpy } as unknown as ReturnType<typeof logger.child>);
    mockRunBpsDataAgent.mockRejectedValueOnce(new Error("Upstream secret failure"));

    const req = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ message: "Inflasi terbaru" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");

    const text = await res.text();
    expect(text).toContain("event: error");
    expect(text).toContain("Terjadi kesalahan saat menelusuri data BPS.");
    expect(text).not.toContain("Upstream secret failure");
    childSpy.mockRestore();
  });
});
