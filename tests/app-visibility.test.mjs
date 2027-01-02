import assert from 'node:assert/strict';
import test from 'node:test';
import { apps, isDevOnlyApp } from '../app/workspace/apps.ts';

test('VIG and Multivision are available outside Development Mode', () => {
  assert.equal(isDevOnlyApp('vig'), false);
  assert.equal(isDevOnlyApp('multivision'), false);
  assert.equal(apps.vig.path, '/vig');
  assert.equal(apps.multivision.path, '/multivision');
  assert.equal(isDevOnlyApp('shop'), true);
});
