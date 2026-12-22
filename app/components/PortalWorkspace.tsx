"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { PortalBrand } from "@/app/components/PortalBrand";
import { SiteChat } from "@/app/components/SiteChat";
import { buildDeepLinkSearch, parseDeepLink, type DeepLinkState } from "@/app/deep-link";
import { getFlagUrl } from "@/app/lib/flags";
import { apps, ids, type AppId } from "@/app/workspace/apps";

const ReaderApp = lazy(() => import("@/app/reader/ReaderApp"));
const ShelfApp = lazy(() => import("@/app/shelf/ShelfApp"));
const NewsApp = lazy(() => import("@/app/news/NewsApp"));
const TetrisApp = lazy(() => import("@/app/tetris/TetrisApp"));
const TypesiteApp = lazy(() => import("@/app/typesite/TypesiteApp"));
const CanvasApp = lazy(() => import("@/app/canvas/CanvasApp"));

type WinState = {
  id: AppId;
  x: number;
  y: number;
  w: number;
  h: number;
  minimized: boolean;
  maximized: boolean;
};

function defaultRect(id: AppId, index: number): Pick<WinState, "x" | "y" | "w" | "h"> {
  const offset = (index % 5) * 26;
  if (id === "tetris") {
    return { x: 240 + offset, y: 88 + offset, w: 540, h: 580 };
  }
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const w = Math.min(920, Math.max(420, vw - 260));
  const h = Math.min(620, Math.max(360, vh - 160));
  return { x: 195 + offset, y: 84 + offset, w, h };
}

function BrandMark({ width, height }: { width: number; height: number }) {
  return (
    <svg viewBox="0 0 575 165" width={width} height={height} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        transform="skewX(15)"
        d="M106 1H438C550 1 557 54 454 79C554 95 509 164 354 164H1L67 62H356C386 62 394 38 359 38H82ZM180 100L164 125H333C368 125 376 100 344 100Z"
      />
    </svg>
  );
}

function AppLoading({ name }: { name: string }) {
  return (
    <div className="app-loading" role="status" aria-label={"Loading " + name}>
      <BrandMark width={76} height={26} />
      <div className="app-loading-track" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}

function AppBody({
  id,
  active,
  visible,
  initialLink,
  onRoute,
}: {
  id: AppId;
  active: boolean;
  visible: boolean;
  initialLink?: DeepLinkState & { key: number };
  onRoute: (state: DeepLinkState) => void;
}) {
  switch (id) {
    case "reader":
      return (
        <ReaderApp
          initialLink={initialLink}
          onRouteChange={(r) => onRoute({ app: "reader", item: r.itemId })}
        />
      );
    case "shelf":
      return (
        <ShelfApp
          active={active}
          visible={visible}
          initialLink={initialLink}
          onRouteChange={(r) =>
            onRoute({ app: "shelf", movie: r.movieId, t: r.currentTime, play: r.playing })
          }
        />
      );
    case "news":
      return (
        <NewsApp
          visible={visible}
          initialLink={initialLink}
          onRouteChange={(r) =>
            onRoute({ app: "news", channel: r.channelId, cat: r.category })
          }
        />
      );
    case "tetris":
      return <TetrisApp startPaused />;
    case "typesite":
      return <TypesiteApp />;
    case "canvas":
      return <CanvasApp />;
  }
}

export function PortalWorkspace({ initialApp }: { initialApp?: AppId } = {}) {
  const [windows, setWindows] = useState<WinState[]>([]);
  const [focusId, setFocusId] = useState<AppId | null>(null);
  const [initialLinks, setInitialLinks] = useState<Partial<Record<AppId, DeepLinkState & { key: number }>>>({});
  const [selections, setSelections] = useState<Partial<Record<AppId, DeepLinkState>>>({});
  const [hydrated, setHydrated] = useState(false);
  const [sessionUser, setSessionUser] = useState<{
    username?: string;
    email?: string;
    role?: "admin" | "user";
    flag?: string | null;
    color?: string | null;
    avatarUrl?: string | null;
  } | null>(null);
  const dragRef = useRef<{
    id: AppId;
    mode: "move" | "resize";
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const openApp = useCallback((id: AppId) => {
    setWindows((prev) => {
      const existing = prev.find((w) => w.id === id);
      if (existing) {
        return [
          ...prev.filter((w) => w.id !== id),
          { ...existing, minimized: false },
        ];
      }
      return [
        ...prev,
        { id, ...defaultRect(id, prev.length), minimized: false, maximized: false },
      ];
    });
    setFocusId(id);
  }, []);

  const focusApp = useCallback((id: AppId) => {
    setWindows((prev) => {
      const found = prev.find((w) => w.id === id);
      if (!found || prev[prev.length - 1]?.id === id) return prev;
      return [...prev.filter((w) => w.id !== id), found];
    });
    setFocusId(id);
  }, []);

  const minimizeApp = useCallback((id: AppId) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, minimized: true } : w)));
    setFocusId((cur) => (cur === id ? null : cur));
  }, []);

  const toggleMaximize = useCallback((id: AppId) => {
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, maximized: !w.maximized, minimized: false } : w)),
    );
    setFocusId(id);
  }, []);

  const closeApp = useCallback((id: AppId) => {
    setWindows((prev) => prev.filter((w) => w.id !== id));
    setInitialLinks((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setSelections((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setFocusId((cur) => (cur === id ? null : cur));
  }, []);

  const handleRoute = useCallback((state: DeepLinkState) => {
    const id = state.app;
    if (!id) return;
    setSelections((prev) => {
      const previous = prev[id];
      const next =
        state.play && state.movie === previous?.movie && state.t === undefined
          ? { ...state, t: previous?.t }
          : state;
      if (previous && buildDeepLinkSearch(previous) === buildDeepLinkSearch(next)) {
        return prev;
      }
      return { ...prev, [id]: next };
    });
  }, []);

  // Load current signed-in user session (for header & admin button visibility)
  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        const data = raw as {
          authenticated?: boolean;
          user?: {
            username?: string;
            email?: string;
            role?: "admin" | "user";
            flag?: string | null;
            color?: string | null;
            avatarUrl?: string | null;
          };
        } | null;
        if (data?.authenticated && data.user) setSessionUser(data.user);
      })
      .catch(() => {});
  }, []);

  // Read incoming deep link query params (or initialApp route) on mount
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const parsed = parseDeepLink(window.location.search);
      const targetId =
        parsed.app && ids.includes(parsed.app as AppId)
          ? (parsed.app as AppId)
          : initialApp && ids.includes(initialApp)
            ? initialApp
            : null;
      if (targetId) {
        const effectiveLink: DeepLinkState =
          parsed.app === targetId ? parsed : { ...parsed, app: targetId };
        setInitialLinks({ [targetId]: { ...effectiveLink, key: 1 } });
        setSelections({ [targetId]: effectiveLink });
        setWindows([{ id: targetId, ...defaultRect(targetId, 0), minimized: false, maximized: false }]);
        setFocusId(targetId);
      }
      setHydrated(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [initialApp]);

  // Keep address bar in sync with the focused open window & its live selection
  useEffect(() => {
    if (!hydrated) return;
    const activeWin = focusId ? windows.find((w) => w.id === focusId && !w.minimized) : undefined;
    const nextSearch = activeWin
      ? buildDeepLinkSearch(selections[activeWin.id] ?? { app: activeWin.id })
      : "";
    const nextUrl = window.location.pathname + nextSearch;
    if (nextUrl !== window.location.pathname + window.location.search) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [hydrated, focusId, windows, selections]);

  function startDrag(e: ReactPointerEvent<HTMLElement>, win: WinState, mode: "move" | "resize") {
    if (win.maximized || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    focusApp(win.id);
    dragRef.current = {
      id: win.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: win.x,
      origY: win.y,
      origW: win.w,
      origH: win.h,
    };
  }

  function onDragMove(e: ReactPointerEvent<HTMLElement>) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    setWindows((prev) =>
      prev.map((w) => {
        if (w.id !== d.id) return w;
        if (d.mode === "move") {
          return {
            ...w,
            x: Math.max(0, Math.min(window.innerWidth - 160, d.origX + dx)),
            y: Math.max(44, Math.min(window.innerHeight - 90, d.origY + dy)),
          };
        }
        return {
          ...w,
          w: Math.max(320, d.origW + dx),
          h: Math.max(240, d.origH + dy),
        };
      }),
    );
  }

  function endDrag() {
    dragRef.current = null;
  }

  return (
    <div className="portal-root">
      <header className="portal-header">
        <div className="portal-brand-wrap">
          <PortalBrand />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/gifs/terrydavis.gif"
            alt="Terry Davis"
            className="portal-brand-gif"
          />
        </div>
        <div className="portal-header-links">
          {sessionUser ? (
            <>
              <div className="portal-header-account">
                {sessionUser.avatarUrl && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={sessionUser.avatarUrl}
                    alt=""
                    width={22}
                    height={22}
                    className="portal-header-avatar"
                  />
                )}
                <Link href="/account">
                  {getFlagUrl(sessionUser.flag) && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={getFlagUrl(sessionUser.flag)!}
                      alt=""
                      width={15}
                      height={10}
                      className="portal-header-flag"
                    />
                  )}
                  <span style={sessionUser.color ? { color: sessionUser.color } : undefined}>
                    {sessionUser.username || "ACCOUNT"}
                  </span>
                </Link>
              </div>
              {sessionUser.role === "admin" && (
                <>
                  <span>|</span>
                  <Link href="/admin">ADMIN</Link>
                </>
              )}
            </>
          ) : (
            <>
              <Link href="/login">SIGN IN</Link>
              <span>|</span>
              <Link href="/signup">CREATE ACCOUNT</Link>
            </>
          )}
        </div>
      </header>

      <div className="portal-page">
        <aside className="portal-rail" aria-label="Utility shortcuts">
          <h2>* Applications *</h2>
          <ul>
            <li>
              &raquo; <Link href="/">Home</Link>
            </li>
            {ids.map((id) => {
              const win = windows.find((w) => w.id === id);
              return (
                <li key={id}>
                  &raquo;{" "}
                  <button
                    type="button"
                    className="portal-rail-btn"
                    onClick={() => openApp(id)}
                  >
                    {apps[id].name}
                  </button>
                  {id === "news" && <span className="portal-tag">LIVE</span>}
                  {win && (
                    <span
                      className={`portal-win-dot${win.minimized ? " min" : ""}`}
                      aria-hidden="true"
                    />
                  )}
                </li>
              );
            })}
          </ul>

          <h2>* System *</h2>
          <ul>
            {sessionUser ? (
              <>
                <li>
                  &raquo; <Link href="/account">Account</Link>
                </li>
                {sessionUser.role === "admin" && (
                  <li>
                    &raquo; <Link href="/admin">Admin Panel</Link>
                  </li>
                )}
              </>
            ) : (
              <>
                <li>
                  &raquo; <Link href="/login">Sign In</Link>
                </li>
                <li>
                  &raquo; <Link href="/signup">Create Account</Link>
                </li>
              </>
            )}
            <li>
              &raquo;{" "}
              <a href="https://docs.barron47.com" target="_blank" rel="noopener noreferrer">
                Docs
              </a>
            </li>
          </ul>

          <div
            style={{
              marginTop: "10px",
              padding: "8px 9px",
              background: "#f9f7f2",
              border: "1px solid #a87b86",
              fontSize: "11px",
              lineHeight: 1.35,
            }}
          >
            <div style={{ fontWeight: "bold", color: "#4a0f1c" }}>Your data is safe.</div>
            <a
              href="https://docs.barron47.com/privacy"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#6d1a2c", textDecoration: "underline", fontWeight: "bold" }}
            >
              Here&apos;s how you know.
            </a>
          </div>
        </aside>
      </div>

      {/* Floating Window Manager */}
      {windows.map((win, index) => {
        if (win.minimized) return null;
        const isFocused = focusId === win.id;
        return (
          <section
            key={win.id}
            aria-label={apps[win.id].name}
            className={`win-app${isFocused ? " focused" : ""}${win.maximized ? " maximized" : ""}`}
            style={
              win.maximized
                ? { zIndex: 30 + index }
                : {
                    left: win.x,
                    top: win.y,
                    width: win.w,
                    height: win.h,
                    zIndex: 30 + index,
                  }
            }
            onPointerDownCapture={() => focusApp(win.id)}
          >
            <div
              className="win-app-title"
              onPointerDown={(e) => startDrag(e, win, "move")}
              onPointerMove={onDragMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onDoubleClick={(e) => {
                if (!(e.target as HTMLElement).closest("button")) toggleMaximize(win.id);
              }}
            >
              <span>{apps[win.id].name}</span>
              <div className="win-app-controls">
                <button
                  type="button"
                  title="Minimize"
                  aria-label={`Minimize ${apps[win.id].name}`}
                  onClick={() => minimizeApp(win.id)}
                >
                  _
                </button>
                <button
                  type="button"
                  title={win.maximized ? "Restore" : "Maximize"}
                  aria-label={`${win.maximized ? "Restore" : "Maximize"} ${apps[win.id].name}`}
                  onClick={() => toggleMaximize(win.id)}
                >
                  {win.maximized ? "❐" : "□"}
                </button>
                <button
                  type="button"
                  title="Close"
                  aria-label={`Close ${apps[win.id].name}`}
                  onClick={() => closeApp(win.id)}
                >
                  ×
                </button>
              </div>
            </div>

            <div className={`win-app-body app-${win.id}`}>
              <Suspense fallback={<AppLoading name={apps[win.id].name} />}>
                <AppBody
                  id={win.id}
                  active={isFocused}
                  visible={!win.minimized}
                  initialLink={initialLinks[win.id]}
                  onRoute={handleRoute}
                />
              </Suspense>
            </div>

            {!win.maximized && (
              <div
                className="win-app-resize"
                aria-hidden="true"
                onPointerDown={(e) => startDrag(e, win, "resize")}
                onPointerMove={onDragMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              />
            )}
          </section>
        );
      })}

      <SiteChat />

      <footer className="portal-footer">
        <div>
          <b>barron47.com</b>
        </div>
        <div>
          <Link href="/">Home</Link> |{" "}
          {ids.map((id, i) => (
            <span key={id}>
              {i > 0 && " | "}
              <button
                type="button"
                className="portal-footer-btn"
                onClick={() => openApp(id)}
              >
                {id === "reader" ? "Intercept" : apps[id].name}
              </button>
            </span>
          ))}
          {sessionUser?.role === "admin" && (
            <>
              {" "}| <Link href="/admin">Admin</Link>
            </>
          )}
        </div>
      </footer>
    </div>
  );
}
