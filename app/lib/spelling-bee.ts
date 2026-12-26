import { getTodayWordleDate, isValidWordleDate } from "./wordle.ts";

export type SpellingBeePuzzle = {
  date: string;
  puzzleNumber: number;
  centerLetter: string;
  outerLetters: string[];
  words: readonly string[];
  pangrams: readonly string[];
  maxScore: number;
};

export type BeeRank = {
  name: string;
  minPct: number;
};

export const BEE_RANKS: readonly BeeRank[] = [
  { name: "Beginner", minPct: 0 },
  { name: "Good Start", minPct: 0.02 },
  { name: "Moving Up", minPct: 0.05 },
  { name: "Good", minPct: 0.08 },
  { name: "Solid", minPct: 0.15 },
  { name: "Nice", minPct: 0.25 },
  { name: "Great", minPct: 0.4 },
  { name: "Amazing", minPct: 0.5 },
  { name: "Genius", minPct: 0.7 },
  { name: "Queen Bee", minPct: 1 },
];

type RawBeePuzzle = {
  center: string;
  outer: [string, string, string, string, string, string];
  words: readonly string[];
};

const RAW_BEE_PUZZLES: readonly RawBeePuzzle[] = [
  {
    center: "T",
    outer: ["A", "C", "E", "I", "N", "R"],
    words: [
      "CERTAIN", "CREATE", "REACT", "RETINA", "TART", "TEAR", "TIER", "TIRE", "TRITE",
      "TRACT", "TRACE", "TRAIN", "TREAT", "CATER", "CRATE", "INTER", "INERT", "RATTAN",
      "RETAIN", "TAINT", "TARN", "TENT", "TERN", "TINT", "TINY", "TITER", "TRANCE",
      "ANTLER", "ATTIRE", "CANTER", "CARET", "CART", "CARTON", "CENTER", "CITATION",
      "CRITTER", "ENTICE", "ENTIRE", "ERRANT", "INTACT", "ITERATE", "NECTAR", "RATTER",
      "RECANT", "RECITE", "RENT", "RETRAIN", "TACT", "TARTER", "TATTER", "TENET", "TERRAIN",
      "TINCT", "TINCTURE", "TIRADE", "TITRATE", "TRAINER", "TRATTORIA", "TRENCH",
    ],
  },
  {
    center: "L",
    outer: ["A", "E", "G", "N", "R", "T"],
    words: [
      "ALTERNATE", "TRIANGLE", "TANGLE", "ALERT", "ALTER", "ANGEL", "ANGLE", "ANTLER",
      "EARL", "ETERNAL", "GALA", "GALE", "GALL", "GENT", "GLARE", "GLEAN", "GNARL",
      "LARGE", "LATE", "LATER", "LEAN", "LEARN", "LENT", "REAL", "REGAL", "RELATE",
      "RENTAL", "TALE", "TALL", "TALLER", "TEAL", "TELL", "TRAL", "LATENT", "LANTERN",
      "GENERAL", "ELEGANT", "ENTRALL", "GRANULAR", "REGLUE",
    ],
  },
  {
    center: "O",
    outer: ["C", "D", "E", "L", "R", "W"],
    words: [
      "CROWDED", "CORD", "CORE", "COWL", "CROW", "CROWD", "DECOR", "DOER", "DOOR",
      "DORE", "DOWER", "DROWSE", "LORD", "LORE", "LOWE", "LOWER", "OLDER", "ORDER",
      "RODE", "ROLE", "ROLL", "ROWD", "WORD", "WORE", "WORLD", "WORRY", "CODER",
      "COOL", "COOLER", "COWER", "CREDO", "CROOK", "DOWEL", "DROOL", "LOOSE", "OWED",
      "ROOF", "ROOT", "CLOVER", "COWORK", "CROWDER", "RECOLOR", "SCOWL", "COLOR",
    ],
  },
  {
    center: "P",
    outer: ["A", "E", "H", "I", "N", "R"],
    words: [
      "PAIN", "PAIR", "PANE", "PARE", "PARR", "PEAR", "PEER", "PERIL", "PIER", "PINE",
      "PIPE", "PLAN", "PREP", "RAPE", "REAP", "RIPE", "REPAIR", "RAPINE", "HAPPIER",
      "HAIRPIN", "PIRANHA", "PANIER", "NAPPIE", "NIPPER", "PAPAYA", "PARIAH", "PENAL",
      "PINER", "PRAYER", "PREFER", "REPRINT", "SHARP", "PHRASE", "PHEROMONE", "PAINTER",
    ],
  },
  {
    center: "S",
    outer: ["A", "C", "E", "H", "I", "M"],
    words: [
      "SCHEMATIC", "CACHE", "CASE", "CASH", "CHASM", "CHESS", "EASE", "HISS", "ISLE",
      "MACE", "MASH", "MASS", "MESA", "MESS", "MICE", "MISS", "SACHET", "SAME", "SASH",
      "SCAM", "SCHEME", "SEAM", "SEEM", "SEMI", "SHAM", "SHAME", "SHEA", "SIMP", "SMASH",
      "CASEMENT", "CAMISE", "CASHEM", "CHASES", "SACHEMS", "MICAS", "SCAMS", "SEAMS",
      "CHIME", "CHIMES", "ASHES", "ACES", "ICES", "MASHES", "MISMATCH",
    ],
  },
  {
    center: "N",
    outer: ["A", "D", "E", "G", "I", "R"],
    words: [
      "READING", "GRADINE", "DERANGING", "DARN", "DINE", "DINER", "DING", "DRAIN",
      "EARN", "GAIN", "GANDER", "GARDEN", "GEAR", "GRAIN", "GRAND", "GRIN", "GRIND",
      "IDEA", "INDEED", "INGRAIN", "NEAR", "NERD", "RAIN", "RANG", "RANGE", "REIGN",
      "REND", "RIND", "RING", "ANGER", "ANGRIER", "DARING", "DEARING", "DENIER",
      "ENDING", "ENGIRD", "GAINED", "GARDNER", "GRAINED", "GRANDER", "INGRATE", "NADIR",
      "NEARING", "RAINED", "RANGED", "REARING", "REGAIN", "REIGNED", "RENDER",
    ],
  },
  {
    center: "U",
    outer: ["B", "C", "E", "L", "R", "T"],
    words: [
      "CRUEL", "CRUET", "CUBE", "CULT", "CURB", "CURE", "CURL", "CUTE", "LUBE", "LURE",
      "LUTE", "RUBBLE", "RUBLE", "RULE", "TRUCE", "TRUE", "TUBE", "BLUE", "BLUR",
      "BRUTE", "BULB", "BURBLE", "BURR", "BUTT", "CLUB", "CLUE", "CUBICLE", "CURT",
      "CUTLET", "RULER", "TUBULE", "TURRET", "UNCUT", "BURLY", "CREEL", "BRUTAL",
      "CULTURE", "LECTURE", "TREBLE", "TURTLE",
    ],
  },
];

function isAllowedByLetters(word: string, allowedSet: Set<string>, center: string): boolean {
  if (!/^[A-Z]{4,}$/.test(word)) return false;
  if (!word.includes(center)) return false;
  for (const ch of word) {
    if (!allowedSet.has(ch)) return false;
  }
  return true;
}

export function scoreBeeWord(word: string, allLetters: readonly string[]): { points: number; isPangram: boolean } {
  const upper = word.toUpperCase();
  const unique = new Set(upper);
  const isPangram = allLetters.every((ch) => unique.has(ch));
  const base = upper.length === 4 ? 1 : upper.length;
  return { points: base + (isPangram ? 7 : 0), isPangram };
}

export function getBeeRank(score: number, maxScore: number): { name: string; nextName: string | null; nextAt: number | null; pct: number } {
  const pct = maxScore > 0 ? score / maxScore : 0;
  let currentIdx = 0;
  for (let i = 0; i < BEE_RANKS.length; i++) {
    if (pct >= BEE_RANKS[i].minPct) currentIdx = i;
  }
  const next = BEE_RANKS[currentIdx + 1] ?? null;
  return {
    name: BEE_RANKS[currentIdx].name,
    nextName: next?.name ?? null,
    nextAt: next ? Math.ceil(next.minPct * maxScore) : null,
    pct: Math.min(100, Math.round(pct * 100)),
  };
}

const EPOCH_UTC_MS = Date.UTC(2026, 0, 1);
const MS_PER_DAY = 86_400_000;

export function getDailySpellingBeePuzzle(dateStr?: string): SpellingBeePuzzle {
  const date = isValidWordleDate(dateStr) ? dateStr : getTodayWordleDate();
  const [y, m, d] = date.split("-").map(Number);
  const dayOffset = Math.floor((Date.UTC(y, m - 1, d) - EPOCH_UTC_MS) / MS_PER_DAY);
  const puzzleNumber = Math.max(1, dayOffset + 1);
  const len = RAW_BEE_PUZZLES.length;
  const raw = RAW_BEE_PUZZLES[((dayOffset % len) + len) % len];
  const allLetters = [raw.center, ...raw.outer];
  const allowedSet = new Set(allLetters);

  // Filter strictly so every puzzle word is 100% valid for its honeycomb letters.
  const validWords = Array.from(
    new Set(raw.words.map((w) => w.toUpperCase()).filter((w) => isAllowedByLetters(w, allowedSet, raw.center))),
  ).sort();

  const pangrams: string[] = [];
  let maxScore = 0;
  for (const w of validWords) {
    const scored = scoreBeeWord(w, allLetters);
    maxScore += scored.points;
    if (scored.isPangram) pangrams.push(w);
  }

  return {
    date,
    puzzleNumber,
    centerLetter: raw.center,
    outerLetters: [...raw.outer],
    words: validWords,
    pangrams,
    maxScore,
  };
}

export function validateBeeGuess(
  rawWord: string,
  puzzle: SpellingBeePuzzle,
  foundWords: readonly string[] = [],
  extraValidator?: (word: string) => boolean,
): { ok: true; word: string; points: number; isPangram: boolean } | { ok: false; error: string } {
  const word = rawWord.trim().toUpperCase();
  if (word.length < 4) return { ok: false, error: "Too short" };
  const allLetters = [puzzle.centerLetter, ...puzzle.outerLetters];
  const allowed = new Set(allLetters);
  for (const ch of word) {
    if (!allowed.has(ch)) return { ok: false, error: "Bad letters" };
  }
  if (!word.includes(puzzle.centerLetter)) {
    return { ok: false, error: "Missing center letter" };
  }
  if (foundWords.includes(word)) {
    return { ok: false, error: "Already found" };
  }
  if (!puzzle.words.includes(word) && !extraValidator?.(word)) {
    return { ok: false, error: "Not in word list" };
  }
  const scored = scoreBeeWord(word, allLetters);
  return { ok: true, word, ...scored };
}
