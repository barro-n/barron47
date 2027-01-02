import path from "node:path";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";
import {
  getDailyWordlePuzzle,
  getNextWordleRefresh,
  getWordleCycleDate,
  isValidWordleDate,
  type DailyWordlePuzzle,
} from "./wordle.ts";

type NytWordleRecord = {
  date: string;
  puzzleNumber: number;
  word: string;
} | {
  date: string;
  word: null;
};

const pending = new Map<string, Promise<DailyWordlePuzzle | null>>();
const decisions = new Map<string, DailyWordlePuzzle | null>();

function isNytWordleEnabled(): boolean {
  return process.env.WORDLE_NYT_ENABLED !== "0";
}

function cachePath(date: string): string {
  return path.resolve(process.env.DATA_DIR?.trim() || "./data", "wordle-nyt", `${date}.json`);
}

function cachedPuzzle(date: string): DailyWordlePuzzle | null | undefined {
  const file = cachePath(date);
  if (decisions.has(file)) return decisions.get(file);
  const result = readJsonSafe<NytWordleRecord>(file);
  if (result.status === "missing") return undefined;
  if (result.status !== "ok" || result.value?.date !== date) return null;
  if (!result.value.word || !/^[A-Z]{5}$/.test(result.value.word)) return null;
  const puzzleNumber = typeof result.value.puzzleNumber === "number" && Number.isFinite(result.value.puzzleNumber)
    ? result.value.puzzleNumber
    : getDailyWordlePuzzle(date).puzzleNumber;
  return { date, puzzleNumber, word: result.value.word };
}

async function downloadNytWordle(date: string): Promise<{ puzzleNumber: number; word: string }> {
  const response = await fetch(`https://www.nytimes.com/svc/wordle/v2/${date}.json`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`NYT Wordle unavailable (${response.status})`);
  const data = (await response.json()) as { solution?: unknown; id?: unknown; days_since_launch?: unknown };
  const word = typeof data.solution === "string" ? data.solution.trim().toUpperCase() : "";
  if (!/^[A-Z]{5}$/.test(word)) throw new Error("Invalid NYT Wordle solution");
  const rawNum = typeof data.days_since_launch === "number"
    ? data.days_since_launch
    : typeof data.id === "number"
      ? data.id
      : getDailyWordlePuzzle(date).puzzleNumber;
  const puzzleNumber = Number.isFinite(rawNum) && rawNum > 0 ? Math.floor(rawNum) : getDailyWordlePuzzle(date).puzzleNumber;
  return { puzzleNumber, word };
}

async function prepare(date: string): Promise<DailyWordlePuzzle | null> {
  const file = cachePath(date);
  const cached = cachedPuzzle(date);
  if (cached !== undefined) return cached;
  if (!isNytWordleEnabled() || date !== getWordleCycleDate()) return null;

  const existing = pending.get(file);
  if (existing) return existing;

  const task = (async () => {
    let puzzle: DailyWordlePuzzle | null = null;
    let record: NytWordleRecord = { date, word: null };
    try {
      const nyt = await downloadNytWordle(date);
      puzzle = { date, puzzleNumber: nyt.puzzleNumber, word: nyt.word };
      record = puzzle;
    } catch {
      console.warn(`[wordle] NYT Wordle unavailable for ${date}; using fallback daily word.`);
    }
    try {
      writeJsonAtomic(file, record);
    } catch {
      console.warn("[wordle] Could not persist daily selection; using fallback daily word.");
    }
    decisions.set(file, puzzle);
    const currentFile = cachePath(getWordleCycleDate());
    for (const old of decisions.keys()) {
      if (old !== currentFile) decisions.delete(old);
    }
    return puzzle;
  })();

  pending.set(file, task);
  try {
    return await task;
  } finally {
    pending.delete(file);
  }
}

export async function getServerDailyWordlePuzzle(requestedDate?: string): Promise<DailyWordlePuzzle> {
  const date = isValidWordleDate(requestedDate) ? requestedDate : getWordleCycleDate();
  const base = getDailyWordlePuzzle(date);
  const nyt = await prepare(date);
  return nyt ?? base;
}

/** Refresh NYT Wordle on server startup and every midnight America/Chicago. */
export function startWordleRefresh(): () => void {
  if (!isNytWordleEnabled()) return () => {};
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const refresh = () => {
    if (stopped) return;
    const date = getWordleCycleDate();
    void prepare(date).catch(() => console.warn("[wordle] NYT daily refresh failed."));
    timer = setTimeout(refresh, Math.max(100, getNextWordleRefresh().getTime() - Date.now()));
    timer.unref();
  };
  refresh();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
