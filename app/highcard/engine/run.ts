import {
  BOSS_BLINDS,
  createDeckForType,
  createStandardDeck,
  createInitialHandLevels,
  getBlindTarget,
  HAND_TABLE,
  JOKER_DEFS,
  STAKE_DEFS,
} from "./content.ts";
import { getSpectralDef } from "./spectral.ts";
import { TAG_DEFS, rollBlindTag, type TagId } from "./tags.ts";
import { applyVoucherDiscount, getEligibleVouchers, rollShopPacks, type PackOffer, rollAnteVoucher, VOUCHER_DEFS, type VoucherId } from "./packs.ts";
import { createSeededRng, pickRandom, shuffle } from "./rng.ts";
import { evaluateEndOfRound, isCardDebuffedByBoss, scoreHand, type EndOfRoundStep } from "./scoring.ts";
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
  packs?: PackOffer[];
  openedPackIds?: string[];
  extraVouchers?: VoucherId[];
  anteVoucher?: VoucherId | null;
  rerolls: number;
  paidRerolls: number;
  /** When true (e.g., Overstock bought in this shop), buying an offer refills its slot immediately. */
  refillSlots?: boolean;
  /** Seed counter for freshly refilled individual slots. */
  refillCount?: number;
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
  oxHandId?: HandId;
  target: number;
  roundScore: number;
  handsRemaining: number;
  discardsRemaining: number;
  lastScoreResult: LastScoreResult | null;
  roundPayout: RoundPayout | null;
  /** Animated left-to-right held-in-hand end-of-round steps (Gold cards, Blue seals, Mime retriggers). */
  endOfRoundSteps?: EndOfRoundStep[];
  /** Money already paid during the end-of-round held-in-hand sequence (before interest). */
  endOfRoundGoldPaid?: number;
  money: number;
  jokers: Joker[];
  consumables: ConsumableOffer[];
  ownedVouchers: VoucherId[];
  /** Voucher currently on sale for this ante; rotates strictly after defeating a Boss Blind. */
  shopVoucher?: VoucherId | null;
  /** Skip tags rolled for the current ante's Small and Big blinds. */
  smallTag?: TagId;
  bigTag?: TagId;
  pendingTags?: TagId[];
  skippedBlinds?: ("small" | "big")[];
  playedCardIdsThisAnte?: string[];
  totalSkippedBlinds?: number;
  totalHandsPlayed?: number;
  totalUnusedDiscards?: number;
  roundHandSizeBonus?: number;
  spectralHandSizePenalty?: number;
  lastSkipSummary?: string;
  lastTarotSummary?: string;
  lastSpectralSummary?: string;
  /** Last Tarot or Planet card used this run (for The Fool). */
  lastUsedConsumable?: ConsumableOffer | null;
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
  const rng = createSeededRng(JSON.stringify([seed, ante, "boss"]));
  const isFinisherAnte = ante > 0 && ante % 8 === 0;
  if (isFinisherAnte) {
    const finishers = Object.values(BOSS_BLINDS).filter((boss) => boss.finisher);
    return pickRandom(finishers, rng).id;
  }
  const eligible = Object.values(BOSS_BLINDS).filter((boss) => !boss.finisher && boss.minAnte <= ante);
  return pickRandom(eligible, rng).id;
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
  const handCounts: RunState["handCounts"] = {};
  return {
    seed,
    deck,
    stake,
    phase: "blind_select",
    ante: 1,
    blind: "small",
    bossBlind: chooseBoss(seed, 1),
    oxHandId: getOxTarget(handCounts),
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
    shopVoucher: rollAnteVoucher(seed, 1, [])?.id ?? null,
    smallTag: rollBlindTag(seed, 1, "small").id,
    bigTag: rollBlindTag(seed, 1, "big", rollBlindTag(seed, 1, "small").id).id,
    pendingTags: [],
    skippedBlinds: [],
    playedCardIdsThisAnte: [],
    lastUsedConsumable: null,
    grosMichelExtinct: false,
    handLevels: createInitialHandLevels(),
    handCounts,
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
  if (state.blind !== "boss") return null;
  if (state.jokers.some((j) => j.id === "chicot")) return null;
  return state.bossBlind;
}

export function getMaxJokers(state: RunState): number {
  const negativeCount = state.jokers.filter((j) => j.edition === "negative").length;
  const antimatterBonus = state.ownedVouchers?.includes("antimatter") ? 1 : 0;
  return 5 + (state.deck === "black" ? 1 : 0) + antimatterBonus + negativeCount;
}

export function getMaxHandSize(state: RunState): number {
  const owned = state.ownedVouchers ?? [];
  const voucherBonus = (owned.includes("paint_brush") ? 1 : 0) + (owned.includes("palette") ? 1 : 0);
  const stakePenalty = state.stake === "gold" ? 1 : 0;
  return Math.max(4, HAND_SIZE + (state.roundHandSizeBonus ?? 0) + voucherBonus - stakePenalty - (state.spectralHandSizePenalty ?? 0));
}

export function getMaxConsumables(state: RunState): number {
  const negativeCount = state.consumables.filter((c) => c.negative).length;
  return 2 + (state.ownedVouchers?.includes("crystal_ball") ? 1 : 0) + negativeCount;
}

export function getBaseHands(state: RunState): number {
  const boss = activeBoss(state);
  if (boss === "the_needle") return 1;
  const owned = state.ownedVouchers ?? [];
  const voucherBonus = (owned.includes("grabber") ? 1 : 0) + (owned.includes("nacho_tong") ? 1 : 0);
  const deckBonus = state.deck === "blue" ? 1 : state.deck === "black" ? -1 : 0;
  return Math.max(1, 4 + voucherBonus + deckBonus);
}

export function getBaseDiscards(state: RunState): number {
  const boss = activeBoss(state);
  if (boss === "the_water") return 0;
  const owned = state.ownedVouchers ?? [];
  const voucherBonus = (owned.includes("wasteful") ? 1 : 0) + (owned.includes("recyclomancy") ? 1 : 0);
  const deckBonus = state.deck === "red" ? 1 : 0;
  const blueOrHigher = state.stake === "blue" || state.stake === "purple" || state.stake === "orange" || state.stake === "gold";
  const stakePenalty = blueOrHigher ? 1 : 0;
  return Math.max(0, 3 + voucherBonus + deckBonus - stakePenalty);
}

export function getInterestCap(state: RunState): number {
  if (state.deck === "green") return 0;
  const owned = state.ownedVouchers ?? [];
  if (owned.includes("money_tree")) return 20;
  return owned.includes("seed_money") ? 10 : 5;
}

export function getRerollDiscount(state: RunState): number {
  const owned = state.ownedVouchers ?? [];
  const voucherDiscount = (owned.includes("reroll_surplus") ? 2 : 0) + (owned.includes("reroll_glut") ? 2 : 0);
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
  const pending = state.pendingTags ?? [];
  const roundHandSizeBonus = 3 * pending.filter((tag) => tag === "juggle").length;
  state = { ...state, roundHandSizeBonus, pendingTags: pending.filter((tag) => tag !== "juggle") };
  if (activeBoss(state) === "amber_acorn" && state.jokers.length) {
    state.jokers = shuffle(state.jokers, createSeededRng(roundSeed(state, "amber_acorn")))
      .map((joker) => ({ ...joker, faceDown: true }));
  }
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
  const bossDefeated = state.blind === "boss";
  const ante = bossDefeated ? state.ante + 1 : state.ante;
  const blind = state.blind === "small" ? "big" : state.blind === "big" ? "boss" : "small";
  let bossBlind = ante === state.ante ? state.bossBlind : chooseBoss(state.seed, ante);
  let oxHandId = bossDefeated ? getOxTarget(state.handCounts) : state.oxHandId;
  let pendingTags = state.pendingTags ?? [];
  if (blind === "boss" && pendingTags.includes("boss")) {
    const rng = createSeededRng(roundSeed(state, "boss-tag"));
    for (const tag of pendingTags) {
      if (tag !== "boss") continue;
      const pool = Object.values(BOSS_BLINDS).filter((b) => b.id !== bossBlind &&
        Boolean(b.finisher) === (ante % 8 === 0) && b.minAnte <= ante);
      if (pool.length) {
        bossBlind = pickRandom(pool, rng).id;
        oxHandId = getOxTarget(state.handCounts);
      }
    }
    pendingTags = pendingTags.filter((tag) => tag !== "boss");
  }
  const shopVoucher = bossDefeated
    ? (rollAnteVoucher(state.seed, ante, state.ownedVouchers ?? [])?.id ?? null)
    : state.shopVoucher;
  const smallTag = bossDefeated ? rollBlindTag(state.seed, ante, "small").id : state.smallTag;
  const bigTag = bossDefeated ? rollBlindTag(state.seed, ante, "big", smallTag).id : state.bigTag;
  return {
    ...state,
    phase: "blind_select",
    skippedBlinds: bossDefeated ? [] : state.skippedBlinds,
    playedCardIdsThisAnte: bossDefeated ? [] : state.playedCardIdsThisAnte,
    roundHandSizeBonus: 0,
    pendingTags,
    ante,
    blind,
    bossBlind,
    oxHandId,
    shopVoucher,
    smallTag,
    bigTag,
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
  const tag = (state.blind === "small" ? state.smallTag : state.bigTag)
    ?? rollBlindTag(state.seed, state.ante, state.blind, state.blind === "big" ? state.smallTag : undefined).id;
  const totalSkippedBlinds = (state.totalSkippedBlinds ?? 0) + 1;
  const next: RunState = {
    ...state, totalSkippedBlinds, skippedBlinds: [...(state.skippedBlinds ?? []), state.blind],
  };
  const pending = state.pendingTags ?? [];
  const copies = tag === "double" ? 1 : 1 + pending.filter((t) => t === "double").length;
  next.pendingTags = tag === "double" ? [...pending] : pending.filter((t) => t !== "double");
  const rng = createSeededRng(roundSeed(state, "skip-tag"));
  const details: string[] = [];
  for (let i = 0; i < copies; i++) {
    let cash = 0;
    switch (tag) {
      case "handy": cash = Math.max(1, handsPlayed(state)); break;
      case "garbage": cash = state.totalUnusedDiscards ?? 0; break;
      case "speed": cash = 5 * totalSkippedBlinds; break;
      case "economy": cash = Math.min(40, Math.max(0, next.money)); break;
      case "d6": next.freeRerolls++; break;
      case "orbital": {
        const hand = pickRandom(PLANET_DEFS.filter((p) => !p.secret || state.handCounts[p.handId]), rng).handId;
        next.handLevels = { ...next.handLevels, [hand]: next.handLevels[hand] + 3 };
        details.push(hand.replaceAll("_", " ") + " +3");
        break;
      }
      default: next.pendingTags.push(tag);
    }
    next.money += cash;
    if (["handy", "garbage", "speed", "economy"].includes(tag)) details.push("+$" + cash);
  }
  next.lastSkipSummary = [TAG_DEFS[tag].name, details.join(", ") || TAG_DEFS[tag].description].join(" — ");
  return advanceBlind(next);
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
    if (card.seal !== "purple" || isCardDebuffedByBoss(card, boss, state.playedCardIdsThisAnte)) continue;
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

  // Faceless Joker: $5 if 3+ face cards discarded at once.
  const discardedFaces = cards.filter((c) => c.enhancement !== "stone" && c.rank >= 11 && c.rank <= 13).length;
  let discardMoney = 0;
  if (discardedFaces >= 3 && state.jokers.some((j) => j.id === "faceless_joker")) {
    discardMoney += 5;
  }
  // Mail-In Rebate: $5 per discarded Ace.
  const discardedAces = cards.filter((c) => c.enhancement !== "stone" && c.rank === 14).length;
  if (discardedAces > 0 && state.jokers.some((j) => j.id === "mail_in_rebate")) {
    discardMoney += discardedAces * 5;
  }

  // Yorick: gains X1 Mult every 23 cards discarded.
  const jokers = state.jokers.map((j) => {
    if (j.id !== "yorick") return j;
    const totalDiscarded = (j.counter ?? 0) * 23 + cards.length;
    return { ...j, counter: Math.floor(totalDiscarded / 23) };
  });

  return {
    ...state,
    ...refillHand({
      hand: state.hand.filter((card) => !cards.includes(card)),
      drawPile: state.drawPile,
      discardPile: [...state.discardPile, ...cards],
    }, rng, getMaxHandSize(state)),
    money: state.money + discardMoney,
    jokers,
    consumables,
    discardsRemaining: state.discardsRemaining - 1,
  };
}

function getRoundPayout(state: RunState, moneyForInterest = state.money): RoundPayout {
  const redOrHigher = Boolean(state.stake && state.stake !== "white");
  const base = state.blind === "small" ? (redOrHigher ? 0 : 4) : 5;
  const unusedHands = state.deck === "green"
    ? state.handsRemaining * 2 + state.discardsRemaining
    : state.handsRemaining;
  const toTheMoonCount = state.jokers.filter((j) => j.id === "to_the_moon").length;
  const interest = calculateInterest(moneyForInterest, getInterestCap(state)) * (1 + toTheMoonCount);

  // End-of-round economy Jokers
  let jokerBonus = 0;
  const allCards = [...state.hand, ...state.drawPile, ...state.discardPile];
  const nines = allCards.filter((c) => c.enhancement !== "stone" && c.rank === 9).length;
  const leveledHands = Object.values(state.handLevels).filter((lv) => lv > 1).length;
  const usedNoDiscards = state.discardsRemaining === getBaseDiscards(state);

  for (const j of state.jokers) {
    if (j.id === "golden_joker") jokerBonus += 4;
    else if (j.id === "delayed_gratification" && usedNoDiscards) jokerBonus += state.discardsRemaining * 2;
    else if (j.id === "cloud_9") jokerBonus += nines;
    else if (j.id === "rocket") jokerBonus += 1 + (j.counter ?? 0) * 2;
    else if (j.id === "satellite") jokerBonus += leveledHands;
  }

  return { base, unusedHands, interest, heldGold: 0, total: base + unusedHands + interest + jokerBonus };
}

/**
 * Re-evaluate the end-of-round held-in-hand sequence using the player's LIVE
 * Joker order (e.g., if they dragged Blueprint onto Mime while the hand animated).
 */
export function applyEndOfRoundWithJokers(
  preRoundEnd: RunState,
  liveJokers: Joker[],
  handId: HandId,
): RunState {
  if (preRoundEnd.phase !== "round_eval") return preRoundEnd;
  const boss = activeBoss(preRoundEnd);
  const prevGoldPaid = preRoundEnd.endOfRoundGoldPaid ?? 0;
  const baseMoney = preRoundEnd.money - prevGoldPaid;
  const eor = evaluateEndOfRound({ heldCards: preRoundEnd.hand, jokers: liveJokers, bossBlind: boss, playedCardIdsThisAnte: preRoundEnd.playedCardIdsThisAnte });
  const moneyAfterGold = baseMoney + eor.moneyEarned;

  // Rebuild consumables for Blue Seal triggers (strip previously generated blue-seal planets from this round).
  const prefix = JSON.stringify(["blue-seal", preRoundEnd.seed, preRoundEnd.ante, preRoundEnd.blind]).slice(0, -1);
  const consumables = preRoundEnd.consumables.filter((item) => !item.id.startsWith(prefix));
  const maxConsumables = getMaxConsumables({ ...preRoundEnd, jokers: liveJokers });
  const planetDef = PLANET_DEFS.find((planet) => planet.handId === handId);
  if (planetDef) {
    eor.blueSealTriggers.forEach((trigger, idx) => {
      if (consumables.length >= maxConsumables) return;
      consumables.push({
        ...planetDef,
        kind: "planet",
        id: JSON.stringify(["blue-seal", preRoundEnd.seed, preRoundEnd.ante, preRoundEnd.blind, trigger.cardId, idx]),
      });
    });
  }

  // Recompute interest AFTER gold card money is in the player's bank.
  const redOrHigher = Boolean(preRoundEnd.stake && preRoundEnd.stake !== "white");
  const base = preRoundEnd.blind === "small" ? (redOrHigher ? 0 : 4) : 5;
  const unusedHands = preRoundEnd.roundPayout?.unusedHands ?? 0;
  const interest = calculateInterest(moneyAfterGold, getInterestCap({ ...preRoundEnd, jokers: liveJokers }));
  const roundPayout: RoundPayout = {
    base,
    unusedHands,
    interest,
    heldGold: 0,
    total: base + unusedHands + interest,
  };

  return {
    ...preRoundEnd,
    jokers: revealJokers(liveJokers),
    money: moneyAfterGold,
    consumables,
    roundPayout,
    endOfRoundSteps: eor.steps,
    endOfRoundGoldPaid: eor.moneyEarned,
  };
}

function handsPlayed(state: RunState): number {
  return state.totalHandsPlayed ?? Object.values(state.handCounts).reduce((sum, count) => sum + count, 0);
}

function revealJokers(jokers: Joker[]): Joker[] {
  return jokers.map((joker) => joker.faceDown ? { ...joker, faceDown: false } : joker);
}

export function getOxPenalizedHands(handCounts: RunState["handCounts"]): HandId[] {
  const max = Math.max(0, ...Object.values(handCounts));
  return max > 0 ? (Object.keys(handCounts) as HandId[]).filter((id) => handCounts[id] === max) : [];
}

function getOxTarget(handCounts: RunState["handCounts"]): HandId {
  return getOxPenalizedHands(handCounts)[0] ?? "high_card";
}

export function getBossDescription(bossBlind: BossBlindId, oxHandId?: HandId): string {
  if (bossBlind === "the_ox") return `Playing ${HAND_TABLE[oxHandId ?? "high_card"].name} sets money to $0.`;
  return BOSS_BLINDS[bossBlind].description;
}

export function playSelectedHand(state: RunState, cardIds: readonly string[]): RunState {
  if (state.phase !== "playing" || state.handsRemaining <= 0) return state;
  const boss = activeBoss(state);
  const playedCards = getSelectedCards(state.hand, cardIds, MAX_SELECTION);
  if (!playedCards) return state;

  const playedCardIdsThisAnte = [...(state.playedCardIdsThisAnte ?? []), ...playedCards.map((card) => card.id)];
  const totalHandsPlayed = handsPlayed(state) + 1;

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
      playedCardIdsThisAnte, totalHandsPlayed,
    };
    if (nextHands === 0) return { ...next, jokers: revealJokers(next.jokers), phase: "game_over" };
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
    playedCardIdsThisAnte: state.playedCardIdsThisAnte,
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

  const oxTarget = state.oxHandId ?? getOxTarget(state.handCounts);
  const oxTriggered = boss === "the_ox" && handId === oxTarget;
  const next: RunState = {
    ...state,
    hand: heldCards,
    discardPile,
    roundScore: state.roundScore + result.total,
    playedCardIdsThisAnte, totalHandsPlayed,
    handLevels: boss === "the_arm" ? { ...state.handLevels, [handId]: result.level } : state.handLevels,
    handsRemaining: state.handsRemaining - 1,
    money: (oxTriggered ? 0 : state.money) + result.moneyEarned,
    lastScoreResult: result,
    roundHands: [...state.roundHands, handId],
    handCounts: { ...state.handCounts, [handId]: (state.handCounts[handId] ?? 0) + 1 },
  };
  if (next.roundScore >= next.target) {
    // End-of-round held-in-hand pass (Gold cards, Blue seals, Mime + Red Seal retriggers).
    // Gold card money is paid immediately BEFORE interest is calculated.
    const eor = evaluateEndOfRound({ heldCards, jokers: next.jokers, bossBlind: boss, playedCardIdsThisAnte });
    const investments = state.blind === "boss" ? (state.pendingTags ?? []).filter((t) => t === "investment").length : 0;
    const moneyAfterGold = next.money + eor.moneyEarned + 25 * investments;

    // Compute payout BEFORE replenishing hands/discards, using moneyAfterGold for interest!
    const roundPayout = getRoundPayout(next, moneyAfterGold);

    // Blue Seal: create Planet card for the final played hand (retriggers apply if slots available).
    const consumables = [...next.consumables];
    const maxConsumables = getMaxConsumables(next);
    const planetDef = PLANET_DEFS.find((planet) => planet.handId === handId);
    if (planetDef) {
      eor.blueSealTriggers.forEach((trigger, idx) => {
        if (consumables.length >= maxConsumables) return;
        consumables.push({
          ...planetDef,
          kind: "planet",
          id: JSON.stringify(["blue-seal", state.seed, state.ante, state.blind, trigger.cardId, idx]),
        });
      });
    }

    // Gros Michel 1-in-6 extinction check + Egg/Rocket end-of-round scaling.
    let jokers = next.jokers.map((j) => {
      if (j.id === "egg") return { ...j, sellValue: j.sellValue + 3 };
      if (j.id === "rocket" && state.blind === "boss") return { ...j, counter: (j.counter ?? 0) + 1 };
      return j;
    });
    let grosMichelExtinct = next.grosMichelExtinct;
    const michel = jokers.find((j) => j.id === "gros_michel");
    if (michel && rng() < 1 / 6) {
      jokers = jokers.filter((j) => j !== michel);
      grosMichelExtinct = true;
    }

    return {
      ...next,
      phase: "round_eval",
      totalUnusedDiscards: (state.totalUnusedDiscards ?? 0) + state.discardsRemaining,
      pendingTags: investments ? state.pendingTags?.filter((t) => t !== "investment") : state.pendingTags,
      money: moneyAfterGold,
      roundPayout,
      endOfRoundSteps: eor.steps,
      endOfRoundGoldPaid: eor.moneyEarned,
      consumables,
      jokers: revealJokers(jokers),
      grosMichelExtinct,
      // Replenish hands and discards after clearing the blind for visual clarity.
      handsRemaining: getBaseHands(next),
      discardsRemaining: getBaseDiscards(next),
    };
  }
  if (next.handsRemaining === 0) return { ...next, jokers: revealJokers(next.jokers), phase: "game_over" };

  const piles = refillHand({ hand: heldCards, drawPile: next.drawPile, discardPile }, rng, getMaxHandSize(state));
  const phase = piles.hand.length >= minimumCards() ? "playing" : "game_over";
  return { ...next, ...piles, phase };
}

function shopOffers(state: RunState, roll: number): ShopOffer[] {
  const owned = state.ownedVouchers ?? [];
  const extraSlots = (owned.includes("overstock") ? 1 : 0) + (owned.includes("overstock_plus") ? 1 : 0);
  return rollShopOffers(roundSeed(state, "shop", roll), {
    playedHands: Object.keys(state.handCounts) as HandId[],
    ownedJokers: state.jokers.map((joker) => joker.id),
    ownedConsumables: state.consumables,
    grosMichelExtinct: state.grosMichelExtinct,
    magicTrick: owned.includes("magic_trick"),
    illusion: owned.includes("illusion"),
    extraSlots,
  }).map((offer) => ({
    ...offer,
    cost: applyVoucherDiscount(offer.cost, owned),
  }));
}

function singleFreshOffer(state: RunState, existingOffers: readonly ShopOffer[], salt: number): ShopOffer | null {
  const owned = state.ownedVouchers ?? [];
  const ownedJokerIds = [
    ...state.jokers.map((joker) => joker.id),
    ...existingOffers.filter((o): o is Extract<ShopOffer, { kind: "joker" }> => o.kind === "joker").map((o) => o.jokerId),
  ];
  const ownedConsumables: ConsumableOffer[] = [
    ...state.consumables,
    ...existingOffers.filter((o): o is ConsumableOffer => o.kind !== "joker" && o.kind !== "card"),
  ];
  const rolled = rollShopOffers(roundSeed(state, "shop-refill", salt), {
    playedHands: Object.keys(state.handCounts) as HandId[],
    ownedJokers: ownedJokerIds,
    ownedConsumables,
    grosMichelExtinct: state.grosMichelExtinct,
    magicTrick: owned.includes("magic_trick"),
    illusion: owned.includes("illusion"),
    extraSlots: 0,
  });
  const offer = rolled[0];
  if (!offer) return null;
  return {
    ...offer,
    id: JSON.stringify([roundSeed(state, "shop-refill"), salt, offer.id]),
    cost: applyVoucherDiscount(offer.cost, owned),
  };
}

function applyEditionTags(state: RunState): RunState {
  if (!state.shop || !state.pendingTags?.length) return state;
  const offers = [...state.shop.offers];
  const pendingTags = state.pendingTags.filter((tag) => {
    if (tag !== "foil" && tag !== "negative" && tag !== "polychrome" && tag !== "holographic") return true;
    const idx = offers.findIndex((o) => o.kind === "joker" && o.edition === "base");
    const offer = offers[idx];
    if (offer?.kind !== "joker") return true;
    offers[idx] = { ...offer, edition: tag, cost: 0 };
    return false;
  });
  return { ...state, pendingTags, shop: { ...state.shop, offers } };
}

const TAG_PACKS: Partial<Record<TagId, Pick<PackOffer, "kind" | "name" | "choiceCount">>> = {
  charm: { kind: "arcana", name: "Mega Arcana Pack", choiceCount: 5 },
  meteor: { kind: "celestial", name: "Mega Celestial Pack", choiceCount: 5 },
  standard: { kind: "standard", name: "Mega Standard Pack", choiceCount: 5 },
  buffoon: { kind: "buffoon", name: "Mega Buffoon Pack", choiceCount: 4 },
  ethereal: { kind: "spectral", name: "Spectral Pack", choiceCount: 2 },
};

function openShop(state: RunState): RunState {
  const shopVoucher = state.shopVoucher === undefined
    ? (rollAnteVoucher(state.seed, state.ante, state.ownedVouchers ?? [])?.id ?? null)
    : state.shopVoucher;
  const chaosFree = state.jokers.filter((j) => j.id === "chaos_the_clown").length;
  const owned = state.ownedVouchers ?? [];
  const offers = shopOffers(state, 0);
  const packSeed = [state.seed, state.ante, state.blind, "packs"].join("-");
  const packs = rollShopPacks(packSeed).map((p) => ({ ...p, cost: applyVoucherDiscount(p.cost, owned) }));
  const extraVouchers: VoucherId[] = [];
  const jokers = [...state.jokers];
  const pendingTags: TagId[] = [];
  const rng = createSeededRng(roundSeed(state, "shop-tags"));
  for (const [i, tag] of (state.pendingTags ?? []).entries()) {
    const id = roundSeed(state, "shop-tag", i);
    const pack = TAG_PACKS[tag];
    if (tag === "voucher") {
      const pool = getEligibleVouchers(owned).filter((v) => v.id !== shopVoucher && !extraVouchers.includes(v.id));
      if (pool.length) extraVouchers.push(pickRandom(pool, rng).id);
    } else if (tag === "rare" || tag === "uncommon" || tag === "top_up") {
      const count = tag === "top_up" ? Math.min(2, getMaxJokers(state) - jokers.length) : 1;
      for (let j = 0; j < count; j++) {
        const pool = Object.values(JOKER_DEFS).filter((def) =>
          def.rarity === (tag === "top_up" ? "common" : tag) &&
          !jokers.some((joker) => joker.id === def.id) &&
          !offers.some((o) => o.kind === "joker" && o.jokerId === def.id) &&
          (def.id !== "cavendish" || state.grosMichelExtinct) &&
          (def.id !== "gros_michel" || !state.grosMichelExtinct));
        if (!pool.length) break;
        const def = pickRandom(pool, rng);
        if (tag === "top_up") {
          jokers.push({ id: def.id, instanceId: id + "-" + j, edition: "base", sellValue: getSellValue(def.cost) });
        } else {
          offers.push({ id, kind: "joker", jokerId: def.id, name: def.name, rarity: tag, edition: "base", cost: 0 });
        }
      }
    } else if (pack) {
      packs.push({ ...pack, id, cost: 0, description: TAG_DEFS[tag].description });
    } else if (tag !== "coupon") {
      pendingTags.push(tag);
    }
  }
  const coupon = state.pendingTags?.includes("coupon");
  const firstVoucher = shopVoucher ?? extraVouchers.shift() ?? null;
  return applyEditionTags({
    ...state,
    phase: "shop",
    jokers,
    pendingTags,
    shopVoucher: firstVoucher,
    freeRerolls: state.freeRerolls + chaosFree,
    shop: {
      offers: coupon ? offers.map((offer) => ({ ...offer, cost: 0 })) : offers,
      packs: coupon ? packs.map((pack) => ({ ...pack, cost: 0 })) : packs,
      extraVouchers, anteVoucher: shopVoucher, rerolls: 0, paidRerolls: 0, refillSlots: false, refillCount: 0,
    },
  });
}

export function nextRound(state: RunState): RunState {
  if (state.phase === "round_eval" && state.roundPayout) {
    const paid = { ...state, money: state.money + state.roundPayout.total };
    if (state.blind === "boss" && state.ante === VICTORY_ANTE) return { ...paid, phase: "victory" };
    return openShop(paid);
  }
  if (state.phase === "victory") return openShop({ ...state, endless: true });
  if (state.phase === "shop") {
    let nextState = state;
    // Perkeo: create a Negative copy of 1 random consumable when leaving shop.
    if (state.jokers.some((j) => j.id === "perkeo") && state.consumables.length > 0) {
      const rng = createSeededRng(roundSeed(state, "perkeo", state.shop?.rerolls ?? 0));
      const picked = pickRandom(state.consumables, rng);
      const copy: ConsumableOffer = {
        ...picked,
        id: JSON.stringify(["perkeo", state.seed, state.ante, state.blind, state.consumables.length]),
        negative: true,
      };
      nextState = { ...state, consumables: [...state.consumables, copy] };
    }
    const anteVoucher = state.shop?.anteVoucher;
    const shopVoucher = anteVoucher === undefined ? nextState.shopVoucher
      : anteVoucher && !state.ownedVouchers.includes(anteVoucher) ? anteVoucher : null;
    return advanceBlind({ ...nextState, freeRerolls: 0, shopVoucher });
  }
  return state;
}

export function markPackOpened(state: RunState, packId: string, cost: number): RunState {
  const shop = state.shop;
  if (state.phase !== "shop" || !shop || !Number.isSafeInteger(cost) || cost < 0 || cost > state.money) return state;
  if (shop.openedPackIds?.includes(packId)) return state;
  if (shop.packs && !shop.packs.some((pack) => pack.id === packId && pack.cost === cost)) return state;
  return {
    ...state,
    money: state.money - cost,
    shop: { ...shop, openedPackIds: [...(shop.openedPackIds ?? []), packId] },
  };
}

export function buyShopItem(state: RunState, itemId: string): RunState {
  if (state.phase !== "shop" || !state.shop) return state;
  const itemIdx = state.shop.offers.findIndex((offer) => offer.id === itemId);
  if (itemIdx < 0) return state;
  const item = state.shop.offers[itemIdx];
  if (!item || item.cost > state.money) return state;

  let nextOffers = state.shop.offers.filter((offer) => offer.id !== itemId);
  let nextRefillCount = state.shop.refillCount ?? 0;

  let inventory: Partial<Pick<RunState, "drawPile" | "consumables" | "jokers" | "freeRerolls">>;
  if (item.kind === "card") {
    inventory = { drawPile: [...state.drawPile, item.card] };
  } else if (item.kind === "joker") {
    if (item.edition !== "negative" && state.jokers.length >= getMaxJokers(state)) return state;
    const joker: Joker = {
      id: item.jokerId,
      instanceId: item.id,
      edition: item.edition,
      sellValue: getSellValue(item.cost),
    };
    inventory = {
      jokers: [...state.jokers, joker],
      freeRerolls: state.freeRerolls + Number(joker.id === "chaos_the_clown"),
    };
  } else {
    if (state.consumables.length >= getMaxConsumables(state)) return state;
    inventory = { consumables: [...state.consumables, item] };
  }
  const nextState: RunState = {
    ...state,
    ...inventory,
    money: state.money - item.cost,
    shop: { ...state.shop, offers: nextOffers, refillCount: nextRefillCount },
  };
  if (state.shop.refillSlots) {
    nextRefillCount += 1;
    const replacement = singleFreshOffer(nextState, nextOffers, nextRefillCount);
    if (replacement) {
      nextOffers = [...nextOffers];
      nextOffers.splice(itemIdx, 0, replacement);
      nextState.shop = { ...nextState.shop!, offers: nextOffers, refillCount: nextRefillCount };
    }
  }
  return applyEditionTags(nextState);
}

export function buyVoucher(state: RunState, voucherId: VoucherId): RunState {
  if (state.phase !== "shop" || state.ownedVouchers?.includes(voucherId)) return state;
  const def = VOUCHER_DEFS[voucherId];
  if (!def) return state;
  const cost = applyVoucherDiscount(def.cost, state.ownedVouchers);
  if (cost > state.money) return state;

  const ownedVouchers = [...(state.ownedVouchers ?? []), voucherId];
  const next: RunState = {
    ...state,
    money: state.money - cost,
    ownedVouchers,
    shopVoucher: state.shopVoucher === voucherId ? state.shop?.extraVouchers?.[0] ?? null : state.shopVoucher,
    shop: state.shop ? { ...state.shop, extraVouchers: (state.shop.extraVouchers ?? []).filter((id) =>
      id !== voucherId && !(state.shopVoucher === voucherId && id === state.shop?.extraVouchers?.[0])) } : null,
  };

  // Overstock / Overstock Plus immediately adds +1 card to THIS shop and refills purchased slots until leaving.
  if ((voucherId === "overstock" || voucherId === "overstock_plus") && state.shop) {
    const nextRefillCount = (state.shop.refillCount ?? 0) + 1;
    const extra = singleFreshOffer(next, state.shop.offers, nextRefillCount);
    next.shop = {
      ...next.shop!,
      offers: extra ? [...state.shop.offers, extra] : state.shop.offers,
      refillSlots: true,
      refillCount: nextRefillCount,
    };
  }

  return next;
}

export function rerollShop(state: RunState): RunState {
  if (state.phase !== "shop" || !state.shop) return state;

  const free = state.freeRerolls > 0;
  const cost = free ? 0 : getRerollCost(state.shop.paidRerolls, getRerollDiscount(state));
  if (state.money < cost) return state;

  const rerolls = state.shop.rerolls + 1;
  return applyEditionTags({
    ...state,
    money: state.money - cost,
    freeRerolls: state.freeRerolls - Number(free),
    shop: {
      ...state.shop,
      offers: shopOffers(state, rerolls),
      rerolls,
      paidRerolls: state.shop.paidRerolls + Number(!free),
    },
  });
}

function canManageCards({ phase }: RunState): boolean {
  return phase === "playing" || phase === "shop" || phase === "blind_select" || phase === "round_eval";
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
  const itemIdx = state.shop.offers.findIndex((offer) => offer.id === itemId);
  if (itemIdx < 0) return state;
  const item = state.shop.offers[itemIdx];
  if (!item || item.kind === "joker" || item.cost > state.money) return state;

  const offers = state.shop.offers.filter((offer) => offer.id !== itemId);
  const moneyAfterBuy = state.money - item.cost;

  const withOptionalRefill = (nextState: RunState): RunState => {
    if (!state.shop?.refillSlots || !nextState.shop) return nextState;
    const nextRefillCount = (nextState.shop.refillCount ?? 0) + 1;
    const replacement = singleFreshOffer(nextState, offers, nextRefillCount);
    if (!replacement) return nextState;
    const refilled = [...offers];
    refilled.splice(itemIdx, 0, replacement);
    return {
      ...nextState,
      shop: { ...nextState.shop, offers: refilled, refillCount: nextRefillCount },
    };
  };

  if (item.kind === "planet") {
    if (item.secret && !state.handCounts[item.handId]) return state;
    return withOptionalRefill({
      ...state,
      money: moneyAfterBuy,
      shop: { ...state.shop, offers },
      lastUsedConsumable: item,
      handLevels: { ...state.handLevels, [item.handId]: state.handLevels[item.handId] + 1 },
    });
  }

  if (item.kind === "tarot") {
    const purchased = { ...state, money: moneyAfterBuy, shop: { ...state.shop, offers } };
    const used = applyTarotCard(purchased, item);
    return used === purchased ? state : withOptionalRefill(used);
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
    lastUsedConsumable: planet,
  };
}

/** Pass an inventory ID to consume a held Tarot, or an offer to use a pack or shop choice directly. */
export function applyTarotCard(
  state: RunState,
  itemId: string | Extract<ConsumableOffer, { kind: "tarot" }>,
  cardIds: readonly string[] = [],
): RunState {
  if (!canManageCards(state)) return state;
  const tarot = typeof itemId === "string" ? state.consumables.find((card) => card.kind === "tarot" && card.id === itemId) : itemId;
  if (tarot?.kind !== "tarot") return state;
  const { effect } = tarot;
  const consumables = typeof itemId === "string" ? state.consumables.filter((card) => card !== tarot) : state.consumables;
  const lastUsedConsumable = tarot.tarotId === "fool" ? state.lastUsedConsumable : tarot;
  const rng = createSeededRng(roundSeed(state, "tarot-" + tarot.id, state.consumables.length, cardIds.length));

  if (effect.kind === "double_money" || effect.kind === "joker_value") {
    if (cardIds.length !== 0) return state;
    const bonus = effect.kind === "double_money"
      ? Math.min(20, state.money)
      : Math.min(50, state.jokers.reduce((sum, joker) => sum + joker.sellValue, 0));
    return { ...state, consumables, money: state.money + bonus, lastUsedConsumable, lastTarotSummary: `+$${bonus}` };
  }

  if (effect.kind === "last_consumable") {
    const prev = state.lastUsedConsumable;
    if (!prev || prev.kind === "spectral") return state;
    if (prev.kind === "tarot" && prev.tarotId === "fool") return state;
    const maxC = getMaxConsumables({ ...state, consumables });
    if (consumables.length >= maxC) return state;
    const copy: ConsumableOffer = {
      ...prev,
      id: JSON.stringify(["fool-copy", state.seed, state.ante, state.blind, consumables.length]),
      negative: false,
    };
    return { ...state, consumables: [...consumables, copy], lastUsedConsumable, lastTarotSummary: `Created copy of ${prev.name}` };
  }

  if (effect.kind === "spawn_planets" || effect.kind === "spawn_tarots") {
    const nextConsumables = [...consumables];
    const maxC = getMaxConsumables({ ...state, consumables: nextConsumables });
    for (let i = 0; i < effect.count && nextConsumables.length < maxC; i++) {
      if (effect.kind === "spawn_planets") {
        const pool = PLANET_DEFS.filter((p) => (!p.secret || state.handCounts[p.handId]) && !nextConsumables.some((c) => c.kind === "planet" && c.handId === p.handId));
        if (!pool.length) break;
        const picked = pickRandom(pool, rng);
        nextConsumables.push({
          ...picked,
          kind: "planet",
          id: JSON.stringify(["priestess", tarot.id, state.seed, state.ante, state.blind, i, nextConsumables.length]),
        });
      } else {
        const pool = TAROT_DEFS.filter((t) => t.tarotId !== tarot.tarotId && !nextConsumables.some((c) => c.kind === "tarot" && c.tarotId === t.tarotId));
        if (!pool.length) break;
        const picked = pickRandom(pool, rng);
        nextConsumables.push({
          ...picked,
          effect: { ...picked.effect },
          kind: "tarot",
          id: JSON.stringify(["emperor", tarot.id, state.seed, state.ante, state.blind, i, nextConsumables.length]),
        });
      }
    }
    const created = nextConsumables.slice(consumables.length);
    return { ...state, consumables: nextConsumables, lastUsedConsumable, lastTarotSummary: created.length ? created.map((c) => c.name).join(", ") : nextConsumables.length >= maxC ? "Consumable slots full" : "No eligible consumables" };
  }

  if (effect.kind === "wheel_edition") {
    const eligible = state.jokers.filter((j) => j.edition === "base");
    if (eligible.length === 0) return state;
    if (rng() < 0.25) {
      const target = pickRandom(eligible, rng);
      const edRoll = rng();
      const edition = edRoll < 0.15 ? "polychrome" : edRoll < 0.5 ? "holographic" : "foil";
      return {
        ...state,
        consumables,
        lastUsedConsumable,
        lastTarotSummary: JOKER_DEFS[target.id].name + " gained " + edition,
        jokers: state.jokers.map((j) => j.instanceId === target.instanceId ? { ...j, edition } : j),
      };
    }
    return { ...state, consumables, lastUsedConsumable, lastTarotSummary: "No edition applied" };
  }

  if (effect.kind === "spawn_joker") {
    if (state.jokers.length >= getMaxJokers(state)) return state;
    const ownedIds = new Set(state.jokers.map((j) => j.id));
    const pool = Object.values(JOKER_DEFS).filter(
      (j) =>
        j.rarity !== "legendary" &&
        !ownedIds.has(j.id) &&
        (j.id !== "cavendish" || state.grosMichelExtinct) &&
        (j.id !== "gros_michel" || !state.grosMichelExtinct),
    );
    if (pool.length === 0) return state;
    const picked = pickRandom(pool, rng);
    const joker: Joker = {
      instanceId: JSON.stringify(["judgement", state.seed, state.ante, state.blind, state.jokers.length]),
      id: picked.id,
      edition: "base",
      sellValue: getSellValue(picked.cost),
    };
    return { ...state, consumables, lastUsedConsumable, lastTarotSummary: `Created ${picked.name}`, jokers: [...state.jokers, joker] };
  }

  if (state.phase !== "playing") return state;
  const maxPick = effect.kind === "copy" ? 2 : effect.maxCards;
  const selected = getSelectedCards(state.hand, cardIds, maxPick);
  if (!selected) return state;

  const count = `${selected.length} card${selected.length === 1 ? "" : "s"}`;
  if (effect.kind === "destroy") {
    const destroyedIds = new Set(selected.map((c) => c.id));
    const destroyedFaces = selected.filter((c) => c.enhancement !== "stone" && c.rank >= 11 && c.rank <= 13).length;
    const jokers = destroyedFaces > 0
      ? state.jokers.map((j) => j.id === "canio" ? { ...j, counter: (j.counter ?? 0) + destroyedFaces } : j)
      : state.jokers;
    return {
      ...state,
      consumables,
      lastUsedConsumable,
      lastTarotSummary: `Destroyed ${count}`,
      jokers,
      hand: state.hand.filter((card) => !destroyedIds.has(card.id)),
    };
  }

  if (effect.kind === "copy") {
    if (selected.length !== 2) return state;
    const [left, right] = selected;
    return {
      ...state,
      consumables,
      lastUsedConsumable,
      lastTarotSummary: "Copied card onto left target",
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
  const lastTarotSummary = effect.kind === "enhance" ? `Enhanced ${count} → ${effect.enhancement}`
    : effect.kind === "suit" ? `Changed ${count} → ${effect.suit}`
    : `Raised rank on ${count}`;
  return { ...state, consumables, lastUsedConsumable, hand, lastTarotSummary };
}

function rankLabel(rank: Rank): string {
  return ["J", "Q", "K", "A"][rank - 11] ?? String(rank);
}

function cardLabel(card: Card): string {
  const suits = { spades: "♠", clubs: "♣", hearts: "♥", diamonds: "♦" };
  return rankLabel(card.rank) + suits[card.suit];
}

/**
 * Apply a Spectral card (from inventory or pack). Handles The Soul (Legendary Joker),
 * Seals (Talisman/Deja Vu/Trance/Medium), Aura, Ectoplasm, Wraith, Immolate, Cryptid, etc.
 */
export function applySpectralEffect(
  state: RunState,
  spectralId: string,
  targetCardIds: readonly string[] = [],
  consumeItemId?: string,
): RunState {
  const def = getSpectralDef(spectralId);
  if (!def) return state;
  const consumables = consumeItemId
    ? state.consumables.filter((c) => c.id !== consumeItemId)
    : state.consumables;
  const rng = createSeededRng(JSON.stringify([state.seed, state.ante, state.blind, "spectral", spectralId, state.jokers.length, state.hand.length]));
  const { effect } = def;

  switch (effect.kind) {
    case "legendary_joker": {
      if (state.jokers.length >= getMaxJokers(state)) return state;
      const owned = new Set(state.jokers.map((j) => j.id));
      const legendaries = Object.values(JOKER_DEFS).filter((j) => j.rarity === "legendary" && !owned.has(j.id));
      const pool = legendaries.length > 0 ? legendaries : Object.values(JOKER_DEFS).filter((j) => j.rarity === "legendary");
      if (pool.length === 0) return state;
      const picked = pickRandom(pool, rng);
      const joker: Joker = {
        instanceId: JSON.stringify(["soul", state.seed, state.ante, state.blind, state.jokers.length]),
        id: picked.id,
        edition: "base",
        sellValue: 10,
      };
      return { ...state, consumables, lastSpectralSummary: `Created ${picked.name}`, jokers: [...state.jokers, joker] };
    }
    case "seal":
    case "edition": {
      const target = [...state.hand, ...state.drawPile, ...state.discardPile].find((c) => c.id === targetCardIds[0]);
      if (!target) return state;
      let patch: Partial<Card>;
      let modifier: string;
      if (effect.kind === "seal") {
        patch = { seal: effect.seal };
        modifier = effect.seal[0].toUpperCase() + effect.seal.slice(1) + " Seal";
      } else {
        const roll = rng();
        const edition = roll < 0.15 ? "polychrome" : roll < 0.5 ? "holographic" : "foil";
        patch = { edition };
        modifier = edition[0].toUpperCase() + edition.slice(1);
      }
      const apply = (card: Card) => card === target ? { ...card, ...patch } : card;
      return {
        ...state,
        consumables,
        lastSpectralSummary: `Added ${modifier} to ${cardLabel(target)}`,
        hand: state.hand.map(apply),
        drawPile: state.drawPile.map(apply),
        discardPile: state.discardPile.map(apply),
      };
    }
    case "rare_joker_zero_money": {
      if (state.jokers.length >= getMaxJokers(state)) return state;
      const owned = new Set(state.jokers.map((j) => j.id));
      const pool = Object.values(JOKER_DEFS).filter((j) => j.rarity === "rare" && !owned.has(j.id));
      if (pool.length === 0) return state;
      const picked = pickRandom(pool, rng);
      const joker: Joker = {
        instanceId: JSON.stringify(["wraith", state.seed, state.ante, state.blind, state.jokers.length]),
        id: picked.id,
        edition: "base",
        sellValue: getSellValue(picked.cost),
      };
      return { ...state, consumables, money: 0, lastSpectralSummary: `Created ${picked.name}, set money to $0`, jokers: [...state.jokers, joker] };
    }
    case "negative_joker_minus_hand": {
      const eligible = state.jokers.filter((j) => j.edition === "base");
      if (eligible.length === 0) return state;
      const target = pickRandom(eligible, rng);
      return {
        ...state,
        consumables,
        spectralHandSizePenalty: (state.spectralHandSizePenalty ?? 0) + 1,
        lastSpectralSummary: `Added Negative to ${JOKER_DEFS[target.id].name} (−1 hand size)`,
        jokers: state.jokers.map((j) => j.instanceId === target.instanceId ? { ...j, edition: "negative" } : j),
      };
    }
    case "copy_card": {
      const targetId = targetCardIds[0];
      if (!targetId) return state;
      const all = [...state.hand, ...state.drawPile, ...state.discardPile];
      const src = all.find((c) => c.id === targetId);
      if (!src) return state;
      const copies = Array.from({ length: effect.copies }, (_, idx) => ({
        ...src,
        id: `${src.id}-cryptid-${state.ante}-${idx}`,
      }));
      return { ...state, consumables, lastSpectralSummary: `Created ${copies.length} copies of ${cardLabel(src)}`, hand: [...state.hand, ...copies] };
    }
    case "destroy_random_money": {
      const pool = state.hand.length > 0 ? state.hand : state.drawPile;
      const doomed = new Set(shuffle(pool, rng).slice(0, effect.destroyCount).map((c) => c.id));
      return {
        ...state,
        consumables,
        lastSpectralSummary: `Destroyed ${doomed.size} card${doomed.size === 1 ? "" : "s"}, +$${effect.money}`,
        money: state.money + effect.money,
        hand: state.hand.filter((c) => !doomed.has(c.id)),
        drawPile: state.drawPile.filter((c) => !doomed.has(c.id)),
      };
    }
    case "add_enhanced_face":
    case "add_enhanced_aces":
    case "add_enhanced_numbers": {
      if (!state.hand.length) return state;
      const destroyed = pickRandom(state.hand, rng);
      const pool = createStandardDeck().filter(({ rank }) => {
        if (effect.kind === "add_enhanced_face") return rank >= 11 && rank <= 13;
        if (effect.kind === "add_enhanced_aces") return rank === 14;
        return rank <= 10;
      });
      const added = Array.from({ length: effect.count }, (_, i) => ({
        ...pickRandom(pool, rng),
        id: JSON.stringify([spectralId, destroyed.id, i]),
        enhancement: pickRandom(["bonus", "mult", "wild", "glass", "steel", "gold", "lucky"] as const, rng),
      }));
      return {
        ...state, consumables,
        hand: [...state.hand.filter((card) => card !== destroyed), ...added],
        lastSpectralSummary: `Destroyed ${cardLabel(destroyed)}, added ${added.map(cardLabel).join(", ")}`,
      };
    }
    case "all_one_suit": {
      if (!state.hand.length) return state;
      const suit = pickRandom(["spades", "hearts", "clubs", "diamonds"] as const, rng);
      return { ...state, consumables, hand: state.hand.map((c) => ({ ...c, suit })), lastSpectralSummary: `Changed hand to ${suit}` };
    }
    case "all_one_rank_minus_hand": {
      if (!state.hand.length) return state;
      const rank = pickRandom(createStandardDeck(), rng).rank;
      return {
        ...state, consumables, hand: state.hand.map((c) => ({ ...c, rank })),
        spectralHandSizePenalty: (state.spectralHandSizePenalty ?? 0) + 1,
        lastSpectralSummary: `Changed hand to rank ${rankLabel(rank)} (−1 hand size)`,
      };
    }
    case "copy_joker_destroy_others":
    case "polychrome_joker_destroy_others": {
      const copy = effect.kind === "copy_joker_destroy_others";
      const eligible = copy ? state.jokers : state.jokers.filter((j) => j.edition === "base");
      if (!eligible.length) return state;
      const target = pickRandom(eligible, rng);
      const name = JOKER_DEFS[target.id].name;
      const jokers: Joker[] = copy
        ? [target, { ...target, instanceId: target.instanceId + "-ankh", edition: target.edition === "negative" ? "base" : target.edition }]
        : [{ ...target, edition: "polychrome" }];
      return {
        ...state, consumables, jokers,
        lastSpectralSummary: (copy ? `Copied ${name}` : `Added Polychrome to ${name}`) +
          (state.jokers.length > 1 ? ", destroyed other Jokers" : ""),
      };
    }
  }
}
