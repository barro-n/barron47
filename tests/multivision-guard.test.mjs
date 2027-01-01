import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { isPortalUrl, directChildFrame, isPlayerPopup } from '../extensions/multivision-guard/policy.js';

const player = 'https://stream.example/embed?t=a&autoplay=1';
const pdf = 'https://docs.example/file.pdf';
const portal = 'https://barron47.com/?app=multivision';
const frames = [
  { frameId: 0, parentFrameId: -1, url: portal },
  { frameId: 1, parentFrameId: 0, url: player },
  { frameId: 2, parentFrameId: 1, url: 'https://ad.example/frame' },
  { frameId: 3, parentFrameId: 0, url: pdf },
];
const snapshot = { players: [player], otherFrames: [pdf] };
const check = (overrides = {}) => isPlayerPopup({ pageUrl: portal, sourceFrameId: 2, frames, snapshot, ...overrides });

test('extension is restricted to the real barron47 HTTPS origins', () => {
  assert.equal(isPortalUrl(portal), true);
  assert.equal(isPortalUrl('https://www.barron47.com/multivision'), true);
  assert.equal(isPortalUrl('https://barron47.com.evil.example'), false);
  assert.equal(isPortalUrl('http://barron47.com'), false);
  assert.equal(isPortalUrl('https://barron47.com:7777'), false);
  assert.equal(check({ pageUrl: 'https://example.com' }), false);
});

test('closes new tabs from the Multivision player and descendant frames', () => {
  assert.equal(directChildFrame(frames, 2)?.frameId, 1);
  assert.equal(check(), true);
  assert.equal(check({ sourceFrameId: 1 }), true);
  assert.equal(check({ pageUrl: 'https://barron47.com/?app=tetris' }), true);
});

test('leaves ordinary portal links and unrelated iframe popups alone', () => {
  assert.equal(check({ sourceFrameId: 0 }), false);
  assert.equal(check({ sourceFrameId: 3 }), false);
  assert.equal(check({ sourceFrameId: 999 }), false);
  assert.equal(check({ snapshot: { players: [], otherFrames: [pdf] } }), false);
});

test('handles redirected player documents without guessing when multiple embeds are ambiguous', () => {
  const redirected = frames.map(frame => frame.frameId === 1 ? { ...frame, url: 'https://stream.example/watch' } : frame);
  assert.equal(check({ frames: redirected }), true);
  const crossOrigin = frames.map(frame => frame.frameId === 1 ? { ...frame, url: 'https://cdn.example/watch' } : frame);
  assert.equal(check({ frames: crossOrigin }), false);
  assert.equal(check({ frames: crossOrigin.filter(frame => frame.frameId !== 3), snapshot: { players: [player], otherFrames: [] } }), true);
});

test('manifest uses local code with minimal permissions', () => {
  const manifest = JSON.parse(readFileSync(new URL('../extensions/multivision-guard/manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['webNavigation']);
  assert.deepEqual(manifest.host_permissions, ['https://barron47.com/*', 'https://www.barron47.com/*']);
  assert.equal(manifest.background.service_worker, 'background.js');
});

test('browser event handler removes only the new tab, never the source tab', async () => {
  const { handleNavigationTarget } = await import('../extensions/multivision-guard/background.js');
  const removed = [];
  let badge = null;
  const api = {
    tabs: {
      get: async () => ({ url: portal }),
      sendMessage: async () => snapshot,
      remove: async tabId => { removed.push(tabId); },
    },
    webNavigation: { getAllFrames: async () => frames },
    action: {
      setBadgeBackgroundColor: async () => {},
      setBadgeText: async data => { badge = data; },
      setTitle: async () => {},
    },
  };

  await handleNavigationTarget({ sourceTabId: 10, sourceFrameId: 2, tabId: 11 }, api);
  assert.deepEqual(removed, [11]);
  assert.deepEqual(badge, { tabId: 10, text: '!' });

  await handleNavigationTarget({ sourceTabId: 10, sourceFrameId: 0, tabId: 12 }, api);
  await handleNavigationTarget({ sourceTabId: 10, sourceFrameId: 3, tabId: 13 }, api);
  await handleNavigationTarget({ sourceTabId: 10, sourceFrameId: 1, tabId: 10 }, api);
  assert.deepEqual(removed, [11]);
});

test('a missing content script never causes an unattributed tab to close', async () => {
  const { handleNavigationTarget } = await import('../extensions/multivision-guard/background.js');
  const api = {
    tabs: {
      get: async () => ({ url: portal }),
      sendMessage: async () => { throw new Error('No receiver'); },
      remove: async () => assert.fail('unattributed tab was closed'),
    },
    webNavigation: { getAllFrames: async () => frames },
  };
  await handleNavigationTarget({ sourceTabId: 1, sourceFrameId: 2, tabId: 3 }, api);
});
