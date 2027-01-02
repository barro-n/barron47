import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { getNoticeLinks } from '../app/multivision/notice-links.ts';

const notice = readFileSync(new URL('../app/multivision/MultivisionNotice.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app/multivision/MultivisionApp.tsx', import.meta.url), 'utf8');

test('notice locks Continue for ten seconds and never auto-dismisses', () => {
  assert.match(notice, /NOTICE_DURATION_MS = 10000/);
  assert.match(notice, /disabled=\{remaining > 0\}/);
  assert.match(notice, /onClick=\{onComplete\}/);
  assert.doesNotMatch(notice, /onComplete\(\)/);
  assert.match(notice, /visibilitychange/);
});

test('notice gates the iframe, remembers completion, and has a development-only replay', () => {
  assert.ok(app.indexOf('if (noticeStatus === "required")') < app.indexOf('<iframe'));
  assert.match(app, /localStorage\.setItem\(NOTICE_STORAGE_KEY, "seen"\)/);
  assert.match(app, /\{devMode && \(\s*<button[^>]+onClick=\{\(\) => setNoticeStatus\("required"\)\}/);
});

test('blocker links select supported browser editions', () => {
  assert.match(getNoticeLinks('Mozilla Firefox/130').ublock, /addons\.mozilla\.org/);
  assert.match(getNoticeLinks('Chrome/140').ublock, /chromewebstore\.google\.com/);
  assert.equal(getNoticeLinks('Chrome/140').ublockName, 'uBlock Origin Lite');
  assert.match(getNoticeLinks('Chrome/140 Edg/140').ublock, /microsoftedge\.microsoft\.com/);
  assert.match(getNoticeLinks('Version/18 Safari/605').ublock, /apps\.apple\.com/);
  assert.match(getNoticeLinks('Chrome/140 OPR/130').abp, /opera$/);
});

test('guide is routed and provides the actual extension archive download', () => {
  const guide = readFileSync(new URL('../app/docs/multivision-guard/guide.ts', import.meta.url), 'utf8');
  assert.match(guide, /https:\/\/barron47\.com\/multivision\/multivision-guard\.zip/);
  assert.match(notice, /https:\/\/docs\.barron47\.com\/docs\/multivision-guard/);
  assert.ok(existsSync(new URL('../public/multivision/multivision-guard.zip', import.meta.url)));
  assert.ok(existsSync(new URL('../app/docs/multivision-guard/page.tsx', import.meta.url)));
});
