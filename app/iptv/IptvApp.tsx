"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import "./iptv.css";

type ChannelSection =
  | "Sports"
  | "Broadcast"
  | "News"
  | "Entertainment"
  | "International"
  | "Movies"
  | "Other";

type PublicChannel = {
  id: string;
  name: string;
  group: string;
  kind: "live" | "vod";
  section?: ChannelSection;
  featured?: boolean;
};

type HubState = {
  configured: boolean;
  activeChannel: PublicChannel | null;
  viewers: number;
};

type LockReason = "signin_required" | "t2_required" | "passphrase_required";

type CatalogResponse = {
  configured?: boolean;
  isAdmin?: boolean;
  locked?: boolean;
  reason?: LockReason;
  liveChannels?: PublicChannel[];
  vodChannels?: PublicChannel[];
  featuredChannels?: PublicChannel[];
  hub?: HubState;
  error?: string;
};

type AdminConfigStatus = {
  configured: boolean;
  source: "disk" | "env" | "none";
  mode?: "xtream" | "m3u";
  serverHost?: string;
  usernameMasked?: string;
  updatedAt?: string;
};

const FAVS_KEY = "barron47:univision:favs";
const SECTION_CHIPS: Array<{ id: string; label: string }> = [
  { id: "all", label: "Top US" },
  { id: "Sports", label: "Sports" },
  { id: "Broadcast", label: "Broadcast" },
  { id: "News", label: "News" },
  { id: "Entertainment", label: "Cable" },
  { id: "International", label: "Intl Sports" },
  { id: "favs", label: "Favorites" },
  { id: "vod", label: "Movies" },
];

function makeClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `v-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function IptvApp() {
  const clientIdRef = useRef<string>("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lockReason, setLockReason] = useState<LockReason | null>(null);
  const [passphraseInput, setPassphraseInput] = useState("");
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [configured, setConfigured] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const [liveChannels, setLiveChannels] = useState<PublicChannel[]>([]);
  const [vodChannels, setVodChannels] = useState<PublicChannel[]>([]);
  const [featuredChannels, setFeaturedChannels] = useState<PublicChannel[]>([]);
  const [hub, setHub] = useState<HubState>({ configured: false, activeChannel: null, viewers: 0 });

  const [sectionFilter, setSectionFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [favs, setFavs] = useState<string[]>([]);

  const [tunedChannel, setTunedChannel] = useState<PublicChannel | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    requested: PublicChannel;
    current: PublicChannel;
    viewers: number;
  } | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Admin-only backend configuration drawer
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupStatus, setSetupStatus] = useState<AdminConfigStatus | null>(null);
  const [setupMode, setSetupMode] = useState<"xtream" | "m3u">("xtream");
  const [cfgServer, setCfgServer] = useState("");
  const [cfgUser, setCfgUser] = useState("");
  const [cfgPass, setCfgPass] = useState("");
  const [cfgM3u, setCfgM3u] = useState("");
  const [cfgBusy, setCfgBusy] = useState(false);
  const [cfgError, setCfgError] = useState<string | null>(null);

  const loadCatalog = useCallback(async (refresh = false) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/iptv/catalog${refresh ? "?refresh=1" : ""}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as CatalogResponse;
      if (data.locked && data.reason) {
        setLockReason(data.reason);
        setIsAdmin(Boolean(data.isAdmin));
        setConfigured(false);
        return;
      }
      if (!res.ok) {
        setLockReason(null);
        setIsAdmin(Boolean(data.isAdmin));
        setConfigured(Boolean(data.configured));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setLockReason(null);
      setIsAdmin(Boolean(data.isAdmin));
      setConfigured(Boolean(data.configured));
      setLiveChannels(data.liveChannels ?? []);
      setVodChannels(data.vodChannels ?? []);
      setFeaturedChannels(data.featuredChannels ?? []);
      if (data.hub) setHub(data.hub);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unable to load channels.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    clientIdRef.current = makeClientId();
    const t = window.setTimeout(() => {
      try {
        const savedFavs = window.localStorage.getItem(FAVS_KEY);
        if (savedFavs) {
          const parsed = JSON.parse(savedFavs);
          if (Array.isArray(parsed)) {
            setFavs(parsed.filter((x): x is string => typeof x === "string"));
          }
        }
      } catch {
        // ignore storage errors
      }
      void loadCatalog(false);
    }, 0);

    return () => {
      window.clearTimeout(t);
      const cid = clientIdRef.current;
      if (cid) {
        void fetch("/api/iptv/leave", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId: cid }),
          keepalive: true,
        }).catch(() => undefined);
      }
    };
  }, [loadCatalog]);

  // Keep shared active stream status in sync
  useEffect(() => {
    if (!configured || lockReason) return;
    const id = window.setInterval(() => {
      void fetch("/api/iptv/state", { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<HubState>) : null))
        .then((st) => {
          if (st) setHub(st);
        })
        .catch(() => undefined);
    }, 6000);
    return () => window.clearInterval(id);
  }, [configured, lockReason]);

  const handleUnlock = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setUnlockBusy(true);
      setUnlockError(null);
      try {
        const res = await fetch("/api/iptv/unlock", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ passphrase: passphraseInput }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string; reason?: LockReason };
        if (!res.ok) {
          if (data.reason) setLockReason(data.reason);
          setUnlockError(data.error || "Invalid passphrase.");
          return;
        }
        setPassphraseInput("");
        setLockReason(null);
        await loadCatalog(false);
      } catch {
        setUnlockError("Network error while verifying passphrase.");
      } finally {
        setUnlockBusy(false);
      }
    },
    [passphraseInput, loadCatalog],
  );

  const toggleFav = useCallback((id: string) => {
    setFavs((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        window.localStorage.setItem(FAVS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const requestTune = useCallback(async (ch: PublicChannel, force = false) => {
    setPlaybackError(null);
    setPendingConflict(null);
    try {
      const res = await fetch("/api/iptv/tune", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: ch.id,
          clientId: clientIdRef.current,
          force,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        conflict?: boolean;
        locked?: boolean;
        reason?: LockReason;
        error?: string;
        hub?: HubState;
      };
      if (data.locked && data.reason) {
        setLockReason(data.reason);
        return;
      }
      if (data.hub) setHub(data.hub);
      if (res.status === 409 && data.conflict && data.hub?.activeChannel) {
        setPendingConflict({
          requested: ch,
          current: data.hub.activeChannel,
          viewers: data.hub.viewers,
        });
        return;
      }
      if (!res.ok) {
        setPlaybackError(data.error || "Unable to open channel.");
        return;
      }
      setTunedChannel(ch);
      setReloadNonce((n) => n + 1);
    } catch {
      setPlaybackError("Network error while tuning channel.");
    }
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (!video || !tunedChannel) return;

    const cid = encodeURIComponent(clientIdRef.current);
    const src = `/api/iptv/hub/manifest.m3u8?channel=${encodeURIComponent(tunedChannel.id)}&client=${cid}`;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setPlaybackError(null);
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: tunedChannel.kind === "live",
        });
        hlsRef.current = hls;
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          void video.play().catch(() => undefined);
        });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              setPlaybackError("Stream interrupted. Click Retry to reconnect.");
            } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
            } else {
              setPlaybackError("Unable to play this channel in the browser.");
            }
          }
        });
      } else {
        video.src = src;
        void video.play().catch(() => undefined);
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [tunedChannel, reloadNonce]);

  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase();
    let pool: PublicChannel[];
    if (sectionFilter === "favs") {
      const favSet = new Set(favs);
      pool = [...liveChannels, ...vodChannels].filter((c) => favSet.has(c.id));
    } else if (sectionFilter === "vod") {
      pool = vodChannels;
    } else if (sectionFilter === "all") {
      pool = liveChannels;
    } else {
      pool = liveChannels.filter((c) => c.section === sectionFilter);
    }

    if (!q) return pool;
    return pool.filter(
      (ch) => ch.name.toLowerCase().includes(q) || ch.group.toLowerCase().includes(q),
    );
  }, [sectionFilter, favs, liveChannels, vodChannels, search]);

  const stepChannel = useCallback(
    (delta: number) => {
      if (filteredChannels.length === 0) return;
      const idx = tunedChannel ? filteredChannels.findIndex((c) => c.id === tunedChannel.id) : -1;
      const nextIdx =
        idx < 0 ? 0 : (idx + delta + filteredChannels.length) % filteredChannels.length;
      void requestTune(filteredChannels[nextIdx], true);
    },
    [filteredChannels, tunedChannel, requestTune],
  );

  useEffect(() => {
    if (lockReason) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        stepChannel(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        stepChannel(-1);
      } else if (e.key.toLowerCase() === "m") {
        const v = videoRef.current;
        if (v) v.muted = !v.muted;
      } else if (e.key.toLowerCase() === "f") {
        const v = videoRef.current;
        if (v) {
          if (document.fullscreenElement) void document.exitFullscreen();
          else void v.requestFullscreen().catch(() => undefined);
        }
      } else if (e.key === " ") {
        const v = videoRef.current;
        if (v) {
          e.preventDefault();
          if (v.paused) void v.play().catch(() => undefined);
          else v.pause();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lockReason, stepChannel]);

  const openAdminSetup = useCallback(async () => {
    setSetupOpen(true);
    setCfgError(null);
    try {
      const res = await fetch("/api/admin/iptv", { cache: "no-store" });
      if (res.ok) setSetupStatus((await res.json()) as AdminConfigStatus);
    } catch {
      // ignore
    }
  }, []);

  const saveAdminSetup = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setCfgBusy(true);
      setCfgError(null);
      try {
        const payload =
          setupMode === "xtream"
            ? { mode: "xtream", server: cfgServer, username: cfgUser, password: cfgPass }
            : { mode: "m3u", playlistUrl: cfgM3u };
        const res = await fetch("/api/admin/iptv", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as AdminConfigStatus & { error?: string };
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setSetupStatus(data);
        setCfgPass("");
        setSetupOpen(false);
        setTunedChannel(null);
        await loadCatalog(true);
      } catch (err) {
        setCfgError(err instanceof Error ? err.message : "Failed to save configuration.");
      } finally {
        setCfgBusy(false);
      }
    },
    [setupMode, cfgServer, cfgUser, cfgPass, cfgM3u, loadCatalog],
  );

  const clearAdminSetup = useCallback(async () => {
    setCfgBusy(true);
    try {
      await fetch("/api/admin/iptv", { method: "DELETE" });
      setSetupStatus({ configured: false, source: "none" });
      setTunedChannel(null);
      setSetupOpen(false);
      await loadCatalog(true);
    } finally {
      setCfgBusy(false);
    }
  }, [loadCatalog]);

  const showJoinBanner =
    hub.activeChannel && (!tunedChannel || tunedChannel.id !== hub.activeChannel.id);

  // Access gate (Sign in / T2 verification / 6-word hyphenated passphrase)
  if (lockReason) {
    return (
      <div className="iptv-root">
        <div className="iptv-topbar">
          <div className="iptv-topbar-left">
            <span className="iptv-brand-badge">UNIVISION</span>
            <span className="iptv-status-text">Live TV</span>
          </div>
          {isAdmin ? (
            <button type="button" className="iptv-btn" onClick={() => void openAdminSetup()}>
              Configure
            </button>
          ) : null}
        </div>

        <div className="iptv-connect-wrap">
          {lockReason === "signin_required" ? (
            <div className="iptv-connect-card">
              <div className="iptv-brand">
                <span className="iptv-brand-badge">UNIVISION</span>
                <h2>Sign in required</h2>
              </div>
              <p className="iptv-connect-sub">
                Univision requires a verified Tier 2 account and your personal 6-word passphrase.
              </p>
              <a className="iptv-primary-btn iptv-link-btn" href="/login?next=/iptv">
                Sign In
              </a>
            </div>
          ) : lockReason === "t2_required" ? (
            <div className="iptv-connect-card">
              <div className="iptv-brand">
                <span className="iptv-brand-badge">UNIVISION</span>
                <h2>Tier 2 verification required</h2>
              </div>
              <p className="iptv-connect-sub">
                Upgrade and verify your email on your Account page to receive access to Univision.
              </p>
              <a className="iptv-primary-btn iptv-link-btn" href="/account">
                Go to Account
              </a>
            </div>
          ) : (
            <form className="iptv-connect-card" onSubmit={handleUnlock}>
              <div className="iptv-brand">
                <span className="iptv-brand-badge">UNIVISION</span>
                <h2>Enter Passphrase</h2>
              </div>
              <p className="iptv-connect-sub">
                Enter your unique 6-word hyphenated passphrase from your{" "}
                <a href="/account" style={{ color: "#6d1a2c", fontWeight: 600 }}>
                  Account page
                </a>
                .
              </p>
              <div className="iptv-field">
                <label htmlFor="tv-passphrase">Passphrase</label>
                <input
                  id="tv-passphrase"
                  type="text"
                  placeholder="word-word-word-word-word-word"
                  value={passphraseInput}
                  onChange={(e) => setPassphraseInput(e.target.value)}
                  autoComplete="off"
                />
              </div>
              {unlockError ? <div className="iptv-error-box">{unlockError}</div> : null}
              <button type="submit" className="iptv-primary-btn" disabled={unlockBusy}>
                {unlockBusy ? "Verifying…" : "Unlock Univision"}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="iptv-root">
      <div className="iptv-topbar">
        <div className="iptv-topbar-left">
          <span className="iptv-brand-badge">UNIVISION</span>
          <span className="iptv-status-text">
            {loading
              ? "Loading…"
              : configured
                ? `${liveChannels.length} live${hub.activeChannel ? ` · On Air: ${hub.activeChannel.name}${hub.viewers > 0 ? ` (${hub.viewers})` : ""}` : ""}`
                : "Not configured"}
          </span>
        </div>
        <div className="iptv-topbar-actions">
          {configured ? (
            <button
              type="button"
              className="iptv-btn"
              onClick={() => void loadCatalog(true)}
              disabled={loading}
            >
              Refresh
            </button>
          ) : null}
          {isAdmin ? (
            <button type="button" className="iptv-btn" onClick={() => void openAdminSetup()}>
              Configure
            </button>
          ) : null}
        </div>
      </div>

      {!configured && !loading ? (
        <div className="iptv-connect-wrap">
          <div className="iptv-connect-card">
            <div className="iptv-brand">
              <span className="iptv-brand-badge">UNIVISION</span>
              <h2>Univision</h2>
            </div>
            <p className="iptv-connect-sub">
              {loadError
                ? loadError
                : isAdmin
                  ? "No source configured on the server yet. Click Configure to add credentials once."
                  : "Univision is currently unavailable."}
            </p>
            {isAdmin ? (
              <button
                type="button"
                className="iptv-primary-btn"
                onClick={() => void openAdminSetup()}
              >
                Configure Source
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="iptv-yttv-shell">
          {showJoinBanner && hub.activeChannel ? (
            <div className="iptv-shared-banner">
              <span>
                <span className="iptv-live-dot" style={{ marginRight: 7 }} />
                On air now: <strong>{hub.activeChannel.name}</strong>
                {hub.viewers > 0 ? ` · ${hub.viewers} watching` : ""}
              </span>
              <button
                type="button"
                className="iptv-btn is-accent"
                onClick={() => void requestTune(hub.activeChannel!, false)}
              >
                Join Stream
              </button>
            </div>
          ) : null}

          {tunedChannel ? (
            <section className="iptv-player-section">
              <div className="iptv-video-wrap">
                <video
                  ref={videoRef}
                  className="iptv-video"
                  controls
                  playsInline
                  autoPlay
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onVolumeChange={(e) => setMuted((e.target as HTMLVideoElement).muted)}
                  onError={() =>
                    setPlaybackError("Stream failed to load. Click Retry to reconnect.")
                  }
                />

                {pendingConflict ? (
                  <div className="iptv-overlay-error">
                    <span>
                      <strong>{pendingConflict.current.name}</strong> is on air (
                      {pendingConflict.viewers} watching). Join it or switch everyone to{" "}
                      <strong>{pendingConflict.requested.name}</strong>?
                    </span>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="iptv-btn"
                        onClick={() => void requestTune(pendingConflict.current, false)}
                      >
                        Join Current
                      </button>
                      <button
                        type="button"
                        className="iptv-btn is-accent"
                        onClick={() => void requestTune(pendingConflict.requested, true)}
                      >
                        Switch Channel
                      </button>
                      <button
                        type="button"
                        className="iptv-btn"
                        onClick={() => setPendingConflict(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : playbackError ? (
                  <div className="iptv-overlay-error">
                    <span>{playbackError}</span>
                    <button
                      type="button"
                      className="iptv-btn is-accent"
                      onClick={() => setReloadNonce((n) => n + 1)}
                    >
                      Retry
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="iptv-now-playing">
                <div className="iptv-now-info">
                  <div style={{ minWidth: 0 }}>
                    <div className="iptv-now-title">{tunedChannel.name}</div>
                    <div className="iptv-now-sub">
                      {tunedChannel.kind === "live" ? <span className="iptv-live-dot" /> : null}
                      <span>{tunedChannel.section || tunedChannel.group}</span>
                      <span>· ↑/↓ switch · Space play/pause · M mute · F fullscreen</span>
                    </div>
                  </div>
                </div>

                <div className="iptv-player-controls">
                  <button type="button" className="iptv-btn" onClick={() => stepChannel(-1)}>
                    Prev
                  </button>
                  <button type="button" className="iptv-btn" onClick={() => stepChannel(1)}>
                    Next
                  </button>
                  <button
                    type="button"
                    className="iptv-btn"
                    onClick={() => {
                      const v = videoRef.current;
                      if (!v) return;
                      if (v.paused) void v.play().catch(() => undefined);
                      else v.pause();
                    }}
                  >
                    {playing ? "Pause" : "Play"}
                  </button>
                  <button
                    type="button"
                    className="iptv-btn"
                    onClick={() => {
                      const v = videoRef.current;
                      if (v) v.muted = !v.muted;
                    }}
                  >
                    {muted ? "Unmute" : "Mute"}
                  </button>
                  <button
                    type="button"
                    className="iptv-btn"
                    onClick={() => setReloadNonce((n) => n + 1)}
                  >
                    Reload
                  </button>
                  <button
                    type="button"
                    className="iptv-btn is-accent"
                    onClick={() => {
                      const v = videoRef.current;
                      if (!v) return;
                      if (document.fullscreenElement) void document.exitFullscreen();
                      else void v.requestFullscreen().catch(() => undefined);
                    }}
                  >
                    Fullscreen
                  </button>
                </div>
              </div>
            </section>
          ) : null}

          <div className="iptv-guide-scroll">
            {featuredChannels.length > 0 ? (
              <section className="iptv-featured-section">
                <div className="iptv-section-header">
                  <h3>Live Now — Top Picks &amp; Sports</h3>
                  <span className="iptv-count">{featuredChannels.length} featured</span>
                </div>
                <div className="iptv-featured-row">
                  {featuredChannels.map((ch) => {
                    const isActive = tunedChannel?.id === ch.id;
                    const isOnAir = hub.activeChannel?.id === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        className={`iptv-featured-card${isActive ? " is-active" : ""}`}
                        onClick={() => void requestTune(ch, false)}
                      >
                        <div className="iptv-featured-card-top">
                          <span className="iptv-live-pill">
                            <span className="iptv-live-dot" />
                            {isOnAir ? "ON AIR" : "LIVE"}
                          </span>
                          <span className="iptv-featured-tag">{ch.section || "Live"}</span>
                        </div>
                        <div className="iptv-featured-title">{ch.name}</div>
                        <div className="iptv-featured-group">{ch.group}</div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            <section className="iptv-guide-section">
              <div className="iptv-filter-bar">
                <div className="iptv-chip-row">
                  {SECTION_CHIPS.map((chip) => {
                    if (chip.id === "vod" && vodChannels.length === 0) return null;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        className={`iptv-chip${sectionFilter === chip.id ? " is-active" : ""}`}
                        onClick={() => setSectionFilter(chip.id)}
                      >
                        {chip.label}
                        {chip.id === "favs" ? ` (${favs.length})` : ""}
                      </button>
                    );
                  })}
                </div>
                <input
                  className="iptv-search iptv-guide-search"
                  type="search"
                  placeholder="Search channels…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div className="iptv-section-header">
                <h3>Channel Guide</h3>
                <span className="iptv-count">{filteredChannels.length} shown</span>
              </div>

              <div className="iptv-guide-list" role="list">
                {filteredChannels.map((ch) => {
                  const isFav = favs.includes(ch.id);
                  const isTuned = tunedChannel?.id === ch.id;
                  const isOnAir = hub.activeChannel?.id === ch.id;
                  return (
                    <div
                      key={ch.id}
                      role="listitem"
                      className={`iptv-guide-row${isTuned ? " is-active" : ""}`}
                      onClick={() => void requestTune(ch, false)}
                    >
                      <div className="iptv-guide-main">
                        {isOnAir || isTuned ? (
                          <span className="iptv-live-dot" aria-label="On air" />
                        ) : (
                          <span className="iptv-row-spacer" aria-hidden="true" />
                        )}
                        <span className="iptv-ch-name">{ch.name}</span>
                      </div>
                      <div className="iptv-guide-right">
                        <span className="iptv-guide-tag">{ch.section || ch.group}</span>
                        <button
                          type="button"
                          className={`iptv-fav-btn${isFav ? " is-fav" : ""}`}
                          aria-label={isFav ? "Remove favorite" : "Add favorite"}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFav(ch.id);
                          }}
                        >
                          {isFav ? "★" : "☆"}
                        </button>
                      </div>
                    </div>
                  );
                })}
                {filteredChannels.length === 0 && !loading ? (
                  <div className="iptv-empty-stage">
                    {loadError || "No channels match your filter."}
                  </div>
                ) : null}
              </div>
            </section>
          </div>
        </div>
      )}

      {setupOpen && isAdmin ? (
        <div className="iptv-modal-backdrop" onClick={() => setSetupOpen(false)}>
          <form
            className="iptv-connect-card"
            onSubmit={saveAdminSetup}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="iptv-brand">
              <span className="iptv-brand-badge">ADMIN</span>
              <h2>Server Source</h2>
            </div>
            <p className="iptv-connect-sub">
              Stored privately on the server (`data/iptv-config.json`). Never sent to viewers.
            </p>

            {setupStatus?.configured ? (
              <div className="iptv-note" style={{ marginBottom: 12, marginTop: 0 }}>
                Current: {setupStatus.mode?.toUpperCase()} · {setupStatus.serverHost}
                {setupStatus.usernameMasked ? ` (${setupStatus.usernameMasked})` : ""} ·{" "}
                source: {setupStatus.source}
              </div>
            ) : null}

            <div className="iptv-tabs" role="tablist">
              <button
                type="button"
                className={`iptv-tab${setupMode === "xtream" ? " is-active" : ""}`}
                onClick={() => setSetupMode("xtream")}
              >
                Xtream Codes
              </button>
              <button
                type="button"
                className={`iptv-tab${setupMode === "m3u" ? " is-active" : ""}`}
                onClick={() => setSetupMode("m3u")}
              >
                M3U URL
              </button>
            </div>

            {setupMode === "xtream" ? (
              <>
                <div className="iptv-field">
                  <label htmlFor="cfg-server">Server URL</label>
                  <input
                    id="cfg-server"
                    type="text"
                    placeholder="http://provider.example.com:8080"
                    value={cfgServer}
                    onChange={(e) => setCfgServer(e.target.value)}
                  />
                </div>
                <div className="iptv-field">
                  <label htmlFor="cfg-user">Username</label>
                  <input
                    id="cfg-user"
                    type="text"
                    value={cfgUser}
                    onChange={(e) => setCfgUser(e.target.value)}
                  />
                </div>
                <div className="iptv-field">
                  <label htmlFor="cfg-pass">Password</label>
                  <input
                    id="cfg-pass"
                    type="password"
                    value={cfgPass}
                    onChange={(e) => setCfgPass(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <div className="iptv-field">
                <label htmlFor="cfg-m3u">Playlist URL</label>
                <input
                  id="cfg-m3u"
                  type="text"
                  placeholder="https://example.com/playlist.m3u"
                  value={cfgM3u}
                  onChange={(e) => setCfgM3u(e.target.value)}
                />
              </div>
            )}

            {cfgError ? <div className="iptv-error-box">{cfgError}</div> : null}

            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="iptv-primary-btn" disabled={cfgBusy}>
                {cfgBusy ? "Saving…" : "Save"}
              </button>
              {setupStatus?.source === "disk" ? (
                <button
                  type="button"
                  className="iptv-btn"
                  onClick={() => void clearAdminSetup()}
                  disabled={cfgBusy}
                >
                  Clear
                </button>
              ) : null}
              <button type="button" className="iptv-btn" onClick={() => setSetupOpen(false)}>
                Close
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
