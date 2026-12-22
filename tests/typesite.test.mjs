import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { generateWords } from "../app/typesite/words.ts";
import {
  loadTypesiteLeaderboard,
  submitTypesiteScore,
  TYPESITE_LEADERBOARD_LIMIT,
} from "../app/lib/typesite-leaderboard.ts";

test("generateWords returns requested count with no consecutive duplicates", () => {
  const words = generateWords(50);
  assert.equal(words.length, 50);
  for (let i = 1; i < words.length; i++) {
    assert.notEqual(words[i], words[i - 1]);
  }
});

test("typesite leaderboard enforces 75% accuracy, keeps 1 best per user, and caps at 100", () => {
  const prevDataDir = process.env.DATA_DIR;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "barron47-typesite-"));
  process.env.DATA_DIR = tmpDir;

  try {
    assert.equal(TYPESITE_LEADERBOARD_LIMIT, 100);

    // Under 75% accuracy does not qualify
    const unqualified = submitTypesiteScore({
      userId: "u1",
      username: "alice",
      wpm: 120,
      rawWpm: 150,
      accuracy: 70,
      elapsedSec: 25,
    });
    assert.equal(unqualified.ok, true);
    if (unqualified.ok) {
      assert.equal(unqualified.qualified, false);
      assert.equal(loadTypesiteLeaderboard().length, 0);
    }

    // Submit 105 distinct users
    for (let i = 1; i <= 105; i++) {
      const res = submitTypesiteScore({
        userId: `u${i}`,
        username: `typist${i}`,
        wpm: i,
        rawWpm: i + 5,
        accuracy: 95,
        elapsedSec: 30,
      });
      assert.equal(res.ok, true);
    }

    const stored = loadTypesiteLeaderboard();
    assert.equal(stored.length, 100);
    assert.equal(stored[0].wpm, 105);
    assert.equal(stored[99].wpm, 6);

    // Duplicate user with lower WPM keeps higher best
    const dupLow = submitTypesiteScore({
      userId: "u105",
      username: "typist105",
      wpm: 80,
      rawWpm: 85,
      accuracy: 99,
      elapsedSec: 30,
    });
    assert.equal(dupLow.ok, true);
    if (dupLow.ok) {
      assert.equal(dupLow.isPersonalBest, false);
      assert.equal(dupLow.entries.filter((e) => e.userId === "u105").length, 1);
      assert.equal(dupLow.entries[0].wpm, 105);
    }

    // Duplicate user with higher WPM replaces previous best
    const dupHigh = submitTypesiteScore({
      userId: "u105",
      username: "typist105",
      wpm: 132,
      rawWpm: 138,
      accuracy: 97,
      elapsedSec: 22,
    });
    assert.equal(dupHigh.ok, true);
    if (dupHigh.ok) {
      assert.equal(dupHigh.isPersonalBest, true);
      assert.equal(dupHigh.rank, 1);
      assert.equal(dupHigh.entries.filter((e) => e.userId === "u105").length, 1);
      assert.equal(dupHigh.entries[0].wpm, 132);
    }
  } finally {
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
