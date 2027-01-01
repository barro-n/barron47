import assert from 'node:assert/strict';
import test from 'node:test';
import { getAutoplayEmbedUrl } from '../app/raptor/embed-url.ts';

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
