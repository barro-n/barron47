import path from "node:path";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";
import { JOKER_DEFS } from "../highcard/engine/content.ts";
import type { HandId, JokerId } from "../highcard/engine/types.ts";
import { ACHIEVEMENTS, type HighcardCollection } from "../highcard/collection.ts";
import type { HighcardBestStats } from "../highcard/storage.ts";

export type HighcardUserProgress = {
  collection: HighcardCollection;
  bestStats: HighcardBestStats;
  updatedAt: string;
};

type ProgressMap = Record<string, HighcardUserProgress>;

const VALID_JOKERS = new Set<string>(Object.keys(JOKER_DEFS));
const VALID_HANDS = new Set<string>([
  "high_card",
  "pair",
  "two_pair",
  "three_of_a_kind",
  "straight",
  "flush",
  "full_house",
  "four_of_a_kind",
  "straight_flush",
  "five_of_a_kind",
  "flush_house",
  "flush_five",
]);
const VALID_ACHIEVEMENTS = new Set<string>(ACHIEVEMENTS.map((a) => a.id));

function getProgressFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "highcard-progress.json");
}

function emptyProgress(): HighcardUserProgress {
  return {
    collection: {
      discoveredJokers: [],
      discoveredPlanets: [],
      discoveredTarots: [],
      unlockedAchievements: [],
      maxMoney: 0,
      maxHandScore: 0,
      maxAnte: 0,
      wins: 0,
    },
    bestStats: {
      bestAnte: 0,
      highestHand: 0,
      wins: 0,
      runsPlayed: 0,
    },
    updatedAt: new Date().toISOString(),
  };
}

function nonNegInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function uniqueStrings(value: unknown, filter?: (s: string) => boolean): string[] {
  if (!Array.isArray(value)) return [];
  const out = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 48) continue;
    if (filter && !filter(trimmed)) continue;
    out.add(trimmed);
  }
  return [...out];
}

export function sanitizeProgress(raw: unknown): HighcardUserProgress {
  if (!raw || typeof raw !== "object") return emptyProgress();
  const obj = raw as Record<string, unknown>;
  const c = (obj.collection && typeof obj.collection === "object" ? obj.collection : {}) as Record<string, unknown>;
  const b = (obj.bestStats && typeof obj.bestStats === "object" ? obj.bestStats : {}) as Record<string, unknown>;

  return {
    collection: {
      discoveredJokers: uniqueStrings(c.discoveredJokers, (s) => VALID_JOKERS.has(s)) as JokerId[],
      discoveredPlanets: uniqueStrings(c.discoveredPlanets, (s) => VALID_HANDS.has(s)) as HandId[],
      discoveredTarots: uniqueStrings(c.discoveredTarots),
      unlockedAchievements: uniqueStrings(c.unlockedAchievements, (s) => VALID_ACHIEVEMENTS.has(s)),
      maxMoney: nonNegInt(c.maxMoney),
      maxHandScore: nonNegInt(c.maxHandScore),
      maxAnte: nonNegInt(c.maxAnte),
      wins: nonNegInt(c.wins),
    },
    bestStats: {
      bestAnte: nonNegInt(b.bestAnte),
      highestHand: nonNegInt(b.highestHand),
      wins: nonNegInt(b.wins),
      runsPlayed: nonNegInt(b.runsPlayed),
    },
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
  };
}

/** Merge two progress snapshots monotonically so cross-device updates never lose discoveries. */
export function mergeHighcardProgress(
  base: HighcardUserProgress,
  incoming: HighcardUserProgress,
): HighcardUserProgress {
  const union = <T extends string>(a: readonly T[], b: readonly T[]): T[] => [...new Set([...a, ...b])];
  return {
    collection: {
      discoveredJokers: union(base.collection.discoveredJokers, incoming.collection.discoveredJokers),
      discoveredPlanets: union(base.collection.discoveredPlanets, incoming.collection.discoveredPlanets),
      discoveredTarots: union(base.collection.discoveredTarots, incoming.collection.discoveredTarots),
      unlockedAchievements: union(base.collection.unlockedAchievements, incoming.collection.unlockedAchievements),
      maxMoney: Math.max(base.collection.maxMoney, incoming.collection.maxMoney),
      maxHandScore: Math.max(base.collection.maxHandScore, incoming.collection.maxHandScore),
      maxAnte: Math.max(base.collection.maxAnte, incoming.collection.maxAnte),
      wins: Math.max(base.collection.wins, incoming.collection.wins),
    },
    bestStats: {
      bestAnte: Math.max(base.bestStats.bestAnte, incoming.bestStats.bestAnte),
      highestHand: Math.max(base.bestStats.highestHand, incoming.bestStats.highestHand),
      wins: Math.max(base.bestStats.wins, incoming.bestStats.wins),
      runsPlayed: Math.max(base.bestStats.runsPlayed, incoming.bestStats.runsPlayed),
    },
    updatedAt: new Date().toISOString(),
  };
}

function loadAllProgress(): ProgressMap {
  const res = readJsonSafe<unknown>(getProgressFilePath());
  if (res.status !== "ok" || !res.value || typeof res.value !== "object") return {};
  return res.value as ProgressMap;
}

export function getUserHighcardProgress(userId: string): HighcardUserProgress | null {
  if (!userId) return null;
  const all = loadAllProgress();
  return all[userId] ? sanitizeProgress(all[userId]) : null;
}

export function saveUserHighcardProgress(userId: string, incomingRaw: unknown): HighcardUserProgress {
  const all = loadAllProgress();
  const existing = all[userId] ? sanitizeProgress(all[userId]) : emptyProgress();
  const incoming = sanitizeProgress(incomingRaw);
  const merged = mergeHighcardProgress(existing, incoming);
  all[userId] = merged;
  writeJsonAtomic(getProgressFilePath(), all, 2);
  return merged;
}
