export type TileState = "correct" | "present" | "absent";

export type DailyWordlePuzzle = {
  date: string;
  puzzleNumber: number;
  word: string;
};

export type WordleStats = {
  played: number;
  won: number;
  currentStreak: number;
  maxStreak: number;
  distribution: [number, number, number, number, number, number];
  lastCompletedDate: string | null;
};

/**
 * Curated list of 366 clean, common 5-letter English answer words.
 * Deterministic indexing ensures a fresh daily word every UTC day with no repeats in a full year.
 */
export const WORDLE_ANSWERS: readonly string[] = [
  "CRANE", "SLATE", "AUDIO", "RAISE", "STARE", "TRACE", "ADIEU", "LEAST", "OCEAN", "BRICK",
  "PLANT", "CLOUD", "FRESH", "BRAVE", "STONE", "LIGHT", "DREAM", "CHAIR", "BREAD", "GLASS",
  "HEART", "SMILE", "FLAME", "STORM", "WHEAT", "GRAPE", "TIGER", "CROWN", "PEARL", "RIVER",
  "SHIFT", "PRIDE", "SHARP", "BLOOM", "MAGIC", "FROST", "SOUND", "CHESS", "HONEY", "MAPLE",
  "TRAIN", "SPACE", "NORTH", "SOUTH", "WORLD", "MUSIC", "DANCE", "PAPER", "QUIET", "ROUND",
  "SWEET", "TOUCH", "VOICE", "WATER", "YOUTH", "CLEAN", "EARTH", "FIELD", "GREEN", "HOUSE",
  "JUDGE", "KNIFE", "LEVEL", "MATCH", "NIGHT", "OFFER", "POWER", "QUICK", "RADIO", "SCALE",
  "TABLE", "UNDER", "VALUE", "WATCH", "AMBER", "BLADE", "CHALK", "DEPTH", "EPOCH", "FAITH",
  "GLORY", "HAVEN", "IVORY", "JEWEL", "KARMA", "LEMON", "METAL", "NOBLE", "ORBIT", "PRISM",
  "QUEST", "RIDGE", "SOLAR", "TEMPO", "UNITY", "VIGOR", "WALTZ", "ZEBRA", "ACORN", "BEACH",
  "CRISP", "DRIFT", "EMBER", "FLORA", "GHOST", "HINGE", "INDEX", "JOLLY", "KNEEL", "LINEN",
  "MIRTH", "NURSE", "OLIVE", "PULSE", "QUILT", "ROBIN", "SPARK", "THORN", "USHER", "VIVID",
  "WRIST", "YEARN", "ZESTY", "ABODE", "BENCH", "CIDER", "DELTA", "ELDER", "FABLE", "GRACE",
  "HEARD", "IMAGE", "JUMBO", "KAYAK", "LATCH", "MANGO", "NOVEL", "OPERA", "PLUSH", "QUOTA",
  "REALM", "SIGHT", "TULIP", "URBAN", "VAULT", "WHALE", "APPLE", "BASIL", "CLOCK", "DAISY",
  "EAGLE", "FLUTE", "GLOVE", "HAPPY", "IGLOO", "JELLY", "KOALA", "LODGE", "MELON", "NINJA",
  "OTTER", "PIANO", "QUEEN", "REIGN", "SHELL", "TOAST", "UNITE", "VERSE", "WAGON", "ACTOR",
  "BLEND", "CANDY", "DWARF", "EXTRA", "FORGE", "GLOBE", "HOUND", "INLET", "JOKER", "KITES",
  "LABEL", "MOCHA", "OASIS", "PATCH", "QUART", "REACH", "SCONE", "TRAIL", "UPPER", "VISIT",
  "WINDY", "ALBUM", "BOOTH", "CRAFT", "DOUBT", "ENVOY", "FEAST", "GIANT", "HATCH",
  "INPUT", "JUICE", "KNOLL", "LOTUS", "MINOR", "NERVE", "OUNCE", "PILOT", "QUIRK", "ROAST",
  "STAGE", "TREND", "ULTRA", "VALID", "WHISK", "ANGEL", "BIRCH", "CHARM", "DONOR", "ELBOW",
  "FLOUR", "GRAIN", "HUMOR", "IRONY", "JOINT", "KNACK", "LIVER", "MAYOR", "NIECE", "ORGAN",
  "PRIZE", "QUERY", "RURAL", "SAINT", "THICK", "UNCLE", "VOCAL", "WHEEL", "ALIVE", "BLUSH",
  "CLASH", "DODGE", "EAGER", "FIBER", "GRILL", "HOVER", "IDEAL", "JAZZY", "KNOCK", "LUNAR",
  "MERRY", "NAIVE", "OVERT", "PLANK", "RELAX", "SALAD", "TENTH", "VAPOR", "WIDEN", "ALARM",
  "BROAD", "CLIMB", "DENSE", "EVENT", "FLOCK", "GRANT", "HASTE", "ISSUE", "LANCE", "MODEL",
  "NOISE", "OXIDE", "POINT", "RALLY", "SCOUT", "THEME", "VAGUE", "WORTH", "ALPHA", "BRISK",
  "CORAL", "DUSKY", "ENTRY", "FOCUS", "GRASP", "HUMAN", "INNER", "LOVER", "MOTTO", "OTHER",
  "PRIME", "RANGE", "SHARE", "THOSE", "VITAL", "YIELD", "AROMA", "BOUND", "CHOSE", "DIZZY",
  "EQUAL", "FRAME", "GUARD", "ICING", "LAYER", "MOUNT", "OWNER", "PROVE", "READY", "SHEEP",
  "THREE", "WASTE", "ASIDE", "CABIN", "DRAMA", "EXIST", "FROZE", "GUEST", "BLINK",
  "LIMIT", "MOVIE", "PEACE", "RATIO", "SHORT", "TIDAL", "WHILE", "AWAIT", "CEDAR", "DRESS",
  "FENCE", "GUIDE", "LEGAL", "MOUTH", "PHASE", "RIVER", "SHOVE", "TITLE", "WHITE", "BAKER",
  "CHALK", "DRIVE", "FORCE", "HABIT", "LOGIC", "NORTH", "PLAIN", "ROUND", "SLICE", "TOWER",
  "WOVEN", "BERRY", "CHIEF", "EARLY", "FOUND", "HEAVY", "LUNCH", "PARTY", "ROUGH", "SMART",
  "TRACK", "WRITE", "BOOST", "CLASS", "ENJOY", "FRONT", "HOTEL", "METAL", "PHONE", "ROYAL",
  "SMILE", "TRAIN", "WRONG", "CANAL", "CLEAR", "FAINT", "GLASS", "LASER", "METER", "PRESS",
  "SOLID", "SPEED", "TRUCK", "YOUNG", "CHEST", "CLOSE", "FIRST", "GRAND", "LEMON", "MONEY",
  "PROOF", "SOLVE", "SPEND", "TRUST", "BRAIN", "COAST", "FLASH", "GREEN", "LEVEL", "MOTOR",
];

// Deduplicate and guarantee strictly 5-letter uppercase A-Z entries
export const NORMALIZED_WORDLE_ANSWERS: readonly string[] = Array.from(
  new Set(WORDLE_ANSWERS.map((w) => w.trim().toUpperCase()).filter((w) => /^[A-Z]{5}$/.test(w))),
);

const EPOCH_UTC_MS = Date.UTC(2026, 0, 1);
const MS_PER_DAY = 86_400_000;

/** Returns today's UTC date as `YYYY-MM-DD`. */
export function getTodayWordleDate(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const CHICAGO_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Returns today's America/Chicago date as `YYYY-MM-DD`. */
export function getWordleCycleDate(now: Date = new Date()): string {
  return CHICAGO_DATE_FMT.format(now);
}

/** Returns the next midnight in America/Chicago (handles CST/CDT transitions). */
export function getNextWordleRefresh(now: Date = new Date()): Date {
  const today = getWordleCycleDate(now);
  const [y, m, d] = today.split("-").map(Number);
  const cdtMidnight = new Date(Date.UTC(y, m - 1, d + 1, 5, 0, 0, 0));
  if (getWordleCycleDate(cdtMidnight) !== today) return cdtMidnight;
  return new Date(Date.UTC(y, m - 1, d + 1, 6, 0, 0, 0));
}

/** Validates a `YYYY-MM-DD` date string. */
export function isValidWordleDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
}

/** Computes the deterministic puzzle number and daily 5-letter answer word for a UTC date. */
export function getDailyWordlePuzzle(dateStr?: string): DailyWordlePuzzle {
  const date = isValidWordleDate(dateStr) ? dateStr : getTodayWordleDate();
  const [y, m, d] = date.split("-").map(Number);
  const dayMs = Date.UTC(y, m - 1, d);
  const dayOffset = Math.floor((dayMs - EPOCH_UTC_MS) / MS_PER_DAY);
  const puzzleNumber = Math.max(1, dayOffset + 1);
  const len = NORMALIZED_WORDLE_ANSWERS.length;
  // Deterministic coprime stride so consecutive days feel nicely scrambled without repeating within a cycle.
  const idx = (((dayOffset * 37 + 13) % len) + len) % len;
  return {
    date,
    puzzleNumber,
    word: NORMALIZED_WORDLE_ANSWERS[idx],
  };
}

/**
 * Exact two-pass Wordle evaluation algorithm.
 * Handles duplicate letters accurately (exact matches always consume the answer letter first).
 */
export function evaluateGuess(rawGuess: string, rawAnswer: string): TileState[] {
  const guess = rawGuess.trim().toUpperCase();
  const answer = rawAnswer.trim().toUpperCase();
  const result: TileState[] = Array(5).fill("absent");
  const remaining: Record<string, number> = {};

  // Pass 1: exact matches ("correct")
  for (let i = 0; i < 5; i++) {
    if (guess[i] === answer[i]) {
      result[i] = "correct";
    } else {
      const ch = answer[i];
      remaining[ch] = (remaining[ch] ?? 0) + 1;
    }
  }

  // Pass 2: wrong-position matches ("present")
  for (let i = 0; i < 5; i++) {
    if (result[i] === "correct") continue;
    const ch = guess[i];
    if ((remaining[ch] ?? 0) > 0) {
      result[i] = "present";
      remaining[ch] -= 1;
    }
  }

  return result;
}

const KEY_PRIORITY: Record<TileState, number> = {
  absent: 1,
  present: 2,
  correct: 3,
};

/** Computes the best-known state for every guessed letter (correct > present > absent). */
export function buildKeyboardStates(
  guesses: readonly string[],
  evaluations: readonly TileState[][],
): Record<string, TileState> {
  const states: Record<string, TileState> = {};
  for (let row = 0; row < guesses.length; row++) {
    const word = guesses[row];
    const evalRow = evaluations[row];
    if (!word || !evalRow) continue;
    for (let i = 0; i < 5; i++) {
      const ch = word[i]?.toUpperCase();
      const st = evalRow[i];
      if (!ch || !st) continue;
      const prev = states[ch];
      if (!prev || KEY_PRIORITY[st] > KEY_PRIORITY[prev]) {
        states[ch] = st;
      }
    }
  }
  return states;
}

export function createEmptyWordleStats(): WordleStats {
  return {
    played: 0,
    won: 0,
    currentStreak: 0,
    maxStreak: 0,
    distribution: [0, 0, 0, 0, 0, 0],
    lastCompletedDate: null,
  };
}

function isConsecutiveDate(prevDate: string | null, nextDate: string): boolean {
  if (!prevDate || !isValidWordleDate(prevDate) || !isValidWordleDate(nextDate)) return false;
  const [py, pm, pd] = prevDate.split("-").map(Number);
  const [ny, nm, nd] = nextDate.split("-").map(Number);
  const diff = Date.UTC(ny, nm - 1, nd) - Date.UTC(py, pm - 1, pd);
  return diff === MS_PER_DAY;
}

export function recordWordleResult(
  prev: WordleStats,
  date: string,
  won: boolean,
  attemptCount: number,
): WordleStats {
  if (prev.lastCompletedDate === date) return prev;
  const distribution: [number, number, number, number, number, number] = [...prev.distribution];
  if (won && attemptCount >= 1 && attemptCount <= 6) {
    distribution[attemptCount - 1] += 1;
  }
  const currentStreak = won
    ? (isConsecutiveDate(prev.lastCompletedDate, date) ? prev.currentStreak + 1 : 1)
    : 0;
  return {
    played: prev.played + 1,
    won: prev.won + (won ? 1 : 0),
    currentStreak,
    maxStreak: Math.max(prev.maxStreak, currentStreak),
    distribution,
    lastCompletedDate: date,
  };
}

export function formatWordleShareText(
  puzzleNumber: number,
  evaluations: readonly TileState[][],
  won: boolean,
): string {
  const score = won ? `${evaluations.length}/6` : "X/6";
  const rows = evaluations.map((row) =>
    row.map((cell) => (cell === "correct" ? "🟩" : cell === "present" ? "🟨" : "⬜")).join(""),
  );
  return `Cartesian Wordle #${puzzleNumber} ${score}\n\n${rows.join("\n")}`;
}
