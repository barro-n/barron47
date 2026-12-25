import path from "node:path";
import { readJsonSafe, statJsonFile, writeJsonAtomic } from "./json-store.ts";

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

const MAX_EVENTS = 12;
const EVENT_TTL_MS = 2 * 60 * 1000; // Global 2-minute window so events expire for everyone
const cooldownMap = new Map<string, number>();

type ActivityCacheEntry = {
  filePath: string;
  mtimeMs: number;
  size: number;
  events: ActivityEvent[];
};

let activityCache: ActivityCacheEntry | null = null;

function getActivityFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "activity.json");
}

function filterFreshEvents(events: ActivityEvent[]): ActivityEvent[] {
  const cutoff = Date.now() - EVENT_TTL_MS;
  return events.filter((ev) => {
    const ts = ev?.createdAt ? Date.parse(ev.createdAt) : NaN;
    return Number.isFinite(ts) && ts >= cutoff;
  });
}

export function listActivity(): ActivityEvent[] {
  const file = getActivityFilePath();
  const stat = statJsonFile(file);
  if (
    stat &&
    activityCache &&
    activityCache.filePath === file &&
    activityCache.mtimeMs === stat.mtimeMs &&
    activityCache.size === stat.size
  ) {
    return filterFreshEvents(activityCache.events);
  }

  const res = readJsonSafe<unknown>(file);
  if (res.status === "missing") {
    activityCache = null;
    return [];
  }
  if (res.status === "error") {
    if (activityCache && activityCache.filePath === file) {
      return filterFreshEvents(activityCache.events);
    }
    return [];
  }
  const events = Array.isArray(res.value) ? (res.value as ActivityEvent[]) : [];
  activityCache = {
    filePath: file,
    mtimeMs: res.stat.mtimeMs,
    size: res.stat.size,
    events,
  };
  return filterFreshEvents(events);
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
    writeJsonAtomic(file, next, 2);
    const stat = statJsonFile(file);
    activityCache = stat
      ? { filePath: file, mtimeMs: stat.mtimeMs, size: stat.size, events: next }
      : null;
  } catch {
    // Non-fatal: ticker updates are best-effort
  }
  return event;
}
