"use client";

/* eslint-disable @next/next/no-img-element -- Shelf posters are self-hosted local SVG assets. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatFileSize,
  formatRuntime,
  formatTimestamp,
  mediaStreamUrl,
  progressPercent,
  SHELF_CATALOG,
  SHELF_GENRES,
  type ServerFileRecord,
  type ShelfGenre,
  type ShelfMovie,
  type WatchProgress,
} from "./catalog";
import {
  loadLocalContentIndex,
  sanitizeContentIndex,
  type ContentItem,
} from "@/app/lib/content-index";
import { buildDeepLinkUrl } from "@/app/deep-link";
import "./shelf.css";

export type ShelfDeepLink = {
  movie?: string;
  play?: boolean;
  t?: number;
  key: number;
};

export type ShelfRouteState = {
  movieId?: string;
  playing?: boolean;
  currentTime?: number;
};

const SHELF_STORAGE_KEY = "barron47-shelf-v1";

type FilterMode = "All" | "On Server" | "My List" | ShelfGenre;

type PersistedShelf = {
  watchlist: string[];
  progress: Record<string, WatchProgress>;
};

function parsePersistedShelf(raw: string | null): PersistedShelf {
  if (!raw) return { watchlist: [], progress: {} };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const watchlist = Array.isArray(parsed.watchlist)
      ? parsed.watchlist.filter((id): id is string => typeof id === "string")
      : [];
    const progress: Record<string, WatchProgress> = {};
    if (parsed.progress && typeof parsed.progress === "object") {
      for (const [id, entry] of Object.entries(parsed.progress as Record<string, unknown>)) {
        if (!entry || typeof entry !== "object") continue;
        const rec = entry as Record<string, unknown>;
        if (
          typeof rec.currentTime === "number" &&
          Number.isFinite(rec.currentTime) &&
          typeof rec.duration === "number" &&
          Number.isFinite(rec.duration)
        ) {
          progress[id] = {
            currentTime: Math.max(0, rec.currentTime),
            duration: Math.max(0, rec.duration),
            updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : 0,
          };
        }
      }
    }
    return { watchlist, progress };
  } catch {
    return { watchlist: [], progress: {} };
  }
}

export default function ShelfApp({
  initialLink,
  onRouteChange,
}: {
  initialLink?: ShelfDeepLink | null;
  onRouteChange?: (route: ShelfRouteState) => void;
} = {}) {
  const [filter, setFilter] = useState<FilterMode>("All");
  const [query, setQuery] = useState("");
  const [selectedMovie, setSelectedMovie] = useState<ShelfMovie | null>(null);
  const [playingMovie, setPlayingMovie] = useState<ShelfMovie | null>(null);
  const [serverFiles, setServerFiles] = useState<Record<string, ServerFileRecord>>({
    "surveillancecameraman.mp4": {
      filename: "surveillancecameraman.mp4",
      sizeBytes: 271_772_387,
      mime: "video/mp4",
    },
  });
  const [serverFilesLoaded, setServerFilesLoaded] = useState(false);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, WatchProgress>>({});
  const [indexedMovies, setIndexedMovies] = useState<ContentItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const lastSavedSecRef = useRef<number>(0);
  const pendingLinkRef = useRef<ShelfDeepLink | null>(initialLink ?? null);
  const pendingSeekRef = useRef<number | undefined>(initialLink?.t);
  const onRouteChangeRef = useRef(onRouteChange);

  useEffect(() => {
    onRouteChangeRef.current = onRouteChange;
  }, [onRouteChange]);

  // Hydrate watchlist & watch progress from localStorage after mount.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = parsePersistedShelf(window.localStorage.getItem(SHELF_STORAGE_KEY));
        setWatchlist(saved.watchlist);
        setProgressMap(saved.progress);
        setIndexedMovies(loadLocalContentIndex().filter((i) => i.targetApp === "shelf"));
      } catch {
        // Ignore storage errors
      } finally {
        setHydrated(true);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Persist watchlist & progress.
  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          SHELF_STORAGE_KEY,
          JSON.stringify({ watchlist, progress: progressMap }),
        );
      } catch {
        // Ignore storage quota errors
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [hydrated, watchlist, progressMap]);

  // Query live files present on the server and admin-indexed shelf items.
  useEffect(() => {
    let active = true;
    fetch("/api/shelf/files")
      .then((res) => (res.ok ? (res.json() as Promise<{ files?: ServerFileRecord[] }>) : null))
      .then((data) => {
        if (!active) return;
        if (data?.files) {
          const map: Record<string, ServerFileRecord> = {};
          for (const file of data.files) {
            map[file.filename] = file;
          }
          setServerFiles(map);
        }
        setServerFilesLoaded(true);
      })
      .catch(() => {
        if (active) setServerFilesLoaded(true);
      });

    fetch("/api/admin/index")
      .then((res) => (res.ok ? (res.json() as Promise<{ items?: unknown }>) : null))
      .then((data) => {
        if (!active || !data?.items) return;
        const fromServer = sanitizeContentIndex(data.items).filter((i) => i.targetApp === "shelf");
        if (fromServer.length) setIndexedMovies(fromServer);
      })
      .catch(() => {
        // Keep localStorage fallback
      });

    return () => {
      active = false;
    };
  }, []);

  // Merge catalog with admin-indexed movies and any extra local video files dropped into root or /media.
  const catalog = useMemo(() => {
    const knownFilenames = new Set(SHELF_CATALOG.map((m) => m.filename));
    const adminExtras: ShelfMovie[] = indexedMovies
      .filter((item) => item.filename && !knownFilenames.has(item.filename))
      .map((item) => {
        const filename = item.filename!;
        knownFilenames.add(filename);
        const live = serverFiles[filename];
        const validGenre = SHELF_GENRES.includes(item.genre as ShelfGenre)
          ? (item.genre as ShelfGenre)
          : "Documentary";
        return {
          id: item.id,
          title: item.title,
          year: item.year ?? new Date().getFullYear(),
          runtimeSec: 0,
          genre: validGenre,
          director: item.director ?? "Uploaded",
          rating: "NR",
          synopsis: item.summary,
          poster: item.thumbnailUrl || "/posters/surveillance-camera-man.svg",
          accent: "#e50914",
          filename,
          resolution: item.resolution ?? "HD",
          container: filename.toLowerCase().endsWith(".mkv") ? "MKV" : "MP4",
          sizeBytes: live?.sizeBytes ?? item.sizeBytes ?? 0,
        };
      });

    const extras: ShelfMovie[] = Object.values(serverFiles)
      .filter((file) => !knownFilenames.has(file.filename))
      .map((file) => {
        const cleanTitle = file.filename
          .replace(/\.[^.]+$/, "")
          .replace(/[._-]+/g, " ")
          .replace(/\b\w/g, (c) => c.toUpperCase());
        return {
          id: `local-${file.filename}`,
          title: cleanTitle,
          year: new Date().getFullYear(),
          runtimeSec: 0,
          genre: "Documentary" as const,
          director: "Local Server",
          rating: "NR",
          synopsis: `Direct video file located on server (${file.filename}).`,
          poster: "/posters/surveillance-camera-man.svg",
          accent: "#e50914",
          filename: file.filename,
          resolution: "HD",
          container: file.filename.toLowerCase().endsWith(".mkv") ? "MKV" : "MP4",
          sizeBytes: file.sizeBytes,
        };
      });

    return [
      ...adminExtras,
      ...SHELF_CATALOG.map((movie) => {
        const live = serverFiles[movie.filename];
        return live ? { ...movie, sizeBytes: live.sizeBytes } : movie;
      }),
      ...extras,
    ];
  }, [serverFiles, indexedMovies]);

  const isOnServer = useCallback(
    (movie: ShelfMovie) => Boolean(serverFiles[movie.filename]),
    [serverFiles],
  );

  // Sync incoming deep links (initial load or popstate updates).
  useEffect(() => {
    if (!initialLink?.movie) return;
    pendingLinkRef.current = initialLink;
    pendingSeekRef.current = initialLink.t;
  }, [initialLink]);

  useEffect(() => {
    const pending = pendingLinkRef.current;
    if (!pending?.movie) return;
    const match = catalog.find((m) => m.id === pending.movie || m.filename === pending.movie);
    if (!match) return;

    if (pending.play) {
      if (isOnServer(match)) {
        pendingLinkRef.current = null;
        const frame = window.requestAnimationFrame(() => {
          setVideoError(null);
          setSelectedMovie(null);
          lastSavedSecRef.current = 0;
          setPlayingMovie(match);
        });
        return () => window.cancelAnimationFrame(frame);
      }
      if (serverFilesLoaded) {
        pendingLinkRef.current = null;
        const frame = window.requestAnimationFrame(() => {
          setPlayingMovie(null);
          setSelectedMovie(match);
        });
        return () => window.cancelAnimationFrame(frame);
      }
      return;
    }

    pendingLinkRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      setPlayingMovie(null);
      setSelectedMovie(match);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [catalog, isOnServer, serverFilesLoaded, initialLink]);

  useEffect(() => {
    if (pendingLinkRef.current?.movie) return;
    if (playingMovie) {
      onRouteChangeRef.current?.({
        movieId: playingMovie.id,
        playing: true,
        currentTime: videoRef.current?.currentTime,
      });
    } else if (selectedMovie) {
      onRouteChangeRef.current?.({ movieId: selectedMovie.id, playing: false });
    } else {
      onRouteChangeRef.current?.({});
    }
  }, [playingMovie, selectedMovie]);

  const toggleWatchlist = useCallback((id: string) => {
    setWatchlist((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }, []);

  const openPlayer = useCallback(
    (movie: ShelfMovie) => {
      if (!isOnServer(movie)) {
        setSelectedMovie(movie);
        return;
      }
      setVideoError(null);
      setSelectedMovie(null);
      lastSavedSecRef.current = 0;
      setPlayingMovie(movie);
    },
    [isOnServer],
  );

  const saveProgress = useCallback((movieId: string, currentTime: number, duration: number) => {
    if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) return;
    setProgressMap((prev) => ({
      ...prev,
      [movieId]: {
        currentTime,
        duration,
        updatedAt: Date.now(),
      },
    }));
  }, []);

  const closePlayer = useCallback(() => {
    const video = videoRef.current;
    if (playingMovie && video && Number.isFinite(video.duration) && video.duration > 0) {
      saveProgress(playingMovie.id, video.currentTime, video.duration);
    }
    setPlayingMovie(null);
    setVideoError(null);
  }, [playingMovie, saveProgress]);

  // Keyboard controls while player or modal is open.
  useEffect(() => {
    if (!playingMovie && !selectedMovie) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (playingMovie) closePlayer();
        else setSelectedMovie(null);
        return;
      }
      if (!playingMovie) return;
      const video = videoRef.current;
      if (!video) return;
      if (event.key === " " || event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (video.paused) void video.play();
        else video.pause();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 10);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - 10);
      } else if (event.key.toLowerCase() === "m") {
        video.muted = !video.muted;
      } else if (event.key.toLowerCase() === "f") {
        if (document.fullscreenElement) {
          void document.exitFullscreen();
        } else {
          void video.requestFullscreen?.();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [playingMovie, selectedMovie, closePlayer]);

  const copyWithFeedback = useCallback((key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1800);
  }, []);

  const handleCopyUrl = useCallback(
    (movie: ShelfMovie) => {
      copyWithFeedback(`stream:${movie.id}`, `${window.location.origin}${mediaStreamUrl(movie.filename)}`);
    },
    [copyWithFeedback],
  );

  const handleCopyShareLink = useCallback(
    (movie: ShelfMovie, playing: boolean) => {
      const currentSec = playing ? Math.floor(videoRef.current?.currentTime ?? 0) : undefined;
      const url = buildDeepLinkUrl(window.location.origin, window.location.pathname, {
        app: "shelf",
        movie: movie.id,
        play: playing,
        t: currentSec,
      });
      copyWithFeedback(`share:${movie.id}`, url);
    },
    [copyWithFeedback],
  );

  const featuredMovie = useMemo(
    () => catalog.find((m) => m.featured) ?? catalog[0],
    [catalog],
  );

  const continueWatching = useMemo(() => {
    return catalog
      .filter((movie) => {
        const prog = progressMap[movie.id];
        if (!prog || prog.duration <= 0) return false;
        const pct = prog.currentTime / prog.duration;
        return prog.currentTime >= 5 && pct < 0.95;
      })
      .sort((a, b) => (progressMap[b.id]?.updatedAt ?? 0) - (progressMap[a.id]?.updatedAt ?? 0));
  }, [catalog, progressMap]);

  const filteredMovies = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter((movie) => {
      if (filter === "On Server" && !isOnServer(movie)) return false;
      if (filter === "My List" && !watchlist.includes(movie.id)) return false;
      if (
        filter !== "All" &&
        filter !== "On Server" &&
        filter !== "My List" &&
        movie.genre !== filter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        movie.title.toLowerCase().includes(q) ||
        movie.director.toLowerCase().includes(q) ||
        movie.genre.toLowerCase().includes(q) ||
        movie.filename.toLowerCase().includes(q) ||
        String(movie.year).includes(q)
      );
    });
  }, [catalog, filter, query, isOnServer, watchlist]);

  const serverCount = useMemo(
    () => catalog.filter((m) => isOnServer(m)).length,
    [catalog, isOnServer],
  );

  const filterTabs: FilterMode[] = ["All", "On Server", "My List", ...SHELF_GENRES];

  if (playingMovie) {
    const saved = progressMap[playingMovie.id];
    const streamSrc = mediaStreamUrl(playingMovie.filename);
    const downloadSrc = mediaStreamUrl(playingMovie.filename, true);

    return (
      <div className="shelf-player-view">
        <header className="shelf-player-bar">
          <div className="shelf-player-left">
            <button type="button" className="shelf-btn-ghost" onClick={closePlayer}>
              ← Back
            </button>
            <div className="shelf-player-title">
              <strong>{playingMovie.title}</strong>
              <span>
                {playingMovie.year} · {playingMovie.resolution} {playingMovie.container} ·{" "}
                {formatFileSize(playingMovie.sizeBytes)}
              </span>
            </div>
          </div>
          <div className="shelf-player-actions">
            <button
              type="button"
              className="shelf-btn-ghost"
              onClick={() => handleCopyShareLink(playingMovie, true)}
            >
              {copiedKey === `share:${playingMovie.id}` ? "Link Copied" : "Share Link"}
            </button>
            <button
              type="button"
              className="shelf-btn-ghost"
              onClick={() => handleCopyUrl(playingMovie)}
            >
              {copiedKey === `stream:${playingMovie.id}` ? "Copied" : "Copy URL"}
            </button>
            <a className="shelf-btn-ghost" href={downloadSrc} download={playingMovie.filename}>
              Download
            </a>
          </div>
        </header>

        <div className="shelf-video-stage">
          {videoError ? (
            <div className="shelf-video-error">
              <strong>Playback unavailable</strong>
              <p>{videoError}</p>
              <a className="shelf-btn-primary" href={downloadSrc} download={playingMovie.filename}>
                Download {playingMovie.filename}
              </a>
            </div>
          ) : (
            <video
              ref={videoRef}
              className="shelf-video"
              src={streamSrc}
              controls
              autoPlay
              playsInline
              preload="metadata"
              onLoadedMetadata={(event) => {
                const video = event.currentTarget;
                if (pendingSeekRef.current !== undefined) {
                  const targetSec = Math.max(0, pendingSeekRef.current);
                  pendingSeekRef.current = undefined;
                  if (!Number.isFinite(video.duration) || video.duration <= 0) {
                    video.currentTime = targetSec;
                  } else {
                    video.currentTime = Math.min(targetSec, Math.max(0, video.duration - 0.5));
                  }
                  return;
                }
                if (
                  saved &&
                  saved.currentTime > 5 &&
                  saved.currentTime < video.duration - 10
                ) {
                  video.currentTime = saved.currentTime;
                }
              }}
              onTimeUpdate={(event) => {
                const video = event.currentTarget;
                if (Math.abs(video.currentTime - lastSavedSecRef.current) >= 4) {
                  lastSavedSecRef.current = video.currentTime;
                  saveProgress(playingMovie.id, video.currentTime, video.duration);
                  onRouteChangeRef.current?.({
                    movieId: playingMovie.id,
                    playing: true,
                    currentTime: video.currentTime,
                  });
                }
              }}
              onPause={(event) => {
                onRouteChangeRef.current?.({
                  movieId: playingMovie.id,
                  playing: true,
                  currentTime: event.currentTarget.currentTime,
                });
              }}
              onSeeked={(event) => {
                onRouteChangeRef.current?.({
                  movieId: playingMovie.id,
                  playing: true,
                  currentTime: event.currentTarget.currentTime,
                });
              }}
              onEnded={(event) => {
                const video = event.currentTarget;
                saveProgress(playingMovie.id, video.duration, video.duration);
              }}
              onError={() => {
                setVideoError(
                  `Could not stream ${playingMovie.filename}. Make sure the file is in the server root or /media folder.`,
                );
              }}
            />
          )}
        </div>

        <footer className="shelf-player-footer">
          <span>{playingMovie.filename}</span>
          <span>Space: Play/Pause · ←/→: Seek 10s · F: Fullscreen · Esc: Close</span>
        </footer>
      </div>
    );
  }

  const featuredProgress = featuredMovie ? progressMap[featuredMovie.id] : undefined;
  const featuredPct = progressPercent(featuredProgress);
  const featuredOnServer = featuredMovie ? isOnServer(featuredMovie) : false;
  const showHero = filter === "All" && !query.trim() && Boolean(featuredMovie);

  return (
    <div className="shelf-app">
      <header className="shelf-header">
        <div className="shelf-brand">
          <strong>SHELF</strong>
          <span className="shelf-count">
            {serverCount} on server · {catalog.length} titles
          </span>
        </div>

        <div className="shelf-search-wrap">
          <input
            type="search"
            className="shelf-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search titles, directors, files…"
            aria-label="Search library"
          />
        </div>
      </header>

      <nav className="shelf-filters" aria-label="Filter library">
        {filterTabs.map((tab) => (
          <button
            key={tab}
            type="button"
            className={filter === tab ? "shelf-pill active" : "shelf-pill"}
            onClick={() => setFilter(tab)}
          >
            {tab}
            {tab === "My List" && watchlist.length > 0 ? ` (${watchlist.length})` : ""}
          </button>
        ))}
      </nav>

      <div className="shelf-scroll">
        {showHero && featuredMovie && (
          <section
            className="shelf-hero"
            style={{ "--hero-accent": featuredMovie.accent } as React.CSSProperties}
            aria-label="Featured title"
          >
            <div className="shelf-hero-poster">
              <img src={featuredMovie.poster} alt={`${featuredMovie.title} poster`} />
            </div>
            <div className="shelf-hero-body">
              <div className="shelf-hero-meta">
                {featuredOnServer && <span className="shelf-live-badge">ON SERVER</span>}
                <span>{featuredMovie.year}</span>
                {featuredMovie.runtimeSec > 0 && <span>{formatRuntime(featuredMovie.runtimeSec)}</span>}
                <span>{featuredMovie.rating}</span>
                <span>
                  {featuredMovie.resolution} {featuredMovie.container}
                </span>
                <span>{formatFileSize(featuredMovie.sizeBytes)}</span>
              </div>
              <h1>{featuredMovie.title}</h1>
              <p className="shelf-hero-synopsis">{featuredMovie.synopsis}</p>
              <div className="shelf-hero-actions">
                <button
                  type="button"
                  className="shelf-btn-primary"
                  onClick={() => openPlayer(featuredMovie)}
                >
                  ▶{" "}
                  {featuredPct > 1 && featuredPct < 95 && featuredProgress
                    ? `Resume ${formatTimestamp(featuredProgress.currentTime)}`
                    : "Play"}
                </button>
                <button
                  type="button"
                  className="shelf-btn-secondary"
                  onClick={() => setSelectedMovie(featuredMovie)}
                >
                  Details & File
                </button>
                <button
                  type="button"
                  className="shelf-btn-ghost"
                  onClick={() => toggleWatchlist(featuredMovie.id)}
                >
                  {watchlist.includes(featuredMovie.id) ? "✓ In My List" : "+ My List"}
                </button>
              </div>
            </div>
          </section>
        )}

        {showHero && continueWatching.length > 0 && (
          <section className="shelf-section" aria-label="Continue watching">
            <h2 className="shelf-section-title">Continue Watching</h2>
            <div className="shelf-grid">
              {continueWatching.map((movie) => (
                <PosterCard
                  key={`continue-${movie.id}`}
                  movie={movie}
                  onServer={isOnServer(movie)}
                  progress={progressMap[movie.id]}
                  onOpenDetails={setSelectedMovie}
                  onQuickPlay={openPlayer}
                />
              ))}
            </div>
          </section>
        )}

        <section className="shelf-section" aria-label="Library">
          <div className="shelf-section-head">
            <h2 className="shelf-section-title">
              {query.trim()
                ? `Results for "${query.trim()}"`
                : filter === "All"
                  ? "Library"
                  : filter}
            </h2>
            <span className="shelf-section-count">{filteredMovies.length}</span>
          </div>

          {filteredMovies.length === 0 ? (
            <div className="shelf-empty">
              <p>No titles match the current filter.</p>
              <button
                type="button"
                className="shelf-btn-ghost"
                onClick={() => {
                  setFilter("All");
                  setQuery("");
                }}
              >
                Reset filter
              </button>
            </div>
          ) : (
            <div className="shelf-grid">
              {filteredMovies.map((movie) => (
                <PosterCard
                  key={movie.id}
                  movie={movie}
                  onServer={isOnServer(movie)}
                  progress={progressMap[movie.id]}
                  onOpenDetails={setSelectedMovie}
                  onQuickPlay={openPlayer}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {selectedMovie && (
        <div
          className="shelf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={selectedMovie.title}
          onClick={() => setSelectedMovie(null)}
        >
          <div className="shelf-modal" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="shelf-modal-close"
              aria-label="Close details"
              onClick={() => setSelectedMovie(null)}
            >
              ×
            </button>

            <div className="shelf-modal-grid">
              <div className="shelf-modal-poster">
                <img src={selectedMovie.poster} alt={`${selectedMovie.title} poster`} />
              </div>
              <div className="shelf-modal-info">
                <div className="shelf-hero-meta">
                  {isOnServer(selectedMovie) ? (
                    <span className="shelf-live-badge">ON SERVER</span>
                  ) : (
                    <span className="shelf-offline-badge">PLACEHOLDER</span>
                  )}
                  <span>{selectedMovie.year}</span>
                  {selectedMovie.runtimeSec > 0 && (
                    <span>{formatRuntime(selectedMovie.runtimeSec)}</span>
                  )}
                  <span>{selectedMovie.rating}</span>
                  <span>{selectedMovie.genre}</span>
                </div>

                <h2>{selectedMovie.title}</h2>
                <p className="shelf-modal-director">Directed by {selectedMovie.director}</p>
                <p className="shelf-modal-synopsis">{selectedMovie.synopsis}</p>

                <div className="shelf-modal-actions">
                  {isOnServer(selectedMovie) ? (
                    <>
                      <button
                        type="button"
                        className="shelf-btn-primary"
                        onClick={() => openPlayer(selectedMovie)}
                      >
                        ▶{" "}
                        {progressPercent(progressMap[selectedMovie.id]) > 1 &&
                        progressPercent(progressMap[selectedMovie.id]) < 95
                          ? `Resume ${formatTimestamp(progressMap[selectedMovie.id].currentTime)}`
                          : "Play"}
                      </button>
                      <a
                        className="shelf-btn-secondary"
                        href={mediaStreamUrl(selectedMovie.filename, true)}
                        download={selectedMovie.filename}
                      >
                        Download File
                      </a>
                    </>
                  ) : (
                    <button type="button" className="shelf-btn-disabled" disabled>
                      File Not Uploaded
                    </button>
                  )}
                  <button
                    type="button"
                    className="shelf-btn-ghost"
                    onClick={() => toggleWatchlist(selectedMovie.id)}
                  >
                    {watchlist.includes(selectedMovie.id) ? "✓ In My List" : "+ My List"}
                  </button>
                  <button
                    type="button"
                    className="shelf-btn-ghost"
                    onClick={() => handleCopyShareLink(selectedMovie, false)}
                  >
                    {copiedKey === `share:${selectedMovie.id}` ? "Link Copied" : "Share Link"}
                  </button>
                </div>

                <div className="shelf-file-card">
                  <div className="shelf-file-row">
                    <span>FILE</span>
                    <code>{selectedMovie.filename}</code>
                  </div>
                  <div className="shelf-file-row">
                    <span>FORMAT</span>
                    <strong>
                      {selectedMovie.resolution} · {selectedMovie.container} ·{" "}
                      {formatFileSize(selectedMovie.sizeBytes)}
                    </strong>
                  </div>
                  <div className="shelf-file-row">
                    <span>ENDPOINT</span>
                    <code>{mediaStreamUrl(selectedMovie.filename)}</code>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PosterCard({
  movie,
  onServer,
  progress,
  onOpenDetails,
  onQuickPlay,
}: {
  movie: ShelfMovie;
  onServer: boolean;
  progress?: WatchProgress;
  onOpenDetails: (movie: ShelfMovie) => void;
  onQuickPlay: (movie: ShelfMovie) => void;
}) {
  const pct = progressPercent(progress);

  return (
    <article className="shelf-card">
      <div
        className="shelf-poster-wrap"
        onClick={() => onOpenDetails(movie)}
        role="button"
        tabIndex={0}
        aria-label={`${movie.title} (${movie.year})`}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpenDetails(movie);
          }
        }}
      >
        <img
          className="shelf-poster-img"
          src={movie.poster}
          alt={`${movie.title} poster`}
          loading="lazy"
        />

        <span className={onServer ? "shelf-status-dot online" : "shelf-status-dot"} title={onServer ? "Available on server" : "Placeholder entry"} />

        <div className="shelf-poster-overlay">
          {onServer ? (
            <button
              type="button"
              className="shelf-quick-play"
              aria-label={`Play ${movie.title}`}
              onClick={(event) => {
                event.stopPropagation();
                onQuickPlay(movie);
              }}
            >
              ▶
            </button>
          ) : (
            <span className="shelf-quick-info">Details</span>
          )}
        </div>

        {pct > 0 && (
          <div className="shelf-progress-track" aria-hidden="true">
            <div className="shelf-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>

      <div className="shelf-card-meta">
        <strong title={movie.title}>{movie.title}</strong>
        <span>
          {movie.year}
          {movie.runtimeSec > 0 ? ` · ${formatRuntime(movie.runtimeSec)}` : ""}
        </span>
      </div>
    </article>
  );
}
