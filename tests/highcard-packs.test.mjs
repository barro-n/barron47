import assert from "node:assert/strict";
import test from "node:test";
import {
  applyVoucherDiscount,
  rollAnteVoucher,
  rollPackChoices,
  rollShopPacks,
  VOUCHER_DEFS,
} from "../app/highcard/engine/packs.ts";

const packKinds = ["arcana", "celestial", "buffoon", "standard"];

test("shop packs and their choices are deterministic for string and numeric seeds", () => {
  for (const seed of ["boosters", 47]) {
    const packs = rollShopPacks(seed);
    assert.equal(packs.length, 2);
    assert.equal(new Set(packs.map(({ id }) => id)).size, 2);
    assert.deepEqual(rollShopPacks(seed), packs);

    for (const pack of packs) {
      assert.equal(rollPackChoices(pack.id, pack.kind, { choiceCount: pack.choiceCount }).length, pack.choiceCount);
    }
    for (const kind of packKinds) {
      assert.deepEqual(rollPackChoices(seed, kind), rollPackChoices(seed, kind));
    }
  }
});

test("packs roll the expected number and type of distinct choices", () => {
  for (const [packKind, offerKind, key, count] of [
    ["arcana", "tarot", "tarotId", 3],
    ["celestial", "planet", "handId", 3],
    ["buffoon", "joker", "jokerId", 2],
  ]) {
    const choices = rollPackChoices("choices", packKind);
    assert.equal(choices.length, count);
    assert.ok(choices.every(({ kind }) => kind === offerKind));
    assert.equal(new Set(choices.map((choice) => choice[key])).size, count);
  }

  const cards = rollPackChoices("choices", "standard");
  assert.equal(cards.length, 3);
  assert.equal(new Set(cards.map(({ id }) => id)).size, 3);
  assert.equal(new Set(cards.map(({ suit, rank }) => `${suit}-${rank}`)).size, 3);
  for (const card of cards) {
    assert.ok(["spades", "hearts", "clubs", "diamonds"].includes(card.suit));
    assert.ok(Number.isInteger(card.rank) && card.rank >= 2 && card.rank <= 14);
  }
});

test("standard packs can roll each modifier as well as unmodified cards", () => {
  const cards = Array.from({ length: 32 }, (_, seed) => rollPackChoices(seed, "standard")).flat();
  assert.ok(cards.some(({ enhancement }) => enhancement !== "none"));
  assert.ok(cards.some(({ edition }) => edition !== "base"));
  assert.ok(cards.some(({ seal }) => seal !== "none"));
  assert.ok(cards.some(({ enhancement, edition, seal }) =>
    enhancement === "none" && edition === "base" && seal === "none",
  ));
});

test("celestial packs can include secret hands once played", () => {
  const playedHand = "five_of_a_kind";
  const seeds = Array.from({ length: 32 }, (_, seed) => seed);
  assert.ok(seeds.every((seed) => rollPackChoices(seed, "celestial").every((c) => c.kind === "spectral" ? c.spectralId === "black_hole" : !c.secret)));
  const unlocked = seeds.flatMap((seed) => rollPackChoices(seed, "celestial", { playedHands: [playedHand] }));
  assert.ok(unlocked.some(({ handId }) => handId === playedHand));
  assert.ok(unlocked.every((c) => c.kind === "spectral" ? c.spectralId === "black_hole" : !c.secret || c.handId === playedHand));
});

test("ante vouchers are deterministic and skip all owned vouchers", () => {
  const owned = [];
  const voucherIds = Object.keys(VOUCHER_DEFS);
  for (const voucherId of voucherIds) {
    assert.deepEqual(VOUCHER_DEFS[voucherId].id, voucherId);
    const voucher = rollAnteVoucher("vouchers", 2, owned);
    assert.ok(voucher);
    assert.deepEqual(voucher, VOUCHER_DEFS[voucher.id]);
    assert.deepEqual(rollAnteVoucher("vouchers", 2, owned), voucher);
    assert.ok(!owned.includes(voucher.id));
    owned.push(voucher.id);
  }
  assert.equal(rollAnteVoucher("vouchers", 2, owned), null);
});

test("clearance sale takes 25% off, rounds down, and keeps a $1 minimum", () => {
  assert.equal(applyVoucherDiscount(10), 10);
  assert.equal(applyVoucherDiscount(10, ["overstock"]), 10);
  assert.equal(applyVoucherDiscount(12, ["clearance_sale"]), 9);
  assert.equal(applyVoucherDiscount(10, ["clearance_sale"]), 7);
  assert.equal(applyVoucherDiscount(1, ["clearance_sale"]), 1);
  assert.equal(applyVoucherDiscount(10, ["clearance_sale", "clearance_sale"]), 7);
});

test("shop pack discounts change prices while preserving the offers", () => {
  const packs = rollShopPacks("discount");
  assert.deepEqual(
    rollShopPacks("discount", { discount: 0.25 }),
    packs.map((pack) => ({ ...pack, cost: applyVoucherDiscount(pack.cost, ["clearance_sale"]) })),
  );
  assert.ok(rollShopPacks("discount", { discount: 1 }).every(({ cost }) => cost === 1));
});
