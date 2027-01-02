import assert from "node:assert/strict";
import test from "node:test";
import { restoreWindows, snappedWindowBounds, unsnappedDragHeight } from "../app/workspace/persistence.ts";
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

test("snapped Multivision restores its docked rectangle and pre-snap bounds after reload", () => {
  const floating = { x: 200, y: 100, w: 800, h: 500 };
  const desktop = { top: 80, height: 780 };
  for (const side of ["left", "right"]) {
    const snapped = {
      id: "raptor", ...snappedWindowBounds(side, 1441, desktop),
      minimized: false, maximized: false, snapSide: side, restoreBounds: floating,
    };
    const [restored] = restoreWindows(JSON.stringify([snapped]), ["raptor"], 1441, 900, desktop);
    assert.deepEqual(restored, snapped);
    const resizedDesktop = { top: 72, height: 688 };
    const [resized] = restoreWindows(JSON.stringify([snapped]), ["raptor"], 1201, 800, resizedDesktop);
    assert.deepEqual(resized, { ...snapped, ...snappedWindowBounds(side, 1201, resizedDesktop) });
  }
});

test("older snapped Multivision windows recover the snap side even if previous bounds were dropped", () => {
  const desktop = { top: 80, height: 780 };
  for (const side of ["left", "right"]) {
    const old = { id: "raptor", ...snappedWindowBounds(side, 1440, desktop), minimized: false, maximized: false };
    const [restored] = restoreWindows(JSON.stringify([old]), ["raptor"], 1440, 900, desktop);
    assert.equal(restored.snapSide, side);
    assert.ok(restored.restoreBounds);
    const fallback = { ...old, w: old.w - 80 };
    assert.equal(restoreWindows(JSON.stringify([fallback]), ["raptor"], 1440, 900, desktop)[0].snapSide, undefined);
    const oldWithBounds = { ...old, restoreBounds: { x: 50, y: 100, w: 700, h: 500 } };
    assert.equal(restoreWindows(JSON.stringify([oldWithBounds]), ["raptor"], 1440, 900, desktop)[0].snapSide, side);
  }
});

test("dragging a snapped window reduces its current height by one third, with a usable minimum", () => {
  const desktop = { top: 72, height: 780 };
  for (const side of ["left", "right"]) {
    const snapped = snappedWindowBounds(side, 1440, desktop);
    assert.equal(unsnappedDragHeight(snapped.h), 520);
  }
  assert.equal(unsnappedDragHeight(601), 401);
  assert.equal(unsnappedDragHeight(300), 240);
});
