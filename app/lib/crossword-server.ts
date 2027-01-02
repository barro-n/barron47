import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { getCrosswordCycleDate, getDailyCrosswordPuzzle, getNextCrosswordRefresh, type CrosswordVariant } from "./crossword.ts";
import { parsePuz } from "./crossword-puz.ts";
import { parseNytMini } from "./crossword-nyt.ts";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";

const run = promisify(execFile);
type DailyPuzzle = ReturnType<typeof getDailyCrosswordPuzzle>;
type CacheRecord = { date: string; puz: string | null } | { date: string; nytJson: string };
const pending = new Map<string, Promise<DailyPuzzle["puzzle"] | null>>();
const decisions = new Map<string, DailyPuzzle["puzzle"] | null>();
const sources = {
  crossword: { env: "CROSSWORD_USA_TODAY_ENABLED", outlet: "usa", cacheDir: "crossword-usa", label: "USA TODAY" },
  mini: { env: "CROSSWORD_NYT_MINI_ENABLED", cacheDir: "crossword-nyt-mini", label: "NYT Mini" },
} as const;
const variants = ["crossword", "mini"] as const;

function enabled(variant: CrosswordVariant) {
  return process.env[sources[variant].env] === "1";
}

function cachePath(variant: CrosswordVariant, date: string) {
  return path.resolve(process.env.DATA_DIR?.trim() || "./data", sources[variant].cacheDir, date + ".json");
}

function cachedPuzzle(variant: CrosswordVariant, date: string): DailyPuzzle["puzzle"] | null | undefined {
  const file = cachePath(variant, date);
  if (decisions.has(file)) return decisions.get(file);
  const result = readJsonSafe<CacheRecord>(file);
  if (result.status === "missing") return undefined;
  if (result.status !== "ok" || result.value?.date !== date) return null;
  try {
    if (variant === "mini" && "nytJson" in result.value) {
      if (typeof result.value.nytJson !== "string" || Buffer.byteLength(result.value.nytJson) > 1024 * 1024) return null;
      return parseNytMini(JSON.parse(result.value.nytJson), date);
    }
    // Continue serving any previously published .puz-based selection unchanged.
    if (!("puz" in result.value) || typeof result.value.puz !== "string" || result.value.puz.length > 1_400_000) return null;
    return parsePuz(Buffer.from(result.value.puz, "base64"), variant);
  } catch {
    return null;
  }
}

async function downloadUsa(date: string): Promise<Buffer> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "b47-crossword-"));
  try {
    const command = process.env.CROSSWORD_XWORD_DL?.trim() || "xword-dl";
    // No shell interpolation; the outlet and filename are fixed and date is server-derived.
    await run(command, [sources.crossword.outlet, "--date", date, "--output", "puzzle.puz"], {
      cwd: dir, timeout: 20_000, maxBuffer: 128 * 1024, killSignal: "SIGKILL",
    });
    const file = path.join(dir, "puzzle.puz");
    if (statSync(file).size > 1024 * 1024) throw new Error("Puzzle too large");
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Fetch the authorized dated NYT JSON directly; no login or external program required. */
async function downloadNytMini(date: string): Promise<string> {
  const response = await fetch(`https://www.nytimes.com/svc/crosswords/v6/puzzle/mini/${date}.json`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
    redirect: "error",
  });
  if (!response.ok || !response.body) throw new Error("NYT Mini unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 1024 * 1024) throw new Error("Puzzle too large");
      chunks.push(value);
    }
    return Buffer.concat(chunks, total).toString("utf8");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Publish one immutable selection per reset. A failed download pins the original bank for the day. */
async function prepare(variant: CrosswordVariant, date: string): Promise<DailyPuzzle["puzzle"] | null> {
  const file = cachePath(variant, date);
  const cached = cachedPuzzle(variant, date);
  if (cached !== undefined) return cached;
  if (!enabled(variant) || date !== getCrosswordCycleDate()) return null;
  const existing = pending.get(file);
  if (existing) return existing;
  const task = (async () => {
    let puzzle: DailyPuzzle["puzzle"] | null = null;
    let record: CacheRecord = { date, puz: null };
    try {
      if (variant === "mini") {
        const nytJson = await downloadNytMini(date);
        puzzle = parseNytMini(JSON.parse(nytJson), date);
        record = { date, nytJson };
      } else {
        const bytes = await downloadUsa(date);
        puzzle = parsePuz(bytes);
        record = { date, puz: bytes.toString("base64") };
      }
    } catch {
      console.warn(`[crossword] ${sources[variant].label} download unavailable; using the original daily puzzle.`);
    }
    try {
      writeJsonAtomic(file, record);
    } catch {
      // Never publish an imported puzzle without durable storage for answer checking.
      console.warn("[crossword] Could not persist daily selection; using the original daily puzzle.");
      puzzle = null;
    }
    decisions.set(file, puzzle);
    // Keep both providers' current decisions; historical puzzles are stored on disk.
    const currentFiles = new Set(variants.map((v) => cachePath(v, getCrosswordCycleDate())));
    for (const old of decisions.keys()) {
      if (!currentFiles.has(old)) decisions.delete(old);
    }
    return puzzle;
  })();
  pending.set(file, task);
  try { return await task; }
  finally { pending.delete(file); }
}

export async function getServerDailyCrosswordPuzzle(variant: CrosswordVariant, date?: string): Promise<DailyPuzzle> {
  const base = getDailyCrosswordPuzzle(variant, date);
  const puzzle = await prepare(variant, base.date);
  return puzzle ? { ...base, puzzle } : base;
}

/** Start on a running server, not during a build. Requests also trigger a missed reset. */
export function startCrosswordRefresh(): () => void {
  if (!variants.some(enabled)) return () => {};
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const refresh = () => {
    if (stopped) return;
    const date = getCrosswordCycleDate();
    for (const variant of variants) {
      if (enabled(variant)) void prepare(variant, date).catch(() => console.warn(`[crossword] ${sources[variant].label} daily refresh failed.`));
    }
    timer = setTimeout(refresh, Math.max(100, getNextCrosswordRefresh().getTime() - Date.now()));
    timer.unref();
  };
  refresh();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
