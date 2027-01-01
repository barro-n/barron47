import assert from "node:assert/strict";
import test from "node:test";
import { restoreWindows } from "../app/workspace/persistence.ts";
const win = { id: "reader", x: 200, y: 100, w: 800, h: 500, minimized: false, maximized: true };
test("workspace restores layout order and window states", () => {
  const saved = [win, { ...win, id: "tetris", minimized: true }];
  assert.deepEqual(restoreWindows(JSON.stringify(saved), ["reader", "tetris"], 1440, 900), saved);
});
test("workspace rejects corrupt records and clamps offscreen layouts", () => {
  assert.deepEqual(restoreWindows("broken", ["reader"], 400, 700), []);
  assert.deepEqual(restoreWindows('{}', ["reader"], 400, 700), []);
  const restored = restoreWindows(JSON.stringify([{ ...win, x: 9999, y: -30 }, win, { ...win, id: "unknown" }, { ...win, id: "tetris", w: "900" }]), ["reader", "tetris"], 400, 700);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].w, 400);
  assert.equal(restored[0].x, 0);
  assert.equal(restored[0].y, 60);
});
