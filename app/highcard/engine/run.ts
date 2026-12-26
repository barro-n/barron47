import {
  BOSS_BLINDS,
  createDeckForType,
  createInitialHandLevels,
  getBlindTarget,
  STAKE_DEFS,
} from "./content.ts";
import { applyVoucherDiscount, VOUCHER_DEFS, type VoucherId } from "./packs.ts";
import { createSeededRng, pickRandom, shuffle } from "./rng.ts";
import { isCardDebuffedByBoss, scoreHand } from "./scoring.ts";
import {
  calculateInterest,
  getRerollCost,
  getSellValue,
  PLANET_DEFS,
  rollShopOffers,
  TAROT_DEFS,
} from "./shop.ts";
import type { ConsumableOffer, ShopOffer } from "./shop.ts";
import type { BossBlindId, Card, DeckId, HandId, Joker, Rank, ScoringResult, StakeId } from "./types.ts";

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
  deck: DeckId;
  stake: StakeId;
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
  ownedVouchers: VoucherId[];
  grosMichelExtinct: boolean;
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

function scaledTarget(ante: number, blind: BlindKind, stake: StakeId, boss?: BossBlindId): number {
  const base = getBlindTarget(ante, blind, boss ? BOSS_BLINDS[boss] : undefined);
  const mult = STAKE_DEFS[stake]?.targetMultiplier ?? 1;
  return Math.round(base * mult);
}

export function createRun(
  seed: RunState["seed"] = "HIGHCARD",
  options: { deck?: DeckId; stake?: StakeId } = {},
): RunState {
  const deck: DeckId = options.deck ?? "red";
  const stake: StakeId = options.stake ?? "white";
  return {
    seed,
    deck,
    stake,
    phase: "blind_select",
    ante: 1,
    blind: "small",
    bossBlind: chooseBoss(seed, 1),
    target: scaledTarget(1, "small", stake),
    roundScore: 0,
    handsRemaining: 0,
    discardsRemaining: 0,
    lastScoreResult: null,
    roundPayout: null,
    money: deck === "yellow" ? 14 : 4,
    jokers: [],
    consumables: [],
    ownedVouchers: [],
    grosMichelExtinct: false,
    handLevels: createInitialHandLevels(),
    handCounts: {},
    roundHands: [],
    freeRerolls: 0,
    shop: null,
    endless: false,
    drawPile: createDeckForType(deck),
    hand: [],
    discardPile: [],
  };
}

function activeBoss(state: RunState): BossBlindId | null {
  return state.blind === "boss" ? state.bossBlind : null;
}

export function getMaxJokers(state: RunState): number {
  return 5 + (state.deck === "black" ? 1 : 0);
}

export function getMaxHandSize(state: RunState): number {
  const voucherBonus = state.ownedVouchers?.includes("paint_brush") ? 1 : 0;
  const stakePenalty = state.stake === "gold" ? 1 : 0;
  return Math.max(4, HAND_SIZE + voucherBonus - stakePenalty);
}

export function getMaxConsumables(state: RunState): number {
  return 2 + (state.ownedVouchers?.includes("crystal_ball") ? 1 : 0);
}

export function getBaseHands(state: RunState): number {
  const boss = activeBoss(state);
  if (boss === "the_needle") return 1;
  const voucherBonus = state.ownedVouchers?.includes("grabber") ? 1 : 0;
  const deckBonus = state.deck === "blue" ? 1 : state.deck === "black" ? -1 : 0;
  return Math.max(1, 4 + voucherBonus + deckBonus);
}

export function getBaseDiscards(state: RunState): number {
  const boss = activeBoss(state);
  if (boss === "the_water") return 0;
  const voucherBonus = state.ownedVouchers?.includes("wasteful") ? 1 : 0;
  const deckBonus = state.deck === "red" ? 1 : 0;
  const blueOrHigher = state.stake === "blue" || state.stake === "purple" || state.stake === "orange" || state.stake === "gold";
  const stakePenalty = blueOrHigher ? 1 : 0;
  return Math.max(0, 3 + voucherBonus + deckBonus - stakePenalty);
}

export function getInterestCap(state: RunState): number {
  if (state.deck === "green") return 0;
  return state.ownedVouchers?.includes("seed_money") ? 10 : 5;
}

export function getRerollDiscount(state: RunState): number {
  const voucherDiscount = state.ownedVouchers?.includes("reroll_surplus") ? 2 : 0;
  const orangeOrHigher = state.stake === "orange" || state.stake === "gold";
  return voucherDiscount - (orangeOrHigher ? 1 : 0);
}

function refillHand(piles: CardPiles, rng: () => number, handSize = HAND_SIZE): CardPiles {
  const missing = handSize - piles.hand.length;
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

function minimumCards(): number {
  return 1;
}

export function selectBlind(state: RunState): RunState {
  if (state.phase !== "blind_select") return state;
  const rng = createSeededRng(roundSeed(state, "deal"));
  const piles = refillHand({
    hand: [],
    drawPile: shuffle(state.drawPile, rng),
    discardPile: [],
  }, rng, getMaxHandSize(state));
  return {
    ...state,
    ...piles,
    phase: piles.hand.length >= minimumCards() ? "playing" : "game_over",
    handsRemaining: getBaseHands(state),
    discardsRemaining: getBaseDiscards(state),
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
    target: scaledTarget(ante, blind, state.stake ?? "white", bossBlind),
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

  const boss = activeBoss(state);
  const rng = createSeededRng(roundSeed(state, "discard", state.discardsRemaining));
  const consumables = [...state.consumables];
  const maxConsumables = getMaxConsumables(state);

  // Purple Seal: create a random Tarot card when discarded (if slot available).
  for (const card of cards) {
    if (card.seal !== "purple" || isCardDebuffedByBoss(card, boss)) continue;
    if (consumables.length >= maxConsumables) break;
    const pool = TAROT_DEFS.filter(
      (tarot) => !consumables.some((item) => item.kind === "tarot" && item.tarotId === tarot.tarotId),
    );
    if (pool.length === 0) break;
    const picked = pickRandom(pool, rng);
    consumables.push({
      ...picked,
      effect: { ...picked.effect },
      kind: "tarot",
      id: JSON.stringify(["purple-seal", state.seed, state.ante, state.blind, card.id, state.discardsRemaining]),
    });
  }

  return {
    ...state,
    ...refillHand({
      hand: state.hand.filter((card) => !cards.includes(card)),
      drawPile: state.drawPile,
      discardPile: [...state.discardPile, ...cards],
    }, rng, getMaxHandSize(state)),
    consumables,
    discardsRemaining: state.discardsRemaining - 1,
  };
}

function getRoundPayout(state: RunState): RoundPayout {
  const redOrHigher = Boolean(state.stake && state.stake !== "white");
  const base = state.blind === "small" ? (redOrHigher ? 0 : 4) : 5;
  const unusedHands = state.deck === "green"
    ? state.handsRemaining * 2 + state.discardsRemaining
    : state.handsRemaining;
  const interest = calculateInterest(state.money, getInterestCap(state));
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
  if (!playedCards) return state;

  // Scoring and held-card effects follow the visible hand order.
  let heldCards = state.hand.filter((card) => !playedCards.includes(card));
  const rng = createSeededRng(roundSeed(state, "play", state.handsRemaining));

  // The Psychic allows playing < 5 cards to burn a hand, but scores 0 and skips all effects.
  if (boss === "the_psychic" && playedCards.length < MAX_SELECTION) {
    const discardPile = [...state.discardPile, ...playedCards];
    const notAllowedResult: ScoringResult = {
      hand: {
        handId: "high_card",
        name: "Not Allowed",
        scoringCards: [],
        unscoredCards: playedCards,
      },
      level: state.handLevels.high_card,
      baseChips: 0,
      baseMult: 0,
      chips: 0,
      mult: 0,
      total: 0,
      moneyEarned: 0,
      shatteredCardIds: [],
      notAllowed: true,
      steps: [
        {
          source: "boss",
          kind: "boss_mod",
          sourceId: boss,
          label: "Not Allowed — The Psychic requires 5 cards",
          value: 0,
          chipsAfter: 0,
          multAfter: 0,
          moneyAfter: 0,
        },
      ],
    };
    const nextHands = state.handsRemaining - 1;
    const next: RunState = {
      ...state,
      hand: heldCards,
      discardPile,
      handsRemaining: nextHands,
      lastScoreResult: notAllowedResult,
    };
    if (nextHands === 0) return { ...next, phase: "game_over" };
    const piles = refillHand({ hand: heldCards, drawPile: next.drawPile, discardPile }, rng, getMaxHandSize(state));
    return { ...next, ...piles, phase: piles.hand.length >= 1 ? "playing" : "game_over" };
  }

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
    // Compute payout BEFORE replenishing hands/discards.
    const roundPayout = getRoundPayout(next);

    // Blue Seal: create Planet card for the final played hand for each held Blue Seal card.
    const consumables = [...next.consumables];
    const maxConsumables = getMaxConsumables(next);
    const planetDef = PLANET_DEFS.find((planet) => planet.handId === handId);
    if (planetDef) {
      for (const card of heldCards) {
        if (card.seal !== "blue" || isCardDebuffedByBoss(card, boss)) continue;
        if (consumables.length >= maxConsumables) break;
        if (consumables.some((item) => item.kind === "planet" && item.handId === planetDef.handId)) break;
        consumables.push({
          ...planetDef,
          kind: "planet",
          id: JSON.stringify(["blue-seal", state.seed, state.ante, state.blind, card.id]),
        });
      }
    }

    // Gros Michel 1-in-6 extinction check at end of round.
    let jokers = next.jokers;
    let grosMichelExtinct = next.grosMichelExtinct;
    const michel = jokers.find((j) => j.id === "gros_michel");
    if (michel && rng() < 1 / 6) {
      jokers = jokers.filter((j) => j !== michel);
      grosMichelExtinct = true;
    }

    return {
      ...next,
      phase: "round_eval",
      roundPayout,
      consumables,
      jokers,
      grosMichelExtinct,
      // Replenish hands and discards after clearing the blind for visual clarity.
      handsRemaining: getBaseHands(next),
      discardsRemaining: getBaseDiscards(next),
    };
  }
  if (next.handsRemaining === 0) return { ...next, phase: "game_over" };

  const piles = refillHand({ hand: heldCards, drawPile: next.drawPile, discardPile }, rng, getMaxHandSize(state));
  const phase = piles.hand.length >= minimumCards() ? "playing" : "game_over";
  return { ...next, ...piles, phase };
}

function shopOffers(state: RunState, roll: number): ShopOffer[] {
  const owned = state.ownedVouchers ?? [];
  return rollShopOffers(roundSeed(state, "shop", roll), {
    playedHands: Object.keys(state.handCounts) as HandId[],
    ownedJokers: state.jokers.map((joker) => joker.id),
    ownedConsumables: state.consumables,
    grosMichelExtinct: state.grosMichelExtinct,
    extraSlots: owned.includes("overstock") ? 1 : 0,
  }).map((offer) => ({
    ...offer,
    cost: applyVoucherDiscount(offer.cost, owned),
  }));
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
    if (state.jokers.length >= getMaxJokers(state)) return state;
    const joker: Joker = {
      id: item.jokerId,
      instanceId: item.id,
      edition: item.edition,
      sellValue: getSellValue(item.cost),
    };
    return { ...next, jokers: [...state.jokers, joker] };
  }
  if (state.consumables.length >= getMaxConsumables(state)) return state;
  return { ...next, consumables: [...state.consumables, item] };
}

export function buyVoucher(state: RunState, voucherId: VoucherId): RunState {
  if (state.phase !== "shop" || state.ownedVouchers?.includes(voucherId)) return state;
  const def = VOUCHER_DEFS[voucherId];
  if (!def) return state;
  const cost = applyVoucherDiscount(def.cost, state.ownedVouchers);
  if (cost > state.money) return state;
  return {
    ...state,
    money: state.money - cost,
    ownedVouchers: [...(state.ownedVouchers ?? []), voucherId],
  };
}

export function rerollShop(state: RunState): RunState {
  if (state.phase !== "shop" || !state.shop) return state;

  const free = state.freeRerolls > 0;
  const cost = free ? 0 : getRerollCost(state.shop.paidRerolls, getRerollDiscount(state));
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

export function reorderHand(state: RunState, fromIdx: number, toIdx: number): RunState {
  if (state.phase !== "playing" || fromIdx === toIdx ||
    !Number.isInteger(fromIdx) || !Number.isInteger(toIdx) ||
    fromIdx < 0 || fromIdx >= state.hand.length || toIdx < 0 || toIdx >= state.hand.length) return state;

  const hand = [...state.hand];
  const [card] = hand.splice(fromIdx, 1);
  hand.splice(toIdx, 0, card);
  return { ...state, hand };
}

export function sellConsumable(state: RunState, itemId: string): RunState {
  if (!canManageCards(state)) return state;
  const item = state.consumables.find((card) => card.id === itemId);
  if (!item) return state;
  return {
    ...state,
    money: state.money + getSellValue(item.cost),
    consumables: state.consumables.filter((card) => card !== item),
  };
}

export function buyAndUseShopConsumable(state: RunState, itemId: string): RunState {
  if (state.phase !== "shop" || !state.shop) return state;
  const item = state.shop.offers.find((offer) => offer.id === itemId);
  if (!item || item.kind === "joker" || item.cost > state.money) return state;

  const offers = state.shop.offers.filter((offer) => offer.id !== itemId);
  const moneyAfterBuy = state.money - item.cost;

  if (item.kind === "planet") {
    if (item.secret && !state.handCounts[item.handId]) return state;
    return {
      ...state,
      money: moneyAfterBuy,
      shop: { ...state.shop, offers },
      handLevels: { ...state.handLevels, [item.handId]: state.handLevels[item.handId] + 1 },
    };
  }

  if (item.effect.kind === "double_money" || item.effect.kind === "joker_value") {
    const bonus = item.effect.kind === "double_money"
      ? Math.min(20, moneyAfterBuy)
      : Math.min(50, state.jokers.reduce((sum, joker) => sum + joker.sellValue, 0));
    return {
      ...state,
      money: moneyAfterBuy + bonus,
      shop: { ...state.shop, offers },
    };
  }

  return state;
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
