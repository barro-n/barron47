/**
 * Word-boundary profanity filter that masks matched words with asterisks
 * of matching length without corrupting harmless substrings (e.g. "class", "assess").
 */

const PROFANITY_LIST = [
  "fuck",
  "fucker",
  "fucking",
  "fucked",
  "fucks",
  "motherfucker",
  "motherfucking",
  "shit",
  "shitty",
  "shits",
  "shitting",
  "bullshit",
  "bitch",
  "bitches",
  "bitching",
  "asshole",
  "assholes",
  "dick",
  "dicks",
  "dickhead",
  "pussy",
  "cunt",
  "cunts",
  "bastard",
  "bastards",
  "damn",
  "dammit",
  "goddamn",
  "crap",
  "slut",
  "whore",
  "fag",
  "faggot",
  "nigger",
  "nigga",
  "retard",
  "retarded",
];

const PROFANITY_PATTERN = new RegExp(`\\b(${PROFANITY_LIST.join("|")})\\b`, "gi");

export function censorProfanity(text: string): string {
  if (!text) return text;
  return text.replace(PROFANITY_PATTERN, (match) => "*".repeat(match.length));
}
