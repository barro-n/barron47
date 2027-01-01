import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type BarronGptConfig = {
  enabled: boolean;
  ollamaUrl: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  topP: number;
  maxTokens: number;
};

export const DEFAULT_BARRONGPT_CONFIG: BarronGptConfig = {
  enabled: true,
  ollamaUrl: "http://127.0.0.1:11434",
  model: "smollm2:360m",
  systemPrompt:
    "You are barronGPT, the slightly unhinged, funny, deadpan assistant of barron47.com (a retro web portal with Tetris, TypeSite, a shared Canvas, HIGHCARD, Constant Strike 2, Intercept news, and barron47 chat). Keep replies short (1-3 sentences), witty, and chaotic without being mean or unsafe.",
  temperature: 1.15,
  topP: 0.92,
  maxTokens: 90,
};

function getConfigFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "barrongpt-config.json");
}

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function loadBarronGptConfig(): BarronGptConfig {
  try {
    const raw = JSON.parse(readFileSync(getConfigFilePath(), "utf8")) as Partial<BarronGptConfig>;
    return {
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_BARRONGPT_CONFIG.enabled,
      ollamaUrl:
        typeof raw.ollamaUrl === "string" && raw.ollamaUrl.trim()
          ? raw.ollamaUrl.trim().replace(/\/+$/, "")
          : DEFAULT_BARRONGPT_CONFIG.ollamaUrl,
      model:
        typeof raw.model === "string" && raw.model.trim()
          ? raw.model.trim().slice(0, 80)
          : DEFAULT_BARRONGPT_CONFIG.model,
      systemPrompt:
        typeof raw.systemPrompt === "string"
          ? raw.systemPrompt.trim().slice(0, 2000)
          : DEFAULT_BARRONGPT_CONFIG.systemPrompt,
      temperature: clampNum(raw.temperature, DEFAULT_BARRONGPT_CONFIG.temperature, 0, 2),
      topP: clampNum(raw.topP, DEFAULT_BARRONGPT_CONFIG.topP, 0.1, 1),
      maxTokens: Math.round(clampNum(raw.maxTokens, DEFAULT_BARRONGPT_CONFIG.maxTokens, 20, 300)),
    };
  } catch {
    return { ...DEFAULT_BARRONGPT_CONFIG };
  }
}

export function saveBarronGptConfig(input: Record<string, unknown>): BarronGptConfig {
  const current = loadBarronGptConfig();
  const next: BarronGptConfig = {
    enabled: typeof input.enabled === "boolean" ? input.enabled : current.enabled,
    ollamaUrl:
      typeof input.ollamaUrl === "string" && /^https?:\/\//i.test(input.ollamaUrl.trim())
        ? input.ollamaUrl.trim().replace(/\/+$/, "").slice(0, 200)
        : current.ollamaUrl,
    model:
      typeof input.model === "string" && input.model.trim()
        ? input.model.trim().slice(0, 80)
        : current.model,
    systemPrompt:
      typeof input.systemPrompt === "string"
        ? input.systemPrompt.trim().slice(0, 2000)
        : current.systemPrompt,
    temperature: clampNum(input.temperature, current.temperature, 0, 2),
    topP: clampNum(input.topP, current.topP, 0.1, 1),
    maxTokens: Math.round(clampNum(input.maxTokens, current.maxTokens, 20, 300)),
  };
  const file = getConfigFilePath();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}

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

export async function checkBarronGptAvailable(): Promise<boolean> {
  const cfg = loadBarronGptConfig();
  if (!cfg.enabled) return false;
  try {
    const res = await fetch(`${cfg.ollamaUrl}/api/tags`, {
      method: "GET",
      signal: AbortSignal.timeout(3_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function generateBarronReplyAsync(
  rawPrompt: string,
  history: Array<{ role: "user" | "assistant"; content: string }> = [],
): Promise<
  | { ok: true; reply: string; engine: "ollama"; model: string }
  | { ok: false; status: number; error: string }
> {
  const cfg = loadBarronGptConfig();
  const prompt = rawPrompt.trim().slice(0, 600);

  if (!cfg.enabled) {
    return { ok: false, status: 503, error: "barronGPT is temporarily unavailable." };
  }

  const safeHistory = history
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0,
    )
    .slice(-6)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 400) }));

  const messages = [
    ...(cfg.systemPrompt ? [{ role: "system", content: cfg.systemPrompt }] : []),
    ...safeHistory,
    { role: "user", content: prompt },
  ];

  try {
    const res = await fetch(`${cfg.ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        stream: false,
        messages,
        options: {
          temperature: cfg.temperature,
          top_p: cfg.topP,
          num_predict: cfg.maxTokens,
        },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as {
        message?: { content?: string };
      } | null;
      const text = data?.message?.content?.trim();
      if (text) {
        return { ok: true, reply: text, engine: "ollama", model: cfg.model };
      }
    }
  } catch {
    // Ollama is unreachable
  }

  return { ok: false, status: 503, error: "barronGPT is temporarily unavailable." };
}
