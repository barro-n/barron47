import { NextResponse } from "next/server";
import {
  BROADCAST_CHANNELS,
  detectHeadlineRegion,
  parseFeedXml,
  type MarketQuote,
  type NewsCategory,
  type NewsItem,
} from "@/app/news/feed-parser";

type FeedSource = {
  source: string;
  category: NewsCategory;
  url: string;
};

const FEED_SOURCES: readonly FeedSource[] = [
  { source: "BBC WORLD", category: "world", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { source: "AL JAZEERA", category: "world", url: "https://www.aljazeera.com/xml/rss/all.xml" },
  { source: "NPR NEWS", category: "us", url: "https://feeds.npr.org/1001/rss.xml" },
  { source: "BBC BIZ", category: "markets", url: "https://feeds.bbci.co.uk/news/business/rss.xml" },
  { source: "THE VERGE", category: "tech", url: "https://www.theverge.com/rss/index.xml" },
  { source: "BBC SCI", category: "science", url: "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml" },
];

const MARKET_INDICES: ReadonlyArray<{ symbol: string; label: string }> = [
  { symbol: "^DJI", label: "DOW" },
  { symbol: "^NYA", label: "NYSE" },
];

type WirePayload = {
  updatedAt: string;
  activeFeeds: number;
  totalFeeds: number;
  items: NewsItem[];
  markets: MarketQuote[];
  liveStatus: Record<string, boolean>;
};

const CACHE_TTL_MS = 2 * 60 * 1000;
let cached: { expiresAt: number; payload: WirePayload } | null = null;

async function fetchFeed(feed: FeedSource): Promise<NewsItem[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(feed.url, {
      signal: controller.signal,
      headers: {
        "user-agent": "barron47-newsroom/1.0 (+https://barron47.local)",
        accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9",
      },
    });
    if (!response.ok) return [];
    const xml = await response.text();
    return parseFeedXml(xml, feed.source, feed.category, 8).map((item) => ({
      ...item,
      region: detectHeadlineRegion(item.title, item.source, item.category),
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchMarketQuote(entry: { symbol: string; label: string }): Promise<MarketQuote | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(entry.symbol)}?interval=1d&range=1d`;
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; barron47-newsroom/1.0)",
        accept: "application/json",
      },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
          };
        }>;
      };
    };
    const meta = data.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    const prev = meta?.chartPreviousClose ?? meta?.previousClose;
    if (typeof price !== "number" || !Number.isFinite(price)) return null;
    const change = typeof prev === "number" && Number.isFinite(prev) ? price - prev : 0;
    const changePercent = typeof prev === "number" && prev > 0 ? (change / prev) * 100 : 0;
    return {
      symbol: entry.symbol,
      label: entry.label,
      price,
      change,
      changePercent,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function isWithinPtWeekdayWindow(now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    hour: "numeric",
    hour12: false,
  }).formatToParts(now);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? -1);
  const isWeekday = !["Sat", "Sun"].includes(weekday);
  return isWeekday && hour >= 11 && hour < 14;
}

async function fetchChannelLiveStatus(youtubeChannelId: string): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(`https://www.youtube.com/channel/${youtubeChannelId}/live`, {
      signal: controller.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    if (!response.ok) return isWithinPtWeekdayWindow();
    const html = await response.text();
    if (html.includes('"isLiveNow":true') || html.includes('"isLive":true')) {
      return true;
    }
    if (html.includes('"isLiveNow":false') || html.includes('"isLive":false')) {
      return false;
    }
    return false;
  } catch {
    return isWithinPtWeekdayWindow();
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get("refresh") === "1";

  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return NextResponse.json(cached.payload, {
      headers: { "cache-control": "public, max-age=120" },
    });
  }

  const scheduledChannels = BROADCAST_CHANNELS.filter((channel) => Boolean(channel.schedule));

  const [feedResults, marketResults, liveResults] = await Promise.all([
    Promise.all(FEED_SOURCES.map(fetchFeed)),
    Promise.all(MARKET_INDICES.map(fetchMarketQuote)),
    Promise.all(
      scheduledChannels.map(
        async (channel) => [channel.id, await fetchChannelLiveStatus(channel.youtubeChannelId)] as const,
      ),
    ),
  ]);

  const liveStatus = Object.fromEntries(liveResults);

  const activeFeeds = feedResults.filter((list) => list.length > 0).length;
  const markets = marketResults.filter((quote): quote is MarketQuote => quote !== null);

  const seen = new Set<string>();
  const merged: NewsItem[] = [];
  for (const list of feedResults) {
    for (const item of list) {
      const key = item.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }

  merged.sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return tb - ta;
  });

  const payload: WirePayload = {
    updatedAt: new Date().toISOString(),
    activeFeeds,
    totalFeeds: FEED_SOURCES.length,
    items: merged.slice(0, 40),
    markets,
    liveStatus,
  };

  if (payload.items.length > 0 || payload.markets.length > 0) {
    cached = { expiresAt: Date.now() + CACHE_TTL_MS, payload };
  }

  return NextResponse.json(payload, {
    headers: { "cache-control": "public, max-age=120" },
  });
}
