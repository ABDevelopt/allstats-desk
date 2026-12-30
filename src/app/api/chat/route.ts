import { NextResponse } from "next/server";
import { z } from "zod";
import {
  isAbortError,
  runBpsDataAgent,
  sanitizeErrorMessage,
} from "@/lib/agent/orchestrator";
import type {
  AgentProgressEvent,
  AgentResponsePayload,
  ChatMessage,
} from "@/lib/bps/types";
import {
  signHistoryToken,
  verifyHistorySession,
  type SignedHistoryTurn,
} from "@/lib/security/history-token";
import { createRequestLogger, hashClientIp } from "@/lib/security/logger";
import { recordSearchDb } from "@/lib/telemetry/usage-db";
import {
  chatConcurrencyLimit,
  checkRateLimit,
  getClientIp,
  readJsonWithLimit,
} from "@/lib/security/rate-limit";

const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_ITEMS = 10;
const MAX_CHAT_BODY_BYTES = 32 * 1024;

const chatRequestSchema = z.object({
  message: z.string(),
  messageId: z.string().trim().max(128).optional(),
  history: z.unknown().optional(),
  historyToken: z.unknown().optional(),
});

function toChatMessagesFromSigned(turns: SignedHistoryTurn[]): ChatMessage[] {
  const now = new Date().toISOString();
  return turns.slice(-MAX_HISTORY_ITEMS).map((turn, idx) => ({
    id: `signed-${idx}`,
    role: turn.role,
    content: turn.content.slice(0, MAX_MESSAGE_LENGTH),
    createdAt: now,
  }));
}

/**
 * Normalizes untrusted client-supplied history when no valid signed `historyToken`
 * is present. Strips all client-supplied `role: "assistant"` turns to prevent
 * forged assistant context / prompt injection.
 */
function normalizeUntrustedUserHistory(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const items: ChatMessage[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    if (obj.role !== "user" || obj.isError === true) continue;
    const content = typeof obj.content === "string" ? obj.content.trim() : "";
    if (!content) continue;
    items.push({
      id: typeof obj.id === "string" ? obj.id : String(items.length),
      role: "user",
      content: content.slice(0, MAX_MESSAGE_LENGTH),
      createdAt:
        typeof obj.createdAt === "string"
          ? obj.createdAt
          : new Date().toISOString(),
    });
  }
  return items.slice(-MAX_HISTORY_ITEMS);
}

/**
 * Strips internal backdoor `apiEndpoint` fields at the HTTP response boundary
 * across tables, resources, sources, and featuredPublication.
 */
function sanitizePayloadForHttp(
  payload: AgentResponsePayload,
): AgentResponsePayload {
  const tables = Array.isArray(payload.tables)
    ? payload.tables.map(({ apiEndpoint: _omit, ...rest }) => {
        void _omit;
        return rest;
      })
    : [];

  const resources = Array.isArray(payload.resources)
    ? payload.resources.map(({ apiEndpoint: _omit, ...rest }) => {
        void _omit;
        return rest;
      })
    : [];

  const sources = Array.isArray(payload.sources)
    ? payload.sources.map(({ apiEndpoint: _omit, ...rest }) => {
        void _omit;
        return rest;
      })
    : [];

  let featuredPublication = payload.featuredPublication;
  if (featuredPublication) {
    const { apiEndpoint: _omit, ...rest } = featuredPublication;
    void _omit;
    featuredPublication = rest;
  }

  const { workingMemory: _omitMemory, ...restPayload } = payload;
  void _omitMemory;

  return {
    ...restPayload,
    tables,
    resources,
    sources,
    ...(featuredPublication !== undefined ? { featuredPublication } : {}),
  };
}

export async function POST(req: Request): Promise<Response> {
  const rateLimitRes = await checkRateLimit(req, ["chatMinute", "chatHour"]);
  if (rateLimitRes) return rateLimitRes;

  const bodyResult = await readJsonWithLimit(req, MAX_CHAT_BODY_BYTES);
  if (!bodyResult.ok) return bodyResult.response;

  const parsed = chatRequestSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Field 'message' wajib berupa string." },
      { status: 400 },
    );
  }

  const message = parsed.data.message.trim();
  if (!message) {
    return NextResponse.json(
      { error: "Pertanyaan tidak boleh kosong." },
      { status: 400 },
    );
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json(
      {
        error: `Pertanyaan terlalu panjang (maksimal ${MAX_MESSAGE_LENGTH} karakter).`,
      },
      { status: 400 },
    );
  }

  const verifiedSession = await verifyHistorySession(parsed.data.historyToken);
  const history =
    verifiedSession !== null
      ? toChatMessagesFromSigned(verifiedSession.turns)
      : normalizeUntrustedUserHistory(parsed.data.history);

  const wantsStream = req.headers.get("accept")?.includes("text/event-stream") ?? false;
  const startedAt = Date.now();
  const visitorHash = hashClientIp(getClientIp(req));

  const finalizeResponse = async (payload: AgentResponsePayload) => {
    const sanitizedPayload = sanitizePayloadForHttp(payload);
    recordSearchDb({
      visitorHash,
      messageId: parsed.data.messageId,
      query: message,
      responseText: sanitizedPayload.answer,
      domainCode: sanitizedPayload.resolvedDomain?.domain_id,
      mode: sanitizedPayload.mode,
      activeSkill: sanitizedPayload.activeSkill,
      durationMs: Date.now() - startedAt,
      tableCount: sanitizedPayload.tables.length,
      status: "ok",
    });
    const nextTurns: Array<{ role: string; content: string }> = [
      ...history.map((item) => ({ role: item.role, content: item.content })),
      { role: "user", content: message },
      ...(sanitizedPayload.answer?.trim()
        ? [{ role: "assistant", content: sanitizedPayload.answer }]
        : []),
    ];
    const historyToken = await signHistoryToken(nextTurns, payload.workingMemory);
    return {
      ...sanitizedPayload,
      historyToken,
    };
  };

  if (wantsStream) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        const sendEvent = (event: string, data: unknown) => {
          if (closed || req.signal.aborted) return;
          try {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
            );
          } catch {
            closed = true;
          }
        };

        try {
          const payload = await chatConcurrencyLimit(() =>
            runBpsDataAgent(message, history, {
              signal: req.signal,
              memory: verifiedSession?.memory,
              onProgress: (evt: AgentProgressEvent) => {
                sendEvent("progress", evt);
              },
            }),
          );
          const finalBody = await finalizeResponse(payload);
          sendEvent("done", finalBody);
        } catch (err) {
          recordSearchDb({
            visitorHash,
            messageId: parsed.data.messageId,
            query: message,
            durationMs: Date.now() - startedAt,
            status: isAbortError(err) || req.signal.aborted ? "aborted" : "error",
          });
          if (!isAbortError(err) && !req.signal.aborted) {
            const log = createRequestLogger({
              requestId: req.headers.get("x-request-id"),
              route: "/api/chat",
              ip: getClientIp(req),
            });
            log.error(
              { err: sanitizeErrorMessage(err) },
              "Chat orchestrator failed",
            );
            sendEvent("error", {
              error: "Terjadi kesalahan saat menelusuri data BPS.",
            });
          }
        } finally {
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // Ignore already closed controller
            }
          }
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  }

  try {
    const payload = await chatConcurrencyLimit(() =>
      runBpsDataAgent(message, history, {
        signal: req.signal,
        memory: verifiedSession?.memory,
      }),
    );
    const finalBody = await finalizeResponse(payload);

    return NextResponse.json(finalBody, { status: 200 });
  } catch (err) {
    recordSearchDb({
      visitorHash,
      messageId: parsed.data.messageId,
      query: message,
      durationMs: Date.now() - startedAt,
      status: isAbortError(err) || req.signal.aborted ? "aborted" : "error",
    });
    if (isAbortError(err) || req.signal.aborted) {
      return NextResponse.json(
        { error: "Permintaan dibatalkan." },
        { status: 499 },
      );
    }
    const log = createRequestLogger({
      requestId: req.headers.get("x-request-id"),
      route: "/api/chat",
      ip: getClientIp(req),
    });
    log.error(
      { err: sanitizeErrorMessage(err) },
      "Chat orchestrator failed",
    );
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menelusuri data BPS." },
      { status: 500 },
    );
  }
}
