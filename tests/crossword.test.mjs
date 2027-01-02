import test from "node:test";
import assert from "node:assert/strict";
import {
  adjacentCrosswordClue,
  cellKey,
  crosswordBackspaceAction,
  firstAvailableCrosswordCell,
  nextUnfilledCrosswordCell,
  previousCrosswordCell,
  stepCrosswordCell,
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

test("Tab and Shift+Tab traverse Across and Down in clue order, switching orientation only at the ends", () => {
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
        const opposite = puzzle[direction === "across" ? "down" : "across"];
        assert.equal(adjacentCrosswordClue(puzzle, direction, selected), clues[i + 1] ?? opposite[0]);
        assert.equal(adjacentCrosswordClue(puzzle, direction, selected, true), clues[i - 1] ?? opposite.at(-1));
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

test("arrow navigation wraps onto the previous or next row and column, skipping blocks", () => {
  const puzzle = {
    rows: 3, cols: 5,
    layout: ["...#.", "..#..", ".##.."],
  };
  assert.deepEqual(stepCrosswordCell(puzzle, { row: 2, col: 0 }, "across", -1), { row: 1, col: 4 });
  assert.deepEqual(stepCrosswordCell(puzzle, { row: 1, col: 4 }, "across", 1), { row: 2, col: 0 });
  assert.deepEqual(stepCrosswordCell(puzzle, { row: 0, col: 2 }, "across", 1), { row: 0, col: 4 });
  assert.deepEqual(stepCrosswordCell(puzzle, { row: 1, col: 3 }, "down", -1), { row: 0, col: 2 });
  assert.deepEqual(stepCrosswordCell(puzzle, { row: 2, col: 0 }, "down", 1), { row: 0, col: 1 });
  assert.equal(stepCrosswordCell(puzzle, { row: 0, col: 0 }, "across", -1), null);
  assert.equal(stepCrosswordCell(puzzle, { row: 2, col: 4 }, "down", 1), null);
});

test("Backspace skips known correct letters in both orientations when autocheck is on", () => {
  const puzzle = toPublicCrosswordPuzzle("mini", "2026-12-28");
  for (const direction of ["across", "down"]) {
    const clue = puzzle[direction][0];
    const at = (i) => ({ row: clue.row + (direction === "down" ? i : 0), col: clue.col + (direction === "across" ? i : 0) });
    const key = (i) => cellKey(at(i).row, at(i).col);
    const cells = { [key(0)]: "T", [key(1)]: "I", [key(2)]: "E" };
    const checks = { [key(1)]: "correct", [key(2)]: "wrong" };
    // Delete E, then skip I to erase T and leave I untouched.
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(3), cells, checks, true), at(2));
    delete cells[key(2)];
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(2), cells, checks, true), at(0));
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(1), cells, checks, true), at(0));
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(2), cells, checks, false), at(1));
    assert.equal(crosswordBackspaceAction(puzzle, direction, at(1), cells, { ...checks, [key(0)]: "correct" }, true), null);
  }
});

test("Backspace skips a correct run across clue boundaries without wrapping", () => {
  const puzzle = toPublicCrosswordPuzzle("mini", "2026-12-28");
  for (const direction of ["across", "down"]) {
    const [first, second] = puzzle[direction];
    const last = { row: first.row + (direction === "down" ? first.length - 1 : 0), col: first.col + (direction === "across" ? first.length - 1 : 0) };
    const prior = previousCrosswordCell(puzzle, direction, last);
    const lastKey = cellKey(last.row, last.col);
    const priorKey = cellKey(prior.row, prior.col);
    const cells = { [lastKey]: "I", [priorKey]: "T" };
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, second, cells, { [lastKey]: "correct" }, true), prior);
  }
});

test("typing skips prefilled crossing letters in either direction without crossing black squares", () => {
  const puzzle = { layout: ["....#.", "......", "......", "......", "#.....", "......"] };
  const cells = { "0,1": "S", "0,2": "E", "1,0": "S", "2,0": "E" };
  assert.deepEqual(nextUnfilledCrosswordCell(puzzle, "across", { row: 0, col: 0 }, cells), { row: 0, col: 3 });
  assert.deepEqual(nextUnfilledCrosswordCell(puzzle, "down", { row: 0, col: 0 }, cells), { row: 3, col: 0 });
  assert.equal(nextUnfilledCrosswordCell(puzzle, "across", { row: 0, col: 0 }, { ...cells, "0,3": "T" }), null);
  assert.equal(nextUnfilledCrosswordCell(puzzle, "down", { row: 0, col: 0 }, { ...cells, "3,0": "T" }), null);
  assert.equal(nextUnfilledCrosswordCell(puzzle, "down", { row: 5, col: 0 }, cells), null);
});
