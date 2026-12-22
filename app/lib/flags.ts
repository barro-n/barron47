/**
 * Client- and server-safe catalog of pixel-art flags served from /flags/<code>.png.
 * Source assets: 15x10 PNGs copied from flags/ into public/flags/.
 */

export const FLAG_CODES = [
  "ac", "ad", "ae", "af", "af_alt", "ag", "ai", "al", "am", "ao",
  "aq", "ar", "as", "at", "au", "aw", "ax", "az", "ba", "bb",
  "bd", "be", "bf", "bg", "bh", "bi", "bj", "bl", "bm", "bn",
  "bo", "bq", "br", "bs", "bt", "bw", "by", "bz", "ca", "cc",
  "cd", "cf", "cg", "ch", "ci", "ck", "cl", "cm", "cn", "co",
  "cr", "cu", "cv", "cw", "cx", "cy", "cz", "de", "dj", "dk",
  "dm", "do", "dz", "ec", "ee", "eg", "eh", "er", "es", "et",
  "eu", "fi", "fj", "fk", "fm", "fo", "fr", "ga", "gb", "gd",
  "ge", "gf", "gg", "gh", "gi", "gl", "gm", "gn", "gp", "gq",
  "gr", "gs", "gt", "gu", "gw", "gy", "hk", "hn", "hr", "ht",
  "hu", "ic", "id", "ie", "il", "im", "in", "io", "iq", "ir",
  "is", "it", "je", "jm", "jo", "jp", "ke", "kg", "kh", "ki",
  "km", "kn", "kp", "kr", "kw", "ky", "kz", "la", "lb", "lc",
  "li", "lk", "lr", "ls", "lt", "lu", "lv", "ly", "ma", "mc",
  "md", "me", "mf", "mg", "mh", "mk", "ml", "mm", "mn", "mo",
  "mp", "mq", "mr", "ms", "mt", "mu", "mv", "mw", "mx", "my",
  "mz", "na", "nc", "ne", "nf", "ng", "ni", "nl", "no", "np",
  "nr", "nu", "nz", "om", "pa", "pe", "pf", "pg", "ph", "pk",
  "pl", "pm", "pn", "pr", "ps", "pt", "pw", "py", "qa", "re",
  "ro", "rs", "ru", "rw", "sa", "sa_alt", "sb", "sc", "sd", "se",
  "sg", "sh", "si", "sk", "sl", "sm", "sn", "so", "sr", "ss",
  "st", "sv", "sx", "sy", "sz", "ta", "tc", "td", "tf", "tg",
  "th", "tj", "tk", "tl", "tm", "tn", "to", "tr", "tt", "tv",
  "tw", "tz", "ua", "ug", "uk", "un", "unknown", "us", "uy", "uz",
  "va", "vc", "ve", "vg", "vi", "vn", "vu", "wf", "ws", "xk",
  "ye", "yt", "za", "zm", "zw",
] as const;

export type FlagCode = (typeof FLAG_CODES)[number];

const FLAG_CODE_SET = new Set<string>(FLAG_CODES);

const SPECIAL_FLAG_LABELS: Record<string, string> = {
  af_alt: "Afghanistan (Alt)",
  sa_alt: "Saudi Arabia (Alt)",
  unknown: "Unknown",
};

function resolveRegionName(code: string): string {
  if (SPECIAL_FLAG_LABELS[code]) return SPECIAL_FLAG_LABELS[code];
  try {
    const displayNames = new Intl.DisplayNames(["en"], { type: "region" });
    const name = displayNames.of(code.toUpperCase());
    if (name && name !== code.toUpperCase()) return name;
  } catch {
    // fallback to uppercase code
  }
  return code.toUpperCase();
}

export type FlagOption = {
  code: FlagCode;
  name: string;
};

let cachedOptions: FlagOption[] | null = null;

export function getFlagOptions(): FlagOption[] {
  if (cachedOptions) return cachedOptions;
  cachedOptions = FLAG_CODES.map((code) => ({
    code,
    name: resolveRegionName(code),
  })).sort((a, b) => a.name.localeCompare(b.name));
  return cachedOptions;
}

export function isValidFlagCode(code: string | null | undefined): code is FlagCode {
  if (typeof code !== "string") return false;
  return FLAG_CODE_SET.has(code.trim().toLowerCase());
}

export function getFlagUrl(code: string | null | undefined): string | null {
  if (!isValidFlagCode(code)) return null;
  return `/flags/${code.trim().toLowerCase()}.png`;
}

export function getFlagLabel(code: string | null | undefined): string | null {
  if (!isValidFlagCode(code)) return null;
  return resolveRegionName(code.trim().toLowerCase());
}
