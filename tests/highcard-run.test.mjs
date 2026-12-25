import assert from "node:assert/strict";
import test from "node:test";
import { BOSS_BLINDS, createStandardDeck, getBlindTarget, HAND_TABLE, JOKER_DEFS } from "../app/highcard/engine/content.ts";
import { scoreHand } from "../app/highcard/engine/scoring.ts";
import { TUTORIAL_SEED } from "../app/highcard/tutorial.ts";
import {
  createRun,
  selectBlind,
  skipBlind,
  playSelectedHand,
  discardSelected,
  buyShopItem,
  rerollShop,
  sellJoker,
  reorderJokers,
  usePlanetCard,
  applyTarotCard,
  nextRound,
} from "../app/highcard/engine/run.ts";
import {
  calculateInterest,
  getRerollCost,
  getSellValue,
  PLANET_DEFS,
  rollShopOffers,
  TAROT_DEFS,
} from "../app/highcard/engine/shop.ts";

function cardIds(cards) {
  return cards.map((card) => card.id);
}

function allCards(state) {
  return [...state.drawPile, ...state.hand, ...state.discardPile];
}

function assertFullDeck(state) {
  assert.deepEqual(cardIds(allCards(state)).sort(), cardIds(createStandardDeck()).sort());
}

function startBoss(bossBlind, ante = BOSS_BLINDS[bossBlind].minAnte) {
  return selectBlind({
    ...createRun("boss-rules"),
    ante,
    blind: "boss",
    bossBlind,
    target: getBlindTarget(ante, "boss", BOSS_BLINDS[bossBlind]),
  });
}

function winSmallBlind(seed = "win") {
  const state = selectBlind(createRun(seed));
  const cards = createStandardDeck().slice(0, 5);
  const ids = new Set(cardIds(cards));
  const otherCards = allCards(state).filter((card) => !ids.has(card.id));
  const playing = {
    ...state,
    money: 17,
    hand: [...cards, ...otherCards.slice(0, 3)],
    drawPile: otherCards.slice(3),
  };
  return playSelectedHand(playing, cardIds(cards));
}

test("the tutorial deal teaches a discard, a winning flush, and a Joker purchase", () => {
  const dealt = selectBlind(createRun(TUTORIAL_SEED));
  assert.equal(dealt.hand.filter((card) => card.suit === "hearts").length, 4);
  const discard = dealt.hand.find((card) => card.suit !== "hearts");
  assert.ok(discard);
  const drawn = discardSelected(dealt, [discard.id]);
  const hearts = drawn.hand.filter((card) => card.suit === "hearts");
  assert.equal(hearts.length, 5);
  const won = playSelectedHand(drawn, cardIds(hearts));
  assert.equal(won.lastScoreResult?.hand.handId, "flush");
  assert.equal(won.phase, "round_eval");
  const shop = nextRound(won);
  const offer = shop.shop?.offers.find((item) => item.kind === "joker");
  assert.ok(offer);
  const purchased = buyShopItem(shop, offer.id);
  assert.equal(purchased.jokers[0]?.id, offer.jokerId);
});

test("run creation, blind dealing, and action replay are deterministic", () => {
  const start = createRun("same seed");
  assert.deepEqual(start, createRun("same seed"));
  assert.deepEqual(createRun(), createRun());
  assert.deepEqual([start.phase, start.ante, start.blind, start.target, start.money],
    ["blind_select", 1, "small", 300, 4]);
  assert.equal(start.drawPile.length, 52);
  assert.equal(start.hand.length, 0);
  assert.ok(Object.values(start.handLevels).every((level) => level === 1));

  const state = selectBlind(start);
  assert.deepEqual(state, selectBlind(structuredClone(start)));
  assert.notDeepEqual(state.hand, selectBlind(createRun("another seed")).hand);
  assert.equal(state.phase, "playing");
  assert.equal(state.handsRemaining, 4);
  assert.equal(state.discardsRemaining, 3);
  assert.equal(state.hand.length, 8);
  assert.equal(state.drawPile.length, 44);
  assertFullDeck(state);
  assert.strictEqual(selectBlind(state), state);
  assert.equal(start.drawPile.length, 52);

  const selection = cardIds(state.hand.slice(0, 2));
  const replay = (playing) => {
    const discarded = discardSelected(playing, selection);
    return playSelectedHand(discarded, cardIds(discarded.hand.slice(0, 3)));
  };
  assert.deepEqual(replay(state), replay(JSON.parse(JSON.stringify(state))));
});

test("discard refills the hand and recycles the discard pile after the draw pile empties", () => {
  const state = selectBlind(createRun("recycle"));
  const ids = cardIds(state.hand.slice(0, 5));
  const afterDiscard = discardSelected(state, ids);
  assert.deepEqual(cardIds(afterDiscard.hand), cardIds([...state.hand.slice(5), ...state.drawPile.slice(0, 5)]));
  assert.deepEqual(cardIds(afterDiscard.discardPile), ids);
  assert.equal(afterDiscard.discardsRemaining, 2);
  assertFullDeck(afterDiscard);

  const lowDraw = {
    ...state,
    drawPile: state.drawPile.slice(0, 1),
    discardPile: state.drawPile.slice(1),
  };
  const recycled = discardSelected(lowDraw, ids);
  assert.deepEqual(recycled.hand.slice(0, 4), [...state.hand.slice(5), ...lowDraw.drawPile]);
  assert.equal(recycled.hand.length, 8);
  assert.equal(recycled.discardPile.length, 0);
  assertFullDeck(recycled);
  assert.deepEqual(recycled, discardSelected(lowDraw, ids));
  assert.strictEqual(discardSelected(state, [ids[0], ids[0]]), state);
  assert.strictEqual(discardSelected(state, ["missing"]), state);
  assert.strictEqual(discardSelected(state, cardIds(state.hand.slice(0, 6))), state);
});

test("playing scores in hand order, replenishes cards, and exposes all scoring steps", () => {
  const state = selectBlind(createRun("play"));
  const playedCards = state.hand.slice(0, 2);
  const heldCards = state.hand.slice(2);
  const { jokers, handLevels, handsRemaining, discardsRemaining } = state;
  const expected = scoreHand({ playedCards, heldCards, jokers, handLevels, handsRemaining, discardsRemaining });
  const afterPlay = playSelectedHand(state, cardIds(playedCards).reverse());
  assert.deepEqual(afterPlay.lastScoreResult, expected);
  assert.equal(afterPlay.roundScore, expected.total);
  assert.equal(afterPlay.handsRemaining, 3);
  assert.equal(afterPlay.discardsRemaining, 3);
  assert.equal(afterPlay.hand.length, 8);
  assert.deepEqual(afterPlay.discardPile, playedCards);
  assertFullDeck(afterPlay);
  assert.strictEqual(playSelectedHand(state, []), state);
  assert.strictEqual(playSelectedHand(state, ["missing"]), state);
  assert.strictEqual(playSelectedHand(state, cardIds(state.hand.slice(0, 6))), state);
});

test("winning settles the payout once and advances from shop to the next blind", () => {
  const won = winSmallBlind();
  assert.equal(won.phase, "round_eval");
  assert.equal(won.lastScoreResult.hand.handId, "straight_flush");
  assert.ok(won.roundScore >= won.target);
  assert.equal(won.money, 17);
  assert.deepEqual(won.roundPayout, { base: 4, unusedHands: 3, interest: 3, heldGold: 0, total: 10 });

  const shop = nextRound(won);
  assert.equal(shop.phase, "shop");
  assert.equal(shop.money, 27);
  assert.equal(shop.shop.offers.length, 2);
  const big = nextRound(shop);
  assert.equal(big.phase, "blind_select");
  assert.equal(big.blind, "big");
  assert.equal(big.target, 450);
  assert.equal(big.money, 27);
  assert.equal(big.hand.length, 0);
  assertFullDeck(big);

  const playingBig = selectBlind({ ...big, handLevels: { ...big.handLevels, high_card: 100 } });
  const wonBig = playSelectedHand(playingBig, [playingBig.hand[0].id]);
  assert.equal(wonBig.roundPayout.base, 5);

  assert.deepEqual([-10, 0, 4, 5, 24, 25, 100].map((money) => calculateInterest(money)), [0, 0, 0, 1, 4, 5, 5]);
  assert.equal(calculateInterest(60, 10), 10);
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(getSellValue), [1, 1, 1, 1, 2, 4]);
});

test("shop rolls two deterministic offers with rarity and edition weights", () => {
  const first = rollShopOffers("inventory");
  assert.equal(first.length, 2);
  assert.deepEqual(first, rollShopOffers("inventory"));
  assert.notDeepEqual(first, rollShopOffers("different inventory"));

  const byRarity = { common: 0, uncommon: 0, rare: 0 };
  const editions = new Set();
  const kinds = new Set();
  for (let seed = 0; seed < 4000; seed++) {
    const offers = rollShopOffers(seed);
    assert.equal(offers.length, 2);
    assert.equal(new Set(offers.map(({ id }) => id)).size, 2);
    for (const offer of offers) {
      kinds.add(offer.kind);
      if (offer.kind === "joker") {
        byRarity[offer.rarity]++;
        editions.add(offer.edition);
        assert.equal(offer.rarity, JOKER_DEFS[offer.jokerId].rarity);
      }
      if (offer.kind === "planet") assert.equal(offer.secret, false);
    }
  }
  const total = Object.values(byRarity).reduce((sum, value) => sum + value, 0);
  for (const [rarity, weight] of Object.entries({ common: 0.7, uncommon: 0.25, rare: 0.05 })) {
    assert.ok(Math.abs(byRarity[rarity] / total - weight) < 0.025, rarity);
  }
  assert.deepEqual(kinds, new Set(["joker", "planet", "tarot"]));
  assert.deepEqual(editions, new Set(["base", "foil", "holographic", "polychrome"]));
});

test("rerolls scale per shop and skip tags award money or a free reroll", () => {
  const start = createRun("skip");
  const big = skipBlind(start);
  assert.equal(big.money, start.money + 5);
  assert.equal(big.blind, "big");
  const boss = skipBlind(big);
  assert.equal(boss.blind, "boss");
  assert.equal(boss.freeRerolls, 1);
  assert.strictEqual(skipBlind(boss), boss);
  assert.ok(BOSS_BLINDS[boss.bossBlind].minAnte <= boss.ante);

  const shop = { ...nextRound(winSmallBlind()), freeRerolls: boss.freeRerolls };
  const free = rerollShop(shop);
  assert.equal(free.freeRerolls, 0);
  assert.equal(free.money, shop.money);
  assert.equal(free.shop.offers.length, 2);
  assert.notDeepEqual(free.shop.offers, shop.shop.offers);
  assert.deepEqual(free, rerollShop(shop));
  assert.deepEqual([0, 1, 2].map(getRerollCost), [5, 6, 7]);

  const paid = rerollShop(free);
  assert.equal(paid.money, free.money - 5);
  const paidAgain = rerollShop(paid);
  assert.equal(paidAgain.money, paid.money - 6);
  const broke = { ...paidAgain, money: 6 };
  assert.strictEqual(rerollShop(broke), broke);

  const playing = selectBlind(nextRound(paidAgain));
  const won = playSelectedHand({ ...playing, target: 1 }, [playing.hand[0].id]);
  assert.equal(nextRound(won).shop.paidRerolls, 0);
});

test("buying, selling, and reordering Jokers preserve editions and instance IDs", () => {
  const shop = nextRound(winSmallBlind());
  let stocked = shop;
  while (stocked.shop.offers.filter((offer) => offer.kind === "joker").length < 2) {
    assert.ok(stocked.shop.rerolls < 20);
    stocked = rerollShop({ ...stocked, money: 100 });
  }
  const [first, second] = stocked.shop.offers;
  const broke = { ...stocked, money: first.cost - 1 };
  assert.strictEqual(buyShopItem(broke, first.id), broke);
  const one = buyShopItem(stocked, first.id);
  assert.equal(one.money, stocked.money - first.cost);
  assert.deepEqual(one.jokers[0], {
    id: first.jokerId, instanceId: first.id, edition: first.edition, sellValue: getSellValue(first.cost),
  });
  assert.strictEqual(buyShopItem(one, first.id), one);
  const two = buyShopItem(one, second.id);
  const reordered = reorderJokers(two, 0, 1);
  assert.deepEqual(reordered.jokers, [two.jokers[1], two.jokers[0]]);
  assert.strictEqual(reorderJokers(two, 0, 0.5), two);
  assert.deepEqual(two.jokers.map((joker) => joker.instanceId), [first.id, second.id]);

  const sold = sellJoker(reordered, first.id);
  assert.equal(sold.money, reordered.money + getSellValue(first.cost));
  assert.deepEqual(sold.jokers, [two.jokers[1]]);
  assert.strictEqual(sellJoker(sold, first.id), sold);
  const full = { ...one, jokers: Array(5).fill(one.jokers[0]) };
  assert.strictEqual(buyShopItem(full, second.id), full);
});

test("Planet catalog covers each hand and a purchased Planet upgrades its score level once", () => {
  assert.deepEqual(PLANET_DEFS.map(({ name }) => name), [
    "Pluto", "Mercury", "Uranus", "Venus", "Saturn", "Jupiter",
    "Earth", "Mars", "Neptune", "Planet X", "Ceres", "Eris",
  ]);
  assert.deepEqual(new Set(PLANET_DEFS.map(({ handId }) => handId)), new Set(Object.keys(HAND_TABLE)));
  const shop = nextRound(winSmallBlind());
  const mercury = { ...PLANET_DEFS.find((planet) => planet.handId === "pair"), kind: "planet", id: "mercury" };
  const stocked = { ...shop, shop: { ...shop.shop, offers: [mercury] } };
  assert.strictEqual(usePlanetCard(stocked, "pair"), stocked);
  const bought = buyShopItem(stocked, mercury.id);
  assert.deepEqual(bought.consumables, [mercury]);
  assert.equal(bought.money, stocked.money - mercury.cost);
  assert.equal(bought.handLevels.pair, 1);

  const upgraded = usePlanetCard(bought, "pair");
  assert.equal(upgraded.handLevels.pair, 2);
  assert.deepEqual(upgraded.consumables, []);
  assert.strictEqual(usePlanetCard(upgraded, "pair"), upgraded);
  const playing = selectBlind(nextRound(upgraded));
  const cards = allCards(playing).filter((card) => card.rank === 2).slice(0, 2);
  const remaining = allCards(playing).filter((card) => !cards.includes(card));
  const played = playSelectedHand({
    ...playing, hand: [...cards, ...remaining.slice(0, 6)], drawPile: remaining.slice(6),
  }, cardIds(cards));
  assert.equal(played.lastScoreResult.level, 2);
  assert.equal(played.lastScoreResult.baseChips, HAND_TABLE.pair.baseChips + HAND_TABLE.pair.levelChips);
});

test("playing a secret hand unlocks its matching Planet", () => {
  const state = selectBlind(createRun("secret"));
  const cards = state.hand.slice(0, 5).map((card) => ({ ...card, rank: 14, suit: "hearts" }));
  const played = playSelectedHand({ ...state, hand: [...cards, ...state.hand.slice(5)] }, cardIds(cards));
  assert.equal(played.lastScoreResult.hand.handId, "flush_five");
  assert.equal(played.handCounts.flush_five, 1);

  const planets = Array.from({ length: 500 }, (_, seed) => rollShopOffers(seed, {
    playedHands: Object.keys(played.handCounts),
  })).flat().filter((offer) => offer.kind === "planet" && offer.secret);
  assert.ok(planets.length > 0);
  assert.ok(planets.every((offer) => offer.name === "Eris"));
  const eris = planets[0];
  const locked = { ...state, consumables: [eris] };
  assert.strictEqual(usePlanetCard(locked, "flush_five"), locked);
  const shop = nextRound(played);
  const stocked = { ...shop, shop: { ...shop.shop, offers: [eris] } };
  assert.equal(usePlanetCard(buyShopItem(stocked, eris.id), "flush_five").handLevels.flush_five, 2);
});

test("Tarots apply card effects and score-driven glass shatters stay out of the deck", () => {
  assert.equal(TAROT_DEFS.length, 16);
  const justice = { ...TAROT_DEFS.find((tarot) => tarot.tarotId === "justice"), kind: "tarot", id: "justice-offer" };
  let broken;
  let shatterId;
  for (let seed = 0; seed < 100 && !broken; seed++) {
    const state = { ...selectBlind(createRun(seed)), consumables: [justice] };
    const ids = cardIds(state.hand.slice(0, 2));
    assert.strictEqual(applyTarotCard(state, justice.id, ids), state);
    const enhanced = applyTarotCard(state, justice.id, ids.slice(0, 1));
    assert.equal(enhanced.hand[0].enhancement, "glass");
    assert.equal(state.hand[0].enhancement, "none");
    assert.deepEqual(enhanced.consumables, []);
    const played = playSelectedHand({ ...enhanced, target: 1 }, [ids[0]]);
    if (played.lastScoreResult.shatteredCardIds.includes(ids[0])) {
      broken = played;
      shatterId = ids[0];
    }
  }
  assert.ok(broken);
  assert.ok(broken.lastScoreResult.steps.some((step) => step.kind === "shatter" && step.sourceId === shatterId));
  assert.equal(allCards(broken).length, 51);
  const next = selectBlind(nextRound(nextRound(broken)));
  assert.equal(allCards(next).length, 51);
  assert.ok(!cardIds(allCards(next)).includes(shatterId));
});

test("The Water disables discards, The Needle limits hands, and The Psychic requires five cards", () => {
  const water = startBoss("the_water");
  assert.equal(water.discardsRemaining, 0);
  assert.equal(water.handsRemaining, 4);
  assert.strictEqual(discardSelected(water, [water.hand[0].id]), water);

  const needle = startBoss("the_needle");
  assert.equal(needle.handsRemaining, 1);
  assert.equal(needle.discardsRemaining, 3);
  const loss = playSelectedHand(needle, [needle.hand[0].id]);
  assert.equal(loss.phase, "game_over");
  assert.equal(loss.handsRemaining, 0);
  assert.ok(loss.lastScoreResult.steps.length > 0);
  assert.strictEqual(nextRound(loss), loss);
  const lastHandWin = playSelectedHand({ ...needle, target: 1 }, [needle.hand[0].id]);
  assert.equal(lastHandWin.phase, "round_eval");
  assert.equal(lastHandWin.roundPayout.unusedHands, 0);

  const psychic = startBoss("the_psychic");
  assert.strictEqual(playSelectedHand(psychic, cardIds(psychic.hand.slice(0, 4))), psychic);
  const played = playSelectedHand(psychic, cardIds(psychic.hand.slice(0, 5)));
  assert.equal(played.handsRemaining, 3);
  assert.ok(played.lastScoreResult.steps.length > 0);
});

test("clearing Ante 8 enters victory, and continuing opens the last shop before Ante 9", () => {
  let state = createRun("endless");
  state = {
    ...state,
    handLevels: Object.fromEntries(Object.keys(HAND_TABLE).map((handId) => [handId, 1000])),
  };
  for (let ante = 1; ante <= 8; ante++) {
    assert.equal(state.ante, ante);
    assert.equal(state.blind, "small");
    assert.ok(BOSS_BLINDS[state.bossBlind].minAnte <= ante);
    if (ante === 8) assert.equal(state.bossBlind, "violet_vessel");
    const boss = selectBlind(skipBlind(skipBlind(state)));
    const won = playSelectedHand(boss, cardIds(boss.hand.slice(0, 5)));
    assert.equal(won.phase, "round_eval");
    assert.equal(won.roundPayout.base, 5);
    state = nextRound(won);
    if (ante < 8) {
      assert.equal(state.phase, "shop");
      state = nextRound(state);
    } else {
      assert.equal(state.money, won.money + won.roundPayout.total);
    }
  }
  assert.equal(state.phase, "victory");
  assert.equal(state.endless, false);
  const continuation = nextRound(state);
  assert.equal(continuation.phase, "shop");
  assert.equal(continuation.money, state.money);
  assert.equal(continuation.endless, true);
  const anteNine = nextRound(continuation);
  assert.equal(anteNine.phase, "blind_select");
  assert.equal(anteNine.ante, 9);
  assert.equal(anteNine.target, getBlindTarget(9, "small"));
  assertFullDeck(anteNine);
});
