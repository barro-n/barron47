import { BOSS_BLINDS, createInitialHandLevels, createStandardDeck, getBlindTarget } from "./content.ts";
import { createSeededRng, pickRandom, shuffle } from "./rng.ts";
import { isCardDebuffedByBoss, scoreHand } from "./scoring.ts";
import { calculateInterest, getRerollCost, getSellValue, rollShopOffers } from "./shop.ts";
import type { ConsumableOffer, ShopOffer } from "./shop.ts";
import type { BossBlindId, Card, HandId, Joker, Rank, ScoringResult } from "./types.ts";

export type RunPhase = "blind_select" | "playing" | "round_eval" | "shop" | "victory" | "game_over";
type BlindKind = Parameters<typeof getBlindTarget>[1];

export type LastScoreResult = ScoringResult;

type RoundPayout = {
  base: number;
  unusedHands: number;
  interest: number;
  heldGold: number;
  total: number;
};

type RunShop = {
  offers: ShopOffer[];
  rerolls: number;
  paidRerolls: number;
};

type CardPiles = {
  hand: Card[];
  drawPile: Card[];
  discardPile: Card[];
};

export type RunState = CardPiles & {
  seed: string | number;
  phase: RunPhase;
  ante: number;
  blind: BlindKind;
  bossBlind: BossBlindId;
  target: number;
  roundScore: number;
  handsRemaining: number;
  discardsRemaining: number;
  lastScoreResult: LastScoreResult | null;
  roundPayout: RoundPayout | null;
  money: number;
  jokers: Joker[];
  consumables: ConsumableOffer[];
  handLevels: Record<HandId, number>;
  handCounts: Partial<Record<HandId, number>>;
  roundHands: HandId[];
  freeRerolls: number;
  shop: RunShop | null;
  endless: boolean;
};

const HAND_SIZE = 8;
const MAX_SELECTION = 5;
const VICTORY_ANTE = 8;

function chooseBoss(seed: RunState["seed"], ante: number): BossBlindId {
  if (ante === VICTORY_ANTE) return "violet_vessel";
  const eligible = Object.values(BOSS_BLINDS).filter((boss) => boss.minAnte <= ante);
  return pickRandom(eligible, createSeededRng(JSON.stringify([seed, ante, "boss"]))).id;
}

function roundSeed(state: RunState, event: string, ...counts: number[]): string {
  return JSON.stringify([state.seed, state.ante, state.blind, event, ...counts]);
}

export function createRun(seed: RunState["seed"] = "HIGHCARD"): RunState {
  return {
    seed,
    phase: "blind_select",
    ante: 1,
    blind: "small",
    bossBlind: chooseBoss(seed, 1),
    target: getBlindTarget(1, "small"),
    roundScore: 0,
    handsRemaining: 0,
    discardsRemaining: 0,
    lastScoreResult: null,
    roundPayout: null,
    money: 4,
    jokers: [],
    consumables: [],
    handLevels: createInitialHandLevels(),
    handCounts: {},
    roundHands: [],
    freeRerolls: 0,
    shop: null,
    endless: false,
    drawPile: createStandardDeck(),
    hand: [],
    discardPile: [],
  };
}

function activeBoss(state: RunState): BossBlindId | null {
  return state.blind === "boss" ? state.bossBlind : null;
}

function refillHand(piles: CardPiles, rng: () => number): CardPiles {
  const missing = HAND_SIZE - piles.hand.length;
  if (missing <= 0) return piles;
  if (piles.drawPile.length < missing && piles.discardPile.length > 0) {
    const drawPile = [...piles.drawPile, ...shuffle(piles.discardPile, rng)];
    return {
      hand: [...piles.hand, ...drawPile.slice(0, missing)],
      drawPile: drawPile.slice(missing),
      discardPile: [],
    };
  }
  return {
    hand: [...piles.hand, ...piles.drawPile.slice(0, missing)],
    drawPile: piles.drawPile.slice(missing),
    discardPile: piles.discardPile,
  };
}

function minimumCards(boss: BossBlindId | null): number {
  return boss === "the_psychic" ? MAX_SELECTION : 1;
}

export function selectBlind(state: RunState): RunState {
  if (state.phase !== "blind_select") return state;
  const boss = activeBoss(state);
  const rng = createSeededRng(roundSeed(state, "deal"));
  const piles = refillHand({
    hand: [],
    drawPile: shuffle(state.drawPile, rng),
    discardPile: [],
  }, rng);
  return {
    ...state,
    ...piles,
    phase: piles.hand.length >= minimumCards(boss) ? "playing" : "game_over",
    handsRemaining: boss === "the_needle" ? 1 : 4,
    discardsRemaining: boss === "the_water" ? 0 : 3,
  };
}

function advanceBlind(state: RunState): RunState {
  const ante = state.blind === "boss" ? state.ante + 1 : state.ante;
  const blind = state.blind === "small" ? "big" : state.blind === "big" ? "boss" : "small";
  const bossBlind = ante === state.ante ? state.bossBlind : chooseBoss(state.seed, ante);
  return {
    ...state,
    phase: "blind_select",
    ante,
    blind,
    bossBlind,
    target: getBlindTarget(ante, blind, BOSS_BLINDS[bossBlind]),
    roundScore: 0,
    handsRemaining: 0,
    discardsRemaining: 0,
    lastScoreResult: null,
    roundPayout: null,
    roundHands: [],
    shop: null,
    drawPile: [...state.drawPile, ...state.hand, ...state.discardPile],
    hand: [],
    discardPile: [],
  };
}

export function skipBlind(state: RunState): RunState {
  if (state.phase !== "blind_select" || state.blind === "boss") return state;
  return advanceBlind({
    ...state,
    money: state.money + (state.blind === "small" ? 5 : 0),
    freeRerolls: state.freeRerolls + (state.blind === "big" ? 1 : 0),
  });
}

function getSelectedCards(hand: Card[], cardIds: readonly string[], maxCards: number): Card[] | null {
  const ids = new Set(cardIds);
  if (ids.size !== cardIds.length || ids.size === 0 || ids.size > maxCards) return null;
  const cards = hand.filter((card) => ids.has(card.id));
  return cards.length === ids.size ? cards : null;
}

export function discardSelected(state: RunState, cardIds: readonly string[]): RunState {
  if (state.phase !== "playing" || state.discardsRemaining <= 0) return state;
  const cards = getSelectedCards(state.hand, cardIds, MAX_SELECTION);
  if (!cards) return state;

  const rng = createSeededRng(roundSeed(state, "discard", state.discardsRemaining));
  return {
    ...state,
    ...refillHand({
      hand: state.hand.filter((card) => !cards.includes(card)),
      drawPile: state.drawPile,
      discardPile: [...state.discardPile, ...cards],
    }, rng),
    discardsRemaining: state.discardsRemaining - 1,
  };
}

function getRoundPayout(state: RunState): RoundPayout {
  const base = state.blind === "small" ? 4 : 5;
  const unusedHands = state.handsRemaining;
  const interest = calculateInterest(state.money);
  const boss = activeBoss(state);
  const heldGold = state.hand.filter(
    (card) => card.enhancement === "gold" && !isCardDebuffedByBoss(card, boss),
  ).length * 3;
  return { base, unusedHands, interest, heldGold, total: base + unusedHands + interest + heldGold };
}

function mostPlayedHand(handCounts: RunState["handCounts"]): string | undefined {
  return Object.entries(handCounts).reduce<[string | undefined, number]>(
    (best, entry) => entry[1] > best[1] ? entry : best,
    [undefined, 0],
  )[0];
}

export function playSelectedHand(state: RunState, cardIds: readonly string[]): RunState {
  if (state.phase !== "playing" || state.handsRemaining <= 0) return state;
  const boss = activeBoss(state);
  const playedCards = getSelectedCards(state.hand, cardIds, MAX_SELECTION);
  if (!playedCards || playedCards.length < minimumCards(boss)) return state;

  // Scoring and held-card effects follow the visible hand order.
  let heldCards = state.hand.filter((card) => !playedCards.includes(card));
  const rng = createSeededRng(roundSeed(state, "play", state.handsRemaining));
  const result = scoreHand({
    playedCards,
    heldCards,
    jokers: state.jokers,
    handLevels: state.handLevels,
    handsRemaining: state.handsRemaining,
    discardsRemaining: state.discardsRemaining,
    bossBlind: boss,
    rng,
  });

  const { handId } = result.hand;
  if (boss === "the_eye" && state.roundHands.includes(handId)) return state;
  if (boss === "the_mouth" && state.roundHands.length > 0 && state.roundHands[0] !== handId) return state;

  const shattered = new Set(result.shatteredCardIds);
  const discardPile = [...state.discardPile, ...playedCards.filter((card) => !shattered.has(card.id))];
  if (boss === "the_hook") {
    const forcedDiscards = shuffle(heldCards, rng).slice(0, 2);
    discardPile.push(...forcedDiscards);
    heldCards = heldCards.filter((card) => !forcedDiscards.includes(card));
  }

  const oxTriggered = boss === "the_ox" && handId === mostPlayedHand(state.handCounts);
  const next: RunState = {
    ...state,
    hand: heldCards,
    discardPile,
    roundScore: state.roundScore + result.total,
    handsRemaining: state.handsRemaining - 1,
    money: (oxTriggered ? 0 : state.money) + result.moneyEarned,
    lastScoreResult: result,
    roundHands: [...state.roundHands, handId],
    handCounts: { ...state.handCounts, [handId]: (state.handCounts[handId] ?? 0) + 1 },
  };
  if (next.roundScore >= next.target) {
    return { ...next, phase: "round_eval", roundPayout: getRoundPayout(next) };
  }
  if (next.handsRemaining === 0) return { ...next, phase: "game_over" };

  const piles = refillHand({ hand: heldCards, drawPile: next.drawPile, discardPile }, rng);
  const phase = piles.hand.length >= minimumCards(boss) ? "playing" : "game_over";
  return { ...next, ...piles, phase };
}

function shopOffers(state: RunState, roll: number): ShopOffer[] {
  return rollShopOffers(roundSeed(state, "shop", roll), {
    playedHands: Object.keys(state.handCounts) as HandId[],
    ownedJokers: state.jokers.map((joker) => joker.id),
    ownedConsumables: state.consumables,
  });
}

function openShop(state: RunState): RunState {
  return {
    ...state,
    phase: "shop",
    shop: { offers: shopOffers(state, 0), rerolls: 0, paidRerolls: 0 },
  };
}

export function nextRound(state: RunState): RunState {
  if (state.phase === "round_eval" && state.roundPayout) {
    const paid = { ...state, money: state.money + state.roundPayout.total };
    if (state.blind === "boss" && state.ante === VICTORY_ANTE) return { ...paid, phase: "victory" };
    return openShop(paid);
  }
  if (state.phase === "victory") return openShop({ ...state, endless: true });
  if (state.phase === "shop") return advanceBlind(state);
  return state;
}

export function buyShopItem(state: RunState, itemId: string): RunState {
  if (state.phase !== "shop" || !state.shop) return state;
  const item = state.shop.offers.find((offer) => offer.id === itemId);
  if (!item || item.cost > state.money) return state;

  const next = {
    ...state,
    money: state.money - item.cost,
    shop: { ...state.shop, offers: state.shop.offers.filter((offer) => offer.id !== itemId) },
  };
  if (item.kind === "joker") {
    if (state.jokers.length >= 5) return state;
    const joker: Joker = {
      id: item.jokerId,
      instanceId: item.id,
      edition: item.edition,
      sellValue: getSellValue(item.cost),
    };
    return { ...next, jokers: [...state.jokers, joker] };
  }
  if (state.consumables.length >= 2) return state;
  return { ...next, consumables: [...state.consumables, item] };
}

export function rerollShop(state: RunState): RunState {
  if (state.phase !== "shop" || !state.shop) return state;

  const free = state.freeRerolls > 0;
  const cost = free ? 0 : getRerollCost(state.shop.paidRerolls);
  if (state.money < cost) return state;

  const rerolls = state.shop.rerolls + 1;
  return {
    ...state,
    money: state.money - cost,
    freeRerolls: state.freeRerolls - Number(free),
    shop: {
      offers: shopOffers(state, rerolls),
      rerolls,
      paidRerolls: state.shop.paidRerolls + Number(!free),
    },
  };
}

function canManageCards({ phase }: RunState): boolean {
  return phase === "playing" || phase === "shop" || phase === "blind_select";
}

export function sellJoker(state: RunState, instanceId: string): RunState {
  if (!canManageCards(state)) return state;
  const joker = state.jokers.find((card) => card.instanceId === instanceId);
  if (!joker) return state;
  return {
    ...state,
    money: state.money + joker.sellValue,
    jokers: state.jokers.filter((card) => card !== joker),
  };
}

export function reorderJokers(state: RunState, fromIdx: number, toIdx: number): RunState {
  if (!canManageCards(state) || fromIdx === toIdx ||
    !Number.isInteger(fromIdx) || !Number.isInteger(toIdx) ||
    fromIdx < 0 || fromIdx >= state.jokers.length || toIdx < 0 || toIdx >= state.jokers.length) return state;

  const jokers = [...state.jokers];
  const [joker] = jokers.splice(fromIdx, 1);
  jokers.splice(toIdx, 0, joker);
  return { ...state, jokers };
}

export function usePlanetCard(state: RunState, handId: HandId): RunState {
  if (!canManageCards(state)) return state;
  const planet = state.consumables.find((card) => card.kind === "planet" && card.handId === handId);
  if (planet?.kind !== "planet" || (planet.secret && !state.handCounts[handId])) return state;
  return {
    ...state,
    handLevels: { ...state.handLevels, [handId]: state.handLevels[handId] + 1 },
    consumables: state.consumables.filter((card) => card !== planet),
  };
}

export function applyTarotCard(state: RunState, itemId: string, cardIds: readonly string[] = []): RunState {
  if (!canManageCards(state)) return state;
  const tarot = state.consumables.find((card) => card.kind === "tarot" && card.id === itemId);
  if (tarot?.kind !== "tarot") return state;
  const { effect } = tarot;
  const consumables = state.consumables.filter((card) => card !== tarot);

  if (effect.kind === "double_money" || effect.kind === "joker_value") {
    if (cardIds.length !== 0) return state;
    const bonus = effect.kind === "double_money"
      ? Math.min(20, state.money)
      : Math.min(50, state.jokers.reduce((sum, joker) => sum + joker.sellValue, 0));
    return { ...state, consumables, money: state.money + bonus };
  }

  if (state.phase !== "playing") return state;
  const selected = getSelectedCards(state.hand, cardIds, effect.kind === "copy" ? 2 : effect.maxCards);
  if (!selected) return state;

  if (effect.kind === "copy") {
    if (selected.length !== 2) return state;
    const [left, right] = selected;
    return {
      ...state,
      consumables,
      hand: state.hand.map((card) => card === left ? { ...right, id: left.id } : card),
    };
  }

  const hand = state.hand.map((card) => {
    if (!selected.includes(card)) return card;
    switch (effect.kind) {
      case "enhance": return { ...card, enhancement: effect.enhancement };
      case "suit": return { ...card, suit: effect.suit };
      case "rank_up": return { ...card, rank: (card.rank === 14 ? 2 : card.rank + 1) as Rank };
    }
  });
  return { ...state, consumables, hand };
}
