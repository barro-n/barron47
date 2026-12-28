import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export const TV_ACCESS_COOKIE = "barron47_tv_access";
export const TV_ACCESS_TTL_SEC = 14 * 24 * 60 * 60;

const WORDLIST = [
  "amber", "anchor", "apple", "apron", "arbor", "atlas", "badge", "baker",
  "bamboo", "basin", "beacon", "berry", "birch", "bison", "blade", "bloom",
  "board", "boulder", "branch", "breeze", "bridge", "brook", "brush", "cabin",
  "cactus", "camel", "canal", "canyon", "cargo", "carpet", "castle", "cedar",
  "chalk", "chart", "cherry", "chime", "cinder", "circle", "clay", "cliff",
  "clock", "cloud", "clover", "coach", "coast", "cobalt", "coffee", "comet",
  "compass", "copper", "coral", "cotton", "crane", "creek", "crest", "crisp",
  "crown", "crystal", "cypress", "dagger", "daisy", "dawn", "delta", "desert",
  "diamond", "dolphin", "drift", "dune", "eagle", "ember", "emerald", "engine",
  "fable", "falcon", "feather", "fern", "field", "finch", "fjord", "flame",
  "flint", "flora", "forest", "fossil", "fountain", "frost", "garden", "garnet",
  "geyser", "glacier", "glade", "globe", "grain", "granite", "grape", "gravel",
  "grove", "harbor", "harvest", "hawk", "hazel", "hearth", "heather", "helmet",
  "heron", "hollow", "honey", "horizon", "island", "ivory", "jacket", "jasper",
  "juniper", "kettle", "kernel", "lagoon", "lantern", "larch", "laurel", "ledger",
  "lemon", "lichen", "lilac", "linden", "linen", "lotus", "lumber", "magnet",
  "maple", "marble", "market", "meadow", "melon", "mesa", "mirror", "mist",
  "mortar", "moss", "nectar", "needle", "nickel", "nimbus", "north", "nutmeg",
  "oak", "oasis", "ocean", "olive", "onion", "onyx", "opal", "orbit",
  "orchid", "osprey", "otter", "paddle", "palace", "panther", "paper", "parcel",
  "pebble", "pelican", "pepper", "pewter", "pigeon", "pillar", "pine", "planet",
  "plaza", "plover", "pocket", "poplar", "portal", "prairie", "prism", "quartz",
  "quiver", "rabbit", "radish", "raft", "raven", "record", "reef", "relay",
  "ribbon", "ridge", "ripple", "river", "robin", "rocket", "saddle", "saffron",
  "salmon", "sandal", "satchel", "scarf", "scroll", "season", "sector", "sequoia",
  "shadow", "shell", "shield", "shingle", "sierra", "signal", "silver", "slate",
  "socket", "solace", "sparrow", "sphere", "spruce", "stable", "starling", "stream",
  "summit", "sunset", "switch", "tackle", "tallow", "tassel", "temple", "thimble",
  "thistle", "thrush", "timber", "token", "topaz", "tower", "trail", "trestle",
  "tundra", "tunnel", "turret", "turtle", "umber", "valley", "velvet", "vessel",
  "violet", "walnut", "warden", "willow", "window", "winter", "yarrow", "zenith",
] as const;

/** Normalize user input to lowercase hyphen-separated words. */
export function normalizeTvPassphrase(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Generate a unique 6-word hyphenated passphrase using CSPRNG. */
export function generateTvPassphrase(existing?: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    const words: string[] = [];
    for (let i = 0; i < 6; i++) {
      words.push(WORDLIST[randomInt(WORDLIST.length)]);
    }
    const candidate = words.join("-");
    if (!existing || !existing.has(candidate)) {
      return candidate;
    }
  }
  return Array.from({ length: 6 }, () => WORDLIST[randomInt(WORDLIST.length)]).join("-");
}

export function isValidTvPassphraseFormat(raw: string): boolean {
  const norm = normalizeTvPassphrase(raw);
  const parts = norm.split("-");
  return parts.length === 6 && parts.every((p) => p.length >= 2 && p.length <= 16);
}

export function verifyTvPassphrase(provided: string, expected: string | undefined): boolean {
  if (!expected) return false;
  const a = Buffer.from(normalizeTvPassphrase(provided), "utf8");
  const b = Buffer.from(normalizeTvPassphrase(expected), "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

type TvAccessPayload = {
  sub: string;
  purpose: "tv-access";
  exp: number;
};

export function createTvAccessToken(userId: string, secret: string): string {
  const payload: TvAccessPayload = {
    sub: userId,
    purpose: "tv-access",
    exp: Math.floor(Date.now() / 1000) + TV_ACCESS_TTL_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyTvAccessToken(
  token: string | undefined | null,
  expectedUserId: string,
  secret: string | null,
): boolean {
  if (!token || !expectedUserId || !secret) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = createHmac("sha256", secret).update(encoded).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TvAccessPayload;
    if (payload.purpose !== "tv-access") return false;
    if (payload.sub !== expectedUserId) return false;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return false;
    return true;
  } catch {
    return false;
  }
}

export function buildTvAccessCookie(token: string, secure: boolean): string {
  const attrs = [
    `${TV_ACCESS_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${TV_ACCESS_TTL_SEC}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function buildClearTvAccessCookie(secure: boolean): string {
  const attrs = [`${TV_ACCESS_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}
