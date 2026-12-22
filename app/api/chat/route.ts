import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { extractClientIp, isSameOriginRequest, parseCookieValue } from "@/app/lib/admin-auth";
import { normalizeWebRequestHeaders } from "@/app/lib/admin-http";
import { USER_SESSION_COOKIE, verifyUserSessionToken } from "@/app/lib/user-auth";
import { censorProfanity } from "@/app/lib/profanity";

export type ChatMessage = {
  id: string;
  user: string;
  text: string;
  createdAt: string;
};

const MAX_MESSAGES = 200;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_POSTS = 5;
const postHistory = new Map<string, number[]>();

function getChatFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "chat.json");
}

function readMessages(): ChatMessage[] {
  try {
    const raw = readFileSync(getChatFilePath(), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
  } catch {
    return [];
  }
}

function writeMessages(messages: ChatMessage[]): void {
  const filePath = getChatFilePath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(messages.slice(-MAX_MESSAGES), null, 2) + "\n", "utf8");
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (postHistory.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_POSTS) {
    postHistory.set(ip, recent);
    return false;
  }
  recent.push(now);
  postHistory.set(ip, recent);
  return true;
}

export async function GET() {
  const messages = readMessages()
    .slice(-100)
    .map((m) => ({ ...m, text: censorProfanity(m.text) }));
  return NextResponse.json({ messages });
}

export async function POST(request: Request) {
  const headers = normalizeWebRequestHeaders(request);
  if (!isSameOriginRequest(headers)) {
    return NextResponse.json({ error: "Cross-origin chat requests are not allowed." }, { status: 403 });
  }

  const clientIp = extractClientIp(headers);
  if (!checkRateLimit(clientIp)) {
    return NextResponse.json({ error: "Sending too fast. Wait a few seconds." }, { status: 429 });
  }

  let body: { user?: unknown; text?: unknown } = {};
  try {
    body = (await request.json()) as { user?: unknown; text?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const token = parseCookieValue(request.headers.get("cookie"), USER_SESSION_COOKIE);
  const session = verifyUserSessionToken(token);

  const rawUser = typeof body.user === "string" ? body.user.trim() : "";
  const user = (session?.username || rawUser || "guest").slice(0, 20);
  const text = censorProfanity(typeof body.text === "string" ? body.text.trim().slice(0, 400) : "");

  if (!text) {
    return NextResponse.json({ error: "Message cannot be empty." }, { status: 400 });
  }

  const msg: ChatMessage = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    user,
    text,
    createdAt: new Date().toISOString(),
  };

  const next = [...readMessages(), msg].slice(-MAX_MESSAGES);
  writeMessages(next);

  return NextResponse.json({ ok: true, message: msg, messages: next.slice(-100) }, { status: 201 });
}
