import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePuz } from '../app/lib/crossword-puz.ts';
import { getCrosswordBanksForTest, toPublicCrosswordPuzzle, getDailyCrosswordPuzzle } from '../app/lib/crossword.ts';
import { getServerDailyCrosswordPuzzle } from '../app/lib/crossword-server.ts';

function fixture() {
  const sample = getCrosswordBanksForTest().mini[0];
  const header = Buffer.alloc(0x34);
  header.write('ACROSS&DOWN\0', 2, 'ascii');
  header.write('1.3\0', 0x18, 'ascii');
  header[0x2c] = sample.cols;
  header[0x2d] = sample.rows;
  const clues = [...sample.across, ...sample.down].sort((a,b) => a.number - b.number || (a.direction === 'across' ? -1 : 1));
  header.writeUInt16LE(clues.length, 0x2e);
  const solution = sample.grid.join('').replaceAll('#', '.');
  return Buffer.concat([header, Buffer.from(solution), Buffer.from(solution.replace(/[A-Z]/g, '-')), Buffer.from(['Original fixture','Test author','Test copyright',...clues.map(c=>c.clue),''].join('\0')+'\0', 'utf8')]);
}

test('standard unlocked PUZ imports grid, ordered clues, and attribution without leaking the solution', () => {
  const raw = fixture();
  const imported = parsePuz(raw);
  const original = getCrosswordBanksForTest().mini[0];
  assert.deepEqual(imported.grid, original.grid);
  assert.deepEqual(imported.across, original.across);
  assert.deepEqual(imported.down, original.down);
  assert.equal(imported.author, 'Test author');
  const selected = { ...getDailyCrosswordPuzzle('crossword'), puzzle: imported };
  const pub = toPublicCrosswordPuzzle('crossword', undefined, selected);
  assert.equal(pub.puzzleId, imported.id);
  assert.equal(pub.source, 'USA TODAY');
  assert.equal('grid' in pub, false);
  assert.ok(pub.across.every(clue => !('answer' in clue)));
});

test('malformed, truncated and locked files are rejected', () => {
  const locked = fixture();
  locked.writeUInt16LE(4, 0x32);
  assert.throws(() => parsePuz(locked));
  assert.throws(() => parsePuz(fixture().subarray(0, 60)));
  assert.throws(() => parsePuz(Buffer.from('error')));
});

test('mini remains independent of the external daily puzzle provider', async () => {
  const actual = await getServerDailyCrosswordPuzzle('mini', '2026-12-28');
  assert.equal(actual.puzzle.id, getDailyCrosswordPuzzle('mini', '2026-12-28').puzzle.id);
  assert.equal(actual.puzzle.rows, 5);
});

test('daily downloader deduplicates requests, persists the dated puzzle and reuses it for checks', async () => {
  const { mkdtempSync, writeFileSync, readFileSync, rmSync, chmodSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { getCrosswordCycleDate } = await import('../app/lib/crossword.ts');
  const dir = mkdtempSync(join(tmpdir(), 'b47-crossword-test-'));
  const vars = ['DATA_DIR', 'CROSSWORD_USA_TODAY_ENABLED', 'CROSSWORD_XWORD_DL'];
  const saved = Object.fromEntries(vars.map(key => [key, process.env[key]]));
  try {
    const command = join(dir, 'download-puzzle');
    const counter = join(dir, 'calls.txt');
    const puzzlePath = join(dir, 'original.puz');
    writeFileSync(puzzlePath, fixture());
    writeFileSync(command, `#!/bin/sh
printf '%s\\n' "$*" >> "${counter}"
cp "${puzzlePath}" puzzle.puz
`);
    chmodSync(command, 0o700);
    process.env.DATA_DIR = dir;
    process.env.CROSSWORD_USA_TODAY_ENABLED = '1';
    process.env.CROSSWORD_XWORD_DL = command;
    const date = getCrosswordCycleDate();
    const [one, two] = await Promise.all([
      getServerDailyCrosswordPuzzle('crossword', date),
      getServerDailyCrosswordPuzzle('crossword', date),
    ]);
    assert.equal(one.puzzle.source, 'USA TODAY');
    assert.equal(one.puzzle.id, two.puzzle.id);
    assert.equal(readFileSync(counter, 'utf8').trim(), `usa --date ${date} --output puzzle.puz`);
    const persisted = JSON.parse(readFileSync(join(dir, 'crossword-usa', date + '.json'), 'utf8'));
    assert.equal(persisted.date, date);
    assert.ok(persisted.puz);
    process.env.CROSSWORD_USA_TODAY_ENABLED = '0';
    const later = await getServerDailyCrosswordPuzzle('crossword', date);
    assert.equal(later.puzzle.id, one.puzzle.id);
  } finally {
    for (const key of vars) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
