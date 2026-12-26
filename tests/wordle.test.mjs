import assert from "node:assert/strict";
import test from "node:test";
import {
  buildKeyboardStates,
  createEmptyWordleStats,
  evaluateGuess,
  formatWordleShareText,
  getDailyWordlePuzzle,
  isValidWordleDate,
  NORMALIZED_WORDLE_ANSWERS,
  recordWordleResult,
} from "../app/lib/wordle.ts";

test("daily Wordle puzzle list has clean unique 5-letter words and deterministic daily rotation", () => {
  assert.ok(NORMALIZED_WORDLE_ANSWERS.length >= 300);
  for (const w of NORMALIZED_WORDLE_ANSWERS) {
    assert.match(w, /^[A-Z]{5}$/);
  }
  assert.equal(new Set(NORMALIZED_WORDLE_ANSWERS).size, NORMALIZED_WORDLE_ANSWERS.length);

  const day1 = getDailyWordlePuzzle("2026-12-26");
  const day1Repeat = getDailyWordlePuzzle("2026-12-26");
  const day2 = getDailyWordlePuzzle("2026-12-27");
  assert.deepEqual(day1, day1Repeat);
  assert.equal(day2.puzzleNumber, day1.puzzleNumber + 1);
  assert.notEqual(day2.word, day1.word);

  assert.equal(isValidWordleDate("2026-12-26"), true);
  assert.equal(isValidWordleDate("2026-02-30"), false);
  assert.equal(isValidWordleDate("invalid"), false);
});

test("evaluateGuess handles exact, present, absent, and tricky duplicate letters accurately", () => {
  assert.deepEqual(evaluateGuess("CRANE", "CRANE"), [
    "correct",
    "correct",
    "correct",
    "correct",
    "correct",
  ]);

  // SPEED vs ABIDE: E (present, only 1 E in ABIDE), D (present)
  assert.deepEqual(evaluateGuess("SPEED", "ABIDE"), [
    "absent",
    "absent",
    "present",
    "absent",
    "present",
  ]);

  // EEEEE vs ABIDE: exact match at index 4 consumes the only E, all others absent
  assert.deepEqual(evaluateGuess("EEEEE", "ABIDE"), [
    "absent",
    "absent",
    "absent",
    "absent",
    "correct",
  ]);

  // APPLE vs PAPER: A (present), P (present), P (correct), L (absent), E (present)
  assert.deepEqual(evaluateGuess("APPLE", "PAPER"), [
    "present",
    "present",
    "correct",
    "absent",
    "present",
  ]);

  // Two A's in LLAMA: both A's match? Only 1 A in ALLEY (index 0 -> present).
  assert.deepEqual(evaluateGuess("ALLEY", "LLAMA"), [
    "present",
    "correct",
    "present",
    "absent",
    "absent",
  ]);
});

test("buildKeyboardStates never downgrades a green key and stats track streaks & distribution", () => {
  const kb = buildKeyboardStates(
    ["SLATE", "STARE"],
    [
      ["correct", "absent", "present", "absent", "correct"],
      ["correct", "absent", "correct", "absent", "correct"],
    ],
  );
  assert.equal(kb.S, "correct");
  assert.equal(kb.L, "absent");
  assert.equal(kb.A, "correct");
  assert.equal(kb.E, "correct");

  let stats = createEmptyWordleStats();
  stats = recordWordleResult(stats, "2026-12-24", true, 3);
  assert.equal(stats.played, 1);
  assert.equal(stats.won, 1);
  assert.equal(stats.currentStreak, 1);
  assert.equal(stats.maxStreak, 1);
  assert.equal(stats.distribution[2], 1);

  // Duplicate date is ignored
  assert.deepEqual(recordWordleResult(stats, "2026-12-24", true, 1), stats);

  // Consecutive win increments streak
  stats = recordWordleResult(stats, "2026-12-25", true, 4);
  assert.equal(stats.currentStreak, 2);
  assert.equal(stats.maxStreak, 2);

  // Loss resets currentStreak but preserves maxStreak
  stats = recordWordleResult(stats, "2026-12-26", false, 6);
  assert.equal(stats.played, 3);
  assert.equal(stats.won, 2);
  assert.equal(stats.currentStreak, 0);
  assert.equal(stats.maxStreak, 2);

  const share = formatWordleShareText(
    42,
    [
      ["absent", "present", "correct", "absent", "absent"],
      ["correct", "correct", "correct", "correct", "correct"],
    ],
    true,
  );
  assert.match(share, /Cartesian Wordle #42 2\/6/);
  assert.match(share, /⬜🟨🟩⬜⬜\n🟩🟩🟩🟩🟩/);
});
