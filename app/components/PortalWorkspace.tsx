"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { ChristmasSnow } from "@/app/components/ChristmasSnow";
import PortalIntro from "@/app/components/PortalIntro";
import { PortalBrand } from "@/app/components/PortalBrand";
import { RoleBadge } from "@/app/components/RoleBadge";
import { Showcard } from "@/app/components/Showcard";
import type { RoleBadgeData } from "@/app/lib/roles-store";
import { SiteChat } from "@/app/components/SiteChat";
import { ProfileView } from "@/app/u/[username]/ProfileView";
import { buildDeepLinkSearch, canonicalDeepLinkPath, parseDeepLink, type DeepLinkState } from "@/app/deep-link";
import { getFlagUrl } from "@/app/lib/flags";
import { apps, ids, isDevOnlyApp, type AppId } from "@/app/workspace/apps";
import { Icon } from "@/app/workspace/Icon";
import type { ShowcardSlide } from "@/app/lib/showcard-store";
import { showcardAccentStyle } from "@/app/lib/showcard-theme";

import { restoreWindows, snappedWindowBounds, unsnappedDragHeight, WORKSPACE_STORAGE_KEY, type SnapSide } from "@/app/workspace/persistence";
import { AppLoadingBar } from "@/app/components/AppLoadingBar";
import { RAPTOR_VIDEO_RATIO, resizeRaptorPlayer } from "@/app/multivision/player-size";

// Switch between "rail-logos" (logo menu), "icon-grid" (desktop tiles), or "rail-text" (classic text menu).
const APP_LAUNCHER_MODE: "rail-logos" | "icon-grid" | "rail-text" = "rail-logos";

const APP_ICON_META: Record<
  AppId,
  { logo?: string; icon: Parameters<typeof Icon>[0]["name"]; bg: string; accent: string; shortLabel?: string }
> = {
  reader: {
    logo: "/cartesian-intercept-logo.png",
    icon: "reader",
    bg: "#ffffff",
    accent: "#18181b",
    shortLabel: "Intercept",
  },
  tetris: {
    logo: "/tetris-logo.png",
    icon: "tetris",
    bg: "#121740",
    accent: "#3b82f6",
  },
  highcard: {
    logo: "/highcard-logo-v2.png",
    icon: "highcard",
    bg: "#103022",
    accent: "#facc15",
  },
  typesite: {
    logo: "/typesite/TypeSite-Icon.svg",
    icon: "typesite",
    bg: "#141416",
    accent: "#e51923",
  },
  canvas: {
    logo: "/canvas/canvas-logo.svg",
    icon: "canvas",
    bg: "#202428",
    accent: "#00bfae",
  },
  barrongpt: {
    logo: "/barrongpt/barronGPT-Mark-white.svg",
    icon: "notes",
    bg: "#1f1f22",
    accent: "#a1a1aa",
  },
  dust2dm: {
    logo: "/constant-strike-2-official.png",
    icon: "dust2dm",
    bg: "#1c202a",
    accent: "#f59e0b",
    shortLabel: "CS2 DM",
  },
  iptv: {
    logo: "/univision/univisiontext.png",
    icon: "iptv",
    bg: "#2b0d24",
    accent: "#ff1ea1",
  },
  vig: {
    logo: "/vig/VIG-mark.svg",
    icon: "vig",
    bg: "#101214",
    accent: "#c1fa42",
  },
  multivision: {
    logo: "/multivision/wordmark.svg",
    icon: "multivision",
    bg: "#16171a",
    accent: "#e51923",
  },
  shop: {
    icon: "shop",
    bg: "#000000",
    accent: "#ffffff",
  },
};
const ReaderApp = lazy(() => import("@/app/reader/ReaderApp"));
const TetrisApp = lazy(() => import("@/app/tetris/TetrisApp"));
const HighcardApp = lazy(() => import("@/app/highcard/HighcardApp"));
const TypesiteApp = lazy(() => import("@/app/typesite/TypesiteApp"));
const CanvasApp = lazy(() => import("@/app/canvas/CanvasApp"));
const BarronGptApp = lazy(() => import("@/app/barrongpt/BarronGptApp"));
const DmApp = lazy(() => import("@/app/dm/DmApp"));
const IptvApp = lazy(() => import("@/app/iptv/IptvApp"));
const VigApp = lazy(() => import("@/app/vig/VigApp"));
const MultivisionApp = lazy(() => import("@/app/multivision/MultivisionApp"));
const ShopApp = lazy(() => import("@/app/shop/ShopApp"));

type WinState = {
  id: AppId;
  x: number;
  y: number;
  w: number;
  h: number;
  minimized: boolean;
  maximized: boolean;
  snapSide?: SnapSide;
  restoreBounds?: { x: number; y: number; w: number; h: number };
};

function defaultRect(id: AppId, index: number): Pick<WinState, "x" | "y" | "w" | "h"> {
  const offset = (index % 5) * 26;
  if (id === "tetris") {
    return { x: 240 + offset, y: 88 + offset, w: 540, h: 580 };
  }
  if (id === "highcard" || id === "dust2dm" || id === "iptv" || id === "vig" || id === "multivision") {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const large = id === "dust2dm" || id === "iptv" || id === "vig" || id === "multivision";
    return {
      x: 170 + offset,
      y: 78 + offset,
      w: Math.min(large ? 1120 : 980, Math.max(460, vw - 180)),
      h: Math.min(large ? 700 : 640, Math.max(420, vh - 120)),
    };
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
  visible,
  devMode,
  initialLink,
  onRoute,
}: {
  id: AppId;
  visible: boolean;
  devMode: boolean;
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
    case "tetris":
      return <TetrisApp startPaused />;
    case "highcard":
      return <HighcardApp />;
    case "typesite":
      return <TypesiteApp />;
    case "canvas":
      return <CanvasApp />;
    case "barrongpt":
      return <BarronGptApp />;
    case "dust2dm":
      return <DmApp visible={visible} />;
    case "iptv":
      return <IptvApp />;
    case "vig":
      return <VigApp />;
    case "multivision":
      return <MultivisionApp devMode={devMode} />;
    case "shop":
      return <ShopApp />;
  }
}

const CODEBASE_LOC = 95371;
const HANDWRITTEN_LOC = 121;

function useCountUp(target: number, duration = 2200): number {
  const [displayed, setDisplayed] = useState(0);

  useEffect(() => {
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayed(Math.round(target * eased));
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [target, duration]);

  return displayed;
}

function CodebaseLocTicker() {
  const totalLines = useCountUp(CODEBASE_LOC, 2200);
  const handwrittenLines = useCountUp(HANDWRITTEN_LOC, 2200);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className={`portal-loc-group${mobileOpen ? " is-mobile-open" : ""}`}>
      <button
        type="button"
        className="portal-loc-mobile-tab"
        aria-expanded={mobileOpen}
        aria-label={mobileOpen ? "Collapse codebase ticker" : "Expand codebase ticker"}
        onClick={() => setMobileOpen((prev) => !prev)}
      >
        <span aria-hidden="true">{mobileOpen ? "‹" : "›"}</span>
      </button>

      <div className="portal-loc-ticker" aria-label="barron47 codebase lines of code">
        <div className="portal-loc-top">
          <span className="portal-loc-bullet" aria-hidden="true" />
          <span className="portal-loc-kicker">barron47 codebase:</span>
          <span className="portal-loc-number">{totalLines.toLocaleString("en-US")}</span>
          <span className="portal-loc-unit">LINES</span>
        </div>
        <div className="portal-loc-quote">
          &ldquo;You should be linemaxxing at all times&rdquo; - Dr. Christopher Bourke
        </div>
      </div>

      <div className="portal-loc-ticker portal-loc-ticker-sm" aria-label="hand written lines of code">
        <div className="portal-loc-top">
          <span className="portal-loc-bullet" aria-hidden="true" />
          <span className="portal-loc-kicker">hand written:</span>
          <span className="portal-loc-number">{handwrittenLines.toLocaleString("en-US")}</span>
          <span className="portal-loc-unit">LINES</span>
        </div>
      </div>
    </div>
  );
}

function getDesktopSnapBounds(): { top: number; height: number } {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { top: 58, height: 600 };
  }
  const headerBottom = document.querySelector(".portal-header")?.getBoundingClientRect().bottom;
  const footerTop = document.querySelector(".portal-footer")?.getBoundingClientRect().top;
  const top = Math.max(44, Math.ceil(headerBottom ?? 58));
  const bottom = footerTop && footerTop > top + 240 ? Math.floor(footerTop) : window.innerHeight - 40;
  return { top, height: Math.max(240, bottom - top) };
}

export function PortalWorkspace({ initialApp }: { initialApp?: AppId } = {}) {
  const [windows, setWindows] = useState<WinState[]>([]);
  const [focusId, setFocusId] = useState<AppId | null>(null);
  const [initialLinks, setInitialLinks] = useState<Partial<Record<AppId, DeepLinkState & { key: number }>>>({});
  const [selections, setSelections] = useState<Partial<Record<AppId, DeepLinkState>>>({});
  const [hydrated, setHydrated] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [devMode, setDevMode] = useState(false);
  const [devViewAsAllowed, setDevViewAsAllowed] = useState(false);
  const [devBarHidden, setDevBarHidden] = useState(false);
  const [devPos, setDevPos] = useState<{ x: number; y: number } | null>(null);
  const devDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [assetsReady, setAssetsReady] = useState(false);
  const [frOpen, setFrOpen] = useState(false);
  const [frKind, setFrKind] = useState<"feature" | "bug">("feature");
  const [frEmail, setFrEmail] = useState("");
  const [frMessage, setFrMessage] = useState("");
  const [frBusy, setFrBusy] = useState(false);
  const [frError, setFrError] = useState<string | null>(null);
  const [frSent, setFrSent] = useState(false);
  const [promoSlide, setPromoSlide] = useState(0);
  const [promoPaused, setPromoPaused] = useState(false);
  const [snowEnabled, setSnowEnabled] = useState(true);
  const [snowMode, setSnowMode] = useState<"gentle" | "blizzard">("gentle");
  const [showcardSlides, setShowcardSlides] = useState<ShowcardSlide[]>([]);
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
    customRole?: RoleBadgeData | null;
  } | null>(null);
  const [snapPreview, setSnapPreview] = useState<"left" | "right" | null>(null);
  const [snapBounds, setSnapBounds] = useState<{ top: number; height: number }>({ top: 58, height: 600 });
  const snapZoneRef = useRef<"left" | "right" | null>(null);
  const lastHistoryAppRef = useRef<AppId | null | undefined>(undefined);
  const handlingPopStateRef = useRef(false);
  const dragRef = useRef<{
    id: AppId;
    mode: "move" | "resize";
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    anchorRatio: number;
    unsnapped: boolean;
    videoFrame?: { ratio: number; extraWidth: number; extraHeight: number };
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

  const minimizeAllApps = useCallback(() => {
    setWindows((prev) => prev.map((w) => (w.minimized ? w : { ...w, minimized: true })));
    setFocusId(null);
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

  // Keep floating desktop windows clamped inside the viewport when the browser resizes
  useEffect(() => {
    if (!hydrated) return;
    const clampWindows = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const bounds = getDesktopSnapBounds();
      setSnapBounds((prev) =>
        prev.top === bounds.top && prev.height === bounds.height ? prev : bounds,
      );
      const headerEl = document.querySelector(".portal-header");
      const rootEl = document.querySelector(".portal-root") as HTMLElement | null;
      if (rootEl && headerEl) {
        const headerBottom = Math.ceil(headerEl.getBoundingClientRect().bottom);
        rootEl.style.setProperty("--portal-header-h", `${headerBottom}px`);
      }
      if (vw <= 780) return;
      const { top, height: snapH } = bounds;
      const maxW = Math.max(320, vw - 16);
      const maxH = Math.max(240, snapH);
      setWindows((prev) => {
        let changed = false;
        const next = prev.map((w) => {
          if (w.snapSide) {
            const zone = snappedWindowBounds(w.snapSide, vw, bounds);
            if (w.x === zone.x && w.y === zone.y && w.w === zone.w && w.h === zone.h) return w;
            changed = true;
            return { ...w, ...zone };
          }
          if (w.maximized) return w;
          const clampedW = Math.min(w.w, maxW);
          const clampedH = Math.min(w.h, maxH);
          const maxX = Math.max(0, vw - clampedW);
          const maxY = Math.max(top, vh - clampedH - 40);
          const clampedX = Math.max(0, Math.min(w.x, maxX));
          const clampedY = Math.max(top, Math.min(w.y, maxY));
          if (
            clampedW === w.w &&
            clampedH === w.h &&
            clampedX === w.x &&
            clampedY === w.y
          ) {
            return w;
          }
          changed = true;
          return { ...w, x: clampedX, y: clampedY, w: clampedW, h: clampedH };
        });
        return changed ? next : prev;
      });
    };
    clampWindows();
    window.addEventListener("resize", clampWindows);
    return () => window.removeEventListener("resize", clampWindows);
  }, [hydrated]);

  // Persist local dev bar visibility and allow Alt+D quick toggle
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        if (window.localStorage.getItem("barron47:dev-bar-hidden") === "1") {
          setDevBarHidden(true);
        }
      } catch {
        // ignore storage errors
      }
    }, 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        setDevBarHidden((prev) => {
          const next = !prev;
          try {
            window.localStorage.setItem("barron47:dev-bar-hidden", next ? "1" : "0");
          } catch {
            // ignore storage errors
          }
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // Load current signed-in user session (for header & admin button visibility)
  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => res.json().catch(() => null))
      .then((raw) => {
        const data = raw as {
          authenticated?: boolean;
          devMode?: boolean;
          devViewAsAllowed?: boolean;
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
        setDevViewAsAllowed(Boolean(data?.devViewAsAllowed));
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

  // Load enabled Showcard slides configured in /admin
  useEffect(() => {
    if (!hydrated || !sessionChecked) return;
    const controller = new AbortController();
    fetch("/api/showcard", { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        const data = raw as { slides?: ShowcardSlide[] } | null;
        if (Array.isArray(data?.slides)) setShowcardSlides(data.slides);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [hydrated, sessionChecked, devMode]);

  // Auto-advance Showcard slideshow every 5.5s when not hovered
  useEffect(() => {
    if (!hydrated || promoPaused || showcardSlides.length <= 1) return;
    const id = window.setInterval(
      () => setPromoSlide((s) => (s + 1) % showcardSlides.length),
      5500,
    );
    return () => window.clearInterval(id);
  }, [hydrated, promoPaused, showcardSlides.length]);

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
          restored = restoreWindows(window.localStorage.getItem(WORKSPACE_STORAGE_KEY), ids, window.innerWidth, window.innerHeight, getDesktopSnapBounds()) as WinState[];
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
      if (parsed.snow === "off") setSnowEnabled(false);
      else if (parsed.snow === "gentle" || parsed.snow === "blizzard") setSnowMode(parsed.snow);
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

  // Keep address bar and browser history in sync with the focused open window.
  // Use pushState when opening/switching/closing apps so Back/Forward works
  // (especially on mobile where windows are full screen). Use replaceState for
  // in-app selection changes (e.g. Shelf playback timestamp updates).
  useEffect(() => {
    if (!hydrated) return;
    const activeWin = focusId ? windows.find((w) => w.id === focusId && !w.minimized) : undefined;
    const activeAppId = activeWin?.id ?? null;
    const nextSearch = activeWin
      ? buildDeepLinkSearch(selections[activeWin.id] ?? { app: activeWin.id })
      : "";
    const nextUrl = canonicalDeepLinkPath(window.location.pathname) + nextSearch;
    const currentUrl = window.location.pathname + window.location.search;
    const prevAppId = lastHistoryAppRef.current;

    if (handlingPopStateRef.current) {
      handlingPopStateRef.current = false;
      lastHistoryAppRef.current = activeAppId;
      if (activeAppId === "multivision" && nextUrl !== currentUrl) {
        window.history.replaceState(window.history.state, "", nextUrl);
      }
      return;
    }

    if (nextUrl !== currentUrl) {
      const shouldPush = prevAppId !== undefined && prevAppId !== activeAppId;
      if (shouldPush) {
        window.history.pushState(window.history.state, "", nextUrl);
      } else {
        window.history.replaceState(window.history.state, "", nextUrl);
      }
    }
    lastHistoryAppRef.current = activeAppId;
  }, [hydrated, focusId, windows, selections]);

  // Handle browser Back/Forward navigation across apps and the home desktop
  useEffect(() => {
    if (!hydrated) return;
    const onPopState = () => {
      handlingPopStateRef.current = true;
      const parsed = parseDeepLink(window.location.search);
      const targetId =
        parsed.app && ids.includes(parsed.app as AppId) ? (parsed.app as AppId) : null;

      if (targetId) {
        setWindows((prev) => {
          const existing = prev.find((w) => w.id === targetId);
          if (existing) {
            return [
              ...prev.filter((w) => w.id !== targetId),
              { ...existing, minimized: false },
            ];
          }
          return [
            ...prev,
            { id: targetId, ...defaultRect(targetId, prev.length), minimized: false, maximized: false },
          ];
        });
        if (parsed.movie || parsed.item || parsed.t !== undefined || parsed.play !== undefined) {
          setInitialLinks((prev) => ({
            ...prev,
            [targetId]: { ...parsed, app: targetId, key: (prev[targetId]?.key ?? 0) + 1 },
          }));
          setSelections((prev) => ({ ...prev, [targetId]: { ...parsed, app: targetId } }));
        }
        setFocusId(targetId);
      } else {
        setWindows((prev) => prev.map((w) => (w.minimized ? w : { ...w, minimized: true })));
        setFocusId(null);
      }
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [hydrated]);

  function startDrag(e: ReactPointerEvent<HTMLElement>, win: WinState, mode: "move" | "resize") {
    if (win.maximized || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    focusApp(win.id);
    const frame = e.currentTarget.closest(".win-app");
    const video = mode === "resize" && win.id === "iptv" ? frame?.querySelector("video") : null;
    const bounds = frame?.getBoundingClientRect();
    const theatreWindow = win.id === "multivision" && Boolean(frame?.querySelector(".raptor-root.is-theatre"));
    const raptorPlayer = win.id === "multivision" && (mode === "resize" || (theatreWindow && win.snapSide))
      ? frame?.querySelector(".raptor-player-wrap")
      : null;
    const player = (video ?? raptorPlayer)?.getBoundingClientRect();
    const anchorRatio = Math.max(0.1, Math.min(0.9, (e.clientX - win.x) / Math.max(1, theatreWindow && bounds ? bounds.width : win.w)));
    snapZoneRef.current = null;
    setSnapPreview(null);
    dragRef.current = {
      id: win.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: win.x,
      origY: win.y,
      origW: (raptorPlayer || theatreWindow) && bounds ? bounds.width : win.w,
      origH: (raptorPlayer || theatreWindow) && bounds ? bounds.height : win.h,
      anchorRatio,
      unsnapped: false,
      videoFrame: (video || raptorPlayer) && bounds && player ? {
        ratio: raptorPlayer ? RAPTOR_VIDEO_RATIO : video?.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9,
        extraWidth: bounds.width - player.width,
        extraHeight: bounds.height - player.height,
      } : undefined,
    };
  }

  function onDragMove(e: ReactPointerEvent<HTMLElement>) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.mode === "move" && window.innerWidth > 820) {
      const nextZone: "left" | "right" | null =
        e.clientX <= 18 ? "left" : e.clientX >= window.innerWidth - 18 ? "right" : null;
      if (snapZoneRef.current !== nextZone) {
        snapZoneRef.current = nextZone;
        setSnapPreview(nextZone);
      }
    }
    setWindows((prev) =>
      prev.map((w) => {
        if (w.id !== d.id) return w;
        if (d.mode === "move") {
          if (w.snapSide && !d.unsnapped && Math.hypot(dx, dy) <= 6) return w;
          if (w.restoreBounds && !d.unsnapped && Math.hypot(dx, dy) > 6) {
            let restoredW = w.restoreBounds.w;
            let restoredH = unsnappedDragHeight(d.origH);
            if (d.id === "multivision" && d.videoFrame) {
              // Floating Theatre mode derives its height from the video width.
              // Choose a matching width so the reduced height survives unsnapping.
              const { ratio, extraWidth, extraHeight } = d.videoFrame;
              const size = resizeRaptorPlayer(
                (restoredH - extraHeight) * ratio + extraWidth,
                restoredH, extraWidth, extraHeight,
                window.innerWidth, getDesktopSnapBounds().height,
              );
              restoredW = size.w;
              restoredH = size.h;
            }
            const nextX = Math.max(
              0,
              Math.min(window.innerWidth - 160, Math.round(e.clientX - restoredW * d.anchorRatio)),
            );
            const nextY = Math.max(44, Math.min(window.innerHeight - 90, d.origY + dy));
            d.unsnapped = true;
            d.origX = nextX - dx;
            d.origW = restoredW;
            d.origH = restoredH;
            return {
              ...w,
              x: nextX,
              y: nextY,
              w: restoredW,
              h: restoredH,
              restoreBounds: undefined,
              snapSide: undefined,
            };
          }
          return {
            ...w,
            x: Math.max(0, Math.min(window.innerWidth - 160, d.origX + dx)),
            y: Math.max(44, Math.min(window.innerHeight - 90, d.origY + dy)),
          };
        }
        if (d.videoFrame) {
          const { ratio, extraWidth, extraHeight } = d.videoFrame;
          if (d.id === "multivision") {
            return {
              ...w,
              ...resizeRaptorPlayer(d.origW + dx, d.origH + dy, extraWidth, extraHeight, window.innerWidth, getDesktopSnapBounds().height),
              restoreBounds: undefined,
              snapSide: undefined,
            };
          }
          const targetWidth = d.origW + dx - extraWidth;
          const targetHeight = d.origH + dy - extraHeight;
          // Pick the point on the aspect-ratio line nearest the dragged corner.
          const height = Math.max(
            (targetWidth * ratio + targetHeight) / (ratio * ratio + 1),
            (320 - extraWidth) / ratio,
            240 - extraHeight,
          );
          return {
            ...w,
            w: Math.round(height * ratio + extraWidth),
            h: Math.round(height + extraHeight),
            restoreBounds: undefined,
            snapSide: undefined,
          };
        }
        return {
          ...w,
          w: Math.max(320, d.origW + dx),
          h: Math.max(240, d.origH + dy),
          restoreBounds: undefined,
          snapSide: undefined,
        };
      }),
    );
  }

  function endDrag() {
    const d = dragRef.current;
    const zone = snapZoneRef.current;
    if (d && d.mode === "move" && zone && window.innerWidth > 820) {
      const snapRect = snappedWindowBounds(zone, window.innerWidth, getDesktopSnapBounds());
      setWindows((prev) =>
        prev.map((w) => {
          if (w.id !== d.id) return w;
          const restoreBounds = w.restoreBounds ?? {
            x: d.origX,
            y: d.origY,
            w: d.origW,
            h: d.origH,
          };
          return {
            ...w,
            ...snapRect,
            maximized: false,
            snapSide: zone,
            restoreBounds,
          };
        }),
      );
    }
    dragRef.current = null;
    snapZoneRef.current = null;
    setSnapPreview(null);
  }

  return (
    <div className="portal-root">
      {hydrated && <PortalIntro ready={assetsReady} />}
      {hydrated && snowEnabled && <ChristmasSnow mode={snowMode} />}
      <header className="portal-header">
        <div className="portal-brand-wrap">
          <PortalBrand onClick={minimizeAllApps} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/gifs/terrydavis.gif"
            alt="Terry Davis"
            className="portal-brand-gif"
          />
          <CodebaseLocTicker />
        </div>
        <div className="portal-header-links">
          <button
            type="button"
            onClick={() => setSnowEnabled((prev) => !prev)}
            aria-pressed={snowEnabled}
            title={snowEnabled ? "Hide snow" : "Show snow"}
            style={
              !snowEnabled
                ? {
                    background: "#6d1a2c",
                    color: "#ffffff",
                    borderColor: "#a23049",
                  }
                : undefined
            }
          >
            {snowEnabled ? "❄ SNOW: ON" : "❄ SNOW: OFF"}
          </button>
          <span className="portal-header-sep" aria-hidden="true">|</span>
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
                <RoleBadge role={sessionUser.customRole} size="xs" />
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

      <div className={`portal-page${APP_LAUNCHER_MODE === "icon-grid" ? " has-icon-grid" : ""}`}>
        {APP_LAUNCHER_MODE === "icon-grid" ? (
          <nav className="portal-icon-grid" aria-label="Applications">
            {ids
              .filter((id) => apps[id].section !== "System" && (!isDevOnlyApp(id) || devMode))
              .map((id) => {
                const win = windows.find((w) => w.id === id);
                const meta = APP_ICON_META[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`portal-app-icon${id === "reader" ? " is-light" : ""}${win ? " is-open" : ""}${win?.minimized ? " is-min" : ""}`}
                    style={{
                      ["--app-tile-bg" as string]: meta.bg,
                      ["--app-tile-accent" as string]: meta.accent,
                    }}
                    onClick={() => openApp(id)}
                    title={apps[id].name}
                  >
                    <span className="portal-app-tile">
                      {meta.logo ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={meta.logo}
                          alt=""
                          className={`portal-app-tile-img${id === "vig" ? " is-vig-mark" : ""}`}
                        />
                      ) : (
                        <Icon name={meta.icon} size={26} />
                      )}
                      {isDevOnlyApp(id) && <span className="portal-app-dev">DEV</span>}
                      {win && (
                        <span
                          className={`portal-app-dot${win.minimized ? " min" : ""}`}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="portal-app-label">{meta.shortLabel ?? apps[id].name}</span>
                  </button>
                );
              })}

            <a
              className="portal-app-icon"
              href="https://docs.barron47.com"
              target="_blank"
              rel="noopener noreferrer"
              style={{
                ["--app-tile-bg" as string]: "#18181b",
                ["--app-tile-accent" as string]: "#e4e4e7",
              }}
            >
              <span className="portal-app-tile">
                <Icon name="notes" size={24} />
              </span>
              <span className="portal-app-label">Docs</span>
            </a>

            {sessionChecked && sessionUser?.role === "admin" && (
              <Link
                className="portal-app-icon"
                href="/admin"
                style={{
                  ["--app-tile-bg" as string]: "#2b0d15",
                  ["--app-tile-accent" as string]: "#c95870",
                }}
              >
                <span className="portal-app-tile">
                  <Icon name="admin" size={24} />
                </span>
                <span className="portal-app-label">Admin</span>
              </Link>
            )}
          </nav>
        ) : (
          <aside
            className={`portal-rail${APP_LAUNCHER_MODE === "rail-logos" ? " is-logo-rail" : ""}`}
            aria-label="Utility shortcuts"
          >
            <h2>* Applications *</h2>
            {APP_LAUNCHER_MODE === "rail-logos" ? (
              <div className="portal-rail-logos">
                {ids
                  .filter((id) => apps[id].section !== "System" && (!isDevOnlyApp(id) || devMode))
                  .map((id) => {
                    const win = windows.find((w) => w.id === id);
                    const meta = APP_ICON_META[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`portal-rail-logo-btn${id === "reader" ? " is-light" : ""}${win ? " is-open" : ""}${win?.minimized ? " is-min" : ""}`}
                        style={{
                          ["--app-tile-bg" as string]: meta.bg,
                          ["--app-tile-accent" as string]: meta.accent,
                        }}
                        onClick={() => openApp(id)}
                        data-label={apps[id].name}
                        aria-label={apps[id].name}
                      >
                        {meta.logo ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={meta.logo}
                            alt={apps[id].name}
                            className={`portal-rail-logo-img${id === "vig" ? " is-vig-mark" : ""}`}
                          />
                        ) : (
                          <Icon name={meta.icon} size={20} />
                        )}
                        {isDevOnlyApp(id) && <span className="portal-app-dev">DEV</span>}
                        {win && (
                          <span
                            data-window-app={id}
                            className={`portal-app-dot${win.minimized ? " min" : ""}`}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
              </div>
            ) : (
              <ul>
                <li>
                  &raquo; <Link href="/">Home</Link>
                </li>
                {ids
                  .filter((id) => apps[id].section !== "System" && (!isDevOnlyApp(id) || devMode))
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
                        {isDevOnlyApp(id) && <span className="portal-tag">DEV</span>}
                        {win && (
                          <span
                            data-window-app={id}
                            className={`portal-win-dot${win.minimized ? " min" : ""}`}
                            aria-hidden="true"
                          />
                        )}
                      </li>
                    );
                  })}
              </ul>
            )}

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
                  {sessionUser.role === "admin" && devMode && (
                    <li>
                      &raquo;{" "}
                      <button
                        type="button"
                        className="portal-rail-btn"
                        onClick={() => openApp("shop")}
                      >
                        Shop
                      </button>
                      <span className="portal-tag">DEV</span>
                      {windows.some((w) => w.id === "shop") && (
                        <span
                          data-window-app="shop"
                          className={`portal-app-dot${windows.find((w) => w.id === "shop")?.minimized ? " min" : ""}`}
                          aria-hidden="true"
                        />
                      )}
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
        )}
      </div>

      {/* Floating Window Manager */}
      {windows.map((win, index) => {
        if (win.minimized) return null;
        const isFocused = focusId === win.id;
        return (
          <section
            key={win.id}
            aria-label={apps[win.id].name}
            data-window-app={win.id}
            className={`win-app${isFocused ? " focused" : ""}${win.maximized ? " maximized" : ""}${win.snapSide ? " snapped" : ""}`}
            style={
              win.maximized
                ? {
                    left: 0,
                    top: snapBounds.top,
                    width: "100%",
                    height: snapBounds.height,
                    zIndex: 60 + index,
                  }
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
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M2 8h12" />
                  </svg>
                </button>
                <button
                  type="button"
                  title={win.maximized ? "Restore" : "Maximize"}
                  aria-label={`${win.maximized ? "Restore" : "Maximize"} ${apps[win.id].name}`}
                  onClick={() => toggleMaximize(win.id)}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    {win.maximized ? (
                      <path d="M5.5 5.5v-3h8v8h-3 M2.5 5.5h8v8h-8z" />
                    ) : (
                      <rect x="3" y="3" width="10" height="10" />
                    )}
                  </svg>
                </button>
                <button
                  type="button"
                  title="Close"
                  aria-label={`Close ${apps[win.id].name}`}
                  onClick={() => closeApp(win.id)}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="m3 3 10 10M13 3 3 13" />
                  </svg>
                </button>
              </div>
            </div>

            <div className={`win-app-body app-${win.id}`}>
              <Suspense fallback={win.id === "multivision" ? <AppLoadingBar name="Multivision" logoSrc="/multivision/logo.svg" /> : <AppLoading name={apps[win.id].name} />}>
                <AppBody
                  id={win.id}
                  visible={!win.minimized}
                  devMode={devMode}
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

      {snapPreview && (() => {
        const { top, height } = getDesktopSnapBounds();
        return (
          <div
            className={`win-snap-preview ${snapPreview}`}
            style={{ top, height }}
            aria-hidden="true"
          />
        );
      })()}

      <SiteChat />

      {showcardSlides.length > 0 && (() => {
        const activeIdx = promoSlide % showcardSlides.length;
        const slide = showcardSlides[activeIdx];
        return (
          <aside
            className="portal-hc-toast"
            aria-label="Showcard"
            style={showcardAccentStyle(slide.accentColor)}
            onMouseEnter={() => setPromoPaused(true)}
            onMouseLeave={() => setPromoPaused(false)}
          >
            <Showcard slide={slide} onOpenApp={openApp}>
              {showcardSlides.length > 1 && (
                <div className="portal-hc-toast-nav">
                  <button
                    type="button"
                    aria-label="Previous showcard"
                    onClick={() => setPromoSlide((s) => (s + showcardSlides.length - 1) % showcardSlides.length)}
                  >
                    ‹
                  </button>
                  <div className="portal-hc-toast-dots">
                    {showcardSlides.map((s, i) => (
                      <button
                        key={s.id}
                        type="button"
                        aria-label={`Showcard ${i + 1}`}
                        className={activeIdx === i ? "active" : ""}
                        onClick={() => setPromoSlide(i)}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    aria-label="Next showcard"
                    onClick={() => setPromoSlide((s) => (s + 1) % showcardSlides.length)}
                  >
                    ›
                  </button>
                </div>
              )}
            </Showcard>
          </aside>
        );
      })()}

      <footer className="portal-footer">
        <div className="portal-footer-actions">
          <b className="portal-footer-brand">barron47.com</b>
          <button
            type="button"
            className="portal-footer-btn"
            onClick={() => {
              setFrKind("feature");
              setFrError(null);
              setFrSent(false);
              setFrOpen(true);
            }}
          >
            Feature Request
          </button>
          <button
            type="button"
            className="portal-footer-btn"
            onClick={() => {
              setFrKind("bug");
              setFrError(null);
              setFrSent(false);
              setFrOpen(true);
            }}
          >
            Bug Report
          </button>
        </div>
        <div className="portal-footer-end">
          <div className="portal-footer-credit">
            made by{" "}
            <Link href="/u/barron" style={{ textDecoration: "underline", fontWeight: "bold" }}>
              barron
            </Link>
          </div>
        </div>
      </footer>

      {devViewAsAllowed && devBarHidden && (
        <button
          type="button"
          className="portal-dev-toggle"
          title="Show Local Dev menu (Alt+D)"
          aria-label="Show Local Dev menu"
          onClick={() => {
            setDevBarHidden(false);
            try {
              window.localStorage.setItem("barron47:dev-bar-hidden", "0");
            } catch {
              // ignore storage errors
            }
          }}
        >
          DEV
        </button>
      )}

      {devViewAsAllowed && !devBarHidden && (
        <div
          className="portal-dev-switcher"
          aria-label="Local dev role switcher"
          style={devPos ? { left: devPos.x, top: devPos.y, bottom: "auto" } : undefined}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            const rect = e.currentTarget.getBoundingClientRect();
            e.currentTarget.setPointerCapture(e.pointerId);
            devDragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origX: rect.left,
              origY: rect.top,
            };
          }}
          onPointerMove={(e) => {
            const d = devDragRef.current;
            if (!d) return;
            const x = Math.max(0, Math.min(window.innerWidth - 180, d.origX + (e.clientX - d.startX)));
            const y = Math.max(0, Math.min(window.innerHeight - 36, d.origY + (e.clientY - d.startY)));
            setDevPos({ x, y });
          }}
          onPointerUp={() => {
            devDragRef.current = null;
          }}
          onPointerCancel={() => {
            devDragRef.current = null;
          }}
        >
          <span className="portal-dev-label" title="Drag to move">LOCAL DEV</span>
          {(["guest", "t1", "t2", "admin"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`portal-dev-btn${
                (mode === "guest" && !sessionUser) ||
                (mode === "admin" && sessionUser?.role === "admin") ||
                (mode === "t1" && sessionUser?.username === "dev-t1") ||
                (mode === "t2" && sessionUser?.username === "dev-t2")
                  ? " active"
                  : ""
              }`}
              onClick={() => {
                void fetch("/api/dev/view-as", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ mode }),
                }).then((res) => {
                  if (res.ok) window.location.reload();
                });
              }}
            >
              {mode === "guest" ? "Guest" : mode.toUpperCase()}
            </button>
          ))}
          <button
            type="button"
            className="portal-dev-btn"
            title="Replay intro animation"
            onClick={() => window.dispatchEvent(new Event("barron47:replay-intro"))}
          >
            Intro
          </button>
          <button
            type="button"
            className="portal-dev-btn portal-dev-hide"
            title="Hide Local Dev menu (Alt+D to restore)"
            aria-label="Hide Local Dev menu"
            onClick={() => {
              setDevBarHidden(true);
              try {
                window.localStorage.setItem("barron47:dev-bar-hidden", "1");
              } catch {
                // ignore storage errors
              }
            }}
          >
            ×
          </button>
        </div>
      )}

      {frOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={frKind === "bug" ? "Bug Report" : "Feature Request"}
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
              <span>{frKind === "bug" ? "Bug Report" : "Feature Request"}</span>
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
                  Sign in or create an account to submit a feature request.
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
                      kind: frKind,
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
