import path from "node:path";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";
import { loadUsers } from "./user-auth.ts";

export const HIGHCARD_LEADERBOARD_LIMIT = 100;

export type HighcardScoreRecord = {
  id: string;
  userId: string;
  username: string;
  bestAnte: number;
  highestHand: number;
  won: boolean;
  createdAt: string;
};

export type HighcardLeaderboardEntry = HighcardScoreRecord & {
  rank: number;
  avatarUrl: string | null;
  color: string | null;
  flag: string | null;
};

export function getHighcardLeaderboardFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "highcard-leaderboard.json");
}

function sortLeaderboard(entries: HighcardScoreRecord[]): HighcardScoreRecord[] {
  return [...entries].sort((a, b) => {
    if (b.bestAnte !== a.bestAnte) return b.bestAnte - a.bestAnte;
    if (b.highestHand !== a.highestHand) return b.highestHand - a.highestHand;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function dedupeBestPerUser(entries: HighcardScoreRecord[]): HighcardScoreRecord[] {
  const sorted = sortLeaderboard(entries);
  const seen = new Set<string>();
  const best: HighcardScoreRecord[] = [];
  for (const entry of sorted) {
    const key = entry.userId ? `id:${entry.userId}` : `u:${entry.username.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    best.push(entry);
  }
  return best;
}

export function loadHighcardLeaderboard(): HighcardScoreRecord[] {
  const res = readJsonSafe<unknown>(getHighcardLeaderboardFilePath());
  if (res.status !== "ok" || !Array.isArray(res.value)) return [];
  const valid = res.value.filter(
    (item): item is HighcardScoreRecord =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as HighcardScoreRecord).id === "string" &&
      typeof (item as HighcardScoreRecord).username === "string" &&
      typeof (item as HighcardScoreRecord).bestAnte === "number" &&
      Number.isFinite((item as HighcardScoreRecord).bestAnte) &&
      (item as HighcardScoreRecord).bestAnte >= 1 &&
      typeof (item as HighcardScoreRecord).highestHand === "number" &&
      Number.isFinite((item as HighcardScoreRecord).highestHand),
  );
  return dedupeBestPerUser(valid).slice(0, HIGHCARD_LEADERBOARD_LIMIT);
}

function saveHighcardLeaderboard(entries: HighcardScoreRecord[]): HighcardScoreRecord[] {
  const sorted = dedupeBestPerUser(entries).slice(0, HIGHCARD_LEADERBOARD_LIMIT);
  writeJsonAtomic(getHighcardLeaderboardFilePath(), sorted, 2);
  return sorted;
}

export function attachHighcardLeaderboardProfiles(
  entries: HighcardScoreRecord[],
): HighcardLeaderboardEntry[] {
  const users = loadUsers();
  const byId = new Map<string, { color: string | null; avatarUrl: string | null; flag: string | null }>();
  const byName = new Map<string, { color: string | null; avatarUrl: string | null; flag: string | null }>();

  for (const u of users) {
    const prof = {
      color: u.color || null,
      avatarUrl: u.avatarUrl || null,
      flag: u.flag || null,
    };
    byId.set(u.id, prof);
    if (u.username) byName.set(u.username.toLowerCase(), prof);
  }

  return entries.map((entry, idx) => {
    const prof = byId.get(entry.userId) ?? byName.get(entry.username.toLowerCase());
    return {
      ...entry,
      rank: idx + 1,
      color: prof?.color || null,
      avatarUrl: prof?.avatarUrl || null,
      flag: prof?.flag || null,
    };
  });
}

export function submitHighcardScore(input: {
  userId: string;
  username: string;
  bestAnte: unknown;
  highestHand: unknown;
  won?: unknown;
}):
  | { ok: true; entry: HighcardLeaderboardEntry; rank: number | null; entries: HighcardLeaderboardEntry[] }
  | { ok: false; status: number; error: string } {
  const bestAnte = typeof input.bestAnte === "number" ? Math.floor(input.bestAnte) : NaN;
  const highestHand = typeof input.highestHand === "number" ? Math.floor(input.highestHand) : NaN;

  if (!Number.isFinite(bestAnte) || bestAnte < 1 || bestAnte > 500) {
    return { ok: false, status: 400, error: "Invalid Ante value." };
  }
  if (!Number.isFinite(highestHand) || highestHand < 0 || highestHand > 1e15) {
    return { ok: false, status: 400, error: "Invalid hand score." };
  }

  const record: HighcardScoreRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    userId: input.userId,
    username: input.username.slice(0, 24),
    bestAnte,
    highestHand,
    won: Boolean(input.won),
    createdAt: new Date().toISOString(),
  };

  const current = loadHighcardLeaderboard();
  const next = saveHighcardLeaderboard([...current, record]);
  const rankIdx = next.findIndex((item) => item.id === record.id);
  const enriched = attachHighcardLeaderboardProfiles(next);
  const entry =
    rankIdx >= 0
      ? enriched[rankIdx]
      : {
          ...record,
          rank: HIGHCARD_LEADERBOARD_LIMIT + 1,
          color: null,
          avatarUrl: null,
          flag: null,
        };

  return {
    ok: true,
    entry,
    rank: rankIdx >= 0 ? rankIdx + 1 : null,
    entries: enriched,
  };
}

export function deleteHighcardScore(id: string): { ok: boolean; entries: HighcardLeaderboardEntry[] } {
  const current = loadHighcardLeaderboard();
  const filtered = current.filter((item) => item.id !== id);
  if (filtered.length === current.length) {
    return { ok: false, entries: attachHighcardLeaderboardProfiles(current) };
  }
  return { ok: true, entries: attachHighcardLeaderboardProfiles(saveHighcardLeaderboard(filtered)) };
}

export function clearHighcardLeaderboard(): HighcardLeaderboardEntry[] {
  return attachHighcardLeaderboardProfiles(saveHighcardLeaderboard([]));
}
