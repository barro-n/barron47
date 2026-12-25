import assert from "node:assert/strict";
import test from "node:test";
import { createRun, playSelectedHand, selectBlind } from "../app/highcard/engine/run.ts";
import {
  HIGHCARD_BEST_KEY,
  HIGHCARD_RUN_KEY,
  clearRunState,
  hasAnsweredTutorial,
  loadBestStats,
  loadRunState,
  recordRunProgress,
  rememberTutorialAnswer,
  saveRunState,
} from "../app/highcard/storage.ts";

function memoryStorage() {
  const items = new Map();
  return {
    get length() { return items.size; },
    key(index) { return [...items.keys()][index] ?? null; },
    getItem(key) { return items.get(key) ?? null; },
    setItem(key, value) { items.set(key, String(value)); },
    removeItem(key) { items.delete(key); },
    clear() { items.clear(); },
  };
}

const emptyStats = { bestAnte: 0, highestHand: 0, wins: 0, runsPlayed: 0 };

test("remembers the first-play tutorial answer independently of progress", () => {
  const storage = memoryStorage();
  assert.equal(hasAnsweredTutorial(storage), false);
  rememberTutorialAnswer(storage);
  assert.equal(hasAnsweredTutorial(storage), true);
  assert.equal(loadRunState(storage), null);
  assert.deepEqual(loadBestStats(storage), emptyStats);
  clearRunState(storage);
  assert.equal(hasAnsweredTutorial(storage), true);
});

test("saves, loads, and clears a run independently of best stats", () => {
  const storage = memoryStorage();
  assert.equal(loadRunState(storage), null);
  const started = selectBlind(createRun("storage-round-trip"));
  const played = playSelectedHand(started, [started.hand[0].id]);

  saveRunState(started, storage);
  saveRunState(played, storage);
  assert.deepEqual(JSON.parse(storage.getItem(HIGHCARD_RUN_KEY)), played);
  assert.deepEqual(loadRunState(storage), played);

  const stats = recordRunProgress(played, { isNewRun: true }, storage);
  clearRunState(storage);
  assert.equal(storage.getItem(HIGHCARD_RUN_KEY), null);
  assert.equal(loadRunState(storage), null);
  assert.deepEqual(loadBestStats(storage), stats);
});

test("rejects malformed JSON and invalid run fields", () => {
  const storage = memoryStorage();
  for (const json of ["{", "null", "[]", "{}"]) {
    storage.setItem(HIGHCARD_RUN_KEY, json);
    assert.equal(loadRunState(storage), null, json);
  }

  const state = createRun();
  const invalidFields = {
    phase: ["unknown", "constructor", null],
    ante: [0, 1.5, "2"],
    money: [-1, "4"],
    drawPile: [{}, [null], [{ ...state.drawPile[0], rank: 15 }]],
    hand: [null, ["card"]],
    discardPile: [false],
    jokers: [{}, [null], [{ id: "unknown", instanceId: "joker-1", edition: "base", sellValue: 1 }]],
    handLevels: [null, [], {}, { ...state.handLevels, pair: 0 }],
  };
  for (const [field, values] of Object.entries(invalidFields)) {
    for (const value of values) {
      storage.setItem(HIGHCARD_RUN_KEY, JSON.stringify({ ...state, [field]: value }));
      assert.equal(loadRunState(storage), null, field);
    }
  }
});

test("uses global storage when available and tolerates missing or blocked storage", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const state = createRun();
  try {
    const storage = memoryStorage();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
    saveRunState(state);
    assert.deepEqual(loadRunState(), state);
    clearRunState();
    assert.equal(storage.getItem(HIGHCARD_RUN_KEY), null);

    const assertUnavailable = () => {
      saveRunState(state);
      assert.equal(loadRunState(), null);
      clearRunState();
      assert.deepEqual(loadBestStats(), emptyStats);
      assert.deepEqual(recordRunProgress(state, { isNewRun: true }), {
        ...emptyStats, bestAnte: 1, runsPlayed: 1,
      });
    };
    delete globalThis.localStorage;
    assertUnavailable();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() { throw new Error("Storage is blocked"); },
    });
    assertUnavailable();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});

test("tracks maximum ante and single-hand score and increments counters on request", () => {
  const storage = memoryStorage();
  assert.deepEqual(loadBestStats(storage), emptyStats);
  const state = createRun();
  assert.deepEqual(recordRunProgress(state, { isNewRun: true }, storage), {
    bestAnte: 1, highestHand: 0, wins: 0, runsPlayed: 1,
  });

  const playing = selectBlind(state);
  const played = playSelectedHand(playing, [playing.hand[0].id]);
  const victory = { ...played, ante: 8, phase: "victory", roundScore: played.lastScoreResult.total * 2 };
  const best = { bestAnte: 8, highestHand: played.lastScoreResult.total, wins: 1, runsPlayed: 1 };
  assert.deepEqual(recordRunProgress(victory, { won: true }, storage), best);
  assert.deepEqual(recordRunProgress(victory, undefined, storage), best);
  const lowerScore = { ...played.lastScoreResult, total: played.lastScoreResult.total - 1 };
  const newRun = { ...played, ante: 2, lastScoreResult: lowerScore };
  assert.deepEqual(recordRunProgress(newRun, { isNewRun: true }, storage), { ...best, runsPlayed: 2 });
  assert.deepEqual(loadBestStats(storage), { ...best, runsPlayed: 2 });
});

test("falls back to empty stats for malformed or invalid stored stats", () => {
  const storage = memoryStorage();
  for (const json of ["{", "null", "[]", "{}", JSON.stringify({ ...emptyStats, wins: -1 })]) {
    storage.setItem(HIGHCARD_BEST_KEY, json);
    assert.deepEqual(loadBestStats(storage), emptyStats);
  }
});
