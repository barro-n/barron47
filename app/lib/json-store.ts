import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

let tmpCounter = 0;

/**
 * Atomically write JSON to disk using a unique temp file in the same directory
 * followed by rename(), so concurrent readers or crashes never observe truncated JSON.
 */
export function writeJsonAtomic(filePath: string, data: unknown, space?: number): void {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  tmpCounter = (tmpCounter + 1) % 1_000_000;
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${tmpCounter}.tmp`;
  const payload = JSON.stringify(data, null, space) + "\n";
  try {
    writeFileSync(tmpPath, payload, "utf8");
    renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup of temp file
    }
    throw err;
  }
}

export type JsonFileStat = { mtimeMs: number; size: number } | null;

export function statJsonFile(filePath: string): JsonFileStat {
  try {
    const info = statSync(filePath);
    return { mtimeMs: info.mtimeMs, size: info.size };
  } catch {
    return null;
  }
}

export type JsonReadResult<T> =
  | { status: "ok"; value: T; stat: { mtimeMs: number; size: number } }
  | { status: "missing" }
  | { status: "error"; error: unknown };

/**
 * Read and parse a JSON file while distinguishing ENOENT ("missing") from
 * corrupt/unreadable files ("error") so callers can avoid overwriting recoverable data.
 */
export function readJsonSafe<T>(filePath: string): JsonReadResult<T> {
  try {
    const info = statSync(filePath);
    const raw = readFileSync(filePath, "utf8");
    return {
      status: "ok",
      value: JSON.parse(raw) as T,
      stat: { mtimeMs: info.mtimeMs, size: info.size },
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === "ENOENT") return { status: "missing" };
    return { status: "error", error: err };
  }
}
