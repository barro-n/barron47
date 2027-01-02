import { createHash } from "node:crypto";
import { cellKey, computeCellNumbers, type CrosswordClue, type CrosswordPuzzle } from "./crossword.ts";

function invalid(): never {
  throw new Error("Unsupported or invalid NYT Mini response.");
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}

function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) return invalid();
  return value;
}

function dimension(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 5 || value > 25) return invalid();
  return value;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function clueText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!Array.isArray(value)) return text(object(value).plain);
  return value.map((part) => typeof part === "string" ? part : text(object(part).plain)).join("").trim();
}

/** Normalize the authorized NYT Games v6 Mini JSON into the server's crossword model. */
export function parseNytMini(value: unknown, date: string): CrosswordPuzzle {
  const response = object(value);
  if (text(response.publicationDate).slice(0, 10) !== date) return invalid();
  const bodies = array(response.body);
  if (bodies.length !== 1) return invalid();
  const body = object(bodies[0]);
  const dimensions = object(body.dimensions);
  const rows = dimension(dimensions.height ?? dimensions.rows);
  const cols = dimension(dimensions.width ?? dimensions.cols);
  const cells = array(body.cells);
  if (cells.length !== rows * cols) return invalid();
  const circles: string[] = [];
  const solution = cells.map((entry, i) => {
    const cell = object(entry);
    if (cell.answer === undefined || cell.answer === null || cell.answer === "") return "#";
    if (typeof cell.answer !== "string" || !/^[A-Z]$/.test(cell.answer)) return invalid();
    if (cell.circled === true || cell.circle === true) circles.push(cellKey(Math.floor(i / cols), i % cols));
    return cell.answer;
  }).join("");
  const grid = Array.from({ length: rows }, (_, row) => solution.slice(row * cols, (row + 1) * cols));
  const numbers = computeCellNumbers(grid);

  const expected = new Map<string, { clue: Omit<CrosswordClue, "clue">; indices: number[] }>();
  for (const [key, number] of Object.entries(numbers)) {
    const [row, col] = key.split(",").map(Number);
    for (const direction of ["across", "down"] as const) {
      const dr = direction === "down" ? 1 : 0;
      const dc = direction === "across" ? 1 : 0;
      if (grid[row - dr]?.[col - dc] && grid[row - dr][col - dc] !== "#") continue;
      const indices: number[] = [];
      let r = row;
      let c = col;
      while (grid[r]?.[c] && grid[r][c] !== "#") {
        indices.push(r * cols + c);
        r += dr;
        c += dc;
      }
      if (indices.length < 2) continue;
      expected.set(indices.join(","), { indices, clue: {
        number, direction, row, col, length: indices.length,
        answer: indices.map((i) => solution[i]).join(""),
      } });
    }
  }

  const across: CrosswordClue[] = [];
  const down: CrosswordClue[] = [];
  const used = new Set<string>();
  const covered = new Set<number>();
  for (const entry of array(body.clues)) {
    const source = object(entry);
    const indices = array(source.cells);
    if (!indices.every((i) => typeof i === "number" && Number.isInteger(i))) return invalid();
    const key = indices.join(",");
    const target = expected.get(key);
    if (!target || used.has(key)) return invalid();
    if (source.label !== undefined && Number(source.label) !== target.clue.number) return invalid();
    const direction = text(source.direction).toLowerCase();
    if (direction && direction !== target.clue.direction) return invalid();
    const clue = clueText(source.text);
    if (!clue || clue.length > 4000) return invalid();
    used.add(key);
    target.indices.forEach((i) => covered.add(i));
    (target.clue.direction === "across" ? across : down).push({ ...target.clue, clue });
  }
  if (!across.length || !down.length || expected.size !== used.size || covered.size !== solution.replaceAll("#", "").length) return invalid();
  across.sort((a, b) => a.number - b.number);
  down.sort((a, b) => a.number - b.number);
  const author = array(response.constructors).map((entry) => typeof entry === "string" ? entry.trim() : text(object(entry).name)).filter(Boolean).join(", ");
  const copyright = text(response.copyright) || (typeof response.copyright === "number" ? String(response.copyright) : "");
  const id = "nyt-mini-" + createHash("sha256").update(JSON.stringify({ date, grid, across, down })).digest("hex").slice(0, 24);
  return { id, variant: "mini", source: "The New York Times", title: "The Mini Crossword", author, copyright, rows, cols, grid, across, down, circles };
}
