import test from "node:test";
import assert from "node:assert/strict";
import { bounds, tiles, edges, fit, resize, snapTarget, floating } from "../app/workspace/layout.ts";

function contained(r, size) {
  assert.ok(r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0);
  assert.ok(r.x + r.width <= size.width && r.y + r.height <= size.height);
}
function separate(a, b) {
  assert.ok(
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
  );
}
test("default workspace, halves and quarters stay separate at desktop sizes", () => {
  for (const size of [
    { width: 780, height: 590 },
    { width: 1105, height: 679 },
    { width: 1852, height: 1112 },
  ]) {
    for (const positions of [
      ["library", "directory", "broadcast"],
      ["left", "right"],
      ["ne", "nw", "se", "sw"],
    ]) {
      const rectangles = positions.map((position) => bounds(position, size));
      rectangles.forEach((r, i) => {
        contained(r, size);
        rectangles.slice(i + 1).forEach((other) => separate(r, other));
      });
    }
  }
});
test("drag targets use the canvas origin and corners take priority", () => {
  const size = { width: 950, height: 720 };
  for (const [x, y, expected] of [
    [-20, 4, "nw"],
    [951, 23, "ne"],
    [2, 712, "sw"],
    [960, 722, "se"],
    [480, 10, "full"],
    [14, 200, "left"],
    [945, 320, "right"],
    [150, 100, null],
  ]) {
    assert.equal(snapTarget(x, y, size), expected);
  }
});
test("all eight resize directions preserve the opposite edge and enforce bounds", () => {
  const size = { width: 1290, height: 800 };
  const r = floating(size, 1);
  for (const edge of edges)
    for (const dx of [-3000, 3000])
      for (const dy of [-3000, 3000]) {
        const next = resize(r, edge, dx, dy, size);
        contained(next, size);
        assert.ok(next.width >= 320 && next.height >= 248);
        if (edge.includes("w")) assert.equal(next.x + next.width, r.x + r.width);
        else assert.equal(next.x, r.x);
        if (edge.includes("n")) assert.equal(next.y + next.height, r.y + r.height);
        else assert.equal(next.y, r.y);
      }
  for (const width of [280, 390, 750, 1200])
    contained(fit(r, { width, height: 475 }), { width, height: 475 });
});

test("tiling fills the workspace without overlaps and declines undersized cells", () => {
  const size = { width: 1200, height: 780 };
  for (let count = 1; count <= 6; count++) {
    const grid = tiles(count, size);
    assert.equal(grid.length, count);
    grid.forEach((r, i) => {
      contained(r, size);
      grid.slice(i + 1).forEach((b) => separate(r, b));
    });
  }
  assert.deepEqual(tiles(6, { width: 780, height: 600 }), []);
});

test("compact preferred windows fit the workspace and stay compact on large displays", () => {
  const preferred = { width: 524, height: 552 };
  const size = { width: 2000, height: 1300 };
  const window = floating(size, 0, preferred);
  assert.equal(window.width, preferred.width);
  assert.equal(window.height, preferred.height);
  contained(window, size);
  const small = { width: 400, height: 350 };
  contained(floating(small, 0, preferred), small);
});
