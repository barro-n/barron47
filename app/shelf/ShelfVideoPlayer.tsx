"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { formatTimestamp } from "./catalog";
import "./shelf-player.css";

export type ShelfSubtitleTrack = {
  src: string;
  label: string;
  language: string;
  kind: "subtitles" | "captions";
};

type ShelfVideoPlayerProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  src: string;
  title: string;
  subtitles?: readonly ShelfSubtitleTrack[];
  onLoadedMetadata?: (event: React.SyntheticEvent<HTMLVideoElement>) => void;
  onTimeUpdate?: (event: React.SyntheticEvent<HTMLVideoElement>) => void;
  onPause?: (event: React.SyntheticEvent<HTMLVideoElement>) => void;
  onSeeked?: (event: React.SyntheticEvent<HTMLVideoElement>) => void;
  onEnded?: (event: React.SyntheticEvent<HTMLVideoElement>) => void;
  onError?: (event: React.SyntheticEvent<HTMLVideoElement>) => void;
};

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export default function ShelfVideoPlayer({
  videoRef,
  src,
  title,
  subtitles,
  onLoadedMetadata,
  onTimeUpdate,
  onPause,
  onSeeked,
  onEnded,
  onError,
}: ShelfVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const scrubbingRef = useRef(false);

  const [playing, setPlaying] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState(0);
  const [activeTrackIdx, setActiveTrackIdx] = useState<number>(-1);
  const [showCcMenu, setShowCcMenu] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);

  const hasSubtitles = Boolean(subtitles && subtitles.length > 0);

  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (!playing || showCcMenu || showSpeedMenu) {
      setControlsVisible(true);
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 2600);
  }, [playing, showCcMenu, showSpeedMenu]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  useEffect(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (playing && !showCcMenu && !showSpeedMenu) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 2600);
    }
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, [playing, showCcMenu, showSpeedMenu]);

  useEffect(() => {
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener("fullscreenchange", syncFs);
    document.addEventListener("webkitfullscreenchange", syncFs);
    return () => {
      document.removeEventListener("fullscreenchange", syncFs);
      document.removeEventListener("webkitfullscreenchange", syncFs);
    };
  }, []);

  const syncTextTracks = useCallback(
    (idx: number) => {
      const video = videoRef.current;
      if (!video) return;
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = i === idx ? "showing" : "hidden";
      }
      setActiveTrackIdx(idx);
    },
    [videoRef],
  );

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
    revealControls();
  }, [videoRef, revealControls]);

  const seekBy = useCallback(
    (deltaSec: number) => {
      const video = videoRef.current;
      if (!video) return;
      const max = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
      video.currentTime = Math.max(0, Math.min(max, video.currentTime + deltaSec));
      revealControls();
    },
    [videoRef, revealControls],
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    revealControls();
  }, [videoRef, revealControls]);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const activeEl = doc.fullscreenElement || doc.webkitFullscreenElement;
    try {
      if (activeEl) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else {
        const el = containerRef.current as (HTMLDivElement & {
          webkitRequestFullscreen?: () => Promise<void> | void;
        }) | null;
        if (el?.requestFullscreen) await el.requestFullscreen();
        else if (el?.webkitRequestFullscreen) await el.webkitRequestFullscreen();
      }
    } catch {
      // ignore unsupported fullscreen requests
    }
    revealControls();
  }, [revealControls]);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if ("requestPictureInPicture" in video) {
        await video.requestPictureInPicture();
      }
    } catch {
      // ignore unsupported PiP requests
    }
  }, [videoRef]);

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const bar = progressRef.current;
      const video = videoRef.current;
      if (!bar || !video || !Number.isFinite(video.duration) || video.duration <= 0) return;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const target = ratio * video.duration;
      video.currentTime = target;
      setCurrentTime(target);
    },
    [videoRef],
  );

  const handleProgressHover = (e: React.PointerEvent<HTMLDivElement>) => {
    const bar = progressRef.current;
    if (!bar || duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverPct(ratio * 100);
    setHoverTime(ratio * duration);
    if (scrubbingRef.current) seekFromClientX(e.clientX);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      className={`svp-root${controlsVisible || !playing ? " show-controls" : ""}`}
      onPointerMove={revealControls}
      onPointerLeave={() => {
        if (playing && !showCcMenu && !showSpeedMenu) setControlsVisible(false);
      }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest(".svp-controls, .svp-menu")) return;
        setShowCcMenu(false);
        setShowSpeedMenu(false);
        togglePlay();
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest(".svp-controls, .svp-menu")) return;
        void toggleFullscreen();
      }}
    >
      <video
        ref={videoRef}
        className="svp-video"
        src={src}
        autoPlay
        playsInline
        preload="metadata"
        aria-label={title}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration)) setDuration(v.duration);
          setVolume(v.volume);
          setMuted(v.muted);
          onLoadedMetadata?.(e);
        }}
        onDurationChange={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
        onPlay={() => setPlaying(true)}
        onPause={(e) => {
          setPlaying(false);
          onPause?.(e);
        }}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onCanPlay={() => setBuffering(false)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurrentTime(v.currentTime);
          if (v.buffered.length > 0) {
            setBufferedEnd(v.buffered.end(v.buffered.length - 1));
          }
          onTimeUpdate?.(e);
        }}
        onSeeked={onSeeked}
        onEnded={(e) => {
          setPlaying(false);
          setControlsVisible(true);
          onEnded?.(e);
        }}
        onError={onError}
      >
        {subtitles?.map((track) => (
          <track
            key={track.src}
            src={track.src}
            label={track.label}
            srcLang={track.language}
            kind={track.kind}
          />
        ))}
      </video>

      {buffering && <div className="svp-spinner" aria-label="Buffering" />}

      {!playing && !buffering && (
        <div className="svp-center-play" aria-hidden="true">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5v14l11-7z" />
          </svg>
        </div>
      )}

      <div className="svp-controls" onClick={(e) => e.stopPropagation()}>
        <div
          ref={progressRef}
          className="svp-progress"
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onPointerDown={(e) => {
            scrubbingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            seekFromClientX(e.clientX);
          }}
          onPointerMove={handleProgressHover}
          onPointerUp={() => {
            scrubbingRef.current = false;
          }}
          onPointerCancel={() => {
            scrubbingRef.current = false;
          }}
          onPointerLeave={() => setHoverTime(null)}
        >
          {hoverTime !== null && (
            <div className="svp-hover-tip" style={{ left: `${hoverPct}%` }}>
              {formatTimestamp(hoverTime)}
            </div>
          )}
          <div className="svp-bar-bg">
            <div className="svp-bar-buffer" style={{ width: `${bufferPct}%` }} />
            <div className="svp-bar-played" style={{ width: `${progressPct}%` }}>
              <span className="svp-thumb" />
            </div>
          </div>
        </div>

        <div className="svp-bar-row">
          <div className="svp-group">
            <button type="button" className="svp-btn" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>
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
            <button type="button" className="svp-btn svp-btn-text" onClick={() => seekBy(-10)} title="Back 10s">
              -10s
            </button>
            <button type="button" className="svp-btn svp-btn-text" onClick={() => seekBy(10)} title="Forward 10s">
              +10s
            </button>

            <div className="svp-volume">
              <button type="button" className="svp-btn" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}>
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

            <span className="svp-time">
              {formatTimestamp(currentTime)} <span>/ {formatTimestamp(duration)}</span>
            </span>
          </div>

          <div className="svp-group">
            <div className="svp-menu-wrap">
              <button
                type="button"
                className="svp-btn svp-btn-text"
                onClick={() => {
                  setShowSpeedMenu((v) => !v);
                  setShowCcMenu(false);
                }}
              >
                {speed}×
              </button>
              {showSpeedMenu && (
                <div className="svp-menu" role="menu">
                  {SPEED_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={opt === speed ? "active" : undefined}
                      onClick={() => {
                        const video = videoRef.current;
                        if (video) video.playbackRate = opt;
                        setSpeed(opt);
                        setShowSpeedMenu(false);
                      }}
                    >
                      {opt}×
                    </button>
                  ))}
                </div>
              )}
            </div>

            {hasSubtitles && (
              <div className="svp-menu-wrap">
                <button
                  type="button"
                  className={`svp-btn svp-btn-text${activeTrackIdx >= 0 ? " active" : ""}`}
                  onClick={() => {
                    setShowCcMenu((v) => !v);
                    setShowSpeedMenu(false);
                  }}
                >
                  CC
                </button>
                {showCcMenu && (
                  <div className="svp-menu" role="menu">
                    <button
                      type="button"
                      className={activeTrackIdx === -1 ? "active" : undefined}
                      onClick={() => {
                        syncTextTracks(-1);
                        setShowCcMenu(false);
                      }}
                    >
                      Off
                    </button>
                    {subtitles?.map((track, i) => (
                      <button
                        key={track.src}
                        type="button"
                        className={activeTrackIdx === i ? "active" : undefined}
                        onClick={() => {
                          syncTextTracks(i);
                          setShowCcMenu(false);
                        }}
                      >
                        {track.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              className="svp-btn svp-btn-text"
              onClick={() => void togglePip()}
              title="Picture in Picture"
              aria-label="Picture in Picture"
            >
              PiP
            </button>

            <button
              type="button"
              className="svp-btn"
              onClick={() => void toggleFullscreen()}
              title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
              aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            >
              {isFullscreen ? (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M8 3v3a2 2 0 01-2 2H3M21 8h-3a2 2 0 01-2-2V3M3 16h3a2 2 0 012 2v3M16 21v-3a2 2 0 012-2h3" />
                </svg>
              ) : (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M8 3H5a2 2 0 00-2 2v3M21 8V5a2 2 0 00-2-2h-3M3 16v3a2 2 0 002 2h3M16 21h3a2 2 0 002-2v-3" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
