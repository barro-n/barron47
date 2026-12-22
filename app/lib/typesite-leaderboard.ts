import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadUsers } from "./user-auth.ts";

export const TYPESITE_LEADERBOARD_LIMIT = 100;
export const TYPESITE_MIN_ACCURACY = 75;

export type TypesiteScoreRecord = {
  id: string;
  userId: string;
  username: string;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  elapsedSec: number;
  createdAt: string;
};

export type TypesiteLeaderboardEntry = TypesiteScoreRecord & {
  rank: number;
  avatarUrl: string | null;
  color: string | null;
  flag: string | null;
};

export function getTypesiteLeaderboardFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "typesite-leaderboard.json");
}

function sortLeaderboard(entries: TypesiteScoreRecord[]): TypesiteScoreRecord[] {
  return [...entries].sort((a, b) => {
    if (b.wpm !== a.wpm) return b.wpm - a.wpm;
    if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function dedupeBestPerUser(entries: TypesiteScoreRecord[]): TypesiteScoreRecord[] {
  const sorted = sortLeaderboard(entries);
  const seen = new Set<string>();
  const best: TypesiteScoreRecord[] = [];
  for (const entry of sorted) {
    const key = entry.userId ? `id:${entry.userId}` : `u:${entry.username.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    best.push(entry);
  }
  return best;
}

export function loadTypesiteLeaderboard(): TypesiteScoreRecord[] {
  try {
    const raw = readFileSync(getTypesiteLeaderboardFilePath(), "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is TypesiteScoreRecord =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.username === "string" &&
        typeof item.wpm === "number" &&
        Number.isFinite(item.wpm) &&
        item.wpm > 0,
    );
    return dedupeBestPerUser(valid).slice(0, TYPESITE_LEADERBOARD_LIMIT);
  } catch {
    return [];
  }
}

export function saveTypesiteLeaderboard(entries: TypesiteScoreRecord[]): TypesiteScoreRecord[] {
  const sorted = dedupeBestPerUser(entries).slice(0, TYPESITE_LEADERBOARD_LIMIT);
  const filePath = getTypesiteLeaderboardFilePath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(sorted, null, 2) + "\n", "utf8");
  return sorted;
}

export function attachTypesiteProfiles(entries: TypesiteScoreRecord[]): TypesiteLeaderboardEntry[] {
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

export type SubmitTypesiteScoreResult =
  | {
      ok: true;
      qualified: boolean;
      entry: TypesiteLeaderboardEntry | null;
      rank: number | null;
      madeLeaderboard: boolean;
      isPersonalBest: boolean;
      entries: TypesiteLeaderboardEntry[];
    }
  | { ok: false; status: number; error: string };

export function submitTypesiteScore(input: {
  userId: string;
  username: string;
  wpm: unknown;
  rawWpm: unknown;
  accuracy: unknown;
  elapsedSec: unknown;
}): SubmitTypesiteScoreResult {
  const wpm = typeof input.wpm === "number" ? Math.round(input.wpm) : NaN;
  const rawWpm = typeof input.rawWpm === "number" ? Math.round(input.rawWpm) : wpm;
  const accuracy = typeof input.accuracy === "number" ? Math.round(input.accuracy) : NaN;
  const elapsedSec = typeof input.elapsedSec === "number" ? Math.round(input.elapsedSec * 10) / 10 : NaN;

  if (!Number.isFinite(wpm) || wpm <= 0 || wpm > 400) {
    return { ok: false, status: 400, error: "Invalid WPM score." };
  }
  if (!Number.isFinite(rawWpm) || rawWpm < 0 || rawWpm > 500) {
    return { ok: false, status: 400, error: "Invalid raw WPM score." };
  }
  if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100) {
    return { ok: false, status: 400, error: "Invalid accuracy value." };
  }
  if (!Number.isFinite(elapsedSec) || elapsedSec < 2 || elapsedSec > 3600) {
    return { ok: false, status: 400, error: "Invalid test duration." };
  }

  const current = loadTypesiteLeaderboard();
  if (accuracy < TYPESITE_MIN_ACCURACY) {
    return {
      ok: true,
      qualified: false,
      entry: null,
      rank: null,
      madeLeaderboard: false,
      isPersonalBest: false,
      entries: attachTypesiteProfiles(current),
    };
  }

  const existingBest = current.find(
    (e) => e.userId === input.userId || e.username.toLowerCase() === input.username.toLowerCase(),
  );
  const isPersonalBest =
    !existingBest ||
    wpm > existingBest.wpm ||
    (wpm === existingBest.wpm && accuracy > existingBest.accuracy);

  const record: TypesiteScoreRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    userId: input.userId,
    username: input.username.slice(0, 24),
    wpm,
    rawWpm,
    accuracy,
    elapsedSec,
    createdAt: new Date().toISOString(),
  };

  const next = saveTypesiteLeaderboard([...current, record]);
  const enriched = attachTypesiteProfiles(next);
  const userIdx = enriched.findIndex(
    (item) => item.userId === input.userId || item.username.toLowerCase() === input.username.toLowerCase(),
  );

  return {
    ok: true,
    qualified: true,
    entry: userIdx >= 0 ? enriched[userIdx] : null,
    rank: userIdx >= 0 ? userIdx + 1 : null,
    madeLeaderboard: userIdx >= 0,
    isPersonalBest,
    entries: enriched,
  };
}

export function deleteTypesiteScore(id: string): { ok: boolean; entries: TypesiteLeaderboardEntry[] } {
  const current = loadTypesiteLeaderboard();
  const filtered = current.filter((item) => item.id !== id);
  if (filtered.length === current.length) {
    return { ok: false, entries: attachTypesiteProfiles(current) };
  }
  const saved = saveTypesiteLeaderboard(filtered);
  return { ok: true, entries: attachTypesiteProfiles(saved) };
}

export function clearTypesiteLeaderboard(): TypesiteLeaderboardEntry[] {
  const saved = saveTypesiteLeaderboard([]);
  return attachTypesiteProfiles(saved);
}
