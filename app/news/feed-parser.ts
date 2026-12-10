export type NewsCategory = "world" | "us" | "markets" | "tech" | "science";
export type NewsRegion = "us" | "uk" | "europe" | "mideast" | "asia" | "global";

export type NewsItem = {
  id: string;
  title: string;
  link: string;
  source: string;
  category: NewsCategory;
  region?: NewsRegion;
  publishedAt: string | null;
};

export type MarketQuote = {
  symbol: string;
  label: string;
  price: number;
  change: number;
  changePercent: number;
};

export type BroadcastChannel = {
  id: string;
  number: string;
  callsign: string;
  name: string;
  region: string;
  category: NewsCategory;
  youtubeChannelId: string;
  color: string;
  schedule?: string;
};

export const BROADCAST_CHANNELS: readonly BroadcastChannel[] = [
  {
    id: "cbs",
    number: "01",
    callsign: "CBS",
    name: "CBS News 24/7",
    region: "US / LIVE",
    category: "us",
    youtubeChannelId: "UC8p1vwvWtl6T73JiExfWs1g",
    color: "#3b82f6",
  },
  {
    id: "aje",
    number: "02",
    callsign: "AJE",
    name: "Al Jazeera English",
    region: "DOHA / GLOBAL",
    category: "world",
    youtubeChannelId: "UCNye-wNBqNL5ZzHSJj3l8Bg",
    color: "#f59e0b",
  },
  {
    id: "f24",
    number: "03",
    callsign: "F24",
    name: "France 24",
    region: "PARIS / EU",
    category: "world",
    youtubeChannelId: "UCQfwfsi5VrQ8yKZ-UWmAEFg",
    color: "#0ea5e9",
  },
  {
    id: "dw",
    number: "04",
    callsign: "DWN",
    name: "DW News",
    region: "BERLIN / EU",
    category: "world",
    youtubeChannelId: "UCknLrEdhRCp1aegoMqRaCZg",
    color: "#60a5fa",
  },
  {
    id: "bbg",
    number: "05",
    callsign: "BBG",
    name: "Bloomberg TV",
    region: "MARKETS / NYC",
    category: "markets",
    youtubeChannelId: "UCIALMKvObZNtJ6AmdCLP7Lg",
    color: "#f97316",
  },
  {
    id: "euronews",
    number: "06",
    callsign: "EUR",
    name: "Euronews",
    region: "EUROPE / LIVE",
    category: "world",
    youtubeChannelId: "UCSrZ3UV4jOidv8ppoVuvW9Q",
    color: "#e2e8f0",
  },
  {
    id: "tbpn",
    number: "07",
    callsign: "TBPN",
    name: "TBPN",
    region: "TECH / SF",
    category: "tech",
    youtubeChannelId: "UC-DRzaGnL_vtBUpCFH5M0tg",
    color: "#22c55e",
    schedule: "Weekdays 11:00 AM – 2:00 PM PT",
  },
];

const ENTITY_MAP: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&mdash;": "—",
  "&ndash;": "–",
  "&lsquo;": "‘",
  "&rsquo;": "’",
  "&ldquo;": "“",
  "&rdquo;": "”",
};

export function decodeXmlText(raw: string): string {
  const withoutCdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  const withoutTags = withoutCdata.replace(/<[^>]+>/g, " ");
  return withoutTags
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&[a-z0-9#]+;/gi, (entity) => ENTITY_MAP[entity.toLowerCase()] ?? entity)
    .replace(/\s+/g, " ")
    .trim();
}

function readTag(block: string, tag: string): string | null {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i").exec(block);
  return match ? match[1] : null;
}

function readAtomLink(block: string): string | null {
  const hrefMatch = /<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/i.exec(block);
  if (hrefMatch) return hrefMatch[1];
  const textLink = readTag(block, "link");
  return textLink ? decodeXmlText(textLink) : null;
}

function safeHttpUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function parseFeedXml(
  xml: string,
  source: string,
  category: NewsCategory,
  limit = 10,
): NewsItem[] {
  const items: NewsItem[] = [];
  const rssBlocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((m) => m[0]);
  const atomBlocks = rssBlocks.length
    ? []
    : [...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((m) => m[0]);
  const blocks = rssBlocks.length ? rssBlocks : atomBlocks;

  for (const block of blocks) {
    if (items.length >= limit) break;
    const rawTitle = readTag(block, "title");
    const title = rawTitle ? decodeXmlText(rawTitle) : "";
    const link = safeHttpUrl(
      rssBlocks.length
        ? readTag(block, "link") && decodeXmlText(readTag(block, "link")!)
        : readAtomLink(block),
    );
    if (!title || !link) continue;
    const rawDate = readTag(block, "pubDate") ?? readTag(block, "updated") ?? readTag(block, "published");
    const parsedDate = rawDate ? Date.parse(decodeXmlText(rawDate)) : Number.NaN;
    items.push({
      id: `${source}:${link}`,
      title,
      link,
      source,
      category,
      publishedAt: Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : null,
    });
  }
  return items;
}

export type TunedStream =
  | { kind: "channel"; id: string; embedUrl: string; watchUrl: string; label: string }
  | { kind: "video"; id: string; embedUrl: string; watchUrl: string; label: string };

/** Parse a YouTube URL, live link, video ID, or UC... channel ID into a safe youtube-nocookie embed. */
export function parseStreamInput(input: string, muted = true): TunedStream | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const muteParam = muted ? "1" : "0";

  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
    return {
      kind: "channel",
      id: trimmed,
      embedUrl: `https://www.youtube-nocookie.com/embed/live_stream?channel=${trimmed}&autoplay=1&mute=${muteParam}&rel=0`,
      watchUrl: `https://www.youtube.com/channel/${trimmed}/live`,
      label: `CH ${trimmed.slice(0, 8)}`,
    };
  }

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return {
      kind: "video",
      id: trimmed,
      embedUrl: `https://www.youtube-nocookie.com/embed/${trimmed}?autoplay=1&mute=${muteParam}&rel=0`,
      watchUrl: `https://www.youtube.com/watch?v=${trimmed}`,
      label: `VID ${trimmed}`,
    };
  }

  try {
    const url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      const vid = url.pathname.replace(/^\//, "").split("/")[0];
      if (/^[a-zA-Z0-9_-]{11}$/.test(vid)) return parseStreamInput(vid, muted);
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
      const vParam = url.searchParams.get("v");
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return parseStreamInput(vParam, muted);
      const chParam = url.searchParams.get("channel");
      if (chParam && /^UC[a-zA-Z0-9_-]{20,}$/.test(chParam)) return parseStreamInput(chParam, muted);
      const parts = url.pathname.split("/").filter(Boolean);
      if (
        (parts[0] === "live" || parts[0] === "embed" || parts[0] === "shorts") &&
        parts[1] &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
      ) {
        return parseStreamInput(parts[1], muted);
      }
      if (parts[0] === "channel" && parts[1] && /^UC[a-zA-Z0-9_-]{20,}$/.test(parts[1])) {
        return parseStreamInput(parts[1], muted);
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function detectHeadlineRegion(
  title: string,
  source: string,
  category: NewsCategory,
): NewsRegion {
  const text = `${title} ${source}`.toLowerCase();
  if (
    /\b(u\.s\.|us |usa|united states|washington|white house|congress|senate|fed |wall street|new york|california|texas|florida|pentagon|trump|biden)\b/.test(
      text,
    ) ||
    source === "NPR NEWS" ||
    source === "THE VERGE" ||
    category === "us"
  ) {
    return "us";
  }
  if (
    /\b(uk|britain|british|london|england|scotland|wales|nhs|downing street|parliament|uk's)\b/.test(
      text,
    )
  ) {
    return "uk";
  }
  if (
    /\b(europe|european|eu |france|french|paris|germany|german|berlin|italy|spain|ukraine|russia|moscow|poland|nato|brussels)\b/.test(
      text,
    )
  ) {
    return "europe";
  }
  if (
    /\b(israel|gaza|palestin|iran|iraq|syria|lebanon|saudi|yemen|qatar|doha|turkey|egypt|middle east)\b/.test(
      text,
    ) ||
    source === "AL JAZEERA"
  ) {
    return "mideast";
  }
  if (
    /\b(china|chinese|beijing|japan|tokyo|korea|seoul|india|delhi|taiwan|asia|singapore|australia|sydney)\b/.test(
      text,
    )
  ) {
    return "asia";
  }
  if (source.startsWith("BBC")) return "uk";
  return "global";
}

export function channelEmbedUrl(youtubeChannelId: string, muted: boolean): string {
  return `https://www.youtube-nocookie.com/embed/live_stream?channel=${youtubeChannelId}&autoplay=1&mute=${muted ? "1" : "0"}&rel=0`;
}
