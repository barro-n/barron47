import assert from "node:assert/strict";
import test from "node:test";
import { createInitialHandLevels, DECK_DEFS, getBaseAnteTarget, JOKER_DEFS } from "../app/highcard/engine/content.ts";
import { evaluateHand } from "../app/highcard/engine/hands.ts";
import { rollPackChoices, rollShopPacks } from "../app/highcard/engine/packs.ts";
import {
  activeBoss,
  addCardToDeck,
  applyPackPlanet,
  applySpectralEffect,
  applyTarotCard,
  buyVoucher,
  createRun,
  discardSelected,
  getBaseDiscards,
  getBaseHands,
  getMaxConsumables,
  getMaxHandSize,
  getMaxJokers,
  getOrbitalHand,
  nextRound,
  playSelectedHand,
  rerollShop,
  selectBlind,
  sellJoker,
  skipBlind,
} from "../app/highcard/engine/run.ts";
import { getCopyCompatibility, scoreHand } from "../app/highcard/engine/scoring.ts";
import { EDITION_COST, getRerollCost, PLANET_DEFS, rollShopOffers, TAROT_DEFS } from "../app/highcard/engine/shop.ts";

const card = (id, rank, suit, extra = {}) => ({
  id,
  rank,
  suit,
  enhancement: "none",
  edition: "base",
  seal: "none",
  ...extra,
});

const joker = (instanceId, id, edition = "base") => ({
  instanceId,
  id,
  edition,
  sellValue: 3,
});

test("polychrome joker edition triggers after its main effect", () => {
  const result = scoreHand({
    playedCards: [card("c1", 2, "spades")],
    heldCards: [],
    jokers: [joker("j1", "gros_michel", "polychrome")],
    handLevels: createInitialHandLevels(),
  });
  // High Card Lv.1: 5 Chips, 1 Mult. Gros Michel +15 Mult -> 16, then Polychrome X1.5 -> 24.
  assert.equal(result.mult, 24);
  assert.equal(result.total, (5 + 2) * 24);
});

test("observatory voucher applies X1.5 mult for each matching held planet", () => {
  const result = scoreHand({
    playedCards: [card("c1", 14, "hearts")],
    heldCards: [],
    jokers: [],
    handLevels: createInitialHandLevels(),
    observatoryHandIds: ["high_card", "high_card", "pair"],
  });
  // High Card Lv.1: 1 Mult * 1.5 * 1.5 = 2.25
  assert.equal(result.mult, 2.25);
});

test("blueprint can copy perkeo when leaving shop", () => {
  const bp = joker("bp", "blueprint");
  const pk = joker("pk", "perkeo");
  assert.equal(getCopyCompatibility([bp, pk], 0), "compatible");

  const planet = { ...PLANET_DEFS[0], kind: "planet", id: "p1" };
  let state = createRun("PERKEO-COPY");
  state = {
    ...state,
    phase: "shop",
    jokers: [bp, pk],
    consumables: [planet],
    shop: { offers: [], packs: [], rerolls: 0, paidRerolls: 0 },
  };
  const left = nextRound(state);
  assert.equal(left.consumables.filter((c) => c.negative).length, 2);
});

test("hieroglyph and petroglyph reduce ante and hands/discards", () => {
  let state = createRun("VOUCHER-ANTE");
  state = {
    ...state,
    phase: "shop",
    ante: 3,
    money: 50,
    shop: { offers: [], packs: [], rerolls: 0, paidRerolls: 0 },
  };
  const baseHands = getBaseHands(state);
  const baseDiscards = getBaseDiscards(state);

  state = buyVoucher(state, "hieroglyph");
  assert.equal(state.ante, 2);
  assert.equal(getBaseHands(state), baseHands - 1);

  state = buyVoucher(state, "petroglyph");
  assert.equal(state.ante, 1);
  assert.equal(getBaseDiscards(state), baseDiscards - 1);
});

test("telescope guarantees most-played hand in celestial pack and omen_globe can roll spectrals", () => {
  const celestial = rollPackChoices("TEL-1", "celestial", {
    choiceCount: 3,
    mostPlayedHand: "flush",
    vouchers: ["telescope"],
  });
  assert.equal(celestial[0]?.kind, "planet");
  assert.equal(celestial[0]?.handId, "flush");

  let sawSpectral = false;
  for (let i = 0; i < 20; i++) {
    const arcana = rollPackChoices(`OMEN-${i}`, "arcana", {
      choiceCount: 5,
      vouchers: ["omen_globe"],
    });
    if (arcana.some((c) => c.kind === "spectral" && c.spectralId !== "soul")) {
      sawSpectral = true;
      break;
    }
  }
  assert.equal(sawSpectral, true);
});

test("rollPackChoices respects Mega pack choiceCount and Buffoon edition cost", () => {
  const megaArcana = rollPackChoices("MEGA-ARC", "arcana", { choiceCount: 5 });
  assert.equal(megaArcana.length, 5);

  const buffoon = rollPackChoices("BUFF-ED", "buffoon", { choiceCount: 4 });
  assert.equal(buffoon.length, 4);
  for (const offer of buffoon) {
    assert.equal(offer.kind, "joker");
    assert.equal(offer.cost, JOKER_DEFS[offer.jokerId].cost + EDITION_COST[offer.edition]);
  }
});

test("d6 tag starts shop rerolls at $0 and scales $0 -> $1 -> $2", () => {
  let state = createRun("D6-TAG");
  state = { ...state, smallTag: "d6", money: 20 };
  state = skipBlind(state);
  assert.equal(state.freeRerolls, 0);
  // Advance into shop by beating Big Blind quickly
  state = selectBlind(state);
  state = { ...state, roundScore: state.target };
  const won = playSelectedHand(state, [state.hand[0].id]);
  let shop = nextRound(won);
  assert.equal(shop.phase, "shop");
  assert.equal(shop.shop?.d6Active, true);
  assert.equal(getRerollCost(shop.shop.paidRerolls, 0, shop.shop.d6Active ? 0 : 5), 0);

  shop = rerollShop(shop);
  assert.equal(shop.money, won.money + won.roundPayout.total);
  assert.equal(getRerollCost(shop.shop.paidRerolls, 0, shop.shop.d6Active ? 0 : 5), 1);

  shop = rerollShop(shop);
  assert.equal(shop.money, won.money + won.roundPayout.total - 1);
  assert.equal(getRerollCost(shop.shop.paidRerolls, 0, shop.shop.d6Active ? 0 : 5), 2);
});

test("handy tag pays $0 with 0 hands played and coupon tag consumes 1 stack per shop", () => {
  let state = createRun("HANDY-ZERO");
  state = { ...state, smallTag: "handy", money: 4 };
  state = skipBlind(state);
  assert.equal(state.money, 4);

  let couponState = createRun("COUPON-STACK");
  couponState = {
    ...couponState,
    phase: "round_eval",
    pendingTags: ["coupon", "coupon"],
    roundPayout: { base: 4, unusedHands: 0, interest: 0, heldGold: 0, total: 4 },
  };
  const shop = nextRound(couponState);
  assert.equal(shop.phase, "shop");
  assert.equal(shop.pendingTags?.filter((t) => t === "coupon").length, 1);
});

test("getOrbitalHand varies by copy index for double tag", () => {
  const base = createRun("ORBITAL-DBL");
  const hands = new Set([0, 1, 2, 3, 4].map((i) => getOrbitalHand(base, "small", i)));
  assert.ok(hands.size > 1);
});

test("oops_all_6s doubles wheel of fortune odds in run.ts", () => {
  const wheel = TAROT_DEFS.find((t) => t.tarotId === "wheel_of_fortune");
  let hits = 0;
  for (let i = 0; i < 40; i++) {
    let state = createRun(`OOPS-WHEEL-${i}`);
    state = {
      ...state,
      phase: "shop",
      jokers: [joker("o1", "oops_all_6s"), joker("j2", "joker")],
      consumables: [{ ...wheel, kind: "tarot", id: "w1" }],
      shop: { offers: [], packs: [], rerolls: 0, paidRerolls: 0 },
    };
    const next = applyTarotCard(state, "w1");
    if (next.jokers.some((j) => j.edition !== "base")) hits++;
  }
  assert.ok(hits > 12, `expected ~50% hit rate with Oops, got ${hits}/40`);
});

test("the_ox uses ante-start oxHandId and ectoplasm escalates penalty", () => {
  let state = createRun("OX-LOCK");
  state = selectBlind(state);
  state = {
    ...state,
    blind: "boss",
    bossBlind: "the_ox",
    oxHandId: "pair",
    money: 25,
    handCounts: { pair: 2, flush: 5 },
    hand: [
      card("a1", 9, "spades"),
      card("a2", 9, "hearts"),
      card("a3", 2, "clubs"),
      card("a4", 4, "diamonds"),
      card("a5", 7, "spades"),
    ],
  };
  const afterOx = playSelectedHand(state, ["a1", "a2"]);
  assert.equal(afterOx.money, 0);

  let ecto = createRun("ECTO-SCALE");
  const startHandSize = getMaxHandSize(ecto);
  ecto = {
    ...ecto,
    phase: "playing",
    jokers: [joker("j1", "joker"), joker("j2", "banner"), joker("j3", "mystic_summit")],
    consumables: [
      { kind: "spectral", id: "s1", spectralId: "ectoplasm", name: "Ectoplasm", cost: 4, description: "" },
      { kind: "spectral", id: "s2", spectralId: "ectoplasm", name: "Ectoplasm", cost: 4, description: "" },
      { kind: "spectral", id: "s3", spectralId: "ectoplasm", name: "Ectoplasm", cost: 4, description: "" },
    ],
  };
  ecto = applySpectralEffect(ecto, "ectoplasm", [], "s1");
  assert.equal(getMaxHandSize(ecto), startHandSize - 1);
  ecto = applySpectralEffect(ecto, "ectoplasm", [], "s2");
  assert.equal(getMaxHandSize(ecto), startHandSize - 3);
  ecto = applySpectralEffect(ecto, "ectoplasm", [], "s3");
  // 8 - 1 - 2 - 3 = 2 (below old floor of 4)
  assert.equal(getMaxHandSize(ecto), startHandSize - 6);
});

test("selling golden_joker during round_eval removes its end-of-round bonus", () => {
  let state = createRun("SELL-EVAL");
  state = {
    ...state,
    phase: "round_eval",
    money: 10,
    jokers: [joker("gj", "golden_joker")],
    roundPayout: {
      base: 4,
      unusedHands: 2,
      interest: 2,
      heldGold: 0,
      jokerBonuses: [{ name: "Golden Joker", amount: 4 }],
      total: 12,
    },
  };
  const afterSell = sellJoker(state, "gj");
  assert.equal(afterSell.money, 13);
  assert.equal(afterSell.roundPayout.jokerBonuses, undefined);
  assert.equal(afterSell.roundPayout.total, 8);
});

test("rollShopPacks includes Jumbo/Mega variants with matching choiceCount, pickCount, and cost", () => {
  const seenVariants = new Set();
  for (let i = 0; i < 60; i++) {
    const packs = rollShopPacks(`PACK-VAR-${i}`);
    assert.equal(packs.length, 2);
    for (const pack of packs) {
      seenVariants.add(pack.variant);
      if (pack.variant === "jumbo") {
        assert.equal(pack.cost, 6);
        assert.equal(pack.pickCount, 1);
      } else if (pack.variant === "mega") {
        assert.equal(pack.cost, 8);
        assert.equal(pack.pickCount, 2);
      }
    }
  }
  assert.equal(seenVariants.has("normal"), true);
  assert.equal(seenVariants.has("jumbo"), true);
  assert.equal(seenVariants.has("mega"), true);
});

test("Black Hole spectral upgrades every poker hand by 1 level", () => {
  const state = createRun("BLACK-HOLE");
  const next = applySpectralEffect(state, "black_hole");
  for (const [handId, lv] of Object.entries(next.handLevels)) {
    assert.equal(lv, state.handLevels[handId] + 1);
  }
});

test("stickers: eternal blocks sell & Ankh destruction, perishable disables after 5 rounds, rental charges $3", () => {
  const offers = Array.from({ length: 40 }, (_, i) => rollShopOffers(`GOLD-STICKER-${i}`, { stake: "gold" })).flat();
  const jokerOffers = offers.filter((o) => o.kind === "joker");
  assert.ok(jokerOffers.some((j) => j.eternal));
  assert.ok(jokerOffers.some((j) => j.perishable && j.perishTally === 5));
  assert.ok(jokerOffers.some((j) => j.rental && j.cost === 1));

  let state = createRun("STICKER-MECH", { stake: "gold" });
  state = selectBlind(state);
  const etJoker = { ...joker("ej", "joker"), eternal: true };
  const perishJoker = { ...joker("pj", "banner"), perishable: true, perishTally: 1 };
  const rentJoker = { ...joker("rj", "mystic_summit"), rental: true };
  state = {
    ...state,
    money: 10,
    roundScore: state.target,
    jokers: [etJoker, perishJoker, rentJoker],
  };

  // Eternal cannot be sold
  assert.equal(sellJoker(state, "ej").jokers.length, 3);

  // Ankh preserves eternal jokers
  const afterAnkh = applySpectralEffect(state, "ankh");
  assert.ok(afterAnkh.jokers.some((j) => j.instanceId === "ej"));

  // Beating blind deducts $3 rental and disables perishable when perishTally hits 0
  const won = playSelectedHand(state, [state.hand[0].id]);
  assert.equal(won.money, 7);
  const pAfter = won.jokers.find((j) => j.instanceId === "pj");
  assert.equal(pAfter?.perishTally, 0);
  assert.equal(pAfter?.disabled, true);
});

test("all 15 decks are defined and the 8 new decks apply their effects", () => {
  assert.equal(Object.keys(DECK_DEFS).length, 15);

  const magic = createRun("DECK-MAGIC", { deck: "magic" });
  assert.ok(magic.ownedVouchers.includes("crystal_ball"));
  assert.equal(magic.consumables.filter((c) => c.kind === "tarot" && c.tarotId === "fool").length, 2);

  const nebula = createRun("DECK-NEBULA", { deck: "nebula" });
  assert.ok(nebula.ownedVouchers.includes("telescope"));
  assert.equal(getMaxConsumables(nebula), 1);

  const ghost = createRun("DECK-GHOST", { deck: "ghost" });
  assert.equal(ghost.consumables[0]?.kind, "spectral");
  assert.equal(ghost.consumables[0]?.spectralId, "hex");
  const ghostShop = Array.from({ length: 30 }, (_, i) => rollShopOffers(`GHOST-${i}`, { spectralRate: 2 })).flat();
  assert.ok(ghostShop.some((o) => o.kind === "spectral"));

  const zodiac = createRun("DECK-ZODIAC", { deck: "zodiac" });
  assert.ok(zodiac.ownedVouchers.includes("tarot_merchant"));
  assert.ok(zodiac.ownedVouchers.includes("planet_merchant"));
  assert.ok(zodiac.ownedVouchers.includes("overstock"));

  const painted = createRun("DECK-PAINTED", { deck: "painted" });
  assert.equal(getMaxHandSize(painted), 10);
  assert.equal(getMaxJokers(painted), 4);

  let anaglyph = createRun("DECK-ANAGLYPH", { deck: "anaglyph" });
  anaglyph = selectBlind(anaglyph);
  anaglyph = { ...anaglyph, blind: "boss", roundScore: anaglyph.target };
  const anaWon = playSelectedHand(anaglyph, [anaglyph.hand[0].id]);
  assert.ok(anaWon.pendingTags?.includes("double"));

  const plasma = createRun("DECK-PLASMA", { deck: "plasma" });
  const red = createRun("DECK-PLASMA", { deck: "red" });
  assert.equal(plasma.target, red.target * 2);
  const plasmaScore = scoreHand({
    playedCards: [card("c1", 14, "spades")],
    heldCards: [],
    jokers: [joker("j1", "joker")],
    handLevels: createInitialHandLevels(),
    plasmaDeck: true,
  });
  // High Card Lv.1 + Ace(11) = 16 Chips; Mult 1 + Joker(4) = 5 Mult -> balanced to floor((16+5)/2) = 10 -> 100
  assert.equal(plasmaScore.chips, 10);
  assert.equal(plasmaScore.mult, 10);
  assert.equal(plasmaScore.total, 100);

  const erratic = createRun("DECK-ERRATIC", { deck: "erratic" });
  assert.equal(erratic.drawPile.length, 52);
  const aceCount = erratic.drawPile.filter((c) => c.rank === 14).length;
  const spadeCount = erratic.drawPile.filter((c) => c.suit === "spades").length;
  assert.ok(aceCount !== 4 || spadeCount !== 13);
});

test("getBaseAnteTarget handles Ante 0 and Balatro Endless Ante 9+ scaling", () => {
  assert.equal(getBaseAnteTarget(0), 100);
  assert.equal(getBaseAnteTarget(9), 110000);
  assert.equal(getBaseAnteTarget(10), 560000);
});

test("Wave 2 Jokers: Smeared, Pareidolia, Hanging Chad, Gemstones, Bull, Bootstraps, Blue Joker, Stencil, Misprint", () => {
  // Smeared Joker makes mixed Hearts/Diamonds a Flush
  const smearedEval = evaluateHand(
    [
      card("c1", 2, "hearts"),
      card("c2", 5, "diamonds"),
      card("c3", 7, "hearts"),
      card("c4", 9, "diamonds"),
      card("c5", 11, "hearts"),
    ],
    { smeared: true },
  );
  assert.equal(smearedEval.handId, "flush");

  // Pareidolia triggers Scary Face on non-face ranks
  const pareiScore = scoreHand({
    playedCards: [card("c1", 2, "spades")],
    heldCards: [],
    jokers: [joker("p", "pareidolia"), joker("sf", "scary_face")],
    handLevels: createInitialHandLevels(),
  });
  // High Card (5 + 2) + Scary Face (30) = 37 Chips * 1 Mult
  assert.equal(pareiScore.chips, 37);

  // Hanging Chad retriggers first scoring card 2 additional times (3 total triggers)
  const chadScore = scoreHand({
    playedCards: [card("c1", 14, "spades"), card("c2", 4, "clubs")],
    heldCards: [],
    jokers: [joker("hc", "hanging_chad"), joker("ah", "arrowhead")],
    handLevels: createInitialHandLevels(),
  });
  // High Card Lv.1 (5) + 3 * (Ace 11 + Arrowhead 50) = 5 + 183 = 188
  assert.equal(chadScore.chips, 188);

  // Onyx Agate +7 Mult, Rough Gem +$1, Bloodstone X1.5 Mult (with Oops! All 6s -> guaranteed)
  const gemScore = scoreHand({
    playedCards: [
      card("c1", 2, "clubs"),
      card("c2", 4, "diamonds"),
      card("c3", 6, "hearts"),
      card("c4", 8, "spades"),
      card("c5", 10, "clubs"),
    ],
    heldCards: [],
    jokers: [
      joker("oa", "onyx_agate"),
      joker("rg", "rough_gem"),
      joker("bs", "bloodstone"),
      joker("oo", "oops_all_6s"),
      joker("sp", "splash"),
    ],
    handLevels: createInitialHandLevels(),
  });
  assert.equal(gemScore.moneyEarned, 1);
  // 2 clubs (+7) -> 8, 6 hearts (Bloodstone X1.5) -> 12, 10 clubs (+7) -> 19
  assert.equal(gemScore.mult, 19);

  // Bull, Bootstraps, Blue Joker, Stencil, Misprint
  const econScore = scoreHand({
    playedCards: [card("c1", 2, "spades")],
    heldCards: [],
    jokers: [
      joker("bu", "bull"),
      joker("bo", "bootstraps"),
      joker("bj", "blue_joker"),
      joker("st", "stencil"),
      joker("mi", "misprint"),
    ],
    handLevels: createInitialHandLevels(),
    money: 20,
    drawPileCount: 10,
    maxJokers: 6,
    rng: () => 0.5, // floor(0.5 * 24) = +12 Mult
  });
  // Chips: 5 + 2 + Bull(40) + Blue(20) = 67
  assert.equal(econScore.chips, 67);
  // Mult: (1 + Bootstraps(8)) * Stencil(2: 1 empty + 1 stencil) + Misprint(12) = 18 + 12 = 30
  assert.equal(econScore.mult, 30);
});

test("Wave 3 Jokers: Green Joker, Ride the Bus, Runner, Square, Spare Trousers, Constellation, Hologram, Glass, Lucky Cat, Steel, Card Sharp, Driver's License", () => {
  let state = createRun("WAVE3-RUN");
  state = selectBlind(state);
  state = {
    ...state,
    jokers: [
      joker("gj", "green_joker"),
      joker("rb", "ride_the_bus"),
      joker("ru", "runner"),
      joker("sq", "square_joker"),
      joker("st", "spare_trousers"),
      joker("co", "constellation"),
      joker("ho", "hologram"),
    ],
    hand: [
      card("c1", 2, "spades"),
      card("c2", 2, "hearts"),
      card("c3", 5, "clubs"),
      card("c4", 5, "diamonds"),
      card("c5", 13, "spades"),
    ],
  };

  // Play 4-card Two Pair (2,2,5,5) with no scoring face cards
  state = playSelectedHand(state, ["c1", "c2", "c3", "c4"]);
  assert.equal(state.jokers.find((j) => j.id === "green_joker")?.counter, 1);
  assert.equal(state.jokers.find((j) => j.id === "ride_the_bus")?.counter, 1);
  assert.equal(state.jokers.find((j) => j.id === "square_joker")?.counter, 4);
  assert.equal(state.jokers.find((j) => j.id === "spare_trousers")?.counter, 2);

  // Discard decrements Green Joker (min 0)
  state = discardSelected(state, [state.hand[0].id]);
  assert.equal(state.jokers.find((j) => j.id === "green_joker")?.counter, 0);

  // Playing a scoring face card resets Ride the Bus
  state = {
    ...state,
    hand: [card("f1", 13, "spades"), card("f2", 13, "hearts"), card("f3", 3, "clubs")],
  };
  state = playSelectedHand(state, ["f1", "f2"]);
  assert.equal(state.jokers.find((j) => j.id === "ride_the_bus")?.counter, 0);

  // Planet pack & addCardToDeck grow Constellation and Hologram
  state = applyPackPlanet(state, "pair", { ...PLANET_DEFS[1], kind: "planet", id: "p-pair" });
  state = addCardToDeck(state, card("extra", 14, "spades"));
  assert.equal(state.jokers.find((j) => j.id === "constellation")?.counter, 1);
  assert.equal(state.jokers.find((j) => j.id === "hologram")?.counter, 1);

  // Scoring Steel Joker, Card Sharp, Driver's License, Glass Joker, Lucky Cat
  const wave3Score = scoreHand({
    playedCards: [card("l1", 14, "spades", { enhancement: "lucky" })],
    heldCards: [],
    jokers: [
      joker("sj", "steel_joker"),
      joker("cs", "card_sharp"),
      joker("dl", "driver_license"),
      { ...joker("gl", "glass_joker"), counter: 1 },
      { ...joker("lc", "lucky_cat"), counter: 0 },
    ],
    handLevels: createInitialHandLevels(),
    steelCardCount: 5, // X2
    enhancedCardCount: 16, // X3
    roundHands: ["high_card"], // Card Sharp X3
    rng: () => 0.01, // Lucky hits (+20 Mult & +$20) -> Lucky Cat +1 -> X1.25
  });
  // Base 1 + Lucky 20 = 21. Steel X2 (42), Card Sharp X3 (126), Driver X3 (378), Glass X1.75 (661.5), Lucky Cat X1.25 (826.875)
  assert.equal(wave3Score.luckyTriggers, 1);
  assert.equal(wave3Score.mult, 826.875);
});

test("Wave 4 Jokers: Mr. Bones saves at >=25%, Luchador disables Boss, Diet Cola grants Double Tag, Showman allows duplicates", () => {
  // Mr. Bones saves when >= 25% target on last hand
  let boneState = createRun("BONES-SAVE");
  boneState = selectBlind(boneState);
  boneState = {
    ...boneState,
    handsRemaining: 1,
    roundScore: Math.ceil(boneState.target * 0.25),
    jokers: [joker("mb", "mr_bones")],
  };
  const saved = playSelectedHand(boneState, [boneState.hand[0].id]);
  assert.equal(saved.phase, "round_eval");
  assert.equal(saved.jokers.some((j) => j.id === "mr_bones"), false);

  // Luchador disables Boss Blind on sell; Diet Cola grants Double Tag on sell
  let utilState = createRun("UTIL-SELL");
  utilState = selectBlind(utilState);
  utilState = {
    ...utilState,
    blind: "boss",
    bossBlind: "the_plant",
    jokers: [joker("lu", "luchador"), joker("dc", "diet_cola")],
  };
  assert.equal(activeBoss(utilState), "the_plant");
  utilState = sellJoker(utilState, "lu");
  assert.equal(activeBoss(utilState), null);
  utilState = sellJoker(utilState, "dc");
  assert.ok(utilState.pendingTags?.includes("double"));

  // Showman allows owned jokers to appear in shop
  let sawDuplicate = false;
  for (let i = 0; i < 60; i++) {
    const offers = rollShopOffers(`SHOWMAN-${i}`, { ownedJokers: ["joker"], showman: true });
    if (offers.some((o) => o.kind === "joker" && o.jokerId === "joker")) {
      sawDuplicate = true;
      break;
    }
  }
  assert.equal(sawDuplicate, true);
});
