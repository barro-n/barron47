import { readFileSync } from "node:fs";
import path from "node:path";

const SEED_CORPUS = [
  "honestly just deploy it and see what breaks",
  "i have 12 gigabytes of free ram and i intend to use all of them for nonsense",
  "we do not need a framework for this we need vibes and a json file",
  "beat my tetris score before asking me to fix the css",
  "if it flashes on load just throw the B logo loading screen in front of it",
  "caddy handles that automatically probably maybe check the caddyfile",
  "cream backgrounds are banned effective immediately jet black only",
  "someone just drew a giant rectangle on the canvas again i respect it",
  "listen the server load is 0.00 we are practically idling at lightspeed",
  "i fixed it by deleting the old file and pretending it never existed",
  "type faster on typesite and maybe the algorithm will bless you",
  "real ones read the whitepaper on docs dot barron47 dot com",
  "hold on let me check which data directory systemd is pointing at",
  "do not worry about backups they are definitely not overlapping this time",
  "unfortunately this is now a full operating system inside a browser tab",
  "if the link card looks weird in imessage just clear the cache and pray",
  "i stayed up until 2am fixing one pixel of border bottom and i regret nothing",
  "that sounds like a future barron problem right now we ship",
  "pro tip if you maximize the window twice it achieves inner peace",
  "short answer yes long answer also yes but with more json files",
  "the leaderboard survives restarts i checked twice probably",
  "give me five minutes i am going to refactor the entire navbar again",
  "why use a database when users.json has never let me down yet",
  "no unnecessary status text on the loader just the B and the bar",
];

type MarkovGraph = Map<string, string[]>;

function loadBarronChatLines(): string[] {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  const file = path.join(dataDir, "chat.json");
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(raw)) return [];
    const lines: string[] = [];
    for (const entry of raw) {
      if (
        entry &&
        typeof entry === "object" &&
        typeof entry.user === "string" &&
        entry.user.toLowerCase() === "barron" &&
        typeof entry.text === "string"
      ) {
        const clean = entry.text.trim();
        if (clean.length >= 4 && clean.length <= 240) lines.push(clean);
      }
    }
    return lines;
  } catch {
    return [];
  }
}

function buildGraph(lines: string[]): MarkovGraph {
  const graph: MarkovGraph = new Map();
  for (const line of lines) {
    const tokens = line
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length < 2) continue;
    for (let i = 0; i < tokens.length - 1; i += 1) {
      const key = tokens[i].toLowerCase();
      const next = tokens[i + 1];
      const bucket = graph.get(key);
      if (bucket) bucket.push(next);
      else graph.set(key, [next]);
    }
  }
  return graph;
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function generateChain(graph: MarkovGraph, seedWord: string | null, maxWords: number): string {
  const keys = Array.from(graph.keys());
  if (keys.length === 0) return pickRandom(SEED_CORPUS);

  let current =
    seedWord && graph.has(seedWord.toLowerCase()) ? seedWord.toLowerCase() : pickRandom(keys);
  const out: string[] = [current];

  for (let i = 1; i < maxWords; i += 1) {
    const nextOptions = graph.get(current);
    if (!nextOptions || nextOptions.length === 0) {
      if (out.length < 7) {
        current = pickRandom(keys);
        out.push(current);
        continue;
      }
      break;
    }
    const nextWord = pickRandom(nextOptions);
    out.push(nextWord);
    current = nextWord.toLowerCase();
  }

  return out.join(" ");
}

const OPENERS = [
  "okay so",
  "honestly",
  "real talk:",
  "look,",
  "breaking news:",
  "per my last deploy,",
  "straight up",
  "after deep analysis (0.2ms on cpu):",
  "not gonna lie,",
  "bold of you to ask that —",
];

const CLOSERS = [
  ".",
  " anyway check the leaderboard.",
  " no further questions.",
  " ship it.",
  " source: trust me.",
  " (results may vary on mobile).",
  " let me know if it flashes.",
];

export function generateBarronReply(rawPrompt: string): string {
  const prompt = rawPrompt.trim();
  const corpus = [...SEED_CORPUS, ...loadBarronChatLines()];
  const graph = buildGraph(corpus);

  const promptWords = prompt
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && graph.has(w));

  const seed = promptWords.length > 0 ? pickRandom(promptWords) : null;
  const sentences = Math.random() < 0.45 ? 2 : 1;
  const parts: string[] = [];

  for (let i = 0; i < sentences; i += 1) {
    const chain = generateChain(graph, i === 0 ? seed : null, 10 + Math.floor(Math.random() * 14));
    parts.push(chain);
  }

  const body = parts.join(". ");
  const opener = Math.random() < 0.65 ? `${pickRandom(OPENERS)} ` : "";
  const closer = pickRandom(CLOSERS);
  return `${opener}${body}${closer}`;
}
