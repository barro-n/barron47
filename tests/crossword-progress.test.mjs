import test from "node:test";
import assert from "node:assert/strict";
import { loadCrosswordProgress, saveCrosswordProgress } from "../app/lib/crossword-progress.ts";

const puzzle = {
  variant: "crossword",
  date: "2027-01-01",
  puzzleId: "usa-abc",
  layout: ["..#", "..."],
};
const partial = {
  cells: { "0,0": "A", "0,1": "B" },
  checks: { "0,0": "correct", "0,1": "wrong" },
  elapsedSec: 42,
  solved: false,
  selected: { row: 1, col: 1 },
  direction: "down",
};
function memoryStorage() {
  const map = new Map();
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
}

test("crossword progress restores letters, checks, time, selection, and solve status", () => {
  const storage = memoryStorage();
  saveCrosswordProgress(storage, puzzle, partial);
  assert.deepEqual(loadCrosswordProgress(storage, puzzle), { ...partial, date: puzzle.date, puzzleId: puzzle.puzzleId });
  const completed = {
    ...partial,
    cells: { "0,0": "A", "0,1": "B", "1,0": "C", "1,1": "D", "1,2": "E" },
    solved: true,
  };
  saveCrosswordProgress(storage, puzzle, completed);
  assert.deepEqual(loadCrosswordProgress(storage, puzzle), { ...completed, date: puzzle.date, puzzleId: puzzle.puzzleId });
});

test("crossword saves are independent by date, variant and puzzle identity", () => {
  const storage = memoryStorage();
  saveCrosswordProgress(storage, puzzle, partial);
  for (const different of [
    { ...puzzle, date: "2027-01-02" },
    { ...puzzle, variant: "mini" },
    { ...puzzle, puzzleId: "usa-replacement" },
  ]) {
    assert.equal(loadCrosswordProgress(storage, different), null);
    saveCrosswordProgress(storage, different, { ...partial, elapsedSec: 5 });
    assert.equal(loadCrosswordProgress(storage, different).elapsedSec, 5);
    assert.equal(loadCrosswordProgress(storage, puzzle).elapsedSec, 42);
  }
});

test("legacy progress migrates only for the matching puzzle and rejects invalid completed records", () => {
  const storage = memoryStorage();
  const legacy = { ...partial, date: puzzle.date, puzzleId: puzzle.puzzleId };
  storage.setItem("barron47-crossword-crossword-v1", JSON.stringify(legacy));
  assert.equal(loadCrosswordProgress(storage, puzzle).elapsedSec, 42);
  assert.equal(loadCrosswordProgress(storage, { ...puzzle, puzzleId: "usa-other" }), null);
  saveCrosswordProgress(storage, puzzle, {
    ...partial,
    solved: true,
    cells: { ...partial.cells, "0,2": "X", "1,1": "!" },
    selected: { row: 0, col: 2 },
  });
  const restored = loadCrosswordProgress(storage, puzzle);
  assert.equal(restored.solved, false);
  assert.equal(restored.selected, undefined);
  assert.equal(restored.cells["0,2"], undefined);
  assert.equal(restored.cells["1,1"], undefined);
});

test("legacy mini progress without an identity never migrates into a NYT import", () => {
  const storage = memoryStorage();
  const mini = { ...puzzle, variant: "mini", puzzleId: "mini-01" };
  storage.setItem("barron47-crossword-mini-v1", JSON.stringify({ ...partial, date: mini.date }));
  assert.equal(loadCrosswordProgress(storage, mini).elapsedSec, 42);
  assert.equal(loadCrosswordProgress(storage, { ...mini, puzzleId: "nyt-mini-abc" }), null);
});
