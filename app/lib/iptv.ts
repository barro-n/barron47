export type IptvCredentials =
  | {
      mode: "xtream";
      server: string;
      username: string;
      password: string;
      useProxy: boolean;
    }
  | {
      mode: "m3u";
      playlistUrl: string;
      useProxy: boolean;
    };

export type IptvChannel = {
  id: string;
  name: string;
  url: string;
  group: string;
  logo?: string;
  kind: "live" | "vod";
  streamId?: number;
  containerExtension?: string;
};

export type IptvCategory = {
  id: string;
  name: string;
};

export type XtreamUserInfo = {
  username?: string;
  status?: string;
  exp_date?: string | null;
  active_cons?: string | number;
  max_connections?: string | number;
};

export type XtreamStreamRow = {
  stream_id?: number | string;
  name?: string;
  stream_icon?: string;
  category_id?: string | number;
  container_extension?: string;
};

export type XtreamCategoryRow = {
  category_id?: string | number;
  category_name?: string;
};

/** Normalize an Xtream server URL (trim trailing slashes, default to http:// if no scheme). */
export function normalizeXtreamServer(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function buildXtreamApiUrl(
  server: string,
  username: string,
  password: string,
  action?: string,
  extraParams?: Record<string, string>,
): string {
  const base = normalizeXtreamServer(server);
  const params = new URLSearchParams({ username: username.trim(), password });
  if (action) params.set("action", action);
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      params.set(k, v);
    }
  }
  return `${base}/player_api.php?${params.toString()}`;
}

export function buildXtreamStreamUrl(
  server: string,
  username: string,
  password: string,
  streamId: number | string,
  kind: "live" | "vod" = "live",
  extension = "m3u8",
): string {
  const base = normalizeXtreamServer(server);
  const user = encodeURIComponent(username.trim());
  const pass = encodeURIComponent(password);
  const ext = extension.replace(/^\./, "") || (kind === "live" ? "m3u8" : "mp4");
  return `${base}/${kind}/${user}/${pass}/${streamId}.${ext}`;
}

export function wrapProxyUrl(targetUrl: string, kind: "fetch" | "stream"): string {
  return `/api/iptv/${kind}?url=${encodeURIComponent(targetUrl)}`;
}

/** Parse standard #EXTM3U / #EXTINF playlists into channel objects. */
export function parseM3uPlaylist(text: string): IptvChannel[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const channels: IptvChannel[] = [];
  let pendingName = "";
  let pendingGroup = "General";
  let pendingLogo: string | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("#EXTINF")) {
      const logoMatch = /tvg-logo="([^"]*)"/i.exec(line);
      const groupMatch = /group-title="([^"]*)"/i.exec(line);
      const commaIdx = line.lastIndexOf(",");
      pendingName = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : "";
      pendingGroup = groupMatch?.[1]?.trim() || "General";
      pendingLogo = logoMatch?.[1]?.trim() || undefined;
      continue;
    }

    if (line.startsWith("#EXTGRP:")) {
      const grp = line.slice("#EXTGRP:".length).trim();
      if (grp) pendingGroup = grp;
      continue;
    }

    if (line.startsWith("#")) continue;

    if (/^https?:\/\//i.test(line)) {
      const idx = channels.length;
      channels.push({
        id: `m3u-${idx}`,
        name: pendingName || `Channel ${idx + 1}`,
        url: line,
        group: pendingGroup || "General",
        logo: pendingLogo,
        kind: "live",
      });
      pendingName = "";
      pendingGroup = "General";
      pendingLogo = undefined;
    }
  }

  return channels;
}

/** Rewrite relative & absolute URLs inside an HLS .m3u8 manifest using a caller-supplied URL mapper. */
export function rewriteM3u8ManifestWithMapper(
  manifest: string,
  baseUrl: string,
  mapUrl: (resolvedAbsoluteUrl: string) => string,
): string {
  const lines = manifest.split(/\r?\n/);
  const toMapped = (ref: string): string => {
    try {
      const resolved = new URL(ref, baseUrl).toString();
      return mapUrl(resolved);
    } catch {
      return ref;
    }
  };

  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${toMapped(uri)}"`);
      }
      return toMapped(trimmed);
    })
    .join("\n");
}

/** Rewrite relative & absolute URLs inside an HLS .m3u8 manifest to route through /api/iptv/stream. */
export function rewriteM3u8Manifest(manifest: string, baseUrl: string): string {
  return rewriteM3u8ManifestWithMapper(manifest, baseUrl, (resolved) =>
    wrapProxyUrl(resolved, "stream"),
  );
}
