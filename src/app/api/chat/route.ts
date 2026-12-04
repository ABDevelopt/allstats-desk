import { NextResponse } from "next/server";
import {
  runBpsDataAgent,
  sanitizeErrorMessage,
} from "@/lib/agent/orchestrator";
import type { ChatMessage } from "@/lib/bps/types";

const MAX_MESSAGE_LENGTH = 2000;
const MAX_HISTORY_ITEMS = 10;

interface ChatRequestBody {
  message?: unknown;
  history?: unknown;
}

function normalizeHistory(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const items: ChatMessage[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const role = obj.role === "assistant" ? "assistant" : obj.role === "user" ? "user" : null;
    const content = typeof obj.content === "string" ? obj.content.trim() : "";
    if (!role || !content || obj.isError === true) continue;
    items.push({
      id: typeof obj.id === "string" ? obj.id : String(items.length),
      role,
      content: content.slice(0, MAX_MESSAGE_LENGTH),
      createdAt:
        typeof obj.createdAt === "string"
          ? obj.createdAt
          : new Date().toISOString(),
    });
  }
  return items.slice(-MAX_HISTORY_ITEMS);
}

export async function POST(req: Request): Promise<NextResponse> {
  let body: ChatRequestBody;
  try {
    body = (await req.json()) as ChatRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Format JSON permintaan tidak valid." },
      { status: 400 },
    );
  }

  if (!body || typeof body.message !== "string") {
    return NextResponse.json(
      { error: "Field 'message' wajib berupa string." },
      { status: 400 },
    );
  }

  const message = body.message.trim();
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

  const history = normalizeHistory(body.history);

  try {
    const payload = await runBpsDataAgent(message, history);
    return NextResponse.json(payload, { status: 200 });
  } catch (err) {
    console.error("[/api/chat] Orchestrator error:", sanitizeErrorMessage(err));
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menelusuri data BPS." },
      { status: 500 },
    );
  }
}
