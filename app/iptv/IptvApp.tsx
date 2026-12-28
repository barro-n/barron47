"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Hls from "hls.js";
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

type LockReason = "signin_required" | "t2_required" | "passphrase_required";

export default function IptvApp() {
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [pinnedChannel, setPinnedChannel] = useState<PublicIptvChannel | null>(null);
  const [viewers, setViewers] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lockReason, setLockReason] = useState<LockReason | null>(null);
  const [passphraseInput, setPassphraseInput] = useState("");
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<"idle" | "connecting" | "playing" | "error">("idle");
  const [streamError, setStreamError] = useState<string | null>(null);

  const clientIdRef = useRef<string>("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const tunedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!clientIdRef.current) {
      const rand =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `v-${Math.random().toString(36).slice(2, 12)}`;
      clientIdRef.current = rand;
    }
  }, []);

  const destroyPlayer = useCallback(() => {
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
  }, []);

  const tunePinned = useCallback(
    async (channel: PublicIptvChannel) => {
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
        const manifestUrl = `/api/iptv/hub/manifest.m3u8?channel=${encodeURIComponent(channel.id)}&client=${encodeURIComponent(clientIdRef.current)}`;

        if (Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            maxBufferLength: 20,
          });
          hlsRef.current = hls;
          hls.on(Hls.Events.ERROR, (_evt, errData) => {
            if (errData.fatal) {
              setStreamStatus("error");
              setStreamError(errData.details || "Playback interrupted.");
            }
          });
          hls.loadSource(manifestUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            setStreamStatus("playing");
            void video.play().catch(() => undefined);
          });
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = manifestUrl;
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
    [],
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

  const handleUnlock = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setUnlockBusy(true);
      setUnlockError(null);
      try {
        const res = await fetch("/api/iptv/unlock", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ passphrase: passphraseInput }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setUnlockError(data.error || "Invalid passphrase.");
          return;
        }
        setPassphraseInput("");
        setLockReason(null);
        setLoading(true);
        await loadState();
      } catch {
        setUnlockError("Network error while verifying passphrase.");
      } finally {
        setUnlockBusy(false);
      }
    },
    [passphraseInput, loadState],
  );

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
                Univision requires a verified Tier 2 account and a personal 6-word passphrase from the admin.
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
                Ask{" "}
                <Link
                  href="/u/barron"
                  style={{ color: "#6d1a2c", fontWeight: 600, textDecoration: "underline" }}
                >
                  Barron
                </Link>{" "}
                for your unique passphrase.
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
              : !configured
                ? "Not configured"
                : pinnedChannel
                  ? `${pinnedChannel.name}${viewers > 0 ? ` · ${viewers} watching` : ""}`
                  : "Off Air"}
          </span>
        </div>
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
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            background: "#000000",
            position: "relative",
            minHeight: 0,
          }}
        >
          <video
            ref={videoRef}
            controls
            playsInline
            autoPlay
            style={{ width: "100%", height: "100%", objectFit: "contain", background: "#000000" }}
          />
          {streamStatus === "error" && streamError ? (
            <div
              style={{
                position: "absolute",
                bottom: "56px",
                left: "50%",
                transform: "translateX(-50%)",
                background: "rgba(0, 0, 0, 0.85)",
                border: "1px solid #6d1a2c",
                color: "#f4f4f6",
                padding: "8px 14px",
                borderRadius: "4px",
                fontSize: "13px",
                display: "flex",
                alignItems: "center",
                gap: "10px",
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
        </div>
      )}
    </div>
  );
}
