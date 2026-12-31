import test from "node:test";
import assert from "node:assert/strict";
import {
  activeBoss, applyEndOfRoundWithJokers, applySpectralEffect, createRun, discardSelected, forcedCardId,
  nextRound, playSelectedHand, reorderHand, selectBlind, sellJoker,
} from "../app/highcard/engine/run.ts";
import { evaluateSelection, scoreHand } from "../app/highcard/engine/scoring.ts";
import { loadRunState, saveRunState } from "../app/highcard/storage.ts";
import { BOSS_BLINDS } from "../app/highcard/engine/content.ts";

const joker = (id) => ({ id, instanceId: id, edition: "base", sellValue: 2 });
const battle = (bossBlind, ids = []) => selectBlind({
  ...createRun("BATTLE"), blind: "boss", bossBlind, target: 999999, jokers: ids.map(joker),
});
const first = (run, count) => run.hand.slice(0, count).map((c) => c.id);

test("Manacle reduces the deal and refills, Serpent draws three even above normal capacity", () => {
  const small = battle("the_manacle");
  assert.equal(small.hand.length, 7);
  assert.equal(discardSelected(small, first(small, 4)).hand.length, 7);
  const start = battle("the_serpent");
  const after = discardSelected(start, first(start, 1));
  assert.equal(after.hand.length, 10);
  assert.equal(playSelectedHand(after, first(after, 5)).hand.length, 8);
});

test("Bell requires the same card through reordering, reload, play and discard", () => {
  const run = battle("cerulean_bell");
  const id = forcedCardId(run);
  const idx = run.hand.findIndex((c) => c.id === id);
  assert.ok(idx >= 0);
  const moved = reorderHand(run, idx, (idx + 1) % run.hand.length);
  let saved;
  const storage = { setItem: (_, value) => { saved = value; }, getItem: () => saved };
  saveRunState(moved, storage);
  assert.equal(forcedCardId(loadRunState(storage)), id);
  for (const action of [playSelectedHand, discardSelected]) {
    assert.equal(action(run, [run.hand.find((c) => c.id !== id).id]), run);
    const next = action(run, [id]);
    assert.ok(next.hand.some((c) => c.id === forcedCardId(next)));
    assert.ok(!next.hand.some((c) => c.id === id));
  }
});

test("Leaf disables even Stone, held Gold and seals until a Joker is sold in battle", () => {
  const run = battle("verdant_leaf", ["joker"]);
  run.target = 1;
  run.hand[0].enhancement = "stone";
  run.hand[0].seal = "gold";
  run.hand[1].enhancement = "gold";
  const blocked = playSelectedHand(run, first(run, 1));
  assert.equal(blocked.money, run.money);
  assert.equal(blocked.lastScoreResult.chips, blocked.lastScoreResult.baseChips);
  const cleared = sellJoker(run, "joker");
  assert.equal(activeBoss(cleared), null);
  assert.equal(playSelectedHand(cleared, first(run, 1)).money, cleared.money + 6);
});

test("Tooth charges before scoring, Hook removes held Steel before it can trigger", () => {
  const tooth = battle("the_tooth");
  tooth.money = 1;
  tooth.hand[0].rank = 14;
  tooth.hand[0].seal = "gold";
  assert.equal(playSelectedHand(tooth, first(tooth, 2)).money, 3);
  const hook = battle("the_hook");
  hook.hand = hook.hand.slice(0, 3).map((c) => ({ ...c, enhancement: "steel" }));
  assert.equal(playSelectedHand(hook, first(hook, 1)).lastScoreResult.mult, 1);
});

test("Chicot suppresses every boss and restores normal selection, hand size and scoring", () => {
  for (const boss of Object.keys(BOSS_BLINDS)) {
    const run = battle(boss, ["chicot"]);
    assert.equal(activeBoss(run), null, boss);
    assert.equal(forcedCardId(run), undefined);
    assert.equal(run.hand.length, 8);
    assert.ok(run.hand.every((c) => !c.faceDown));
    const next = playSelectedHand(run, first(run, 1));
    assert.equal(next.money, run.money);
    assert.ok(next.lastScoreResult.total > 5);
    assert.equal(next.hand.length, 8);
  }
});

test("preview and score share Four Fingers, Shortcut, Splash, Arm and Flint rules", () => {
  const run = battle("the_arm", ["four_fingers", "shortcut"]);
  run.handLevels.straight = 3;
  const playedCards = [2, 4, 6, 8, 10].map((rank, i) => ({
    ...run.hand[i], rank, suit: i % 2 ? "clubs" : "hearts",
  }));
  for (const bossBlind of ["the_arm", "the_flint"]) {
    const ctx = { ...run, playedCards, heldCards: [], bossBlind };
    const preview = evaluateSelection(ctx);
    const result = scoreHand(ctx);
    assert.equal(preview.hand.handId, "straight");
    assert.equal(preview.hand.scoringCards.length, 5);
    assert.deepEqual(result.hand, preview.hand);
    assert.equal(preview.level, bossBlind === "the_arm" ? 2 : 3);
    assert.equal(result.chips, preview.chips + 30);
    assert.equal(result.mult, preview.mult);
  }
  const splash = evaluateSelection({ ...run, playedCards: playedCards.slice(0, 2), jokers: [joker("splash")] });
  assert.equal(splash.hand.scoringCards.length, 2);
});

test("Yorick keeps discard remainders and Blueprint copies the target's actual multiplier", () => {
  let run = battle("the_wall", ["blueprint", "yorick"]);
  run.discardsRemaining = 5;
  for (let i = 0; i < 5; i++) run = discardSelected(run, first(run, 5));
  assert.equal(run.jokers[1].discardProgress, 2);
  assert.equal(run.jokers[1].counter, 1);
  assert.equal(playSelectedHand(run, first(run, 1)).lastScoreResult.mult, 4);
});

test("animation recalculation retains Joker payouts and recalculates interest after held Gold", () => {
  const run = battle("the_wall", ["golden_joker", "rocket", "to_the_moon", "mime", "blueprint"]);
  run.target = 1;
  run.money = 1;
  run.hand[1].enhancement = "gold";
  const won = playSelectedHand(run, first(run, 1));
  assert.equal(won.money, 7);
  assert.equal(won.roundPayout.interest, 2);
  const live = [...won.jokers].reverse();
  const settled = applyEndOfRoundWithJokers(won, live, "high_card");
  assert.equal(settled.money, 10);
  assert.equal(settled.roundPayout.interest, 4);
  assert.deepEqual(settled.roundPayout.jokerBonuses.map((bonus) => bonus.amount), [4, 1]);
  assert.equal(settled.roundPayout.total, 5 + 3 + 4 + 5);
  assert.equal(nextRound(settled).money, 27);
});

test("Eye and Mouth cannot trap a player with no legal hands and no discards", () => {
  for (const boss of ["the_eye", "the_mouth"]) {
    const run = battle(boss);
    run.roundHands = [boss === "the_eye" ? "high_card" : "pair"];
    run.discardsRemaining = 0;
    run.handsRemaining = 1;
    run.hand = run.hand.slice(0, 1);
    run.hand[0].seal = "gold";
    const lost = playSelectedHand(run, first(run, 1));
    assert.equal(lost.phase, "game_over");
    assert.equal(lost.lastScoreResult.notAllowed, true);
    assert.equal(lost.roundScore, 0);
    assert.equal(lost.money, run.money);
  }
});

test("Spectral packs target displayed cards even with a previous battle hand in the shop", () => {
  const shop = { ...battle("the_wall", ["canio"]), phase: "shop" };
  const targets = shop.drawPile.slice(0, 5);
  for (const c of targets) c.rank = 12;
  const next = applySpectralEffect(shop, "immolate", [], undefined, targets.map((c) => c.id));
  assert.deepEqual(next.hand, shop.hand);
  assert.equal(next.drawPile.length, shop.drawPile.length - 5);
  assert.equal(next.jokers[0].counter, 5);
});

test("Cryptid copies from skip packs survive the next deal and have unique IDs", () => {
  let run = createRun("COPY");
  const ids = [run.drawPile[0].id];
  for (let i = 0; i < 2; i++) run = applySpectralEffect(run, "cryptid", ids, undefined, ids);
  const dealt = selectBlind(run);
  assert.equal(new Set([...dealt.drawPile, ...dealt.hand].map((c) => c.id)).size, 56);
});
