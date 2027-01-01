"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { moveMatch, orderMatches, parseMatchOrder } from "./match-order";
import { getExternalAutoplayEmbedUrl, getPlayerWrapperDocument } from "./embed-url";
import "./raptor.css";

const MATCH_ORDER_KEY = "barron47:raptor-match-order";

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

function MultivisionSplash({ fading }: { fading: boolean }) {
  return (
    <div className={`multivision-splash${fading ? " is-fading" : ""}`} role="status" aria-label="Loading Multivision" aria-hidden={fading}>
      <div className="multivision-splash-bg" />
      <div className="multivision-splash-aurora" />
      <div className="multivision-splash-vignette" />
      <div className="multivision-splash-sparkles">
        {SPARKLES.map((s, idx) => (
          <span
            key={idx}
            className="multivision-sparkle"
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
      <div className="multivision-splash-logo-wrap">
        <div className="multivision-splash-logo-glow">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/multivision/logo.svg"
            alt="Multivision"
            className="multivision-splash-logo"
          />
          <div className="multivision-splash-sheen" />
        </div>
      </div>
      <div className="multivision-splash-bar">
        <div className="multivision-splash-bar-fill" />
      </div>
    </div>
  );
}

type MatchSource = {
  id: string;
  source: string;
  url: string;
};

type RaptorMatch = {
  id: string;
  title: string;
  category: string;
  tournament: string;
  date: number;
  ends: number;
  live: boolean;
  sources: MatchSource[];
};

type FeedResponse = {
  live: RaptorMatch[];
  upcoming: RaptorMatch[];
  updatedAt?: string;
  error?: string;
};

function formatStartTime(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return "";
  try {
    return new Date(ts).toLocaleString("en-US", {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatSourceLabel(src: MatchSource, index: number): string {
  if (index === 0) return "Main";
  const url = src.url.toLowerCase();
  if (url.includes("/home")) return url.includes("_540p") ? "Home SD" : "Home";
  if (url.includes("/away")) return url.includes("_540p") ? "Away SD" : "Away";
  if (url.includes("_540p")) return `Alt ${index} SD`;
  return `Alt ${index}`;
}

export default function RaptorApp() {
  const [tab, setTab] = useState<"live" | "upcoming" | "all">("live");
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [live, setLive] = useState<RaptorMatch[]>([]);
  const [upcoming, setUpcoming] = useState<RaptorMatch[]>([]);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [minSplashDone, setMinSplashDone] = useState(false);
  const [splashMounted, setSplashMounted] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sourceIdx, setSourceIdx] = useState(0);
  const [theatre, setTheatre] = useState(false);
  const [matchOrder, setMatchOrder] = useState<string[]>([]);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; side: "before" | "after" } | null>(null);

  const loadMatches = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/raptor/matches", { cache: "no-store" });
      if (res.status === 401) {
        setSignedIn(false);
        return;
      }
      const data = (await res.json()) as FeedResponse;
      if (!res.ok) {
        setError(data.error || "Failed to load matches.");
        return;
      }
      const nextLive = Array.isArray(data.live) ? data.live : [];
      const nextUpcoming = Array.isArray(data.upcoming) ? data.upcoming : [];
      setLive(nextLive);
      setUpcoming(nextUpcoming);
      setActiveId((prev) => {
        if (prev && [...nextLive, ...nextUpcoming].some((m) => m.id === prev)) return prev;
        return nextLive[0]?.id ?? nextUpcoming[0]?.id ?? null;
      });
    } catch {
      setError("Network error loading matches.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        if (!active) return;
        const data = raw as { authenticated?: boolean } | null;
        if (data?.authenticated) {
          setSignedIn(true);
          try {
            setMatchOrder(parseMatchOrder(window.localStorage.getItem(MATCH_ORDER_KEY)));
          } catch {
            // Reordering still works for this session if storage is unavailable.
          }
          void loadMatches(false);
        } else {
          setSignedIn(false);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!active) return;
        setSignedIn(false);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadMatches]);

  const baseList = useMemo(() => {
    if (tab === "live") return live;
    if (tab === "upcoming") return upcoming;
    return [...live, ...upcoming];
  }, [tab, live, upcoming]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const m of baseList) {
      if (m.category) set.add(m.category);
    }
    return ["All", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [baseList]);

  const orderedMatches = useMemo(
    () => orderMatches([...new Map([...live, ...upcoming].map((m) => [m.id, m])).values()], matchOrder),
    [live, upcoming, matchOrder],
  );

  const visibleMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orderMatches(baseList, matchOrder).filter((m) => {
      if (category !== "All" && m.category !== category) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.tournament.toLowerCase().includes(q)
      );
    });
  }, [baseList, category, search, matchOrder]);

  function reorderMatch(id: string, targetId: string, side: "before" | "after") {
    const next = moveMatch(
      orderedMatches.map((m) => m.id),
      visibleMatches.map((m) => m.id),
      id,
      targetId,
      side,
    );
    setMatchOrder(next);
    try {
      window.localStorage.setItem(MATCH_ORDER_KEY, JSON.stringify(next));
    } catch {
      // Keep the new order in memory when storage is unavailable.
    }
  }

  function finishDrag() {
    setDraggedId(null);
    setDropTarget(null);
  }

  function getDropTarget(event: DragEvent<HTMLDivElement>): { id: string; side: "before" | "after" } | null {
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-match-id]"));
    for (const row of rows) {
      const bounds = row.getBoundingClientRect();
      if (event.clientY < bounds.top + bounds.height / 2) {
        return { id: row.dataset.matchId!, side: "before" };
      }
      if (event.clientY < bounds.bottom) {
        return { id: row.dataset.matchId!, side: "after" };
      }
    }
    const last = rows.at(-1);
    return last ? { id: last.dataset.matchId!, side: "after" } : null;
  }

  const activeMatch = useMemo(() => {
    const all = [...live, ...upcoming];
    return all.find((m) => m.id === activeId) ?? null;
  }, [live, upcoming, activeId]);

  const activeSource = activeMatch
    ? activeMatch.sources[sourceIdx] ?? activeMatch.sources[0] ?? null
    : null;
  const activeEmbedUrl = activeSource && typeof window !== "undefined"
    ? getExternalAutoplayEmbedUrl(activeSource.url, window.location.origin)
    : null;

  const splashFading = minSplashDone && !loading && signedIn !== null;

  useEffect(() => {
    const timer = window.setTimeout(() => setMinSplashDone(true), SPLASH_MIN_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!splashFading) return;
    const timer = window.setTimeout(() => setSplashMounted(false), SPLASH_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [splashFading]);

  if (loading || signedIn === null) {
    return (
      <div className="raptor-root">
        <MultivisionSplash fading={false} />
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="raptor-root">
        {splashMounted && <MultivisionSplash fading={splashFading} />}
        <header className="raptor-header">
          <div className="raptor-header-left">
            <div className="raptor-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/multivision/logo.svg" alt="Multivision" />
            </div>
          </div>
        </header>
        <div className="raptor-gate">
          <h1 className="raptor-gate-title">Sign in to use Multivision</h1>
          <p className="raptor-gate-sub">A T1 account is required to access Multivision.</p>
          <div className="raptor-gate-actions">
            <Link href="/signup?next=/multivision" className="raptor-gate-btn is-primary">
              Create T1 Account
            </Link>
            <Link href="/login?next=/multivision" className="raptor-gate-btn">
              Sign In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={theatre && activeEmbedUrl ? "raptor-root is-theatre" : "raptor-root"}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !document.fullscreenElement) setTheatre(false);
      }}
    >
      {splashMounted && <MultivisionSplash fading={splashFading} />}
      <header className="raptor-header">
        <div className="raptor-header-left">
          <div className="raptor-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/multivision/logo.svg" alt="Multivision" />
          </div>

          <nav className="raptor-tabs" aria-label="Match filter">
            <button
              type="button"
              className={`raptor-tab${tab === "live" ? " is-active" : ""}`}
              onClick={() => {
                setTab("live");
                setCategory("All");
              }}
            >
              Live <span className="raptor-count">{live.length}</span>
            </button>
            <button
              type="button"
              className={`raptor-tab${tab === "upcoming" ? " is-active" : ""}`}
              onClick={() => {
                setTab("upcoming");
                setCategory("All");
              }}
            >
              Upcoming <span className="raptor-count">{upcoming.length}</span>
            </button>
            <button
              type="button"
              className={`raptor-tab${tab === "all" ? " is-active" : ""}`}
              onClick={() => {
                setTab("all");
                setCategory("All");
              }}
            >
              All
            </button>
          </nav>
        </div>

        <button
          type="button"
          className="raptor-btn"
          disabled={refreshing}
          onClick={() => void loadMatches(true)}
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      <div className="raptor-cats" role="tablist" aria-label="Sports categories">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={category === cat}
            className={`raptor-chip${category === cat ? " is-active" : ""}`}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="raptor-layout">
        <aside className="raptor-sidebar" aria-label="Matches">
          <div className="raptor-search-wrap">
            <input
              type="search"
              className="raptor-search"
              placeholder="Search matches, teams..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search matches"
            />
          </div>

          <div
            className="raptor-list"
            onDragOver={(event) => {
              if (!draggedId) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setDropTarget(getDropTarget(event));
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
            }}
            onDrop={(event) => {
              if (!draggedId) return;
              event.preventDefault();
              const target = getDropTarget(event);
              if (target) reorderMatch(draggedId, target.id, target.side);
              finishDrag();
            }}
          >
            {error && <div className="raptor-empty">{error}</div>}
            {!error && visibleMatches.length === 0 ? (
              <div className="raptor-empty">No matches found.</div>
            ) : (
              visibleMatches.map((match, index) => (
                <div
                  key={match.id}
                  className={`raptor-match-row${draggedId === match.id ? " is-dragging" : ""}${dropTarget?.id === match.id && draggedId !== match.id ? ` drop-${dropTarget.side}` : ""}`}
                  data-match-id={match.id}
                >
                  <button
                    type="button"
                    className={`raptor-match${activeMatch?.id === match.id ? " is-active" : ""}`}
                    onClick={() => {
                      setActiveId(match.id);
                      setSourceIdx(0);
                    }}
                  >
                    <div className="raptor-match-info">
                      <div className="raptor-match-title">{match.title}</div>
                      <div className="raptor-match-meta">
                        {match.live ? (
                          <span className="raptor-live-pill">LIVE</span>
                        ) : match.date > 0 ? (
                          <span>{formatStartTime(match.date)}</span>
                        ) : null}
                        <span>{match.tournament || match.category}</span>
                      </div>
                    </div>
                    <span className="raptor-src-count">{match.sources.length}</span>
                  </button>
                  <button
                    type="button"
                    className="raptor-drag-handle"
                    aria-label={`Reorder ${match.title}`}
                    title="Drag to reorder, or use Up / Down when focused"
                    draggable={visibleMatches.length > 1}
                    disabled={visibleMatches.length < 2}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", match.id);
                      const row = event.currentTarget.parentElement;
                      if (row) event.dataTransfer.setDragImage(row, row.clientWidth / 2, row.clientHeight / 2);
                      setDraggedId(match.id);
                    }}
                    onDragEnd={finishDrag}
                    onKeyDown={(event) => {
                      const direction = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                      if (!direction) return;
                      event.preventDefault();
                      const target = visibleMatches[index + direction];
                      if (target) reorderMatch(match.id, target.id, direction < 0 ? "before" : "after");
                    }}
                  >
                    <svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true">
                      {[4, 9, 14].map((y) => (
                        <g key={y}><circle cx="3.5" cy={y} r="1.3" /><circle cx="8.5" cy={y} r="1.3" /></g>
                      ))}
                    </svg>
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>

        <section className="raptor-stage" aria-label="Stream player">
          <div className="raptor-player-wrap">
            {activeEmbedUrl ? (
              <iframe
                key={activeEmbedUrl}
                srcDoc={getPlayerWrapperDocument(activeEmbedUrl)}
                title={activeMatch?.title ?? "Stream"}
                className="raptor-iframe"
                sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-presentation allow-pointer-lock allow-orientation-lock"
                allow="autoplay; fullscreen; picture-in-picture"
                allowFullScreen
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="raptor-empty">{activeSource ? "Stream source unavailable." : "Select a match to watch."}</div>
            )}
          </div>

          {activeMatch && (
            <div className="raptor-now-bar">
              <div className="raptor-now-info">
                <div className="raptor-now-title">{activeMatch.title}</div>
                <div className="raptor-now-sub">
                  {activeMatch.category}
                  {activeMatch.tournament ? ` · ${activeMatch.tournament}` : ""}
                </div>
              </div>

              <div className="raptor-sources">
                {activeMatch.sources.map((src, idx) => (
                  <button
                    key={src.id}
                    type="button"
                    className={`raptor-btn${idx === sourceIdx ? " is-active" : ""}`}
                    onClick={() => setSourceIdx(idx)}
                  >
                    {formatSourceLabel(src, idx)}
                  </button>
                ))}
              </div>
              {activeEmbedUrl && (
                <button
                  type="button"
                  className="raptor-btn raptor-theatre-toggle"
                  aria-label="Theatre mode"
                  aria-pressed={theatre}
                  title={theatre ? "Exit theatre mode (Esc)" : "Theatre mode"}
                  onClick={() => setTheatre((enabled) => !enabled)}
                >
                  <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                    <rect x="1" y="2" width="16" height="10" rx="1.5" />
                    {theatre && <path d="M6 2v10" />}
                  </svg>
                  {theatre ? "Exit theatre" : "Theatre"}
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
