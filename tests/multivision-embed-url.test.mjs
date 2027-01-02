import assert from 'node:assert/strict';
import test from 'node:test';
import { getAutoplayEmbedUrl, getExternalAutoplayEmbedUrl } from '../app/multivision/embed-url.ts';

test('requests autoplay for a plain embed URL', () => {
  assert.equal(getAutoplayEmbedUrl('https://example.com/embed'), 'https://example.com/embed?autoplay=1');
});

test('preserves existing encoded tokens and the fragment', () => {
  const original = 'https://example.com/embed?t=abc%2Fdef%3D~&source=home#player';
  assert.equal(getAutoplayEmbedUrl(original), 'https://example.com/embed?t=abc%2Fdef%3D~&source=home&autoplay=1#player');
});

test('replaces an existing autoplay parameter without duplicating it', () => {
  const url = 'https://example.com/embed?autoplay=0&t=abc&autoplay=false';
  const result = getAutoplayEmbedUrl(url);
  assert.equal(result, 'https://example.com/embed?t=abc&autoplay=1');
  assert.equal(getAutoplayEmbedUrl(result), result);
});

test('sandboxed player only accepts external HTTP(S) embeds', () => {
  const portal = 'https://barron47.com';
  assert.equal(getExternalAutoplayEmbedUrl('https://provider.example/embed?t=abc', portal), 'https://provider.example/embed?t=abc&autoplay=1');
  assert.equal(getExternalAutoplayEmbedUrl('https://barron47.com/anything', portal), null);
  assert.equal(getExternalAutoplayEmbedUrl('javascript:alert(1)', portal), null);
  assert.equal(getExternalAutoplayEmbedUrl('/relative', portal), null);
});
