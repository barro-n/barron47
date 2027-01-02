import test from "node:test";
import assert from "node:assert/strict";
import {
  adjacentCrosswordClue,
  cellKey,
  firstAvailableCrosswordCell,
  previousCrosswordCell,
  checkCrosswordCells,
  getCrosswordBanksForTest,
  getCrosswordCycleDate,
  getNextCrosswordRefresh,
  toPublicCrosswordPuzzle,
} from "../app/lib/crossword.ts";

test("crossword cycle rolls over daily at 12:00 PM CST (18:00 UTC)", () => {
  const beforeNoonCst = new Date("2026-12-28T17:59:59Z");
  const atNoonCst = new Date("2026-12-28T18:00:00Z");

  assert.equal(getCrosswordCycleDate(beforeNoonCst), "2026-12-27");
  assert.equal(getCrosswordCycleDate(atNoonCst), "2026-12-28");

  assert.equal(getNextCrosswordRefresh(beforeNoonCst).toISOString(), "2026-12-28T18:00:00.000Z");
  assert.equal(getNextCrosswordRefresh(atNoonCst).toISOString(), "2026-12-29T18:00:00.000Z");
});

test("all Mini and Crossword bank puzzles have valid dimensions, intersections, and real clues", () => {
  const { mini, crossword } = getCrosswordBanksForTest();
  assert.equal(mini.length >= 5, true);
  assert.equal(crossword.length >= 5, true);

  for (const puzzle of [...mini, ...crossword]) {
    assert.equal(puzzle.grid.length, puzzle.rows);
    for (const row of puzzle.grid) {
      assert.equal(row.length, puzzle.cols);
    }
    assert.equal(puzzle.across.length > 0, true);
    assert.equal(puzzle.down.length > 0, true);
    for (const clue of [...puzzle.across, ...puzzle.down]) {
      assert.equal(clue.clue.startsWith("Clue for "), false, `Missing clue for ${clue.answer} in ${puzzle.id}`);
      let built = "";
      for (let i = 0; i < clue.length; i++) {
        const r = clue.direction === "down" ? clue.row + i : clue.row;
        const c = clue.direction === "across" ? clue.col + i : clue.col;
        built += puzzle.grid[r][c];
      }
      assert.equal(built, clue.answer, `Mismatch in ${puzzle.id} ${clue.number}${clue.direction}`);
    }
  }
});

test("public crossword payload strips answers and checkCrosswordCells validates correctly", () => {
  const pub = toPublicCrosswordPuzzle("mini", "2026-12-28");
  assert.equal(pub.rows, 5);
  assert.equal(pub.cols, 5);
  for (const row of pub.layout) {
    assert.match(row, /^[#.]+$/);
  }
  for (const cl of [...pub.across, ...pub.down]) {
    assert.equal("answer" in cl, false);
  }

  const { mini } = getCrosswordBanksForTest();
  const sample = mini[0];
  const fullCorrect = {};
  for (let r = 0; r < sample.rows; r++) {
    for (let c = 0; c < sample.cols; c++) {
      if (sample.grid[r][c] !== "#") fullCorrect[cellKey(r, c)] = sample.grid[r][c];
    }
  }
  const solvedRes = checkCrosswordCells(sample, fullCorrect, "puzzle");
  assert.equal(solvedRes.solved, true);

  const wrongRes = checkCrosswordCells(sample, { "0,0": "Z" }, "word", { number: 1, direction: "across" });
  assert.equal(wrongRes.solved, false);
  assert.equal(wrongRes.checked["0,0"], "wrong");
  assert.equal(wrongRes.checked["0,1"], "empty");

  const revealRes = checkCrosswordCells(sample, {}, "reveal-word", { number: 1, direction: "across" });
  assert.equal(revealRes.revealed["0,0"], sample.grid[0][0]);
});

test("Tab and Shift+Tab cycle through clues in the same orientation from any cell of a word", () => {
  for (const variant of ["mini", "crossword"]) {
    const puzzle = toPublicCrosswordPuzzle(variant, "2026-12-28");
    for (const direction of ["across", "down"]) {
      const clues = puzzle[direction];
      for (let i = 0; i < clues.length; i++) {
        const clue = clues[i];
        const selected = {
          row: clue.row + (direction === "down" ? clue.length - 1 : 0),
          col: clue.col + (direction === "across" ? clue.length - 1 : 0),
        };
        assert.equal(adjacentCrosswordClue(puzzle, direction, selected), clues[(i + 1) % clues.length]);
        assert.equal(adjacentCrosswordClue(puzzle, direction, selected, true), clues[(i + clues.length - 1) % clues.length]);
      }
      assert.equal(adjacentCrosswordClue(puzzle, direction, { row: -1, col: -1 }), clues[0]);
      assert.equal(adjacentCrosswordClue(puzzle, direction, { row: -1, col: -1 }, true), clues.at(-1));
    }
  }
});

test("backspace crosses clue boundaries in the selected direction but stops at the first cell", () => {
  for (const variant of ["mini", "crossword"]) {
    const puzzle = toPublicCrosswordPuzzle(variant, "2026-12-28");
    for (const direction of ["across", "down"]) {
      const clues = puzzle[direction];
      for (let i = 0; i < clues.length; i++) {
        const clue = clues[i];
        const last = {
          row: clue.row + (direction === "down" ? clue.length - 1 : 0),
          col: clue.col + (direction === "across" ? clue.length - 1 : 0),
        };
        assert.deepEqual(previousCrosswordCell(puzzle, direction, last), {
          row: last.row - (direction === "down" ? 1 : 0),
          col: last.col - (direction === "across" ? 1 : 0),
        });
        const previous = clues[i - 1];
        assert.deepEqual(previousCrosswordCell(puzzle, direction, clue), previous ? {
          row: previous.row + (direction === "down" ? previous.length - 1 : 0),
          col: previous.col + (direction === "across" ? previous.length - 1 : 0),
        } : null);
      }
    }
  }
});

test("partial crossword checks report wrong entries without revealing solutions", () => {
  const { crossword } = getCrosswordBanksForTest();
  const puzzle = crossword[0];
  const clue = puzzle.across[0];
  const key = cellKey(clue.row, clue.col);
  const actual = puzzle.grid[clue.row][clue.col];
  const wrong = actual === "A" ? "B" : "A";
  const result = checkCrosswordCells(puzzle, { [key]: wrong }, "puzzle");
  assert.equal(result.checked[key], "wrong");
  assert.equal(result.solved, false);
  assert.deepEqual(result.revealed, {});
  assert.equal(checkCrosswordCells(puzzle, { [key]: actual }, "puzzle").checked[key], "correct");
});

test("entering clues selects the first empty square in either direction", () => {
  for (const variant of ["mini", "crossword"]) {
    const puzzle = toPublicCrosswordPuzzle(variant, "2026-12-28");
    for (const direction of ["across", "down"]) {
      const clue = puzzle[direction].find((item) => item.length >= 3);
      assert.ok(clue);
      const position = (i) => ({
        row: clue.row + (direction === "down" ? i : 0),
        col: clue.col + (direction === "across" ? i : 0),
      });
      const cells = {};
      for (let i = 0; i < 2; i++) {
        const { row, col } = position(i);
        cells[cellKey(row, col)] = "A";
      }
      assert.deepEqual(firstAvailableCrosswordCell(clue, cells), position(2));
      for (let i = 2; i < clue.length; i++) {
        const { row, col } = position(i);
        cells[cellKey(row, col)] = "B";
      }
      assert.deepEqual(firstAvailableCrosswordCell(clue, cells), position(0));
    }
  }
});
