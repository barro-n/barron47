export type SnowMode = "gentle" | "blizzard" | "off";

export type DeepLinkAppId =
  | "reader"
  | "tetris"
  | "highcard"
  | "typesite"
  | "canvas"
  | "barrongpt"
  | "dust2dm"
  | "iptv"
  | "vig"
  | "raptor"
  | "shop";

export type DeepLinkState = {
  app: DeepLinkAppId | null;
  movie?: string;
  play?: boolean;
  t?: number;
  item?: string;
  snow?: SnowMode;
};

const APP_ALIASES: Record<string, DeepLinkAppId> = {
  reader: "reader",
  tci: "reader",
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
  vig: "vig",
  book: "vig",
  bets: "vig",
  props: "vig",
  raptor: "raptor",
  multivision: "raptor",
  shop: "shop",
  store: "shop",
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
  if (!app && item) {
    app = "reader";
  }

  return {
    app,
    ...(movie ? { movie } : {}),
    ...(play !== undefined ? { play } : {}),
    ...(t !== undefined ? { t } : {}),
    ...(item ? { item } : {}),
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
    params.set("app", state.app === "raptor" ? "multivision" : state.app);
  }

  if (state.app === "reader" && state.item) {
    params.set("item", state.item);
  }

  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Keep the former Raptor route valid while displaying its current public name. */
export function canonicalDeepLinkPath(pathname: string): string {
  return pathname === "/raptor" || pathname === "/raptor/" ? "/multivision" : pathname;
}

/** Build a full shareable URL from origin, pathname, and deep-link state. */
export function buildDeepLinkUrl(
  origin: string,
  pathname: string,
  state: DeepLinkState,
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const cleanPath = canonicalDeepLinkPath(pathname.startsWith("/") ? pathname : `/${pathname}`);
  const includeApp = cleanPath === "/";
  return `${cleanOrigin}${cleanPath}${buildDeepLinkSearch(state, { includeApp })}`;
}
