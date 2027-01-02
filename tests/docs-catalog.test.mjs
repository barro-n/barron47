import assert from 'node:assert/strict';
import test from 'node:test';
import { withDefaultDocs, loadDocs, getDocBySlug, saveDoc, deleteDoc, DEFAULT_PRIVACY_DOC } from '../app/lib/docs-store.ts';
import { MULTIVISION_GUARD_GUIDE } from '../app/docs/multivision-guard/guide.ts';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatDocumentUpdatedAt } from '../app/docs/doc-date.ts';

test('public catalog includes every stored document plus built-in privacy and guide', () => {
  const custom = { ...DEFAULT_PRIVACY_DOC, slug: 'custom', title: 'Custom article' };
  const docs = withDefaultDocs([custom]);
  assert.deepEqual(docs.map((doc) => doc.slug), ['privacy', 'custom', 'multivision-guard']);
  assert.equal(docs[1], custom);
});

test('public catalog preserves both edited privacy and edited guide', () => {
  const privacy = { ...DEFAULT_PRIVACY_DOC, title: 'Edited privacy' };
  const guideOverride = { ...MULTIVISION_GUARD_GUIDE, title: 'Edited guide' };
  const docs = withDefaultDocs([privacy, guideOverride]);
  assert.deepEqual(docs, [privacy, guideOverride]);
  assert.deepEqual(withDefaultDocs([]), [DEFAULT_PRIVACY_DOC, MULTIVISION_GUARD_GUIDE]);
});

test('published date is stable across server and visitor timezones', () => {
  const original = process.env.TZ;
  try {
    for (const zone of ['UTC', 'America/Chicago', 'Pacific/Honolulu', 'Asia/Tokyo']) {
      process.env.TZ = zone;
      assert.equal(formatDocumentUpdatedAt('2027-01-01T00:00:00.000Z'), 'Updated Jan 1, 2027');
    }
    assert.equal(formatDocumentUpdatedAt('not a date'), 'Updated recently');
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test('existing production docs gain the guide in admin and saved guide edits survive reload', () => {
  const previousDir = process.env.DATA_DIR;
  const temporaryDir = mkdtempSync(join(tmpdir(), 'b47-docs-'));
  process.env.DATA_DIR = temporaryDir;
  try {
    const custom = { ...DEFAULT_PRIVACY_DOC, slug: 'custom', title: 'Existing document' };
    const file = join(temporaryDir, 'docs.json');
    writeFileSync(file, JSON.stringify([custom]));
    assert.ok(loadDocs().some((doc) => doc.slug === 'multivision-guard'));
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), [custom]);

    const changed = saveDoc({ ...MULTIVISION_GUARD_GUIDE, title: 'Edited in Admin', body: 'Updated installation steps.' });
    assert.equal(changed.ok, true);
    assert.equal(getDocBySlug('multivision-guard').title, 'Edited in Admin');
    assert.equal(getDocBySlug('multivision-guard').body, 'Updated installation steps.');
    assert.deepEqual(getDocBySlug('custom'), custom);
    assert.equal(loadDocs().filter((doc) => doc.slug === 'multivision-guard').length, 1);
    assert.equal(deleteDoc('multivision-guard').status, 409);
  } finally {
    if (previousDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDir;
    rmSync(temporaryDir, { recursive: true, force: true });
  }
});
