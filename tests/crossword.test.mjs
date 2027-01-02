import test from "node:test";
import assert from "node:assert/strict";
import {
  adjacentCrosswordClue,
  adjacentUnfinishedCrosswordClue,
  cellKey,
  crosswordBackspaceAction,
  crosswordClueAtCell,
  firstAvailableCrosswordCell,
  getCrosswordFitCellSize,
  nextUnfilledCrosswordCell,
  previousCrosswordCell,
  stepCrosswordCell,
  checkCrosswordCells,
  getCrosswordBanksForTest,
  getCrosswordCycleDate,
  getNextCrosswordRefresh,
  toPublicCrosswordPuzzle,
} from "../app/lib/crossword.ts";

test("mobile crossword cells fit the full board width and available height", () => {
  for (const [rows, cols, width, height] of [
    [15, 15, 308, 350], [15, 15, 378, 300], [5, 5, 348, 280], [7, 7, 398, 330],
    [21, 21, 300, 400], [12, 15, 340, 302],
  ]) {
    const size = getCrosswordFitCellSize(rows, cols, width, height);
    assert.ok(size * cols + cols - 1 + 4 <= width);
    assert.ok(size * rows + rows - 1 + 4 <= height);
    assert.ok((size + 1) * cols + cols - 1 + 4 > width || (size + 1) * rows + rows - 1 + 4 > height);
  }
  // A very short viewport may scroll vertically instead of making letters unreadable.
  assert.equal(getCrosswordFitCellSize(15, 15, 350, 120), 16);
});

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

test("Reveal Letter reveals only the selected square in both crossword variants", () => {
  const banks = getCrosswordBanksForTest();
  for (const variant of ["mini", "crossword"]) {
    const puzzle = banks[variant][0];
    const { row, col } = puzzle.across[0];
    const key = cellKey(row, col);
    const answer = puzzle.grid[row][col];
    const wrong = answer === "Z" ? "A" : "Z";
    const revealed = checkCrosswordCells(puzzle, { [key]: wrong }, "reveal-letter", undefined, { row, col });
    assert.deepEqual(revealed.revealed, { [key]: answer });
    assert.deepEqual(revealed.checked, { [key]: "correct" });
    assert.equal(revealed.solved, false);

    const filled = {};
    for (let r = 0; r < puzzle.rows; r++) {
      for (let c = 0; c < puzzle.cols; c++) {
        if (puzzle.grid[r][c] !== "#") filled[cellKey(r, c)] = puzzle.grid[r][c];
      }
    }
    delete filled[key];
    assert.equal(checkCrosswordCells(puzzle, filled, "reveal-letter", undefined, { row, col }).solved, true);
    for (const invalid of [undefined, { row: -1, col: 0 }, { row: 0, col: puzzle.cols }, { row: 0.5, col: 0 }]) {
      assert.deepEqual(checkCrosswordCells(puzzle, {}, "reveal-letter", undefined, invalid).revealed, {});
    }
    const blockedRow = puzzle.grid.findIndex(line => line.includes("#"));
    if (blockedRow !== -1) {
      const blocked = { row: blockedRow, col: puzzle.grid[blockedRow].indexOf("#") };
      assert.deepEqual(checkCrosswordCells(puzzle, {}, "reveal-letter", undefined, blocked).revealed, {});
    }
  }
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

test("Tab and Shift+Tab skip filled words, wrap orientations, and revisit known errors", () => {
  const puzzle = {
    across: [0, 1, 2].map(row => ({ row, col: 0, direction: "across", number: row + 1, length: 3, clue: "Across" })),
    down: [0, 1, 2].map(col => ({ row: 0, col, direction: "down", number: col + 1, length: 3, clue: "Down" })),
  };
  const cells = {};
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) cells[cellKey(r, c)] = "A";
  delete cells["2,2"];
  const unfinished = { row: 2, col: 2 };
  assert.deepEqual(adjacentUnfinishedCrosswordClue(puzzle, "across", puzzle.across[0], cells, {}), { clue: puzzle.across[2], selected: unfinished });
  assert.deepEqual(adjacentUnfinishedCrosswordClue(puzzle, "across", puzzle.across[0], cells, {}, true), { clue: puzzle.down[2], selected: unfinished });
  assert.deepEqual(adjacentUnfinishedCrosswordClue(puzzle, "across", unfinished, cells, {}), { clue: puzzle.down[2], selected: unfinished });
  assert.deepEqual(adjacentUnfinishedCrosswordClue(puzzle, "down", unfinished, cells, {}), { clue: puzzle.across[2], selected: unfinished });
  cells["2,2"] = "A";
  assert.equal(adjacentUnfinishedCrosswordClue(puzzle, "across", puzzle.across[0], cells, {}), null);
  assert.deepEqual(adjacentUnfinishedCrosswordClue(puzzle, "across", puzzle.across[0], cells, { "2,2": "wrong" }), { clue: puzzle.across[2], selected: unfinished });
});

test("clue highlighting locates both intersecting clues even when their numbers differ", () => {
  const across = { number: 25, direction: "across", row: 4, col: 10, length: 4, clue: "Across" };
  const down = { number: 22, direction: "down", row: 3, col: 10, length: 3, clue: "Down" };
  const puzzle = { across: [across], down: [down] };
  assert.equal(crosswordClueAtCell(puzzle, "across", { row: 4, col: 10 }), across);
  assert.equal(crosswordClueAtCell(puzzle, "down", { row: 4, col: 10 }), down);
  assert.equal(crosswordClueAtCell(puzzle, "down", { row: 4, col: 11 }), null);
  assert.equal(crosswordClueAtCell(puzzle, "across", { row: 3, col: 10 }), null);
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

test("Backspace moves one square at a time and preserves correct letters with autocheck on", () => {
  const puzzle = toPublicCrosswordPuzzle("mini", "2026-12-28");
  for (const direction of ["across", "down"]) {
    const clue = puzzle[direction][0];
    const at = (i) => ({ row: clue.row + (direction === "down" ? i : 0), col: clue.col + (direction === "across" ? i : 0) });
    const key = (i) => cellKey(at(i).row, at(i).col);
    const cells = { [key(0)]: "T", [key(1)]: "I", [key(2)]: "P" };
    const checks = { [key(0)]: "correct", [key(1)]: "wrong", [key(2)]: "correct" };
    // Empty -> P (preserved) -> I (erased) -> T.
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(3), cells, checks, true), { selected: at(2), erase: null });
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(2), cells, checks, true), { selected: at(1), erase: null });
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(1), cells, checks, true), { selected: at(0), erase: at(1) });
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(2), cells, checks, false), { selected: at(1), erase: at(2) });
    // Explicitly selecting the correct P (or using Shift+Backspace) permits its removal.
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(2), cells, checks, true, true), { selected: at(1), erase: at(2) });
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(3), cells, checks, true, true), { selected: at(2), erase: null });
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(1), cells, {}, true), { selected: at(0), erase: at(1) });
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(0), cells, checks, true), { selected: at(0), erase: null });
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, at(0), cells, checks, false), { selected: at(0), erase: at(0) });
  }
});

test("Backspace traverses correct cells and clue boundaries without wrapping", () => {
  const puzzle = toPublicCrosswordPuzzle("mini", "2026-12-28");
  for (const direction of ["across", "down"]) {
    const [first, second] = puzzle[direction];
    const last = { row: first.row + (direction === "down" ? first.length - 1 : 0), col: first.col + (direction === "across" ? first.length - 1 : 0) };
    const prior = previousCrosswordCell(puzzle, direction, last);
    const lastKey = cellKey(last.row, last.col);
    const priorKey = cellKey(prior.row, prior.col);
    const cells = { [lastKey]: "I", [priorKey]: "T" };
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, { row: second.row, col: second.col }, cells, { [lastKey]: "correct" }, true), { selected: last, erase: null });
    assert.deepEqual(crosswordBackspaceAction(puzzle, direction, last, cells, { [lastKey]: "correct" }, true), { selected: prior, erase: null });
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
