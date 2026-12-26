import fs from "node:fs";
import path from "node:path";

let cachedSet: Set<string> | null = null;

function getDictionaryFilePath(): string {
  return path.join(process.cwd(), "app", "lib", "data", "english-words.txt");
}

/**
 * Lazily loads the server-side English dictionary (202k+ 4–15 letter words).
 * Never import this module from client components.
 */
export function getEnglishDictionary(): Set<string> {
  if (cachedSet) return cachedSet;
  const set = new Set<string>();
  try {
    const raw = fs.readFileSync(getDictionaryFilePath(), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const word = line.trim().toUpperCase();
      if (word.length >= 4) set.add(word);
    }
  } catch {
    // If file is missing in an unexpected environment, callers fall back to curated lists.
  }
  cachedSet = set;
  return set;
}

export function isDictionaryWord(rawWord: string): boolean {
  const word = rawWord.trim().toUpperCase();
  if (!/^[A-Z]{4,15}$/.test(word)) return false;
  return getEnglishDictionary().has(word);
}
