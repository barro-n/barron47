import type { CrosswordDirection, PublicCrosswordPuzzle } from "./crossword.ts";

export type SavedCrosswordState = {
  date: string;
  puzzleId: string;
  cells: Record<string, string>;
  checks: Record<string, "correct" | "wrong" | "empty">;
  elapsedSec: number;
  solved: boolean;
  selected?: { row: number; col: number };
  direction?: CrosswordDirection;
};

type ProgressState = Omit<SavedCrosswordState, "date" | "puzzleId">;
type PuzzleIdentity = Pick<PublicCrosswordPuzzle, "variant" | "date" | "puzzleId" | "layout">;

function legacyKey(puzzle: PuzzleIdentity) {
  return `barron47-crossword-${puzzle.variant}-v1`;
}

function progressKey(puzzle: PuzzleIdentity) {
  return `barron47-crossword-${puzzle.variant}-v2:${puzzle.date}:${puzzle.puzzleId}`;
}

function isOpen(puzzle: PuzzleIdentity, row: number, col: number) {
  return Number.isInteger(row) && Number.isInteger(col) && puzzle.layout[row]?.[col] === ".";
}

function decodeProgress(raw: string | null, puzzle: PuzzleIdentity, legacy: boolean): SavedCrosswordState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SavedCrosswordState> | null;
    if (!parsed || parsed.date !== puzzle.date || !parsed.cells || typeof parsed.cells !== "object" ||
      Array.isArray(parsed.cells)) return null;
    if (parsed.puzzleId !== puzzle.puzzleId &&
      !(legacy && parsed.puzzleId === undefined && !puzzle.puzzleId.startsWith("usa-") && !puzzle.puzzleId.startsWith("nyt-mini-"))) return null;

    const validKey = (key: string) => {
      if (!/^\d+,\d+$/.test(key)) return false;
      const [row, col] = key.split(",").map(Number);
      return isOpen(puzzle, row, col);
    };
    const cells = Object.fromEntries(Object.entries(parsed.cells).filter(([key, value]) =>
      validKey(key) && typeof value === "string" && /^[A-Z]?$/.test(value),
    ));
    const checks = Object.fromEntries(Object.entries(parsed.checks ?? {}).filter(([key, value]) =>
      validKey(key) && (value === "correct" || value === "wrong" || value === "empty"),
    ));
    const filled = puzzle.layout.every((row, r) => [...row].every((cell, c) =>
      cell === "#" || Boolean(cells[`${r},${c}`]),
    ));

    return {
      date: puzzle.date,
      puzzleId: puzzle.puzzleId,
      cells,
      checks,
      elapsedSec: typeof parsed.elapsedSec === "number" && Number.isFinite(parsed.elapsedSec)
        ? Math.max(0, Math.floor(parsed.elapsedSec)) : 0,
      solved: parsed.solved === true && filled,
      selected: parsed.selected && isOpen(puzzle, parsed.selected.row, parsed.selected.col)
        ? parsed.selected : undefined,
      direction: parsed.direction === "across" || parsed.direction === "down" ? parsed.direction : undefined,
    };
  } catch {
    return null;
  }
}

export function loadCrosswordProgress(storage: Pick<Storage, "getItem">, puzzle: PuzzleIdentity): SavedCrosswordState | null {
  try {
    return decodeProgress(storage.getItem(progressKey(puzzle)), puzzle, false) ??
      decodeProgress(storage.getItem(legacyKey(puzzle)), puzzle, true);
  } catch {
    return null;
  }
}

export function saveCrosswordProgress(storage: Pick<Storage, "setItem">, puzzle: PuzzleIdentity, progress: ProgressState): void {
  try {
    storage.setItem(progressKey(puzzle), JSON.stringify({
      ...progress,
      date: puzzle.date,
      puzzleId: puzzle.puzzleId,
    } satisfies SavedCrosswordState));
  } catch {
    // A storage quota or browser setting must not interrupt the puzzle.
  }
}
