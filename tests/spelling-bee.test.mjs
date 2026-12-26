import assert from "node:assert/strict";
import test from "node:test";
import {
  getBeeRank,
  getDailySpellingBeePuzzle,
  scoreBeeWord,
  validateBeeGuess,
} from "../app/lib/spelling-bee.ts";
import {
  getServerDailySpellingBeePuzzle,
  getServerSpellingBeeCount,
} from "../app/lib/spelling-bee-server.ts";

test("daily Spelling Bee puzzle is deterministic and every word uses valid letters including center", () => {
  const puzzle = getDailySpellingBeePuzzle("2026-12-26");
  const repeat = getDailySpellingBeePuzzle("2026-12-26");
  assert.deepEqual(puzzle, repeat);
  assert.equal(puzzle.outerLetters.length, 6);
  assert.ok(puzzle.words.length >= 15);
  assert.ok(puzzle.maxScore > 0);

  const allowed = new Set([puzzle.centerLetter, ...puzzle.outerLetters]);
  for (const w of puzzle.words) {
    assert.ok(w.length >= 4, `too short: ${w}`);
    assert.ok(w.includes(puzzle.centerLetter), `missing center in ${w}`);
    for (const ch of w) {
      assert.ok(allowed.has(ch), `invalid char ${ch} in ${w}`);
    }
  }

  const nextDay = getDailySpellingBeePuzzle("2026-12-27");
  assert.equal(nextDay.puzzleNumber, puzzle.puzzleNumber + 1);
});

test("scoreBeeWord, getBeeRank, and validateBeeGuess enforce exact Spelling Bee rules", () => {
  const puzzle = getDailySpellingBeePuzzle("2026-12-26");
  const allLetters = [puzzle.centerLetter, ...puzzle.outerLetters];

  // 4-letter word scores 1 point
  assert.deepEqual(scoreBeeWord("ABCD", ["A", "B", "C", "D", "E", "F", "G"]), {
    points: 1,
    isPangram: false,
  });

  // 7-letter pangram scores length + 7 = 14 points
  assert.deepEqual(scoreBeeWord("ABCDEFG", ["A", "B", "C", "D", "E", "F", "G"]), {
    points: 14,
    isPangram: true,
  });

  assert.equal(getBeeRank(0, 100).name, "Beginner");
  assert.equal(getBeeRank(70, 100).name, "Genius");
  assert.equal(getBeeRank(100, 100).name, "Queen Bee");

  assert.equal(validateBeeGuess("HI", puzzle).error, "Too short");
  assert.equal(validateBeeGuess("ZZZZ", puzzle).error, "Bad letters");

  const validWord = puzzle.words[0];
  const ok = validateBeeGuess(validWord.toLowerCase(), puzzle, []);
  assert.equal(ok.ok, true);
  assert.equal(ok.word, validWord);

  // Reject already found words
  assert.equal(validateBeeGuess(validWord, puzzle, [validWord]).error, "Already found");

  // Reject non-dictionary word made of valid letters
  const fake = puzzle.centerLetter.repeat(5);
  assert.equal(validateBeeGuess(fake, puzzle).error, "Not in word list");

  // Ensure every pangram reported actually uses all 7 letters
  for (const p of puzzle.pangrams) {
    assert.equal(scoreBeeWord(p, allLetters).isPangram, true);
  }
});

test("server Spelling Bee bank has 365 unique daily puzzles with pangrams", () => {
  assert.equal(getServerSpellingBeeCount(), 365);
  const d1 = getServerDailySpellingBeePuzzle("2026-01-01");
  const d2 = getServerDailySpellingBeePuzzle("2026-01-02");
  assert.notEqual(d1.centerLetter + d1.outerLetters.join(""), d2.centerLetter + d2.outerLetters.join(""));
  assert.ok(d1.pangrams.length >= 1);
  assert.ok(d1.words.length >= 22);
  assert.ok(d2.pangrams.length >= 1);
});
