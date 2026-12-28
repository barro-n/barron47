import type { SnowMode } from "./snow-drift";

export type DeepLinkAppId =
  | "shelf"
  | "reader"
  | "news"
  | "tetris"
  | "highcard"
  | "typesite"
  | "canvas"
  | "barrongpt"
  | "dust2dm"
  | "iptv";

export type DeepLinkState = {
  app: DeepLinkAppId | null;
  movie?: string;
  play?: boolean;
  t?: number;
  item?: string;
  channel?: string;
  cat?: string;
  snow?: SnowMode;
};

const APP_ALIASES: Record<string, DeepLinkAppId> = {
  shelf: "shelf",
  shf: "shelf",
  reader: "reader",
  tci: "reader",
  news: "news",
  nws: "news",
  tetris: "tetris",
  tet: "tetris",
  highcard: "highcard",
  hc: "highcard",
  balatro: "highcard",
  typesite: "typesite",
  type: "typesite",
  canvas: "canvas",
  draw: "canvas",
  barrongpt: "barrongpt",
  bgpt: "barrongpt",
  cs2: "dust2dm",
  constantstrike: "dust2dm",
  constantstrike2: "dust2dm",
  dust2: "dust2dm",
  dust2dm: "dust2dm",
  dm: "dust2dm",
  deathmatch: "dust2dm",
  iptv: "iptv",
  tv: "iptv",
  univision: "iptv",
};

const VALID_SNOW: ReadonlySet<SnowMode> = new Set(["gentle", "blizzard", "off"]);

/** Parse seconds (`420`), `mm:ss` / `hh:mm:ss`, or `1h2m3s` timestamp query values. */
export function parseTimestampParam(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return undefined;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const sec = Number(trimmed);
    return Number.isFinite(sec) && sec >= 0 ? Math.floor(sec) : undefined;
  }

  if (/^\d+:\d{1,2}(?::\d{1,2})?$/.test(trimmed)) {
    const parts = trimmed.split(":").map(Number);
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }

  const unitMatch = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(trimmed);
  if (unitMatch && (unitMatch[1] || unitMatch[2] || unitMatch[3])) {
    const h = Number(unitMatch[1] ?? 0);
    const m = Number(unitMatch[2] ?? 0);
    const s = Number(unitMatch[3] ?? 0);
    return h * 3600 + m * 60 + s;
  }

  return undefined;
}

/** Parse window.location.search into a structured deep-link target. */
export function parseDeepLink(search: string): DeepLinkState {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);

  const rawApp = params.get("app")?.trim().toLowerCase() ?? "";
  const movie = (params.get("movie") ?? params.get("m"))?.trim() || undefined;
  const item = (params.get("item") ?? params.get("article"))?.trim() || undefined;
  const channel = (params.get("channel") ?? params.get("ch"))?.trim() || undefined;
  const cat = (params.get("cat") ?? params.get("category"))?.trim().toLowerCase() || undefined;
  const t = parseTimestampParam(params.get("t"));
  const rawPlay = params.get("play")?.trim().toLowerCase();
  const play =
    rawPlay === "0" || rawPlay === "false"
      ? false
      : rawPlay === "1" || rawPlay === "true" || (Boolean(movie) && t !== undefined && t > 0)
        ? true
        : undefined;

  const rawSnow = params.get("snow")?.trim().toLowerCase() as SnowMode | undefined;
  const snow = rawSnow && VALID_SNOW.has(rawSnow) ? rawSnow : undefined;

  let app: DeepLinkAppId | null = APP_ALIASES[rawApp] ?? null;
  if (!app) {
    if (movie) app = "shelf";
    else if (item) app = "reader";
    else if (channel || cat) app = "news";
  }

  return {
    app,
    ...(movie ? { movie } : {}),
    ...(play !== undefined ? { play } : {}),
    ...(t !== undefined ? { t } : {}),
    ...(item ? { item } : {}),
    ...(channel ? { channel } : {}),
    ...(cat ? { cat } : {}),
    ...(snow ? { snow } : {}),
  };
}

/** Serialize an active section/app and its internal selection into a clean query string. */
export function buildDeepLinkSearch(
  state: DeepLinkState,
  options?: { includeApp?: boolean },
): string {
  if (!state.app) return "";
  const includeApp = options?.includeApp ?? true;
  const params = new URLSearchParams();
  if (includeApp) {
    params.set("app", state.app);
  }

  if (state.app === "shelf" && state.movie) {
    params.set("movie", state.movie);
    if (state.play) {
      params.set("play", "1");
      if (state.t !== undefined && Number.isFinite(state.t) && state.t >= 0) {
        params.set("t", String(Math.floor(state.t)));
      }
    }
  } else if (state.app === "reader" && state.item) {
    params.set("item", state.item);
  } else if (state.app === "news") {
    if (state.channel) params.set("channel", state.channel);
    if (state.cat && state.cat !== "all") params.set("cat", state.cat);
  }

  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Build a full shareable URL from origin, pathname, and deep-link state. */
export function buildDeepLinkUrl(
  origin: string,
  pathname: string,
  state: DeepLinkState,
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const cleanPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const includeApp = cleanPath === "/";
  return `${cleanOrigin}${cleanPath}${buildDeepLinkSearch(state, { includeApp })}`;
}
