import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { getPlayerWrapperDocument } from '../app/raptor/embed-url.ts';

const source = readFileSync(new URL('../app/raptor/RaptorApp.tsx', import.meta.url), 'utf8');

test('outer stream wrapper blocks popups and top-level navigation in its sandbox', () => {
  const iframe = source.match(/<iframe\b[\s\S]*?\/>/)?.[0];
  assert.ok(iframe, 'stream iframe exists');
  const flags = iframe.match(/\bsandbox="([^"]*)"/)?.[1]?.split(/\s+/);
  assert.deepEqual(flags, [
    'allow-scripts',
    'allow-same-origin',
    'allow-forms',
    'allow-modals',
    'allow-presentation',
    'allow-pointer-lock',
    'allow-orientation-lock',
  ]);
  for (const flag of flags) {
    assert.doesNotMatch(flag, /^allow-(?:popups|top-navigation)/);
  }
  assert.match(iframe, /allow="autoplay; fullscreen; picture-in-picture"/);
  assert.match(iframe, /srcDoc=\{getPlayerWrapperDocument\(activeEmbedUrl\)\}/);
  assert.doesNotMatch(iframe, /\bsrc=/);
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
