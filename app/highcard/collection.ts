import { HAND_ORDER, JOKER_DEFS } from "./engine/content.ts";
import { VOUCHER_DEFS, type VoucherId } from "./engine/packs.ts";
import { TAROT_DEFS } from "./engine/shop.ts";
import { SPECTRAL_DEFS, type SpectralId } from "./engine/spectral.ts";
import type { HandId, JokerId } from "./engine/types.ts";

export const HIGHCARD_COLLECTION_KEY = "barron47-highcard-collection-v1";

export type HighcardAchievementDef = { id: string; name: string; description: string };

export type HighcardCollection = {
  discoveredJokers: JokerId[];
  discoveredPlanets: HandId[];
  discoveredTarots: string[];
  discoveredVouchers?: VoucherId[];
  discoveredSpectrals?: SpectralId[];
  unlockedAchievements: string[];
  maxMoney: number;
  maxHandScore: number;
  maxAnte: number;
  wins: number;
};

const JOKER_IDS = new Set(Object.values(JOKER_DEFS).map(({ id }) => id));
const PLANET_IDS = new Set(HAND_ORDER);
const TAROT_IDS = new Set(TAROT_DEFS.map(({ tarotId }) => tarotId));
const VOUCHER_IDS = new Set(Object.keys(VOUCHER_DEFS) as VoucherId[]);
const SPECTRAL_IDS = new Set(SPECTRAL_DEFS.map(({ spectralId }) => spectralId));
const COLLECTION_TOTAL = JOKER_IDS.size + PLANET_IDS.size + TAROT_IDS.size;

type AchievementRule = HighcardAchievementDef & {
  earned: (collection: HighcardCollection, discovered: number, hand?: HandId) => boolean;
};

const ACHIEVEMENT_RULES: readonly AchievementRule[] = [
  { id: "first_win", name: "First Win", description: "Win a run.", earned: (c) => c.wins >= 1 },
  { id: "ante_4", name: "Ante 4", description: "Reach Ante 4.", earned: (c) => c.maxAnte >= 4 },
  { id: "ante_8", name: "Ante 8", description: "Reach Ante 8.", earned: (c) => c.maxAnte >= 8 },
  { id: "ante_10", name: "Ante 10", description: "Reach Ante 10.", earned: (c) => c.maxAnte >= 10 },
  { id: "big_hand_1k", name: "Four Digits", description: "Score 1,000 in one hand.", earned: (c) => c.maxHandScore >= 1_000 },
  { id: "big_hand_10k", name: "Five Digits", description: "Score 10,000 in one hand.", earned: (c) => c.maxHandScore >= 10_000 },
  { id: "big_hand_100k", name: "Six Digits", description: "Score 100,000 in one hand.", earned: (c) => c.maxHandScore >= 100_000 },
  { id: "rich_50", name: "Cash Reserve", description: "Hold $50 at once.", earned: (c) => c.maxMoney >= 50 },
  { id: "collector_10", name: "Collector", description: "Discover 10 different cards.", earned: (_, discovered) => discovered >= 10 },
  { id: "collector_25", name: "Curator", description: "Discover 25 different cards.", earned: (_, discovered) => discovered >= 25 },
  { id: "flush_five_club", name: "Flush Five Club", description: "Play a Flush Five.", earned: (_, __, hand) => hand === "flush_five" },
];

export const ACHIEVEMENTS: readonly HighcardAchievementDef[] =
  ACHIEVEMENT_RULES.map(({ id, name, description }) => ({ id, name, description }));

const ACHIEVEMENT_IDS = new Set(ACHIEVEMENTS.map(({ id }) => id));

function emptyCollection(): HighcardCollection {
  return {
    discoveredJokers: [],
    discoveredPlanets: [],
    discoveredTarots: [],
    unlockedAchievements: [],
    maxMoney: 0,
    maxHandScore: 0,
    maxAnte: 0,
    wins: 0,
  };
}

function readIds<T extends string>(value: unknown, catalog: ReadonlySet<T>): T[] | undefined {
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) return undefined;
  return [...new Set(value.filter((id): id is T => catalog.has(id)))];
}

function isCounter(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function loadCollection(storage?: Storage): HighcardCollection {
  try {
    const json = (storage ?? globalThis.localStorage)?.getItem(HIGHCARD_COLLECTION_KEY);
    if (!json) return emptyCollection();

    const data: unknown = JSON.parse(json);
    if (!data || typeof data !== "object" || Array.isArray(data)) return emptyCollection();

    const stored = data as Record<string, unknown>;
    const discoveredJokers = readIds(stored.discoveredJokers, JOKER_IDS);
    const discoveredPlanets = readIds(stored.discoveredPlanets, PLANET_IDS);
    const discoveredTarots = readIds(stored.discoveredTarots, TAROT_IDS);
    const unlockedAchievements = readIds(stored.unlockedAchievements, ACHIEVEMENT_IDS);
    const { maxMoney, maxHandScore, maxAnte, wins } = stored;

    if (!discoveredJokers || !discoveredPlanets || !discoveredTarots || !unlockedAchievements ||
        !isCounter(maxMoney) || !isCounter(maxHandScore) || !isCounter(maxAnte) || !isCounter(wins)) {
      return emptyCollection();
    }
    return { discoveredJokers, discoveredPlanets, discoveredTarots, unlockedAchievements, maxMoney, maxHandScore, maxAnte, wins };
  } catch {
    return emptyCollection();
  }
}

export function saveCollection(collection: HighcardCollection, storage?: Storage): void {
  try {
    (storage ?? globalThis.localStorage)?.setItem(HIGHCARD_COLLECTION_KEY, JSON.stringify(collection));
  } catch {
    // Storage may be blocked or full.
  }
}

export function discoverJoker(c: HighcardCollection, id: JokerId): HighcardCollection {
  if (!JOKER_IDS.has(id) || c.discoveredJokers.includes(id)) return c;
  return { ...c, discoveredJokers: [...c.discoveredJokers, id] };
}

export function discoverPlanet(c: HighcardCollection, handId: HandId): HighcardCollection {
  if (!PLANET_IDS.has(handId) || c.discoveredPlanets.includes(handId)) return c;
  return { ...c, discoveredPlanets: [...c.discoveredPlanets, handId] };
}

export function discoverTarot(c: HighcardCollection, tarotId: string): HighcardCollection {
  if (!TAROT_IDS.has(tarotId) || c.discoveredTarots.includes(tarotId)) return c;
  return { ...c, discoveredTarots: [...c.discoveredTarots, tarotId] };
}

export function discoverVoucher(c: HighcardCollection, voucherId: VoucherId): HighcardCollection {
  if (!VOUCHER_IDS.has(voucherId)) return c;
  const current = c.discoveredVouchers ?? [];
  if (current.includes(voucherId)) return c;
  return { ...c, discoveredVouchers: [...current, voucherId] };
}

export function discoverSpectral(c: HighcardCollection, spectralId: SpectralId): HighcardCollection {
  if (!SPECTRAL_IDS.has(spectralId)) return c;
  const current = c.discoveredSpectrals ?? [];
  if (current.includes(spectralId)) return c;
  return { ...c, discoveredSpectrals: [...current, spectralId] };
}

export function evaluateAchievements(c: HighcardCollection, extra?: { playedHandId?: HandId }): HighcardCollection {
  const { discovered } = getCollectionProgress(c);
  const earned = ACHIEVEMENT_RULES
    .filter(({ id, earned }) => !c.unlockedAchievements.includes(id) && earned(c, discovered, extra?.playedHandId))
    .map(({ id }) => id);
  if (earned.length === 0) return c;
  return { ...c, unlockedAchievements: [...c.unlockedAchievements, ...earned] };
}

export function getCollectionProgress(c: HighcardCollection): { discovered: number; total: number; pct: number } {
  const discovered = new Set(c.discoveredJokers.filter((id) => JOKER_IDS.has(id))).size
    + new Set(c.discoveredPlanets.filter((id) => PLANET_IDS.has(id))).size
    + new Set(c.discoveredTarots.filter((id) => TAROT_IDS.has(id))).size;
  return { discovered, total: COLLECTION_TOTAL, pct: (discovered / COLLECTION_TOTAL) * 100 };
}
