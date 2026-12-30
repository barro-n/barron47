import { getCanvasBackupDir, writeDailyCanvasBackup } from "./canvas-backup.ts";
import { readJsonSafe, statJsonFile, writeJsonAtomic } from "./json-store.ts";

let lastBackedUpDateKey = "";

export const CANVAS_WIDTH = 6000;
export const CANVAS_HEIGHT = 4000;
export const CANVAS_MIN_COORD = 0;
export const CANVAS_MAX_X = 6000;
export const CANVAS_MAX_Y = 4000;
export const MAX_CANVAS_STROKES = 5000;
export const MAX_POINTS_PER_STROKE = 600;

export type CanvasBrush = "pen" | "marker" | "spray" | "calligraphy" | "neon" | "eraser";

export const VALID_BRUSHES = new Set<CanvasBrush>([
  "pen",
  "marker",
  "spray",
  "calligraphy",
  "neon",
  "eraser",
]);

export type CanvasPoint = [number, number];

export type CanvasStroke = {
  id: string;
  seq: number;
  brush: CanvasBrush;
  color: string;
  size: number;
  points: CanvasPoint[];
  author: string;
  userId: string | null;
  createdAt: string;
};

type CanvasDocument = {
  version: number;
  nextSeq: number;
  resetAt: string | null;
  strokes: CanvasStroke[];
};

const EMPTY_DOC: CanvasDocument = {
  version: 1,
  nextSeq: 1,
  resetAt: null,
  strokes: [],
};

import path from "node:path";

type CanvasCacheEntry = {
  filePath: string;
  mtimeMs: number;
  size: number;
  doc: CanvasDocument;
};

let canvasCache: CanvasCacheEntry | null = null;

export function getCanvasFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "canvas.json");
}

function normalizeCanvasDoc(parsed: Partial<CanvasDocument> | null | undefined): CanvasDocument {
  const strokes = Array.isArray(parsed?.strokes) ? (parsed.strokes as CanvasStroke[]) : [];
  const maxSeq = strokes.reduce((m, s) => (typeof s.seq === "number" && s.seq > m ? s.seq : m), 0);
  return {
    version: 1,
    nextSeq:
      typeof parsed?.nextSeq === "number" && parsed.nextSeq > maxSeq ? parsed.nextSeq : maxSeq + 1,
    resetAt: typeof parsed?.resetAt === "string" ? parsed.resetAt : null,
    strokes,
  };
}

function loadCanvasDoc(options?: { strict?: boolean }): CanvasDocument {
  const filePath = getCanvasFilePath();
  const stat = statJsonFile(filePath);
  if (
    stat &&
    canvasCache &&
    canvasCache.filePath === filePath &&
    canvasCache.mtimeMs === stat.mtimeMs &&
    canvasCache.size === stat.size
  ) {
    return canvasCache.doc;
  }

  const res = readJsonSafe<Partial<CanvasDocument>>(filePath);
  if (res.status === "missing") {
    canvasCache = null;
    return { ...EMPTY_DOC, strokes: [] };
  }
  if (res.status === "error") {
    console.error(`[canvas-store] Failed to read ${filePath}:`, res.error);
    if (options?.strict) {
      throw new Error("Canvas storage is temporarily unreadable.");
    }
    if (canvasCache && canvasCache.filePath === filePath) {
      return canvasCache.doc;
    }
    return { ...EMPTY_DOC, strokes: [] };
  }

  const doc = normalizeCanvasDoc(res.value);
  canvasCache = {
    filePath,
    mtimeMs: res.stat.mtimeMs,
    size: res.stat.size,
    doc,
  };
  return doc;
}

function saveCanvasDoc(doc: CanvasDocument): void {
  const filePath = getCanvasFilePath();
  writeJsonAtomic(filePath, doc);
  const stat = statJsonFile(filePath);
  canvasCache = stat
    ? { filePath, mtimeMs: stat.mtimeMs, size: stat.size, doc }
    : null;
  const todayKey = new Date().toISOString().slice(0, 10);
  if (lastBackedUpDateKey !== todayKey && doc.strokes.length > 0) {
    try {
      writeDailyCanvasBackup(getCanvasBackupDir(), doc);
      lastBackedUpDateKey = todayKey;
    } catch {
      // Never fail live drawing writes if backup directory is unavailable.
    }
  }
}

export function getCanvasDelta(sinceSeq: number): {
  width: number;
  height: number;
  nextSeq: number;
  resetAt: string | null;
  strokes: CanvasStroke[];
} {
  const doc = loadCanvasDoc();
  const safeSince = Number.isFinite(sinceSeq) && sinceSeq > 0 ? Math.floor(sinceSeq) : 0;
  const strokes = safeSince > 0 ? doc.strokes.filter((s) => s.seq > safeSince) : doc.strokes;
  return {
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    nextSeq: doc.nextSeq,
    resetAt: doc.resetAt,
    strokes,
  };
}

export function addCanvasStroke(input: {
  brush: unknown;
  color: unknown;
  size: unknown;
  points: unknown;
  author: string;
  userId: string | null;
}): { ok: true; stroke: CanvasStroke } | { ok: false; status: number; error: string } {
  const brush = typeof input.brush === "string" ? input.brush.trim().toLowerCase() : "pen";
  if (!VALID_BRUSHES.has(brush as CanvasBrush)) {
    return { ok: false, status: 400, error: "Invalid brush type." };
  }

  const rawColor = typeof input.color === "string" ? input.color.trim() : "#000000";
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor.toLowerCase() : "#000000";

  const rawSize = typeof input.size === "number" ? input.size : NaN;
  if (!Number.isFinite(rawSize) || rawSize < 1 || rawSize > 500) {
    return { ok: false, status: 400, error: "Brush size must be between 1 and 500." };
  }
  const size = Math.round(rawSize * 10) / 10;

  if (!Array.isArray(input.points) || input.points.length === 0) {
    return { ok: false, status: 400, error: "Stroke must contain at least one point." };
  }

  const points: CanvasPoint[] = [];
  const step = Math.max(1, Math.ceil(input.points.length / MAX_POINTS_PER_STROKE));
  for (let i = 0; i < input.points.length; i += step) {
    const pt = input.points[i];
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const x = Number(pt[0]);
    const y = Number(pt[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    points.push([
      Math.max(CANVAS_MIN_COORD, Math.min(CANVAS_MAX_X, Math.round(x * 10) / 10)),
      Math.max(CANVAS_MIN_COORD, Math.min(CANVAS_MAX_Y, Math.round(y * 10) / 10)),
    ]);
  }
  // Always include final point for accurate stroke endpoints
  const lastRaw = input.points[input.points.length - 1];
  if (Array.isArray(lastRaw) && lastRaw.length >= 2) {
    const lx = Number(lastRaw[0]);
    const ly = Number(lastRaw[1]);
    if (Number.isFinite(lx) && Number.isFinite(ly)) {
      const clamped: CanvasPoint = [
        Math.max(CANVAS_MIN_COORD, Math.min(CANVAS_MAX_X, Math.round(lx * 10) / 10)),
        Math.max(CANVAS_MIN_COORD, Math.min(CANVAS_MAX_Y, Math.round(ly * 10) / 10)),
      ];
      const prev = points[points.length - 1];
      if (!prev || prev[0] !== clamped[0] || prev[1] !== clamped[1]) {
        points.push(clamped);
      }
    }
  }

  if (points.length === 0) {
    return { ok: false, status: 400, error: "No valid points in stroke." };
  }

  let doc: CanvasDocument;
  try {
    doc = loadCanvasDoc({ strict: true });
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: err instanceof Error ? err.message : "Canvas storage is unavailable.",
    };
  }
  const seq = doc.nextSeq;
  const stroke: CanvasStroke = {
    id: `${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 6)}`,
    seq,
    brush: brush as CanvasBrush,
    color,
    size,
    points,
    author: input.author.slice(0, 24) || "guest",
    userId: input.userId,
    createdAt: new Date().toISOString(),
  };

  doc.nextSeq = seq + 1;
  doc.strokes.push(stroke);
  if (doc.strokes.length > MAX_CANVAS_STROKES) {
    doc.strokes = doc.strokes.slice(-MAX_CANVAS_STROKES);
  }
  saveCanvasDoc(doc);

  return { ok: true, stroke };
}

export function deleteCanvasStroke(
  id: string,
  requester: { userId: string | null; isAdmin: boolean },
): { ok: boolean; status: number; error?: string } {
  let doc: CanvasDocument;
  try {
    doc = loadCanvasDoc({ strict: true });
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: err instanceof Error ? err.message : "Canvas storage is unavailable.",
    };
  }
  const idx = doc.strokes.findIndex((s) => s.id === id);
  if (idx < 0) return { ok: false, status: 404, error: "Stroke not found." };
  const target = doc.strokes[idx];
  const isOwner = Boolean(requester.userId && target.userId === requester.userId);
  if (!requester.isAdmin && !isOwner) {
    return { ok: false, status: 403, error: "You can only undo your own strokes." };
  }
  doc.strokes.splice(idx, 1);
  doc.resetAt = new Date().toISOString();
  saveCanvasDoc(doc);
  return { ok: true, status: 200 };
}

export function clearCanvasDoc(): { resetAt: string } {
  try {
    const current = loadCanvasDoc({ strict: false });
    if (current.strokes.length > 0) {
      writeDailyCanvasBackup(getCanvasBackupDir(), current, { force: true });
    }
  } catch {
    // Best-effort pre-clear snapshot
  }
  const resetAt = new Date().toISOString();
  saveCanvasDoc({
    version: 1,
    nextSeq: 1,
    resetAt,
    strokes: [],
  });
  return { resetAt };
}

export function restoreCanvasDocFromBackup(rawDoc: unknown): { ok: boolean; count: number } {
  const normalized = normalizeCanvasDoc((rawDoc && typeof rawDoc === "object" ? rawDoc : null) as Partial<CanvasDocument> | null);
  const resetAt = new Date().toISOString();
  saveCanvasDoc({
    ...normalized,
    resetAt,
  });
  return { ok: true, count: normalized.strokes.length };
}
