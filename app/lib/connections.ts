import { getTodayWordleDate, isValidWordleDate } from "./wordle.ts";

export type ConnectionsDifficulty = "yellow" | "green" | "blue" | "purple";

export type ConnectionsGroup = {
  id: string;
  title: string;
  difficulty: ConnectionsDifficulty;
  words: [string, string, string, string];
};

export type ConnectionsPuzzle = {
  date: string;
  puzzleNumber: number;
  groups: [ConnectionsGroup, ConnectionsGroup, ConnectionsGroup, ConnectionsGroup];
  words: string[];
};

const RAW_CONNECTIONS_PUZZLES: readonly [
  Omit<ConnectionsGroup, "id">,
  Omit<ConnectionsGroup, "id">,
  Omit<ConnectionsGroup, "id">,
  Omit<ConnectionsGroup, "id">,
][] = [
  [
    { title: "POKER HANDS", difficulty: "yellow", words: ["FLUSH", "PAIR", "STRAIGHT", "HOUSE"] },
    { title: "CARD SUITS (OR CLOSE)", difficulty: "green", words: ["CLUB", "HEART", "DIAMOND", "SPADE"] },
    { title: "THINGS THAT ARE RED", difficulty: "blue", words: ["BRICK", "CHERRY", "RUBY", "BARN"] },
    { title: "___ CARD", difficulty: "purple", words: ["HIGH", "WILD", "POST", "CREDIT"] },
  ],
  [
    { title: "WEB BROWSERS", difficulty: "yellow", words: ["CHROME", "SAFARI", "EDGE", "OPERA"] },
    { title: "COFFEE DRINKS", difficulty: "green", words: ["LATTE", "MOCHA", "CORTADO", "ESPRESSO"] },
    { title: "KEYBOARD KEYS", difficulty: "blue", words: ["SHIFT", "ENTER", "SPACE", "TAB"] },
    { title: "___ WINDOW", difficulty: "purple", words: ["BAY", "POPUP", "SHOP", "TRANSFER"] },
  ],
  [
    { title: "SEASONS", difficulty: "yellow", words: ["SPRING", "SUMMER", "FALL", "WINTER"] },
    { title: "CHESS PIECES", difficulty: "green", words: ["ROOK", "BISHOP", "KNIGHT", "QUEEN"] },
    { title: "THINGS IN A KITCHEN", difficulty: "blue", words: ["WHISK", "SINK", "OVEN", "LADLE"] },
    { title: "___ BOARD", difficulty: "purple", words: ["SNOW", "SCORE", "KEY", "BLACK"] },
  ],
  [
    { title: "PLANETS", difficulty: "yellow", words: ["MARS", "VENUS", "SATURN", "EARTH"] },
    { title: "PRECIOUS METALS", difficulty: "green", words: ["GOLD", "SILVER", "PLATINUM", "COPPER"] },
    { title: "MUSIC GENRES", difficulty: "blue", words: ["JAZZ", "FUNK", "BLUES", "SOUL"] },
    { title: "___ STAR", difficulty: "purple", words: ["NORTH", "POP", "ROCK", "SHOOTING"] },
  ],
  [
    { title: "WEATHER CONDITIONS", difficulty: "yellow", words: ["SNOW", "RAIN", "HAIL", "FOG"] },
    { title: "WINTER CLOTHING", difficulty: "green", words: ["SCARF", "COAT", "MITTEN", "BOOTS"] },
    { title: "CLASSIC BOARD GAMES", difficulty: "blue", words: ["RISK", "CLUE", "SORRY", "LIFE"] },
    { title: "___ BELL", difficulty: "purple", words: ["DOOR", "DUMB", "BLUE", "RING"] },
  ],
  [
    { title: "TREES", difficulty: "yellow", words: ["OAK", "PINE", "MAPLE", "BIRCH"] },
    { title: "TYPES OF PASTA", difficulty: "green", words: ["PENNE", "ORZO", "FUSILLI", "RIGATONI"] },
    { title: "SHAPES", difficulty: "blue", words: ["CIRCLE", "SQUARE", "OVAL", "PRISM"] },
    { title: "___ HOUSE", difficulty: "purple", words: ["FULL", "TREE", "OPEN", "LIGHT"] },
  ],
  [
    { title: "CITRUS FRUITS", difficulty: "yellow", words: ["LEMON", "LIME", "ORANGE", "POMELO"] },
    { title: "CAMPING GEAR", difficulty: "green", words: ["TENT", "LANTERN", "PACK", "COMPASS"] },
    { title: "NEWSPAPER SECTIONS", difficulty: "blue", words: ["OPINION", "SPORTS", "METRO", "GAMES"] },
    { title: "___ LINE", difficulty: "purple", words: ["DEAD", "PUNCH", "TAG", "AIR"] },
  ],
];

const EPOCH_UTC_MS = Date.UTC(2026, 0, 1);
const MS_PER_DAY = 86_400_000;

function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let s = (seed * 1664525 + 1013904223) >>> 0;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function getDailyConnectionsPuzzle(dateStr?: string): ConnectionsPuzzle {
  const date = isValidWordleDate(dateStr) ? dateStr : getTodayWordleDate();
  const [y, m, d] = date.split("-").map(Number);
  const dayOffset = Math.floor((Date.UTC(y, m - 1, d) - EPOCH_UTC_MS) / MS_PER_DAY);
  const puzzleNumber = Math.max(1, dayOffset + 1);
  const raw = RAW_CONNECTIONS_PUZZLES[((dayOffset % RAW_CONNECTIONS_PUZZLES.length) + RAW_CONNECTIONS_PUZZLES.length) % RAW_CONNECTIONS_PUZZLES.length];
  const groups = raw.map((g, idx) => ({
    ...g,
    id: `${date}-${g.difficulty}-${idx}`,
    words: [...g.words].map((w) => w.toUpperCase()) as [string, string, string, string],
  })) as [ConnectionsGroup, ConnectionsGroup, ConnectionsGroup, ConnectionsGroup];
  const allWords = groups.flatMap((g) => g.words);
  return {
    date,
    puzzleNumber,
    groups,
    words: seededShuffle(allWords, puzzleNumber + 77),
  };
}

export function evaluateConnectionsGuess(
  rawWords: readonly string[],
  puzzle: ConnectionsPuzzle,
  solvedIds: readonly string[] = [],
):
  | { ok: true; correct: true; group: ConnectionsGroup }
  | { ok: true; correct: false; oneAway: boolean }
  | { ok: false; error: string } {
  const cleaned = Array.from(new Set(rawWords.map((w) => w.trim().toUpperCase()).filter(Boolean)));
  if (cleaned.length !== 4) {
    return { ok: false, error: "Select exactly 4 words" };
  }
  const pickedSet = new Set(cleaned);
  let bestOverlap = 0;

  for (const group of puzzle.groups) {
    if (solvedIds.includes(group.id)) continue;
    let overlap = 0;
    for (const w of group.words) {
      if (pickedSet.has(w)) overlap += 1;
    }
    if (overlap === 4) {
      return { ok: true, correct: true, group };
    }
    if (overlap > bestOverlap) bestOverlap = overlap;
  }

  return { ok: true, correct: false, oneAway: bestOverlap === 3 };
}

export function formatConnectionsShareText(
  puzzleNumber: number,
  history: readonly (ConnectionsDifficulty[])[],
): string {
  const emoji: Record<ConnectionsDifficulty, string> = {
    yellow: "🟨",
    green: "🟩",
    blue: "🟦",
    purple: "🟪",
  };
  const rows = history.map((row) => row.map((d) => emoji[d]).join(""));
  return `Cartesian Connections #${puzzleNumber}\n\n${rows.join("\n")}`;
}
