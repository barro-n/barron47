"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import "../shelf/shelf-player.css";
import "./iptv.css";

type PublicIptvChannel = {
  id: string;
  name: string;
  group: string;
  kind: "live" | "vod";
  section?: string;
  featured?: boolean;
};

type HubState = {
  configured: boolean;
  activeChannel: PublicIptvChannel | null;
  pinnedChannel: PublicIptvChannel | null;
  viewers: number;
  isAdmin?: boolean;
};

type AdminQuickPick = {
  key: string;
  label: string;
  channelId: string | null;
  name: string | null;
  logo: string | null;
};

type LockReason = "signin_required" | "t2_required";

const SPLASH_MIN_MS = 3000;
const SPLASH_FADE_MS = 650;

const SPARKLES = [
  { top: "18%", left: "14%", size: 9, delay: "0.2s", duration: "2.9s" },
  { top: "24%", left: "82%", size: 11, delay: "0.7s", duration: "3.1s" },
  { top: "36%", left: "26%", size: 7, delay: "1.1s", duration: "2.6s" },
  { top: "64%", left: "18%", size: 10, delay: "0.4s", duration: "3.3s" },
  { top: "70%", left: "78%", size: 12, delay: "0.9s", duration: "2.7s" },
  { top: "58%", left: "62%", size: 8, delay: "1.4s", duration: "3.0s" },
  { top: "78%", left: "42%", size: 9, delay: "0.1s", duration: "2.8s" },
  { top: "30%", left: "68%", size: 7, delay: "1.6s", duration: "3.2s" },
];

function UnivisionSplash({ fading }: { fading: boolean }) {
  return (
    <div className={`iptv-splash${fading ? " is-fading" : ""}`} aria-hidden={fading}>
      <div className="iptv-splash-bg" />
      <div className="iptv-splash-aurora" />
      <div className="iptv-splash-vignette" />
      <div className="iptv-splash-sparkles">
        {SPARKLES.map((s, idx) => (
          <span
            key={idx}
            className="iptv-sparkle"
            style={{
              top: s.top,
              left: s.left,
              width: `${s.size}px`,
              height: `${s.size}px`,
              animationDelay: s.delay,
              animationDuration: s.duration,
            }}
          />
        ))}
      </div>
      <div className="iptv-splash-logo-wrap">
        <div className="iptv-splash-logo-glow">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/univision/univisiontext.png"
            alt="Univision"
            className="iptv-splash-logo"
          />
          <div className="iptv-splash-sheen" />
        </div>
      </div>
      <div className="iptv-splash-bar">
        <div className="iptv-splash-bar-fill" />
      </div>
    </div>
  );
}

export default function IptvApp() {
  const [loading, setLoading] = useState(true);
  const [minSplashDone, setMinSplashDone] = useState(false);
  const [splashMounted, setSplashMounted] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [quickPicks, setQuickPicks] = useState<AdminQuickPick[]>([]);
  const [brokenLogos, setBrokenLogos] = useState<Record<string, boolean>>({});
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [configured, setConfigured] = useState(true);
  const [pinnedChannel, setPinnedChannel] = useState<PublicIptvChannel | null>(null);
  const [viewers, setViewers] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lockReason, setLockReason] = useState<LockReason | null>(null);
  const [streamStatus, setStreamStatus] = useState<"idle" | "connecting" | "playing" | "error">("idle");
  const [streamError, setStreamError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);

  const clientIdRef = useRef<string>("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const tunedIdRef = useRef<string | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const userPausedRef = useRef<boolean>(false);
  const stallTimerRef = useRef<number | null>(null);
  const autoRetryCountRef = useRef<number>(0);

  useEffect(() => {
    if (!clientIdRef.current) {
      const rand =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `v-${Math.random().toString(36).slice(2, 12)}`;
      clientIdRef.current = rand;
    }
  }, []);

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  const destroyPlayer = useCallback(() => {
    clearStallTimer();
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
    tunedIdRef.current = null;
  }, [clearStallTimer]);

  const tunePinned = useCallback(
    async (channel: PublicIptvChannel, isAutoRetry = false) => {
      clearStallTimer();
      if (!isAutoRetry) {
        userPausedRef.current = false;
        autoRetryCountRef.current = 0;
      }
      setStreamStatus("connecting");
      setStreamError(null);
      try {
        const res = await fetch("/api/iptv/tune", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId: clientIdRef.current }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          hub?: HubState;
        };
        if (!res.ok) {
          setStreamStatus("error");
          setStreamError(data.error || "Unable to connect to stream.");
          return;
        }
        if (data.hub) setViewers(data.hub.viewers);

        const video = videoRef.current;
        if (!video) return;

        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }

        tunedIdRef.current = channel.id;
        const manifestUrl = `/api/iptv/hub/manifest.m3u8?channel=${encodeURIComponent(channel.id)}&client=${encodeURIComponent(clientIdRef.current)}&_=${Date.now()}`;

        const preferNativeHls =
          typeof navigator !== "undefined" &&
          /iPad|iPhone|iPod/.test(navigator.userAgent) &&
          Boolean(video.canPlayType("application/vnd.apple.mpegurl"));

        if (!preferNativeHls && Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: false,
            lowLatencyMode: false,
            maxBufferLength: 30,
            maxMaxBufferLength: 60,
            backBufferLength: 20,
            liveSyncDurationCount: 3,
          });
          let networkRetries = 0;
          let mediaRetries = 0;
          hlsRef.current = hls;
          hls.on(Hls.Events.ERROR, (_evt, errData) => {
            if (!errData.fatal) return;
            if (errData.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 3) {
              networkRetries += 1;
              setBuffering(true);
              hls.startLoad();
              return;
            }
            if (errData.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
              mediaRetries += 1;
              hls.recoverMediaError();
              return;
            }
            setStreamStatus("error");
            setStreamError(errData.details || "Playback interrupted.");
          });
          hls.on(Hls.Events.FRAG_LOADED, () => {
            networkRetries = 0;
            autoRetryCountRef.current = 0;
          });
          hls.loadSource(manifestUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            setStreamStatus("playing");
            void video.play().catch(() => undefined);
          });
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = manifestUrl;
          video.load();
          setStreamStatus("playing");
          void video.play().catch(() => undefined);
        } else {
          setStreamStatus("error");
          setStreamError("HLS playback is not supported in this browser.");
        }
      } catch {
        setStreamStatus("error");
        setStreamError("Network error while connecting to stream.");
      }
    },
    [clearStallTimer],
  );

  const loadState = useCallback(async () => {
    try {
      const res = await fetch("/api/iptv/state", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as HubState & {
        locked?: boolean;
        reason?: LockReason;
        error?: string;
      };
      if (data.locked && data.reason) {
        setLockReason(data.reason);
        setIsAdmin(Boolean(data.isAdmin));
        setLoading(false);
        return;
      }
      if (!res.ok) {
        setError(data.error || "Unable to load Univision.");
        setLoading(false);
        return;
      }
      setLockReason(null);
      setError(null);
      setIsAdmin(Boolean(data.isAdmin));
      setConfigured(Boolean(data.configured));
      setViewers(data.viewers ?? 0);
      const nextPinned = data.pinnedChannel ?? null;
      setPinnedChannel(nextPinned);
      setLoading(false);

      if (!nextPinned) {
        destroyPlayer();
        setStreamStatus("idle");
        return;
      }
      if (tunedIdRef.current !== nextPinned.id) {
        void tunePinned(nextPinned);
      }
    } catch {
      setError("Network error while loading Univision.");
      setLoading(false);
    }
  }, [destroyPlayer, tunePinned]);

  useEffect(() => {
    const initTimer = window.setTimeout(() => {
      void loadState();
    }, 0);
    const timer = window.setInterval(() => {
      if (!lockReason) void loadState();
    }, 10_000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(timer);
    };
  }, [loadState, lockReason]);

  useEffect(() => {
    return () => {
      destroyPlayer();
      const id = clientIdRef.current;
      if (id) {
        void fetch("/api/iptv/leave", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId: id }),
          keepalive: true,
        }).catch(() => undefined);
      }
    };
  }, [destroyPlayer]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setMinSplashDone(true);
    }, SPLASH_MIN_MS);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!isAdmin || lockReason) return;
    let cancelled = false;
    void fetch("/api/iptv/quick-picks", { credentials: "same-origin", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        if (cancelled || !raw) return;
        const data = raw as { picks?: AdminQuickPick[] };
        if (Array.isArray(data.picks)) setQuickPicks(data.picks);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAdmin, lockReason]);

  const handleAdminSwitch = useCallback(
    async (pick: AdminQuickPick) => {
      if (!pick.channelId) return;
      setSwitchingId(pick.channelId);
      try {
        const res = await fetch("/api/iptv/switch", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channelId: pick.channelId, clientId: clientIdRef.current }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          pinnedChannel?: PublicIptvChannel | null;
          hub?: HubState;
        };
        if (res.ok && data.pinnedChannel) {
          setPinnedChannel(data.pinnedChannel);
          if (data.hub) setViewers(data.hub.viewers);
          void tunePinned(data.pinnedChannel);
        }
      } finally {
        setSwitchingId(null);
      }
    },
    [tunePinned],
  );

  const scheduleHideControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (playing) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 2600);
    }
  }, [playing]);

  useEffect(() => {
    const onFsChange = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible" && pinnedChannel) {
        const video = videoRef.current;
        if (video && (video.error || video.readyState === 0)) {
          void tunePinned(pinnedChannel);
        }
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("visibilitychange", onVisibility);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, [pinnedChannel, tunePinned]);

  const scheduleStallRecovery = useCallback(() => {
    if (userPausedRef.current || !pinnedChannel) return;
    if (stallTimerRef.current !== null) return;
    stallTimerRef.current = window.setTimeout(() => {
      stallTimerRef.current = null;
      if (userPausedRef.current || !pinnedChannel) return;
      if (autoRetryCountRef.current < 3) {
        autoRetryCountRef.current += 1;
        void tunePinned(pinnedChannel, true);
      } else {
        setStreamStatus("error");
        setStreamError("Stream stalled. Tap Retry to reconnect.");
      }
    }, 8000);
  }, [pinnedChannel, tunePinned]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      userPausedRef.current = false;
      void video.play().catch(() => undefined);
    } else {
      userPausedRef.current = true;
      clearStallTimer();
      video.pause();
    }
  }, [clearStallTimer]);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void el.requestFullscreen?.().catch(() => undefined);
    }
  }, []);

  const splashFading = minSplashDone && !loading;

  useEffect(() => {
    if (!splashFading) return;
    const t = window.setTimeout(() => {
      setSplashMounted(false);
    }, SPLASH_FADE_MS);
    return () => window.clearTimeout(t);
  }, [splashFading]);

  // Access gate (Sign in / T2 verification)
  if (lockReason) {
    return (
      <div className="iptv-root">
        {splashMounted ? <UnivisionSplash fading={splashFading} /> : null}
        <div className="iptv-topbar">
          <div className="iptv-topbar-left">
            <span className="iptv-brand-badge">UNIVISION</span>
            <span className="iptv-status-text">Live TV</span>
          </div>
          {isAdmin ? (
            <Link className="iptv-btn" href="/admin">
              Admin
            </Link>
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
                Univision requires a verified Tier 2 account.
              </p>
              <a className="iptv-primary-btn iptv-link-btn" href="/login?next=/iptv">
                Sign In
              </a>
            </div>
          ) : (
            <div className="iptv-connect-card">
              <div className="iptv-brand">
                <span className="iptv-brand-badge">UNIVISION</span>
                <h2>Tier 2 verification required</h2>
              </div>
              <p className="iptv-connect-sub">
                Upgrade and verify your email on your Account page to access Univision.
              </p>
              <a className="iptv-primary-btn iptv-link-btn" href="/account">
                Go to Account
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="iptv-root">
      {splashMounted ? <UnivisionSplash fading={splashFading} /> : null}
      <div className="iptv-topbar">
        <div className="iptv-topbar-left">
          <span className="iptv-brand-badge">UNIVISION</span>
          <span className="iptv-status-text">
            {loading
              ? "Loading…"
              : !configured
                ? "Not configured"
                : pinnedChannel
                  ? `${pinnedChannel.name}${viewers > 0 ? ` · ${viewers} watching` : ""}`
                  : "Off Air"}
          </span>
        </div>
        {isAdmin && quickPicks.length > 0 ? (
          <div className="iptv-quick-bar" aria-label="Quick switch channels">
            {quickPicks.map((pick) => {
              const isActive = Boolean(pick.channelId && pinnedChannel?.id === pick.channelId);
              const showImg = Boolean(pick.logo && !brokenLogos[pick.key]);
              return (
                <button
                  key={pick.key}
                  type="button"
                  className={`iptv-quick-btn${isActive ? " is-active" : ""}`}
                  title={pick.name ? `${pick.label} — ${pick.name}` : `${pick.label} (not found)`}
                  aria-label={pick.label}
                  disabled={!pick.channelId || switchingId !== null}
                  onClick={() => void handleAdminSwitch(pick)}
                >
                  {showImg ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={pick.logo ?? ""}
                      alt={pick.label}
                      className="iptv-quick-logo"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenLogos((prev) => ({ ...prev, [pick.key]: true }))
                      }
                    />
                  ) : (
                    <span className="iptv-quick-label">{pick.label}</span>
                  )}
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="iptv-topbar-actions">
          {pinnedChannel ? (
            <button
              type="button"
              className="iptv-btn"
              onClick={() => void tunePinned(pinnedChannel)}
            >
              Reload
            </button>
          ) : null}
          {isAdmin ? (
            <Link className="iptv-btn" href="/admin">
              Admin
            </Link>
          ) : null}
        </div>
      </div>

      {!configured || !pinnedChannel ? (
        <div className="iptv-connect-wrap">
          <div className="iptv-connect-card">
            <div className="iptv-brand">
              <span className="iptv-brand-badge">UNIVISION</span>
              <h2>{!configured ? "Not configured" : "Off Air"}</h2>
            </div>
            <p className="iptv-connect-sub">
              {error
                ? error
                : !configured
                  ? isAdmin
                    ? "Configure an IPTV source and pick a channel in Admin → Univision."
                    : "Univision is currently unavailable."
                  : isAdmin
                    ? "No channel is selected yet. Choose one in Admin → Univision."
                    : "No channel is currently on air. Check back soon."}
            </p>
            {isAdmin ? (
              <Link className="iptv-primary-btn iptv-link-btn" href="/admin">
                Open Admin
              </Link>
            ) : null}
          </div>
        </div>
      ) : (
        <div
          ref={containerRef}
          className={`svp-root${controlsVisible || !playing ? " show-controls" : ""}`}
          style={{ flex: 1, minHeight: 0 }}
          onMouseMove={scheduleHideControls}
          onMouseLeave={() => {
            if (playing) setControlsVisible(false);
          }}
          onClick={() => {
            const isTouch =
              typeof window !== "undefined" &&
              window.matchMedia?.("(pointer: coarse)").matches;
            if (isTouch && !controlsVisible && playing) {
              scheduleHideControls();
              return;
            }
            scheduleHideControls();
            togglePlay();
          }}
          onDoubleClick={toggleFullscreen}
        >
          <video
            ref={videoRef}
            className="svp-video"
            playsInline
            autoPlay
            onPlay={() => {
              setPlaying(true);
              clearStallTimer();
            }}
            onPause={() => {
              setPlaying(false);
              setControlsVisible(true);
            }}
            onWaiting={() => {
              setBuffering(true);
              scheduleStallRecovery();
            }}
            onPlaying={() => {
              setBuffering(false);
              setPlaying(true);
              autoRetryCountRef.current = 0;
              clearStallTimer();
            }}
            onCanPlay={() => {
              setBuffering(false);
              clearStallTimer();
            }}
            onStalled={() => {
              setBuffering(true);
              scheduleStallRecovery();
            }}
            onEnded={() => {
              if (!userPausedRef.current && pinnedChannel) {
                scheduleStallRecovery();
              }
            }}
            onError={() => {
              if (!userPausedRef.current && pinnedChannel) {
                scheduleStallRecovery();
              }
            }}
          />

          {(buffering || streamStatus === "connecting") && streamStatus !== "error" ? (
            <div className="svp-spinner" aria-label="Buffering" />
          ) : null}

          {!playing && !buffering && streamStatus !== "connecting" && streamStatus !== "error" ? (
            <div className="svp-center-play" aria-hidden="true">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
            </div>
          ) : null}

          {streamStatus === "error" && streamError ? (
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                position: "absolute",
                bottom: "64px",
                left: "50%",
                transform: "translateX(-50%)",
                background: "rgba(0, 0, 0, 0.88)",
                border: "1px solid #6d1a2c",
                color: "#f4f4f6",
                padding: "8px 14px",
                borderRadius: "4px",
                fontSize: "13px",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                zIndex: 5,
              }}
            >
              <span>{streamError}</span>
              <button
                type="button"
                className="iptv-btn"
                onClick={() => void tunePinned(pinnedChannel)}
              >
                Retry
              </button>
            </div>
          ) : null}

          <div className="svp-controls" onClick={(e) => e.stopPropagation()}>
            <div className="svp-bar-row">
              <div className="svp-group">
                <button
                  type="button"
                  className="svp-btn"
                  onClick={togglePlay}
                  aria-label={playing ? "Pause" : "Play"}
                >
                  {playing ? (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="6" y="5" width="4" height="14" rx="1" />
                      <rect x="14" y="5" width="4" height="14" rx="1" />
                    </svg>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  )}
                </button>

                <div className="svp-volume">
                  <button
                    type="button"
                    className="svp-btn"
                    onClick={toggleMute}
                    aria-label={muted ? "Unmute" : "Mute"}
                  >
                    {muted || volume <= 0.01 ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M11 5L6 9H2v6h4l5 4V5z" />
                        <path d="M23 9l-6 6M17 9l6 6" />
                      </svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M11 5L6 9H2v6h4l5 4V5z" />
                        <path d="M15.5 8.5a5 5 0 010 7M19 5a9 9 0 010 14" />
                      </svg>
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={muted ? 0 : volume}
                    aria-label="Volume"
                    className="svp-vol-slider"
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      const video = videoRef.current;
                      if (!video) return;
                      video.volume = val;
                      video.muted = val <= 0.001;
                      setVolume(val);
                      setMuted(video.muted);
                    }}
                  />
                </div>

                <span className="iptv-live-badge" aria-label="Live broadcast">
                  <span className="iptv-live-dot" aria-hidden="true" />
                  LIVE
                </span>
              </div>

              <div className="svp-group">
                <button
                  type="button"
                  className="svp-btn svp-btn-text"
                  title="Resync to live"
                  onClick={() => void tunePinned(pinnedChannel)}
                >
                  Reload
                </button>
                <button
                  type="button"
                  className="svp-btn"
                  onClick={toggleFullscreen}
                  aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                >
                  {fullscreen ? (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6" />
                    </svg>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
