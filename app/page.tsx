"use client";

/* eslint-disable @next/next/no-img-element -- The portal uses local self-hosted reference assets directly. */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cascadeWindows,
  clampDragPosition,
  detectSnapZone,
  fitIconPosition,
  fitWindow,
  isFullHeightWindow,
  parseWorkspaceState,
  raiseWindow,
  resizeWindow,
  snapWindow,
  tileWindows,
  unsnapWindow,
  type DesktopPrefs,
  type IconPosition,
  type ResizeEdge,
  type SnapZone,
  type WindowState,
} from "./window-state";
import { catAscii, catBlinkAscii } from "./cat-ascii";
import TetrisApp from "./tetris/TetrisApp";
import NewsApp, { type NewsDeepLink, type NewsRouteState } from "./news/NewsApp";
import XmasApp from "./xmas/XmasApp";
import { getChristmasCountdown } from "./xmas/countdown";
import {
  buildDeepLinkSearch,
  buildDeepLinkUrl,
  parseDeepLink,
  type DeepLinkAppId,
  type DeepLinkState,
} from "./deep-link";
import {
  createSnowDrift,
  depositSnowflake,
  drawSnowDrift,
  getSnowSurfaceY,
  resizeSnowDrift,
  stepSnowDrift,
  type SnowMode,
} from "./snow-drift";
import ShelfApp, { type ShelfDeepLink, type ShelfRouteState } from "./shelf/ShelfApp";
import ReaderApp, { type ReaderDeepLink, type ReaderRouteState } from "./reader/ReaderApp";

type AppId = DeepLinkAppId;

type DragState = {
  id: AppId;
  dx: number;
  dy: number;
  startX: number;
  startY: number;
  anchorRatio: number;
  offsetY: number;
  unsnapPending: boolean;
  pointerId: number;
};

type ResizeState = {
  id: AppId;
  edge: ResizeEdge;
  startX: number;
  startY: number;
  origin: WindowState;
  pointerId: number;
};

type IconDragState = {
  id: AppId;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  pointerId: number;
  moved: boolean;
};

type ContextMenuState = {
  x: number;
  y: number;
};

const WORKSPACE_STORAGE_KEY = "barron47-workspace-v1";
const RESIZE_EDGES: readonly ResizeEdge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
// Temporary minimal mode: flip to false to restore apps, taskbar, lights, cat, etc.
const BLIZZARD_ONLY_MODE = true;

const apps: Array<{
  id: AppId;
  name: string;
  code: string;
}> = [
  { id: "shelf", name: "Shelf", code: "SHF" },
  { id: "reader", name: "The Cartesian Intercept", code: "TCI" },
  { id: "news", name: "News", code: "NWS" },
  { id: "tetris", name: "Tetris", code: "TET" },
  { id: "xmas", name: "Christmas", code: "DEC" },
];

const initialWindows: Record<AppId, WindowState> = {
  shelf: {
    open: false,
    minimized: false,
    maximized: false,
    x: 108,
    y: 30,
    width: 920,
    height: 620,
    z: 20,
  },
  reader: {
    open: false,
    minimized: false,
    maximized: false,
    x: 140,
    y: 36,
    width: 860,
    height: 600,
    z: 21,
  },
  tetris: {
    open: false,
    minimized: false,
    maximized: false,
    x: 280,
    y: 36,
    width: 510,
    height: 544,
    z: 18,
  },
  news: {
    open: false,
    minimized: false,
    maximized: false,
    x: 110,
    y: 32,
    width: 720,
    height: 580,
    z: 19,
  },
  xmas: {
    open: false,
    minimized: false,
    maximized: false,
    x: 560,
    y: 44,
    width: 430,
    height: 500,
    z: 22,
  },
};

const initialIcons: Record<AppId, IconPosition> = {
  shelf: { x: 16, y: 16 },
  reader: { x: 16, y: 108 },
  news: { x: 16, y: 200 },
  tetris: { x: 16, y: 292 },
  xmas: { x: 102, y: 16 },
};

const initialPrefs: DesktopPrefs = {
  scanlines: false,
  grid: true,
};

const wallpaperAscii = String.raw`
                                 .#########################################*+:.                     
                                -@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@%.                 
                               :################################@@@@@@@@@@@@@@@@@@@                 
                                                                :@@@@@@@@@@@@@@@@-                  
                             @@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@#:                      
                           .@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@#.                     
                          :@@@@@@@@@@@@@@@@:                  .@@@@@@@@@@@@@@@@%                    
                         +@@@@@@@@@@@@@@@@%##################%@@@@@@@@@@@@@@@@%.                    
                        %@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@+:                       
                       +##########################################**+-.                             



    *@@@:                                                                                           
    %@@@                                                                           ###*.+##########:
   :@@@* .---.       .--=--     ...  .-: ...  .--    :-=-:     ...   ---:        *@@@@%.@@@@@@@@@@@.
   #@@@#@@@@@@@:  .@@@@@@@@@@. #@@@+@@@+%@@@+@@@+ -@@@@@@@@@. .@@@+@@@@@@@-    -@@@@@@=       *@@%  
  .@@@@%.  +@@@@ :@@@*   =@@@-.@@@@@@**-@@@@@@**-@@@@:  :@@@@ +@@@@-  #@@@*   %@@-*@@@      .@@@-   
  =@@@=     %@@@.       =@@@@.-@@@#    +@@@%    @@@%     +@@@.%@@%    :@@@= +@@#  @@@*     -@@@:    
  #@@@      @@@@ =@@@@@@@@@@@ *@@@.    #@@@.   -@@@:     #@@@ @@@*    #@@@-@@@%##%@@@%#:  *@@@.     
 .@@@@     *@@@:#@@@:   .@@@* @@@%     @@@#    +@@@.    :@@@**@@@.    @@@#=@@@@@@@@@@@@. #@@@.      
 *@@@@#=-+@@@@=.@@@@.  +@@@@.=@@@.    *@@@.    .@@@@+-=%@@@+ @@@#    =@@@:       @@@*   *@@@:       
.@@@*%@@@@@@#   +@@@@@@%@@@@ @@@@     @@@@      .%@@@@@@@#  -@@@-    #@@@       =@@@.  =@@@+        
`;

export default function Home() {
  const [windows, setWindows] = useState<Record<AppId, WindowState>>(initialWindows);
  const [icons, setIcons] = useState<Record<AppId, IconPosition>>(initialIcons);
  const [prefs, setPrefs] = useState<DesktopPrefs>(initialPrefs);
  const [snowMode, setSnowMode] = useState<SnowMode>(BLIZZARD_ONLY_MODE ? "blizzard" : "gentle");
  const [hydrated, setHydrated] = useState(false);

  const cycleSnow = useCallback(() => {
    setSnowMode((current) =>
      current === "gentle" ? "blizzard" : current === "blizzard" ? "off" : "gentle",
    );
  }, []);

  const focusRequest = useRef<AppId | null>(null);
  const suppressIconClick = useRef<AppId | null>(null);
  const windowsRef = useRef(windows);
  const iconsRef = useRef(icons);

  useEffect(() => {
    windowsRef.current = windows;
  }, [windows]);

  useEffect(() => {
    iconsRef.current = icons;
  }, [icons]);

  const [drag, setDrag] = useState<DragState | null>(null);
  const [resize, setResize] = useState<ResizeState | null>(null);
  const [iconDrag, setIconDrag] = useState<IconDragState | null>(null);
  const [snapPreview, setSnapPreview] = useState<SnapZone | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [shelfLink, setShelfLink] = useState<ShelfDeepLink | null>(null);
  const [readerLink, setReaderLink] = useState<ReaderDeepLink | null>(null);
  const [newsLink, setNewsLink] = useState<NewsDeepLink | null>(null);
  const [shelfRoute, setShelfRoute] = useState<ShelfRouteState>({});
  const [readerRoute, setReaderRoute] = useState<ReaderRouteState>({});
  const [newsRoute, setNewsRoute] = useState<NewsRouteState>({});
  const [copiedWindowId, setCopiedWindowId] = useState<AppId | null>(null);

  // Hydrate persisted workspace + URL deep link on mount to avoid SSR hydration mismatches.
  useEffect(() => {
    if (BLIZZARD_ONLY_MODE) {
      return;
    }
    let cancelled = false;
    const frame = window.requestAnimationFrame(() => {
      if (cancelled) return;
      const link = parseDeepLink(window.location.search);
      try {
        const saved = parseWorkspaceState(window.localStorage.getItem(WORKSPACE_STORAGE_KEY), {
          windows: initialWindows,
          icons: initialIcons,
          prefs: initialPrefs,
        });
        let fittedWindows = { ...saved.windows };
        const fittedIcons = { ...saved.icons };
        for (const app of apps) {
          fittedWindows[app.id] = fitWindow(fittedWindows[app.id], window.innerWidth, window.innerHeight);
          fittedIcons[app.id] = fitIconPosition(fittedIcons[app.id], window.innerWidth, window.innerHeight, 1);
        }
        if (link.app) {
          fittedWindows = raiseWindow(
            {
              ...fittedWindows,
              [link.app]: fitWindow(
                { ...fittedWindows[link.app], open: true, minimized: false },
                window.innerWidth,
                window.innerHeight,
              ),
            },
            link.app,
          );
          focusRequest.current = link.app;
        }
        setWindows(fittedWindows);
        setIcons(fittedIcons);
        setPrefs(saved.prefs);
      } catch {
        if (link.app) {
          setWindows((current) =>
            raiseWindow(
              {
                ...current,
                [link.app!]: fitWindow(
                  { ...current[link.app!], open: true, minimized: false },
                  window.innerWidth,
                  window.innerHeight,
                ),
              },
              link.app!,
            ),
          );
        }
      } finally {
        if (link.app === "shelf" && link.movie) {
          setShelfLink({ movie: link.movie, play: link.play, t: link.t, key: 1 });
          setShelfRoute({ movieId: link.movie, playing: link.play, currentTime: link.t });
        } else if (link.app === "reader" && link.item) {
          setReaderLink({ item: link.item, key: 1 });
          setReaderRoute({ itemId: link.item });
        } else if (link.app === "news" && (link.channel || link.cat)) {
          setNewsLink({ channel: link.channel, cat: link.cat, key: 1 });
          setNewsRoute({ channelId: link.channel, category: link.cat });
        }
        if (link.snow) {
          setSnowMode(link.snow);
        }
        setHydrated(true);
      }
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, []);

  // Handle browser Back/Forward deep-link changes.
  useEffect(() => {
    if (BLIZZARD_ONLY_MODE) return;
    const onPopState = () => {
      const link = parseDeepLink(window.location.search);
      const stamp = Date.now();
      if (link.snow) setSnowMode(link.snow);
      if (link.app) {
        focusRequest.current = link.app;
        setWindows((current) =>
          raiseWindow(
            {
              ...current,
              [link.app!]: fitWindow(
                { ...current[link.app!], open: true, minimized: false },
                window.innerWidth,
                window.innerHeight,
              ),
            },
            link.app!,
          ),
        );
        if (link.app === "shelf" && link.movie) {
          setShelfLink({ movie: link.movie, play: link.play, t: link.t, key: stamp });
          setShelfRoute({ movieId: link.movie, playing: link.play, currentTime: link.t });
        } else if (link.app === "reader" && link.item) {
          setReaderLink({ item: link.item, key: stamp });
          setReaderRoute({ itemId: link.item });
        } else if (link.app === "news" && (link.channel || link.cat)) {
          setNewsLink({ channel: link.channel, cat: link.cat, key: stamp });
          setNewsRoute({ channelId: link.channel, category: link.cat });
        }
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Debounce workspace persistence after hydration.
  useEffect(() => {
    if (BLIZZARD_ONLY_MODE || !hydrated) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          WORKSPACE_STORAGE_KEY,
          JSON.stringify({
            windows,
            icons,
            prefs,
          }),
        );
      } catch {
        /* Ignore storage quota or privacy restrictions. */
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [hydrated, windows, icons, prefs]);

  useEffect(() => {
    if (startOpen) document.querySelector<HTMLButtonElement>("#start-menu button")?.focus();
  }, [startOpen]);

  const openPalette = useCallback(() => {
    setStartOpen(false);
    setContextMenu(null);
    setPaletteQuery("");
    setPaletteIndex(0);
    setPaletteOpen(true);
  }, []);

  useEffect(() => {
    if (!paletteOpen) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("command-palette-input")?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [paletteOpen]);

  useEffect(() => {
    if (focusRequest.current) {
      const target =
        focusRequest.current === "tetris"
          ? "tetris-root"
          : `window-${focusRequest.current}`;
      document.getElementById(target)?.focus();
      focusRequest.current = null;
    }
  }, [windows]);

  // Global Cmd+K / Ctrl+K shortcut for the command palette.
  useEffect(() => {
    if (BLIZZARD_ONLY_MODE) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setStartOpen(false);
        setContextMenu(null);
        setPaletteQuery("");
        setPaletteIndex(0);
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const fitAll = () => {
      setWindows((current) => {
        const next = { ...current };
        let changed = false;
        for (const app of apps) {
          next[app.id] = fitWindow(current[app.id], window.innerWidth, window.innerHeight);
          changed ||= next[app.id] !== current[app.id];
        }
        return changed ? next : current;
      });
      setIcons((current) => {
        const next = { ...current };
        let changed = false;
        for (const app of apps) {
          const fitted = fitIconPosition(current[app.id], window.innerWidth, window.innerHeight, 1);
          if (fitted.x !== current[app.id].x || fitted.y !== current[app.id].y) {
            next[app.id] = fitted;
            changed = true;
          }
        }
        return changed ? next : current;
      });
    };
    window.addEventListener("resize", fitAll);
    return () => window.removeEventListener("resize", fitAll);
  }, []);

  // Window drag with Windows-style unsnap-on-drag and edge-snap detection.
  useEffect(() => {
    if (!drag) return;
    let frame = 0;
    let pointer: { clientX: number; clientY: number } | null = null;
    let activeSnap: SnapZone | null = null;
    let unsnapPending = drag.unsnapPending;
    let moved = !drag.unsnapPending;
    let dx = drag.dx;
    let dy = drag.dy;
    const flush = () => {
      frame = 0;
      if (!pointer) return;
      const { clientX, clientY } = pointer;
      pointer = null;
      if (unsnapPending) {
        if (Math.hypot(clientX - drag.startX, clientY - drag.startY) <= 6) return;
        unsnapPending = false;
        moved = true;
        const currentTarget = windowsRef.current[drag.id];
        const restored = unsnapWindow(
          currentTarget,
          clientX,
          clientY,
          drag.anchorRatio,
          drag.offsetY,
          window.innerWidth,
          window.innerHeight,
          initialWindows[drag.id],
        );
        dx = restored.width * drag.anchorRatio;
        dy = drag.offsetY;
        setWindows((current) => ({ ...current, [drag.id]: restored }));
      } else {
        const x = clientX - dx;
        const y = clientY - dy;
        setWindows((current) => {
          const target = current[drag.id];
          const next = clampDragPosition(target, x, y, window.innerWidth, window.innerHeight);
          if (next.x === target.x && next.y === target.y) return current;
          return { ...current, [drag.id]: next };
        });
      }
      const zone = detectSnapZone(clientX, clientY, window.innerWidth);
      if (zone !== activeSnap) {
        activeSnap = zone;
        setSnapPreview(zone);
      }
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      pointer = { clientX: event.clientX, clientY: event.clientY };
      if (!frame) frame = window.requestAnimationFrame(flush);
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      window.cancelAnimationFrame(frame);
      flush();
      if (moved) {
        const finalSnap = detectSnapZone(event.clientX, event.clientY, window.innerWidth);
        if (finalSnap) {
          setWindows((current) => ({
            ...current,
            [drag.id]: snapWindow(current[drag.id], finalSnap, window.innerWidth, window.innerHeight),
          }));
        }
      }
      setSnapPreview(null);
      setDrag(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [drag]);

  // Window edge/corner resize.
  useEffect(() => {
    if (!resize) return;
    let frame = 0;
    let delta: { dx: number; dy: number } | null = null;
    const flush = () => {
      frame = 0;
      if (!delta) return;
      const { dx, dy } = delta;
      delta = null;
      setWindows((current) => {
        const next = resizeWindow(
          resize.origin,
          resize.edge,
          dx,
          dy,
          window.innerWidth,
          window.innerHeight,
        );
        const cur = current[resize.id];
        if (
          next.x === cur.x &&
          next.y === cur.y &&
          next.width === cur.width &&
          next.height === cur.height
        ) {
          return current;
        }
        return { ...current, [resize.id]: { ...cur, ...next } };
      });
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== resize.pointerId) return;
      delta = { dx: event.clientX - resize.startX, dy: event.clientY - resize.startY };
      if (!frame) frame = window.requestAnimationFrame(flush);
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== resize.pointerId) return;
      window.cancelAnimationFrame(frame);
      flush();
      setResize(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [resize]);

  // Draggable desktop icons with smooth tracking, pointer capture, and immediate persistence on drop.
  useEffect(() => {
    if (!iconDrag) return;
    let frame = 0;
    let latest: { clientX: number; clientY: number } | null = null;
    let moved = iconDrag.moved;
    let finalPos: IconPosition | null = null;

    const flush = (snap = 1) => {
      frame = 0;
      if (!latest) return;
      const dx = latest.clientX - iconDrag.startX;
      const dy = latest.clientY - iconDrag.startY;
      latest = null;
      if (!moved && Math.hypot(dx, dy) > 4) moved = true;
      if (!moved) return;
      const pos = fitIconPosition(
        { x: iconDrag.originX + dx, y: iconDrag.originY + dy },
        window.innerWidth,
        window.innerHeight,
        snap,
      );
      finalPos = pos;
      setIcons((current) => {
        const cur = current[iconDrag.id];
        if (cur.x === pos.x && cur.y === pos.y) return current;
        return { ...current, [iconDrag.id]: pos };
      });
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== iconDrag.pointerId) return;
      latest = { clientX: event.clientX, clientY: event.clientY };
      if (!frame) frame = window.requestAnimationFrame(() => flush(1));
    };

    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== iconDrag.pointerId) return;
      window.cancelAnimationFrame(frame);
      latest = { clientX: event.clientX, clientY: event.clientY };
      flush(8);
      if (moved) {
        suppressIconClick.current = iconDrag.id;
        window.setTimeout(() => {
          if (suppressIconClick.current === iconDrag.id) suppressIconClick.current = null;
        }, 250);
        if (finalPos) {
          const nextIcons = { ...iconsRef.current, [iconDrag.id]: finalPos };
          try {
            window.localStorage.setItem(
              WORKSPACE_STORAGE_KEY,
              JSON.stringify({
                windows: windowsRef.current,
                icons: nextIcons,
                prefs,
              }),
            );
          } catch {
            /* Ignore storage quota or privacy restrictions. */
          }
        }
      }
      setIconDrag(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [iconDrag, prefs]);

  const visibleWindows = useMemo(
    () => apps.filter((app) => windows[app.id].open && !windows[app.id].minimized),
    [windows],
  );
  const activeMobileId = useMemo(
    () =>
      visibleWindows.reduce<AppId | null>(
        (top, app) => (!top || windows[app.id].z > windows[top].z ? app.id : top),
        null,
      ),
    [visibleWindows, windows],
  );

  const buildAppLinkState = useCallback(
    (id: AppId | null): DeepLinkState => {
      if (!id) return { app: null };
      if (id === "shelf") {
        return {
          app: "shelf",
          movie: shelfRoute.movieId,
          play: shelfRoute.playing,
          t: shelfRoute.currentTime,
        };
      }
      if (id === "reader") {
        return { app: "reader", item: readerRoute.itemId };
      }
      if (id === "news") {
        return { app: "news", channel: newsRoute.channelId, cat: newsRoute.category };
      }
      return { app: id };
    },
    [shelfRoute, readerRoute, newsRoute],
  );

  // Keep the URL bar cleanly synchronized with the focused app and item.
  useEffect(() => {
    if (BLIZZARD_ONLY_MODE || !hydrated) return;
    const nextSearch = buildDeepLinkSearch(buildAppLinkState(activeMobileId));
    if (window.location.search !== nextSearch) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${nextSearch}${window.location.hash}`,
      );
    }
  }, [hydrated, activeMobileId, buildAppLinkState]);

  const copyAppDeepLink = useCallback(
    (id: AppId) => {
      const url = buildDeepLinkUrl(
        window.location.origin,
        window.location.pathname,
        buildAppLinkState(id),
      );
      navigator.clipboard?.writeText(url).catch(() => {});
      setCopiedWindowId(id);
      window.setTimeout(() => {
        setCopiedWindowId((current) => (current === id ? null : current));
      }, 1500);
    },
    [buildAppLinkState],
  );

  const bringForward = useCallback((id: AppId) => {
    setWindows((current) => raiseWindow(current, id));
  }, []);

  const openApp = useCallback((id: AppId) => {
    setStartOpen(false);
    setContextMenu(null);
    setPaletteOpen(false);
    focusRequest.current = id;
    setWindows((current) =>
      raiseWindow(
        {
          ...current,
          [id]: fitWindow({ ...current[id], open: true, minimized: false }, window.innerWidth, window.innerHeight),
        },
        id,
      ),
    );
  }, []);

  const restoreLauncherFocus = (id: AppId) => {
    document.getElementById(`launcher-${id}`)?.focus();
  };

  const closeApp = useCallback((id: AppId) => {
    restoreLauncherFocus(id);
    setWindows((current) => ({
      ...current,
      [id]: {
        ...current[id],
        open: false,
        minimized: false,
        maximized: false,
      },
    }));
  }, []);

  const minimizeApp = useCallback((id: AppId) => {
    restoreLauncherFocus(id);
    setWindows((current) => ({
      ...current,
      [id]: {
        ...current[id],
        minimized: true,
      },
    }));
  }, []);

  const toggleMaximize = useCallback((id: AppId) => {
    setWindows((current) => {
      const target = current[id];
      const nextWindow = target.maximized
        ? fitWindow(
            {
              ...target,
              ...(target.restore ?? {}),
              maximized: false,
              restore: undefined,
            },
            window.innerWidth,
            window.innerHeight,
          )
        : {
            ...target,
            maximized: true,
            restore: target.restore ?? {
              x: target.x,
              y: target.y,
              width: target.width,
              height: target.height,
            },
          };
      return raiseWindow({ ...current, [id]: nextWindow }, id);
    });
  }, []);

  const startDrag = useCallback((event: React.PointerEvent<HTMLDivElement>, id: AppId) => {
    const target = windowsRef.current[id];
    if (
      window.innerWidth <= 820 ||
      event.button !== 0 ||
      (event.target as HTMLElement).closest("button")
    ) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    const anchorRatio = rect.width > 0 ? Math.max(0.1, Math.min(0.9, (event.clientX - rect.left) / rect.width)) : 0.5;
    const offsetY = Math.max(4, Math.min(20, event.clientY - rect.top));
    setWindows((current) => raiseWindow(current, id));
    setDrag({
      id,
      dx: event.clientX - target.x,
      dy: event.clientY - target.y,
      startX: event.clientX,
      startY: event.clientY,
      anchorRatio,
      offsetY,
      unsnapPending: Boolean(
        target.maximized || target.restore || isFullHeightWindow(target, window.innerHeight),
      ),
      pointerId: event.pointerId,
    });
  }, []);

  const startResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>, id: AppId, edge: ResizeEdge) => {
      const target = windowsRef.current[id];
      if (target.maximized || window.innerWidth <= 820 || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setWindows((current) => raiseWindow(current, id));
      setResize({
        id,
        edge,
        startX: event.clientX,
        startY: event.clientY,
        origin: target,
        pointerId: event.pointerId,
      });
    },
    [],
  );

  const startIconDrag = useCallback((event: React.PointerEvent<HTMLButtonElement>, id: AppId) => {
    if (window.innerWidth <= 820 || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const origin = iconsRef.current[id];
    setIconDrag({
      id,
      startX: event.clientX,
      startY: event.clientY,
      originX: origin.x,
      originY: origin.y,
      pointerId: event.pointerId,
      moved: false,
    });
  }, []);

  const handleCascade = useCallback(() => {
    setContextMenu(null);
    setPaletteOpen(false);
    setWindows((current) => cascadeWindows(current, window.innerWidth, window.innerHeight));
  }, []);

  const handleTile = useCallback(() => {
    setContextMenu(null);
    setPaletteOpen(false);
    setWindows((current) => tileWindows(current, window.innerWidth, window.innerHeight));
  }, []);

  const handleMinimizeAll = useCallback(() => {
    setContextMenu(null);
    setPaletteOpen(false);
    setWindows((current) => {
      const next = { ...current };
      for (const app of apps) {
        if (next[app.id].open) next[app.id] = { ...next[app.id], minimized: true };
      }
      return next;
    });
  }, []);

  const handleCloseAll = useCallback(() => {
    setContextMenu(null);
    setPaletteOpen(false);
    setWindows((current) => {
      const next = { ...current };
      for (const app of apps) {
        next[app.id] = { ...next[app.id], open: false, minimized: false, maximized: false };
      }
      return next;
    });
  }, []);

  const toggleScanlines = useCallback(() => {
    setContextMenu(null);
    setPaletteOpen(false);
    setPrefs((current) => ({ ...current, scanlines: !current.scanlines }));
  }, []);

  const toggleGrid = useCallback(() => {
    setContextMenu(null);
    setPaletteOpen(false);
    setPrefs((current) => ({ ...current, grid: !current.grid }));
  }, []);

  const resetWorkspace = useCallback(() => {
    setContextMenu(null);
    setPaletteOpen(false);
    setWindows(initialWindows);
    setIcons(initialIcons);
    setPrefs(initialPrefs);
    try {
      window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      /* Ignore storage restrictions. */
    }
  }, []);

  const paletteActions = useMemo(() => {
    const items: Array<{ id: string; label: string; hint: string; run: () => void }> = [
      ...apps.map((app) => ({
        id: `open-${app.id}`,
        label: `Open ${app.name}`,
        hint: app.code,
        run: () => openApp(app.id),
      })),
      ...(activeMobileId
        ? [
            {
              id: "copy-link",
              label: `Copy link to ${apps.find((a) => a.id === activeMobileId)?.name ?? activeMobileId}`,
              hint: "URL",
              run: () => {
                setPaletteOpen(false);
                copyAppDeepLink(activeMobileId);
              },
            },
          ]
        : []),
      { id: "cascade", label: "Cascade open windows", hint: "WM", run: handleCascade },
      { id: "tile", label: "Tile open windows", hint: "WM", run: handleTile },
      { id: "minimize-all", label: "Minimize all windows", hint: "WM", run: handleMinimizeAll },
      { id: "close-all", label: "Close all windows", hint: "WM", run: handleCloseAll },
      {
        id: "snow",
        label: `Cycle snow (${snowMode})`,
        hint: "SNW",
        run: () => {
          setPaletteOpen(false);
          cycleSnow();
        },
      },
      {
        id: "scanlines",
        label: prefs.scanlines ? "Disable CRT scanlines" : "Enable CRT scanlines",
        hint: "DSP",
        run: toggleScanlines,
      },
      {
        id: "grid",
        label: prefs.grid ? "Hide desktop grid" : "Show desktop grid",
        hint: "DSP",
        run: toggleGrid,
      },
      { id: "reset", label: "Reset desktop layout", hint: "SYS", run: resetWorkspace },
    ];
    const query = paletteQuery.trim().toLowerCase();
    if (!query) return items;
    return items.filter(
      (item) => item.label.toLowerCase().includes(query) || item.hint.toLowerCase().includes(query),
    );
  }, [
    openApp,
    activeMobileId,
    copyAppDeepLink,
    handleCascade,
    handleTile,
    handleMinimizeAll,
    handleCloseAll,
    snowMode,
    cycleSnow,
    prefs.scanlines,
    prefs.grid,
    toggleScanlines,
    toggleGrid,
    resetWorkspace,
    paletteQuery,
  ]);

  const handleDesktopContextMenu = (event: React.MouseEvent<HTMLElement>) => {
    if (BLIZZARD_ONLY_MODE) return;
    const target = event.target as HTMLElement;
    if (target.closest(".window") || target.closest(".desktop-icon") || target.closest(".desktop-cat")) {
      return;
    }
    event.preventDefault();
    setStartOpen(false);
    setPaletteOpen(false);
    const menuWidth = 212;
    const menuHeight = 258;
    const x = Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8));
    const y = Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 66));
    setContextMenu({ x, y });
  };

  const shellClass = [
    "os-shell",
    !BLIZZARD_ONLY_MODE && prefs.scanlines ? "scanlines" : "",
    BLIZZARD_ONLY_MODE ? "snow-only" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <main
      className={shellClass}
      onKeyDown={(event) => {
        if (BLIZZARD_ONLY_MODE) return;
        if (event.key === "Escape") {
          if (paletteOpen) {
            setPaletteOpen(false);
          } else if (contextMenu) {
            setContextMenu(null);
          } else if (startOpen) {
            setStartOpen(false);
            document.getElementById("start-button")?.focus();
          }
        }
      }}
    >
      <section
        className={!BLIZZARD_ONLY_MODE && !prefs.grid ? "desktop no-grid" : "desktop"}
        aria-label="barron47 desktop"
        onPointerDown={() => {
          if (BLIZZARD_ONLY_MODE) return;
          setStartOpen(false);
          setContextMenu(null);
        }}
        onContextMenu={handleDesktopContextMenu}
      >
        {!BLIZZARD_ONLY_MODE && <FestiveLights />}
        <DesktopSnow snowMode={BLIZZARD_ONLY_MODE ? "blizzard" : snowMode} />
        {!BLIZZARD_ONLY_MODE && <DesktopPine />}
        <pre className="ascii-wallpaper" aria-hidden="true">{wallpaperAscii}</pre>
        {!BLIZZARD_ONLY_MODE && (
          <div className="desktop-footnote" aria-hidden="true">
            QUESTIONS? COMMENTS? CONCERNS? FUCK OFF
          </div>
        )}

        {!BLIZZARD_ONLY_MODE && (
          <div className="desktop-grid">
            {apps.map((app) => {
              const pos = icons[app.id];
              const isDragging = iconDrag?.id === app.id;
              return (
                <button
                  className={isDragging ? "desktop-icon dragging" : "desktop-icon"}
                  key={app.id}
                  id={`launcher-${app.id}`}
                  title={`${app.name} — click to open, drag to move`}
                  style={{ "--ix": `${pos.x}px`, "--iy": `${pos.y}px` } as React.CSSProperties}
                  onPointerDown={(event) => startIconDrag(event, app.id)}
                  onClick={() => {
                    if (suppressIconClick.current === app.id) {
                      suppressIconClick.current = null;
                      return;
                    }
                    openApp(app.id);
                  }}
                >
                  <AppMark app={app} context="desktop" />
                  <span>{app.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {!BLIZZARD_ONLY_MODE && snapPreview && (
          <div className={`snap-preview snap-${snapPreview}`} aria-hidden="true" />
        )}

        {!BLIZZARD_ONLY_MODE &&
          visibleWindows.map((app) => (
            <OsWindow
              app={app}
              key={app.id}
              state={windows[app.id]}
              mobileActive={app.id === activeMobileId}
              copiedLink={copiedWindowId === app.id}
              onFocus={bringForward}
              onClose={closeApp}
              onMinimize={minimizeApp}
              onMaximize={toggleMaximize}
              onCopyLink={copyAppDeepLink}
              onDragStart={startDrag}
              onResizeStart={startResize}
            >
              <AppContent
                id={app.id}
                snowMode={snowMode}
                onCycleSnow={cycleSnow}
                shelfLink={shelfLink}
                readerLink={readerLink}
                newsLink={newsLink}
                onShelfRoute={setShelfRoute}
                onReaderRoute={setReaderRoute}
                onNewsRoute={setNewsRoute}
              />
            </OsWindow>
          ))}

        {!BLIZZARD_ONLY_MODE && contextMenu && (
          <div
            className="desktop-context-menu"
            role="menu"
            aria-label="Desktop actions"
            style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <button role="menuitem" onClick={handleCascade}>
              Cascade windows
            </button>
            <button role="menuitem" onClick={handleTile}>
              Tile windows
            </button>
            <button role="menuitem" onClick={toggleScanlines}>
              {prefs.scanlines ? "Disable CRT scanlines" : "Enable CRT scanlines"}
            </button>
            <button role="menuitem" onClick={toggleGrid}>
              {prefs.grid ? "Hide desktop grid" : "Show desktop grid"}
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                cycleSnow();
              }}
            >
              Snow: {snowMode}
            </button>
            <button role="menuitem" onClick={resetWorkspace}>
              Reset desktop layout
            </button>
          </div>
        )}
      </section>

      {!BLIZZARD_ONLY_MODE && paletteOpen && (
        <div
          className="command-palette-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          onPointerDown={() => setPaletteOpen(false)}
        >
          <div className="command-palette" onPointerDown={(event) => event.stopPropagation()}>
            <input
              id="command-palette-input"
              type="text"
              value={paletteQuery}
              placeholder="Jump to app or desktop action…"
              aria-label="Filter commands"
              onChange={(event) => {
                setPaletteQuery(event.target.value);
                setPaletteIndex(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setPaletteIndex((index) =>
                    paletteActions.length ? (index + 1) % paletteActions.length : 0,
                  );
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setPaletteIndex((index) =>
                    paletteActions.length
                      ? (index - 1 + paletteActions.length) % paletteActions.length
                      : 0,
                  );
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  paletteActions[paletteIndex]?.run();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setPaletteOpen(false);
                }
              }}
            />
            <div className="command-palette-list" role="listbox">
              {paletteActions.length ? (
                paletteActions.map((action, index) => (
                  <button
                    key={action.id}
                    role="option"
                    aria-selected={index === paletteIndex}
                    className={index === paletteIndex ? "selected" : undefined}
                    onMouseEnter={() => setPaletteIndex(index)}
                    onClick={action.run}
                  >
                    <span>{action.label}</span>
                    <kbd>{action.hint}</kbd>
                  </button>
                ))
              ) : (
                <p className="command-palette-empty">No matching commands.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {!BLIZZARD_ONLY_MODE && (
        <>
          <nav className="taskbar" aria-label="Open applications">
            <div id="start-menu" className={startOpen ? "start-menu open" : "start-menu"}>
              {apps.map((app) => (
                <button key={app.id} onClick={() => openApp(app.id)}>
                  <AppMark app={app} context="menu" />
                  {app.name}
                </button>
              ))}
              <button
                onClick={() => {
                  setStartOpen(false);
                  window.open("/admin", "_blank", "noopener,noreferrer");
                }}
              >
                <span className="window-icon">ADM</span>
                Admin Portal ↗
              </button>
            </div>
            <button
              id="start-button"
              aria-controls="start-menu"
              className="start-button"
              onClick={() => setStartOpen((current) => !current)}
              aria-expanded={startOpen}
            >
              <img className="start-mark" src="/favicon.svg" alt="" />
              barron47
            </button>
            <div className="task-list">
              {apps
                .filter((app) => windows[app.id].open)
                .map((app) => {
                  const state = windows[app.id];
                  return (
                    <button
                      className={state.minimized ? "task" : "task active"}
                      key={app.id}
                      onClick={() => openApp(app.id)}
                      aria-pressed={!state.minimized}
                    >
                      <AppMark app={app} context="task" />
                      <span>{app.name}</span>
                    </button>
                  );
                })}
            </div>
            <DesktopHolidayChip onOpenXmas={() => openApp("xmas")} />
            <button
              type="button"
              className="snow-trigger"
              aria-label={`Snow mode: ${snowMode}. Click to cycle.`}
              title={`Snow: ${snowMode} (click to cycle)`}
              onClick={cycleSnow}
            >
              * {snowMode === "blizzard" ? "BLIZZ" : snowMode.toUpperCase()}
            </button>
            <button
              type="button"
              className="palette-trigger"
              aria-label="Open command palette (Ctrl+K)"
              onClick={openPalette}
            >
              ⌘K
            </button>
            <DesktopClock />
          </nav>
          <DesktopCat />
        </>
      )}
    </main>
  );
}

const OsWindow = memo(function OsWindow({
  app,
  state,
  mobileActive,
  copiedLink,
  children,
  onFocus,
  onClose,
  onMinimize,
  onMaximize,
  onCopyLink,
  onDragStart,
  onResizeStart,
}: {
  app: (typeof apps)[number];
  state: WindowState;
  mobileActive: boolean;
  copiedLink: boolean;
  children: React.ReactNode;
  onFocus: (id: AppId) => void;
  onClose: (id: AppId) => void;
  onMinimize: (id: AppId) => void;
  onMaximize: (id: AppId) => void;
  onCopyLink: (id: AppId) => void;
  onDragStart: (event: React.PointerEvent<HTMLDivElement>, id: AppId) => void;
  onResizeStart: (event: React.PointerEvent<HTMLDivElement>, id: AppId, edge: ResizeEdge) => void;
}) {
  const windowClass = [
    "window",
    state.maximized ? "maximized" : "",
    mobileActive ? "mobile-active" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article
      className={windowClass}
      style={
        {
          "--x": `${state.x}px`,
          "--y": `${state.y}px`,
          "--w": `${state.width}px`,
          "--h": `${state.height}px`,
          zIndex: state.z,
        } as React.CSSProperties
      }
      id={`window-${app.id}`}
      tabIndex={-1}
      onFocusCapture={() => onFocus(app.id)}
      onPointerDown={() => onFocus(app.id)}
      aria-label={`${app.name} window`}
    >
      <div
        className="window-titlebar"
        onPointerDown={(event) => onDragStart(event, app.id)}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest("button")) return;
          onMaximize(app.id);
        }}
      >
        <div className="window-name">
          <AppMark app={app} context="window" />
          <strong>{app.name}</strong>
        </div>
        <div className="window-titlebar-actions">
          <button
            type="button"
            className="window-link-btn"
            onClick={() => onCopyLink(app.id)}
            aria-label={`Copy share link for ${app.name}`}
            title={`Copy share link for ${app.name}`}
          >
            {copiedLink ? "COPIED" : "LINK"}
          </button>
          <div className="window-controls">
            <button onClick={() => onMinimize(app.id)} aria-label={`Minimize ${app.name}`}>
              _
            </button>
            <button
              onClick={() => onMaximize(app.id)}
              aria-label={`${state.maximized ? "Restore" : "Maximize"} ${app.name}`}
            >
              +
            </button>
            <button onClick={() => onClose(app.id)} aria-label={`Close ${app.name}`}>
              x
            </button>
          </div>
        </div>
      </div>
      <div className="window-body">{children}</div>
      {!state.maximized &&
        RESIZE_EDGES.map((edge) => (
          <div
            key={edge}
            className={`resize-handle resize-${edge}`}
            onPointerDown={(event) => onResizeStart(event, app.id, edge)}
            aria-hidden="true"
          />
        ))}
    </article>
  );
});

function AppMark({
  app,
  context,
}: {
  app: (typeof apps)[number];
  context: "desktop" | "menu" | "task" | "window";
}) {
  return (
    <span className={context === "desktop" ? "icon-glyph" : "window-icon"}>
      {app.code}
    </span>
  );
}

const FESTIVE_BULB_COLORS = ["#ef4444", "#22c55e", "#f59e0b", "#38bdf8"] as const;

const FestiveLights = memo(function FestiveLights() {
  const bulbs = Array.from({ length: 36 }, (_, i) => ({
    id: i,
    color: FESTIVE_BULB_COLORS[i % FESTIVE_BULB_COLORS.length],
    delay: `${(i % 4) * 0.45}s`,
    drop: i % 2 === 0 ? 0 : 3,
  }));

  return (
    <div className="festive-lights" aria-hidden="true">
      <div className="festive-wire" />
      <div className="festive-bulbs">
        {bulbs.map((bulb) => (
          <span
            key={bulb.id}
            className="festive-bulb-wrap"
            style={{ "--bulb-drop": `${bulb.drop}px` } as React.CSSProperties}
          >
            <i className="festive-socket" />
            <i
              className="festive-bulb"
              style={
                {
                  "--bulb-color": bulb.color,
                  animationDelay: bulb.delay,
                } as React.CSSProperties
              }
            />
          </span>
        ))}
      </div>
    </div>
  );
});

const DesktopPine = memo(function DesktopPine() {
  return (
    <pre className="desktop-pine" aria-hidden="true">
      <span className="pine-star">*</span>
      {"\n   /|\\\n  /"}
      <span className="pine-dot pine-red">o</span>
      {"|*\\\n /*|+|"}
      <span className="pine-dot pine-gold">o</span>
      {"\\\n/"}
      <span className="pine-dot pine-cyan">*</span>
      {"|o|+|*\\\n/__|__|__\\\n   |||"}
    </pre>
  );
});

const DesktopCat = memo(function DesktopCat() {
  const [blinking, setBlinking] = useState(false);
  const [meowCount, setMeowCount] = useState(0);

  useEffect(() => {
    let blinkTimer = 0;
    let reopenTimer = 0;

    const scheduleBlink = () => {
      const delay = 3000 + Math.random() * 4000;
      blinkTimer = window.setTimeout(() => {
        setBlinking(true);
        reopenTimer = window.setTimeout(() => {
          setBlinking(false);
          scheduleBlink();
        }, 220);
      }, delay);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(blinkTimer);
      window.clearTimeout(reopenTimer);
    };
  }, []);

  useEffect(() => {
    if (!meowCount) {
      return;
    }

    const meowTimer = window.setTimeout(() => setMeowCount(0), 2000);
    return () => window.clearTimeout(meowTimer);
  }, [meowCount]);

  return (
    <button
      type="button"
      className="desktop-cat"
      aria-label="Pet the ASCII cat"
      onClick={() => setMeowCount((count) => count + 1)}
    >
      <span className="cat-santa-hat" aria-hidden="true">
        <span className="cat-hat-pom">{"   *"}</span>
        {"\n"}
        <span className="cat-hat-cone">{"  /_\\\n /___\\"}</span>
        {"\n"}
        <span className="cat-hat-brim">{"[=====]"}</span>
      </span>
      <pre className="desktop-cat-art" aria-hidden="true">
        {blinking ? catBlinkAscii : catAscii}
      </pre>
      {meowCount > 0 && (
        <span className="cat-speech" role="status" key={meowCount}>
          {meowCount % 3 === 0 ? "merry meow" : "meow"}
        </span>
      )}
    </button>
  );
});

type DesktopFlake = {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
};

const DesktopSnow = memo(function DesktopSnow({ snowMode }: { snowMode: SnowMode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const snowModeRef = useRef<SnowMode>(snowMode);

  useEffect(() => {
    snowModeRef.current = snowMode;
  }, [snowMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let width = parent.clientWidth || window.innerWidth;
    let height = parent.clientHeight || window.innerHeight;
    const drift = createSnowDrift(width, {
      maxHeight: 20,
      warmupSeconds: 18,
      rampSeconds: 20,
      maxAccumulationSeconds: 150,
    });

    const resize = () => {
      if (!parent || !canvas) return;
      width = Math.max(300, parent.clientWidth);
      height = Math.max(300, parent.clientHeight);
      resizeSnowDrift(drift, width);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext("2d");
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(parent);

    const flakes: DesktopFlake[] = Array.from({ length: 140 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1 + Math.random() * 2,
      vy: 16 + Math.random() * 32,
      vx: (Math.random() - 0.5) * 16,
      alpha: 0.22 + Math.random() * 0.55,
    }));

    let frame = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, width, height);
        const mode = snowModeRef.current;
        if (!reduced) {
          stepSnowDrift(drift, mode, dt);
        }
        if (mode !== "off") {
          const activeCount = mode === "blizzard" ? flakes.length : 55;
          const speedMult = mode === "blizzard" ? 2.3 : 1;
          const wind = mode === "blizzard" ? 46 : 7;
          for (let i = 0; i < activeCount; i++) {
            const f = flakes[i];
            if (!reduced) {
              f.y += f.vy * speedMult * dt;
              f.x += (f.vx + wind) * dt;
              const surfaceY = getSnowSurfaceY(drift, f.x, height);
              if (f.y >= surfaceY) {
                depositSnowflake(drift, f.x, f.r, mode);
                f.y = -4;
                f.x = Math.random() * width;
              }
              if (f.x > width + 4) f.x = -4;
              if (f.x < -4) f.x = width + 4;
            }
            ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
            ctx.fillRect(Math.round(f.x), Math.round(f.y), Math.ceil(f.r), Math.ceil(f.r));
          }
        }
        drawSnowDrift(ctx, drift, height);
      }
      if (!reduced) frame = window.requestAnimationFrame(draw);
    };

    frame = window.requestAnimationFrame(draw);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className="desktop-snow-canvas" aria-hidden="true" />;
});

const AppContent = memo(function AppContent({
  id,
  snowMode,
  onCycleSnow,
  shelfLink,
  readerLink,
  newsLink,
  onShelfRoute,
  onReaderRoute,
  onNewsRoute,
}: {
  id: AppId;
  snowMode: SnowMode;
  onCycleSnow: () => void;
  shelfLink: ShelfDeepLink | null;
  readerLink: ReaderDeepLink | null;
  newsLink: NewsDeepLink | null;
  onShelfRoute: (route: ShelfRouteState) => void;
  onReaderRoute: (route: ReaderRouteState) => void;
  onNewsRoute: (route: NewsRouteState) => void;
}) {
  if (id === "shelf") {
    return <ShelfApp initialLink={shelfLink} onRouteChange={onShelfRoute} />;
  }
  if (id === "reader") {
    return <ReaderApp initialLink={readerLink} onRouteChange={onReaderRoute} />;
  }
  if (id === "tetris") {
    return <TetrisApp />;
  }
  if (id === "news") {
    return <NewsApp initialLink={newsLink} onRouteChange={onNewsRoute} />;
  }
  if (id === "xmas") {
    return <XmasApp snowMode={snowMode} onCycleSnow={onCycleSnow} />;
  }
  return null;
});

function DesktopHolidayChip({ onOpenXmas }: { onOpenXmas: () => void }) {
  const [label, setLabel] = useState("DEC 25");

  useEffect(() => {
    let timer = 0;
    const update = () => {
      const countdown = getChristmasCountdown(new Date());
      setLabel(countdown.isChristmasDay ? "DEC 25!" : `DEC 25 · ${countdown.days}D`);
      timer = window.setTimeout(update, 60000);
    };
    const frame = window.requestAnimationFrame(update);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <button
      type="button"
      className="holiday-chip"
      aria-label="Open Christmas countdown"
      title="Open Christmas countdown"
      onClick={onOpenXmas}
    >
      <span className="holiday-chip-dot" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

function DesktopClock() {
  const [clock, setClock] = useState("");
  useEffect(() => {
    let timer = 0;
    const update = () => {
      setClock(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      timer = window.setTimeout(update, 60000 - (Date.now() % 60000));
    };
    update();
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="tray" aria-label="System clock">
      <span>{clock}</span>
    </div>
  );
}
