import { BOSS_BLINDS, DECK_DEFS, HAND_TABLE, JOKER_DEFS, STAKE_DEFS } from "./engine/content.ts";
import { VOUCHER_DEFS } from "./engine/packs.ts";
import type { RunPhase, RunState } from "./engine/run.ts";
import type { Edition, Enhancement, Seal, Suit } from "./engine/types.ts";

export const HIGHCARD_RUN_KEY = "barron47-highcard-run-v1";
export const HIGHCARD_BEST_KEY = "barron47-highcard-best-v1";
const HIGHCARD_TUTORIAL_KEY = "barron47-highcard-tutorial-v1";

export type HighcardBestStats = {
  bestAnte: number;
  highestHand: number;
  wins: number;
  runsPlayed: number;
};

const RUN_PHASES: Record<RunPhase, true> = {
  blind_select: true,
  playing: true,
  round_eval: true,
  shop: true,
  victory: true,
  game_over: true,
};
const SUITS: readonly Suit[] = ["spades", "hearts", "clubs", "diamonds"];
const ENHANCEMENTS: readonly Enhancement[] = [
  "none", "bonus", "mult", "wild", "glass", "steel", "stone", "gold", "lucky",
];
const EDITIONS: readonly Edition[] = ["base", "foil", "holographic", "polychrome", "negative"];
const SEALS: readonly Seal[] = ["none", "gold", "red", "blue", "purple"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isCount(value: unknown, minimum = 0): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
}

function hasKey(table: object, key: unknown): boolean {
  return typeof key === "string" && Object.hasOwn(table, key);
}

function isCardPile(value: unknown): boolean {
  return Array.isArray(value) && value.every((card: unknown) =>
    isRecord(card) &&
    typeof card.id === "string" &&
    SUITS.some((suit) => suit === card.suit) &&
    isCount(card.rank, 2) && card.rank <= 14 &&
    ENHANCEMENTS.some((enhancement) => enhancement === card.enhancement) &&
    EDITIONS.some((edition) => edition === card.edition) &&
    SEALS.some((seal) => seal === card.seal) &&
    (card.debuffed === undefined || typeof card.debuffed === "boolean") &&
    (card.faceDown === undefined || typeof card.faceDown === "boolean") &&
    (card.bonusChips === undefined || isFiniteNumber(card.bonusChips)),
  );
}

function isJokerList(value: unknown): boolean {
  return Array.isArray(value) && value.every((joker: unknown) =>
    isRecord(joker) &&
    hasKey(JOKER_DEFS, joker.id) &&
    typeof joker.instanceId === "string" &&
    EDITIONS.some((edition) => edition === joker.edition) &&
    isCount(joker.sellValue) &&
    (joker.discardProgress === undefined || (isCount(joker.discardProgress) && joker.discardProgress < 23)) &&
    (joker.counter === undefined || isFiniteNumber(joker.counter)),
  );
}

function isRunState(value: unknown): value is RunState {
  if (!isRecord(value)) return false;
  const { handLevels, handCounts, lastScoreResult, roundPayout, shop } = value;
  return (
    hasKey(RUN_PHASES, value.phase) &&
    (value.leafCleared === undefined || typeof value.leafCleared === "boolean") &&
    isCount(value.ante, 1) &&
    isCount(value.money) &&
    isCardPile(value.hand) &&
    isCardPile(value.drawPile) &&
    isCardPile(value.discardPile) &&
    isJokerList(value.jokers) &&
    isRecord(handLevels) &&
    Object.keys(HAND_TABLE).every((handId) => isCount(handLevels[handId], 1)) &&
    Object.keys(handLevels).every((handId) => hasKey(HAND_TABLE, handId)) &&
    (typeof value.seed === "string" || isFiniteNumber(value.seed)) &&
    (value.blind === "small" || value.blind === "big" || value.blind === "boss") &&
    hasKey(BOSS_BLINDS, value.bossBlind) &&
    isFiniteNumber(value.target) &&
    isFiniteNumber(value.roundScore) &&
    isCount(value.handsRemaining) &&
    isCount(value.discardsRemaining) &&
    (lastScoreResult === null || (isRecord(lastScoreResult) && isFiniteNumber(lastScoreResult.total))) &&
    (roundPayout === null || (isRecord(roundPayout) && isCount(roundPayout.total) &&
      (roundPayout.jokerBonuses === undefined || (Array.isArray(roundPayout.jokerBonuses) &&
        roundPayout.jokerBonuses.every((bonus) => isRecord(bonus) && typeof bonus.name === "string" && isCount(bonus.amount)))))) &&
    (value.phase !== "round_eval" || roundPayout !== null) &&
    Array.isArray(value.consumables) &&
    isRecord(handCounts) &&
    Object.entries(handCounts).every(([handId, count]) => hasKey(HAND_TABLE, handId) && isCount(count)) &&
    Array.isArray(value.roundHands) &&
    value.roundHands.every((handId) => hasKey(HAND_TABLE, handId)) &&
    isCount(value.freeRerolls) &&
    (shop === null
      ? value.phase !== "shop"
      : isRecord(shop) && Array.isArray(shop.offers) && isCount(shop.rerolls) && isCount(shop.paidRerolls)) &&
    typeof value.endless === "boolean" &&
    (value.ownedVouchers === undefined ||
      (Array.isArray(value.ownedVouchers) && value.ownedVouchers.every((id) => hasKey(VOUCHER_DEFS, id)))) &&
    (value.grosMichelExtinct === undefined || typeof value.grosMichelExtinct === "boolean") &&
    (value.deck === undefined || hasKey(DECK_DEFS, value.deck)) &&
    (value.stake === undefined || hasKey(STAKE_DEFS, value.stake)) &&
    (value.isSeeded === undefined || typeof value.isSeeded === "boolean")
  );
}

function readJson(key: string, storage?: Storage): unknown {
  try {
    const json = (storage ?? globalThis.localStorage)?.getItem(key);
    return json == null ? null : JSON.parse(json);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: RunState | HighcardBestStats | boolean, storage?: Storage): void {
  try {
    (storage ?? globalThis.localStorage)?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable or full.
  }
}

export function hasAnsweredTutorial(storage?: Storage): boolean {
  return readJson(HIGHCARD_TUTORIAL_KEY, storage) === true;
}

export function rememberTutorialAnswer(storage?: Storage): void {
  writeJson(HIGHCARD_TUTORIAL_KEY, true, storage);
}

export function saveRunState(state: RunState, storage?: Storage): void {
  writeJson(HIGHCARD_RUN_KEY, state, storage);
}

export function loadRunState(storage?: Storage): RunState | null {
  const state = readJson(HIGHCARD_RUN_KEY, storage);
  if (!isRunState(state)) return null;
  return {
    ...state,
    deck: state.deck ?? "red",
    stake: state.stake ?? "white",
    ownedVouchers: Array.isArray(state.ownedVouchers) ? state.ownedVouchers : [],
    grosMichelExtinct: Boolean(state.grosMichelExtinct),
  };
}

export function clearRunState(storage?: Storage): void {
  try {
    (storage ?? globalThis.localStorage)?.removeItem(HIGHCARD_RUN_KEY);
  } catch {
    // Storage can be unavailable.
  }
}

export function loadBestStats(storage?: Storage): HighcardBestStats {
  const stats = readJson(HIGHCARD_BEST_KEY, storage);
  if (isRecord(stats)) {
    const { bestAnte, highestHand, wins, runsPlayed } = stats;
    if (isCount(bestAnte) && isFiniteNumber(highestHand) && highestHand >= 0 &&
        isCount(wins) && isCount(runsPlayed)) {
      return { bestAnte, highestHand, wins, runsPlayed };
    }
  }
  return { bestAnte: 0, highestHand: 0, wins: 0, runsPlayed: 0 };
}

export function recordRunProgress(
  state: RunState,
  options: { won?: boolean; isNewRun?: boolean } = {},
  storage?: Storage,
): HighcardBestStats {
  const previous = loadBestStats(storage);
  if (state.isSeeded) return previous;
  const handScore = state.lastScoreResult?.total;
  const stats = {
    bestAnte: Math.max(previous.bestAnte, state.ante),
    highestHand: isFiniteNumber(handScore) ? Math.max(previous.highestHand, handScore) : previous.highestHand,
    wins: previous.wins + Number(options.won === true),
    runsPlayed: previous.runsPlayed + Number(options.isNewRun === true),
  };
  writeJson(HIGHCARD_BEST_KEY, stats, storage);
  return stats;
}
