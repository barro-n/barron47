"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { AppLoadingBar } from "@/app/components/AppLoadingBar";
import "./canvas.css";

const WORLD_WIDTH = 6000;
const WORLD_HEIGHT = 4000;
const MAX_ZOOM = 6;
const POLL_INTERVAL_MS = 1200;

type CanvasBrush = "pen" | "marker" | "spray" | "calligraphy" | "neon" | "eraser";
type ShapeMode = "freehand" | "line" | "rect" | "circle";
type CanvasPoint = [number, number];

type SavedStrokePayload = {
  brush: CanvasBrush;
  color: string;
  size: number;
  points: CanvasPoint[];
};

const SHAPES: Array<{ id: ShapeMode; label: string }> = [
  { id: "freehand", label: "Free" },
  { id: "line", label: "Line" },
  { id: "rect", label: "Rect" },
  { id: "circle", label: "Circle" },
];

function buildShapePoints(mode: ShapeMode, start: CanvasPoint, end: CanvasPoint): CanvasPoint[] {
  const clampPt = (x: number, y: number): CanvasPoint => [
    Math.max(0, Math.min(WORLD_WIDTH, Math.round(x * 10) / 10)),
    Math.max(0, Math.min(WORLD_HEIGHT, Math.round(y * 10) / 10)),
  ];
  const [x0, y0] = start;
  const [x1, y1] = end;
  if (mode === "line") return [clampPt(x0, y0), clampPt(x1, y1)];
  if (mode === "rect") {
    const corners: CanvasPoint[] = [
      clampPt(x0, y0),
      clampPt(x1, y0),
      clampPt(x1, y1),
      clampPt(x0, y1),
    ];
    const pts: CanvasPoint[] = [corners[0]];
    for (let e = 0; e < 4; e++) {
      const [ax, ay] = corners[e];
      const [bx, by] = corners[(e + 1) % 4];
      const dist = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.min(24, Math.round(dist / 16)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        pts.push(clampPt(ax + (bx - ax) * t, ay + (by - ay) * t));
      }
      // Repeat each corner (before the final close) so quadraticCurveTo keeps sharp 90-degree corners.
      if (e < 3) {
        pts.push(corners[(e + 1) % 4]);
      }
    }
    return pts;
  }
  // Circle / ellipse inscribed in drag box
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = Math.abs(x1 - x0) / 2;
  const ry = Math.abs(y1 - y0) / 2;
  const pts: CanvasPoint[] = [];
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push(clampPt(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry));
  }
  return pts;
}

type CanvasStroke = {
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

type AuthUser = {
  id: string;
  username: string;
  role: "admin" | "user";
};

const BRUSHES: Array<{ id: CanvasBrush; label: string }> = [
  { id: "pen", label: "Pen" },
  { id: "marker", label: "Marker" },
  { id: "spray", label: "Spray" },
  { id: "calligraphy", label: "Callig" },
  { id: "neon", label: "Neon" },
  { id: "eraser", label: "Eraser" },
];

const SIZE_PRESETS = [2, 8, 24, 64, 160, 320];

const PALETTE: Array<{ hex: string; name: string }> = [
  { hex: "#000000", name: "Black" },
  { hex: "#374151", name: "Charcoal" },
  { hex: "#6b7280", name: "Slate" },
  { hex: "#9ca3af", name: "Silver" },
  { hex: "#d1d5db", name: "Light Gray" },
  { hex: "#ffffff", name: "White" },
  { hex: "#4a0f1c", name: "Deep Maroon" },
  { hex: "#6d1a2c", name: "Maroon" },
  { hex: "#dc2626", name: "Crimson" },
  { hex: "#f97316", name: "Orange" },
  { hex: "#f59e0b", name: "Amber" },
  { hex: "#facc15", name: "Gold" },
  { hex: "#84cc16", name: "Lime" },
  { hex: "#16a34a", name: "Green" },
  { hex: "#059669", name: "Emerald" },
  { hex: "#14b8a6", name: "Teal" },
  { hex: "#06b6d4", name: "Cyan" },
  { hex: "#0284c7", name: "Sky Blue" },
  { hex: "#2563eb", name: "Royal Blue" },
  { hex: "#4f46e5", name: "Indigo" },
  { hex: "#7c3aed", name: "Violet" },
  { hex: "#9333ea", name: "Purple" },
  { hex: "#db2777", name: "Magenta" },
  { hex: "#fb7185", name: "Rose" },
  { hex: "#78350f", name: "Dark Brown" },
  { hex: "#a16207", name: "Ochre" },
  { hex: "#d97706", name: "Warm Amber" },
  { hex: "#fda4af", name: "Peach" },
];

/** Deterministic pseudo-random generator seeded by stroke ID so spray art renders identically for everyone. */
function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function nextRand(state: { seed: number }): number {
  state.seed = (state.seed * 1664525 + 1013904223) >>> 0;
  return state.seed / 0xffffffff;
}

function strokeIntersectsView(
  stroke: CanvasStroke,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): boolean {
  const pad = Math.max(16, stroke.size * 2.2);
  for (let i = 0; i < stroke.points.length; i++) {
    const [px, py] = stroke.points[i];
    if (px + pad >= minX && px - pad <= maxX && py + pad >= minY && py - pad <= maxY) {
      return true;
    }
  }
  return false;
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Pick<CanvasStroke, "id" | "brush" | "color" | "size" | "points">,
) {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (stroke.brush === "eraser") {
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = "#ffffff";
    ctx.lineWidth = stroke.size;
    ctx.beginPath();
    if (pts.length === 1) {
      ctx.arc(pts[0][0], pts[0][1], stroke.size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (stroke.brush === "spray") {
    const rng = { seed: hashSeed(stroke.id) };
    const radius = Math.max(4, stroke.size * 1.15);
    const density = Math.max(8, Math.min(36, Math.round(stroke.size * 1.2)));
    ctx.fillStyle = stroke.color;
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      for (let d = 0; d < density; d++) {
        const angle = nextRand(rng) * Math.PI * 2;
        const r = Math.sqrt(nextRand(rng)) * radius;
        const dotSize = Math.max(1, Math.min(3.5, stroke.size * 0.08 + 0.8));
        ctx.fillRect(px + Math.cos(angle) * r, py + Math.sin(angle) * r, dotSize, dotSize);
      }
    }
    ctx.restore();
    return;
  }

  if (stroke.brush === "calligraphy") {
    const half = Math.max(1, stroke.size * 0.55);
    const dx = Math.cos(-Math.PI / 4) * half;
    const dy = Math.sin(-Math.PI / 4) * half;
    ctx.fillStyle = stroke.color;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = 1;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0] - dx, pts[0][1] - dy);
      ctx.lineTo(pts[0][0] + dx, pts[0][1] + dy);
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else {
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1];
        const [x1, y1] = pts[i];
        ctx.beginPath();
        ctx.moveTo(x0 - dx, y0 - dy);
        ctx.lineTo(x0 + dx, y0 + dy);
        ctx.lineTo(x1 + dx, y1 + dy);
        ctx.lineTo(x1 - dx, y1 - dy);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  if (stroke.brush === "marker") {
    ctx.globalAlpha = 0.36;
    ctx.lineCap = "square";
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.size * 1.35;
  } else if (stroke.brush === "neon") {
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.size;
    ctx.shadowColor = stroke.color;
    ctx.shadowBlur = Math.max(10, stroke.size * 1.8);
  } else {
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.size;
  }

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], Math.max(0.75, ctx.lineWidth / 2), 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
  }

  if (stroke.brush === "neon" && pts.length > 0) {
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#ffffff";
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = Math.max(1, stroke.size * 0.32);
    ctx.stroke();
  }

  ctx.restore();
}

export default function CanvasApp() {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [brush, setBrush] = useState<CanvasBrush>("pen");
  const [shapeMode, setShapeMode] = useState<ShapeMode>("freehand");
  const [color, setColor] = useState("#6d1a2c");
  const [size, setSize] = useState(6);
  const [toolMode, setToolMode] = useState<"draw" | "pan">("draw");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [camCoord, setCamCoord] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });

  const [strokeCount, setStrokeCount] = useState(0);
  const [lastAuthor, setLastAuthor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<"saved" | "syncing" | "error">("saved");
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [bootProgress, setBootProgress] = useState(15);
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState("");
  const [clearing, setClearing] = useState(false);
  const [authPromptOpen, setAuthPromptOpen] = useState(false);

  const strokesRef = useRef<CanvasStroke[]>([]);
  const lastSeqRef = useRef(0);
  const resetAtRef = useRef<string | null>(null);
  const myStrokeIdsRef = useRef<string[]>([]);
  const redoStackRef = useRef<SavedStrokePayload[]>([]);
  const pendingPostsRef = useRef(0);
  const activeStrokeRef = useRef<CanvasStroke | null>(null);
  const shapeOriginRef = useRef<CanvasPoint | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number; pointerType: string }>>(new Map());
  const suppressDrawUntilAllUpRef = useRef(false);
  const pinchRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const rafRef = useRef<number | null>(null);

  const getMinZoom = useCallback(() => {
    const vp = viewportRef.current;
    const vw = vp?.clientWidth ?? 800;
    const vh = vp?.clientHeight ?? 600;
    // Cover the entire viewport so every visible pixel is inside the editable 6000x4000 canvas
    return Math.max(0.05, vw / WORLD_WIDTH, vh / WORLD_HEIGHT);
  }, []);

  const clampPan = useCallback((nextZoom: number, nextPan: { x: number; y: number }) => {
    const vp = viewportRef.current;
    const vw = vp?.clientWidth ?? 800;
    const vh = vp?.clientHeight ?? 600;
    const scaledW = WORLD_WIDTH * nextZoom;
    const scaledH = WORLD_HEIGHT * nextZoom;

    let x = nextPan.x;
    if (scaledW <= vw) x = (vw - scaledW) / 2;
    else x = Math.max(vw - scaledW, Math.min(0, x));

    let y = nextPan.y;
    if (scaledH <= vh) y = (vh - scaledH) / 2;
    else y = Math.max(vh - scaledH, Math.min(0, y));

    return { x, y };
  }, []);

  const renderViewport = useCallback(() => {
    const canvas = canvasRef.current;
    const vp = viewportRef.current;
    if (!canvas || !vp) return;
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    if (vw <= 0 || vh <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.floor(vw * dpr);
    const targetH = Math.floor(vh * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Fill entire viewport with solid pure white drawable space
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);

    const z = zoomRef.current;
    const p = panRef.current;
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * p.x, dpr * p.y);

    // Viewport bounds in world coords for fast culling
    const minX = -p.x / z;
    const minY = -p.y / z;
    const maxX = (vw - p.x) / z;
    const maxY = (vh - p.y) / z;

    for (const s of strokesRef.current) {
      if (strokeIntersectsView(s, minX, minY, maxX, maxY)) {
        drawStroke(ctx, s);
      }
    }
    if (activeStrokeRef.current) {
      drawStroke(ctx, activeStrokeRef.current);
    }
  }, []);

  const scheduleRender = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      renderViewport();
    });
  }, [renderViewport]);

  const applyView = useCallback(
    (nextZoom: number, nextPan: { x: number; y: number }) => {
      const minZoom = getMinZoom();
      const clampedZoom = Math.max(minZoom, Math.min(MAX_ZOOM, nextZoom));
      const clampedPan = clampPan(clampedZoom, nextPan);
      zoomRef.current = clampedZoom;
      panRef.current = clampedPan;
      setZoom(clampedZoom);

      const vp = viewportRef.current;
      const cx = vp ? Math.round((vp.clientWidth / 2 - clampedPan.x) / clampedZoom) : WORLD_WIDTH / 2;
      const cy = vp ? Math.round((vp.clientHeight / 2 - clampedPan.y) / clampedZoom) : WORLD_HEIGHT / 2;
      setCamCoord({ x: cx, y: cy });
      scheduleRender();
    },
    [clampPan, getMinZoom, scheduleRender],
  );

  const centerView = useCallback(() => {
    const vp = viewportRef.current;
    const vw = vp?.clientWidth ?? 800;
    const vh = vp?.clientHeight ?? 600;
    const targetZoom = getMinZoom();
    applyView(targetZoom, {
      x: (vw - WORLD_WIDTH * targetZoom) / 2,
      y: (vh - WORLD_HEIGHT * targetZoom) / 2,
    });
  }, [applyView, getMinZoom]);

  const fetchDelta = useCallback(
    async (forceFull = false) => {
      try {
        const since = forceFull ? 0 : lastSeqRef.current;
        const res = await fetch(`/api/canvas?since=${since}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          nextSeq?: number;
          resetAt?: string | null;
          strokes?: CanvasStroke[];
        };

        const incomingReset = data.resetAt ?? null;
        if (forceFull || (incomingReset && incomingReset !== resetAtRef.current)) {
          resetAtRef.current = incomingReset;
          if (!forceFull && since > 0) {
            const fullRes = await fetch("/api/canvas?since=0", { cache: "no-store" });
            if (!fullRes.ok) return;
            const fullData = (await fullRes.json()) as {
              resetAt?: string | null;
              strokes?: CanvasStroke[];
            };
            resetAtRef.current = fullData.resetAt ?? incomingReset;
            const full = Array.isArray(fullData.strokes) ? fullData.strokes : [];
            strokesRef.current = full;
            lastSeqRef.current = full.reduce((m, s) => (s.seq > m ? s.seq : m), 0);
            setStrokeCount(full.length);
            setLastAuthor(full[full.length - 1]?.author ?? null);
            scheduleRender();
            return;
          }
          const full = Array.isArray(data.strokes) ? data.strokes : [];
          strokesRef.current = full;
          lastSeqRef.current = full.reduce((m, s) => (s.seq > m ? s.seq : m), 0);
          setStrokeCount(full.length);
          setLastAuthor(full[full.length - 1]?.author ?? null);
          scheduleRender();
          return;
        }

        if (Array.isArray(data.strokes) && data.strokes.length > 0) {
          const seen = new Set(strokesRef.current.map((s) => s.id));
          let added = 0;
          for (const s of data.strokes) {
            if (seen.has(s.id)) continue;
            seen.add(s.id);
            strokesRef.current.push(s);
            if (s.seq > lastSeqRef.current) lastSeqRef.current = s.seq;
            added += 1;
          }
          if (added > 0) {
            setStrokeCount(strokesRef.current.length);
            const last = strokesRef.current[strokesRef.current.length - 1];
            if (last) setLastAuthor(last.author);
            scheduleRender();
          }
        }
        setError(null);
      } catch {
        // Ignore transient polling failures
      }
    },
    [scheduleRender],
  );

  // Initial load, resize observer, auth check, and live polling
  useEffect(() => {
    let active = true;
    const vp = viewportRef.current;

    const boot = async () => {
      try {
        setBootProgress(25);
        const sessionTask = fetch("/api/auth/session", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((raw) => {
            if (!active) return;
            const data = raw as { authenticated?: boolean; user?: AuthUser } | null;
            if (data?.authenticated && data.user) setCurrentUser(data.user);
          })
          .catch(() => {});

        setBootProgress(50);
        await fetchDelta(true);
        if (!active) return;

        setBootProgress(82);
        await sessionTask;
        if (!active) return;

        centerView();
        renderViewport();
        setBootProgress(100);
      } finally {
        if (active) {
          window.requestAnimationFrame(() => {
            if (active) {
              readyRef.current = true;
              setReady(true);
            }
          });
        }
      }
    };

    const initTimer = window.setTimeout(() => {
      void boot();
    }, 0);

    const observer = new ResizeObserver(() => {
      if (!readyRef.current) {
        scheduleRender();
        return;
      }
      applyView(zoomRef.current, panRef.current);
      renderViewport();
    });
    if (vp) observer.observe(vp);

    const pollId = window.setInterval(() => {
      if (!document.hidden && !activeStrokeRef.current && pendingPostsRef.current === 0) {
        void fetchDelta(false);
      }
    }, POLL_INTERVAL_MS);

    return () => {
      active = false;
      window.clearTimeout(initTimer);
      window.clearInterval(pollId);
      observer.disconnect();
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [applyView, centerView, fetchDelta, renderViewport, scheduleRender]);

  // Spacebar temporary pan mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.code === "Space") setSpaceHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceHeld(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  const effectivePanMode = !currentUser || toolMode === "pan" || spaceHeld;

  const clientToWorld = useCallback((clientX: number, clientY: number): CanvasPoint | null => {
    const vp = viewportRef.current;
    if (!vp) return null;
    const rect = vp.getBoundingClientRect();
    const x = (clientX - rect.left - panRef.current.x) / zoomRef.current;
    const y = (clientY - rect.top - panRef.current.y) / zoomRef.current;
    return [x, y];
  }, []);

  const zoomAt = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      const focalX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
      const focalY = clientY !== undefined ? clientY - rect.top : rect.height / 2;

      const oldZoom = zoomRef.current;
      const newZoom = Math.max(getMinZoom(), Math.min(MAX_ZOOM, oldZoom * factor));
      if (newZoom === oldZoom) return;

      const worldX = (focalX - panRef.current.x) / oldZoom;
      const worldY = (focalY - panRef.current.y) / oldZoom;
      applyView(newZoom, {
        x: focalX - worldX * newZoom,
        y: focalY - worldY * newZoom,
      });
    },
    [applyView, getMinZoom],
  );

  // Wheel: Ctrl/Cmd+wheel (pinch) zooms smoothly at cursor; normal wheel pans.
  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const clampedDelta = Math.max(-40, Math.min(40, e.deltaY));
      const factor = Math.exp(-clampedDelta * 0.004);
      zoomAt(factor, e.clientX, e.clientY);
      return;
    }
    const dx = e.shiftKey ? -e.deltaY : -e.deltaX;
    const dy = e.shiftKey ? 0 : -e.deltaY;
    applyView(zoomRef.current, {
      x: panRef.current.x + dx,
      y: panRef.current.y + dy,
    });
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      pointerType: e.pointerType,
    });

    // Multi-touch (2+ fingers): immediately cancel any active stroke and enter pinch-zoom/pan!
    if (activePointersRef.current.size >= 2) {
      activeStrokeRef.current = null;
      shapeOriginRef.current = null;
      panDragRef.current = null;
      suppressDrawUntilAllUpRef.current = true;
      const pts = Array.from(activePointersRef.current.values());
      const [p0, p1] = pts;
      pinchRef.current = {
        dist: Math.max(1, Math.hypot(p1.x - p0.x, p1.y - p0.y)),
        midX: (p0.x + p1.x) / 2,
        midY: (p0.y + p1.y) / 2,
      };
      setIsPanning(true);
      scheduleRender();
      return;
    }

    const isMiddleOrRight = e.button === 1 || e.button === 2;
    if (effectivePanMode || isMiddleOrRight) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: panRef.current.x,
        origY: panRef.current.y,
      };
      return;
    }

    if (e.button !== 0 || !currentUser || suppressDrawUntilAllUpRef.current) return;
    const pt = clientToWorld(e.clientX, e.clientY);
    if (!pt) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    const startPt: CanvasPoint = [
      Math.max(0, Math.min(WORLD_WIDTH, Math.round(pt[0] * 10) / 10)),
      Math.max(0, Math.min(WORLD_HEIGHT, Math.round(pt[1] * 10) / 10)),
    ];
    shapeOriginRef.current = shapeMode === "freehand" ? null : startPt;

    const localStroke: CanvasStroke = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      seq: lastSeqRef.current + 1,
      brush,
      color,
      size,
      points: [startPt],
      author: currentUser?.username || "guest",
      userId: currentUser?.id || null,
      createdAt: new Date().toISOString(),
    };
    activeStrokeRef.current = localStroke;
    scheduleRender();
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        pointerType: e.pointerType,
      });
    }

    const vp = viewportRef.current;
    if (vp && e.pointerType !== "touch") {
      const rect = vp.getBoundingClientRect();
      setCursorPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }

    // Two-finger pinch-zoom + pan
    if (activePointersRef.current.size >= 2 && pinchRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const [p0, p1] = pts;
      const dist = Math.max(1, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const midX = (p0.x + p1.x) / 2;
      const midY = (p0.y + p1.y) / 2;

      const prevPinch = pinchRef.current;
      const factor = dist / prevPinch.dist;
      const dx = midX - prevPinch.midX;
      const dy = midY - prevPinch.midY;

      if (vp) {
        const rect = vp.getBoundingClientRect();
        const focalX = midX - rect.left;
        const focalY = midY - rect.top;
        const oldZoom = zoomRef.current;
        const newZoom = Math.max(getMinZoom(), Math.min(MAX_ZOOM, oldZoom * factor));
        const worldX = (focalX - panRef.current.x) / oldZoom;
        const worldY = (focalY - panRef.current.y) / oldZoom;
        applyView(newZoom, {
          x: focalX - worldX * newZoom + dx,
          y: focalY - worldY * newZoom + dy,
        });
      }
      pinchRef.current = { dist, midX, midY };
      return;
    }

    if (panDragRef.current) {
      applyView(zoomRef.current, {
        x: panDragRef.current.origX + (e.clientX - panDragRef.current.startX),
        y: panDragRef.current.origY + (e.clientY - panDragRef.current.startY),
      });
      return;
    }

    if (suppressDrawUntilAllUpRef.current) return;
    const active = activeStrokeRef.current;
    if (!active) return;
    const pt = clientToWorld(e.clientX, e.clientY);
    if (!pt) return;
    const clamped: CanvasPoint = [
      Math.max(0, Math.min(WORLD_WIDTH, Math.round(pt[0] * 10) / 10)),
      Math.max(0, Math.min(WORLD_HEIGHT, Math.round(pt[1] * 10) / 10)),
    ];

    if (shapeOriginRef.current && shapeMode !== "freehand") {
      active.points = buildShapePoints(shapeMode, shapeOriginRef.current, clamped);
      scheduleRender();
      return;
    }

    const prev = active.points[active.points.length - 1];
    if (prev && Math.hypot(clamped[0] - prev[0], clamped[1] - prev[1]) < 1.5 / zoomRef.current) return;

    active.points.push(clamped);
    scheduleRender();
  };

  const finishPointer = (e?: ReactPointerEvent<HTMLDivElement>) => {
    if (e) {
      activePointersRef.current.delete(e.pointerId);
    } else {
      activePointersRef.current.clear();
    }

    if (activePointersRef.current.size < 2) {
      pinchRef.current = null;
    }

    if (activePointersRef.current.size === 0) {
      suppressDrawUntilAllUpRef.current = false;
    }

    if (panDragRef.current) {
      panDragRef.current = null;
      setIsPanning(false);
      return;
    }

    if (activePointersRef.current.size === 0) {
      setIsPanning(false);
    }

    const active = activeStrokeRef.current;
    if (!active) return;
    activeStrokeRef.current = null;
    shapeOriginRef.current = null;

    const tempId = active.id;
    strokesRef.current.push(active);
    setStrokeCount(strokesRef.current.length);
    setLastAuthor(active.author);
    redoStackRef.current = [];
    setCanRedo(false);
    scheduleRender();

    pendingPostsRef.current += 1;
    setSyncState("syncing");
    void fetch("/api/canvas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        brush: active.brush,
        color: active.color,
        size: active.size,
        points: active.points,
      }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          stroke?: CanvasStroke;
        };
        if (!res.ok || !data.stroke) {
          setError(data.error || "Failed to save stroke.");
          setSyncState("error");
          return;
        }
        const saved = data.stroke;
        const idx = strokesRef.current.findIndex((s) => s.id === tempId);
        if (idx >= 0) strokesRef.current[idx] = saved;
        if (saved.seq > lastSeqRef.current) lastSeqRef.current = saved.seq;
        myStrokeIdsRef.current.push(saved.id);
        setCanUndo(Boolean(currentUser) && myStrokeIdsRef.current.length > 0);
        setError(null);
        setSyncState("saved");
      })
      .catch(() => {
        setError("Network error saving stroke.");
        setSyncState("error");
      })
      .finally(() => {
        pendingPostsRef.current = Math.max(0, pendingPostsRef.current - 1);
      });
  };

  const handleUndo = useCallback(async () => {
    const id = myStrokeIdsRef.current.pop();
    if (!id) return;
    setCanUndo(myStrokeIdsRef.current.length > 0);
    const undone = strokesRef.current.find((s) => s.id === id);
    if (undone) {
      redoStackRef.current.push({
        brush: undone.brush,
        color: undone.color,
        size: undone.size,
        points: undone.points,
      });
      setCanRedo(true);
    }
    setSyncState("syncing");
    const res = await fetch(`/api/canvas/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error || "Could not undo stroke.");
      setSyncState("error");
      return;
    }
    await fetchDelta(true);
    setSyncState("saved");
  }, [fetchDelta]);

  const handleRedo = useCallback(async () => {
    const next = redoStackRef.current.pop();
    setCanRedo(redoStackRef.current.length > 0);
    if (!next || !currentUser) return;
    setSyncState("syncing");
    const res = await fetch("/api/canvas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    });
    const data = (await res.json().catch(() => ({}))) as { stroke?: CanvasStroke; error?: string };
    if (!res.ok || !data.stroke) {
      setError(data.error || "Could not redo stroke.");
      setSyncState("error");
      return;
    }
    myStrokeIdsRef.current.push(data.stroke.id);
    setCanUndo(true);
    await fetchDelta(true);
    setSyncState("saved");
  }, [currentUser, fetchDelta]);

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        void handleRedo();
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [handleUndo, handleRedo]);

  const handleConfirmClear = async () => {
    if (clearConfirmText.trim().toUpperCase() !== "CLEAR" || clearing) return;
    setClearing(true);
    try {
      const res = await fetch("/api/canvas", { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || "Admin role required to clear canvas.");
        return;
      }
      myStrokeIdsRef.current = [];
      setCanUndo(false);
      setClearModalOpen(false);
      setClearConfirmText("");
      await fetchDelta(true);
    } finally {
      setClearing(false);
    }
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `barron47-canvas-${Date.now()}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  const cursorDiameter = Math.max(4, size * zoom * (brush === "marker" ? 1.35 : brush === "spray" ? 2.3 : 1));

  return (
    <div className="canvas-app" style={{ position: "relative" }}>
      {!ready && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 50,
            background: "#ffffff",
            display: "grid",
            placeItems: "center",
          }}
        >
          <AppLoadingBar name="Canvas" progress={bootProgress} />
        </div>
      )}
      <div className="canvas-toolbar" role="toolbar" aria-label="Canvas drawing tools">
        <div className="canvas-tool-group">
          <span className="canvas-group-label">Mode</span>
          <button
            type="button"
            className={`canvas-btn${toolMode === "draw" && !spaceHeld && Boolean(currentUser) ? " active" : ""}`}
            onClick={() => {
              if (!currentUser) {
                setAuthPromptOpen(true);
                return;
              }
              setToolMode("draw");
            }}
          >
            Draw
          </button>
          <button
            type="button"
            className={`canvas-btn${effectivePanMode ? " active" : ""}`}
            onClick={() => setToolMode((m) => (m === "pan" ? "draw" : "pan"))}
            title="Hold Space, scroll, or drag with middle mouse to move around"
          >
            Pan
          </button>
        </div>

        <div className="canvas-tool-group">
          <span className="canvas-group-label">Brush</span>
          {BRUSHES.map((b) => (
            <button
              key={b.id}
              type="button"
              className={`canvas-btn${brush === b.id && !effectivePanMode ? " active" : ""}`}
              onClick={() => {
                if (!currentUser) {
                  setAuthPromptOpen(true);
                  return;
                }
                setBrush(b.id);
                setToolMode("draw");
              }}
            >
              {b.label}
            </button>
          ))}
        </div>

        <div className="canvas-tool-group">
          <span className="canvas-group-label">Shape</span>
          {SHAPES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`canvas-btn${shapeMode === s.id && !effectivePanMode ? " active" : ""}`}
              onClick={() => {
                if (!currentUser) {
                  setAuthPromptOpen(true);
                  return;
                }
                setShapeMode(s.id);
                setToolMode("draw");
              }}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="canvas-tool-group">
          <span className="canvas-group-label">Size</span>
          <div className="canvas-brush-preview" title={`Active: ${brush} (${size}px)`} aria-hidden="true">
            <span
              style={{
                width: Math.max(4, Math.min(20, size * 0.25)),
                height: Math.max(4, Math.min(20, size * 0.25)),
                borderRadius: "50%",
                background: brush === "eraser" ? "#ffffff" : color,
                border: brush === "eraser" ? "1px solid #111111" : "none",
              }}
            />
          </div>
          <input
            type="range"
            min={1}
            max={400}
            value={size}
            aria-label="Brush size"
            className="canvas-size-slider"
            onChange={(e) => setSize(Number(e.target.value))}
          />
          <span className="canvas-size-readout">{size}px</span>
          {SIZE_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className={`canvas-btn${size === p ? " active" : ""}`}
              onClick={() => setSize(p)}
            >
              {p}
            </button>
          ))}
        </div>

        <div className="canvas-tool-group">
          <span className="canvas-group-label">Color</span>
          <div className="canvas-swatches">
            {PALETTE.map((sw) => (
              <button
                key={sw.hex}
                type="button"
                title={sw.name}
                aria-label={`${sw.name} (${sw.hex})`}
                className={`canvas-swatch${color.toLowerCase() === sw.hex ? " active" : ""}`}
                style={{ backgroundColor: sw.hex }}
                onClick={() => {
                  setColor(sw.hex);
                  if (brush === "eraser") setBrush("pen");
                  setToolMode("draw");
                }}
              />
            ))}
          </div>
          <input
            type="color"
            value={color}
            aria-label="Custom color"
            className="canvas-color-picker"
            onChange={(e) => {
              setColor(e.target.value);
              if (brush === "eraser") setBrush("pen");
              setToolMode("draw");
            }}
          />
        </div>

        <div className="canvas-tool-group" style={{ marginLeft: "auto" }}>
          <button type="button" className="canvas-btn" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.15)}>
            −
          </button>
          <select
            aria-label="Zoom level"
            className="canvas-btn"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === "fit") centerView();
              else if (v) zoomAt(Number(v) / zoomRef.current);
            }}
          >
            <option value="">{Math.round(zoom * 100)}%</option>
            <option value="0.25">25%</option>
            <option value="0.5">50%</option>
            <option value="1">100%</option>
            <option value="2">200%</option>
            <option value="fit">Fit All</option>
          </select>
          <button type="button" className="canvas-btn" aria-label="Zoom in" onClick={() => zoomAt(1.15)}>
            +
          </button>
          <button type="button" className="canvas-btn" onClick={centerView}>
            Fit
          </button>
          <button
            type="button"
            className="canvas-btn"
            disabled={!canUndo}
            title="Undo your own last stroke (Ctrl/Cmd+Z)"
            onClick={() => void handleUndo()}
          >
            Undo
          </button>
          <button
            type="button"
            className="canvas-btn"
            disabled={!canRedo}
            title="Redo your undone stroke (Ctrl/Cmd+Shift+Z)"
            onClick={() => void handleRedo()}
          >
            Redo
          </button>
          <button type="button" className="canvas-btn" onClick={handleExportPng}>
            PNG
          </button>
          {currentUser?.role === "admin" && (
            <button
              type="button"
              className="canvas-btn canvas-btn-danger"
              onClick={() => {
                setClearConfirmText("");
                setClearModalOpen(true);
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div
        ref={viewportRef}
        className={`canvas-viewport ${effectivePanMode ? `mode-pan${isPanning ? " panning" : ""}` : "mode-draw"}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onPointerLeave={(e) => {
          setCursorPos(null);
          finishPointer(e);
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvasRef} className="canvas-surface" />

        {!effectivePanMode && cursorPos && (
          <div
            className="canvas-cursor-ring"
            aria-hidden="true"
            style={{
              left: cursorPos.x,
              top: cursorPos.y,
              width: cursorDiameter,
              height: cursorDiameter,
            }}
          />
        )}
      </div>

      <div className="canvas-statusbar">
        <div className="canvas-status-group">
          {!currentUser && (
            <a
              href="/login?next=/canvas"
              className="canvas-btn"
              style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
            >
              Sign in to draw
            </a>
          )}
          <span className={`canvas-sync-pill ${syncState}`}>
            <span className="canvas-live-dot" />
            <strong>{syncState === "syncing" ? "SYNCING…" : syncState === "error" ? "SYNC ERR" : "SAVED"}</strong>
          </span>
          <span>{strokeCount.toLocaleString()} strokes</span>
          {lastAuthor && <span>Last: <b>{lastAuthor}</b></span>}
          {error && <span className="canvas-status-err">{error}</span>}
        </div>
        <div className="canvas-status-group">
          <span>Scroll to pan · Ctrl/Pinch to zoom · Hold Space to drag</span>
          <span>{WORLD_WIDTH}×{WORLD_HEIGHT} · ({camCoord.x}, {camCoord.y})</span>
        </div>
      </div>

      {authPromptOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sign in required to draw"
          onClick={() => setAuthPromptOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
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
              maxWidth: "320px",
              background: "#f8f8fa",
              border: "2px solid #4a0f1c",
              boxShadow: "0 12px 32px rgba(0,0,0,0.35)",
              overflow: "hidden",
              fontFamily: "Tahoma, Verdana, Arial, sans-serif",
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
              <span>Account Required</span>
              <button
                type="button"
                onClick={() => setAuthPromptOpen(false)}
                aria-label="Close"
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
            <div style={{ padding: "14px", display: "grid", gap: "12px", fontSize: "12px" }}>
              <p style={{ margin: 0, color: "#111111" }}>
                Sign in or create an account to draw on Canvas.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "flex-end" }}>
                <a
                  href="/login?next=/canvas"
                  className="canvas-btn"
                  style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                >
                  Sign In
                </a>
                <a
                  href="/signup?next=/canvas"
                  className="canvas-btn active"
                  style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                >
                  Create Account
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {clearModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm clear canvas"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            background: "rgba(0, 0, 0, 0.55)",
            display: "grid",
            placeItems: "center",
            padding: "16px",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "360px",
              background: "#f8f8fa",
              border: "2px solid #4a0f1c",
              boxShadow: "0 12px 32px rgba(0,0,0,0.35)",
              overflow: "hidden",
              fontFamily: "Tahoma, Verdana, Arial, sans-serif",
            }}
          >
            <div
              style={{
                background: "linear-gradient(180deg, #a23049 0%, #6d1a2c 100%)",
                color: "#ffffff",
                fontWeight: "bold",
                fontSize: "12px",
                padding: "7px 10px",
              }}
            >
              Confirm Canvas Wipe
            </div>
            <div style={{ padding: "14px", display: "grid", gap: "10px", fontSize: "12px" }}>
              <p style={{ margin: 0, lineHeight: 1.4 }}>
                This permanently erases all <b>{strokeCount.toLocaleString()}</b> strokes for
                everyone. Type <b>CLEAR</b> to confirm:
              </p>
              <input
                type="text"
                autoFocus
                placeholder="Type CLEAR"
                value={clearConfirmText}
                onChange={(e) => setClearConfirmText(e.target.value)}
                style={{
                  padding: "6px 8px",
                  border: "1px solid #a87b86",
                  background: "#ffffff",
                  color: "#000000",
                  fontSize: "12px",
                }}
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button
                  type="button"
                  className="canvas-btn"
                  disabled={clearing}
                  onClick={() => {
                    setClearModalOpen(false);
                    setClearConfirmText("");
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="canvas-btn canvas-btn-danger"
                  disabled={clearing || clearConfirmText.trim().toUpperCase() !== "CLEAR"}
                  onClick={() => void handleConfirmClear()}
                >
                  {clearing ? "Clearing…" : "Clear Canvas Forever"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
