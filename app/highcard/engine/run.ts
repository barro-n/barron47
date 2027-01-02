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
import { evaluationContains, isFaceCard } from "./hands.ts";
import { getSpectralDef } from "./spectral.ts";
import { TAG_DEFS, rollBlindTag, type TagId } from "./tags.ts";
import { applyVoucherDiscount, getEligibleVouchers, rollShopPacks, type PackOffer, rollAnteVoucher, VOUCHER_DEFS, type VoucherId } from "./packs.ts";
import { createSeededRng, pickRandom, shuffle } from "./rng.ts";
import { evaluateSelection, evaluateEndOfRound, isCardDebuffedByBoss, resolveEffectiveJokerId, scoreHand, type EndOfRoundStep } from "./scoring.ts";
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
  jokerBonuses?: { name: string; amount: number }[];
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
  /** When true (D6 Tag), rerolls in this shop start at $0 and scale $0 → $1 → $2... */
  d6Active?: boolean;
};

type CardPiles = {
  hand: Card[];
  drawPile: Card[];
  discardPile: Card[];
};

export type RunState = CardPiles & {
  seed: string | number;
  isSeeded?: boolean;
  deck: DeckId;
  stake: StakeId;
  phase: RunPhase;
  ante: number;
  blind: BlindKind;
  bossBlind: BossBlindId;
  leafCleared?: boolean;
  bossDisabled?: boolean;
  bossRerolledThisAnte?: boolean;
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
  pendingTagPacks?: PackOffer[];
  skippedBlinds?: ("small" | "big")[];
  playedCardIdsThisAnte?: string[];
  totalSkippedBlinds?: number;
  totalHandsPlayed?: number;
  totalUnusedDiscards?: number;
  roundHandSizeBonus?: number;
  spectralHandSizePenalty?: number;
  ectoplasmCount?: number;
  planetTypesUsed?: HandId[];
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

function scaledTarget(ante: number, blind: BlindKind, stake: StakeId, boss?: BossBlindId, deck?: DeckId): number {
  const base = getBlindTarget(ante, blind, boss ? BOSS_BLINDS[boss] : undefined);
  const mult = STAKE_DEFS[stake]?.targetMultiplier ?? 1;
  const deckMult = deck === "plasma" ? 2 : 1;
  return Math.round(base * mult * deckMult);
}

export function createRun(
  seed: RunState["seed"] = "HIGHCARD",
  options: { deck?: DeckId; stake?: StakeId; seeded?: boolean } = {},
): RunState {
  const deck: DeckId = options.deck ?? "red";
  const stake: StakeId = options.stake ?? "white";
  const handCounts: RunState["handCounts"] = {};
  const startingVouchers: VoucherId[] =
    deck === "magic" ? ["crystal_ball"]
    : deck === "nebula" ? ["telescope"]
    : deck === "zodiac" ? ["tarot_merchant", "planet_merchant", "overstock"]
    : [];
  const foolDef = TAROT_DEFS.find((t) => t.tarotId === "fool");
  const hexDef = getSpectralDef("hex");
  const startingConsumables: ConsumableOffer[] =
    deck === "magic" && foolDef
      ? [
          { ...foolDef, effect: { ...foolDef.effect }, kind: "tarot", id: JSON.stringify(["start-fool", seed, 0]) },
          { ...foolDef, effect: { ...foolDef.effect }, kind: "tarot", id: JSON.stringify(["start-fool", seed, 1]) },
        ]
      : deck === "ghost" && hexDef
        ? [{ kind: "spectral", id: JSON.stringify(["start-hex", seed]), spectralId: hexDef.spectralId, name: hexDef.name, cost: hexDef.cost, description: hexDef.description }]
        : [];
  return {
    seed,
    isSeeded: Boolean(options.seeded),
    deck,
    stake,
    phase: "blind_select",
    ante: 1,
    blind: "small",
    bossBlind: chooseBoss(seed, 1),
    bossRerolledThisAnte: false,
    oxHandId: getOxTarget(handCounts),
    target: scaledTarget(1, "small", stake, undefined, deck),
    roundScore: 0,
    handsRemaining: 0,
    discardsRemaining: 0,
    lastScoreResult: null,
    roundPayout: null,
    money: deck === "yellow" ? 14 : 4,
    jokers: [],
    consumables: startingConsumables,
    ownedVouchers: startingVouchers,
    shopVoucher: rollAnteVoucher(seed, 1, startingVouchers)?.id ?? null,
    smallTag: rollBlindTag(seed, 1, "small").id,
    bigTag: rollBlindTag(seed, 1, "big", rollBlindTag(seed, 1, "small").id).id,
    pendingTags: [],
    pendingTagPacks: [],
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
    drawPile: createDeckForType(deck, seed),
    hand: [],
    discardPile: [],
  };
}

export function activeBoss(state: RunState): BossBlindId | null {
  if (state.blind !== "boss") return null;
  if (state.bossDisabled) return null;
  if (state.bossBlind === "verdant_leaf" && state.leafCleared) return null;
  if (state.jokers.some((j) => !j.disabled && j.id === "chicot")) return null;
  return state.bossBlind;
}

export function getMaxJokers(state: RunState): number {
  const negativeCount = state.jokers.filter((j) => j.edition === "negative").length;
  const antimatterBonus = state.ownedVouchers?.includes("antimatter") ? 1 : 0;
  const deckBonus = state.deck === "black" ? 1 : state.deck === "painted" ? -1 : 0;
  return Math.max(0, 5 + deckBonus + antimatterBonus + negativeCount);
}

export function getMaxHandSize(state: RunState): number {
  const owned = state.ownedVouchers ?? [];
  const voucherBonus = (owned.includes("paint_brush") ? 1 : 0) + (owned.includes("palette") ? 1 : 0);
  const deckBonus = state.deck === "painted" ? 2 : 0;
  const stakePenalty = state.stake === "gold" ? 1 : 0;
  return Math.max(1, HAND_SIZE - Number(state.phase !== "shop" && activeBoss(state) === "the_manacle") + (state.roundHandSizeBonus ?? 0) + voucherBonus + deckBonus - stakePenalty - (state.spectralHandSizePenalty ?? 0));
}

export function getMaxConsumables(state: RunState): number {
  const negativeCount = state.consumables.filter((c) => c.negative).length;
  const deckBonus = state.deck === "nebula" ? -1 : 0;
  return Math.max(0, 2 + deckBonus + (state.ownedVouchers?.includes("crystal_ball") ? 1 : 0) + negativeCount);
}

export function getBaseHands(state: RunState): number {
  const boss = activeBoss(state);
  if (boss === "the_needle") return 1;
  const owned = state.ownedVouchers ?? [];
  const voucherBonus = (owned.includes("grabber") ? 1 : 0) + (owned.includes("nacho_tong") ? 1 : 0) - (owned.includes("hieroglyph") ? 1 : 0);
  const deckBonus = state.deck === "blue" ? 1 : state.deck === "black" ? -1 : 0;
  return Math.max(1, 4 + voucherBonus + deckBonus);
}

export function getBaseDiscards(state: RunState): number {
  const boss = activeBoss(state);
  if (boss === "the_water") return 0;
  const owned = state.ownedVouchers ?? [];
  const voucherBonus = (owned.includes("wasteful") ? 1 : 0) + (owned.includes("recyclomancy") ? 1 : 0) - (owned.includes("petroglyph") ? 1 : 0);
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

function getProbabilityMultiplier(state: Pick<RunState, "jokers">): number {
  const oopsCount = state.jokers.filter((j) => !j.disabled && j.id === "oops_all_6s").length;
  return Math.pow(2, oopsCount);
}

function applyFaceDownOnDraw(
  cards: Card[],
  boss: BossBlindId | null,
  reason: "initial" | "after_play" | "after_discard",
  rng: () => number,
  probMult = 1,
): Card[] {
  if (!boss || cards.length === 0) return cards;
  return cards.map((card) => {
    let faceDown = false;
    if (boss === "the_house" && reason === "initial") {
      faceDown = true;
    } else if (boss === "the_fish" && reason === "after_play") {
      faceDown = true;
    } else if (boss === "the_mark" && card.enhancement !== "stone" && card.rank >= 11 && card.rank <= 13) {
      faceDown = true;
    } else if (boss === "the_wheel" && rng() < Math.min(1, probMult / 7)) {
      faceDown = true;
    }
    return faceDown ? { ...card, faceDown: true } : card.faceDown ? { ...card, faceDown: false } : card;
  });
}

function clearFaceDown(cards: Card[]): Card[] {
  return cards.map((card) => (card.faceDown ? { ...card, faceDown: false } : card));
}

function pickCrimsonHeartJoker(jokers: Joker[], rng: () => number): Joker[] {
  if (jokers.length === 0) return jokers;
  const targetIdx = Math.floor(rng() * jokers.length);
  return jokers.map((joker, idx) => ({ ...joker, disabled: idx === targetIdx }));
}

function refillHand(
  piles: CardPiles,
  rng: () => number,
  handSize = HAND_SIZE,
  onDraw?: (cards: Card[]) => Card[],
): CardPiles {
  const missing = handSize - piles.hand.length;
  if (missing <= 0) return piles;
  if (piles.drawPile.length < missing && piles.discardPile.length > 0) {
    const drawPile = [...piles.drawPile, ...shuffle(piles.discardPile, rng)];
    const drawn = drawPile.slice(0, missing);
    return {
      hand: [...piles.hand, ...(onDraw ? onDraw(drawn) : drawn)],
      drawPile: drawPile.slice(missing),
      discardPile: [],
    };
  }
  const drawn = piles.drawPile.slice(0, missing);
  return {
    hand: [...piles.hand, ...(onDraw ? onDraw(drawn) : drawn)],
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
  const boss = activeBoss(state);
  if (boss === "amber_acorn" && state.jokers.length) {
    state.jokers = shuffle(state.jokers, createSeededRng(roundSeed(state, "amber_acorn")))
      .map((joker) => ({ ...joker, faceDown: true }));
  }
  const rng = createSeededRng(roundSeed(state, "deal"));
  if (boss === "crimson_heart" && state.jokers.length) {
    state.jokers = pickCrimsonHeartJoker(state.jokers, createSeededRng(roundSeed(state, "crimson_heart", 0)));
  }
  const piles = refillHand(
    {
      hand: [],
      drawPile: shuffle(clearFaceDown(state.drawPile), rng),
      discardPile: [],
    },
    rng,
    getMaxHandSize(state),
    (drawn) => applyFaceDownOnDraw(drawn, boss, "initial", rng, getProbabilityMultiplier(state)),
  );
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
    leafCleared: false,
    bossDisabled: false,
    skippedBlinds: bossDefeated ? [] : state.skippedBlinds,
    playedCardIdsThisAnte: bossDefeated ? [] : state.playedCardIdsThisAnte,
    roundHandSizeBonus: 0,
    pendingTags,
    ante,
    blind,
    bossBlind,
    bossRerolledThisAnte: bossDefeated ? false : state.bossRerolledThisAnte,
    oxHandId,
    shopVoucher,
    smallTag,
    bigTag,
    target: scaledTarget(ante, blind, state.stake ?? "white", bossBlind, state.deck),
    roundScore: 0,
    handsRemaining: 0,
    discardsRemaining: 0,
    lastScoreResult: null,
    roundPayout: null,
    roundHands: [],
    shop: null,
    drawPile: clearFaceDown([...state.drawPile, ...state.hand, ...state.discardPile]),
    hand: [],
    discardPile: [],
  };
}

export function getOrbitalHand(
  state: Pick<RunState, "seed" | "ante" | "handCounts">,
  blind: "small" | "big",
  copyIndex = 0,
): HandId {
  const rng = createSeededRng(JSON.stringify([state.seed, "orbital", state.ante, blind, copyIndex]));
  const pool = PLANET_DEFS.filter((p) => !p.secret || state.handCounts[p.handId]);
  return pickRandom(pool, rng).handId;
}

export function canRerollBoss(state: RunState): boolean {
  if (state.phase !== "blind_select") return false;
  if (state.money < 10) return false;
  const owned = state.ownedVouchers ?? [];
  if (owned.includes("retcon")) return true;
  if (owned.includes("directors_cut") && !state.bossRerolledThisAnte) return true;
  return false;
}

export function rerollBossBlind(state: RunState): RunState {
  if (!canRerollBoss(state)) return state;
  const rng = createSeededRng(JSON.stringify([state.seed, state.ante, "boss-reroll", state.money, state.bossBlind]));
  const isFinisherAnte = state.ante > 0 && state.ante % 8 === 0;
  const pool = Object.values(BOSS_BLINDS).filter(
    (b) => b.id !== state.bossBlind && Boolean(b.finisher) === isFinisherAnte && b.minAnte <= state.ante,
  );
  if (pool.length === 0) return state;
  const nextBoss = pickRandom(pool, rng).id;
  return {
    ...state,
    money: state.money - 10,
    bossBlind: nextBoss,
    bossRerolledThisAnte: true,
    oxHandId: getOxTarget(state.handCounts),
    target: state.blind === "boss"
      ? scaledTarget(state.ante, "boss", state.stake ?? "white", nextBoss, state.deck)
      : state.target,
  };
}

export function shiftPendingTagPack(state: RunState): RunState {
  if (!state.pendingTagPacks?.length) return state;
  return {
    ...state,
    pendingTagPacks: state.pendingTagPacks.slice(1),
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
  next.pendingTagPacks = [...(state.pendingTagPacks ?? [])];
  const details: string[] = [];
  for (let i = 0; i < copies; i++) {
    let cash = 0;
    const tagPack = TAG_PACKS[tag];
    if (tagPack) {
      next.pendingTagPacks.push({
        ...tagPack,
        id: roundSeed(state, "tag-pack", i),
        cost: 0,
        description: TAG_DEFS[tag].description,
      });
      details.push(`Opened ${tagPack.name}`);
      continue;
    }
    switch (tag) {
      case "handy": cash = handsPlayed(state); break;
      case "garbage": cash = state.totalUnusedDiscards ?? 0; break;
      case "speed": cash = 5 * totalSkippedBlinds; break;
      case "economy": cash = Math.min(40, Math.max(0, next.money)); break;
      case "orbital": {
        const hand = getOrbitalHand(state, state.blind, i);
        next.handLevels = { ...next.handLevels, [hand]: next.handLevels[hand] + 3 };
        details.push(HAND_TABLE[hand].name + " +3");
        break;
      }
      case "boss": {
        const bossRng = createSeededRng(roundSeed(state, "boss-tag", i));
        const pool = Object.values(BOSS_BLINDS).filter(
          (b) => b.id !== next.bossBlind && Boolean(b.finisher) === (next.ante % 8 === 0) && b.minAnte <= next.ante,
        );
        if (pool.length) {
          next.bossBlind = pickRandom(pool, bossRng).id;
          next.oxHandId = getOxTarget(next.handCounts);
          details.push(BOSS_BLINDS[next.bossBlind].name);
        }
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

/** Sorting or reordering must never change the Bell's pick. */
export function forcedCardId(state: RunState): string | undefined {
  if (state.phase !== "playing" || activeBoss(state) !== "cerulean_bell" || !state.hand.length) return;
  const rng = createSeededRng(roundSeed(state, "bell", state.handsRemaining, state.discardsRemaining));
  return pickRandom(state.hand.map((card) => card.id).sort(), rng);
}

function battleSelection(state: RunState, cardIds: readonly string[]) {
  const forced = forcedCardId(state);
  if (forced && !cardIds.includes(forced)) return null;
  return getSelectedCards(state.hand, cardIds, MAX_SELECTION);
}

function growCanio(jokers: Joker[], destroyed: Card[]): Joker[] {
  const hasPareidolia = jokers.some((j) => !j.disabled && j.id === "pareidolia");
  const faces = destroyed.filter((c) => isFaceCard(c, hasPareidolia)).length;
  const glass = destroyed.filter((c) => c.enhancement === "glass").length;
  if (!faces && !glass) return jokers;
  return jokers.map((j) => {
    if (j.disabled) return j;
    if (j.id === "canio" && faces) return { ...j, counter: (j.counter ?? 0) + faces };
    if (j.id === "glass_joker" && glass) return { ...j, counter: (j.counter ?? 0) + glass };
    return j;
  });
}

function growHologram(jokers: Joker[], addedCount: number): Joker[] {
  if (addedCount <= 0) return jokers;
  return jokers.map((j) => (j.id === "hologram" && !j.disabled ? { ...j, counter: (j.counter ?? 0) + addedCount } : j));
}

function growConstellation(jokers: Joker[]): Joker[] {
  return jokers.map((j) => (j.id === "constellation" && !j.disabled ? { ...j, counter: (j.counter ?? 0) + 1 } : j));
}

export function addCardToDeck(state: RunState, card: Card): RunState {
  return {
    ...state,
    drawPile: [...state.drawPile, card],
    jokers: growHologram(state.jokers, 1),
  };
}

export function applyPackPlanet(
  state: RunState,
  handId: HandId,
  choice: Extract<ConsumableOffer, { kind: "planet" }>,
): RunState {
  const planetTypesUsed = state.planetTypesUsed?.includes(handId)
    ? state.planetTypesUsed
    : [...(state.planetTypesUsed ?? []), handId];
  return {
    ...state,
    lastUsedConsumable: choice,
    planetTypesUsed,
    jokers: growConstellation(state.jokers),
    handLevels: {
      ...state.handLevels,
      [handId]: (state.handLevels[handId] ?? 1) + 1,
    },
  };
}

export function discardSelected(state: RunState, cardIds: readonly string[]): RunState {
  if (state.phase !== "playing" || state.discardsRemaining <= 0) return state;
  const cards = battleSelection(state, cardIds);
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

  const hasPareidolia = state.jokers.some((j) => !j.disabled && j.id === "pareidolia");
  const discardedFaces = cards.filter((c) => isFaceCard(c, hasPareidolia)).length;
  const discardedAces = cards.filter((c) => c.enhancement !== "stone" && c.rank === 14).length;
  let discardMoney = 0;
  const jokers = state.jokers.map((j) => {
    if (j.disabled) return j;
    if (j.id === "faceless_joker" && discardedFaces >= 3) discardMoney += 5;
    if (j.id === "mail_in_rebate") discardMoney += discardedAces * 5;
    if (j.id === "green_joker") return { ...j, counter: Math.max(0, (j.counter ?? 0) - 1) };
    if (j.id !== "yorick") return j;
    const progress = (j.discardProgress ?? 0) + cards.length;
    return { ...j, counter: (j.counter ?? 0) + Math.floor(progress / 23), discardProgress: progress % 23 };
  });

  return {
    ...state,
    ...refillHand(
      {
        hand: state.hand.filter((card) => !cards.includes(card)),
        drawPile: state.drawPile,
        discardPile: [...state.discardPile, ...clearFaceDown(cards)],
      },
      rng,
      boss === "the_serpent" ? state.hand.length - cards.length + 3 : getMaxHandSize(state),
      (drawn) => applyFaceDownOnDraw(drawn, boss, "after_discard", rng, getProbabilityMultiplier(state)),
    ),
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
  const toTheMoonCount = state.jokers.filter((j) => !j.disabled && j.id === "to_the_moon").length;
  const interest = calculateInterest(moneyForInterest, getInterestCap(state)) * (1 + toTheMoonCount);

  // End-of-round economy Jokers
  const jokerBonuses: NonNullable<RoundPayout["jokerBonuses"]> = [];
  const allCards = [...state.hand, ...state.drawPile, ...state.discardPile];
  const nines = allCards.filter((c) => c.enhancement !== "stone" && c.rank === 9).length;
  const leveledHands = state.planetTypesUsed
    ? state.planetTypesUsed.length
    : Object.values(state.handLevels).filter((lv) => lv > 1).length;
  const usedNoDiscards = state.discardsRemaining === getBaseDiscards(state);

  for (const j of state.jokers) {
    if (j.disabled) continue;
    let amount = 0;
    if (j.id === "golden_joker") amount = 4;
    else if (j.id === "delayed_gratification" && usedNoDiscards) amount = state.discardsRemaining * 2;
    else if (j.id === "cloud_9") amount = nines;
    else if (j.id === "rocket") amount = 1 + (j.counter ?? 0) * 2;
    else if (j.id === "satellite") amount = leveledHands;
    if (amount) jokerBonuses.push({ name: JOKER_DEFS[j.id].name, amount });
  }

  const total = base + unusedHands + interest + jokerBonuses.reduce((sum, bonus) => sum + bonus.amount, 0);
  return { base, unusedHands, interest, heldGold: 0, total, ...(jokerBonuses.length ? { jokerBonuses } : {}) };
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
  // Remaining hands/discards and Rocket counters have already advanced. Preserve their settled amounts.
  const payout = preRoundEnd.roundPayout;
  if (!payout) return preRoundEnd;
  const moons = liveJokers.filter((j) => j.id === "to_the_moon").length;
  const interest = calculateInterest(moneyAfterGold, getInterestCap(preRoundEnd)) * (1 + moons);
  const roundPayout = { ...payout, interest, total: payout.total - payout.interest + interest };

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
  return jokers.map((joker) => {
    const perished = Boolean(joker.perishable && (joker.perishTally ?? 0) <= 0);
    if (perished) return joker.faceDown || !joker.disabled ? { ...joker, faceDown: false, disabled: true } : joker;
    return joker.faceDown || joker.disabled ? { ...joker, faceDown: false, disabled: false } : joker;
  });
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
  const playedCards = battleSelection(state, cardIds);
  if (!playedCards) return state;

  const playedCardIdsThisAnte = [...(state.playedCardIdsThisAnte ?? []), ...playedCards.map((card) => card.id)];
  const totalHandsPlayed = handsPlayed(state) + 1;

  // Scoring and held-card effects follow the visible hand order.
  let heldCards = state.hand.filter((card) => !playedCards.includes(card));
  const rng = createSeededRng(roundSeed(state, "play", state.handsRemaining));

  // A rejected play must still advance the battle, even with no legal hands or discards left.
  const restrictedHand = boss === "the_eye" || boss === "the_mouth"
    ? evaluateSelection({ playedCards, jokers: state.jokers, handLevels: state.handLevels }).hand.handId
    : undefined;
  const rejection = boss === "the_psychic" && playedCards.length < MAX_SELECTION ? "The Psychic requires 5 cards"
    : restrictedHand && boss === "the_eye" && state.roundHands.includes(restrictedHand) ? "The Eye forbids repeats"
    : restrictedHand && boss === "the_mouth" && state.roundHands.length && state.roundHands[0] !== restrictedHand
      ? `The Mouth requires ${HAND_TABLE[state.roundHands[0]].name}` : null;
  if (boss && rejection) {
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
          label: `Not Allowed — ${rejection}`,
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
    const piles = refillHand(
      { hand: heldCards, drawPile: next.drawPile, discardPile: clearFaceDown(discardPile) },
      rng,
      getMaxHandSize(state),
      (drawn) => applyFaceDownOnDraw(drawn, boss, "after_play", rng, getProbabilityMultiplier(state)),
    );
    return { ...next, ...piles, phase: piles.hand.length >= 1 ? "playing" : "game_over" };
  }

  // Forced discards leave the hand before Steel, Baron and other held effects.
  const forcedDiscards = boss === "the_hook" ? shuffle(heldCards, rng).slice(0, 2) : [];
  heldCards = heldCards.filter((card) => !forcedDiscards.includes(card));
  // Pre-score scaling Jokers (Green Joker, Ride the Bus, Runner, Square Joker, Spare Trousers)
  const preEval = evaluateSelection({
    playedCards,
    jokers: state.jokers,
    handLevels: state.handLevels,
    bossBlind: boss,
    playedCardIdsThisAnte: state.playedCardIdsThisAnte,
  });
  const hasScoringFace = preEval.hand.scoringCards.some((c) => isFaceCard(c, preEval.handOptions.pareidolia));
  const hasStraight = evaluationContains(preEval.playedCards, preEval.hand.handId, "straight", preEval.handOptions);
  const hasTwoPair = evaluationContains(preEval.playedCards, preEval.hand.handId, "two_pair", preEval.handOptions);
  const preScoredJokers = state.jokers.map((j) => {
    if (j.disabled) return j;
    if (j.id === "green_joker") return { ...j, counter: (j.counter ?? 0) + 1 };
    if (j.id === "ride_the_bus") return { ...j, counter: hasScoringFace ? 0 : (j.counter ?? 0) + 1 };
    if (j.id === "runner" && hasStraight) return { ...j, counter: (j.counter ?? 0) + 15 };
    if (j.id === "square_joker" && playedCards.length === 4) return { ...j, counter: (j.counter ?? 0) + 4 };
    if (j.id === "spare_trousers" && hasTwoPair) return { ...j, counter: (j.counter ?? 0) + 2 };
    return j;
  });

  const fullDeck = [...state.hand, ...state.drawPile, ...state.discardPile];
  const steelCardCount = fullDeck.filter((c) => c.enhancement === "steel").length;
  const enhancedCardCount = fullDeck.filter((c) => c.enhancement !== "none").length;

  const ownedVouchers = state.ownedVouchers ?? [];
  const observatoryHandIds = ownedVouchers.includes("observatory")
    ? state.consumables
        .filter((c): c is Extract<ConsumableOffer, { kind: "planet" }> => c.kind === "planet")
        .map((c) => c.handId)
    : undefined;
  const result = scoreHand({
    playedCards,
    heldCards,
    jokers: preScoredJokers,
    handLevels: state.handLevels,
    handsRemaining: state.handsRemaining,
    discardsRemaining: state.discardsRemaining,
    bossBlind: boss,
    playedCardIdsThisAnte: state.playedCardIdsThisAnte,
    observatoryHandIds,
    plasmaDeck: state.deck === "plasma",
    money: state.money,
    drawPileCount: state.drawPile.length,
    maxJokers: getMaxJokers(state),
    steelCardCount,
    enhancedCardCount,
    roundHands: state.roundHands,
    rng,
  });

  const { handId } = result.hand;

  const shattered = new Set(result.shatteredCardIds);
  const discardPile = [...state.discardPile, ...clearFaceDown(playedCards.filter((card) => !shattered.has(card.id))), ...clearFaceDown(forcedDiscards)];
  const oxTarget = state.oxHandId ?? getOxTarget(state.handCounts);
  const oxTriggered = boss === "the_ox" && handId === oxTarget;
  const postLuckyJokers = (result.luckyTriggers ?? 0) > 0
    ? preScoredJokers.map((j) => (j.id === "lucky_cat" && !j.disabled ? { ...j, counter: (j.counter ?? 0) + (result.luckyTriggers ?? 0) } : j))
    : preScoredJokers;
  const next: RunState = {
    ...state,
    hand: heldCards,
    discardPile,
    roundScore: state.roundScore + result.total,
    playedCardIdsThisAnte, totalHandsPlayed,
    handLevels: boss === "the_arm" ? { ...state.handLevels, [handId]: result.level } : state.handLevels,
    handsRemaining: state.handsRemaining - 1,
    money: Math.max(0, (oxTriggered ? 0 : state.money) - (boss === "the_tooth" ? playedCards.length : 0)) + result.moneyEarned,
    jokers: growCanio(postLuckyJokers, playedCards.filter((card) => shattered.has(card.id))),
    lastScoreResult: result,
    roundHands: [...state.roundHands, handId],
    handCounts: { ...state.handCounts, [handId]: (state.handCounts[handId] ?? 0) + 1 },
  };
  const savedByBones = next.roundScore < next.target && next.handsRemaining === 0 && next.roundScore >= next.target * 0.25
    ? next.jokers.find((j) => !j.disabled && j.id === "mr_bones")
    : undefined;
  if (next.roundScore >= next.target || savedByBones) {
    // End-of-round held-in-hand pass (Gold cards, Blue seals, Mime + Red Seal retriggers).
    // Gold card money is paid immediately BEFORE interest is calculated.
    const eor = evaluateEndOfRound({ heldCards, jokers: next.jokers, bossBlind: boss, playedCardIdsThisAnte });
    const investments = state.blind === "boss" ? (state.pendingTags ?? []).filter((t) => t === "investment").length : 0;
    const rentalFee = next.jokers.filter((j) => j.rental).length * 3;
    const moneyAfterGold = next.money + eor.moneyEarned + 25 * investments - rentalFee;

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

    // Gros Michel 1-in-6 extinction check + Egg/Rocket end-of-round scaling + Perishable tally.
    let jokers = next.jokers
      .filter((j) => j !== savedByBones)
      .map((j) => {
      let updated = j;
      if (j.id === "egg") updated = { ...updated, sellValue: updated.sellValue + 3 };
      if (j.id === "rocket" && state.blind === "boss") updated = { ...updated, counter: (updated.counter ?? 0) + 1 };
      if (updated.perishable && (updated.perishTally ?? 0) > 0) {
        const nextTally = (updated.perishTally ?? 1) - 1;
        updated = { ...updated, perishTally: nextTally, disabled: nextTally <= 0 ? true : updated.disabled };
      }
      return updated;
    });
    let grosMichelExtinct = next.grosMichelExtinct;
    const michel = jokers.find((j) => j.id === "gros_michel");
    if (michel && rng() < Math.min(1, getProbabilityMultiplier(next) / 6)) {
      jokers = jokers.filter((j) => j !== michel);
      grosMichelExtinct = true;
    }

    const basePending = investments ? state.pendingTags?.filter((t) => t !== "investment") : state.pendingTags;
    const pendingTags = state.deck === "anaglyph" && state.blind === "boss"
      ? [...(basePending ?? []), "double" as TagId]
      : basePending;

    return {
      ...next,
      phase: "round_eval",
      totalUnusedDiscards: (state.totalUnusedDiscards ?? 0) + state.discardsRemaining,
      pendingTags,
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

  const piles = refillHand(
    { hand: heldCards, drawPile: next.drawPile, discardPile },
    rng,
    boss === "the_serpent" ? heldCards.length + 3 : getMaxHandSize(state),
    (drawn) => applyFaceDownOnDraw(drawn, boss, "after_play", rng),
  );
  const nextJokers = boss === "crimson_heart" && next.jokers.length
    ? pickCrimsonHeartJoker(next.jokers, createSeededRng(roundSeed(state, "crimson_heart", next.handsRemaining)))
    : next.jokers;
  const phase = piles.hand.length >= minimumCards() ? "playing" : "game_over";
  return { ...next, ...piles, jokers: nextJokers, phase };
}

function getShopRates(owned: readonly VoucherId[]) {
  return {
    tarotRate: owned.includes("tarot_tycoon") ? 4 : owned.includes("tarot_merchant") ? 2 : 1,
    planetRate: owned.includes("planet_tycoon") ? 4 : owned.includes("planet_merchant") ? 2 : 1,
    editionRate: owned.includes("glow_up") ? 4 : owned.includes("hone") ? 2 : 1,
  };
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
    spectralRate: state.deck === "ghost" ? 2 : 0,
    stake: state.stake,
    showman: state.jokers.some((j) => !j.disabled && j.id === "showman"),
    ...getShopRates(owned),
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
    spectralRate: state.deck === "ghost" ? 2 : 0,
    stake: state.stake,
    showman: state.jokers.some((j) => !j.disabled && j.id === "showman"),
    ...getShopRates(owned),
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

export const TAG_PACKS: Partial<Record<TagId, Pick<PackOffer, "kind" | "name" | "choiceCount" | "pickCount">>> = {
  charm: { kind: "arcana", name: "Mega Arcana Pack", choiceCount: 5, pickCount: 2 },
  meteor: { kind: "celestial", name: "Mega Celestial Pack", choiceCount: 5, pickCount: 2 },
  standard: { kind: "standard", name: "Mega Standard Pack", choiceCount: 5, pickCount: 2 },
  buffoon: { kind: "buffoon", name: "Mega Buffoon Pack", choiceCount: 4, pickCount: 2 },
  ethereal: { kind: "spectral", name: "Spectral Pack", choiceCount: 2, pickCount: 1 },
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
  let coupon = false;
  let d6Active = false;
  const rng = createSeededRng(roundSeed(state, "shop-tags"));
  for (const [i, tag] of (state.pendingTags ?? []).entries()) {
    const id = roundSeed(state, "shop-tag", i);
    const pack = TAG_PACKS[tag];
    if (pack) {
      // Pack tags open immediately after skipping; skip adding to shop if any legacy pending tag exists.
      continue;
    }
    if (tag === "coupon" && !coupon) {
      coupon = true;
      continue;
    }
    if (tag === "d6" && !d6Active) {
      d6Active = true;
      continue;
    }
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
    } else {
      pendingTags.push(tag);
    }
  }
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
      extraVouchers, anteVoucher: shopVoucher, rerolls: 0, paidRerolls: 0, refillSlots: false, refillCount: 0, d6Active,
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
    // Perkeo: create a Negative copy of 1 random consumable when leaving shop (Blueprint/Brainstorm can copy).
    const perkeoCount = state.jokers.filter((_, i) => resolveEffectiveJokerId(state.jokers, i) === "perkeo").length;
    if (perkeoCount > 0 && state.consumables.length > 0) {
      const consumables = [...state.consumables];
      for (let p = 0; p < perkeoCount; p++) {
        const rng = createSeededRng(roundSeed(state, "perkeo", state.shop?.rerolls ?? 0, p));
        const picked = pickRandom(state.consumables, rng);
        consumables.push({
          ...picked,
          id: JSON.stringify(["perkeo", state.seed, state.ante, state.blind, consumables.length]),
          negative: true,
        });
      }
      nextState = { ...state, consumables };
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
    inventory = { drawPile: [...state.drawPile, item.card], jokers: growHologram(state.jokers, 1) };
  } else if (item.kind === "joker") {
    if (item.edition !== "negative" && state.jokers.length >= getMaxJokers(state)) return state;
    const joker: Joker = {
      id: item.jokerId,
      instanceId: item.id,
      edition: item.edition,
      sellValue: item.rental ? 1 : getSellValue(item.cost),
      ...(item.eternal ? { eternal: true } : {}),
      ...(item.perishable ? { perishable: true, perishTally: item.perishTally ?? 5 } : {}),
      ...(item.rental ? { rental: true } : {}),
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
    ante: (voucherId === "hieroglyph" || voucherId === "petroglyph") ? Math.max(0, state.ante - 1) : state.ante,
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
  const cost = free ? 0 : getRerollCost(state.shop.paidRerolls, getRerollDiscount(state), state.shop.d6Active ? 0 : 5);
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
  if (!joker || joker.eternal) return state;
  const next: RunState = {
    ...state,
    leafCleared: state.leafCleared || (state.phase === "playing" && state.bossBlind === "verdant_leaf" && state.blind === "boss"),
    bossDisabled: state.bossDisabled || (!joker.disabled && joker.id === "luchador" && state.phase === "playing" && state.blind === "boss"),
    pendingTags: !joker.disabled && joker.id === "diet_cola" ? [...(state.pendingTags ?? []), "double"] : state.pendingTags,
    money: state.money + joker.sellValue,
    jokers: state.jokers.filter((card) => card !== joker),
  };
  if (state.phase === "round_eval" && state.roundPayout) {
    const recalculated = getRoundPayout(next, state.money);
    next.roundPayout = {
      ...state.roundPayout,
      interest: recalculated.interest,
      jokerBonuses: recalculated.jokerBonuses,
      total: state.roundPayout.base + state.roundPayout.unusedHands + recalculated.interest + (recalculated.jokerBonuses?.reduce((s, b) => s + b.amount, 0) ?? 0),
    };
  }
  return next;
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
    const planetTypesUsed = state.planetTypesUsed?.includes(item.handId)
      ? state.planetTypesUsed
      : [...(state.planetTypesUsed ?? []), item.handId];
    return withOptionalRefill({
      ...state,
      money: moneyAfterBuy,
      shop: { ...state.shop, offers },
      lastUsedConsumable: item,
      planetTypesUsed,
      jokers: growConstellation(state.jokers),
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

export function usePlanetCard(state: RunState, handId: HandId, itemId?: string): RunState {
  if (!canManageCards(state)) return state;
  const planet = state.consumables.find((card) => card.kind === "planet" && card.handId === handId && (!itemId || card.id === itemId));
  if (planet?.kind !== "planet" || (planet.secret && !state.handCounts[handId])) return state;
  const planetTypesUsed = state.planetTypesUsed?.includes(handId)
    ? state.planetTypesUsed
    : [...(state.planetTypesUsed ?? []), handId];
  return {
    ...state,
    planetTypesUsed,
    jokers: growConstellation(state.jokers),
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
  options?: { allowAnyPile?: boolean },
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
    if (rng() < Math.min(1, getProbabilityMultiplier(state) / 4)) {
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

  if (!options?.allowAnyPile && state.phase !== "playing") return state;
  const maxPick = effect.kind === "copy" ? 2 : effect.maxCards;
  const cardPool = options?.allowAnyPile ? [...state.hand, ...state.drawPile, ...state.discardPile] : state.hand;
  const selected = getSelectedCards(cardPool, cardIds, maxPick);
  if (!selected) return state;

  const count = `${selected.length} card${selected.length === 1 ? "" : "s"}`;
  if (effect.kind === "destroy") {
    const destroyedIds = new Set(selected.map((c) => c.id));
    const jokers = growCanio(state.jokers, selected);
    return {
      ...state,
      consumables,
      lastUsedConsumable,
      lastTarotSummary: `Destroyed ${count}`,
      jokers,
      hand: state.hand.filter((card) => !destroyedIds.has(card.id)),
      drawPile: state.drawPile.filter((card) => !destroyedIds.has(card.id)),
      discardPile: state.discardPile.filter((card) => !destroyedIds.has(card.id)),
    };
  }

  if (effect.kind === "copy") {
    if (selected.length !== 2) return state;
    const ordered = cardIds.map((id) => cardPool.find((c) => c.id === id)).filter((c): c is Card => Boolean(c));
    const [left, right] = options?.allowAnyPile && ordered.length === 2 ? ordered : selected;
    const applyCopy = (card: Card) => card.id === left.id ? { ...right, id: left.id } : card;
    return {
      ...state,
      consumables,
      lastUsedConsumable,
      lastTarotSummary: "Copied card onto left target",
      hand: state.hand.map(applyCopy),
      drawPile: state.drawPile.map(applyCopy),
      discardPile: state.discardPile.map(applyCopy),
    };
  }

  const selectedIds = new Set(selected.map((c) => c.id));
  const applyMod = (card: Card) => {
    if (!selectedIds.has(card.id)) return card;
    switch (effect.kind) {
      case "enhance": return { ...card, enhancement: effect.enhancement };
      case "suit": return { ...card, suit: effect.suit };
      case "rank_up": return { ...card, rank: (card.rank === 14 ? 2 : card.rank + 1) as Rank };
    }
  };
  const hand = state.hand.map(applyMod);
  const drawPile = state.drawPile.map(applyMod);
  const discardPile = state.discardPile.map(applyMod);
  const lastTarotSummary = effect.kind === "enhance" ? `Enhanced ${count} → ${effect.enhancement}`
    : effect.kind === "suit" ? `Changed ${count} → ${effect.suit}`
    : `Raised rank on ${count}`;
  return { ...state, consumables, lastUsedConsumable, hand, drawPile, discardPile, lastTarotSummary };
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
  packCardIds?: readonly string[],
): RunState {
  const def = getSpectralDef(spectralId);
  if (!def) return state;
  const consumables = consumeItemId
    ? state.consumables.filter((c) => c.id !== consumeItemId)
    : state.consumables;
  const rng = createSeededRng(JSON.stringify([state.seed, state.ante, state.blind, "spectral", spectralId, state.jokers.length, state.hand.length]));
  const { effect } = def;
  const allDeckCards = [...state.hand, ...state.drawPile, ...state.discardPile];
  const visiblePackPool =
    packCardIds && packCardIds.length > 0
      ? packCardIds.map((id) => allDeckCards.find((c) => c.id === id)).filter((c): c is Card => Boolean(c))
      : [];
  const effectiveHand = packCardIds ? visiblePackPool : state.hand;
  const effectiveHandIds = new Set(effectiveHand.map((c) => c.id));
  if (packCardIds && (effect.kind === "copy_card" || effect.kind === "seal" || effect.kind === "edition")
      && !effectiveHandIds.has(targetCardIds[0])) return state;

  switch (effect.kind) {
    case "upgrade_all_hands": {
      const handLevels = { ...state.handLevels };
      for (const handId of Object.keys(handLevels) as HandId[]) {
        handLevels[handId] = (handLevels[handId] ?? 1) + 1;
      }
      return {
        ...state,
        consumables,
        handLevels,
        lastSpectralSummary: "Upgraded every poker hand by 1 level",
      };
    }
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
      const nextPenalty = (state.ectoplasmCount ?? 0) + 1;
      return {
        ...state,
        consumables,
        ectoplasmCount: nextPenalty,
        spectralHandSizePenalty: (state.spectralHandSizePenalty ?? 0) + nextPenalty,
        lastSpectralSummary: `Added Negative to ${JOKER_DEFS[target.id].name} (−${nextPenalty} hand size)`,
        jokers: state.jokers.map((j) => j.instanceId === target.instanceId ? { ...j, edition: "negative" } : j),
      };
    }
    case "copy_card": {
      const targetId = targetCardIds[0];
      if (!targetId) return state;
      const all = [...state.hand, ...state.drawPile, ...state.discardPile];
      const src = all.find((c) => c.id === targetId);
      if (!src) return state;
      const taken = new Set(all.map((card) => card.id));
      let serial = 0;
      const copies = Array.from({ length: effect.copies }, () => {
        const prefix = `${src.id}-cryptid-${state.ante}-`;
        while (taken.has(prefix + serial)) serial++;
        return { ...src, id: prefix + serial++ };
      });
      const pile = state.phase === "playing" ? "hand" : "drawPile";
      return {
        ...state, consumables, [pile]: [...state[pile], ...copies],
        jokers: growHologram(state.jokers, copies.length),
        lastSpectralSummary: `Created ${copies.length} copies of ${cardLabel(src)}`,
      };
    }
    case "destroy_random_money": {
      if (packCardIds && !effectiveHand.length) return state;
      const pool = effectiveHand.length > 0 ? effectiveHand : state.drawPile;
      const doomedCards = shuffle(pool, rng).slice(0, effect.destroyCount);
      const doomed = new Set(doomedCards.map((c) => c.id));
      const destroyedLabels = doomedCards.map(cardLabel).join(", ");
      const jokers = growCanio(state.jokers, doomedCards);
      return {
        ...state,
        consumables,
        jokers,
        lastSpectralSummary: `Destroyed ${doomed.size} card${doomed.size === 1 ? "" : "s"}${destroyedLabels ? ` (${destroyedLabels})` : ""}, +$${effect.money}`,
        money: state.money + effect.money,
        hand: state.hand.filter((c) => !doomed.has(c.id)),
        drawPile: state.drawPile.filter((c) => !doomed.has(c.id)),
        discardPile: state.discardPile.filter((c) => !doomed.has(c.id)),
      };
    }
    case "add_enhanced_face":
    case "add_enhanced_aces":
    case "add_enhanced_numbers": {
      if (!effectiveHand.length) return state;
      const destroyed = pickRandom(effectiveHand, rng);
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
      const inPlay = !packCardIds && state.hand.length > 0;
      return {
        ...state, consumables,
        jokers: growHologram(growCanio(state.jokers, [destroyed]), added.length),
        hand: [...state.hand.filter((card) => card !== destroyed), ...(inPlay ? added : [])],
        drawPile: inPlay
          ? state.drawPile
          : [...state.drawPile.filter((card) => card.id !== destroyed.id), ...added],
        discardPile: inPlay ? state.discardPile : state.discardPile.filter((card) => card.id !== destroyed.id),
        lastSpectralSummary: `Destroyed ${cardLabel(destroyed)}, added ${added.map(cardLabel).join(", ")}`,
      };
    }
    case "all_one_suit": {
      if (!effectiveHand.length) return state;
      const suit = pickRandom(["spades", "hearts", "clubs", "diamonds"] as const, rng);
      const convert = (c: Card) => effectiveHandIds.has(c.id) ? { ...c, suit } : c;
      return {
        ...state,
        consumables,
        hand: state.hand.map(convert),
        drawPile: state.drawPile.map(convert),
        discardPile: state.discardPile.map(convert),
        lastSpectralSummary: `Changed hand to ${suit}`,
      };
    }
    case "all_one_rank_minus_hand": {
      if (!effectiveHand.length) return state;
      const rank = pickRandom(createStandardDeck(), rng).rank;
      const convert = (c: Card) => effectiveHandIds.has(c.id) ? { ...c, rank } : c;
      return {
        ...state,
        consumables,
        hand: state.hand.map(convert),
        drawPile: state.drawPile.map(convert),
        discardPile: state.discardPile.map(convert),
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
      const eternals = state.jokers.filter((j) => j !== target && j.eternal);
      const jokers: Joker[] = copy
        ? [target, ...eternals, { ...target, instanceId: target.instanceId + "-ankh", edition: target.edition === "negative" ? "base" : target.edition }]
        : [{ ...target, edition: "polychrome" }, ...eternals];
      return {
        ...state, consumables, jokers,
        lastSpectralSummary: (copy ? `Copied ${name}` : `Added Polychrome to ${name}`) +
          (state.jokers.length - eternals.length > 1 ? ", destroyed other Jokers" : ""),
      };
    }
  }
}
