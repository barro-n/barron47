import fs from "node:fs";
import path from "node:path";
import { getDailySpellingBeePuzzle, scoreBeeWord, type SpellingBeePuzzle } from "./spelling-bee.ts";
import { getTodayWordleDate, isValidWordleDate } from "./wordle.ts";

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

  const date = isValidWordleDate(dateStr) ? dateStr : getTodayWordleDate();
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
