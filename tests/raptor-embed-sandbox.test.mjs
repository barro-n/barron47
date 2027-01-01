import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../app/raptor/RaptorApp.tsx', import.meta.url), 'utf8');

test('stream iframe only permits scripts and provider-origin access in its sandbox', () => {
  const iframe = source.match(/<iframe\b[\s\S]*?\/>/)?.[0];
  assert.ok(iframe, 'stream iframe exists');
  const flags = iframe.match(/\bsandbox="([^"]*)"/)?.[1]?.split(/\s+/);
  assert.deepEqual(flags, ['allow-scripts', 'allow-same-origin']);
  assert.match(iframe, /allow="autoplay; fullscreen; picture-in-picture"/);
});

test('Multivision does not expose unsandboxed external player links', () => {
  assert.doesNotMatch(source, /href=\{(?:getAutoplayEmbedUrl\()?activeSource\.url/);
  assert.doesNotMatch(source, /target="_blank"/);
});
