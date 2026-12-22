import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadUsers } from "./user-auth.ts";

export const TETRIS_LEADERBOARD_LIMIT = 100;

export type TetrisScoreRecord = {
  id: string;
  userId: string;
  username: string;
  score: number;
  lines: number;
  level: number;
  createdAt: string;
};

export type TetrisLeaderboardEntry = TetrisScoreRecord & {
  rank: number;
  avatarUrl: string | null;
  color: string | null;
  flag: string | null;
};

export function getTetrisLeaderboardFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "tetris-leaderboard.json");
}

function sortLeaderboard(entries: TetrisScoreRecord[]): TetrisScoreRecord[] {
  return [...entries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.lines !== a.lines) return b.lines - a.lines;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function dedupeBestPerUser(entries: TetrisScoreRecord[]): TetrisScoreRecord[] {
  const sorted = sortLeaderboard(entries);
  const seen = new Set<string>();
  const best: TetrisScoreRecord[] = [];
  for (const entry of sorted) {
    const key = entry.userId ? `id:${entry.userId}` : `u:${entry.username.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    best.push(entry);
  }
  return best;
}

export function loadTetrisLeaderboard(): TetrisScoreRecord[] {
  try {
    const raw = readFileSync(getTetrisLeaderboardFilePath(), "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is TetrisScoreRecord =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.username === "string" &&
        typeof item.score === "number" &&
        Number.isFinite(item.score) &&
        item.score > 0,
    );
    return dedupeBestPerUser(valid).slice(0, TETRIS_LEADERBOARD_LIMIT);
  } catch {
    return [];
  }
}

export function saveTetrisLeaderboard(entries: TetrisScoreRecord[]): TetrisScoreRecord[] {
  const sorted = dedupeBestPerUser(entries).slice(0, TETRIS_LEADERBOARD_LIMIT);
  const filePath = getTetrisLeaderboardFilePath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(sorted, null, 2) + "\n", "utf8");
  return sorted;
}

export function attachLeaderboardProfiles(entries: TetrisScoreRecord[]): TetrisLeaderboardEntry[] {
  const users = loadUsers();
  const byId = new Map<string, { color: string | null; avatarUrl: string | null; flag: string | null; username: string }>();
  const byName = new Map<string, { color: string | null; avatarUrl: string | null; flag: string | null }>();

  for (const u of users) {
    const prof = {
      color: u.color || null,
      avatarUrl: u.avatarUrl || null,
      flag: u.flag || null,
      username: u.username,
    };
    byId.set(u.id, prof);
    if (u.username) {
      byName.set(u.username.toLowerCase(), prof);
    }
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

export type SubmitScoreInput = {
  userId: string;
  username: string;
  score: unknown;
  lines: unknown;
  level: unknown;
};

export type SubmitScoreResult =
  | {
      ok: true;
      entry: TetrisLeaderboardEntry;
      rank: number | null;
      madeLeaderboard: boolean;
      entries: TetrisLeaderboardEntry[];
    }
  | { ok: false; status: number; error: string };

export function submitTetrisScore(input: SubmitScoreInput): SubmitScoreResult {
  const score = typeof input.score === "number" ? Math.floor(input.score) : NaN;
  const lines = typeof input.lines === "number" ? Math.floor(input.lines) : 0;
  const level = typeof input.level === "number" ? Math.floor(input.level) : 1;

  if (!Number.isFinite(score) || score <= 0 || score > 100_000_000) {
    return { ok: false, status: 400, error: "Score must be a positive number to save on the leaderboard." };
  }
  if (!Number.isFinite(lines) || lines < 0 || lines > 100_000) {
    return { ok: false, status: 400, error: "Invalid lines count." };
  }
  if (!Number.isFinite(level) || level < 1 || level > 1000) {
    return { ok: false, status: 400, error: "Invalid level value." };
  }

  const record: TetrisScoreRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    userId: input.userId,
    username: input.username.slice(0, 24),
    score,
    lines,
    level,
    createdAt: new Date().toISOString(),
  };

  const current = loadTetrisLeaderboard();
  const next = saveTetrisLeaderboard([...current, record]);
  const rankIdx = next.findIndex((item) => item.id === record.id);
  const rank = rankIdx >= 0 ? rankIdx + 1 : null;
  const enriched = attachLeaderboardProfiles(next);
  const entry =
    rankIdx >= 0
      ? enriched[rankIdx]
      : {
          ...record,
          rank: TETRIS_LEADERBOARD_LIMIT + 1,
          color: null,
          avatarUrl: null,
          flag: null,
        };

  return {
    ok: true,
    entry,
    rank,
    madeLeaderboard: rank !== null,
    entries: enriched,
  };
}

export function deleteTetrisScore(id: string): { ok: boolean; entries: TetrisLeaderboardEntry[] } {
  const current = loadTetrisLeaderboard();
  const filtered = current.filter((item) => item.id !== id);
  if (filtered.length === current.length) {
    return { ok: false, entries: attachLeaderboardProfiles(current) };
  }
  const saved = saveTetrisLeaderboard(filtered);
  return { ok: true, entries: attachLeaderboardProfiles(saved) };
}

export function clearTetrisLeaderboard(): TetrisLeaderboardEntry[] {
  const saved = saveTetrisLeaderboard([]);
  return attachLeaderboardProfiles(saved);
}
