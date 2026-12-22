"use client";

import { lazy, useCallback, memo, Suspense, useEffect, useRef, useState } from "react";
import { buildDeepLinkSearch, type DeepLinkState } from "../deep-link";
import type { ResizeEdge } from "../window-state";
import { Clock } from "./Directory";
import { apps, ids, type AppId } from "./apps";
import {
  bounds,
  edges,
  fit,
  floating,
  resize,
  snapTarget,
  type Rect,
  type Size,
  type Snap,
} from "./layout";
import { Icon } from "./Icon";
import { buildWorkspacePath, type WorkspaceLink, type LinkedPane } from "./workspace-link";
import "./workspace.css";

const ShelfApp = lazy(() => import("../shelf/ShelfApp"));
const NewsApp = lazy(() => import("../news/NewsApp"));
const Reader = lazy(() => import("../reader/ReaderApp"));
const Tetris = lazy(() => import("../tetris/TetrisApp"));
const Typesite = lazy(() => import("../typesite/TypesiteApp"));
const Canvas = lazy(() => import("../canvas/CanvasApp"));

type Pane = LinkedPane;
type Link = DeepLinkState & { key: number };
function previewStyle(zone: Snap, size: Pick<Rect, "width" | "height">) {
  const { x, y, width, height } = bounds(zone, size);
  return { left: x, top: y, width, height };
}

function appFloating(id: AppId, size: Size, index: number) {
  return floating(size, index, id === "tetris" ? { width: 524, height: 552 } : undefined);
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

const Content = memo(function Content({
  id,
  link,
  active,
  visible,
  route,
}: {
  id: AppId;
  link?: Link;
  active: boolean;
  visible: boolean;
  route: (state: DeepLinkState) => void;
}) {
  switch (id) {
    case "reader":
      return (
        <Reader initialLink={link} onRouteChange={(r) => route({ app: "reader", item: r.itemId })} />
      );
    case "shelf":
      return (
        <ShelfApp
          active={active}
          visible={visible}
          initialLink={link}
          onRouteChange={(r) =>
            route({ app: "shelf", movie: r.movieId, t: r.currentTime, play: r.playing })
          }
        />
      );
    case "news":
      return (
        <NewsApp
          visible={visible}
          initialLink={link}
          onRouteChange={(r) => route({ app: "news", channel: r.channelId, cat: r.category })}
        />
      );
    case "tetris":
      return <Tetris startPaused />;
    case "typesite":
      return <Typesite />;
    case "canvas":
      return <Canvas />;
  }
});

export default function Workspace({ start, initialLink, workspaceLink }: {
  start?: AppId;
  initialLink?: Link;
  workspaceLink?: WorkspaceLink;
}) {
  const stage = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState({ width: 1130, height: 800 });
  const [panes, setPanes] = useState<Pane[]>(
    workspaceLink?.panes ?? (start ? [{ id: start, position: start === "tetris" ? appFloating(start, size, 0) : "full" }] : []),
  );
  const [selections, setSelections] = useState<WorkspaceLink["selections"]>(
    workspaceLink?.selections ?? (start && initialLink ? { [start]: initialLink } : {}),
  );
  // Incoming selections are stable until the window is closed. Live route updates
  // must not be sent back to the app as new navigation requests.
  const [links, setLinks] = useState<Partial<Record<AppId, Link>>>(() => {
    const entries = workspaceLink?.selections ?? (start && initialLink ? { [start]: initialLink } : {});
    return Object.fromEntries(Object.entries(entries).map(([id, state]) => [id, { ...state, key: 1 }]));
  });
  const [ready, setReady] = useState(false);
  const [dark, setDark] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState<"search" | "help" | null>(null);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [preview, setPreview] = useState<Snap | null>(null);
  const [dragging, setDragging] = useState(false);
  const current = panes.filter((p) => !p.hidden).at(-1)?.id;
  const single = size.width < 780 || size.height < 590;
  const results = ids.filter((id) =>
    (apps[id].name + " " + apps[id].group).toLowerCase().includes(query.trim().toLowerCase()),
  );
  useEffect(() => {
    const el = stage.current!;
    const observer = new ResizeObserver(() => {
      const nextWidth = el.clientWidth;
      const nextHeight = el.clientHeight;
      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight },
      );
      if (window.innerWidth > 1000) setDrawer(false);
    });
    observer.observe(el);
    const frame = requestAnimationFrame(() => {
      try {
        setDark(localStorage.getItem("b47-theme") === "dark");
        setCollapsed(localStorage.getItem("b47-rail") === "closed");
      } catch {}
      if (start === "tetris") {
        setPanes([{ id: start, position: appFloating(start, { width: el.clientWidth, height: el.clientHeight }, 0) }]);
      }
      setReady(true);
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [start]);
  useEffect(() => {
    if (!ready || dragging) return;
    const path = buildWorkspacePath({ panes, selections });
    if (path !== location.pathname + location.search) history.replaceState(history.state, "", path);
  }, [panes, selections, ready, dragging]);

  const route = useCallback((state: DeepLinkState) => {
    const id = state.app;
    if (!id) return;
    setSelections(old => {
      const previous = old[id];
      // Preserve an incoming seek target until the player reports its position.
      const next = state.play && state.movie === previous?.movie && state.t === undefined
        ? { ...state, t: previous?.t } : state;
      return previous && buildDeepLinkSearch(previous) === buildDeepLinkSearch(next)
        ? old : { ...old, [id]: next };
    });
  }, []);

  function dismiss() {
    setMenu(null);
    setDrawer(false);
    setQuery("");
    setCursor(0);
  }
  const open = useCallback(
    (id: AppId) => {
      dismiss();
      search.current?.blur();
      setPanes((old) => {
        const found = old.find((p) => p.id === id);
        if (found === old.at(-1) && found && !found.hidden) return old;
        return [
          ...old.filter((p) => p.id !== id),
          found ? { ...found, hidden: false } : { id, position: appFloating(id, size, old.length) },
        ];
      });
    },
    [size],
  );
  function update(id: AppId, changes: Partial<Pane>) {
    setPanes((old) => old.map((p) => (p.id === id ? { ...p, ...changes } : p)));
  }
  function close(id: AppId) {
    setPanes(old => old.filter(p => p.id !== id));
    setLinks(old => {
      const next = { ...old };
      delete next[id];
      return next;
    });
    setSelections(old => {
      const next = { ...old };
      delete next[id];
      return next;
    });
  }
  function place(p: Pane, position: Snap) {
    update(p.id, {
      position,
      restore:
        position === "full" ? p.position : typeof p.position === "object" ? p.position : p.restore,
    });
  }
  function maximize(p: Pane) {
    if (p.position === "full")
      update(p.id, { position: p.restore ?? appFloating(p.id, size, 0), restore: undefined });
    else place(p, "full");
  }
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyHandler.current = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
        setMenu("search");
        return;
      }
      if (e.key === "Escape" && (menu || drawer)) {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
        search.current?.blur();
        return;
      }
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select,[contenteditable=true]")
      )
        return;
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const id = ids[Number(e.code.replace("Digit", "")) - 1];
        if (id) {
          e.preventDefault();
          open(id);
          return;
        }
        const pane = panes.find((p) => p.id === current);
        if (!pane || !e.key.startsWith("Arrow")) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "ArrowDown") update(pane.id, { hidden: true });
        else if (!single) {
          if (e.key === "ArrowUp") maximize(pane);
          else place(pane, e.key === "ArrowLeft" ? "left" : "right");
        }
      }
    };
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);
  function begin(event: React.PointerEvent<HTMLElement>, p: Pane, edge?: ResizeEdge) {
    if (
      single ||
      event.button !== 0 ||
      !event.isPrimary ||
      (event.target as HTMLElement).closest("button")
    )
      return;
    const el = event.currentTarget;
    const canvas = stage.current!.getBoundingClientRect();
    const origin = bounds(p.position, size);
    const startX = event.clientX,
      startY = event.clientY;
    const normal = p.position === "full" ? bounds(p.restore ?? appFloating(p.id, size, 0), size) : origin;
    const offset = ((startX - canvas.left - origin.x) / origin.width) * normal.width;
    let moved = false,
      zone: Snap | null = null,
      frame = 0,
      next: Rect = origin;
    el.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      const dx = e.clientX - startX,
        dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      const x = e.clientX - canvas.left,
        y = e.clientY - canvas.top;
      zone = edge ? null : snapTarget(x, y, size);
      next = edge
        ? resize(origin, edge, dx, dy, size)
        : fit({ ...normal, x: Math.round(x - offset), y: origin.y + dy }, size);
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          setDragging(true);
          setPreview(zone);
          update(p.id, { position: next, restore: undefined });
        });
    };
    const end = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      if (moved)
        update(
          p.id,
          e.type === "pointercancel" ? p : { position: zone ?? next, restore: zone ? next : undefined },
        );
      setPreview(null);
      setDragging(false);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("lostpointercapture", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("lostpointercapture", end);
    el.addEventListener("pointercancel", end);
  }
  function toggleRail() {
    setMenu(null);
    if (matchMedia("(max-width: 1000px)").matches) {
      setDrawer(!drawer);
      return;
    }
    setCollapsed(!collapsed);
    try {
      localStorage.setItem("b47-rail", collapsed ? "open" : "closed");
    } catch {}
  }
  function toggleTheme() {
    setDark(!dark);
    try {
      localStorage.setItem("b47-theme", dark ? "light" : "dark");
    } catch {}
  }
  return (
    <div
      className={
        "workspace swiss-shell" +
        (!ready ? " loading-layout" : "") +
        (dark ? " dark" : "") +
        (collapsed ? " folded" : "") +
        (drawer ? " drawer" : "") +
        (single ? " single" : "")
      }
    >
      {(menu || drawer) && <div className="dismiss" onPointerDown={dismiss} />}
      <header className="toolbar">
        <div className="brand-area">
          <button className="brand" onClick={() => setPanes(old => old.map(p => ({ ...p, hidden: true })))}>
            <BrandMark width={36} height={16} />
            <span className="brand-divider" aria-hidden="true" />
            barron47
          </button>
          <button
            className="tool"
            aria-label="Toggle sidebar"
            title="Toggle sidebar"
            onClick={toggleRail}
          >
            <Icon name="panel" size={18} />
          </button>
        </div>
        <div className="desk-search">
          <Icon name="search" />
          <input
            ref={search}
            value={query}
            aria-label="Search apps"
            placeholder="Search apps…"
            autoComplete="off"
            onFocus={() => {
              setMenu("search");
              setDrawer(false);
            }}
            onClick={() => setMenu("search")}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
              setMenu("search");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[cursor]) open(results[cursor]);
              if (results.length && ["ArrowUp", "ArrowDown"].includes(e.key)) {
                e.preventDefault();
                setCursor((cursor + results.length + (e.key === "ArrowDown" ? 1 : -1)) % results.length);
              }
              if (e.key === "Tab") dismiss();
            }}
          />
          <kbd>⌘ K</kbd>
          {menu === "search" && (
            <div className="drop">
              {results.map((id, i) => (
                <button key={id} className={cursor === i ? "chosen" : ""} onClick={() => open(id)}>
                  <Icon name={id} />
                  {apps[id].name}
                </button>
              ))}
              {!results.length && <p>No matching apps</p>}
            </div>
          )}
        </div>
        <div className="tools">
          <button
            className="tool"
            title="Toggle theme"
            aria-label="Toggle theme"
            onClick={() => {
              dismiss();
              toggleTheme();
            }}
          >
            <Icon name={dark ? "sun" : "moon"} size={18} />
          </button>
          <a href="/admin" className="tool admin-link">
            <Icon name="admin" size={15} />
            Admin
          </a>
        </div>
      </header>
      <aside className="rail" aria-label="App launcher">
        <nav>
          {ids.map((id, i) => {
            const win = panes.find((p) => p.id === id);
            return (
              <div key={id}>
                {apps[ids[i - 1]]?.section !== apps[id].section && (
                  <div className="rail-label">{apps[id].section}</div>
                )}
                <a
                  href={apps[id].path}
                  aria-label={apps[id].name}
                  title={apps[id].name + " · Alt+" + (i + 1)}
                  aria-current={current === id ? "true" : undefined}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
                      e.preventDefault();
                      open(id);
                    }
                  }}
                >
                  <Icon name={id} size={18} />
                  <span>{apps[id].name}</span>
                  {win && <i className={win.hidden ? "minimized" : ""} />}
                </a>
              </div>
            );
          })}
        </nav>
        <div className="rail-base">
          <a className="mobile-admin" href="/admin">
            <Icon name="admin" />
            <span>Admin</span>
          </a>
          <button
            title="Keyboard shortcuts"
            onClick={() => {
              setMenu("help");
              setDrawer(false);
            }}
          >
            <Icon name="keyboard" size={18} />
            <span>Shortcuts</span>
          </button>
        </div>
      </aside>
      {menu === "help" && (
        <section role="dialog" aria-label="Shortcuts" className="desk-help">
          <button aria-label="Close shortcuts" onClick={dismiss}>
            <Icon name="close" />
          </button>
          <h2>Shortcuts</h2>
          <p>
            Search apps <kbd>⌘ / Ctrl + K</kbd>
          </p>
          <p>
            Open app in sidebar order <kbd>Alt + 1 – {ids.length}</kbd>
          </p>
          <p>
            Snap left or right <kbd>Alt + ← / →</kbd>
          </p>
          <p>
            Maximize or restore <kbd>Alt + ↑</kbd>
          </p>
          <p>
            Minimize <kbd>Alt + ↓</kbd>
          </p>
          <p>Drag a title bar to an edge or corner to snap. Double-click it to maximize or restore.</p>
        </section>
      )}
      <main
        className={"desktop" + (dragging ? " moving" : "")}
        ref={stage}
        onPointerDown={() => {
          if (menu) dismiss();
        }}
      >
        <Clock />
        {ids.map((id) => {
          const index = panes.findIndex((p) => p.id === id);
          if (index < 0) return null;
          const p = panes[index],
            active = current === id,
            visible = !p.hidden && (!single || active);
          const rect = bounds(single ? "full" : p.position, size);
          const max = p.position === "full";
          return (
            <section
              key={id}
              aria-label={apps[id].name}
              className={"pane" + (active ? " focused" : "") + (max ? " maximized" : "")}
              hidden={!visible}
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
                zIndex: index + 1,
              }}
              onPointerDownCapture={() => {
                if (!active) open(id);
              }}
              onFocusCapture={() => {
                if (!active) open(id);
              }}
            >
              <div
                className="titlebar"
                onPointerDown={(e) => begin(e, p)}
                onDoubleClick={(e) => {
                  if (!single && !(e.target as HTMLElement).closest("button")) maximize(p);
                }}
              >
                <Icon name={id} />
                <strong>{apps[id].name}</strong>
                <button
                  title="Minimize"
                  aria-label={"Minimize " + apps[id].name}
                  onClick={() => update(id, { hidden: true })}
                >
                  <Icon name="min" size={15} />
                </button>
                {!single && (
                  <button
                    title={max ? "Restore" : "Maximize"}
                    aria-label={(max ? "Restore " : "Maximize ") + apps[id].name}
                    onClick={() => maximize(p)}
                  >
                    <Icon name={max ? "restore" : "max"} size={14} />
                  </button>
                )}
                <button title="Close" aria-label={"Close " + apps[id].name} onClick={() => close(id)}>
                  <Icon name="close" size={16} />
                </button>
              </div>
              <div className={"pane-body app-" + id}>
                <Suspense fallback={<AppLoading name={apps[id].name} />}>
                  <Content
                    id={id}
                    active={active && !menu && !drawer}
                    visible={visible}
                    link={links[id]}
                    route={route}
                  />
                </Suspense>
              </div>
              {!max &&
                !single &&
                edges.map((edge) => (
                  <div key={edge} className={"edge " + edge} onPointerDown={(e) => begin(e, p, edge)} />
                ))}
            </section>
          );
        })}
        {preview && <div className="snap-preview" style={previewStyle(preview, size)} />}
      </main>
    </div>
  );
}
