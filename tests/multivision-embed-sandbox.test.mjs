import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { getPlayerWrapperDocument } from '../app/multivision/embed-url.ts';

const source = readFileSync(new URL('../app/multivision/MultivisionApp.tsx', import.meta.url), 'utf8');

test('stream player loads external embed URL directly without blocking playback', () => {
  const iframe = source.match(/<iframe\b[\s\S]*?\/>/)?.[0];
  assert.ok(iframe, 'stream iframe exists');
  assert.doesNotMatch(iframe, /\bsandbox=/);
  assert.match(iframe, /src=\{activeEmbedUrl\}/);
  assert.match(iframe, /allow="autoplay; fullscreen; picture-in-picture"/);
  assert.match(iframe, /referrerPolicy="no-referrer"/);
});

test('Multivision does not expose unsandboxed external player links', () => {
  assert.doesNotMatch(source, /href=\{(?:getAutoplayEmbedUrl\()?activeSource\.url/);
  assert.doesNotMatch(source, /target="_blank"/);
});

test('provider frame inherits the outer sandbox without a direct attribute', () => {
  const doc = getPlayerWrapperDocument('https://example.com/embed?t=abc&autoplay=1');
  const inner = doc.match(/<iframe\b[^>]*>/)?.[0];
  assert.ok(inner);
  assert.match(inner, /src="https:\/\/example\.com\/embed\?t=abc&amp;autoplay=1"/);
  assert.doesNotMatch(inner, /\bsandbox\b/);
  assert.match(inner, /allowfullscreen/);
  assert.match(doc, /default-src 'none'/);
});

test('wrapper escapes characters that could inject HTML or iframe attributes', () => {
  const doc = getPlayerWrapperDocument('https://example.com/embed?t="><script>window.open(1)</script>&x=y');
  assert.doesNotMatch(doc, /<script>/);
  assert.match(doc, /t=&quot;&gt;&lt;script&gt;window.open\(1\)&lt;\/script&gt;&amp;x=y/);
});
