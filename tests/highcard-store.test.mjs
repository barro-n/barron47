import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  getUserHighcardProgress,
  saveUserHighcardProgress,
} from "../app/lib/highcard-store.ts";

test("highcard progress store persists, merges monotonically, and validates IDs", () => {
  const prevDataDir = process.env.DATA_DIR;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "barron47-hc-store-"));
  process.env.DATA_DIR = tmpDir;

  try {
    assert.equal(getUserHighcardProgress("u1"), null);

    const first = saveUserHighcardProgress("u1", {
      collection: {
        discoveredJokers: ["joker", "baron", "not_a_real_joker"],
        discoveredPlanets: ["pair", "invalid_hand"],
        discoveredTarots: ["the_hermit"],
        unlockedAchievements: ["ante_4", "bogus"],
        maxMoney: 42,
        maxHandScore: 1500,
        maxAnte: 4,
        wins: 0,
      },
      bestStats: { bestAnte: 4, highestHand: 1500, wins: 0, runsPlayed: 2 },
    });

    assert.deepEqual(first.collection.discoveredJokers, ["joker", "baron"]);
    assert.deepEqual(first.collection.discoveredPlanets, ["pair"]);
    assert.deepEqual(first.collection.unlockedAchievements, ["ante_4"]);

    // Second save merges without dropping prior discoveries or lowering best stats
    const merged = saveUserHighcardProgress("u1", {
      collection: {
        discoveredJokers: ["baron", "cavendish"],
        discoveredPlanets: ["flush"],
        discoveredTarots: ["death"],
        unlockedAchievements: ["first_win"],
        maxMoney: 20,
        maxHandScore: 12000,
        maxAnte: 8,
        wins: 1,
      },
      bestStats: { bestAnte: 8, highestHand: 12000, wins: 1, runsPlayed: 1 },
    });

    assert.deepEqual(merged.collection.discoveredJokers, ["joker", "baron", "cavendish"]);
    assert.deepEqual(merged.collection.discoveredPlanets, ["pair", "flush"]);
    assert.deepEqual(merged.collection.discoveredTarots, ["the_hermit", "death"]);
    assert.deepEqual(merged.collection.unlockedAchievements, ["ante_4", "first_win"]);
    assert.equal(merged.collection.maxMoney, 42);
    assert.equal(merged.collection.maxHandScore, 12000);
    assert.equal(merged.bestStats.runsPlayed, 2);
    assert.equal(merged.bestStats.wins, 1);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
  }
});
