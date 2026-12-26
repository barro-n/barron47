import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateConnectionsGuess,
  formatConnectionsShareText,
  getDailyConnectionsPuzzle,
} from "../app/lib/connections.ts";

test("daily Connections puzzle has 16 unique words across 4 groups and rotates deterministically", () => {
  const puzzle = getDailyConnectionsPuzzle("2026-12-26");
  const repeat = getDailyConnectionsPuzzle("2026-12-26");
  assert.deepEqual(puzzle, repeat);
  assert.equal(puzzle.groups.length, 4);
  assert.equal(puzzle.words.length, 16);
  assert.equal(new Set(puzzle.words).size, 16);
  const next = getDailyConnectionsPuzzle("2026-12-27");
  assert.equal(next.puzzleNumber, puzzle.puzzleNumber + 1);
});

test("evaluateConnectionsGuess detects exact groups, one-away, invalid lengths, and share text", () => {
  const puzzle = getDailyConnectionsPuzzle("2026-12-26");
  const yellow = puzzle.groups[0];
  const green = puzzle.groups[1];

  assert.equal(evaluateConnectionsGuess(yellow.words.slice(0, 3), puzzle).ok, false);
  const ok = evaluateConnectionsGuess([...yellow.words].reverse(), puzzle);
  assert.equal(ok.ok, true);
  assert.equal(ok.correct, true);
  assert.equal(ok.group.id, yellow.id);

  // One away (3 from yellow + 1 from green)
  const near = evaluateConnectionsGuess([...yellow.words.slice(0, 3), green.words[0]], puzzle);
  assert.equal(near.ok, true);
  assert.equal(near.correct, false);
  assert.equal(near.oneAway, true);

  // Already solved group cannot be guessed again
  const dup = evaluateConnectionsGuess(yellow.words, puzzle, [yellow.id]);
  assert.equal(dup.correct, false);
  assert.equal(dup.oneAway, false);

  const share = formatConnectionsShareText(puzzle.puzzleNumber, [
    ["yellow", "yellow", "yellow", "yellow"],
    ["green", "green", "green", "green"],
  ]);
  assert.match(share, /Cartesian Connections #/);
  assert.match(share, /🟨🟨🟨🟨\n🟩🟩🟩🟩/);
});
