import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { getCrosswordCycleDate, getDailyCrosswordPuzzle, getNextCrosswordRefresh, type CrosswordVariant } from "./crossword.ts";
import { parsePuz } from "./crossword-puz.ts";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";

const run = promisify(execFile);
type DailyPuzzle = ReturnType<typeof getDailyCrosswordPuzzle>;
type CacheRecord = { date: string; puz: string | null };
const pending = new Map<string, Promise<DailyPuzzle["puzzle"] | null>>();
const decisions = new Map<string, DailyPuzzle["puzzle"] | null>();

function enabled() {
  return process.env.CROSSWORD_USA_TODAY_ENABLED === "1";
}

function cachePath(date: string) {
  return path.resolve(process.env.DATA_DIR?.trim() || "./data", "crossword-usa", date + ".json");
}

function cachedPuzzle(date: string): DailyPuzzle["puzzle"] | null | undefined {
  const file = cachePath(date);
  if (decisions.has(file)) return decisions.get(file);
  const result = readJsonSafe<CacheRecord>(file);
  if (result.status === "missing") return undefined;
  if (result.status !== "ok" || result.value?.date !== date) return null;
  if (result.value.puz === null) return null;
  try {
    if (typeof result.value.puz !== "string" || result.value.puz.length > 1_400_000) return null;
    return parsePuz(Buffer.from(result.value.puz, "base64"));
  } catch {
    return null;
  }
}

async function download(date: string): Promise<Buffer> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "b47-crossword-"));
  try {
    const command = process.env.CROSSWORD_XWORD_DL?.trim() || "xword-dl";
    // No shell interpolation; the outlet and filename are fixed and date is server-derived.
    await run(command, ["usa", "--date", date, "--output", "puzzle.puz"], {
      cwd: dir, timeout: 20_000, maxBuffer: 128 * 1024, killSignal: "SIGKILL",
    });
    const file = path.join(dir, "puzzle.puz");
    if (statSync(file).size > 1024 * 1024) throw new Error("Puzzle too large");
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Publish one immutable selection per reset. A failed download pins the original bank for the day. */
async function prepare(date: string): Promise<DailyPuzzle["puzzle"] | null> {
  const file = cachePath(date);
  const cached = cachedPuzzle(date);
  if (cached !== undefined) return cached;
  if (!enabled() || date !== getCrosswordCycleDate()) return null;
  const existing = pending.get(file);
  if (existing) return existing;
  const task = (async () => {
    let puzzle: DailyPuzzle["puzzle"] | null = null;
    let puz: string | null = null;
    try {
      const bytes = await download(date);
      puzzle = parsePuz(bytes);
      puz = bytes.toString("base64");
    } catch {
      console.warn("[crossword] USA TODAY download unavailable; using the original daily puzzle.");
    }
    try {
      writeJsonAtomic(file, { date, puz } satisfies CacheRecord);
    } catch {
      // Never publish an imported puzzle without durable storage for answer checking.
      console.warn("[crossword] Could not persist daily selection; using the original daily puzzle.");
      puzzle = null;
    }
    decisions.set(file, puzzle);
    // Only today's decision needs an in-memory pin; historical puzzles are stored on disk.
    for (const old of decisions.keys()) {
      if (old !== file) decisions.delete(old);
    }
    return puzzle;
  })();
  pending.set(file, task);
  try { return await task; }
  finally { pending.delete(file); }
}

export async function getServerDailyCrosswordPuzzle(variant: CrosswordVariant, date?: string): Promise<DailyPuzzle> {
  const base = getDailyCrosswordPuzzle(variant, date);
  if (variant === "mini") return base;
  const puzzle = await prepare(base.date);
  return puzzle ? { ...base, puzzle } : base;
}

/** Start on a running server, not during a build. Requests also trigger a missed reset. */
export function startCrosswordRefresh(): () => void {
  if (!enabled()) return () => {};
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const refresh = () => {
    if (stopped) return;
    void prepare(getCrosswordCycleDate()).catch(() => console.warn("[crossword] Daily refresh failed."));
    timer = setTimeout(refresh, Math.max(100, getNextCrosswordRefresh().getTime() - Date.now()));
    timer.unref();
  };
  refresh();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
