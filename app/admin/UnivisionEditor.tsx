"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Hls from "hls.js";

type IptvConfigStatus = {
  configured: boolean;
  source: "disk" | "env" | "none";
  mode?: "xtream" | "m3u";
  serverHost?: string;
  usernameMasked?: string;
  updatedAt?: string;
};

type PublicChannel = {
  id: string;
  name: string;
  group: string;
  kind: "live" | "vod";
  section?: string;
  featured?: boolean;
};

type HubState = {
  configured: boolean;
  activeChannel: PublicChannel | null;
  pinnedChannel: PublicChannel | null;
  viewers: number;
};

type ChannelEpgInfo = {
  channelId: string;
  now: string | null;
  description: string | null;
  start: string | null;
  end: string | null;
  next: string | null;
  noEvent: boolean;
};

const NO_EVENT_RE =
  /\b(no event(?:s)?(?: streaming| scheduled| live| available| today)?|no live event(?:s)?|no scheduled event(?:s)?|no game(?:s)?(?: scheduled| live)?|no broadcast(?:s)?|event(?: has)? ended|not started|stay tuned|coming soon|currently offline|stream offline|no signal|channel inactive|inactive channel)\b/i;

const PAGE_SIZE = 400;

const SECTIONS = ["All", "Sports", "Broadcast", "News", "Entertainment", "International", "Movies", "Other"] as const;

type QuickPick = {
  label: string;
  query: string;
  match: RegExp;
  exclude?: RegExp;
};

const QUICK_PICKS: QuickPick[] = [
  { label: "ESPN", query: "ESPN", match: /\bespn\s*(1|hd|fhd|us|usa)?\b/i, exclude: /\b(espn\s*2|espnu|espn\s*news|deportes|plus|\+)\b/i },
  { label: "FOX", query: "FOX", match: /\bfox\b/i, exclude: /\b(fox news|fox business|fox sports|fox deportes|fox life|fox movie|fs1|fs2)\b/i },
  { label: "CBS", query: "CBS", match: /\bcbs\b/i, exclude: /\b(cbs sports|cbs news)\b/i },
  { label: "NBC", query: "NBC", match: /\bnbc\b/i, exclude: /\b(msnbc|cnbc|nbc sports|nbc news)\b/i },
  { label: "ABC", query: "ABC", match: /\babc\b/i, exclude: /\babc news\b/i },
  { label: "CNN", query: "CNN", match: /\bcnn\b/i },
  { label: "FS1", query: "FS1", match: /\b(fs1|fox sports\s*1)\b/i },
  { label: "TNT", query: "TNT", match: /\btnt\b/i, exclude: /\btnt sports\b/i },
  { label: "HBO", query: "HBO", match: /\bhbo\b/i },
  { label: "Cartoon Network", query: "Cartoon Network", match: /\b(cartoon network|adult swim)\b/i },
];

export function UnivisionEditor() {
  const [configStatus, setConfigStatus] = useState<IptvConfigStatus | null>(null);
  const [channels, setChannels] = useState<PublicChannel[]>([]);
  const [pinnedChannel, setPinnedChannel] = useState<PublicChannel | null>(null);
  const [viewers, setViewers] = useState(0);
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [section, setSection] = useState<(typeof SECTIONS)[number]>("All");
  const [showConfig, setShowConfig] = useState(false);
  const [hideNoEvent, setHideNoEvent] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [epgById, setEpgById] = useState<Record<string, ChannelEpgInfo>>({});
  const [epgLoadingId, setEpgLoadingId] = useState<string | null>(null);

  // Config form state
  const [mode, setMode] = useState<"xtream" | "m3u">("xtream");
  const [server, setServer] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [configBusy, setConfigBusy] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  // Preview player state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const clientIdRef = useRef<string>("");
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const fetchEpg = useCallback(async (channelId: string) => {
    setEpgLoadingId(channelId);
    try {
      const res = await fetch(`/api/admin/iptv/epg?channelId=${encodeURIComponent(channelId)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as ChannelEpgInfo | null;
      if (data && data.channelId) {
        setEpgById((prev) => ({ ...prev, [channelId]: data }));
      }
    } finally {
      setEpgLoadingId((curr) => (curr === channelId ? null : curr));
    }
  }, []);

  useEffect(() => {
    if (!pinnedChannel?.id) return;
    if (epgById[pinnedChannel.id]) return;
    const t = window.setTimeout(() => {
      void fetchEpg(pinnedChannel.id);
    }, 0);
    return () => window.clearTimeout(t);
  }, [pinnedChannel, epgById, fetchEpg]);

  const stopPreview = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    setPreviewPlaying(false);
    setPreviewError(null);
  }, []);

  const loadPreview = useCallback(async (channelId: string) => {
    stopPreview();
    setPreviewError(null);
    try {
      const tuneRes = await fetch("/api/iptv/tune", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: clientIdRef.current }),
      });
      const tuneData = (await tuneRes.json().catch(() => ({}))) as { error?: string; hub?: HubState };
      if (!tuneRes.ok) {
        setPreviewError(tuneData.error || "Could not start preview.");
        return;
      }
      if (tuneData.hub) setViewers(tuneData.hub.viewers);

      const video = videoRef.current;
      if (!video) return;

      const manifestUrl = `/api/iptv/hub/manifest.m3u8?channel=${encodeURIComponent(channelId)}&client=${encodeURIComponent(clientIdRef.current)}`;
      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: false });
        hlsRef.current = hls;
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            setPreviewError(data.details || "Stream playback error.");
          }
        });
        hls.loadSource(manifestUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          void video.play().catch(() => undefined);
          setPreviewPlaying(true);
        });
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = manifestUrl;
        void video.play().catch(() => undefined);
        setPreviewPlaying(true);
      } else {
        setPreviewError("HLS playback is not supported in this browser.");
      }
    } catch {
      setPreviewError("Network error while loading preview.");
    }
  }, [stopPreview]);

  const loadAll = useCallback(async (refresh = false) => {
    setLoading(true);
    setCatalogError(null);
    try {
      const cfgRes = await fetch("/api/admin/iptv", { credentials: "same-origin", cache: "no-store" });
      const cfgData = (await cfgRes.json().catch(() => ({}))) as IptvConfigStatus;
      setConfigStatus(cfgData);

      const chRes = await fetch("/api/admin/iptv/channel", { credentials: "same-origin", cache: "no-store" });
      const chData = (await chRes.json().catch(() => ({}))) as { pinnedChannel?: PublicChannel | null; hub?: HubState };
      setPinnedChannel(chData.pinnedChannel ?? null);
      setViewers(chData.hub?.viewers ?? 0);

      if (!cfgData.configured) {
        setChannels([]);
        setShowConfig(true);
        return;
      }

      const catRes = await fetch(`/api/admin/iptv/catalog${refresh ? "?refresh=1" : ""}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const catData = (await catRes.json().catch(() => ({}))) as {
        liveChannels?: PublicChannel[];
        channels?: PublicChannel[];
        pinnedChannel?: PublicChannel | null;
        error?: string;
      };
      if (!catRes.ok) {
        setCatalogError(catData.error || "Unable to load channel catalog.");
        return;
      }
      const list = catData.liveChannels ?? (catData.channels ?? []).filter((c) => c.kind === "live");
      setChannels(list);
      if (catData.pinnedChannel !== undefined) {
        setPinnedChannel(catData.pinnedChannel);
      }
    } catch {
      setCatalogError("Failed to load Univision settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!clientIdRef.current) {
      clientIdRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `admin-preview-${crypto.randomUUID()}`
          : `admin-preview-${Date.now()}`;
    }
    const id = clientIdRef.current;
    const initTimer = window.setTimeout(() => {
      void loadAll(false);
    }, 0);
    return () => {
      window.clearTimeout(initTimer);
      stopPreview();
      void fetch("/api/iptv/leave", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: id }),
        keepalive: true,
      }).catch(() => undefined);
    };
  }, [loadAll, stopPreview]);

  const handleSelectChannel = async (channel: PublicChannel) => {
    setSavingId(channel.id);
    setStatusMessage(null);
    setCatalogError(null);
    try {
      const res = await fetch("/api/admin/iptv/channel", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId: channel.id }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        pinnedChannel?: PublicChannel | null;
        error?: string;
      };
      if (!res.ok || !data.pinnedChannel) {
        setCatalogError(data.error || "Failed to update Univision channel.");
        return;
      }
      setPinnedChannel(data.pinnedChannel);
      setStatusMessage(`Univision channel set to "${data.pinnedChannel.name}".`);
      void loadPreview(data.pinnedChannel.id);
    } catch {
      setCatalogError("Network error while saving channel.");
    } finally {
      setSavingId(null);
    }
  };

  const handleClearChannel = async () => {
    setSavingId("__clear__");
    stopPreview();
    try {
      const res = await fetch("/api/admin/iptv/channel", {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (res.ok) {
        setPinnedChannel(null);
        setViewers(0);
        setStatusMessage("Cleared Univision channel. Viewers will see 'Off Air'.");
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setConfigBusy(true);
    setConfigError(null);
    try {
      const payload =
        mode === "m3u"
          ? { mode: "m3u", playlistUrl }
          : { mode: "xtream", server, username, password };
      const res = await fetch("/api/admin/iptv", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setConfigError(data.error || "Unable to save source config.");
        return;
      }
      setPassword("");
      setShowConfig(false);
      setStatusMessage("IPTV source saved.");
      await loadAll(true);
    } catch {
      setConfigError("Network error while saving config.");
    } finally {
      setConfigBusy(false);
    }
  };

  const handleClearConfig = async () => {
    stopPreview();
    await fetch("/api/admin/iptv", { method: "DELETE", credentials: "same-origin" });
    setPinnedChannel(null);
    setChannels([]);
    setStatusMessage("IPTV source cleared.");
    await loadAll(false);
  };

  const matchingChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return channels
      .filter((c) => (section === "All" ? true : (c.section || "Other") === section))
      .filter((c) => {
        if (!hideNoEvent) return true;
        if (NO_EVENT_RE.test(c.name) || NO_EVENT_RE.test(c.group)) return false;
        const epg = epgById[c.id];
        if (epg?.noEvent) return false;
        return true;
      })
      .filter((c) => (!q ? true : c.name.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)));
  }, [channels, search, section, hideNoEvent, epgById]);

  const handleQuickPick = useCallback(
    (pick: QuickPick) => {
      setSection("All");
      setSearch(pick.query);
      setVisibleLimit(PAGE_SIZE);
      const pool = channels.filter(
        (c) =>
          pick.match.test(c.name) &&
          (!pick.exclude || !pick.exclude.test(c.name)) &&
          (!hideNoEvent || (!NO_EVENT_RE.test(c.name) && !NO_EVENT_RE.test(c.group))),
      );
      const best =
        pool.find((c) => /\b(fhd|hd)\b/i.test(c.name) && /\b(us|usa)\b/i.test(`${c.group} ${c.name}`)) ??
        pool.find((c) => /\b(us|usa)\b/i.test(`${c.group} ${c.name}`)) ??
        pool[0];
      if (best) {
        void handleSelectChannel(best);
      } else {
        setStatusMessage(`Filtered for "${pick.label}" — pick a feed below.`);
      }
    },
    [channels, hideNoEvent, handleSelectChannel],
  );

  const filteredChannels = useMemo(
    () => matchingChannels.slice(0, visibleLimit),
    [matchingChannels, visibleLimit],
  );

  const pinnedEpg = pinnedChannel ? epgById[pinnedChannel.id] : undefined;

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
          paddingBottom: "10px",
          borderBottom: "1px solid #d4d4d8",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: "18px", color: "#000000" }}>Univision Live Channel</h2>
          <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#52525b" }}>
            Pick the single channel shown to everyone on Univision and preview it below.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="admin-btn-ghost"
            onClick={() => void loadAll(true)}
            disabled={loading}
          >
            {loading ? "Refreshing…" : "Refresh Catalog"}
          </button>
          <button
            type="button"
            className="admin-btn-ghost"
            onClick={() => setShowConfig((v) => !v)}
          >
            {showConfig ? "Hide Source" : "Source Config"}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          style={{
            background: "#ecfdf5",
            border: "1px solid #15803d",
            color: "#065f46",
            padding: "8px 10px",
            fontSize: "13px",
          }}
        >
          {statusMessage}
        </div>
      )}

      {catalogError && (
        <div
          role="alert"
          style={{
            background: "#fef2f2",
            border: "1px solid #cc0000",
            color: "#991b1b",
            padding: "8px 10px",
            fontSize: "13px",
          }}
        >
          {catalogError}
        </div>
      )}

      {showConfig && (
        <form
          onSubmit={handleSaveConfig}
          style={{
            background: "#f8f8fa",
            border: "1px solid #d4d4d8",
            padding: "14px",
            display: "grid",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <strong style={{ fontSize: "13px" }}>
              Upstream Source {configStatus?.configured ? `(${configStatus.serverHost || configStatus.mode})` : "(Not configured)"}
            </strong>
            {configStatus?.configured && (
              <button type="button" className="admin-btn-danger" onClick={() => void handleClearConfig()}>
                Clear Source
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className={mode === "xtream" ? "admin-btn-primary" : "admin-btn-ghost"}
              onClick={() => setMode("xtream")}
            >
              Xtream Codes
            </button>
            <button
              type="button"
              className={mode === "m3u" ? "admin-btn-primary" : "admin-btn-ghost"}
              onClick={() => setMode("m3u")}
            >
              M3U URL
            </button>
          </div>
          {mode === "xtream" ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "8px" }}>
              <input
                type="url"
                placeholder="https://server.example.com"
                value={server}
                onChange={(e) => setServer(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          ) : (
            <input
              type="url"
              placeholder="https://example.com/playlist.m3u8"
              value={playlistUrl}
              onChange={(e) => setPlaylistUrl(e.target.value)}
              required
            />
          )}
          {configError && <div style={{ color: "#991b1b", fontSize: "12px" }}>{configError}</div>}
          <div>
            <button type="submit" className="admin-btn-primary" disabled={configBusy}>
              {configBusy ? "Saving…" : "Save Source"}
            </button>
          </div>
        </form>
      )}

      {/* Selected channel + live preview */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #d4d4d8",
          padding: "14px",
          display: "grid",
          gap: "12px",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.06em", color: "#6d1a2c", fontWeight: 700 }}>
              Currently On Air
            </div>
            <div style={{ fontSize: "16px", fontWeight: 700, color: "#000000" }}>
              {pinnedChannel ? pinnedChannel.name : "No channel selected"}
            </div>
            {pinnedChannel && (
              <div style={{ fontSize: "12px", color: "#52525b" }}>
                {pinnedChannel.group || pinnedChannel.section || "Live"} · {viewers} {viewers === 1 ? "viewer" : "viewers"}
              </div>
            )}
            {pinnedChannel && pinnedEpg?.now && (
              <div style={{ fontSize: "12px", color: "#000000", marginTop: "4px" }}>
                <strong style={{ color: "#6d1a2c" }}>Now showing:</strong> {pinnedEpg.now}
                {pinnedEpg.next ? (
                  <span style={{ color: "#52525b" }}> · Next: {pinnedEpg.next}</span>
                ) : null}
              </div>
            )}
          </div>
          {pinnedChannel && (
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="admin-btn-primary"
                onClick={() => void loadPreview(pinnedChannel.id)}
              >
                {previewPlaying ? "Reload Preview" : "Load Preview"}
              </button>
              <button
                type="button"
                className="admin-btn-danger"
                disabled={savingId === "__clear__"}
                onClick={() => void handleClearChannel()}
              >
                Take Off Air
              </button>
            </div>
          )}
        </div>

        <div
          style={{
            background: "#000000",
            aspectRatio: "16 / 9",
            maxHeight: "360px",
            width: "100%",
            position: "relative",
            display: "grid",
            placeItems: "center",
            overflow: "hidden",
          }}
        >
          <video
            ref={videoRef}
            controls
            playsInline
            muted
            style={{ width: "100%", height: "100%", objectFit: "contain", display: previewPlaying ? "block" : "none" }}
          />
          {!previewPlaying && (
            <div style={{ color: "#d4d4d8", fontSize: "13px", textAlign: "center", padding: "16px" }}>
              {previewError
                ? previewError
                : pinnedChannel
                  ? "Click 'Load Preview' or pick a channel below to preview it live."
                  : "Select a channel below to put it on air."}
            </div>
          )}
        </div>
        {previewPlaying && previewError && (
          <div style={{ color: "#991b1b", fontSize: "12px" }}>{previewError}</div>
        )}
      </div>

      {/* Channel picker */}
      {configStatus?.configured && (
        <div
          style={{
            background: "#ffffff",
            border: "1px solid #d4d4d8",
            padding: "14px",
            display: "grid",
            gap: "10px",
          }}
        >
          <div style={{ display: "grid", gap: "6px" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "#6d1a2c" }}>
              Quick Switch
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {QUICK_PICKS.map((pick) => {
                const isActive =
                  pinnedChannel &&
                  pick.match.test(pinnedChannel.name) &&
                  (!pick.exclude || !pick.exclude.test(pinnedChannel.name));
                return (
                  <button
                    key={pick.label}
                    type="button"
                    className={isActive ? "admin-btn-primary" : "admin-btn-ghost"}
                    style={{ fontSize: "12px", padding: "6px 12px", fontWeight: 700 }}
                    disabled={loading || channels.length === 0 || savingId !== null}
                    onClick={() => handleQuickPick(pick)}
                  >
                    {pick.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <input
              type="search"
              placeholder="Search channels…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              style={{ flex: "1 1 220px", padding: "6px 8px", border: "1px solid #d4d4d8", fontSize: "13px" }}
            />
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontSize: "12px",
                color: "#18181b",
                cursor: "pointer",
                userSelect: "none",
              }}
            >
              <input
                type="checkbox"
                checked={hideNoEvent}
                onChange={(e) => setHideNoEvent(e.target.checked)}
              />
              Hide &quot;No Event&quot;
            </label>
            <span style={{ fontSize: "12px", color: "#52525b" }}>
              Showing {filteredChannels.length} of {matchingChannels.length} live channels
            </span>
          </div>

          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {SECTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                className={section === sec ? "admin-btn-primary" : "admin-btn-ghost"}
                style={{ fontSize: "11px", padding: "4px 8px" }}
                onClick={() => {
                  setSection(sec);
                  setVisibleLimit(PAGE_SIZE);
                }}
              >
                {sec}
              </button>
            ))}
          </div>

          <div
            style={{
              maxHeight: "560px",
              overflowY: "auto",
              border: "1px solid #e8e8ec",
            }}
          >
            {filteredChannels.length === 0 ? (
              <div style={{ padding: "14px", fontSize: "13px", color: "#52525b" }}>
                {loading ? "Loading channels…" : "No matching channels."}
              </div>
            ) : (
              filteredChannels.map((ch) => {
                const isPinned = pinnedChannel?.id === ch.id;
                const epg = epgById[ch.id];
                return (
                  <div
                    key={ch.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "10px",
                      padding: "8px 10px",
                      borderBottom: "1px solid #e8e8ec",
                      background: isPinned ? "#f4f4f6" : "#ffffff",
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: "13px", fontWeight: isPinned ? 700 : 500, color: "#000000", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {ch.name}
                      </div>
                      <div style={{ fontSize: "11px", color: "#52525b" }}>
                        {ch.group || ch.section || "Live"}
                      </div>
                      {epg ? (
                        <div style={{ fontSize: "11px", color: epg.noEvent ? "#991b1b" : "#18181b", marginTop: "2px" }}>
                          {epg.now ? (
                            <>
                              <strong style={{ color: epg.noEvent ? "#991b1b" : "#6d1a2c" }}>
                                Now:
                              </strong>{" "}
                              {epg.now}
                              {epg.next ? (
                                <span style={{ color: "#52525b" }}> · Next: {epg.next}</span>
                              ) : null}
                            </>
                          ) : (
                            <span style={{ color: "#52525b" }}>No program info available</span>
                          )}
                        </div>
                      ) : null}
                    </div>
                    <div style={{ display: "flex", gap: "6px", flexShrink: 0, alignItems: "center" }}>
                      <button
                        type="button"
                        className="admin-btn-ghost"
                        style={{ fontSize: "11px", padding: "4px 8px" }}
                        disabled={epgLoadingId === ch.id}
                        onClick={() => void fetchEpg(ch.id)}
                      >
                        {epgLoadingId === ch.id ? "Loading…" : epg ? "Refresh Info" : "What's On"}
                      </button>
                      <button
                        type="button"
                        className={isPinned ? "admin-btn-ghost" : "admin-btn-primary"}
                        style={{ fontSize: "11px", padding: "4px 10px" }}
                        disabled={savingId === ch.id}
                        onClick={() => void handleSelectChannel(ch)}
                      >
                        {savingId === ch.id ? "Saving…" : isPinned ? "On Air · Preview" : "Set On Air"}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {filteredChannels.length < matchingChannels.length && (
            <div style={{ display: "flex", gap: "8px", justifyContent: "center" }}>
              <button
                type="button"
                className="admin-btn-ghost"
                onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
              >
                Load More (+{Math.min(PAGE_SIZE, matchingChannels.length - filteredChannels.length)})
              </button>
              <button
                type="button"
                className="admin-btn-ghost"
                onClick={() => setVisibleLimit(matchingChannels.length)}
              >
                Show All ({matchingChannels.length})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
