import type { ResizeEdge, WindowBounds } from "../window-state.ts";

export type Size = Pick<WindowBounds, "width" | "height">;
export type Rect = WindowBounds;
export type Snap = "full" | "left" | "right" | "nw" | "ne" | "sw" | "se";
export type Position = Snap | "directory" | "library" | "broadcast" | Rect;
export const edges: ResizeEdge[] = ["n", "s", "e", "w", "nw", "ne", "sw", "se"];
const gap = 14;
const minWidth = 320;
const minHeight = 248;
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
export function fit(rect: Rect, size: Size): Rect {
  const width = Math.min(size.width, Math.max(minWidth, rect.width));
  const height = Math.min(size.height, Math.max(minHeight, rect.height));
  return {
    x: clamp(rect.x, 0, size.width - width),
    y: clamp(rect.y, 0, size.height - height),
    width,
    height,
  };
}

export function bounds(position: Position, size: Size): Rect {
  const { width: w, height: h } = size;
  if (typeof position !== "string") return fit(position, size);
  if (position === "full") return { x: 0, y: 0, width: w, height: h };
  const preset = ["directory", "library", "broadcast"].includes(position);
  const x = Math.round((w - 3 * gap) * (preset ? 0.565 : 0.5));
  const y = Math.round((h - 3 * gap) * (preset ? 0.545 : 0.5));
  const right = ["right", "ne", "se", "broadcast"].includes(position);
  const bottom = ["sw", "se", "library"].includes(position);
  const tall = ["left", "right", "broadcast"].includes(position);
  return fit(
    {
      x: right ? x + 2 * gap : gap,
      y: bottom ? y + 2 * gap : gap,
      width: right ? w - x - 3 * gap : x,
      height: tall ? h - 2 * gap : bottom ? h - y - 3 * gap : y,
    },
    size,
  );
}

export function snapTarget(x: number, y: number, size: Size): Snap | null {
  const side = x < 24 ? "left" : x > size.width - 24 ? "right" : null;
  if (side && size.height >= 2 * minHeight + 3 * gap) {
    if (y < 54) return side === "left" ? "nw" : "ne";
    if (y > size.height - 54) return side === "left" ? "sw" : "se";
  }
  return side ?? (y < 16 ? "full" : null);
}

export function resize(r: Rect, edge: ResizeEdge, dx: number, dy: number, size: Size): Rect {
  const x = edge.includes("w") ? clamp(r.x + dx, 0, r.x + r.width - minWidth) : r.x;
  const y = edge.includes("n") ? clamp(r.y + dy, 0, r.y + r.height - minHeight) : r.y;
  const right = edge.includes("e") ? clamp(r.x + r.width + dx, x + minWidth, size.width) : r.x + r.width;
  const bottom = edge.includes("s")
    ? clamp(r.y + r.height + dy, y + minHeight, size.height)
    : r.y + r.height;
  return { x, y, width: right - x, height: bottom - y };
}

export function floating(size: Size, index: number, preferred?: Size): Rect {
  const offset = ((index % 4) - 1.5) * 22;
  const width = preferred ? Math.min(preferred.width, size.width) : Math.min(1040, Math.round(size.width * 0.84));
  const height = preferred ? Math.min(preferred.height, size.height) : Math.min(840, Math.round(size.height * 0.86));
  return fit(
    {
      x: Math.round((size.width - width) / 2) + offset,
      y: Math.round((size.height - height) / 2) + offset,
      width,
      height,
    },
    size,
  );
}

// Fill the last row even for odd counts. Never overlap just to fit more panes.
export function tiles(count: number, size: Size): Rect[] {
  if (count < 1) return [];
  const maxCols = Math.floor((size.width - gap) / (minWidth + gap));
  const maxRows = Math.floor((size.height - gap) / (minHeight + gap));
  if (count > maxRows * maxCols) return [];
  const cols = clamp(Math.ceil(Math.sqrt(count)), Math.ceil(count / maxRows), maxCols);
  const rows = Math.ceil(count / cols);
  const height = (size.height - gap) / rows;
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols),
      col = i % cols;
    const width = (size.width - gap) / Math.min(cols, count - row * cols);
    return {
      x: gap + Math.round(col * width),
      y: gap + Math.round(row * height),
      width: Math.round((col + 1) * width) - Math.round(col * width) - gap,
      height: Math.round((row + 1) * height) - Math.round(row * height) - gap,
    };
  });
}
