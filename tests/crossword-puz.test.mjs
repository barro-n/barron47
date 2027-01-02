import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePuz } from '../app/lib/crossword-puz.ts';
import { parseNytMini } from '../app/lib/crossword-nyt.ts';
import { getCrosswordBanksForTest, toPublicCrosswordPuzzle, getDailyCrosswordPuzzle } from '../app/lib/crossword.ts';
import { getServerDailyCrosswordPuzzle } from '../app/lib/crossword-server.ts';

function fixture(title = 'Original fixture') {
  const sample = getCrosswordBanksForTest().mini[0];
  const header = Buffer.alloc(0x34);
  header.write('ACROSS&DOWN\0', 2, 'ascii');
  header.write('1.3\0', 0x18, 'ascii');
  header[0x2c] = sample.cols;
  header[0x2d] = sample.rows;
  const clues = [...sample.across, ...sample.down].sort((a,b) => a.number - b.number || (a.direction === 'across' ? -1 : 1));
  header.writeUInt16LE(clues.length, 0x2e);
  const solution = sample.grid.join('').replaceAll('#', '.');
  return Buffer.concat([header, Buffer.from(solution), Buffer.from(solution.replace(/[A-Z]/g, '-')), Buffer.from([title,'Test author','Test copyright',...clues.map(c=>c.clue),''].join('\0')+'\0', 'utf8')]);
}

function nytFixture(date) {
  const sample = getCrosswordBanksForTest().mini[0];
  return {
    publicationDate: date,
    constructors: ['Test author'],
    copyright: 'Test copyright',
    body: [{
      dimensions: { height: sample.rows, width: sample.cols },
      cells: [...sample.grid.join('')].map(answer => answer === '#' ? {} : { answer }),
      clues: [...sample.across, ...sample.down].map(clue => ({
        direction: clue.direction,
        label: String(clue.number),
        text: [{ plain: clue.clue }],
        cells: Array.from({ length: clue.length }, (_, i) =>
          (clue.row + (clue.direction === 'down' ? i : 0)) * sample.cols + clue.col + (clue.direction === 'across' ? i : 0)),
      })),
    }],
  };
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

test('NYT Mini parser attributes and identifies the puzzle separately, including untitled puzzles', () => {
  const raw = fixture();
  const mini = parsePuz(raw, 'mini');
  assert.equal(mini.variant, 'mini');
  assert.equal(mini.source, 'The New York Times');
  assert.match(mini.id, /^nyt-mini-/);
  assert.notEqual(mini.id, parsePuz(raw).id);
  assert.equal(parsePuz(fixture(''), 'mini').title, 'The Mini Crossword');
  const pub = toPublicCrosswordPuzzle('mini', undefined, { ...getDailyCrosswordPuzzle('mini'), puzzle: mini });
  assert.equal(pub.puzzleId, mini.id);
  assert.equal('grid' in pub, false);
  assert.ok(pub.down.every(clue => !('answer' in clue)));
});

test('direct NYT JSON import validates dates, clues, grid, and attribution', () => {
  const date = '2027-01-01';
  const raw = nytFixture(date);
  const sample = getCrosswordBanksForTest().mini[0];
  const imported = parseNytMini(raw, date);
  assert.deepEqual(imported.grid, sample.grid);
  assert.deepEqual(imported.across, sample.across);
  assert.deepEqual(imported.down, sample.down);
  assert.equal(imported.author, 'Test author');
  assert.equal(imported.source, 'The New York Times');
  assert.match(imported.id, /^nyt-mini-/);
  assert.throws(() => parseNytMini(raw, '2027-01-02'));
  assert.throws(() => parseNytMini({ ...raw, body: [] }, date));
  const missingClue = structuredClone(raw);
  missingClue.body[0].clues.pop();
  assert.throws(() => parseNytMini(missingClue, date));
  const wrongCells = structuredClone(raw);
  wrongCells.body[0].clues[0].cells.reverse();
  assert.throws(() => parseNytMini(wrongCells, date));
  const rebus = structuredClone(raw);
  rebus.body[0].cells.find(cell => cell.answer).answer = 'AB';
  assert.throws(() => parseNytMini(rebus, date));
  const pub = toPublicCrosswordPuzzle('mini', date, { ...getDailyCrosswordPuzzle('mini', date), puzzle: imported });
  assert.equal('grid' in pub, false);
  assert.ok(pub.across.every(clue => !('answer' in clue)));
});

test('daily downloader deduplicates requests, persists the dated puzzle and reuses it for checks', async (t) => {
  const { mkdtempSync, writeFileSync, readFileSync, rmSync, chmodSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { getCrosswordCycleDate } = await import('../app/lib/crossword.ts');
  const dir = mkdtempSync(join(tmpdir(), 'b47-crossword-test-'));
  const vars = ['DATA_DIR', 'CROSSWORD_USA_TODAY_ENABLED', 'CROSSWORD_NYT_MINI_ENABLED', 'CROSSWORD_XWORD_DL'];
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
    process.env.CROSSWORD_NYT_MINI_ENABLED = '0';
    process.env.CROSSWORD_XWORD_DL = command;
    const date = getCrosswordCycleDate();
    const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, `https://www.nytimes.com/svc/crosswords/v6/puzzle/mini/${date}.json`);
      assert.equal(options.headers.Accept, 'application/json');
      return Response.json(nytFixture(date));
    });
    const disabledMini = await getServerDailyCrosswordPuzzle('mini', date);
    assert.equal(disabledMini.puzzle.id, getDailyCrosswordPuzzle('mini', date).puzzle.id);
    process.env.CROSSWORD_NYT_MINI_ENABLED = '1';
    const [one, two, miniOne, miniTwo] = await Promise.all([
      getServerDailyCrosswordPuzzle('crossword', date),
      getServerDailyCrosswordPuzzle('crossword', date),
      getServerDailyCrosswordPuzzle('mini', date),
      getServerDailyCrosswordPuzzle('mini', date),
    ]);
    assert.equal(one.puzzle.source, 'USA TODAY');
    assert.equal(one.puzzle.id, two.puzzle.id);
    assert.equal(miniOne.puzzle.source, 'The New York Times');
    assert.equal(miniOne.puzzle.id, miniTwo.puzzle.id);
    assert.notEqual(one.puzzle.id, miniOne.puzzle.id);
    assert.equal(readFileSync(counter, 'utf8').trim(), `usa --date ${date} --output puzzle.puz`);
    assert.equal(fetchMock.mock.callCount(), 1);
    const persisted = JSON.parse(readFileSync(join(dir, 'crossword-usa', date + '.json'), 'utf8'));
    assert.equal(persisted.date, date);
    assert.ok(persisted.puz);
    const persistedMini = JSON.parse(readFileSync(join(dir, 'crossword-nyt-mini', date + '.json'), 'utf8'));
    assert.equal(persistedMini.date, date);
    assert.equal(JSON.parse(persistedMini.nytJson).publicationDate, date);
    process.env.CROSSWORD_USA_TODAY_ENABLED = '0';
    process.env.CROSSWORD_NYT_MINI_ENABLED = '0';
    const later = await getServerDailyCrosswordPuzzle('crossword', date);
    assert.equal(later.puzzle.id, one.puzzle.id);
    assert.equal((await getServerDailyCrosswordPuzzle('mini', date)).puzzle.id, miniOne.puzzle.id);
    const fresh = await import('../app/lib/crossword-server.ts?cache-reload');
    assert.equal((await fresh.getServerDailyCrosswordPuzzle('mini', date)).puzzle.id, miniOne.puzzle.id);
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    for (const key of vars) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('NYT unavailable responses pin a fallback without retrying or invoking xword-dl', async (t) => {
  const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { getCrosswordCycleDate } = await import('../app/lib/crossword.ts');
  const dir = mkdtempSync(join(tmpdir(), 'b47-nyt-fallback-'));
  const vars = ['DATA_DIR', 'CROSSWORD_NYT_MINI_ENABLED', 'CROSSWORD_USA_TODAY_ENABLED', 'CROSSWORD_XWORD_DL'];
  const saved = Object.fromEntries(vars.map(key => [key, process.env[key]]));
  try {
    process.env.DATA_DIR = dir;
    process.env.CROSSWORD_NYT_MINI_ENABLED = '1';
    process.env.CROSSWORD_USA_TODAY_ENABLED = '0';
    process.env.CROSSWORD_XWORD_DL = '/nonexistent/downloader';
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('Forbidden', { status: 403 }));
    const date = getCrosswordCycleDate();
    const expected = getDailyCrosswordPuzzle('mini', date).puzzle.id;
    assert.equal((await getServerDailyCrosswordPuzzle('mini', date)).puzzle.id, expected);
    assert.equal((await getServerDailyCrosswordPuzzle('mini', date)).puzzle.id, expected);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'crossword-nyt-mini', date + '.json'), 'utf8')), { date, puz: null });
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    for (const key of vars) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
