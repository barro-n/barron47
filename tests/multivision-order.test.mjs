import assert from 'node:assert/strict';
import test from 'node:test';
import { moveMatch, orderMatches, parseMatchOrder } from '../app/multivision/match-order.ts';

test('saved match order survives refresh and new matches follow it', () => {
  const order = parseMatchOrder('["c","a","b"]');
  const feed = ['b', 'a', 'd', 'c', 'e'].map(id => ({ id }));
  assert.deepEqual(orderMatches(feed, order).map(m => m.id), ['c', 'a', 'b', 'd', 'e']);
});

test('match can be dropped before or after a different match', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.deepEqual(moveMatch(ids, ids, 'd', 'b', 'before'), ['a', 'd', 'b', 'c']);
  assert.deepEqual(moveMatch(ids, ids, 'a', 'c', 'after'), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveMatch(ids, ids, 'a', 'a', 'after'), ids);
});

test('moving filtered matches preserves hidden match slots', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(moveMatch(ids, ['a', 'c', 'e'], 'e', 'a', 'before'), ['e', 'b', 'a', 'd', 'c']);
});

test('invalid saved data falls back safely', () => {
  assert.deepEqual(parseMatchOrder('broken JSON'), []);
  assert.deepEqual(parseMatchOrder('{"a":1}'), []);
  assert.deepEqual(parseMatchOrder('["a",42,"a","b"]'), ['a', 'b']);
});
