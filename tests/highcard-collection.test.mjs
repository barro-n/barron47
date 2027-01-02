import assert from "node:assert/strict";
import test from "node:test";
import {
  ACHIEVEMENTS,
  HIGHCARD_COLLECTION_KEY,
  discoverJoker,
  discoverPlanet,
  discoverTarot,
  evaluateAchievements,
  getCollectionProgress,
  loadCollection,
  saveCollection,
} from "../app/highcard/collection.ts";
import { HAND_TABLE, JOKER_DEFS } from "../app/highcard/engine/content.ts";
import { TAROT_DEFS } from "../app/highcard/engine/shop.ts";
import { getJokerSprite, getPlanetSprite, getTarotSprite } from "../app/highcard/pixel-art.ts";

const jokerIds = Object.keys(JOKER_DEFS);
const handIds = Object.keys(HAND_TABLE);
const tarotIds = TAROT_DEFS.map(({ tarotId }) => tarotId);
const colorPattern = /^#[\da-f]{6}$/i;

function renderPixels(sprite) {
  assert.equal(sprite.width, 16);
  assert.equal(sprite.height, 16);
  assert.match(sprite.bg, colorPattern);
  assert.match(sprite.border, colorPattern);
  assert.ok(sprite.rects.length > 0);

  const pixels = Array(16 * 16).fill(null);
  for (const { x, y, w, h, fill } of sprite.rects) {
    assert.ok([x, y, w, h].every(Number.isInteger));
    assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0);
    assert.ok(x + w <= 16 && y + h <= 16);
    assert.match(fill, colorPattern);
    assert.notEqual(fill, sprite.bg);

    for (let row = y; row < y + h; row++) {
      for (let column = x; column < x + w; column++) {
        const index = row * 16 + column;
        assert.equal(pixels[index], null, "sprite rectangles must not overlap");
        pixels[index] = fill;
      }
    }
  }
  return JSON.stringify(pixels);
}

test("all 90 Jokers, 12 planets, and 22 Tarots have distinct rendered sprites", () => {
  assert.equal(jokerIds.length, 90);
  assert.equal(handIds.length, 12);
  assert.equal(tarotIds.length, 22);

  const seen = new Map();
  for (const [ids, getSprite] of [[jokerIds, getJokerSprite], [handIds, getPlanetSprite], [tarotIds, getTarotSprite]]) {
    for (const id of ids) {
      const sprite = getSprite(id);
      assert.deepEqual(getSprite(id), sprite, id);
      const pixels = renderPixels(sprite);
      assert.ok(!seen.has(pixels), `${id} duplicates ${seen.get(pixels)}`);
      seen.set(pixels, id);
    }
  }
  assert.equal(seen.size, 124);
});

test("unknown Tarot IDs produce deterministic emblems", () => {
  const ids = ["new_tarot", "other_tarot", "constructor", "__proto__", ""];
  const signatures = ids.map((id) => {
    const sprite = getTarotSprite(id);
    assert.deepEqual(sprite, getTarotSprite(id));
    return renderPixels(sprite);
  });
  assert.equal(new Set(signatures).size, ids.length);
});

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
  };
}

const emptyCollection = {
  discoveredJokers: [],
  discoveredPlanets: [],
  discoveredTarots: [],
  unlockedAchievements: [],
  maxMoney: 0,
  maxHandScore: 0,
  maxAnte: 0,
  wins: 0,
};

test("discovers cards immutably, deduplicates them, and round-trips progress", () => {
  const storage = memoryStorage();
  const initial = loadCollection(storage);
  const c = discoverTarot(discoverPlanet(discoverJoker(initial, "joker"), "pair"), "magician");
  assert.deepEqual(c, {
    ...emptyCollection,
    discoveredJokers: ["joker"],
    discoveredPlanets: ["pair"],
    discoveredTarots: ["magician"],
  });
  assert.deepEqual(initial, emptyCollection);
  assert.strictEqual(discoverJoker(c, "joker"), c);
  assert.strictEqual(discoverPlanet(c, "pair"), c);
  assert.strictEqual(discoverTarot(c, "magician"), c);
  assert.strictEqual(discoverTarot(c, "constructor"), c);

  const progress = { ...c, maxMoney: 50, maxHandScore: 1200, maxAnte: 4, wins: 1 };
  const earned = evaluateAchievements(progress);
  saveCollection(earned, storage);
  assert.deepEqual(JSON.parse(storage.getItem(HIGHCARD_COLLECTION_KEY)), earned);
  assert.deepEqual(loadCollection(storage), earned);
});

test("recovers from corrupt, blocked, and dirty storage", () => {
  const storage = memoryStorage();
  for (const corrupt of ["{", "null", "[]", "{}", JSON.stringify({ ...emptyCollection, wins: -1 })]) {
    storage.setItem(HIGHCARD_COLLECTION_KEY, corrupt);
    assert.deepEqual(loadCollection(storage), emptyCollection);
  }

  saveCollection({
    ...emptyCollection,
    discoveredJokers: ["joker", "joker", "unknown"],
    discoveredPlanets: ["pair", "pair", "unknown"],
    discoveredTarots: ["sun", "sun", "unknown"],
    unlockedAchievements: ["first_win", "first_win", "unknown"],
  }, storage);
  assert.deepEqual(loadCollection(storage), {
    ...emptyCollection,
    discoveredJokers: ["joker"],
    discoveredPlanets: ["pair"],
    discoveredTarots: ["sun"],
    unlockedAchievements: ["first_win"],
  });

  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
    saveCollection(emptyCollection);
    assert.deepEqual(loadCollection(), emptyCollection);

    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() { throw new Error("Blocked"); },
    });
    assert.deepEqual(loadCollection(), emptyCollection);
    assert.doesNotThrow(() => saveCollection(emptyCollection));
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});

test("computes progress from the unique cards in the catalog", () => {
  assert.deepEqual(getCollectionProgress(emptyCollection), { discovered: 0, total: 124, pct: 0 });
  const partial = {
    ...emptyCollection,
    discoveredJokers: ["joker", "joker"],
    discoveredPlanets: ["pair"],
    discoveredTarots: ["magician", "unknown"],
  };
  assert.deepEqual(getCollectionProgress(partial), { discovered: 3, total: 124, pct: (3 / 124) * 100 });
  assert.deepEqual(getCollectionProgress({
    ...emptyCollection,
    discoveredJokers: jokerIds,
    discoveredPlanets: handIds,
    discoveredTarots: tarotIds,
  }), { discovered: 124, total: 124, pct: 100 });
});

test("awards milestones at their thresholds and keeps earned achievements", () => {
  const before = {
    ...emptyCollection,
    discoveredJokers: jokerIds.slice(0, 9),
    maxMoney: 49,
    maxHandScore: 999,
    maxAnte: 3,
  };
  assert.strictEqual(evaluateAchievements(before), before);

  const early = evaluateAchievements({
    ...discoverPlanet(before, "pair"),
    maxMoney: 50,
    maxHandScore: 1_000,
    maxAnte: 4,
    wins: 1,
  }, { playedHandId: "flush" });
  assert.deepEqual(new Set(early.unlockedAchievements), new Set([
    "first_win", "ante_4", "big_hand_1k", "rich_50", "collector_10",
  ]));

  const mid = evaluateAchievements({ ...early, maxHandScore: 10_000, maxAnte: 8 });
  assert.deepEqual(mid.unlockedAchievements.slice(early.unlockedAchievements.length), ["ante_8", "big_hand_10k"]);

  const late = evaluateAchievements({
    ...mid,
    discoveredJokers: jokerIds.slice(0, 24),
    maxHandScore: 100_000,
    maxAnte: 10,
  }, { playedHandId: "flush_five" });
  assert.deepEqual(new Set(late.unlockedAchievements), new Set(ACHIEVEMENTS.map(({ id }) => id)));
  assert.ok(late.unlockedAchievements.includes("flush_five_club"));
  assert.equal(late.unlockedAchievements.length, 11);
  assert.strictEqual(evaluateAchievements(late), late);
  assert.deepEqual(evaluateAchievements({
    ...emptyCollection, unlockedAchievements: late.unlockedAchievements,
  }).unlockedAchievements, late.unlockedAchievements);
});
