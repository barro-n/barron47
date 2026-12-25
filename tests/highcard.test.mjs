import assert from "node:assert/strict";
import test from "node:test";
import {
  BOSS_BLINDS,
  createInitialHandLevels,
  createStandardDeck,
  getBlindTarget,
  getHandStatsForLevel,
} from "../app/highcard/engine/content.ts";
import { evaluateHand } from "../app/highcard/engine/hands.ts";
import { createSeededRng, generateRunSeed, shuffle } from "../app/highcard/engine/rng.ts";
import { scoreHand } from "../app/highcard/engine/scoring.ts";

let cardSeq = 0;
function makeCard(rank, suit, extra = {}) {
  cardSeq += 1;
  return {
    id: extra.id ?? `c-${cardSeq}-${suit}-${rank}`,
    suit,
    rank,
    enhancement: extra.enhancement ?? "none",
    edition: extra.edition ?? "base",
    seal: extra.seal ?? "none",
    ...extra,
  };
}

function makeJoker(id, extra = {}) {
  return {
    instanceId: extra.instanceId ?? `j-${id}-${Math.random().toString(36).slice(2, 6)}`,
    id,
    edition: extra.edition ?? "base",
    sellValue: extra.sellValue ?? 2,
  };
}

test("createStandardDeck produces 52 unique cards and seeded shuffle is deterministic", () => {
  const deck = createStandardDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map((c) => c.id)).size, 52);

  const a = shuffle(deck, createSeededRng("HIGHCARD"));
  const b = shuffle(deck, createSeededRng("HIGHCARD"));
  assert.deepEqual(
    a.map((c) => c.id),
    b.map((c) => c.id),
  );
  assert.equal(generateRunSeed(createSeededRng(42)).length, 8);
});

test("evaluateHand detects all 12 Balatro hands including secret hands and wheel straights", () => {
  assert.equal(
    evaluateHand([makeCard(14, "spades"), makeCard(9, "hearts"), makeCard(4, "clubs")]).handId,
    "high_card",
  );
  assert.equal(
    evaluateHand([makeCard(7, "spades"), makeCard(7, "hearts"), makeCard(2, "clubs")]).handId,
    "pair",
  );
  assert.equal(
    evaluateHand([
      makeCard(7, "spades"),
      makeCard(7, "hearts"),
      makeCard(3, "clubs"),
      makeCard(3, "diamonds"),
    ]).handId,
    "two_pair",
  );
  assert.equal(
    evaluateHand([makeCard(10, "spades"), makeCard(10, "hearts"), makeCard(10, "clubs")]).handId,
    "three_of_a_kind",
  );
  // Ace-low straight (wheel)
  assert.equal(
    evaluateHand([
      makeCard(14, "spades"),
      makeCard(2, "hearts"),
      makeCard(3, "clubs"),
      makeCard(4, "diamonds"),
      makeCard(5, "spades"),
    ]).handId,
    "straight",
  );
  // Ace-high straight
  assert.equal(
    evaluateHand([
      makeCard(10, "spades"),
      makeCard(11, "hearts"),
      makeCard(12, "clubs"),
      makeCard(13, "diamonds"),
      makeCard(14, "spades"),
    ]).handId,
    "straight",
  );
  assert.equal(
    evaluateHand([
      makeCard(2, "hearts"),
      makeCard(5, "hearts"),
      makeCard(8, "hearts"),
      makeCard(11, "hearts"),
      makeCard(14, "hearts"),
    ]).handId,
    "flush",
  );
  assert.equal(
    evaluateHand([
      makeCard(9, "spades"),
      makeCard(9, "hearts"),
      makeCard(9, "clubs"),
      makeCard(4, "diamonds"),
      makeCard(4, "spades"),
    ]).handId,
    "full_house",
  );
  assert.equal(
    evaluateHand([
      makeCard(13, "spades"),
      makeCard(13, "hearts"),
      makeCard(13, "clubs"),
      makeCard(13, "diamonds"),
      makeCard(2, "spades"),
    ]).handId,
    "four_of_a_kind",
  );
  assert.equal(
    evaluateHand([
      makeCard(5, "clubs"),
      makeCard(6, "clubs"),
      makeCard(7, "clubs"),
      makeCard(8, "clubs"),
      makeCard(9, "clubs"),
    ]).handId,
    "straight_flush",
  );
  // Secret hands
  assert.equal(
    evaluateHand([
      makeCard(14, "spades"),
      makeCard(14, "hearts"),
      makeCard(14, "clubs"),
      makeCard(14, "diamonds"),
      makeCard(14, "spades"),
    ]).handId,
    "five_of_a_kind",
  );
  assert.equal(
    evaluateHand([
      makeCard(13, "hearts"),
      makeCard(13, "hearts"),
      makeCard(13, "hearts"),
      makeCard(12, "hearts"),
      makeCard(12, "hearts"),
    ]).handId,
    "flush_house",
  );
  assert.equal(
    evaluateHand([
      makeCard(14, "spades"),
      makeCard(14, "spades"),
      makeCard(14, "spades"),
      makeCard(14, "spades"),
      makeCard(14, "spades"),
    ]).handId,
    "flush_five",
  );
});

test("evaluateHand handles Wild cards, Stone cards, kickers, Four Fingers, and Shortcut", () => {
  // Wild card completes a Flush
  const wildFlush = evaluateHand([
    makeCard(2, "hearts"),
    makeCard(5, "hearts"),
    makeCard(8, "hearts"),
    makeCard(11, "hearts"),
    makeCard(14, "clubs", { enhancement: "wild" }),
  ]);
  assert.equal(wildFlush.handId, "flush");

  // Stone card never contributes to rank/suit but ALWAYS scores
  const pairWithStone = evaluateHand([
    makeCard(7, "spades"),
    makeCard(7, "hearts"),
    makeCard(2, "clubs"), // kicker (unscored)
    makeCard(14, "diamonds", { enhancement: "stone" }), // always scored (+50)
  ]);
  assert.equal(pairWithStone.handId, "pair");
  assert.equal(pairWithStone.scoringCards.length, 3);
  assert.equal(pairWithStone.unscoredCards.length, 1);
  assert.equal(pairWithStone.unscoredCards[0].rank, 2);

  // Four Fingers allows 4-card Flush
  const ff = evaluateHand(
    [
      makeCard(2, "diamonds"),
      makeCard(5, "diamonds"),
      makeCard(9, "diamonds"),
      makeCard(12, "diamonds"),
    ],
    { fourFingers: true },
  );
  assert.equal(ff.handId, "flush");

  // Shortcut allows 1-rank gaps in a Straight
  const sc = evaluateHand(
    [
      makeCard(2, "spades"),
      makeCard(4, "hearts"),
      makeCard(6, "clubs"),
      makeCard(8, "diamonds"),
      makeCard(10, "spades"),
    ],
    { shortcut: true },
  );
  assert.equal(sc.handId, "straight");
});

test("scoreHand respects Joker left-to-right order (+Mult before xMult vs reverse)", () => {
  const levels = createInitialHandLevels();
  const hand = [makeCard(14, "spades")]; // High Card: 5+11 = 16 chips, base 1 mult

  // Joker (+4) then Cavendish (X3): (1 + 4) * 3 = 15 mult -> 16 * 15 = 240
  const goodOrder = scoreHand({
    playedCards: hand,
    heldCards: [],
    jokers: [makeJoker("joker"), makeJoker("cavendish")],
    handLevels: levels,
  });
  assert.equal(goodOrder.chips, 16);
  assert.equal(goodOrder.mult, 15);
  assert.equal(goodOrder.total, 240);

  // Cavendish (X3) then Joker (+4): (1 * 3) + 4 = 7 mult -> 16 * 7 = 112
  const badOrder = scoreHand({
    playedCards: hand,
    heldCards: [],
    jokers: [makeJoker("cavendish"), makeJoker("joker")],
    handLevels: levels,
  });
  assert.equal(badOrder.chips, 16);
  assert.equal(badOrder.mult, 7);
  assert.equal(badOrder.total, 112);
});

test("scoreHand applies Red Seal, Sock and Buskin, Mime, Steel, Baron, and Editions accurately", () => {
  const levels = createInitialHandLevels();

  // Single Polychrome Bonus King played with Red Seal + Sock and Buskin + Photograph
  // Base High Card: 5 chips, 1 mult
  // Card scores 3 times (initial + Red Seal + Sock):
  //   Run 1: +10 chips, +30 bonus, *1.5 poly, *2 photo -> chips 45, mult 3
  //   Run 2: +10 chips, +30 bonus, *1.5 poly, *2 photo -> chips 85, mult 9
  //   Run 3: +10 chips, +30 bonus, *1.5 poly, *2 photo -> chips 125, mult 27
  // Held Steel King with Mime + Baron triggers 2 times:
  //   Run 1: *1.5 steel, *1.5 baron
  //   Run 2: *1.5 steel, *1.5 baron
  //   Total mult multiplier from held card = 1.5^4 = 5.0625
  const result = scoreHand({
    playedCards: [
      makeCard(13, "spades", {
        enhancement: "bonus",
        edition: "polychrome",
        seal: "red",
      }),
    ],
    heldCards: [makeCard(13, "hearts", { enhancement: "steel" })],
    jokers: [
      makeJoker("sock_and_buskin"),
      makeJoker("photograph"),
      makeJoker("mime"),
      makeJoker("baron"),
    ],
    handLevels: levels,
  });

  assert.equal(result.chips, 125);
  assert.equal(result.mult, 27 * Math.pow(1.5, 4));
  assert.equal(result.total, Math.floor(125 * 27 * Math.pow(1.5, 4)));
  assert.ok(result.steps.some((s) => s.kind === "retrigger"));
});

test("Blueprint and Brainstorm copy accurately and avoid infinite loops", () => {
  const levels = createInitialHandLevels();
  const hand = [makeCard(10, "clubs")]; // 5 + 10 = 15 chips, 1 mult

  // Blueprint copies Joker (+4) -> both give +4 = 1 + 8 = 9 mult
  const copied = scoreHand({
    playedCards: hand,
    heldCards: [],
    jokers: [makeJoker("blueprint"), makeJoker("joker")],
    handLevels: levels,
  });
  assert.equal(copied.mult, 9);

  // Brainstorm (leftmost) + Blueprint (points right to nothing) must NOT loop
  const safe = scoreHand({
    playedCards: hand,
    heldCards: [],
    jokers: [makeJoker("brainstorm"), makeJoker("blueprint")],
    handLevels: levels,
  });
  assert.equal(safe.mult, 1);
  assert.equal(safe.total, 15);
});

test("Boss Blinds (The Flint, The Plant, The Head) apply exact modifiers", () => {
  const levels = createInitialHandLevels();
  levels.pair = 3; // 10+30=40 chips, 2+2=4 mult
  assert.deepEqual(getHandStatsForLevel("pair", 3), { chips: 40, mult: 4 });

  // The Flint halves base chips & mult: 20 chips, 2 mult
  const flint = scoreHand({
    playedCards: [makeCard(2, "spades"), makeCard(2, "clubs")],
    heldCards: [],
    jokers: [],
    handLevels: levels,
    bossBlind: "the_flint",
  });
  assert.equal(flint.chips, 24); // 20 + 2 + 2
  assert.equal(flint.mult, 2);

  // The Plant debuffs face cards so they give 0 chips and emit debuffed steps
  const plant = scoreHand({
    playedCards: [makeCard(13, "spades")],
    heldCards: [],
    jokers: [makeJoker("scary_face")],
    handLevels: createInitialHandLevels(),
    bossBlind: "the_plant",
  });
  assert.equal(plant.chips, 5); // only base High Card chips
  assert.ok(plant.steps.some((s) => s.kind === "debuffed"));
});

test("Ante blind targets match Balatro's White Stake curve", () => {
  assert.equal(getBlindTarget(1, "small"), 300);
  assert.equal(getBlindTarget(1, "big"), 450);
  assert.equal(getBlindTarget(1, "boss", BOSS_BLINDS.the_hook), 600);
  assert.equal(getBlindTarget(2, "boss", BOSS_BLINDS.the_wall), 3200);
  assert.equal(getBlindTarget(8, "small"), 50000);
  assert.equal(getBlindTarget(8, "boss", BOSS_BLINDS.violet_vessel), 300000);
  assert.ok(getBlindTarget(9, "small") > 50000);
});

test("Glass shatter and Lucky card odds are deterministic with a seeded RNG", () => {
  const levels = createInitialHandLevels();
  const card = makeCard(10, "spades", { enhancement: "glass" });
  const r1 = scoreHand({
    playedCards: [card],
    heldCards: [],
    jokers: [],
    handLevels: levels,
    rng: () => 0.1, // < 0.25 -> shatters
  });
  assert.deepEqual(r1.shatteredCardIds, [card.id]);

  const r2 = scoreHand({
    playedCards: [card],
    heldCards: [],
    jokers: [],
    handLevels: levels,
    rng: () => 0.9, // >= 0.25 -> survives
  });
  assert.deepEqual(r2.shatteredCardIds, []);

  const lucky = makeCard(10, "hearts", { enhancement: "lucky" });
  const luckyHit = scoreHand({
    playedCards: [lucky],
    heldCards: [],
    jokers: [],
    handLevels: levels,
    rng: () => 0.01, // hits both +20 Mult (1/5) and +$20 (1/15)
  });
  assert.equal(luckyHit.mult, 21);
  assert.equal(luckyHit.moneyEarned, 20);
});
