import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  attachCs2LeaderboardProfiles,
  CS2_LEADERBOARD_LIMIT,
  loadCs2Leaderboard,
  submitCs2Score,
} from "../app/lib/cs2-leaderboard.ts";

test("cs2 leaderboard sorts by score then wave then kills, dedupes per user, caps at 100, and validates bounds", () => {
  const prevDataDir = process.env.DATA_DIR;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "barron47-cs2-lb-"));
  process.env.DATA_DIR = tmpDir;

  try {
    // Reject invalid inputs.
    assert.equal(
      submitCs2Score({ userId: "u0", username: "bad", wave: 0, kills: 10, headshots: 2, score: 100, survivalSec: 60 }).ok,
      false,
    );
    assert.equal(
      submitCs2Score({ userId: "u0", username: "bad", wave: 501, kills: 10, headshots: 2, score: 100, survivalSec: 60 }).ok,
      false,
    );
    assert.equal(
      submitCs2Score({ userId: "u0", username: "bad", wave: 1, kills: -1, headshots: 0, score: 100, survivalSec: 60 }).ok,
      false,
    );
    assert.equal(
      submitCs2Score({ userId: "u0", username: "bad", wave: 1, kills: 5, headshots: 6, score: 100, survivalSec: 60 }).ok,
      false,
    );
    assert.equal(
      submitCs2Score({ userId: "u0", username: "bad", wave: 1, kills: 5, headshots: 2, score: -10, survivalSec: 60 }).ok,
      false,
    );
    assert.equal(
      submitCs2Score({ userId: "u0", username: "bad", wave: 1, kills: 5, headshots: 2, score: 1e12 + 1, survivalSec: 60 }).ok,
      false,
    );
    assert.equal(
      submitCs2Score({ userId: "u0", username: "bad", wave: 1, kills: 5, headshots: 2, score: 100, survivalSec: 86401 }).ok,
      false,
    );

    // Valid runs + dedupe per user + tie-breakers.
    const a1 = submitCs2Score({
      userId: "u1",
      username: "alice",
      wave: 4,
      kills: 60,
      headshots: 25,
      score: 9000,
      survivalSec: 210,
    });
    assert.equal(a1.ok, true);

    const a2 = submitCs2Score({
      userId: "u1",
      username: "alice",
      wave: 7,
      kills: 140,
      headshots: 60,
      score: 25000,
      survivalSec: 420,
    });
    assert.equal(a2.ok, true);

    const b1 = submitCs2Score({
      userId: "u2",
      username: "bob",
      wave: 8,
      kills: 130,
      headshots: 55,
      score: 25000,
      survivalSec: 450,
    });
    assert.equal(b1.ok, true);

    const c1 = submitCs2Score({
      userId: "u3",
      username: "carol",
      wave: 8,
      kills: 150,
      headshots: 70,
      score: 25000,
      survivalSec: 460,
    });
    assert.equal(c1.ok, true);

    const board = loadCs2Leaderboard();
    assert.equal(board.length, 3);
    assert.equal(board[0].username, "carol"); // same score, wave 8, higher kills
    assert.equal(board[1].username, "bob");   // same score, wave 8, lower kills
    assert.equal(board[2].username, "alice"); // same score, wave 7 (deduped from a1)
    assert.equal(board[2].score, 25000);

    const enriched = attachCs2LeaderboardProfiles(board);
    assert.equal(enriched[0].rank, 1);
    assert.equal(enriched[1].rank, 2);
    assert.equal(enriched[2].rank, 3);

    // Cap at 100 entries.
    for (let i = 0; i < 105; i++) {
      submitCs2Score({
        userId: `bot-${i}`,
        username: `bot${i}`,
        wave: 1,
        kills: i,
        headshots: 0,
        score: i * 100,
        survivalSec: 60,
      });
    }
    assert.equal(loadCs2Leaderboard().length, CS2_LEADERBOARD_LIMIT);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
  }
});
