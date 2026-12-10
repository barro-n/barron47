export type PieceType = "I" | "O" | "T" | "S" | "Z" | "J" | "L";
export type Rotation = 0 | 1 | 2 | 3;

export const BOARD_COLS = 10;
export const VISIBLE_ROWS = 20;
export const BUFFER_ROWS = 20;
export const TOTAL_ROWS = VISIBLE_ROWS + BUFFER_ROWS;
export const LOCK_DELAY_MS = 500;
export const MAX_LOCK_RESETS = 15;
export const NEXT_PREVIEW_COUNT = 3;

export const PIECE_TYPES: readonly PieceType[] = ["I", "O", "T", "S", "Z", "J", "L"];

/**
 * Official SRS piece coordinates relative to each piece's bounding-box origin (x, y),
 * where +x is right and +y is down.
 * Rotation states: 0 = spawn, 1 = R (CW), 2 = 2 (180), 3 = L (CCW).
 */
export const PIECE_SHAPES: Record<PieceType, Record<Rotation, readonly (readonly [number, number])[]>> = {
  I: {
    0: [[0, 1], [1, 1], [2, 1], [3, 1]],
    1: [[2, 0], [2, 1], [2, 2], [2, 3]],
    2: [[0, 2], [1, 2], [2, 2], [3, 2]],
    3: [[1, 0], [1, 1], [1, 2], [1, 3]],
  },
  O: {
    0: [[1, 0], [2, 0], [1, 1], [2, 1]],
    1: [[1, 0], [2, 0], [1, 1], [2, 1]],
    2: [[1, 0], [2, 0], [1, 1], [2, 1]],
    3: [[1, 0], [2, 0], [1, 1], [2, 1]],
  },
  T: {
    0: [[1, 0], [0, 1], [1, 1], [2, 1]],
    1: [[1, 0], [1, 1], [2, 1], [1, 2]],
    2: [[0, 1], [1, 1], [2, 1], [1, 2]],
    3: [[1, 0], [0, 1], [1, 1], [1, 2]],
  },
  S: {
    0: [[1, 0], [2, 0], [0, 1], [1, 1]],
    1: [[1, 0], [1, 1], [2, 1], [2, 2]],
    2: [[1, 1], [2, 1], [0, 2], [1, 2]],
    3: [[0, 0], [0, 1], [1, 1], [1, 2]],
  },
  Z: {
    0: [[0, 0], [1, 0], [1, 1], [2, 1]],
    1: [[2, 0], [1, 1], [2, 1], [1, 2]],
    2: [[0, 1], [1, 1], [1, 2], [2, 2]],
    3: [[1, 0], [0, 1], [1, 1], [0, 2]],
  },
  J: {
    0: [[0, 0], [0, 1], [1, 1], [2, 1]],
    1: [[1, 0], [2, 0], [1, 1], [1, 2]],
    2: [[0, 1], [1, 1], [2, 1], [2, 2]],
    3: [[1, 0], [1, 1], [0, 2], [1, 2]],
  },
  L: {
    0: [[2, 0], [0, 1], [1, 1], [2, 1]],
    1: [[1, 0], [1, 1], [1, 2], [2, 2]],
    2: [[0, 1], [1, 1], [2, 1], [0, 2]],
    3: [[0, 0], [1, 0], [1, 1], [1, 2]],
  },
};

/**
 * Official SRS Wall Kick tables converted to screen coordinates (+x right, +y down).
 * Guideline tables use +y up, so every y-offset is negated here.
 */
const JLSTZ_KICKS: Record<string, readonly (readonly [number, number])[]> = {
  "0>1": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  "1>0": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  "1>2": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  "2>1": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  "2>3": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  "3>2": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  "3>0": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  "0>3": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
};

const I_KICKS: Record<string, readonly (readonly [number, number])[]> = {
  "0>1": [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  "1>0": [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  "1>2": [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  "2>1": [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  "2>3": [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  "3>2": [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  "3>0": [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  "0>3": [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
};

export type ActivePiece = {
  type: PieceType;
  rotation: Rotation;
  x: number;
  y: number;
};

export type Cell = PieceType | null;
export type Board = Cell[][];

export type LockEvent = {
  id: number;
  kind: "lock" | "hard-drop";
  type: PieceType;
  cells: [number, number][];
  dropDistance: number;
  clearedRows: Array<{ row: number; colors: Cell[] }>;
};

export type TetrisState = {
  board: Board;
  active: ActivePiece;
  hold: PieceType | null;
  holdUsed: boolean;
  queue: PieceType[];
  score: number;
  lines: number;
  level: number;
  combo: number;
  backToBack: boolean;
  lastAction: "none" | "move" | "rotate";
  lastKickIndex: number;
  lockTimerMs: number;
  lockResets: number;
  lowestRow: number;
  callout: string;
  gameOver: boolean;
  lastEvent: LockEvent | null;
};

export function createEmptyBoard(): Board {
  return Array.from({ length: TOTAL_ROWS }, () => Array<Cell>(BOARD_COLS).fill(null));
}

export function createBag(rng: () => number = Math.random): PieceType[] {
  const bag: PieceType[] = [...PIECE_TYPES];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export function gravityIntervalMs(level: number): number {
  const clamped = Math.max(1, Math.min(20, level));
  const seconds = Math.pow(0.8 - (clamped - 1) * 0.007, clamped - 1);
  return Math.max(16, Math.round(seconds * 1000));
}

export function getPieceCells(piece: ActivePiece): [number, number][] {
  return PIECE_SHAPES[piece.type][piece.rotation].map(([dx, dy]) => [piece.x + dx, piece.y + dy]);
}

export function canPlace(board: Board, piece: ActivePiece): boolean {
  for (const [x, y] of getPieceCells(piece)) {
    if (x < 0 || x >= BOARD_COLS || y < 0 || y >= TOTAL_ROWS) return false;
    if (board[y][x] !== null) return false;
  }
  return true;
}

function spawnPiece(type: PieceType): ActivePiece {
  return {
    type,
    rotation: 0,
    x: 3,
    // Spawn just above the visible top edge (rows 18-19 in 40-row matrix, with visible rows 20..39).
    y: BUFFER_ROWS - 2,
  };
}

function refillQueue(queue: PieceType[], rng: () => number): PieceType[] {
  const next = [...queue];
  while (next.length < NEXT_PREVIEW_COUNT + 7) {
    next.push(...createBag(rng));
  }
  return next;
}

export function createInitialState(rng: () => number = Math.random): TetrisState {
  const queue = refillQueue([], rng);
  const firstType = queue.shift()!;
  const active = spawnPiece(firstType);
  return {
    board: createEmptyBoard(),
    active,
    hold: null,
    holdUsed: false,
    queue: refillQueue(queue, rng),
    score: 0,
    lines: 0,
    level: 1,
    combo: -1,
    backToBack: false,
    lastAction: "none",
    lastKickIndex: 0,
    lockTimerMs: 0,
    lockResets: 0,
    lowestRow: active.y,
    callout: "",
    gameOver: false,
    lastEvent: null,
  };
}

export function isGrounded(board: Board, piece: ActivePiece): boolean {
  return !canPlace(board, { ...piece, y: piece.y + 1 });
}

export function getGhostY(board: Board, piece: ActivePiece): number {
  let y = piece.y;
  while (canPlace(board, { ...piece, y: y + 1 })) {
    y++;
  }
  return y;
}

function applyLockReset(state: TetrisState, nextActive: ActivePiece): Pick<TetrisState, "lockTimerMs" | "lockResets" | "lowestRow"> {
  if (nextActive.y > state.lowestRow) {
    return { lockTimerMs: 0, lockResets: 0, lowestRow: nextActive.y };
  }
  if (isGrounded(state.board, state.active) && state.lockResets < MAX_LOCK_RESETS) {
    return {
      lockTimerMs: 0,
      lockResets: state.lockResets + 1,
      lowestRow: state.lowestRow,
    };
  }
  return {
    lockTimerMs: state.lockTimerMs,
    lockResets: state.lockResets,
    lowestRow: state.lowestRow,
  };
}

export function movePiece(state: TetrisState, dx: number, dy: number, softDrop = false): TetrisState {
  if (state.gameOver) return state;
  const candidate: ActivePiece = {
    ...state.active,
    x: state.active.x + dx,
    y: state.active.y + dy,
  };
  if (!canPlace(state.board, candidate)) return state;
  const lock = applyLockReset(state, candidate);
  return {
    ...state,
    active: candidate,
    score: state.score + (softDrop && dy > 0 ? dy : 0),
    lastAction: "move",
    lastKickIndex: 0,
    ...lock,
  };
}

export function rotatePiece(state: TetrisState, dir: 1 | -1): TetrisState {
  if (state.gameOver) return state;
  if (state.active.type === "O") return state;
  const from = state.active.rotation;
  const to = (((from + dir) % 4) + 4) % 4 as Rotation;
  const key = `${from}>${to}`;
  const kicks = state.active.type === "I" ? I_KICKS[key] : JLSTZ_KICKS[key];
  if (!kicks) return state;

  for (let i = 0; i < kicks.length; i++) {
    const [kx, ky] = kicks[i];
    const candidate: ActivePiece = {
      ...state.active,
      rotation: to,
      x: state.active.x + kx,
      y: state.active.y + ky,
    };
    if (canPlace(state.board, candidate)) {
      const lock = applyLockReset(state, candidate);
      return {
        ...state,
        active: candidate,
        lastAction: "rotate",
        lastKickIndex: i,
        ...lock,
      };
    }
  }
  return state;
}

function detectTSpin(state: TetrisState): "none" | "mini" | "full" {
  if (state.active.type !== "T" || state.lastAction !== "rotate") return "none";
  const cx = state.active.x + 1;
  const cy = state.active.y + 1;
  const corners: readonly [number, number][] = [
    [cx - 1, cy - 1],
    [cx + 1, cy - 1],
    [cx - 1, cy + 1],
    [cx + 1, cy + 1],
  ];
  const occupied = corners.map(([x, y]) => {
    if (x < 0 || x >= BOARD_COLS || y < 0 || y >= TOTAL_ROWS) return true;
    return state.board[y][x] !== null;
  });
  const count = occupied.filter(Boolean).length;
  if (count < 3) return "none";
  // Front corners by rotation: 0=top(0,1), 1=right(1,3), 2=bottom(2,3), 3=left(0,2)
  const frontByRot: Record<Rotation, [number, number]> = {
    0: [0, 1],
    1: [1, 3],
    2: [2, 3],
    3: [0, 2],
  };
  const [f1, f2] = frontByRot[state.active.rotation];
  if ((occupied[f1] && occupied[f2]) || state.lastKickIndex === 4) {
    return "full";
  }
  return "mini";
}

export function lockActivePiece(
  state: TetrisState,
  rng: () => number = Math.random,
  meta: { kind: "lock" | "hard-drop"; dropDistance: number } = { kind: "lock", dropDistance: 0 },
): TetrisState {
  if (state.gameOver) return state;
  const board = state.board.map((row) => [...row]);
  const cells = getPieceCells(state.active);
  const allAboveVisible = cells.every(([, y]) => y < BUFFER_ROWS);

  for (const [x, y] of cells) {
    if (y >= 0 && y < TOTAL_ROWS && x >= 0 && x < BOARD_COLS) {
      board[y][x] = state.active.type;
    }
  }

  const tSpin = detectTSpin(state);

  const clearedRows: Array<{ row: number; colors: Cell[] }> = [];
  const remaining: Board = [];
  for (let r = 0; r < TOTAL_ROWS; r++) {
    if (board[r].every((cell) => cell !== null)) {
      clearedRows.push({ row: r, colors: [...board[r]] });
    } else {
      remaining.push(board[r]);
    }
  }
  const cleared = clearedRows.length;
  while (remaining.length < TOTAL_ROWS) {
    remaining.unshift(Array<Cell>(BOARD_COLS).fill(null));
  }

  // Guideline scoring
  let basePoints = 0;
  let difficult = false;
  let callout = "";

  if (tSpin === "full") {
    basePoints = [400, 800, 1200, 1600][cleared] ?? 0;
    difficult = cleared > 0;
    callout = ["T-SPIN", "T-SPIN SINGLE", "T-SPIN DOUBLE", "T-SPIN TRIPLE"][cleared] ?? "T-SPIN";
  } else if (tSpin === "mini") {
    basePoints = [100, 200, 400][cleared] ?? 0;
    difficult = cleared > 0;
    callout = ["T-SPIN MINI", "T-SPIN MINI SINGLE", "T-SPIN MINI DOUBLE"][cleared] ?? "T-SPIN MINI";
  } else if (cleared > 0) {
    basePoints = [0, 100, 300, 500, 800][cleared] ?? 0;
    difficult = cleared === 4;
    callout = ["", "SINGLE", "DOUBLE", "TRIPLE", "TETRIS"][cleared] ?? "";
  }

  let points = basePoints * state.level;
  let nextBackToBack = state.backToBack;
  if (cleared > 0) {
    if (difficult && state.backToBack) {
      points = Math.round(points * 1.5);
      callout = `B2B ${callout}`;
    }
    nextBackToBack = difficult;
  }

  const nextCombo = cleared > 0 ? state.combo + 1 : -1;
  if (nextCombo > 0) {
    points += 50 * nextCombo * state.level;
    callout = callout ? `${callout} · COMBO x${nextCombo}` : `COMBO x${nextCombo}`;
  }

  const nextLines = state.lines + cleared;
  const nextLevel = 1 + Math.floor(nextLines / 10);

  // Spawn next piece
  const nextQueue = [...state.queue];
  const nextType = nextQueue.shift()!;
  const nextActive = spawnPiece(nextType);
  const blockOut = !canPlace(remaining, nextActive);
  const gameOver = allAboveVisible || blockOut;

  return {
    ...state,
    board: remaining,
    active: nextActive,
    holdUsed: false,
    queue: refillQueue(nextQueue, rng),
    score: state.score + points,
    lines: nextLines,
    level: nextLevel,
    combo: nextCombo,
    backToBack: nextBackToBack,
    lastAction: "none",
    lastKickIndex: 0,
    lockTimerMs: 0,
    lockResets: 0,
    lowestRow: nextActive.y,
    callout: gameOver ? "GAME OVER" : callout || state.callout,
    gameOver,
    lastEvent: {
      id: (state.lastEvent?.id ?? 0) + 1,
      kind: meta.kind,
      type: state.active.type,
      cells,
      dropDistance: meta.dropDistance,
      clearedRows,
    },
  };
}

export function hardDrop(state: TetrisState, rng: () => number = Math.random): TetrisState {
  if (state.gameOver) return state;
  const targetY = getGhostY(state.board, state.active);
  const distance = targetY - state.active.y;
  const dropped: TetrisState = {
    ...state,
    active: { ...state.active, y: targetY },
    score: state.score + distance * 2,
    lastAction: distance > 0 ? "move" : state.lastAction,
  };
  return lockActivePiece(dropped, rng, { kind: "hard-drop", dropDistance: distance });
}

export function holdPiece(state: TetrisState, rng: () => number = Math.random): TetrisState {
  if (state.gameOver || state.holdUsed) return state;
  const currentType = state.active.type;
  let nextType: PieceType;
  let nextQueue = state.queue;

  if (state.hold) {
    nextType = state.hold;
  } else {
    nextQueue = [...state.queue];
    nextType = nextQueue.shift()!;
    nextQueue = refillQueue(nextQueue, rng);
  }

  const nextActive = spawnPiece(nextType);
  const gameOver = !canPlace(state.board, nextActive);
  return {
    ...state,
    active: nextActive,
    hold: currentType,
    holdUsed: true,
    queue: nextQueue,
    lastAction: "none",
    lastKickIndex: 0,
    lockTimerMs: 0,
    lockResets: 0,
    lowestRow: nextActive.y,
    callout: gameOver ? "GAME OVER" : state.callout,
    gameOver,
  };
}

export function stepGravity(
  state: TetrisState,
  elapsedMs: number,
  rng: () => number = Math.random,
): TetrisState {
  if (state.gameOver) return state;
  if (!isGrounded(state.board, state.active)) {
    return movePiece(state, 0, 1, false);
  }
  const nextTimer = state.lockTimerMs + elapsedMs;
  if (nextTimer >= LOCK_DELAY_MS) {
    return lockActivePiece(state, rng);
  }
  return { ...state, lockTimerMs: nextTimer };
}
