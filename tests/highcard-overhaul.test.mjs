import assert from "node:assert/strict";
import test from "node:test";
import { BOSS_BLINDS, JOKER_DEFS } from "../app/highcard/engine/content.ts";
import { formatMult, formatScore } from "../app/highcard/engine/format.ts";
import { getEligibleVouchers, rollPackChoices, rollShopPacks, VOUCHER_DEFS } from "../app/highcard/engine/packs.ts";
import {
  applySpectralEffect,
  applyTarotCard,
  buyShopItem,
  buyVoucher,
  canRerollBoss,
  createRun,
  getBossDescription,
  getMaxJokers,
  getOrbitalHand,
  nextRound,
  playSelectedHand,
  rerollBossBlind,
  selectBlind,
  shiftPendingTagPack,
  skipBlind,
  usePlanetCard,
} from "../app/highcard/engine/run.ts";
import { evaluateEndOfRound, getCopyCompatibility, scoreHand } from "../app/highcard/engine/scoring.ts";
import { TAROT_DEFS } from "../app/highcard/engine/shop.ts";
import { SPECTRAL_DEFS } from "../app/highcard/engine/spectral.ts";
import { getEligibleTags, TAG_DEFS } from "../app/highcard/engine/tags.ts";
import { recordRunProgress } from "../app/highcard/storage.ts";

test("formatScore exponentiates starting at e11", () => {
  assert.equal(formatScore(99_999_999_999), "99,999,999,999");
  assert.equal(formatScore(100_000_000_000), "1.00e11");
  assert.equal(formatScore(1.5e12), "1.50e12");
  assert.equal(formatMult(2.5), "2.5");
  assert.equal(formatMult(1e11), "1.00e11");
});

test("catalogs match target counts: 22 Tarots, 18 Spectrals, 24 Tags (15 Ante 1), 32 Vouchers, 28 Bosses (5 finishers)", () => {
  assert.equal(TAROT_DEFS.length, 22);
  assert.equal(SPECTRAL_DEFS.length, 18);
  assert.equal(SPECTRAL_DEFS.find((s) => s.spectralId === "soul")?.secret, true);
  assert.equal(SPECTRAL_DEFS.find((s) => s.spectralId === "black_hole")?.secret, true);

  assert.equal(Object.keys(TAG_DEFS).length, 24);
  assert.equal(getEligibleTags(1).length, 15);
  assert.equal(getEligibleTags(2).length, 24);

  assert.equal(Object.keys(VOUCHER_DEFS).length, 32);
  assert.equal(getEligibleVouchers([]).length, 16);
  const withOverstock = getEligibleVouchers(["overstock"]);
  assert.equal(withOverstock.some((v) => v.id === "overstock_plus"), true);
  assert.equal(getEligibleVouchers([]).some((v) => v.id === "overstock_plus"), false);

  const bosses = Object.values(BOSS_BLINDS);
  assert.equal(bosses.length, 28);
  assert.equal(bosses.filter((b) => b.finisher).length, 5);
  assert.equal(Object.values(JOKER_DEFS).length, 90);
  assert.equal(Object.values(JOKER_DEFS).filter((j) => j.rarity === "legendary").length, 5);
});

test("The Ox keeps the hand that led at ante start when another hand overtakes it", () => {
  const run = createRun(5);
  assert.equal(run.oxHandId, "high_card");
  const small = nextRound({ ...run, ante: 5, blind: "boss", phase: "shop", handCounts: { flush: 1 } });
  assert.equal(small.bossBlind, "the_ox");
  assert.equal(small.oxHandId, "flush");
  assert.equal(getBossDescription("the_ox", small.oxHandId), "Playing Flush sets money to $0.");

  let playing = selectBlind(small);
  for (let i = 0; i < 2; i++) playing = playSelectedHand(playing, [playing.hand[0].id]);
  assert.equal(playing.handCounts.high_card, 2);
  const big = nextRound({ ...playing, phase: "shop" });
  const boss = selectBlind(nextRound({ ...big, phase: "shop" }));
  assert.equal(boss.oxHandId, "flush");
  assert.equal(playSelectedHand(boss, [boss.hand[0].id]).money, boss.money);
  const flush = run.drawPile.filter((card) => card.suit === "hearts" && [2, 4, 6, 8, 10].includes(card.rank));
  assert.equal(playSelectedHand({ ...boss, hand: flush }, flush.map((card) => card.id)).money, 0);
});

test("Mime retriggers Gold cards and Blue seals left-to-right at end of round", () => {
  const heldCards = [
    { id: "c1", suit: "hearts", rank: 10, enhancement: "gold", edition: "base", seal: "none" },
    { id: "c2", suit: "spades", rank: 9, enhancement: "none", edition: "base", seal: "blue" },
  ];
  const jokers = [
    { instanceId: "j-mime", id: "mime", edition: "base", sellValue: 2 },
    { instanceId: "j-bp", id: "blueprint", edition: "base", sellValue: 5 },
  ];
  // Mime alone: Gold triggers twice (+$6), Blue seal triggers twice
  const resMime = evaluateEndOfRound({ heldCards, jokers: [jokers[0]] });
  assert.equal(resMime.moneyEarned, 6);
  assert.equal(resMime.blueSealTriggers.length, 2);

  // Blueprint to the left of Mime: Mime triggers twice -> 3 total triggers each!
  const resBpMime = evaluateEndOfRound({ heldCards, jokers: [jokers[1], jokers[0]] });
  assert.equal(resBpMime.moneyEarned, 9);
  assert.equal(resBpMime.blueSealTriggers.length, 3);
});

test("Blueprint and Brainstorm compatibility accurately flags compatible vs incompatible", () => {
  const compatible = getCopyCompatibility(
    [
      { instanceId: "bp", id: "blueprint", edition: "base", sellValue: 5 },
      { instanceId: "j", id: "joker", edition: "base", sellValue: 1 },
    ],
    0,
  );
  assert.equal(compatible, "compatible");

  const incompatiblePassive = getCopyCompatibility(
    [
      { instanceId: "bp", id: "blueprint", edition: "base", sellValue: 5 },
      { instanceId: "g", id: "golden_joker", edition: "base", sellValue: 2 },
    ],
    0,
  );
  assert.equal(incompatiblePassive, "incompatible");

  const incompatibleEmpty = getCopyCompatibility(
    [{ instanceId: "bp", id: "blueprint", edition: "base", sellValue: 5 }],
    0,
  );
  assert.equal(incompatibleEmpty, "incompatible");
});

test("Negative edition adds Joker slot capacity", () => {
  const base = createRun("NEG-TEST");
  assert.equal(getMaxJokers(base), 5);
  const withNeg = {
    ...base,
    jokers: [{ instanceId: "n1", id: "joker", edition: "negative", sellValue: 2 }],
  };
  assert.equal(getMaxJokers(withNeg), 6);
});

test("Planet cards can be used on Blind Defeated (round_eval) screen", () => {
  let state = selectBlind(createRun("PLANET-EVAL"));
  state = {
    ...state,
    phase: "round_eval",
    roundPayout: { base: 4, unusedHands: 2, interest: 0, heldGold: 0, total: 6 },
    consumables: [{ kind: "planet", id: "p-pair", handId: "pair", name: "Mercury", cost: 3, secret: false }],
  };
  const updated = usePlanetCard(state, "pair");
  assert.equal(updated.handLevels.pair, 2);
  assert.equal(updated.consumables.length, 0);
});

test("Overstock immediately adds +1 shop offer and refills purchased slot in the same shop", () => {
  let state = createRun("OVERSTOCK-TEST");
  state = {
    ...state,
    phase: "shop",
    money: 100,
    ownedVouchers: [],
    shopVoucher: "overstock",
    shop: {
      offers: [
        { kind: "planet", id: "o1", handId: "pair", name: "Mercury", cost: 3, secret: false },
        { kind: "planet", id: "o2", handId: "flush", name: "Jupiter", cost: 3, secret: false },
      ],
      rerolls: 0,
      paidRerolls: 0,
    },
  };
  const afterBuyVoucher = buyVoucher(state, "overstock");
  assert.equal(afterBuyVoucher.shop?.offers.length, 3);
  assert.equal(afterBuyVoucher.shop?.refillSlots, true);

  const afterBuyItem = buyShopItem(afterBuyVoucher, "o1");
  assert.equal(afterBuyItem.shop?.offers.length, 3);
});

test("The Soul spectral card grants a Legendary Joker and Triboulet doubles K/Q", () => {
  const base = createRun("SOUL-TEST");
  const withLeg = applySpectralEffect(base, "soul");
  assert.equal(withLeg.jokers.length, 1);
  assert.equal(JOKER_DEFS[withLeg.jokers[0].id].rarity, "legendary");

  const scored = scoreHand({
    playedCards: [{ id: "k1", suit: "spades", rank: 13, enhancement: "none", edition: "base", seal: "none" }],
    heldCards: [],
    jokers: [{ instanceId: "trib", id: "triboulet", edition: "base", sellValue: 10 }],
    handLevels: base.handLevels,
  });
  assert.ok(scored.steps.some((s) => s.kind === "x_mult" && s.value === 2));
});

test("Spectral pack rolls 2 distinct spectral cards", () => {
  const choices = rollPackChoices("SPEC-PACK", "spectral");
  assert.equal(choices.length, 2);
  assert.ok(choices.every((c) => "kind" in c && c.kind === "spectral"));
});

test("Gold card money is paid BEFORE end-of-round interest calculation", () => {
  let state = selectBlind(createRun("GOLD-INTEREST"));
  // Start with $3 and 1 held Gold card (+$3) -> $6 before interest -> $1 interest!
  state = {
    ...state,
    money: 3,
    roundScore: state.target - 1,
    hand: [
      { id: "play-a", suit: "spades", rank: 14, enhancement: "none", edition: "base", seal: "none" },
      { id: "hold-g", suit: "hearts", rank: 2, enhancement: "gold", edition: "base", seal: "none" },
    ],
  };
  const won = playSelectedHand(state, ["play-a"]);
  assert.equal(won.phase, "round_eval");
  assert.equal(won.money, 6);
  assert.equal(won.roundPayout?.interest, 1);
  const afterShop = nextRound(won);
  assert.equal(afterShop.phase, "shop");
  assert.equal(afterShop.money, 6 + (won.roundPayout?.total ?? 0));
});

test("Spectral packs appear much less frequently than other packs", () => {
  let spectralCount = 0;
  let arcanaCount = 0;
  const trials = 400;
  for (let i = 0; i < trials; i++) {
    const packs = rollShopPacks(`pack-freq-${i}`);
    if (packs.some((p) => p.kind === "spectral")) spectralCount++;
    if (packs.some((p) => p.kind === "arcana")) arcanaCount++;
  }
  assert.ok(spectralCount < arcanaCount / 2, `expected spectral (${spectralCount}) < arcana/2 (${arcanaCount / 2})`);
});

test("Face-down boss blinds (The House, The Mark, The Fish) draw cards face down", () => {
  const house = selectBlind({ ...createRun("HOUSE-TEST"), blind: "boss", bossBlind: "the_house" });
  assert.ok(house.hand.length > 0 && house.hand.every((c) => c.faceDown === true));

  const mark = selectBlind({ ...createRun("MARK-TEST"), blind: "boss", bossBlind: "the_mark" });
  for (const c of mark.hand) {
    if (c.rank >= 11 && c.rank <= 13) assert.equal(c.faceDown, true);
    else assert.ok(!c.faceDown);
  }

  const fishStart = selectBlind({ ...createRun("FISH-TEST"), blind: "boss", bossBlind: "the_fish" });
  assert.ok(fishStart.hand.every((c) => !c.faceDown));
  const playedId = fishStart.hand[0].id;
  const fishAfter = playSelectedHand({ ...fishStart, target: 999_999 }, [playedId]);
  const newlyDrawn = fishAfter.hand.filter((c) => !fishStart.hand.some((prev) => prev.id === c.id));
  assert.equal(newlyDrawn.length, 1);
  assert.equal(newlyDrawn[0].faceDown, true);
});

test("Crimson Heart disables one joker and scoring ignores it", () => {
  const base = createRun("CH-TEST");
  const withJokers = {
    ...base,
    blind: "boss",
    bossBlind: "crimson_heart",
    jokers: [
      { instanceId: "j1", id: "joker", edition: "base", sellValue: 1 },
      { instanceId: "j2", id: "joker", edition: "base", sellValue: 1 },
    ],
  };
  const started = selectBlind(withJokers);
  const disabledCount = started.jokers.filter((j) => j.disabled).length;
  assert.equal(disabledCount, 1);

  const scored = scoreHand({
    playedCards: [{ id: "a1", suit: "spades", rank: 14, enhancement: "none", edition: "base", seal: "none" }],
    heldCards: [],
    jokers: started.jokers,
    handLevels: started.handLevels,
    bossBlind: "crimson_heart",
  });
  const jokerSteps = scored.steps.filter((s) => s.source === "joker" && s.kind === "mult");
  assert.equal(jokerSteps.length, 1);
});

test("Director's Cut allows rerolling Boss Blind once per Ante and Retcon unlimited", () => {
  const dcRun = {
    ...createRun("DC-TEST"),
    money: 30,
    ownedVouchers: ["directors_cut"],
  };
  assert.equal(canRerollBoss(dcRun), true);
  const rerolled = rerollBossBlind(dcRun);
  assert.notEqual(rerolled.bossBlind, dcRun.bossBlind);
  assert.equal(rerolled.money, 20);
  assert.equal(canRerollBoss(rerolled), false);

  const retconRun = { ...rerolled, ownedVouchers: ["directors_cut", "retcon"] };
  assert.equal(canRerollBoss(retconRun), true);
  const rerolled2 = rerollBossBlind(retconRun);
  assert.notEqual(rerolled2.bossBlind, retconRun.bossBlind);
  assert.equal(rerolled2.money, 10);
});

test("Pack skip tags queue immediately in pendingTagPacks and Orbital matches preview", () => {
  const charmRun = { ...createRun("CHARM-SKIP"), smallTag: "charm" };
  const skipped = skipBlind(charmRun);
  assert.equal(skipped.pendingTagPacks?.length, 1);
  assert.equal(skipped.pendingTagPacks[0].name, "Mega Arcana Pack");
  assert.equal(skipped.pendingTags?.includes("charm"), false);
  const shifted = shiftPendingTagPack(skipped);
  assert.equal(shifted.pendingTagPacks?.length, 0);

  const orbitalRun = { ...createRun("ORBITAL-SKIP"), ante: 2, smallTag: "orbital" };
  const expectedHand = getOrbitalHand(orbitalRun, "small");
  const skippedOrbital = skipBlind(orbitalRun);
  assert.equal(skippedOrbital.handLevels[expectedHand], 4);
});

test("Immolate destroys 5 cards from visible pack hand when state.hand is empty", () => {
  const base = createRun("IMMOLATE-PACK");
  const packCards = base.drawPile.slice(0, 8);
  const packIds = packCards.map((c) => c.id);
  const result = applySpectralEffect({ ...base, phase: "shop", hand: [] }, "immolate", [], undefined, packIds);
  const remainingPackIds = packIds.filter((id) => result.drawPile.some((c) => c.id === id));
  assert.equal(packIds.length - remainingPackIds.length, 5);
  assert.equal(result.money, base.money + 20);
});

test("applyTarotCard with allowAnyPile modifies cards outside playing phase", () => {
  const base = { ...createRun("TAROT-PACK"), phase: "shop", hand: [] };
  const target = base.drawPile[0];
  const empress = { ...TAROT_DEFS.find((t) => t.tarotId === "empress"), kind: "tarot", id: "t-emp" };
  const next = applyTarotCard(base, empress, [target.id], { allowAnyPile: true });
  assert.equal(next.drawPile[0].enhancement, "mult");
});

test("recordRunProgress ignores seeded runs", () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const seeded = createRun("CUSTOM", { seeded: true });
  const stats = recordRunProgress({ ...seeded, ante: 8 }, { won: true, isNewRun: true }, mockStorage);
  assert.equal(stats.bestAnte, 0);
  assert.equal(stats.wins, 0);
  assert.equal(stats.runsPlayed, 0);
});
