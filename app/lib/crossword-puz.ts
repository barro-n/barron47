import { createHash } from "node:crypto";
import { computeCellNumbers, cellKey, type CrosswordPuzzle, type CrosswordVariant } from "./crossword.ts";

/** Read a standard, unlocked Across Lite .puz file supplied by an authorized source. */
export function parsePuz(bytes: Buffer, variant: CrosswordVariant = "crossword"): CrosswordPuzzle {
  const fail = (): never => { throw new Error("Unsupported or invalid crossword file."); };
  if (bytes.length < 0x34 || bytes.length > 1024 * 1024 ||
      bytes.subarray(2, 14).toString("ascii") !== "ACROSS&DOWN\0") return fail();
  const cols = bytes[0x2c];
  const rows = bytes[0x2d];
  const clueCount = bytes.readUInt16LE(0x2e);
  if (rows < 5 || cols < 5 || rows > 25 || cols > 25 ||
      bytes.readUInt16LE(0x32) !== 0) return fail();
  const count = rows * cols;
  let pos = 0x34 + count * 2;
  if (pos >= bytes.length) return fail();
  const solution = bytes.subarray(0x34, 0x34 + count).toString("ascii").replaceAll(".", "#");
  if (!/^[A-Z#]+$/.test(solution)) return fail();
  const grid = Array.from({ length: rows }, (_, r) => solution.slice(r * cols, (r + 1) * cols));
  const version = bytes.subarray(0x18, 0x1c).toString("ascii");
  const decoder = new TextDecoder(version.startsWith("2.") ? "utf-8" : "windows-1252");
  function readString(): string {
    const end = bytes.indexOf(0, pos);
    if (end < 0) return fail();
    const s = decoder.decode(bytes.subarray(pos, end)).trim();
    pos = end + 1;
    if (s.length > 4000) return fail();
    return s;
  }
  const title = readString() || (variant === "mini" ? "The Mini Crossword" : "");
  const author = readString();
  const copyright = readString();
  const clues = Array.from({ length: clueCount }, readString);
  readString(); // Notes
  // Reject multi-letter cells; retain circled squares when present.
  const circles: string[] = [];
  while (pos + 8 <= bytes.length) {
    const code = bytes.subarray(pos, pos + 4).toString("ascii");
    const len = bytes.readUInt16LE(pos + 4);
    const end = pos + 8 + len;
    if (end >= bytes.length) return fail();
    const extension = bytes.subarray(pos + 8, end);
    if (code === "GRBS" && extension.some((value) => value !== 0)) return fail();
    if (code === "GEXT" && extension.length === count) {
      for (let i = 0; i < count; i++) {
        if (extension[i] & 0x80) circles.push(cellKey(Math.floor(i / cols), i % cols));
      }
    }
    pos = end + 1;
  }
  const numbers = computeCellNumbers(grid);
  const across: CrosswordPuzzle["across"] = [];
  const down: CrosswordPuzzle["down"] = [];
  const covered = new Set<string>();
  let at = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const number = numbers[cellKey(r, c)];
      if (!number) continue;
      for (const direction of ["across", "down"] as const) {
        const dr = direction === "down" ? 1 : 0;
        const dc = direction === "across" ? 1 : 0;
        if (r - dr >= 0 && c - dc >= 0 && grid[r - dr][c - dc] !== "#") continue;
        let answer = "";
        let rr = r;
        let cc = c;
        while (rr < rows && cc < cols && grid[rr][cc] !== "#") {
          answer += grid[rr][cc];
          rr += dr;
          cc += dc;
        }
        if (answer.length < 2) continue;
        const clue = clues[at++];
        if (!clue) return fail();
        for (let i = 0; i < answer.length; i++) covered.add(cellKey(r + i * dr, c + i * dc));
        (direction === "across" ? across : down).push({ number, direction, row: r, col: c, length: answer.length, clue, answer });
      }
    }
  }
  if (!title || !across.length || !down.length || at !== clues.length ||
      covered.size !== solution.replaceAll("#", "").length) return fail();
  return {
    id: (variant === "mini" ? "nyt-mini-" : "usa-") + createHash("sha256").update(bytes).digest("hex").slice(0, 24),
    variant, title, rows, cols, grid, across, down,
    source: variant === "mini" ? "The New York Times" : "USA TODAY", author, copyright, circles,
  };
}
