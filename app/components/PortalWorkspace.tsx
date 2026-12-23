"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { ActivityTicker } from "@/app/components/ActivityTicker";
import { AppLoadingBar } from "@/app/components/AppLoadingBar";
import { PortalBrand } from "@/app/components/PortalBrand";
import { SiteChat } from "@/app/components/SiteChat";
import { ProfileView } from "@/app/u/[username]/ProfileView";
import { buildDeepLinkSearch, parseDeepLink, type DeepLinkState } from "@/app/deep-link";
import { getFlagUrl } from "@/app/lib/flags";
import { apps, ids, isDevOnlyApp, type AppId } from "@/app/workspace/apps";

import { restoreWindows, WORKSPACE_STORAGE_KEY } from "@/app/workspace/persistence";

const ReaderApp = lazy(() => import("@/app/reader/ReaderApp"));
const ShelfApp = lazy(() => import("@/app/shelf/ShelfApp"));
const NewsApp = lazy(() => import("@/app/news/NewsApp"));
const TetrisApp = lazy(() => import("@/app/tetris/TetrisApp"));
const TypesiteApp = lazy(() => import("@/app/typesite/TypesiteApp"));
const CanvasApp = lazy(() => import("@/app/canvas/CanvasApp"));
const BarronGptApp = lazy(() => import("@/app/barrongpt/BarronGptApp"));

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
    case "barrongpt":
      return <BarronGptApp />;
  }
}

export function PortalWorkspace({ initialApp }: { initialApp?: AppId } = {}) {
  const [windows, setWindows] = useState<WinState[]>([]);
  const [focusId, setFocusId] = useState<AppId | null>(null);
  const [initialLinks, setInitialLinks] = useState<Partial<Record<AppId, DeepLinkState & { key: number }>>>({});
  const [selections, setSelections] = useState<Partial<Record<AppId, DeepLinkState>>>({});
  const [hydrated, setHydrated] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [devMode, setDevMode] = useState(false);
  const [assetsReady, setAssetsReady] = useState(false);
  const [frOpen, setFrOpen] = useState(false);
  const [frEmail, setFrEmail] = useState("");
  const [frMessage, setFrMessage] = useState("");
  const [frBusy, setFrBusy] = useState(false);
  const [frError, setFrError] = useState<string | null>(null);
  const [frSent, setFrSent] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);
  const [profilePopup, setProfilePopup] = useState<string | null>(null);
  const [profileWinPos, setProfileWinPos] = useState<{ x: number; y: number; min: boolean }>({
    x: 240,
    y: 96,
    min: false,
  });
  const profileDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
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
          devMode?: boolean;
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
        setDevMode(Boolean(data?.authenticated && data?.user?.role === "admin" && data?.devMode));
      })
      .catch(() => {})
      .finally(() => setSessionChecked(true));
  }, []);

  // Wait until session state and initial home images are loaded before revealing the page
  useEffect(() => {
    if (!sessionChecked || assetsReady) return;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      setAssetsReady(true);
    };
    const timer = window.setTimeout(finish, 1200);
    const frame = window.requestAnimationFrame(() => {
      const imgs = Array.from(document.querySelectorAll(".portal-root img"));
      const pending = imgs.filter((img) => !(img as HTMLImageElement).complete);
      if (pending.length === 0) {
        finish();
        return;
      }
      let remaining = pending.length;
      const onSettled = () => {
        remaining -= 1;
        if (remaining <= 0) finish();
      };
      for (const img of pending) {
        img.addEventListener("load", onSettled, { once: true });
        img.addEventListener("error", onSettled, { once: true });
      }
    });
    return () => {
      done = true;
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
    };
  }, [sessionChecked, assetsReady]);

  // Open any /u/<username> link clicked inside the portal as a popout window
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank") return;
      const href = anchor.getAttribute("href") || "";
      let pathname = href;
      if (/^https?:\/\//i.test(href)) {
        try {
          const parsed = new URL(href);
          if (parsed.origin !== window.location.origin) return;
          pathname = parsed.pathname;
        } catch {
          return;
        }
      }
      if (!pathname.startsWith("/u/")) return;
      const rawUser = pathname.slice(3).split(/[?#]/)[0];
      if (!rawUser) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        const nextUser = decodeURIComponent(rawUser);
        setProfilePopup(nextUser);
        setProfileWinPos((p) => ({
          x: p.x || Math.max(24, Math.round((window.innerWidth - 440) / 2)),
          y: p.y || 96,
          min: false,
        }));
      } catch {
        setProfilePopup(rawUser);
        setProfileWinPos((p) => ({ ...p, min: false }));
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Show the barronGPT launch popup once on the home page until dismissed
  useEffect(() => {
    if (!assetsReady || initialApp) return;
    try {
      if (window.localStorage.getItem("barron47-promo-barrongpt-v1") === "dismissed") return;
    } catch {
      // ignore storage errors
    }
    const timer = window.setTimeout(() => setPromoOpen(true), 200);
    return () => window.clearTimeout(timer);
  }, [assetsReady, initialApp]);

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
      let restored: WinState[] = [];
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (!targetId || navigation?.type === "reload") {
        try {
          restored = restoreWindows(window.localStorage.getItem(WORKSPACE_STORAGE_KEY), ids, window.innerWidth, window.innerHeight) as WinState[];
        } catch { /* Storage may be unavailable. */ }
      }
      if (targetId) {
        const effectiveLink: DeepLinkState =
          parsed.app === targetId ? parsed : { ...parsed, app: targetId };
        setInitialLinks({ [targetId]: { ...effectiveLink, key: 1 } });
        setSelections({ [targetId]: effectiveLink });
        setWindows(restored.some((win) => win.id === targetId)
          ? restored
          : [...restored, { id: targetId, ...defaultRect(targetId, 0), minimized: false, maximized: false }]);
        setFocusId(targetId);
      } else {
        setWindows(restored);
        setFocusId(restored.filter((win) => !win.minimized).at(-1)?.id ?? null);
      }
      setHydrated(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [initialApp]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(windows)); }
      catch { /* Keep the desktop usable when storage is unavailable. */ }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [hydrated, windows]);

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
      {!assetsReady && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 200,
            background: "#ffffff",
          }}
        >
          <AppLoadingBar name="barron47" />
        </div>
      )}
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
          {!sessionChecked ? null : sessionUser ? (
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
                <Link href={sessionUser.username ? `/u/${encodeURIComponent(sessionUser.username)}` : "/account"}>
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
              {sessionUser.role === "admin" && devMode && (
                <>
                  <span className="portal-header-sep" aria-hidden="true">|</span>
                  <Link
                    href="/admin"
                    title="Development Mode is active"
                    style={{
                      background: "#6d1a2c",
                      color: "#ffffff",
                      borderColor: "#a23049",
                    }}
                  >
                    DEV
                  </Link>
                </>
              )}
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
              <span className="portal-header-sep" aria-hidden="true">|</span>
              <Link href="/signup">
                <span className="portal-auth-full">CREATE ACCOUNT</span>
                <span className="portal-auth-short">SIGN UP</span>
              </Link>
            </>
          )}
        </div>
      </header>

      <ActivityTicker />

      <div className="portal-page">
        <aside className="portal-rail" aria-label="Utility shortcuts">
          <h2>* Applications *</h2>
          <ul>
            <li>
              &raquo; <Link href="/">Home</Link>
            </li>
            {ids
              .filter((id) => !isDevOnlyApp(id) || devMode)
              .map((id) => {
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
                    {isDevOnlyApp(id) && <span className="portal-tag">DEV</span>}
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
            {!sessionChecked ? null : sessionUser ? (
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
        <div style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
          <b>barron47.com</b>
          <button
            type="button"
            className="portal-footer-btn"
            onClick={() => {
              setFrError(null);
              setFrSent(false);
              setFrOpen(true);
            }}
          >
            Get in Touch
          </button>
        </div>
        <div>
          <Link href="/u/barron" style={{ textDecoration: "none", fontWeight: "bold" }}>
            made by barron
          </Link>
        </div>
      </footer>

      {frOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Get in Touch"
          onClick={() => {
            if (!frBusy) setFrOpen(false);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 120,
            background: "rgba(0, 0, 0, 0.55)",
            display: "grid",
            placeItems: "center",
            padding: "16px",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: "380px",
              background: "#f8f8fa",
              border: "2px solid #4a0f1c",
              boxShadow: "0 12px 32px rgba(0,0,0,0.38)",
              overflow: "hidden",
              fontFamily: "Tahoma, Verdana, Arial, sans-serif",
              color: "#000000",
            }}
          >
            <div
              style={{
                background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
                color: "#ffffff",
                fontWeight: "bold",
                fontSize: "12px",
                padding: "7px 10px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span>Get in Touch</span>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setFrOpen(false)}
                style={{
                  background: "transparent",
                  border: 0,
                  color: "#ffffff",
                  fontWeight: "bold",
                  fontSize: "14px",
                  cursor: "pointer",
                  lineHeight: 1,
                  padding: 0,
                }}
              >
                ×
              </button>
            </div>

            {frSent ? (
              <div style={{ padding: "16px", display: "grid", gap: "12px", fontSize: "12px" }}>
                <p style={{ margin: 0, fontWeight: "bold", color: "#065f46" }}>
                  Sent! Thanks for the feedback.
                </p>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setFrOpen(false);
                      setFrSent(false);
                    }}
                    style={{
                      padding: "4px 12px",
                      border: "1px solid #404040",
                      background: "linear-gradient(180deg, #ffffff 0%, #d4d0c8 100%)",
                      fontWeight: "bold",
                      cursor: "pointer",
                      fontSize: "11px",
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : !sessionUser?.username ? (
              <div style={{ padding: "16px", display: "grid", gap: "12px", fontSize: "12px" }}>
                <p style={{ margin: 0 }}>
                  Sign in or create an account to get in touch.
                </p>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={() => setFrOpen(false)}
                    style={{
                      padding: "4px 10px",
                      border: "1px solid #404040",
                      background: "linear-gradient(180deg, #ffffff 0%, #d4d0c8 100%)",
                      fontWeight: "bold",
                      cursor: "pointer",
                      fontSize: "11px",
                    }}
                  >
                    Cancel
                  </button>
                  <Link
                    href="/signup"
                    style={{
                      padding: "4px 10px",
                      border: "1px solid #404040",
                      background: "linear-gradient(180deg, #ffffff 0%, #d4d0c8 100%)",
                      color: "#000000",
                      textDecoration: "none",
                      fontWeight: "bold",
                      fontSize: "11px",
                    }}
                  >
                    Create Account
                  </Link>
                  <Link
                    href="/login"
                    style={{
                      padding: "4px 12px",
                      border: "1px solid #4a0f1c",
                      background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
                      color: "#ffffff",
                      textDecoration: "none",
                      fontWeight: "bold",
                      fontSize: "11px",
                    }}
                  >
                    Sign In
                  </Link>
                </div>
              </div>
            ) : (
              <form
                style={{ padding: "14px", display: "grid", gap: "9px", fontSize: "12px" }}
                onSubmit={(e) => {
                  e.preventDefault();
                  setFrBusy(true);
                  setFrError(null);
                  void fetch("/api/feature-request", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      email: frEmail,
                      message: frMessage,
                    }),
                  })
                    .then(async (res) => {
                      const data = (await res.json().catch(() => ({}))) as { error?: string };
                      if (!res.ok) {
                        setFrError(data.error || "Could not send request.");
                        return;
                      }
                      setFrSent(true);
                      setFrEmail("");
                      setFrMessage("");
                    })
                    .catch(() => setFrError("Network error. Please try again."))
                    .finally(() => setFrBusy(false));
                }}
              >
                <div style={{ fontSize: "11px", fontWeight: "bold" }}>
                  From: <span style={{ color: "#6d1a2c" }}>{sessionUser.username}</span>
                </div>

                <label style={{ display: "grid", gap: "3px", fontWeight: "bold", fontSize: "11px" }}>
                  Email for reply (optional)
                  <input
                    type="email"
                    maxLength={120}
                    value={frEmail}
                    onChange={(e) => setFrEmail(e.target.value)}
                    style={{
                      padding: "5px 7px",
                      border: "1px solid #a87b86",
                      background: "#ffffff",
                      color: "#000000",
                      fontSize: "12px",
                    }}
                  />
                </label>

                <label style={{ display: "grid", gap: "3px", fontWeight: "bold", fontSize: "11px" }}>
                  Message
                  <textarea
                    required
                    minLength={5}
                    maxLength={2000}
                    rows={4}
                    value={frMessage}
                    onChange={(e) => setFrMessage(e.target.value)}
                    style={{
                      padding: "5px 7px",
                      border: "1px solid #a87b86",
                      background: "#ffffff",
                      color: "#000000",
                      fontSize: "12px",
                      fontFamily: "inherit",
                      resize: "vertical",
                    }}
                  />
                </label>

                {frError && (
                  <p role="alert" style={{ margin: 0, color: "#991b1b", fontSize: "11px", fontWeight: "bold" }}>
                    {frError}
                  </p>
                )}

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "2px" }}>
                  <button
                    type="button"
                    disabled={frBusy}
                    onClick={() => setFrOpen(false)}
                    style={{
                      padding: "4px 10px",
                      border: "1px solid #404040",
                      background: "linear-gradient(180deg, #ffffff 0%, #d4d0c8 100%)",
                      fontWeight: "bold",
                      cursor: "pointer",
                      fontSize: "11px",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={frBusy}
                    style={{
                      padding: "4px 12px",
                      border: "1px solid #4a0f1c",
                      background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
                      color: "#ffffff",
                      fontWeight: "bold",
                      cursor: frBusy ? "wait" : "pointer",
                      fontSize: "11px",
                    }}
                  >
                    {frBusy ? "Sending…" : "Send"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {promoOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Introducing barronGPT"
          onClick={() => {
            setPromoOpen(false);
            try {
              window.localStorage.setItem("barron47-promo-barrongpt-v1", "dismissed");
            } catch {
              // ignore storage errors
            }
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 130,
            background: "rgba(0, 0, 0, 0.72)",
            display: "grid",
            placeItems: "center",
            padding: "16px",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: "420px",
              background: "#111111",
              color: "#ffffff",
              border: "2px solid #6d1a2c",
              boxShadow: "0 20px 60px rgba(0, 0, 0, 0.7)",
              overflow: "hidden",
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
            }}
          >
            <div
              style={{
                background: "#000000",
                borderBottom: "3px solid #6d1a2c",
                padding: "9px 12px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span
                style={{
                  fontSize: "10px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  background: "#6d1a2c",
                  color: "#ffffff",
                  padding: "2px 7px",
                }}
              >
                NEW RELEASE
              </span>
              <button
                type="button"
                aria-label="Close popup"
                onClick={() => {
                  setPromoOpen(false);
                  try {
                    window.localStorage.setItem("barron47-promo-barrongpt-v1", "dismissed");
                  } catch {
                    // ignore storage errors
                  }
                }}
                style={{
                  background: "transparent",
                  border: 0,
                  color: "#d4d4d8",
                  fontSize: "18px",
                  fontWeight: 700,
                  lineHeight: 1,
                  cursor: "pointer",
                  padding: "0 2px",
                }}
              >
                ×
              </button>
            </div>

            <div style={{ padding: "26px 24px 24px", display: "grid", gap: "14px", textAlign: "center", justifyItems: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/docslogos/b-mark-white.png"
                alt="barronGPT"
                style={{ height: "26px", width: "auto", display: "block" }}
              />
              <h2 style={{ margin: 0, fontSize: "26px", fontWeight: 700, letterSpacing: "-0.02em", color: "#ffffff" }}>
                Meet barronGPT
              </h2>
              <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.5, color: "#d4d4d8", maxWidth: "330px" }}>
                Now live on barron47.com
              </p>
              <div style={{ display: "flex", gap: "10px", marginTop: "4px", flexWrap: "wrap", justifyContent: "center" }}>
                <button
                  type="button"
                  onClick={() => {
                    setPromoOpen(false);
                    try {
                      window.localStorage.setItem("barron47-promo-barrongpt-v1", "dismissed");
                    } catch {
                      // ignore storage errors
                    }
                    openApp("barrongpt");
                  }}
                  style={{
                    padding: "9px 20px",
                    background: "#ffffff",
                    color: "#000000",
                    border: "1px solid #ffffff",
                    fontWeight: 700,
                    fontSize: "12px",
                    cursor: "pointer",
                  }}
                >
                  Open barronGPT
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPromoOpen(false);
                    try {
                      window.localStorage.setItem("barron47-promo-barrongpt-v1", "dismissed");
                    } catch {
                      // ignore storage errors
                    }
                  }}
                  style={{
                    padding: "9px 16px",
                    background: "transparent",
                    color: "#d4d4d8",
                    border: "1px solid #3f3f46",
                    fontWeight: 600,
                    fontSize: "12px",
                    cursor: "pointer",
                  }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {profilePopup && (
        <section
          aria-label={`${profilePopup}'s profile`}
          className="win-app focused"
          style={
            profileWinPos.min
              ? {
                  left: Math.max(12, profileWinPos.x),
                  top: Math.max(12, profileWinPos.y),
                  width: 240,
                  height: "auto",
                  zIndex: 85,
                }
              : {
                  left: Math.max(0, profileWinPos.x),
                  top: Math.max(0, profileWinPos.y),
                  width: 440,
                  maxWidth: "calc(100vw - 16px)",
                  maxHeight: "calc(100dvh - 32px)",
                  zIndex: 85,
                }
          }
        >
          <div
            className="win-app-title"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest("button")) return;
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              profileDragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origX: profileWinPos.x,
                origY: profileWinPos.y,
              };
            }}
            onPointerMove={(e) => {
              const d = profileDragRef.current;
              if (!d) return;
              const nextX = Math.max(0, Math.min(window.innerWidth - 120, d.origX + (e.clientX - d.startX)));
              const nextY = Math.max(0, Math.min(window.innerHeight - 48, d.origY + (e.clientY - d.startY)));
              setProfileWinPos((p) => ({ ...p, x: Math.round(nextX), y: Math.round(nextY) }));
            }}
            onPointerUp={() => {
              profileDragRef.current = null;
            }}
            onPointerCancel={() => {
              profileDragRef.current = null;
            }}
          >
            <span>Profile — {profilePopup}</span>
            <div className="win-app-controls">
              <button
                type="button"
                title={profileWinPos.min ? "Restore" : "Minimize"}
                aria-label={profileWinPos.min ? "Restore profile" : "Minimize profile"}
                onClick={() => setProfileWinPos((p) => ({ ...p, min: !p.min }))}
              >
                {profileWinPos.min ? "+" : "_"}
              </button>
              <button
                type="button"
                title="Close"
                aria-label="Close profile"
                onClick={() => setProfilePopup(null)}
              >
                ×
              </button>
            </div>
          </div>
          {!profileWinPos.min && (
            <div className="win-app-body" style={{ overflowY: "auto" }}>
              <ProfileView username={profilePopup} embedded />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
