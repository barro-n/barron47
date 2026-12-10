export type WindowBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type WindowState = WindowBounds & {
  open: boolean;
  minimized: boolean;
  maximized: boolean;
  z: number;
  restore?: WindowBounds;
};

export type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
export type SnapZone = "left" | "right" | "top";
export type IconPosition = { x: number; y: number };
export type DesktopPrefs = { scanlines: boolean; grid: boolean };

export const MIN_WINDOW_WIDTH = 300;
export const MIN_WINDOW_HEIGHT = 260;
const EDGE_MARGIN_X = 12;
const TOP_MARGIN = 8;
const BOTTOM_RESERVED = 66;
const SNAP_THRESHOLD_X = 18;
const SNAP_THRESHOLD_Y = 12;

export function desktopUsableHeight(viewportHeight: number): number {
  return Math.max(MIN_WINDOW_HEIGHT, viewportHeight - TOP_MARGIN - BOTTOM_RESERVED);
}

export function isFullHeightWindow(state: WindowBounds, viewportHeight: number): boolean {
  return state.height >= desktopUsableHeight(viewportHeight) - 16;
}

export function fitWindow<T extends WindowState>(state: T, width: number, height: number): T {
  // Small screens use normal document flow rather than absolute positioning.
  if (width <= 820) return state;
  const renderedWidth = Math.min(state.width, width - EDGE_MARGIN_X * 2);
  const renderedHeight = Math.max(MIN_WINDOW_HEIGHT, Math.min(state.height, height - TOP_MARGIN - BOTTOM_RESERVED));
  const x = Math.max(EDGE_MARGIN_X, Math.min(state.x, width - renderedWidth - EDGE_MARGIN_X));
  const y = Math.max(TOP_MARGIN, Math.min(state.y, height - renderedHeight - BOTTOM_RESERVED));
  return x === state.x && y === state.y ? state : { ...state, x, y };
}

/** Windows-style drag bounds: keep the titlebar reachable without blocking vertical movement of tall windows. */
export function clampDragPosition<T extends WindowState>(
  state: T,
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
): T {
  if (viewportWidth <= 820) return state;
  const renderedWidth = Math.min(state.width, viewportWidth - EDGE_MARGIN_X * 2);
  const minVisibleX = Math.min(120, renderedWidth);
  const clampedX = Math.max(minVisibleX - renderedWidth, Math.min(x, viewportWidth - minVisibleX));
  const maxY = Math.max(TOP_MARGIN, viewportHeight - BOTTOM_RESERVED - 48);
  const clampedY = Math.max(TOP_MARGIN, Math.min(y, maxY));
  return clampedX === state.x && clampedY === state.y ? state : { ...state, x: clampedX, y: clampedY };
}

export function raiseWindow<K extends string>(windows: Record<K, WindowState>, id: K): Record<K, WindowState> {
  const ids = (Object.keys(windows) as K[]).sort((a, b) => windows[a].z - windows[b].z);
  if (ids.at(-1) === id && windows[id].z >= 21 && windows[id].z <= 20 + ids.length) return windows;
  const ordered = [...ids.filter((key) => key !== id), id];
  const next = { ...windows };
  // Keep windows above desktop icons and the pet, and below the taskbar.
  ordered.forEach((key, index) => {
    const z = 21 + index;
    if (next[key].z !== z) next[key] = { ...next[key], z };
  });
  return next;
}

export function resizeWindow<T extends WindowState>(
  origin: T,
  edge: ResizeEdge,
  dx: number,
  dy: number,
  viewportWidth: number,
  viewportHeight: number,
): T {
  if (viewportWidth <= 820) return origin;
  const maxRight = viewportWidth - EDGE_MARGIN_X;
  const maxBottom = viewportHeight - BOTTOM_RESERVED;
  let left = origin.x;
  let top = origin.y;
  let right = origin.x + origin.width;
  let bottom = origin.y + origin.height;

  if (edge.includes("e")) {
    right = Math.max(left + MIN_WINDOW_WIDTH, Math.min(right + dx, maxRight));
  }
  if (edge.includes("w")) {
    left = Math.min(right - MIN_WINDOW_WIDTH, Math.max(EDGE_MARGIN_X, left + dx));
  }
  if (edge.includes("s")) {
    bottom = Math.max(top + MIN_WINDOW_HEIGHT, Math.min(bottom + dy, maxBottom));
  }
  if (edge.includes("n")) {
    top = Math.min(bottom - MIN_WINDOW_HEIGHT, Math.max(TOP_MARGIN, top + dy));
  }

  const width = Math.round(right - left);
  const height = Math.round(bottom - top);
  const x = Math.round(left);
  const y = Math.round(top);
  if (x === origin.x && y === origin.y && width === origin.width && height === origin.height) {
    return origin;
  }
  return { ...origin, x, y, width, height, maximized: false, restore: undefined };
}

export function detectSnapZone(clientX: number, clientY: number, viewportWidth: number): SnapZone | null {
  if (viewportWidth <= 820) return null;
  if (clientY <= SNAP_THRESHOLD_Y) return "top";
  if (clientX <= SNAP_THRESHOLD_X) return "left";
  if (clientX >= viewportWidth - SNAP_THRESHOLD_X) return "right";
  return null;
}

export function snapWindow<T extends WindowState>(
  state: T,
  zone: SnapZone,
  viewportWidth: number,
  viewportHeight: number,
): T {
  if (viewportWidth <= 820) return state;
  const restore: WindowBounds = state.restore ?? {
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
  };
  if (zone === "top") {
    return { ...state, maximized: true, restore };
  }
  const gap = 8;
  const usableWidth = viewportWidth - gap * 3;
  const halfWidth = Math.max(MIN_WINDOW_WIDTH, Math.floor(usableWidth / 2));
  const usableHeight = desktopUsableHeight(viewportHeight);
  return {
    ...state,
    maximized: false,
    x: zone === "left" ? gap : gap * 2 + halfWidth,
    y: TOP_MARGIN,
    width: halfWidth,
    height: usableHeight,
    restore,
  };
}

export function unsnapWindow<T extends WindowState>(
  state: T,
  clientX: number,
  clientY: number,
  anchorRatio: number,
  offsetY: number,
  viewportWidth: number,
  viewportHeight: number,
  fallback?: Pick<WindowBounds, "width" | "height">,
): T {
  if (viewportWidth <= 820) return state;
  const maxFloatHeight = Math.max(MIN_WINDOW_HEIGHT, Math.floor(desktopUsableHeight(viewportHeight) * 0.78));
  const candidateWidth = state.restore?.width ?? (isFullHeightWindow(state, viewportHeight) ? (fallback?.width ?? state.width) : state.width);
  const rawHeight =
    state.restore && !isFullHeightWindow(state.restore, viewportHeight)
      ? state.restore.height
      : fallback && !isFullHeightWindow({ x: 0, y: 0, ...fallback }, viewportHeight)
        ? fallback.height
        : Math.min(state.height, maxFloatHeight);
  const width = Math.max(MIN_WINDOW_WIDTH, Math.min(candidateWidth, viewportWidth - EDGE_MARGIN_X * 2));
  const height = Math.max(MIN_WINDOW_HEIGHT, Math.min(rawHeight, maxFloatHeight));
  const clampedRatio = Math.max(0.1, Math.min(0.9, anchorRatio));
  const x = Math.round(clientX - width * clampedRatio);
  const y = Math.round(clientY - offsetY);
  return clampDragPosition(
    {
      ...state,
      x,
      y,
      width,
      height,
      maximized: false,
      restore: undefined,
    },
    x,
    y,
    viewportWidth,
    viewportHeight,
  );
}

export function cascadeWindows<K extends string>(
  windows: Record<K, WindowState>,
  viewportWidth: number,
  viewportHeight: number,
): Record<K, WindowState> {
  const openIds = (Object.keys(windows) as K[])
    .filter((id) => windows[id].open && !windows[id].minimized)
    .sort((a, b) => windows[a].z - windows[b].z);
  if (!openIds.length || viewportWidth <= 820) return windows;
  const next = { ...windows };
  openIds.forEach((id, index) => {
    const step = index * 32;
    const width = Math.min(Math.max(windows[id].restore?.width ?? windows[id].width, 460), viewportWidth - 96);
    const height = Math.min(Math.max(windows[id].restore?.height ?? windows[id].height, 360), viewportHeight - 120);
    next[id] = fitWindow(
      { ...windows[id], maximized: false, restore: undefined, x: 48 + step, y: 36 + step, width, height, z: 21 + index },
      viewportWidth,
      viewportHeight,
    );
  });
  return next;
}

export function tileWindows<K extends string>(
  windows: Record<K, WindowState>,
  viewportWidth: number,
  viewportHeight: number,
): Record<K, WindowState> {
  const openIds = (Object.keys(windows) as K[])
    .filter((id) => windows[id].open && !windows[id].minimized)
    .sort((a, b) => windows[a].z - windows[b].z);
  if (!openIds.length || viewportWidth <= 820) return windows;
  const gap = 8;
  const cols = openIds.length === 1 ? 1 : openIds.length <= 3 ? openIds.length : 2;
  const rows = Math.ceil(openIds.length / cols);
  const availWidth = viewportWidth - gap * (cols + 1);
  const availHeight = desktopUsableHeight(viewportHeight) - gap * (rows - 1);
  const cellW = Math.max(MIN_WINDOW_WIDTH, Math.floor(availWidth / cols));
  const cellH = Math.max(MIN_WINDOW_HEIGHT, Math.floor(availHeight / rows));
  const next = { ...windows };
  openIds.forEach((id, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const prev = windows[id];
    const restore = prev.restore ?? { x: prev.x, y: prev.y, width: prev.width, height: prev.height };
    next[id] = {
      ...prev,
      maximized: false,
      restore,
      x: gap + col * (cellW + gap),
      y: TOP_MARGIN + row * (cellH + gap),
      width: cellW,
      height: cellH,
      z: 21 + index,
    };
  });
  return next;
}

export function fitIconPosition(
  pos: IconPosition,
  viewportWidth: number,
  viewportHeight: number,
  snap = 8,
): IconPosition {
  if (viewportWidth <= 820) return pos;
  const maxX = Math.max(16, viewportWidth - 92);
  const maxY = Math.max(16, viewportHeight - 144);
  const snappedX = Math.round(pos.x / snap) * snap;
  const snappedY = Math.round(pos.y / snap) * snap;
  return {
    x: Math.max(8, Math.min(snappedX, maxX)),
    y: Math.max(8, Math.min(snappedY, maxY)),
  };
}

export type PersistedWorkspace<K extends string> = {
  windows: Record<K, WindowState>;
  icons: Record<K, IconPosition>;
  prefs: DesktopPrefs;
};

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export function parseWorkspaceState<K extends string>(
  raw: string | null,
  defaults: PersistedWorkspace<K>,
): PersistedWorkspace<K> {
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return defaults;
    const keys = Object.keys(defaults.windows) as K[];

    const windows = { ...defaults.windows };
    const rawWindows = parsed.windows as Record<string, unknown> | undefined;
    if (rawWindows && typeof rawWindows === "object") {
      for (const key of keys) {
        const entry = rawWindows[key] as Record<string, unknown> | undefined;
        if (!entry || typeof entry !== "object") continue;
        const rawRestore = entry.restore as Record<string, unknown> | undefined;
        const restore =
          rawRestore &&
          typeof rawRestore === "object" &&
          isFiniteNumber(rawRestore.x) &&
          isFiniteNumber(rawRestore.y) &&
          isFiniteNumber(rawRestore.width) &&
          isFiniteNumber(rawRestore.height)
            ? {
                x: rawRestore.x,
                y: rawRestore.y,
                width: Math.max(MIN_WINDOW_WIDTH, rawRestore.width),
                height: Math.max(MIN_WINDOW_HEIGHT, rawRestore.height),
              }
            : undefined;
        windows[key] = {
          open: typeof entry.open === "boolean" ? entry.open : defaults.windows[key].open,
          minimized: typeof entry.minimized === "boolean" ? entry.minimized : defaults.windows[key].minimized,
          maximized: typeof entry.maximized === "boolean" ? entry.maximized : defaults.windows[key].maximized,
          x: isFiniteNumber(entry.x) ? entry.x : defaults.windows[key].x,
          y: isFiniteNumber(entry.y) ? entry.y : defaults.windows[key].y,
          width: isFiniteNumber(entry.width) ? Math.max(MIN_WINDOW_WIDTH, entry.width) : defaults.windows[key].width,
          height: isFiniteNumber(entry.height) ? Math.max(MIN_WINDOW_HEIGHT, entry.height) : defaults.windows[key].height,
          z: isFiniteNumber(entry.z) ? entry.z : defaults.windows[key].z,
          ...(restore ? { restore } : {}),
        };
      }
    }

    let icons = { ...defaults.icons };
    const rawIcons = parsed.icons as Record<string, unknown> | undefined;
    if (rawIcons && typeof rawIcons === "object") {
      const seenCoords = new Set<string>();
      let hasCollision = false;
      for (const key of keys) {
        const entry = rawIcons[key] as Record<string, unknown> | undefined;
        if (entry && typeof entry === "object" && isFiniteNumber(entry.x) && isFiniteNumber(entry.y)) {
          const coordKey = `${Math.round(entry.x)}:${Math.round(entry.y)}`;
          if (seenCoords.has(coordKey)) {
            hasCollision = true;
          }
          seenCoords.add(coordKey);
          icons[key] = { x: entry.x, y: entry.y };
        }
      }
      if (hasCollision) {
        icons = { ...defaults.icons };
      }
    }

    const rawPrefs = parsed.prefs as Record<string, unknown> | undefined;
    const prefs: DesktopPrefs = {
      scanlines: typeof rawPrefs?.scanlines === "boolean" ? rawPrefs.scanlines : defaults.prefs.scanlines,
      grid: typeof rawPrefs?.grid === "boolean" ? rawPrefs.grid : defaults.prefs.grid,
    };

    return { windows, icons, prefs };
  } catch {
    return defaults;
  }
}
