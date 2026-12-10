import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cascadeWindows,
  detectSnapZone,
  fitIconPosition,
  fitWindow,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  parseWorkspaceState,
  raiseWindow,
  resizeWindow,
  snapWindow,
  tileWindows,
  unsnapWindow,
} from '../app/window-state.ts';

const state = { open: true, minimized: false, maximized: false, x: 420, y: 96, width: 560, height: 440, z: 21 };

test('opening and resizing keep desktop window controls in the viewport', () => {
  const fitted = fitWindow(state, 900, 600);
  assert.equal(fitted.x, 328);
  assert.equal(fitted.y, 94);
  assert.ok(fitted.x + fitted.width <= 900 - 12);
  assert.ok(fitted.y + fitted.height <= 600 - 66);
  assert.equal(fitWindow(fitted, 900, 600), fitted);
});

test('drag bounds use rendered dimensions and leave mobile document flow alone', () => {
  const oversized = { ...state, x: 5000, y: -500, width: 1200, height: 1000 };
  const fitted = fitWindow(oversized, 900, 600);
  assert.equal(fitted.x, 12);
  assert.equal(fitted.y, 8);
  assert.equal(fitWindow(oversized, 390, 844), oversized);
});

test('repeated focus keeps layers below the taskbar and preserves window state', () => {
  let windows = { archive: state, library: { ...state, z: 22, minimized: true } };
  for (let i = 0; i < 2000; i++) windows = raiseWindow(windows, i % 2 ? 'library' : 'archive');
  assert.equal(windows.library.z, 22);
  assert.equal(windows.archive.z, 21);
  assert.equal(windows.library.minimized, true);
  assert.equal(windows.archive.x, state.x);
  assert.equal(raiseWindow(windows, 'library'), windows);
});

test('the first app opens above desktop icons even with legacy initial layers', () => {
  const windows = { archive: { ...state, z: 15 }, console: { ...state, z: 16 } };
  const next = raiseWindow(windows, 'console');
  assert.ok(next.console.z > 20);
  assert.ok(next.console.z > next.archive.z);
});

test('window resizing respects minimum dimensions and viewport edges', () => {
  const shrunk = resizeWindow(state, 'se', -500, -500, 1280, 800);
  assert.equal(shrunk.width, MIN_WINDOW_WIDTH);
  assert.equal(shrunk.height, MIN_WINDOW_HEIGHT);
  assert.equal(shrunk.x, state.x);
  assert.equal(shrunk.y, state.y);

  const westGrow = resizeWindow(state, 'nw', -600, -200, 1280, 800);
  assert.equal(westGrow.x, 12);
  assert.equal(westGrow.y, 8);
  assert.equal(westGrow.x + westGrow.width, state.x + state.width);
  assert.equal(westGrow.y + westGrow.height, state.y + state.height);
});

test('edge snapping detects zones and positions windows accurately', () => {
  assert.equal(detectSnapZone(5, 200, 1280), 'left');
  assert.equal(detectSnapZone(1275, 200, 1280), 'right');
  assert.equal(detectSnapZone(500, 6, 1280), 'top');
  assert.equal(detectSnapZone(500, 200, 1280), null);
  assert.equal(detectSnapZone(5, 200, 700), null);

  const left = snapWindow(state, 'left', 1280, 800);
  const right = snapWindow(state, 'right', 1280, 800);
  assert.equal(left.x, 8);
  assert.equal(left.maximized, false);
  assert.deepEqual(left.restore, { x: state.x, y: state.y, width: state.width, height: state.height });
  assert.equal(right.x, left.x + left.width + 8);
  assert.equal(snapWindow(state, 'top', 1280, 800).maximized, true);

  // Dragging a snapped or maximized window restores its pre-snap size anchored under the cursor.
  const unsnapped = unsnapWindow(left, 640, 120, 0.5, 12, 1280, 800);
  assert.equal(unsnapped.width, state.width);
  assert.equal(unsnapped.height, state.height);
  assert.equal(unsnapped.maximized, false);
  assert.equal(unsnapped.restore, undefined);
  assert.equal(unsnapped.x, 640 - state.width * 0.5);
  assert.equal(unsnapped.y, 108);

  // Even a full-height window without saved restore bounds shortens on drag.
  const fullHeightNoRestore = { ...state, x: 8, y: 8, width: 628, height: 726, restore: undefined };
  const shortened = unsnapWindow(fullHeightNoRestore, 640, 200, 0.5, 12, 1280, 800, { width: 560, height: 440 });
  assert.equal(shortened.height, 440);
  assert.equal(shortened.y, 188);
});

test('cascade and tile arrange only visible open windows', () => {
  const windows = {
    projects: { ...state, open: true, minimized: false, z: 21 },
    console: { ...state, open: true, minimized: false, z: 22 },
    systems: { ...state, open: true, minimized: true, z: 23 },
  };
  const cascaded = cascadeWindows(windows, 1280, 800);
  assert.equal(cascaded.projects.x, 48);
  assert.equal(cascaded.console.x, 80);
  assert.equal(cascaded.systems, windows.systems);

  const tiled = tileWindows(windows, 1280, 800);
  assert.equal(tiled.projects.x, 8);
  assert.equal(tiled.console.x, tiled.projects.x + tiled.projects.width + 8);
  assert.equal(tiled.systems, windows.systems);
});

test('icon positions clamp to viewport and persisted workspaces validate safely', () => {
  const clamped = fitIconPosition({ x: 5000, y: -20 }, 1280, 800, 8);
  assert.equal(clamped.x, 1280 - 92);
  assert.equal(clamped.y, 8);

  const defaults = {
    windows: { projects: state },
    icons: { projects: { x: 16, y: 16 } },
    prefs: { scanlines: false, grid: true },
  };
  assert.equal(parseWorkspaceState('{bad json', defaults), defaults);

  const restored = parseWorkspaceState(
    JSON.stringify({
      windows: { projects: { open: true, x: 120, width: 50 } },
      icons: { projects: { x: 200, y: 120 } },
      prefs: { scanlines: true, grid: false },
    }),
    defaults,
  );
  assert.equal(restored.windows.projects.x, 120);
  assert.equal(restored.windows.projects.width, MIN_WINDOW_WIDTH);
  assert.deepEqual(restored.icons.projects, { x: 200, y: 120 });
  assert.deepEqual(restored.prefs, { scanlines: true, grid: false });
});
