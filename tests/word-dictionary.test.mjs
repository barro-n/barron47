import assert from "node:assert/strict";
import test from "node:test";
import { getEnglishDictionary, isDictionaryWord } from "../app/lib/word-dictionary.ts";
import { getDailySpellingBeePuzzle, validateBeeGuess } from "../app/lib/spelling-bee.ts";

test("server-side English dictionary loads cleanly and validates real words vs gibberish", () => {
  const dict = getEnglishDictionary();
  assert.ok(dict.size > 100_000, `expected >100k words, got ${dict.size}`);

  assert.equal(isDictionaryWord("crane"), true);
  assert.equal(isDictionaryWord("PLUMB"), true);
  assert.equal(isDictionaryWord("quack"), true);
  assert.equal(isDictionaryWord("zzzzz"), false);
  assert.equal(isDictionaryWord("xqjwp"), false);
  assert.equal(isDictionaryWord("12345"), false);
});

test("Spelling Bee accepts valid English dictionary words beyond the curated core list", () => {
  const puzzle = getDailySpellingBeePuzzle("2026-01-01"); // center T, outer A C E I N R
  const check = validateBeeGuess("accent", puzzle, [], isDictionaryWord);
  assert.equal(check.ok, true);
  assert.equal(check.word, "ACCENT");
  assert.equal(check.points, 6);

  const gibberish = validateBeeGuess("ttttt", puzzle, [], isDictionaryWord);
  assert.equal(gibberish.ok, false);
  assert.equal(gibberish.error, "Not in word list");
});
