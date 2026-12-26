import path from "node:path";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";
import { loadUsers } from "./user-auth.ts";

export const CS2_LEADERBOARD_LIMIT = 100;

export type Cs2ScoreRecord = {
  id: string;
  userId: string;
  username: string;
  wave: number;
  kills: number;
  headshots: number;
  score: number;
  survivalSec: number;
  createdAt: string;
};

export type Cs2LeaderboardEntry = Cs2ScoreRecord & {
  rank: number;
  avatarUrl: string | null;
  color: string | null;
  flag: string | null;
};

export function getCs2LeaderboardFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "cs2-leaderboard.json");
}

function sortLeaderboard(entries: Cs2ScoreRecord[]): Cs2ScoreRecord[] {
  return [...entries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.wave !== a.wave) return b.wave - a.wave;
    if (b.kills !== a.kills) return b.kills - a.kills;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function dedupeBestPerUser(entries: Cs2ScoreRecord[]): Cs2ScoreRecord[] {
  const sorted = sortLeaderboard(entries);
  const seen = new Set<string>();
  const best: Cs2ScoreRecord[] = [];
  for (const entry of sorted) {
    const key = entry.userId ? `id:${entry.userId}` : `u:${entry.username.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    best.push(entry);
  }
  return best;
}

export function loadCs2Leaderboard(): Cs2ScoreRecord[] {
  const res = readJsonSafe<unknown>(getCs2LeaderboardFilePath());
  if (res.status !== "ok" || !Array.isArray(res.value)) return [];
  const valid = res.value.filter(
    (item): item is Cs2ScoreRecord =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as Cs2ScoreRecord).id === "string" &&
      typeof (item as Cs2ScoreRecord).username === "string" &&
      typeof (item as Cs2ScoreRecord).wave === "number" &&
      Number.isFinite((item as Cs2ScoreRecord).wave) &&
      (item as Cs2ScoreRecord).wave >= 1 &&
      typeof (item as Cs2ScoreRecord).kills === "number" &&
      Number.isFinite((item as Cs2ScoreRecord).kills) &&
      (item as Cs2ScoreRecord).kills >= 0 &&
      typeof (item as Cs2ScoreRecord).headshots === "number" &&
      Number.isFinite((item as Cs2ScoreRecord).headshots) &&
      (item as Cs2ScoreRecord).headshots >= 0 &&
      typeof (item as Cs2ScoreRecord).score === "number" &&
      Number.isFinite((item as Cs2ScoreRecord).score) &&
      (item as Cs2ScoreRecord).score >= 0 &&
      typeof (item as Cs2ScoreRecord).survivalSec === "number" &&
      Number.isFinite((item as Cs2ScoreRecord).survivalSec) &&
      (item as Cs2ScoreRecord).survivalSec >= 0,
  );
  return dedupeBestPerUser(valid).slice(0, CS2_LEADERBOARD_LIMIT);
}

function saveCs2Leaderboard(entries: Cs2ScoreRecord[]): Cs2ScoreRecord[] {
  const sorted = dedupeBestPerUser(entries).slice(0, CS2_LEADERBOARD_LIMIT);
  writeJsonAtomic(getCs2LeaderboardFilePath(), sorted, 2);
  return sorted;
}

export function attachCs2LeaderboardProfiles(
  entries: Cs2ScoreRecord[],
): Cs2LeaderboardEntry[] {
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

export function submitCs2Score(input: {
  userId: string;
  username: string;
  wave: unknown;
  kills: unknown;
  headshots: unknown;
  score: unknown;
  survivalSec: unknown;
}):
  | { ok: true; entry: Cs2LeaderboardEntry; rank: number | null; entries: Cs2LeaderboardEntry[] }
  | { ok: false; status: number; error: string } {
  const wave = typeof input.wave === "number" ? Math.floor(input.wave) : NaN;
  const kills = typeof input.kills === "number" ? Math.floor(input.kills) : NaN;
  const headshots = typeof input.headshots === "number" ? Math.floor(input.headshots) : NaN;
  const score = typeof input.score === "number" ? Math.floor(input.score) : NaN;
  const survivalSec = typeof input.survivalSec === "number" ? Math.floor(input.survivalSec) : NaN;

  if (!Number.isFinite(wave) || wave < 1 || wave > 500) {
    return { ok: false, status: 400, error: "Invalid wave value." };
  }
  if (!Number.isFinite(kills) || kills < 0 || kills > 500000) {
    return { ok: false, status: 400, error: "Invalid kills value." };
  }
  if (!Number.isFinite(headshots) || headshots < 0 || headshots > kills) {
    return { ok: false, status: 400, error: "Invalid headshots value." };
  }
  if (!Number.isFinite(score) || score < 0 || score > 1e12) {
    return { ok: false, status: 400, error: "Invalid score value." };
  }
  if (!Number.isFinite(survivalSec) || survivalSec < 0 || survivalSec > 86400) {
    return { ok: false, status: 400, error: "Invalid survival time." };
  }

  const record: Cs2ScoreRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    userId: input.userId,
    username: input.username.slice(0, 24),
    wave,
    kills,
    headshots,
    score,
    survivalSec,
    createdAt: new Date().toISOString(),
  };

  const current = loadCs2Leaderboard();
  const next = saveCs2Leaderboard([...current, record]);
  const rankIdx = next.findIndex((item) => item.id === record.id);
  const enriched = attachCs2LeaderboardProfiles(next);
  const entry =
    rankIdx >= 0
      ? enriched[rankIdx]
      : {
          ...record,
          rank: CS2_LEADERBOARD_LIMIT + 1,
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
