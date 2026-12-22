import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { getFlagLabel, getFlagOptions, getFlagUrl, isValidFlagCode } from "../app/lib/flags.ts";
import {
  loadTetrisLeaderboard,
  submitTetrisScore,
  TETRIS_LEADERBOARD_LIMIT,
} from "../app/lib/tetris-leaderboard.ts";

test("flag helpers validate known codes and reject invalid ones", () => {
  assert.equal(isValidFlagCode("us"), true);
  assert.equal(isValidFlagCode("JP"), true);
  assert.equal(isValidFlagCode("af_alt"), true);
  assert.equal(isValidFlagCode("unknown"), true);
  assert.equal(isValidFlagCode("invalid_code"), false);
  assert.equal(isValidFlagCode("../us"), false);
  assert.equal(isValidFlagCode(null), false);

  assert.equal(getFlagUrl("us"), "/flags/us.png");
  assert.equal(getFlagUrl("nope"), null);
  assert.equal(getFlagLabel("us"), "United States");
  assert.equal(getFlagLabel("sa_alt"), "Saudi Arabia (Alt)");

  const options = getFlagOptions();
  assert.ok(options.length >= 250);
});

test("tetris leaderboard persists scores, sorts descending, and caps at 100", () => {
  const prevDataDir = process.env.DATA_DIR;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "barron47-tetris-lb-"));
  process.env.DATA_DIR = tmpDir;

  try {
    assert.equal(TETRIS_LEADERBOARD_LIMIT, 100);
    assert.deepEqual(loadTetrisLeaderboard(), []);

    // Reject zero/negative score
    const bad = submitTetrisScore({
      userId: "u1",
      username: "alice",
      score: 0,
      lines: 0,
      level: 1,
    });
    assert.equal(bad.ok, false);

    // Submit 105 scores
    for (let i = 1; i <= 105; i++) {
      const res = submitTetrisScore({
        userId: `u${i}`,
        username: `player${i}`,
        score: i * 100,
        lines: i,
        level: Math.max(1, Math.floor(i / 10)),
      });
      assert.equal(res.ok, true);
    }

    const stored = loadTetrisLeaderboard();
    assert.equal(stored.length, 100);
    assert.equal(stored[0].score, 10500);
    assert.equal(stored[0].username, "player105");
    assert.equal(stored[99].score, 600);
    assert.equal(stored[99].username, "player6");

    // Score below top 100 does not enter leaderboard
    const low = submitTetrisScore({
      userId: "ulow",
      username: "newbie",
      score: 100,
      lines: 1,
      level: 1,
    });
    assert.equal(low.ok, true);
    if (low.ok) {
      assert.equal(low.madeLeaderboard, false);
      assert.equal(low.rank, null);
      assert.equal(low.entries.length, 100);
    }

    // Higher score knocks out rank #100
    const high = submitTetrisScore({
      userId: "uhigh",
      username: "champ",
      score: 99999,
      lines: 80,
      level: 12,
    });
    assert.equal(high.ok, true);
    if (high.ok) {
      assert.equal(high.madeLeaderboard, true);
      assert.equal(high.rank, 1);
      assert.equal(high.entries.length, 100);
      assert.equal(high.entries[0].username, "champ");
      assert.equal(high.entries[0].rank, 1);
      assert.equal(high.entries[99].score, 700);
    }

    // Duplicate user with lower score does NOT add a second entry or replace their best
    const dupLow = submitTetrisScore({
      userId: "uhigh",
      username: "champ",
      score: 50000,
      lines: 40,
      level: 8,
    });
    assert.equal(dupLow.ok, true);
    if (dupLow.ok) {
      assert.equal(dupLow.entries.filter((e) => e.userId === "uhigh").length, 1);
      assert.equal(dupLow.entries[0].score, 99999);
      assert.equal(dupLow.madeLeaderboard, false);
    }

    // Duplicate user with higher score replaces their previous best entry
    const dupHigh = submitTetrisScore({
      userId: "uhigh",
      username: "champ",
      score: 150000,
      lines: 120,
      level: 15,
    });
    assert.equal(dupHigh.ok, true);
    if (dupHigh.ok) {
      assert.equal(dupHigh.entries.filter((e) => e.userId === "uhigh").length, 1);
      assert.equal(dupHigh.entries[0].score, 150000);
      assert.equal(dupHigh.rank, 1);
      assert.equal(dupHigh.madeLeaderboard, true);
    }
  } finally {
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
