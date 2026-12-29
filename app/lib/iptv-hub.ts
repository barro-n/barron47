import crypto from "node:crypto";
import path from "node:path";
import {
  buildXtreamApiUrl,
  buildXtreamStreamUrl,
  normalizeXtreamServer,
  parseM3uPlaylist,
  rewriteM3u8ManifestWithMapper,
  type IptvCategory,
  type IptvChannel,
  type XtreamCategoryRow,
  type XtreamStreamRow,
} from "./iptv.ts";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";
import { assertSafePublicUrl } from "./url-safety.ts";

export type StoredIptvConfig =
  | {
      mode: "xtream";
      server: string;
      username: string;
      password: string;
      updatedAt: string;
    }
  | {
      mode: "m3u";
      playlistUrl: string;
      updatedAt: string;
    };

export type PublicIptvConfigStatus = {
  configured: boolean;
  source: "disk" | "env" | "none";
  mode?: "xtream" | "m3u";
  serverHost?: string;
  usernameMasked?: string;
  updatedAt?: string;
};

export type PublicChannelSection =
  | "Sports"
  | "Broadcast"
  | "News"
  | "Entertainment"
  | "International"
  | "Movies"
  | "Other";

export type PublicIptvChannel = {
  id: string;
  name: string;
  group: string;
  kind: "live" | "vod";
  section?: PublicChannelSection;
  featured?: boolean;
};

export type IptvHubState = {
  configured: boolean;
  activeChannel: PublicIptvChannel | null;
  pinnedChannel: PublicIptvChannel | null;
  viewers: number;
};

type StoredPinnedChannel = {
  id: string;
  name: string;
  group: string;
  kind: "live" | "vod";
  section?: PublicChannelSection;
  featured?: boolean;
  updatedAt: string;
};

const USER_AGENT = "VLC/3.0.20 LibVLC/3.0.20";
const CATALOG_TTL_MS = 15 * 60 * 1000;
const MANIFEST_TTL_MS = 1500;
const VIEWER_IDLE_MS = 90_000;
const MAX_CACHED_SEGMENTS = 24;
const MAX_CACHED_BYTES = 48 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function configPath(): string {
  const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
  return path.join(dir, "iptv-config.json");
}

function pinnedChannelPath(): string {
  const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
  return path.join(dir, "iptv-pinned.json");
}

export function getPinnedChannel(): PublicIptvChannel | null {
  const disk = readJsonSafe<StoredPinnedChannel>(pinnedChannelPath());
  if (disk.status !== "ok" || !disk.value || !disk.value.id) return null;
  const { id, name, group, kind, section, featured } = disk.value;
  return { id, name, group, kind, section, featured };
}

export function clearPinnedChannel(): void {
  writeJsonAtomic(pinnedChannelPath(), null, 2);
  activeHub = null;
}

export async function setPinnedChannel(channelId: string): Promise<PublicIptvChannel> {
  const cat = await loadCatalogInternal(false);
  const channel = cat.channelsById.get(channelId);
  if (!channel) {
    throw new Error("Channel not found.");
  }
  const pub = toPublicChannel(channel);
  const stored: StoredPinnedChannel = {
    ...pub,
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(pinnedChannelPath(), stored, 2);
  if (activeHub && activeHub.channel.id !== channel.id) {
    activeHub = null;
  }
  return pub;
}

function maskUsername(raw: string): string {
  const s = raw.trim();
  if (s.length <= 2) return "**";
  return `${s.slice(0, 2)}${"*".repeat(Math.min(6, s.length - 2))}`;
}

function hostOnly(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return "";
  }
}

export function loadIptvConfig(): { config: StoredIptvConfig | null; source: "disk" | "env" | "none" } {
  const disk = readJsonSafe<StoredIptvConfig>(configPath());
  if (disk.status === "ok" && disk.value) {
    if (
      disk.value.mode === "xtream" &&
      disk.value.server &&
      disk.value.username &&
      disk.value.password
    ) {
      return { config: disk.value, source: "disk" };
    }
    if (disk.value.mode === "m3u" && disk.value.playlistUrl) {
      return { config: disk.value, source: "disk" };
    }
  }

  const envServer = process.env.IPTV_SERVER?.trim();
  const envUser = process.env.IPTV_USERNAME?.trim();
  const envPass = process.env.IPTV_PASSWORD;
  if (envServer && envUser && envPass) {
    return {
      config: {
        mode: "xtream",
        server: normalizeXtreamServer(envServer),
        username: envUser,
        password: envPass,
        updatedAt: "",
      },
      source: "env",
    };
  }

  const envM3u = process.env.IPTV_M3U_URL?.trim();
  if (envM3u) {
    return {
      config: {
        mode: "m3u",
        playlistUrl: envM3u,
        updatedAt: "",
      },
      source: "env",
    };
  }

  return { config: null, source: "none" };
}

export function getPublicIptvConfigStatus(): PublicIptvConfigStatus {
  const { config, source } = loadIptvConfig();
  if (!config) return { configured: false, source: "none" };
  if (config.mode === "xtream") {
    return {
      configured: true,
      source,
      mode: "xtream",
      serverHost: hostOnly(config.server),
      usernameMasked: maskUsername(config.username),
      updatedAt: config.updatedAt || undefined,
    };
  }
  return {
    configured: true,
    source,
    mode: "m3u",
    serverHost: hostOnly(config.playlistUrl),
    updatedAt: config.updatedAt || undefined,
  };
}

export function saveIptvConfig(input:
  | { mode: "xtream"; server: string; username: string; password: string }
  | { mode: "m3u"; playlistUrl: string }
): PublicIptvConfigStatus {
  const now = new Date().toISOString();
  if (input.mode === "xtream") {
    const server = normalizeXtreamServer(input.server);
    const username = input.username.trim();
    const password = input.password;
    if (!server || !username || !password) {
      throw new Error("Server URL, username, and password are required.");
    }
    writeJsonAtomic(configPath(), { mode: "xtream", server, username, password, updatedAt: now }, 2);
  } else {
    const playlistUrl = input.playlistUrl.trim();
    if (!/^https?:\/\//i.test(playlistUrl)) {
      throw new Error("Enter a valid http(s) playlist URL.");
    }
    writeJsonAtomic(configPath(), { mode: "m3u", playlistUrl, updatedAt: now }, 2);
  }
  resetIptvHubState();
  return getPublicIptvConfigStatus();
}

export function clearIptvConfig(): void {
  writeJsonAtomic(configPath(), null, 2);
  writeJsonAtomic(pinnedChannelPath(), null, 2);
  resetIptvHubState();
}

async function fetchSafe(
  rawUrl: string,
  extraHeaders?: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ response: Response; finalUrl: string }> {
  let current = await assertSafePublicUrl(rawUrl);
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
    ...(extraHeaders ?? {}),
  };

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const resp = await fetch(current.toString(), {
      method: "GET",
      headers,
      redirect: "manual",
      signal,
    });
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get("location");
      if (!location) throw new Error("Redirect missing location header.");
      await resp.body?.cancel().catch(() => undefined);
      current = await assertSafePublicUrl(new URL(location, current).toString());
      continue;
    }
    return { response: resp, finalUrl: current.toString() };
  }
  throw new Error("Too many redirects from upstream server.");
}

// ---------------------------------------------------------------------------
// Catalog cache (server-side only; never leaks upstream URLs)
// ---------------------------------------------------------------------------

type CatalogCache = {
  loadedAt: number;
  configUpdatedAt: string;
  liveCategories: IptvCategory[];
  vodCategories: IptvCategory[];
  channelsById: Map<string, IptvChannel>;
  liveChannels: IptvChannel[];
  vodChannels: IptvChannel[];
};

let catalogCache: CatalogCache | null = null;
let catalogInFlight: Promise<CatalogCache> | null = null;

const JUNK_NAME_RE =
  /^[\s#=*_\-|•:.,/\\]+$|\b(group header|channel divider|offline|placeholder|no event(?:s)?(?: streaming| scheduled| live| available| today)?|no live event(?:s)?|no scheduled event(?:s)?|no game(?:s)?(?: scheduled| live)?|no broadcast(?:s)?|event(?: has)? ended|not started|stay tuned|coming soon|currently offline|stream offline|no signal|channel inactive|inactive channel)\b/i;

const NO_EVENT_TEXT_RE =
  /\b(no event(?:s)?(?: streaming| scheduled| live| available| today)?|no live event(?:s)?|no scheduled event(?:s)?|no game(?:s)?(?: scheduled| live)?|no broadcast(?:s)?|event(?: has)? ended|currently offline|stream offline|off air|no signal)\b/i;

export function isNoEventText(text: string): boolean {
  return NO_EVENT_TEXT_RE.test(text.trim());
}

const PRIORITY_PATTERNS: Array<{ re: RegExp; score: number; section: PublicChannelSection }> = [
  // NFL & Premier US Sports
  { re: /\b(nfl redzone|redzone|nfl network|nfl sunday|sunday ticket|tnf|mnf|snf)\b/i, score: 100, section: "Sports" },
  { re: /\b(espn\s*1?|espn\s*2|espnu|espn news|fs1|fs2|fox sports\s*1|fox sports\s*2)\b/i, score: 95, section: "Sports" },
  { re: /\b(nba tv|mlb network|nhl network|cbs sports|nbc sports|tnt sports|tbs|sec network|acc network|big ten|btn)\b/i, score: 90, section: "Sports" },
  { re: /\b(tennis channel|golf channel|tudn|fox deportes|espn deportes|ufc|ppv)\b/i, score: 85, section: "Sports" },
  // International Sports
  { re: /\b(sky sports|bein sports?|dazn|eurosport|tsn\s*\d?|sportsnet|goltv|premier sports|bt sport)\b/i, score: 82, section: "International" },
  // Major US Broadcast
  { re: /\b(abc|cbs|nbc|fox|pbs|cw|univision|telemundo|unimas)\b/i, score: 80, section: "Broadcast" },
  // Major US News
  { re: /\b(cnn|fox news|msnbc|cnbc|bloomberg|fox business|newsmax|bbc world|bbc news|sky news|cbs news|abc news|nbc news)\b/i, score: 76, section: "News" },
  // Major US Cable & Entertainment
  { re: /\b(hbo|showtime|starz|cinemax|fx|fxx|amc|tnt|usa network|usa\b|bravo|hgtv|discovery|history|nat geo|national geographic|food network|tlc|comedy central|cartoon network|adult swim|nickelodeon|disney|paramount|syfy|lifetime|hallmark|a&e|mtv|bet)\b/i, score: 70, section: "Entertainment" },
];

export function isJunkChannelName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length < 2) return true;
  if (JUNK_NAME_RE.test(trimmed)) return true;
  if (/^[#=*_-]{3,}/.test(trimmed) && /[#=*_-]{3,}$/.test(trimmed)) return true;
  return false;
}

export function classifyAndScoreChannel(ch: { name: string; group: string; kind: "live" | "vod" }): {
  score: number;
  section: PublicChannelSection;
} {
  if (ch.kind === "vod") return { score: 10, section: "Movies" };
  const hay = `${ch.name} ${ch.group}`;
  const isUsHint = /\b(us|usa|united states|na:|north america|en:|english)\b/i.test(hay);
  let bestScore = isUsHint ? 20 : 0;
  let section: PublicChannelSection = "Other";

  for (const rule of PRIORITY_PATTERNS) {
    if (rule.re.test(ch.name) || rule.re.test(hay)) {
      const bonus = isUsHint ? 8 : 0;
      if (rule.score + bonus > bestScore) {
        bestScore = rule.score + bonus;
        section = rule.section;
      }
    }
  }

  if (section === "Other") {
    if (/\b(sport|nfl|nba|mlb|nhl|soccer|football|f1|formula|boxing|mma)\b/i.test(hay)) {
      section = "Sports";
      bestScore = Math.max(bestScore, 55 + (isUsHint ? 6 : 0));
    } else if (/\b(news|business|weather)\b/i.test(hay)) {
      section = "News";
      bestScore = Math.max(bestScore, 45 + (isUsHint ? 6 : 0));
    } else if (/\b(uk|es|mx|intl|international|eu|de|fr|it|ca)\b/i.test(ch.group)) {
      section = "International";
    }
  }

  // Slight boost for HD/FHD/4K streams over SD duplicates
  if (/\b(4k|uhd|fhd|1080p?)\b/i.test(ch.name)) bestScore += 3;
  else if (/\bhd\b/i.test(ch.name)) bestScore += 2;

  return { score: bestScore, section };
}

export function toPublicChannel(ch: IptvChannel): PublicIptvChannel {
  const { score, section } = classifyAndScoreChannel(ch);
  return {
    id: ch.id,
    name: ch.name,
    group: ch.group,
    kind: ch.kind,
    section,
    featured: ch.kind === "live" && score >= 75,
  };
}

async function loadCatalogInternal(forceRefresh = false): Promise<CatalogCache> {
  const { config } = loadIptvConfig();
  if (!config) {
    throw new Error("No stream source configured on the server.");
  }

  const fresh =
    !forceRefresh &&
    catalogCache &&
    catalogCache.configUpdatedAt === config.updatedAt &&
    Date.now() - catalogCache.loadedAt < CATALOG_TTL_MS;
  if (fresh && catalogCache) return catalogCache;

  if (catalogInFlight && !forceRefresh) return catalogInFlight;

  const task = (async (): Promise<CatalogCache> => {
    const channelsById = new Map<string, IptvChannel>();
    let liveCategories: IptvCategory[] = [];
    let vodCategories: IptvCategory[] = [];
    let liveChannels: IptvChannel[] = [];
    let vodChannels: IptvChannel[] = [];

    if (config.mode === "xtream") {
      const fetchJson = async (action: string): Promise<unknown> => {
        const url = buildXtreamApiUrl(config.server, config.username, config.password, action);
        const { response } = await fetchSafe(url);
        if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`);
        return JSON.parse(await response.text());
      };

      const [liveCatsRaw, liveRaw, vodCatsRaw, vodRaw] = await Promise.all([
        fetchJson("get_live_categories").catch(() => []),
        fetchJson("get_live_streams"),
        fetchJson("get_vod_categories").catch(() => []),
        fetchJson("get_vod_streams").catch(() => []),
      ]);

      const liveCatMap = new Map<string, string>();
      if (Array.isArray(liveCatsRaw)) {
        liveCategories = (liveCatsRaw as XtreamCategoryRow[])
          .map((c) => {
            const id = String(c.category_id ?? "");
            const name = String(c.category_name ?? "Uncategorized");
            if (id) liveCatMap.set(id, name);
            return { id, name };
          })
          .filter((c) => c.id);
      }

      const vodCatMap = new Map<string, string>();
      if (Array.isArray(vodCatsRaw)) {
        vodCategories = (vodCatsRaw as XtreamCategoryRow[])
          .map((c) => {
            const id = String(c.category_id ?? "");
            const name = String(c.category_name ?? "Uncategorized");
            if (id) vodCatMap.set(id, name);
            return { id, name };
          })
          .filter((c) => c.id);
      }

      if (Array.isArray(liveRaw)) {
        liveChannels = (liveRaw as XtreamStreamRow[])
          .filter((s) => s.stream_id !== undefined && s.stream_id !== null)
          .map((s) => {
            const sid = Number(s.stream_id);
            const catId = String(s.category_id ?? "");
            const ch: IptvChannel = {
              id: `live-${sid}`,
              streamId: sid,
              name: String(s.name ?? `Channel ${sid}`),
              url: buildXtreamStreamUrl(
                config.server,
                config.username,
                config.password,
                sid,
                "live",
                "m3u8",
              ),
              group: liveCatMap.get(catId) ?? "Live TV",
              logo: s.stream_icon || undefined,
              kind: "live",
            };
            channelsById.set(ch.id, ch);
            return ch;
          });
      }

      if (Array.isArray(vodRaw)) {
        vodChannels = (vodRaw as XtreamStreamRow[])
          .filter((s) => s.stream_id !== undefined && s.stream_id !== null)
          .map((s) => {
            const sid = Number(s.stream_id);
            const catId = String(s.category_id ?? "");
            const ext = String(s.container_extension || "mp4");
            const ch: IptvChannel = {
              id: `vod-${sid}`,
              streamId: sid,
              name: String(s.name ?? `Movie ${sid}`),
              url: buildXtreamStreamUrl(
                config.server,
                config.username,
                config.password,
                sid,
                "vod",
                ext,
              ),
              group: vodCatMap.get(catId) ?? "Movies",
              logo: s.stream_icon || undefined,
              kind: "vod",
              containerExtension: ext,
            };
            channelsById.set(ch.id, ch);
            return ch;
          });
      }
    } else {
      const { response } = await fetchSafe(config.playlistUrl);
      if (!response.ok) throw new Error(`Playlist returned HTTP ${response.status}`);
      const parsed = parseM3uPlaylist(await response.text());
      liveChannels = parsed;
      const groups = new Set<string>();
      for (const ch of parsed) {
        channelsById.set(ch.id, ch);
        groups.add(ch.group);
      }
      liveCategories = Array.from(groups)
        .sort((a, b) => a.localeCompare(b))
        .map((g) => ({ id: g, name: g }));
    }

    const next: CatalogCache = {
      loadedAt: Date.now(),
      configUpdatedAt: config.updatedAt,
      liveCategories,
      vodCategories,
      channelsById,
      liveChannels,
      vodChannels,
    };
    catalogCache = next;
    return next;
  })();

  catalogInFlight = task;
  try {
    return await task;
  } finally {
    if (catalogInFlight === task) catalogInFlight = null;
  }
}

export async function getPublicCatalog(forceRefresh = false): Promise<{
  configured: boolean;
  liveCategories: IptvCategory[];
  vodCategories: IptvCategory[];
  liveChannels: PublicIptvChannel[];
  vodChannels: PublicIptvChannel[];
  featuredChannels: PublicIptvChannel[];
  hub: IptvHubState;
}> {
  const { config } = loadIptvConfig();
  if (!config) {
    return {
      configured: false,
      liveCategories: [],
      vodCategories: [],
      liveChannels: [],
      vodChannels: [],
      featuredChannels: [],
      hub: { configured: false, activeChannel: null, pinnedChannel: null, viewers: 0 },
    };
  }
  const cat = await loadCatalogInternal(forceRefresh);

  // Filter junk dividers and rank major US / Sports / News / International Sports to top
  const rankedLive = cat.liveChannels
    .filter((ch) => !isJunkChannelName(ch.name))
    .map((ch) => {
      const { score, section } = classifyAndScoreChannel(ch);
      return {
        pub: {
          id: ch.id,
          name: ch.name,
          group: ch.group,
          kind: ch.kind,
          section,
          featured: score >= 75,
        } satisfies PublicIptvChannel,
        score,
      };
    })
    .sort((a, b) => b.score - a.score || a.pub.name.localeCompare(b.pub.name));

  // Build deduplicated Featured preview row (up to 12 diverse top live picks)
  const featuredChannels: PublicIptvChannel[] = [];
  const seenNames = new Set<string>();
  for (const item of rankedLive) {
    if (featuredChannels.length >= 12) break;
    if (item.score < 55) break;
    const key = item.pub.name.toLowerCase().replace(/\b(hd|fhd|uhd|4k|sd|us|usa|east|west)\b/g, "").replace(/[^a-z0-9]/g, "");
    if (key && seenNames.has(key)) continue;
    if (key) seenNames.add(key);
    featuredChannels.push({ ...item.pub, featured: true });
  }

  return {
    configured: true,
    liveCategories: cat.liveCategories,
    vodCategories: cat.vodCategories,
    liveChannels: rankedLive.map((r) => r.pub),
    vodChannels: cat.vodChannels.filter((ch) => !isJunkChannelName(ch.name)).map(toPublicChannel),
    featuredChannels,
    hub: getActiveHubState(),
  };
}

export type AdminQuickPick = {
  key: string;
  label: string;
  channelId: string | null;
  name: string | null;
  logo: string;
};

const QUICK_PICK_SPECS: Array<{
  key: string;
  label: string;
  match: RegExp;
  exclude?: RegExp;
}> = [
  { key: "espn", label: "ESPN", match: /\bespn\s*(1|hd|fhd|us|usa)?\b/i, exclude: /\b(espn\s*2|espnu|espn\s*news|deportes|plus|\+)\b/i },
  { key: "fox-news", label: "Fox News", match: /\bfox news\b/i },
  { key: "cbs", label: "CBS", match: /\bcbs\b/i, exclude: /\b(cbs sports|cbs news)\b/i },
  { key: "nbc", label: "NBC", match: /\bnbc\b/i, exclude: /\b(msnbc|cnbc|nbc sports|nbc news)\b/i },
  { key: "abc", label: "ABC", match: /\babc\b/i, exclude: /\babc news\b/i },
  { key: "cnn", label: "CNN", match: /\bcnn\b/i },
  { key: "fs1", label: "FS1", match: /\b(fs1|fox sports\s*1)\b/i },
  { key: "tnt", label: "TNT", match: /\btnt\b/i, exclude: /\btnt sports\b/i },
  { key: "hbo", label: "HBO", match: /\bhbo\b/i },
  { key: "cartoon-network", label: "Cartoon Network", match: /\b(cartoon network|adult swim)\b/i },
];

export async function getAdminQuickPicks(): Promise<AdminQuickPick[]> {
  const { config } = loadIptvConfig();
  if (!config) {
    return QUICK_PICK_SPECS.map((s) => ({
      key: s.key,
      label: s.label,
      channelId: null,
      name: null,
      logo: `/univision/channels/${s.key}.png`,
    }));
  }
  const cat = await loadCatalogInternal(false);
  const live = cat.liveChannels.filter(
    (c) => !isJunkChannelName(c.name) && !isNoEventText(c.name) && !isNoEventText(c.group),
  );
  return QUICK_PICK_SPECS.map((spec) => {
    const pool = live.filter(
      (c) => spec.match.test(c.name) && (!spec.exclude || !spec.exclude.test(c.name)),
    );
    const best =
      pool.find(
        (c) =>
          Boolean(c.logo) &&
          /\b(fhd|hd)\b/i.test(c.name) &&
          /\b(us|usa)\b/i.test(`${c.group} ${c.name}`),
      ) ??
      pool.find((c) => /\b(fhd|hd)\b/i.test(c.name) && /\b(us|usa)\b/i.test(`${c.group} ${c.name}`)) ??
      pool.find((c) => /\b(us|usa)\b/i.test(`${c.group} ${c.name}`)) ??
      pool[0];
    return {
      key: spec.key,
      label: spec.label,
      channelId: best?.id ?? null,
      name: best?.name ?? null,
      logo: `/univision/channels/${spec.key}.png`,
    };
  });
}

// ---------------------------------------------------------------------------
// Single-upstream HLS Hub (deduplicated manifest + segment fan-out)
// ---------------------------------------------------------------------------

type CachedSegment = {
  body: Buffer;
  contentType: string;
  cachedAt: number;
};

type HubSession = {
  channel: IptvChannel;
  startedAt: number;
  viewers: Map<string, number>;
  manifestText: string | null;
  manifestFetchedAt: number;
  manifestInFlight: Promise<string> | null;
  tokenToUrl: Map<string, string>;
  urlToToken: Map<string, string>;
  segmentCache: Map<string, CachedSegment>;
  segmentBytes: number;
  segmentInFlight: Map<string, Promise<CachedSegment>>;
};

let activeHub: HubSession | null = null;

function pruneViewers(hub: HubSession | null): void {
  if (!hub) return;
  const now = Date.now();
  for (const [id, lastSeen] of hub.viewers) {
    if (now - lastSeen > VIEWER_IDLE_MS) hub.viewers.delete(id);
  }
}

function touchViewer(hub: HubSession, clientId: string): void {
  pruneViewers(hub);
  if (clientId) hub.viewers.set(clientId, Date.now());
}

export type ChannelEpgInfo = {
  channelId: string;
  now: string | null;
  description: string | null;
  start: string | null;
  end: string | null;
  next: string | null;
  noEvent: boolean;
};

type EpgCacheEntry = {
  fetchedAt: number;
  data: ChannelEpgInfo;
};

const EPG_TTL_MS = 2 * 60 * 1000;
const epgCache = new Map<string, EpgCacheEntry>();

function decodeXtreamText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Xtream returns base64-encoded UTF-8 for EPG titles/descriptions
  if (/^[A-Za-z0-9+/=]{4,}$/.test(trimmed) && trimmed.length % 4 === 0) {
    try {
      const decoded = Buffer.from(trimmed, "base64").toString("utf8").trim();
      if (decoded && !/[\u0000-\u0008\u000E-\u001F]/.test(decoded)) {
        return decoded;
      }
    } catch {
      // fall through to raw string
    }
  }
  return trimmed;
}

export async function getChannelEpg(channelId: string): Promise<ChannelEpgInfo> {
  const empty: ChannelEpgInfo = {
    channelId,
    now: null,
    description: null,
    start: null,
    end: null,
    next: null,
    noEvent: false,
  };
  const cached = epgCache.get(channelId);
  if (cached && Date.now() - cached.fetchedAt < EPG_TTL_MS) {
    return cached.data;
  }

  const { config } = loadIptvConfig();
  if (!config || config.mode !== "xtream") {
    return empty;
  }

  const cat = await loadCatalogInternal(false);
  const channel = cat.channelsById.get(channelId);
  if (!channel || channel.streamId === undefined) {
    return empty;
  }

  try {
    const apiUrl = buildXtreamApiUrl(
      config.server,
      config.username,
      config.password,
      "get_short_epg",
      { stream_id: String(channel.streamId), limit: "2" },
    );
    const { response } = await fetchSafe(apiUrl, { Accept: "application/json" });
    if (!response.ok) return empty;
    const json = (await response.json()) as {
      epg_listings?: Array<{
        title?: unknown;
        description?: unknown;
        start?: unknown;
        end?: unknown;
      }>;
    };
    const listings = Array.isArray(json.epg_listings) ? json.epg_listings : [];
    const current = listings[0];
    const upcoming = listings[1];
    const nowTitle = decodeXtreamText(current?.title);
    const description = decodeXtreamText(current?.description);
    const nextTitle = decodeXtreamText(upcoming?.title);
    const info: ChannelEpgInfo = {
      channelId,
      now: nowTitle,
      description,
      start: typeof current?.start === "string" ? current.start : null,
      end: typeof current?.end === "string" ? current.end : null,
      next: nextTitle,
      noEvent: Boolean(nowTitle && isNoEventText(nowTitle)),
    };
    epgCache.set(channelId, { fetchedAt: Date.now(), data: info });
    if (epgCache.size > 500) {
      const oldest = epgCache.keys().next().value;
      if (oldest) epgCache.delete(oldest);
    }
    return info;
  } catch {
    return empty;
  }
}

export function resetIptvHubState(): void {
  catalogCache = null;
  catalogInFlight = null;
  activeHub = null;
  epgCache.clear();
}

export function getActiveHubState(): IptvHubState {
  const { config } = loadIptvConfig();
  pruneViewers(activeHub);
  if (activeHub && activeHub.viewers.size === 0 && Date.now() - activeHub.startedAt > VIEWER_IDLE_MS) {
    activeHub = null;
  }
  return {
    configured: Boolean(config),
    activeChannel: activeHub ? toPublicChannel(activeHub.channel) : null,
    pinnedChannel: getPinnedChannel(),
    viewers: activeHub ? activeHub.viewers.size : 0,
  };
}

export async function tunePinnedHub(
  clientId: string,
): Promise<{ ok: true; hub: IptvHubState } | { ok: false; error: string }> {
  const { config } = loadIptvConfig();
  if (!config) {
    return { ok: false, error: "Univision source is not configured." };
  }
  const pinned = getPinnedChannel();
  if (!pinned) {
    return { ok: false, error: "No channel selected yet." };
  }
  const cat = await loadCatalogInternal(false);
  const channel = cat.channelsById.get(pinned.id);
  if (!channel) {
    return { ok: false, error: "The selected channel is no longer available in the catalog." };
  }
  pruneViewers(activeHub);
  if (activeHub && activeHub.channel.id === channel.id) {
    touchViewer(activeHub, clientId);
    return { ok: true, hub: getActiveHubState() };
  }
  activeHub = {
    channel,
    startedAt: Date.now(),
    viewers: new Map(clientId ? [[clientId, Date.now()]] : []),
    manifestText: null,
    manifestFetchedAt: 0,
    manifestInFlight: null,
    tokenToUrl: new Map(),
    urlToToken: new Map(),
    segmentCache: new Map(),
    segmentBytes: 0,
    segmentInFlight: new Map(),
  };
  return { ok: true, hub: getActiveHubState() };
}

export function leaveHub(clientId: string): IptvHubState {
  if (activeHub && clientId) {
    activeHub.viewers.delete(clientId);
    pruneViewers(activeHub);
    if (activeHub.viewers.size === 0) activeHub = null;
  }
  return getActiveHubState();
}

export async function tuneHubChannel(
  channelId: string,
  clientId: string,
  force = false,
): Promise<{ ok: true; hub: IptvHubState } | { ok: false; conflict: true; hub: IptvHubState }> {
  const cat = await loadCatalogInternal(false);
  const channel = cat.channelsById.get(channelId);
  if (!channel) {
    throw new Error("Channel not found.");
  }

  pruneViewers(activeHub);
  if (activeHub && activeHub.channel.id === channel.id) {
    touchViewer(activeHub, clientId);
    return { ok: true, hub: getActiveHubState() };
  }

  if (activeHub && activeHub.viewers.size > 0 && !force) {
    // Allow same sole viewer to switch their own stream seamlessly
    const isOnlySelf = activeHub.viewers.size === 1 && activeHub.viewers.has(clientId);
    if (!isOnlySelf) {
      return { ok: false, conflict: true, hub: getActiveHubState() };
    }
  }

  activeHub = {
    channel,
    startedAt: Date.now(),
    viewers: new Map(clientId ? [[clientId, Date.now()]] : []),
    manifestText: null,
    manifestFetchedAt: 0,
    manifestInFlight: null,
    tokenToUrl: new Map(),
    urlToToken: new Map(),
    segmentCache: new Map(),
    segmentBytes: 0,
    segmentInFlight: new Map(),
  };

  return { ok: true, hub: getActiveHubState() };
}

function registerSegmentToken(hub: HubSession, absoluteUrl: string): string {
  const existing = hub.urlToToken.get(absoluteUrl);
  if (existing) return existing;
  const token = crypto.randomBytes(12).toString("base64url");
  hub.urlToToken.set(absoluteUrl, token);
  hub.tokenToUrl.set(token, absoluteUrl);

  // Cap token map growth on long-running live streams
  if (hub.tokenToUrl.size > 400) {
    const oldest = hub.tokenToUrl.keys().next().value;
    if (oldest) {
      const oldUrl = hub.tokenToUrl.get(oldest);
      hub.tokenToUrl.delete(oldest);
      if (oldUrl) hub.urlToToken.delete(oldUrl);
    }
  }
  return token;
}

export function rewriteManifestToOpaqueTokens(
  hub: HubSession,
  manifest: string,
  baseUrl: string,
): string {
  return rewriteM3u8ManifestWithMapper(manifest, baseUrl, (resolved) => {
    const token = registerSegmentToken(hub, resolved);
    return `/api/iptv/hub/seg?t=${encodeURIComponent(token)}`;
  });
}

function storeCachedSegment(hub: HubSession, token: string, seg: CachedSegment): void {
  if (seg.body.byteLength > MAX_CACHED_BYTES / 2) return;
  const prev = hub.segmentCache.get(token);
  if (prev) hub.segmentBytes -= prev.body.byteLength;
  hub.segmentCache.set(token, seg);
  hub.segmentBytes += seg.body.byteLength;

  while (
    hub.segmentCache.size > MAX_CACHED_SEGMENTS ||
    hub.segmentBytes > MAX_CACHED_BYTES
  ) {
    const oldest = hub.segmentCache.keys().next().value;
    if (!oldest) break;
    const removed = hub.segmentCache.get(oldest);
    hub.segmentCache.delete(oldest);
    if (removed) hub.segmentBytes -= removed.body.byteLength;
  }
}

export async function getHubManifest(
  channelId: string,
  clientId: string,
): Promise<string> {
  if (!activeHub || activeHub.channel.id !== channelId) {
    throw new Error("Channel is not currently tuned.");
  }
  const hub = activeHub;
  touchViewer(hub, clientId);

  if (hub.manifestText && Date.now() - hub.manifestFetchedAt < MANIFEST_TTL_MS) {
    return hub.manifestText;
  }
  if (hub.manifestInFlight) return hub.manifestInFlight;

  const task = (async () => {
    const { response, finalUrl } = await fetchSafe(hub.channel.url, {
      Accept: "application/vnd.apple.mpegurl, application/x-mpegurl, */*",
    });
    if (!response.ok) {
      throw new Error(`Upstream returned HTTP ${response.status}`);
    }
    const raw = await response.text();
    const rewritten = rewriteManifestToOpaqueTokens(hub, raw, finalUrl);
    if (activeHub === hub) {
      hub.manifestText = rewritten;
      hub.manifestFetchedAt = Date.now();
    }
    return rewritten;
  })();

  hub.manifestInFlight = task;
  try {
    return await task;
  } finally {
    if (hub.manifestInFlight === task) hub.manifestInFlight = null;
  }
}

export async function getHubSegment(
  token: string,
  clientId: string,
): Promise<CachedSegment & { isPlaylist: boolean }> {
  const hub = activeHub;
  if (!hub) throw new Error("No active stream.");
  touchViewer(hub, clientId);

  const upstreamUrl = hub.tokenToUrl.get(token);
  if (!upstreamUrl) throw new Error("Segment expired or unavailable.");

  const cached = hub.segmentCache.get(token);
  if (cached) {
    const isPlaylist = cached.contentType.toLowerCase().includes("mpegurl");
    return { ...cached, isPlaylist };
  }

  let pending = hub.segmentInFlight.get(token);
  if (!pending) {
    pending = (async (): Promise<CachedSegment> => {
      const { response, finalUrl } = await fetchSafe(upstreamUrl, { Accept: "*/*" });
      if (!response.ok) {
        throw new Error(`Segment returned HTTP ${response.status}`);
      }
      const contentType = response.headers.get("content-type") ?? "";
      const lowerUrl = new URL(finalUrl).pathname.toLowerCase();
      const isM3u8 =
        lowerUrl.endsWith(".m3u8") || contentType.toLowerCase().includes("mpegurl");

      if (isM3u8) {
        const text = await response.text();
        const rewritten = rewriteManifestToOpaqueTokens(hub, text, finalUrl);
        return {
          body: Buffer.from(rewritten, "utf8"),
          contentType: "application/vnd.apple.mpegurl; charset=utf-8",
          cachedAt: Date.now(),
        };
      }

      const buf = Buffer.from(await response.arrayBuffer());
      const seg: CachedSegment = {
        body: buf,
        contentType: contentType || "video/mp2t",
        cachedAt: Date.now(),
      };
      if (activeHub === hub) storeCachedSegment(hub, token, seg);
      return seg;
    })();

    hub.segmentInFlight.set(token, pending);
    pending.finally(() => {
      hub.segmentInFlight.delete(token);
    });
  }

  const result = await pending;
  return {
    ...result,
    isPlaylist: result.contentType.toLowerCase().includes("mpegurl"),
  };
}
