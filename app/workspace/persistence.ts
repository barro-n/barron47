export const WORKSPACE_STORAGE_KEY = "barron47-workspace-v1";
export type SnapSide = "left" | "right";
export type WindowBounds = { x: number; y: number; w: number; h: number };
type DesktopBounds = { top: number; height: number };
export type SavedWindow = WindowBounds & {
  id: string;
  minimized: boolean;
  maximized: boolean;
  snapSide?: SnapSide;
  restoreBounds?: WindowBounds;
};

export function snappedWindowBounds(side: SnapSide, width: number, desktop: DesktopBounds): WindowBounds {
  const half = Math.floor(width / 2);
  return { x: side === "left" ? 0 : half, y: desktop.top, w: side === "left" ? half : width - half, h: desktop.height };
}

/** Dragging away from a snap region reduces its height by one third. */
export function unsnappedDragHeight(snappedHeight: number): number {
  return Math.max(240, Math.round(snappedHeight * 2 / 3));
}

function validBounds(value: unknown): value is WindowBounds {
  if (!value || typeof value !== "object") return false;
  const rect = value as WindowBounds;
  return [rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) && rect.w > 0 && rect.h > 0;
}

function clampBounds(rect: WindowBounds, width: number, height: number): WindowBounds {
  const w = Math.min(Math.max(300, rect.w), Math.max(300, width));
  const h = Math.min(Math.max(260, rect.h), Math.max(260, height - 100));
  return { x: Math.max(0, Math.min(rect.x, width - w)), y: Math.max(60, Math.min(rect.y, height - 100)), w, h };
}

export function restoreWindows(raw: string | null, validIds: readonly string[], width: number, height: number, desktop?: DesktopBounds): SavedWindow[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (!Array.isArray(saved)) return [];
    const seen = new Set<string>();
    return saved.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const win = entry as SavedWindow;
      if (!validIds.includes(win.id) || seen.has(win.id) || !validBounds(win)) return [];
      seen.add(win.id);
      const rect = clampBounds(win, width, height);
      const restored: SavedWindow = { id: win.id, ...rect, minimized: win.minimized === true, maximized: win.maximized === true };
      const previous = validBounds(win.restoreBounds) ? clampBounds(win.restoreBounds, width, height) : undefined;
      let side: SnapSide | undefined = win.snapSide === "left" || win.snapSide === "right" ? win.snapSide : undefined;
      // Old workspaces saved the pre-snap rectangle, but had no explicit side.
      if (!side && previous) side = win.x <= 1 ? "left" : "right";
      // Recover old Multivision layouts whose restore rectangle was discarded
      // by a previous reload, provided the geometry still matches a snap zone.
      if (!side && win.id === "raptor" && !win.maximized && desktop && width > 820) {
        for (const candidate of ["left", "right"] as const) {
          const zone = snappedWindowBounds(candidate, width, desktop);
          if (Math.abs(win.x - zone.x) <= 1 && Math.abs(win.w - zone.w) <= 1 &&
              Math.abs(win.y - zone.y) <= 20 && Math.abs(win.h - zone.h) <= 24) {
            side = candidate;
            break;
          }
        }
      }
      if (!side) return [restored];
      return [{
        ...restored,
        ...(desktop && width > 780 ? snappedWindowBounds(side, width, desktop) : {}),
        snapSide: side,
        restoreBounds: previous ?? rect,
      }];
    });
  } catch { return []; }
}
