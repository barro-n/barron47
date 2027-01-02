import assert from 'node:assert/strict';
import test from 'node:test';
import { RAPTOR_VIDEO_RATIO, resizeRaptorPlayer } from '../app/multivision/player-size.ts';

test('Raptor resize locks the player, excluding sidebar and controls', () => {
  for (const [extraWidth, extraHeight] of [[284, 144], [4, 65]]) {
    const size = resizeRaptorPlayer(1030, 611, extraWidth, extraHeight, 1440, 900);
    assert.ok(Math.abs((size.w - extraWidth) - RAPTOR_VIDEO_RATIO * (size.h - extraHeight)) <= 1.5);
  }
});

test('Raptor stays within desktop size while preserving video ratio', () => {
  const size = resizeRaptorPlayer(2000, 1600, 284, 144, 1200, 620);
  assert.ok(size.w <= 1200);
  assert.ok(size.h <= 620);
  assert.ok(Math.abs((size.w - 284) - RAPTOR_VIDEO_RATIO * (size.h - 144)) <= 1.5);
});

test('Raptor keeps a usable player when dragging smaller', () => {
  const size = resizeRaptorPlayer(1, 1, 284, 144, 1440, 900);
  assert.ok(size.w - 284 >= 240);
  assert.ok(size.h - 144 >= 135);
});
