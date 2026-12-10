import assert from "node:assert/strict";
import test from "node:test";
import {
  BOARD_COLS,
  BUFFER_ROWS,
  createBag,
  createEmptyBoard,
  createInitialState,
  getGhostY,
  getPieceCells,
  gravityIntervalMs,
  hardDrop,
  holdPiece,
  lockActivePiece,
  movePiece,
  PIECE_TYPES,
  rotatePiece,
  TOTAL_ROWS,
} from "../app/tetris/engine.ts";

test("7-bag randomizer yields all seven tetrominoes without duplicates", () => {
  const bag = createBag(() => 0.42);
  assert.equal(bag.length, 7);
  assert.deepEqual([...bag].sort(), [...PIECE_TYPES].sort());
});

test("SRS wall kick shifts a piece off the right wall when rotating", () => {
  let state = createInitialState(() => 0);
  // Force a T piece flush against the right wall in vertical orientation (rotation 1)
  state = {
    ...state,
    active: { type: "T", rotation: 1, x: BOARD_COLS - 3, y: BUFFER_ROWS + 5 },
  };
  // Move right to flush against wall (x = 7 -> cells at x=8,9; rotation 3 -> cells at x=7,8)
  const againstWall = {
    ...state,
    active: { type: "T", rotation: 3, x: BOARD_COLS - 2, y: BUFFER_ROWS + 5 },
  };
  const rotated = rotatePiece(againstWall, 1); // 3 -> 0 needs a left wall kick
  assert.equal(rotated.active.rotation, 0);
  assert.ok(getPieceCells(rotated.active).every(([x]) => x >= 0 && x < BOARD_COLS));
});

test("hold swaps once per drop and resets after locking", () => {
  const initial = createInitialState(() => 0.1);
  const firstType = initial.active.type;
  const secondType = initial.queue[0];

  const held = holdPiece(initial);
  assert.equal(held.hold, firstType);
  assert.equal(held.active.type, secondType);
  assert.equal(held.holdUsed, true);

  // Second hold before locking is ignored
  assert.equal(holdPiece(held), held);

  // After hard drop locks the piece, hold becomes available again
  const afterDrop = hardDrop(held);
  assert.equal(afterDrop.holdUsed, false);
  const swappedBack = holdPiece(afterDrop);
  assert.equal(swappedBack.active.type, firstType);
});

test("hard drop awards 2 points per cell and clears a completed line for 100 * level", () => {
  const board = createEmptyBoard();
  const bottomRow = TOTAL_ROWS - 1;
  // Fill 6 cells on the bottom row, leaving columns 0..3 open for a flat I piece
  for (let c = 4; c < BOARD_COLS; c++) board[bottomRow][c] = "J";

  const state = {
    ...createInitialState(() => 0.2),
    board,
    active: { type: "I", rotation: 0, x: 0, y: BUFFER_ROWS },
    score: 0,
    lines: 0,
    level: 1,
  };
  const ghostY = getGhostY(state.board, state.active);
  const expectedDrop = ghostY - state.active.y;
  const next = hardDrop(state);

  assert.equal(next.lines, 1);
  assert.equal(next.score, expectedDrop * 2 + 100);
  assert.equal(next.callout, "SINGLE");
});

test("T-Spin Double detection awards 1200 * level", () => {
  const board = createEmptyBoard();
  // Create a classic T-spin double cavity at rows TOTAL_ROWS-2 and TOTAL_ROWS-1
  const r1 = TOTAL_ROWS - 2;
  const r2 = TOTAL_ROWS - 1;
  for (let c = 0; c < BOARD_COLS; c++) {
    if (c !== 4 && c !== 5 && c !== 6) board[r1][c] = "L";
    if (c !== 5) board[r2][c] = "L";
  }
  // Overhang at (4, r1-1) so 3 of 4 corners around T center (5, r1) are occupied
  board[r1 - 1][4] = "J";

  const state = {
    ...createInitialState(() => 0.3),
    board,
    active: { type: "T", rotation: 2, x: 4, y: r1 - 1 },
    lastAction: "rotate",
    lastKickIndex: 0,
    score: 0,
    lines: 0,
    level: 1,
  };
  const locked = lockActivePiece(state);
  assert.equal(locked.lines, 2);
  assert.equal(locked.score, 1200);
  assert.equal(locked.callout, "T-SPIN DOUBLE");
  assert.equal(locked.backToBack, true);
});

test("gravity speeds up monotonically with level and movePiece prevents out-of-bounds", () => {
  assert.ok(gravityIntervalMs(1) > gravityIntervalMs(5));
  assert.ok(gravityIntervalMs(5) > gravityIntervalMs(15));
  const state = createInitialState(() => 0.5);
  let cur = state;
  for (let i = 0; i < 20; i++) cur = movePiece(cur, -1, 0, false);
  assert.ok(getPieceCells(cur.active).every(([x]) => x >= 0));
});
