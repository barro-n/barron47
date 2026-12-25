import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  clearHighcardLeaderboard,
  deleteHighcardScore,
  HIGHCARD_LEADERBOARD_LIMIT,
  loadHighcardLeaderboard,
  submitHighcardScore,
} from "../app/lib/highcard-leaderboard.ts";

test("highcard leaderboard sorts by bestAnte then highestHand, dedupes per user, and caps at 100", () => {
  const prevDataDir = process.env.DATA_DIR;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "barron47-hc-lb-"));
  process.env.DATA_DIR = tmpDir;

  try {
    const a1 = submitHighcardScore({ userId: "u1", username: "alice", bestAnte: 3, highestHand: 1200 });
    assert.equal(a1.ok, true);
    const a2 = submitHighcardScore({ userId: "u1", username: "alice", bestAnte: 5, highestHand: 4500, won: false });
    assert.equal(a2.ok, true);
    const b1 = submitHighcardScore({ userId: "u2", username: "bob", bestAnte: 5, highestHand: 9000, won: false });
    assert.equal(b1.ok, true);

    const board = loadHighcardLeaderboard();
    assert.equal(board.length, 2);
    assert.equal(board[0].username, "bob");
    assert.equal(board[1].username, "alice");
    assert.equal(board[1].highestHand, 4500);

    for (let i = 0; i < 105; i++) {
      submitHighcardScore({ userId: `bot-${i}`, username: `bot${i}`, bestAnte: 1, highestHand: i * 10 });
    }
    assert.equal(loadHighcardLeaderboard().length, HIGHCARD_LEADERBOARD_LIMIT);

    if (b1.ok) {
      const del = deleteHighcardScore(b1.entry.id);
      assert.equal(del.ok, true);
    }
    assert.equal(clearHighcardLeaderboard().length, 0);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
  }
});
