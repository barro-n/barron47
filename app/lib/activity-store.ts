import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type ActivityType =
  | "signup"
  | "tetris"
  | "typesite"
  | "canvas"
  | "chat"
  | "article"
  | "shelf"
  | "doc_read"
  | "profile"
  | "feature_request"
  | "doc";

export type ActivityEvent = {
  id: string;
  type: ActivityType;
  text: string;
  createdAt: string;
};

const MAX_EVENTS = 20;
const cooldownMap = new Map<string, number>();

function getActivityFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "activity.json");
}

export function listActivity(): ActivityEvent[] {
  const file = getActivityFilePath();
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(parsed) ? (parsed as ActivityEvent[]) : [];
  } catch {
    return [];
  }
}

/**
 * Records a single compact activity notice with optional dedupe/cooldown
 * so noisy actions (like drawing strokes or chatting) only emit one notice per session.
 */
export function recordActivity(params: {
  type: ActivityType;
  text: string;
  dedupeKey?: string;
  cooldownMs?: number;
}): ActivityEvent | null {
  const text = params.text.trim().slice(0, 120);
  if (!text) return null;

  const now = Date.now();
  if (params.dedupeKey && params.cooldownMs && params.cooldownMs > 0) {
    const last = cooldownMap.get(params.dedupeKey);
    if (last && now - last < params.cooldownMs) {
      return null;
    }
    cooldownMap.set(params.dedupeKey, now);
    // Prevent unbounded map growth
    if (cooldownMap.size > 500) {
      const cutoff = now - 60 * 60 * 1000;
      for (const [k, ts] of cooldownMap.entries()) {
        if (ts < cutoff) cooldownMap.delete(k);
      }
    }
  }

  const event: ActivityEvent = {
    id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
    type: params.type,
    text,
    createdAt: new Date(now).toISOString(),
  };

  try {
    const existing = listActivity();
    const next = [event, ...existing].slice(0, MAX_EVENTS);
    const file = getActivityFilePath();
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(next, null, 2) + "\n", "utf8");
  } catch {
    // Non-fatal: ticker updates are best-effort
  }
  return event;
}
