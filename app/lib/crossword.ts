export type CrosswordVariant = "crossword" | "mini";
export type CrosswordDirection = "across" | "down";
export type CrosswordCheckMode = "word" | "puzzle" | "reveal-letter" | "reveal-word";

export type CrosswordClue = {
  number: number;
  direction: CrosswordDirection;
  row: number;
  col: number;
  length: number;
  clue: string;
  answer: string;
};

export type PublicCrosswordClue = Omit<CrosswordClue, "answer">;

export type CrosswordPuzzle = {
  id: string;
  variant: CrosswordVariant;
  title: string;
  rows: number;
  cols: number;
  grid: string[]; // '#' = black square, 'A'-'Z' = answer letter
  across: CrosswordClue[];
  down: CrosswordClue[];
  source?: string;
  author?: string;
  copyright?: string;
  circles?: string[];
};

export type PublicCrosswordPuzzle = {
  puzzleId: string;
  source?: string;
  author?: string;
  copyright?: string;
  circles?: string[];
  variant: CrosswordVariant;
  date: string;
  puzzleNumber: number;
  nextRefreshAt: string;
  title: string;
  rows: number;
  cols: number;
  layout: string[]; // '#' = black square, '.' = open cell
  cellNumbers: Record<string, number>; // "r,c" -> clue number
  across: PublicCrosswordClue[];
  down: PublicCrosswordClue[];
};

// Daily refresh is 12:00 PM CST (UTC-6) = 18:00 UTC.
const REFRESH_UTC_HOUR = 18;
const EPOCH_DATE_MS = Date.UTC(2026, 0, 1, REFRESH_UTC_HOUR, 0, 0);
const DAY_MS = 24 * 60 * 60 * 1000;

export function getCrosswordCycleDate(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - REFRESH_UTC_HOUR * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getNextCrosswordRefresh(now: Date = new Date()): Date {
  const target = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      REFRESH_UTC_HOUR,
      0,
      0,
      0,
    ),
  );
  if (now.getTime() >= target.getTime()) {
    target.setUTCDate(target.getUTCDate() + 1);
  }
  return target;
}

export function isValidCrosswordDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const date = new Date(raw + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === raw;
}

export function cellKey(row: number, col: number): string {
  return `${row},${col}`;
}

/** Largest square cell that fits a phone's board area with 1px gaps and a 2px border.
 *  On very short screens, preserve usable cells and allow vertical scrolling. */
export function getCrosswordFitCellSize(rows: number, cols: number, width: number, height: number): number {
  const widthLimit = Math.floor((width - (cols - 1) - 4) / cols);
  const heightLimit = Math.floor((height - (rows - 1) - 4) / rows);
  return Math.max(1, Math.min(widthLimit, Math.max(16, heightLimit)));
}

/** Return the clue in the requested direction that actually contains this square. */
export function crosswordClueAtCell(
  puzzle: Pick<PublicCrosswordPuzzle, "across" | "down">,
  direction: CrosswordDirection,
  selected: { row: number; col: number },
): PublicCrosswordClue | null {
  return puzzle[direction].find((clue) => direction === "across"
    ? selected.row === clue.row && selected.col >= clue.col && selected.col < clue.col + clue.length
    : selected.col === clue.col && selected.row >= clue.row && selected.row < clue.row + clue.length) ?? null;
}

/** Move through the clue list, changing orientation only when crossing its boundary. */
export function adjacentCrosswordClue(
  puzzle: Pick<PublicCrosswordPuzzle, "across" | "down">,
  direction: CrosswordDirection,
  selected: { row: number; col: number },
  backwards = false,
): PublicCrosswordClue | null {
  const clues = puzzle[direction];
  const opposite = puzzle[direction === "across" ? "down" : "across"];
  if (!clues.length) return opposite[backwards ? opposite.length - 1 : 0] ?? null;
  const current = clues.findIndex((clue) =>
    direction === "across"
      ? selected.row === clue.row && selected.col >= clue.col && selected.col < clue.col + clue.length
      : selected.col === clue.col && selected.row >= clue.row && selected.row < clue.row + clue.length,
  );
  if (current < 0) return clues[backwards ? clues.length - 1 : 0];
  const next = current + (backwards ? -1 : 1);
  if (next >= 0 && next < clues.length) return clues[next];
  return opposite[backwards ? opposite.length - 1 : 0] ?? clues[backwards ? clues.length - 1 : 0];
}

/** Prefer an unfinished square when entering a clue, with a safe fallback for filled words. */
export function firstAvailableCrosswordCell(
  clue: PublicCrosswordClue,
  cells: Record<string, string>,
): { row: number; col: number } {
  for (let i = 0; i < clue.length; i++) {
    const row = clue.row + (clue.direction === "down" ? i : 0);
    const col = clue.col + (clue.direction === "across" ? i : 0);
    if (!cells[cellKey(row, col)]) return { row, col };
  }
  return { row: clue.row, col: clue.col };
}

/** Tab through unfinished words only, preferring an empty cell to a known error. */
export function adjacentUnfinishedCrosswordClue(
  puzzle: Pick<PublicCrosswordPuzzle, "across" | "down">,
  direction: CrosswordDirection,
  selected: { row: number; col: number },
  cells: Record<string, string>,
  checks: Record<string, "correct" | "wrong" | "empty">,
  backwards = false,
): { clue: PublicCrosswordClue; selected: { row: number; col: number } } | null {
  const count = puzzle.across.length + puzzle.down.length;
  let candidate = adjacentCrosswordClue(puzzle, direction, selected, backwards);
  for (let i = 0; i < count && candidate; i++) {
    let wrong: { row: number; col: number } | null = null;
    for (let j = 0; j < candidate.length; j++) {
      const row = candidate.row + (candidate.direction === "down" ? j : 0);
      const col = candidate.col + (candidate.direction === "across" ? j : 0);
      const key = cellKey(row, col);
      if (!cells[key]) return { clue: candidate, selected: { row, col } };
      if (checks[key] === "wrong" && !wrong) wrong = { row, col };
    }
    if (wrong) return { clue: candidate, selected: wrong };
    candidate = adjacentCrosswordClue(puzzle, candidate.direction, candidate, backwards);
  }
  return null;
}

/** Advance past already-filled crossing letters without leaving the current word. */
export function nextUnfilledCrosswordCell(
  puzzle: Pick<PublicCrosswordPuzzle, "layout">,
  direction: CrosswordDirection,
  selected: { row: number; col: number },
  cells: Record<string, string>,
): { row: number; col: number } | null {
  const dr = direction === "down" ? 1 : 0;
  const dc = direction === "across" ? 1 : 0;
  let row = selected.row + dr;
  let col = selected.col + dc;
  while (puzzle.layout[row]?.[col] === ".") {
    if (!cells[cellKey(row, col)]) return { row, col };
    row += dr;
    col += dc;
  }
  return null;
}

/** Follow the physical grid in row-major (Across) or column-major (Down) order. */
export function stepCrosswordCell(
  puzzle: Pick<PublicCrosswordPuzzle, "rows" | "cols" | "layout">,
  selected: { row: number; col: number },
  direction: CrosswordDirection,
  delta: -1 | 1,
): { row: number; col: number } | null {
  const across = direction === "across";
  const span = across ? puzzle.cols : puzzle.rows;
  const index = across ? selected.row * span + selected.col : selected.col * span + selected.row;
  for (let i = index + delta; i >= 0 && i < puzzle.rows * puzzle.cols; i += delta) {
    const row = across ? Math.floor(i / span) : i % span;
    const col = across ? i % span : Math.floor(i / span);
    if (puzzle.layout[row][col] !== "#") return { row, col };
  }
  return null;
}

/** Backspace follows clue order, crossing black squares and row/column boundaries. */
export function previousCrosswordCell(
  puzzle: Pick<PublicCrosswordPuzzle, "across" | "down">,
  direction: CrosswordDirection,
  selected: { row: number; col: number },
): { row: number; col: number } | null {
  const clues = puzzle[direction];
  const index = clues.findIndex((clue) =>
    direction === "across"
      ? selected.row === clue.row && selected.col >= clue.col && selected.col < clue.col + clue.length
      : selected.col === clue.col && selected.row >= clue.row && selected.row < clue.row + clue.length,
  );
  if (index < 0) return null;
  const clue = clues[index];
  if (selected.row !== clue.row || selected.col !== clue.col) {
    return {
      row: selected.row - (direction === "down" ? 1 : 0),
      col: selected.col - (direction === "across" ? 1 : 0),
    };
  }
  // Do not wrap around at the first clue: deleting should never unexpectedly
  // jump to the opposite end of the puzzle.
  const previous = clues[index - 1];
  if (!previous) return null;
  return {
    row: previous.row + (direction === "down" ? previous.length - 1 : 0),
    col: previous.col + (direction === "across" ? previous.length - 1 : 0),
  };
}

/** Backspace moves one square backward; deliberate edits can override autocheck protection. */
export function crosswordBackspaceAction(
  puzzle: Pick<PublicCrosswordPuzzle, "across" | "down">,
  direction: CrosswordDirection,
  selected: { row: number; col: number },
  cells: Record<string, string>,
  checks: Record<string, "correct" | "wrong" | "empty">,
  autoCheck: boolean,
  deliberateErase = false,
): { selected: { row: number; col: number }; erase: { row: number; col: number } | null } {
  const key = cellKey(selected.row, selected.col);
  const erase = cells[key] && (deliberateErase || !autoCheck || checks[key] !== "correct") ? selected : null;
  return { selected: previousCrosswordCell(puzzle, direction, selected) ?? selected, erase };
}

export function computeCellNumbers(grid: string[]): Record<string, number> {
  const rows = grid.length;
  const cols = rows ? grid[0].length : 0;
  const numbers: Record<string, number> = {};
  let nextNum = 1;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c] === "#") continue;
      const startsAcross =
        (c === 0 || grid[r][c - 1] === "#") && c + 1 < cols && grid[r][c + 1] !== "#";
      const startsDown =
        (r === 0 || grid[r - 1][c] === "#") && r + 1 < rows && grid[r + 1][c] !== "#";
      if (startsAcross || startsDown) {
        numbers[cellKey(r, c)] = nextNum++;
      }
    }
  }
  return numbers;
}

function buildPuzzle(
  id: string,
  variant: CrosswordVariant,
  title: string,
  grid: string[],
  acrossClues: Record<string, string>,
  downClues: Record<string, string>,
): CrosswordPuzzle {
  const rows = grid.length;
  const cols = grid[0].length;
  const numbers = computeCellNumbers(grid);
  const across: CrosswordClue[] = [];
  const down: CrosswordClue[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c] === "#") continue;
      const num = numbers[cellKey(r, c)];
      if (!num) continue;

      const startsAcross =
        (c === 0 || grid[r][c - 1] === "#") && c + 1 < cols && grid[r][c + 1] !== "#";
      if (startsAcross) {
        let answer = "";
        let cc = c;
        while (cc < cols && grid[r][cc] !== "#") {
          answer += grid[r][cc];
          cc++;
        }
        across.push({
          number: num,
          direction: "across",
          row: r,
          col: c,
          length: answer.length,
          clue: acrossClues[answer] ?? `Clue for ${answer}`,
          answer,
        });
      }

      const startsDown =
        (r === 0 || grid[r - 1][c] === "#") && r + 1 < rows && grid[r + 1][c] !== "#";
      if (startsDown) {
        let answer = "";
        let rr = r;
        while (rr < rows && grid[rr][c] !== "#") {
          answer += grid[rr][c];
          rr++;
        }
        down.push({
          number: num,
          direction: "down",
          row: r,
          col: c,
          length: answer.length,
          clue: downClues[answer] ?? `Clue for ${answer}`,
          answer,
        });
      }
    }
  }

  return { id, variant, title, rows, cols, grid, across, down };
}

// ---------------------------------------------------------------------------
// Verified 5x5 Daily Mini Bank (rolls daily at 12:00 PM CST / 18:00 UTC)
// Every row and column is a real, exact symmetric intersection.
// ---------------------------------------------------------------------------
const MINI_PUZZLES: CrosswordPuzzle[] = [
  buildPuzzle(
    "mini-01",
    "mini",
    "Heart & Hearth",
    ["HEART", "EMBER", "ABODE", "REDOS", "TRESS"],
    {
      HEART: "Card suit or vital organ",
      EMBER: "Glowing campfire coal",
      ABODE: "Place of residence",
      REDOS: "Second attempts",
      TRESS: "Lock of hair",
    },
    {
      HEART: "Seat of courage",
      EMBER: "Dying spark in the grate",
      ABODE: "Humble home",
      REDOS: "Do-overs",
      TRESS: "Long flowing curl",
    },
  ),
  buildPuzzle(
    "mini-02",
    "mini",
    "Workshop",
    ["CLAMP", "LABOR", "ABIDE", "MODES", "PRESS"],
    {
      CLAMP: "Workbench vise grip",
      LABOR: "Hard work",
      ABIDE: "Put up with or tolerate",
      MODES: "Settings or fashions",
      PRESS: "Push down firmly (or journalism)",
    },
    {
      CLAMP: "Carpenter's tight fastener",
      LABOR: "Day celebrated each September",
      ABIDE: "Follow, as rules",
      MODES: "Ways of operating",
      PRESS: "Printing machine",
    },
  ),
  buildPuzzle(
    "mini-03",
    "mini",
    "Quick Wit",
    ["SHARP", "HONOR", "ANGLE", "ROLES", "PRESS"],
    {
      SHARP: "Razor-keen or clever",
      HONOR: "Deep respect or integrity",
      ANGLE: "Corner measure in degrees",
      ROLES: "Acting parts in a play",
      PRESS: "Iron out wrinkles",
    },
    {
      SHARP: "Half step higher in music",
      HONOR: "Badge of merit",
      ANGLE: "Reporter's viewpoint",
      ROLES: "Jobs on a team",
      PRESS: "News reporters collectively",
    },
  ),
  buildPuzzle(
    "mini-04",
    "mini",
    "Morning Steep",
    ["STEEP", "TRADE", "EATEN", "EDEMA", "PENAL"],
    {
      STEEP: "Soak tea leaves (or very pricey)",
      TRADE: "Swap one thing for another",
      EATEN: "Already consumed",
      EDEMA: "Swelling from excess fluid",
      PENAL: "Relating to punishment or law",
    },
    {
      STEEP: "Sharp, like a mountain trail",
      TRADE: "Skilled craft or exchange",
      EATEN: "Gone from the dinner plate",
      EDEMA: "Medical fluid buildup",
      PENAL: "___ code (criminal law book)",
    },
  ),
  buildPuzzle(
    "mini-05",
    "mini",
    "Latin Square",
    ["SATOR", "AREPO", "TENET", "OPERA", "ROTAS"],
    {
      SATOR: "Planter, in the famous Latin square",
      AREPO: "Mysterious name in the Sator Square",
      TENET: "Core belief (and a Nolan film)",
      OPERA: "Drama set to sweeping music",
      ROTAS: "Wheels, in Latin",
    },
    {
      SATOR: "Sower, in the Sator Square",
      AREPO: "Palindromic partner of OPERA",
      TENET: "Guiding principle",
      OPERA: "La Scala spectacle",
      ROTAS: "Wheels of the ancient square",
    },
  ),
];

// ---------------------------------------------------------------------------
// Daily Cartesian Crossword Bank (10x10 symmetric dual interlocking grids)
// Every single across & down word is 100% verified from real word squares.
// ---------------------------------------------------------------------------
function makeDualCrossword10x10(
  id: string,
  title: string,
  top: CrosswordPuzzle,
  bottom: CrosswordPuzzle,
): CrosswordPuzzle {
  const grid: string[] = [];
  for (let r = 0; r < 10; r++) {
    let row = "";
    for (let c = 0; c < 10; c++) {
      if (r <= 4 && c <= 4) {
        row += top.grid[r][c];
      } else if (r >= 5 && c >= 5) {
        row += bottom.grid[r - 5][c - 5];
      } else {
        row += "#";
      }
    }
    grid.push(row);
  }
  const acrossClues: Record<string, string> = {};
  const downClues: Record<string, string> = {};
  for (const cl of top.across) acrossClues[cl.answer] = cl.clue;
  for (const cl of bottom.across) acrossClues[cl.answer] = cl.clue;
  for (const cl of top.down) downClues[cl.answer] = cl.clue;
  for (const cl of bottom.down) downClues[cl.answer] = cl.clue;
  return buildPuzzle(id, "crossword", title, grid, acrossClues, downClues);
}

const [miniHeart, miniClamp, miniSharp, miniSteep, miniSator] = MINI_PUZZLES;

const FULL_PUZZLES: CrosswordPuzzle[] = [
  makeDualCrossword10x10("cw-01", "Double Feature", miniHeart, miniSharp),
  makeDualCrossword10x10("cw-02", "Workshop Brew", miniClamp, miniSteep),
  makeDualCrossword10x10("cw-03", "Heart & Square", miniHeart, miniSator),
  makeDualCrossword10x10("cw-04", "Sharp Tools", miniClamp, miniSharp),
  makeDualCrossword10x10("cw-05", "Ancient Tea", miniSator, miniSteep),
  makeDualCrossword10x10("cw-06", "Classic Edition", miniSharp, miniSator),
  makeDualCrossword10x10("cw-07", "Midday Edition", miniClamp, miniSator),
];

function getBank(variant: CrosswordVariant): CrosswordPuzzle[] {
  return variant === "mini" ? MINI_PUZZLES : FULL_PUZZLES;
}

export function getDailyCrosswordPuzzle(
  variant: CrosswordVariant,
  requestedDate?: string,
): {
  puzzle: CrosswordPuzzle;
  date: string;
  puzzleNumber: number;
  nextRefreshAt: string;
} {
  const now = new Date();
  const date =
    requestedDate && isValidCrosswordDate(requestedDate)
      ? requestedDate
      : getCrosswordCycleDate(now);
  const [y, m, d] = date.split("-").map(Number);
  const cycleMs = Date.UTC(y, m - 1, d, REFRESH_UTC_HOUR, 0, 0);
  const daysSinceEpoch = Math.floor((cycleMs - EPOCH_DATE_MS) / DAY_MS);
  const bank = getBank(variant);
  const idx = ((daysSinceEpoch % bank.length) + bank.length) % bank.length;
  return {
    puzzle: bank[idx],
    date,
    puzzleNumber: Math.max(1, daysSinceEpoch + 1),
    nextRefreshAt: getNextCrosswordRefresh(now).toISOString(),
  };
}

export function toPublicCrosswordPuzzle(
  variant: CrosswordVariant,
  requestedDate?: string,
  selected = getDailyCrosswordPuzzle(variant, requestedDate),
): PublicCrosswordPuzzle {
  const { puzzle, date, puzzleNumber, nextRefreshAt } = selected;
  const layout = puzzle.grid.map((row) =>
    row
      .split("")
      .map((ch) => (ch === "#" ? "#" : "."))
      .join(""),
  );
  const cellNumbers = computeCellNumbers(puzzle.grid);
  return {
    puzzleId: puzzle.id,
    source: puzzle.source,
    author: puzzle.author,
    copyright: puzzle.copyright,
    circles: puzzle.circles,
    variant,
    date,
    puzzleNumber,
    nextRefreshAt,
    title: puzzle.title,
    rows: puzzle.rows,
    cols: puzzle.cols,
    layout,
    cellNumbers,
    across: puzzle.across.map((c) => ({
      number: c.number,
      direction: c.direction,
      row: c.row,
      col: c.col,
      length: c.length,
      clue: c.clue,
    })),
    down: puzzle.down.map((c) => ({
      number: c.number,
      direction: c.direction,
      row: c.row,
      col: c.col,
      length: c.length,
      clue: c.clue,
    })),
  };
}

export function checkCrosswordCells(
  puzzle: CrosswordPuzzle,
  userCells: Record<string, string>,
  mode: CrosswordCheckMode,
  targetClue?: { number: number; direction: CrosswordDirection },
  targetCell?: { row: number; col: number },
): {
  solved: boolean;
  checked: Record<string, "correct" | "wrong" | "empty">;
  revealed: Record<string, string>;
} {
  const checked: Record<string, "correct" | "wrong" | "empty"> = {};
  const revealed: Record<string, string> = {};

  let totalOpen = 0;
  let totalCorrect = 0;
  for (let r = 0; r < puzzle.rows; r++) {
    for (let c = 0; c < puzzle.cols; c++) {
      const ch = puzzle.grid[r][c];
      if (ch === "#") continue;
      totalOpen++;
      const k = cellKey(r, c);
      if ((userCells[k] || "").trim().toUpperCase() === ch) {
        totalCorrect++;
      }
    }
  }
  const isReveal = mode === "reveal-word" || mode === "reveal-letter";
  const applyToKey = (r: number, c: number) => {
    if (!Number.isInteger(r) || !Number.isInteger(c)) return;
    const ch = puzzle.grid[r]?.[c];
    if (!ch || ch === "#") return;
    const k = cellKey(r, c);
    const val = (userCells[k] || "").trim().toUpperCase();
    if (isReveal) {
      if (val !== ch && !(k in revealed)) totalCorrect++;
      revealed[k] = ch;
      checked[k] = "correct";
    } else if (!val) {
      checked[k] = "empty";
    } else {
      checked[k] = val === ch ? "correct" : "wrong";
    }
  };

  if (mode === "puzzle") {
    for (let r = 0; r < puzzle.rows; r++) {
      for (let c = 0; c < puzzle.cols; c++) {
        applyToKey(r, c);
      }
    }
  } else if (mode === "reveal-letter") {
    if (targetCell) applyToKey(targetCell.row, targetCell.col);
  } else if ((mode === "word" || mode === "reveal-word") && targetClue) {
    const list = targetClue.direction === "across" ? puzzle.across : puzzle.down;
    const clue = list.find((cl) => cl.number === targetClue.number);
    if (clue) {
      for (let i = 0; i < clue.length; i++) {
        const rr = clue.direction === "down" ? clue.row + i : clue.row;
        const cc = clue.direction === "across" ? clue.col + i : clue.col;
        applyToKey(rr, cc);
      }
    }
  }

  return {
    solved: totalOpen > 0 && totalCorrect === totalOpen,
    checked,
    revealed,
  };
}

export function getCrosswordBanksForTest(): {
  mini: CrosswordPuzzle[];
  crossword: CrosswordPuzzle[];
} {
  return { mini: MINI_PUZZLES, crossword: FULL_PUZZLES };
}
