import fs from "node:fs";
import path from "node:path";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";
import { getDailySpellingBeePuzzle, scoreBeeWord, type SpellingBeePuzzle } from "./spelling-bee.ts";
import { getNextWordleRefresh, getWordleCycleDate, isValidWordleDate } from "./wordle.ts";

type RawPuzzleRecord = {
  center: string;
  outer: [string, string, string, string, string, string];
  words: string[];
};

let cachedPuzzles: RawPuzzleRecord[] | null = null;

function loadPuzzleBank(): RawPuzzleRecord[] {
  if (cachedPuzzles) return cachedPuzzles;
  try {
    const filePath = path.join(process.cwd(), "app", "lib", "data", "spelling-bee-puzzles.json");
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      cachedPuzzles = parsed as RawPuzzleRecord[];
      return cachedPuzzles;
    }
  } catch {
    // Fall back to built-in curated puzzles if file is unavailable.
  }
  cachedPuzzles = [];
  return cachedPuzzles;
}

const EPOCH_UTC_MS = Date.UTC(2026, 0, 1);
const MS_PER_DAY = 86_400_000;

/**
 * Server-only daily Spelling Bee puzzle loader backed by 365 unique honeycombs
 * in `app/lib/data/spelling-bee-puzzles.json`.
 */
export function getServerDailySpellingBeePuzzle(dateStr?: string): SpellingBeePuzzle {
  const bank = loadPuzzleBank();
  if (bank.length === 0) return getDailySpellingBeePuzzle(dateStr);

  const date = isValidWordleDate(dateStr) ? dateStr : getWordleCycleDate();
  const [y, m, d] = date.split("-").map(Number);
  const dayOffset = Math.floor((Date.UTC(y, m - 1, d) - EPOCH_UTC_MS) / MS_PER_DAY);
  const puzzleNumber = Math.max(1, dayOffset + 1);
  const raw = bank[((dayOffset % bank.length) + bank.length) % bank.length];
  const allLetters = [raw.center, ...raw.outer];

  const pangrams: string[] = [];
  let maxScore = 0;
  for (const w of raw.words) {
    const scored = scoreBeeWord(w, allLetters);
    maxScore += scored.points;
    if (scored.isPangram) pangrams.push(w);
  }

  return {
    date,
    puzzleNumber,
    centerLetter: raw.center,
    outerLetters: [...raw.outer],
    words: raw.words,
    pangrams,
    maxScore,
  };
}

export function getServerSpellingBeeCount(): number {
  return loadPuzzleBank().length;
}

type NytBeeRecord = {
  date: string;
  puzzleNumber: number;
  centerLetter: string;
  outerLetters: string[];
  words: readonly string[];
} | {
  date: string;
  words: null;
};

const pendingBee = new Map<string, Promise<SpellingBeePuzzle | null>>();
const beeDecisions = new Map<string, SpellingBeePuzzle | null>();

function isNytBeeEnabled(): boolean {
  return process.env.SPELLING_BEE_NYT_ENABLED !== "0";
}

function beeCachePath(date: string): string {
  return path.resolve(process.env.DATA_DIR?.trim() || "./data", "spelling-bee-nyt", `${date}.json`);
}

function buildPuzzleFromWords(
  date: string,
  puzzleNumber: number,
  centerLetter: string,
  outerLetters: string[],
  words: string[],
): SpellingBeePuzzle {
  const allLetters = [centerLetter, ...outerLetters];
  const pangrams: string[] = [];
  let maxScore = 0;
  for (const w of words) {
    const scored = scoreBeeWord(w, allLetters);
    maxScore += scored.points;
    if (scored.isPangram) pangrams.push(w);
  }
  return { date, puzzleNumber, centerLetter, outerLetters, words, pangrams, maxScore };
}

function cachedBeePuzzle(date: string): SpellingBeePuzzle | null | undefined {
  const file = beeCachePath(date);
  if (beeDecisions.has(file)) return beeDecisions.get(file);
  const result = readJsonSafe<NytBeeRecord>(file);
  if (result.status === "missing") return undefined;
  if (result.status !== "ok" || result.value?.date !== date || result.value.words === null || !Array.isArray(result.value.words)) return null;
  if (!/^[A-Z]$/.test(result.value.centerLetter) || result.value.outerLetters.length !== 6) return null;
  return buildPuzzleFromWords(
    date,
    result.value.puzzleNumber,
    result.value.centerLetter,
    result.value.outerLetters,
    result.value.words,
  );
}

function extractBalancedJson(source: string, marker: string): string | null {
  const idx = source.indexOf(marker);
  if (idx < 0) return null;
  const start = source.indexOf("{", idx + marker.length);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
}

function parseNytBeeHtml(html: string, expectedDate: string): Omit<NytBeeRecord & { words: string[] }, "puzzleNumber"> | null {
  const rawJson = extractBalancedJson(html, "window.gameData");
  if (!rawJson) return null;
  const parsed = JSON.parse(rawJson) as {
    today?: {
      printDate?: unknown;
      centerLetter?: unknown;
      outerLetters?: unknown;
      answers?: unknown;
    };
  };
  const today = parsed.today;
  if (!today || today.printDate !== expectedDate) return null;
  const centerLetter = typeof today.centerLetter === "string" ? today.centerLetter.trim().toUpperCase() : "";
  if (!/^[A-Z]$/.test(centerLetter)) return null;
  if (!Array.isArray(today.outerLetters) || today.outerLetters.length !== 6) return null;
  const outerLetters = today.outerLetters.map((l) => (typeof l === "string" ? l.trim().toUpperCase() : ""));
  if (outerLetters.some((l) => !/^[A-Z]$/.test(l))) return null;
  if (!Array.isArray(today.answers) || today.answers.length === 0) return null;
  const words = Array.from(
    new Set(today.answers.map((w) => (typeof w === "string" ? w.trim().toUpperCase() : "")).filter((w) => /^[A-Z]{4,}$/.test(w))),
  );
  if (words.length === 0) return null;
  return { date: expectedDate, centerLetter, outerLetters, words };
}

async function downloadNytBee(date: string): Promise<SpellingBeePuzzle> {
  const response = await fetch("https://www.nytimes.com/puzzles/spelling-bee", {
    headers: { Accept: "text/html" },
    signal: AbortSignal.timeout(15_000),
    redirect: "follow",
  });
  if (!response.ok) throw new Error(`NYT Spelling Bee unavailable (${response.status})`);
  const html = await response.text();
  if (html.length > 2 * 1024 * 1024) throw new Error("NYT Spelling Bee HTML too large");
  const parsed = parseNytBeeHtml(html, date);
  if (!parsed) throw new Error("NYT Spelling Bee gameData not found for date");
  const base = getServerDailySpellingBeePuzzle(date);
  return buildPuzzleFromWords(date, base.puzzleNumber, parsed.centerLetter, parsed.outerLetters, parsed.words);
}

async function prepareBee(date: string): Promise<SpellingBeePuzzle | null> {
  const file = beeCachePath(date);
  const cached = cachedBeePuzzle(date);
  if (cached !== undefined) return cached;
  if (!isNytBeeEnabled() || date !== getWordleCycleDate()) return null;

  const existing = pendingBee.get(file);
  if (existing) return existing;

  const task = (async () => {
    let puzzle: SpellingBeePuzzle | null = null;
    let record: NytBeeRecord = { date, words: null };
    try {
      puzzle = await downloadNytBee(date);
      record = {
        date,
        puzzleNumber: puzzle.puzzleNumber,
        centerLetter: puzzle.centerLetter,
        outerLetters: puzzle.outerLetters,
        words: puzzle.words,
      };
    } catch {
      console.warn(`[spelling-bee] NYT Spelling Bee unavailable for ${date}; using fallback daily bank.`);
    }
    try {
      writeJsonAtomic(file, record);
    } catch {
      console.warn("[spelling-bee] Could not persist daily selection; using fallback daily bank.");
    }
    beeDecisions.set(file, puzzle);
    const currentFile = beeCachePath(getWordleCycleDate());
    for (const old of beeDecisions.keys()) {
      if (old !== currentFile) beeDecisions.delete(old);
    }
    return puzzle;
  })();

  pendingBee.set(file, task);
  try {
    return await task;
  } finally {
    pendingBee.delete(file);
  }
}

export async function getServerDailySpellingBeePuzzleAsync(requestedDate?: string): Promise<SpellingBeePuzzle> {
  const date = isValidWordleDate(requestedDate) ? requestedDate : getWordleCycleDate();
  const base = getServerDailySpellingBeePuzzle(date);
  const nyt = await prepareBee(date);
  return nyt ?? base;
}

/** Refresh NYT Spelling Bee on server startup and every midnight America/Chicago. */
export function startSpellingBeeRefresh(): () => void {
  if (!isNytBeeEnabled()) return () => {};
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const refresh = () => {
    if (stopped) return;
    const date = getWordleCycleDate();
    void prepareBee(date).catch(() => console.warn("[spelling-bee] NYT daily refresh failed."));
    timer = setTimeout(refresh, Math.max(100, getNextWordleRefresh().getTime() - Date.now()));
    timer.unref();
  };
  refresh();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
