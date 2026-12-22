"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import "./canvas.css";

const WORLD_MIN = -50000;
const WORLD_MAX = 50000;
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 8;
const POLL_INTERVAL_MS = 1200;

type CanvasBrush = "pen" | "marker" | "spray" | "calligraphy" | "neon" | "eraser";
type CanvasPoint = [number, number];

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

const SIZE_PRESETS = [2, 6, 12, 24, 48];

const PALETTE = [
  "#000000", "#374151", "#6b7280", "#9ca3af", "#d1d5db", "#ffffff",
  "#4a0f1c", "#6d1a2c", "#dc2626", "#f97316", "#f59e0b", "#facc15",
  "#84cc16", "#16a34a", "#059669", "#14b8a6", "#06b6d4", "#0284c7",
  "#2563eb", "#4f46e5", "#7c3aed", "#9333ea", "#db2777", "#fb7185",
  "#78350f", "#a16207", "#d97706", "#fda4af",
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
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);

  const strokesRef = useRef<CanvasStroke[]>([]);
  const lastSeqRef = useRef(0);
  const resetAtRef = useRef<string | null>(null);
  const myStrokeIdsRef = useRef<string[]>([]);
  const activeStrokeRef = useRef<CanvasStroke | null>(null);
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const rafRef = useRef<number | null>(null);

  const clampPan = useCallback((nextZoom: number, nextPan: { x: number; y: number }) => {
    const vp = viewportRef.current;
    const vw = vp?.clientWidth ?? 800;
    const vh = vp?.clientHeight ?? 600;
    // Keep camera inside the huge [WORLD_MIN, WORLD_MAX] drawable space
    const minPanX = vw - WORLD_MAX * nextZoom;
    const maxPanX = -WORLD_MIN * nextZoom;
    const minPanY = vh - WORLD_MAX * nextZoom;
    const maxPanY = -WORLD_MIN * nextZoom;
    return {
      x: Math.max(minPanX, Math.min(maxPanX, nextPan.x)),
      y: Math.max(minPanY, Math.min(maxPanY, nextPan.y)),
    };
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
      const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
      const clampedPan = clampPan(clampedZoom, nextPan);
      zoomRef.current = clampedZoom;
      panRef.current = clampedPan;
      setZoom(clampedZoom);

      const vp = viewportRef.current;
      const cx = vp ? Math.round(((vp.clientWidth / 2 - clampedPan.x) / clampedZoom)) : 0;
      const cy = vp ? Math.round(((vp.clientHeight / 2 - clampedPan.y) / clampedZoom)) : 0;
      setCamCoord({ x: cx, y: cy });
      scheduleRender();
    },
    [clampPan, scheduleRender],
  );

  const centerView = useCallback(() => {
    const vp = viewportRef.current;
    const vw = vp?.clientWidth ?? 800;
    const vh = vp?.clientHeight ?? 600;
    const targetZoom = 1;
    // Center on existing artwork if present, otherwise origin (0, 0)
    const strokes = strokesRef.current;
    let cx = 0;
    let cy = 0;
    if (strokes.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const s of strokes) {
        for (const [px, py] of s.points) {
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
      if (Number.isFinite(minX)) {
        cx = (minX + maxX) / 2;
        cy = (minY + maxY) / 2;
      }
    }
    applyView(targetZoom, {
      x: vw / 2 - cx * targetZoom,
      y: vh / 2 - cy * targetZoom,
    });
  }, [applyView]);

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
    const vp = viewportRef.current;
    const initTimer = window.setTimeout(() => {
      void fetchDelta(true).then(() => {
        centerView();
      });
    }, 0);

    const observer = new ResizeObserver(() => {
      scheduleRender();
    });
    if (vp) observer.observe(vp);

    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as { authenticated?: boolean; user?: AuthUser } | null;
        if (data?.authenticated && data.user) setCurrentUser(data.user);
      })
      .catch(() => {});

    const pollId = window.setInterval(() => {
      if (!document.hidden && !activeStrokeRef.current) {
        void fetchDelta(false);
      }
    }, POLL_INTERVAL_MS);

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(pollId);
      observer.disconnect();
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [centerView, fetchDelta, scheduleRender]);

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

  const effectivePanMode = toolMode === "pan" || spaceHeld;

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
      const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, oldZoom * factor));
      if (newZoom === oldZoom) return;

      const worldX = (focalX - panRef.current.x) / oldZoom;
      const worldY = (focalY - panRef.current.y) / oldZoom;
      applyView(newZoom, {
        x: focalX - worldX * newZoom,
        y: focalY - worldY * newZoom,
      });
    },
    [applyView],
  );

  // Wheel: Ctrl/Cmd+wheel (pinch) zooms at cursor, normal wheel pans smoothly in all directions!
  // Hold Shift to pan horizontally on mice without side-scroll.
  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * 0.01);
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

    if (e.button !== 0) return;
    const pt = clientToWorld(e.clientX, e.clientY);
    if (!pt) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    const localStroke: CanvasStroke = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      seq: lastSeqRef.current + 1,
      brush,
      color,
      size,
      points: [
        [
          Math.max(WORLD_MIN, Math.min(WORLD_MAX, Math.round(pt[0] * 10) / 10)),
          Math.max(WORLD_MIN, Math.min(WORLD_MAX, Math.round(pt[1] * 10) / 10)),
        ],
      ],
      author: currentUser?.username || "guest",
      userId: currentUser?.id || null,
      createdAt: new Date().toISOString(),
    };
    activeStrokeRef.current = localStroke;
    scheduleRender();
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    if (vp) {
      const rect = vp.getBoundingClientRect();
      setCursorPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }

    if (panDragRef.current) {
      applyView(zoomRef.current, {
        x: panDragRef.current.origX + (e.clientX - panDragRef.current.startX),
        y: panDragRef.current.origY + (e.clientY - panDragRef.current.startY),
      });
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;
    const pt = clientToWorld(e.clientX, e.clientY);
    if (!pt) return;
    const clamped: CanvasPoint = [
      Math.max(WORLD_MIN, Math.min(WORLD_MAX, Math.round(pt[0] * 10) / 10)),
      Math.max(WORLD_MIN, Math.min(WORLD_MAX, Math.round(pt[1] * 10) / 10)),
    ];
    const prev = active.points[active.points.length - 1];
    if (prev && Math.hypot(clamped[0] - prev[0], clamped[1] - prev[1]) < 1.5 / zoomRef.current) return;

    active.points.push(clamped);
    scheduleRender();
  };

  const finishPointer = () => {
    if (panDragRef.current) {
      panDragRef.current = null;
      setIsPanning(false);
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;
    activeStrokeRef.current = null;

    const tempId = active.id;
    strokesRef.current.push(active);
    setStrokeCount(strokesRef.current.length);
    setLastAuthor(active.author);
    scheduleRender();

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
          return;
        }
        const saved = data.stroke;
        const idx = strokesRef.current.findIndex((s) => s.id === tempId);
        if (idx >= 0) strokesRef.current[idx] = saved;
        if (saved.seq > lastSeqRef.current) lastSeqRef.current = saved.seq;
        myStrokeIdsRef.current.push(saved.id);
        setCanUndo(Boolean(currentUser) && myStrokeIdsRef.current.length > 0);
        setError(null);
      })
      .catch(() => setError("Network error saving stroke."));
  };

  const handleUndo = async () => {
    const id = myStrokeIdsRef.current.pop();
    if (!id) return;
    setCanUndo(myStrokeIdsRef.current.length > 0);
    const res = await fetch(`/api/canvas/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error || "Could not undo stroke.");
      return;
    }
    await fetchDelta(true);
  };

  const handleClear = async () => {
    if (!window.confirm("Clear the entire shared canvas for everyone?")) return;
    const res = await fetch("/api/canvas", { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error || "Admin role required to clear canvas.");
      return;
    }
    myStrokeIdsRef.current = [];
    setCanUndo(false);
    await fetchDelta(true);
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
    <div className="canvas-app">
      <div className="canvas-toolbar" role="toolbar" aria-label="Canvas drawing tools">
        <div className="canvas-tool-group">
          <span className="canvas-group-label">Mode</span>
          <button
            type="button"
            className={`canvas-btn${toolMode === "draw" && !spaceHeld ? " active" : ""}`}
            onClick={() => setToolMode("draw")}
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
                setBrush(b.id);
                setToolMode("draw");
              }}
            >
              {b.label}
            </button>
          ))}
        </div>

        <div className="canvas-tool-group">
          <span className="canvas-group-label">Size</span>
          <input
            type="range"
            min={1}
            max={64}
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
                key={sw}
                type="button"
                aria-label={`Color ${sw}`}
                className={`canvas-swatch${color.toLowerCase() === sw ? " active" : ""}`}
                style={{ backgroundColor: sw }}
                onClick={() => {
                  setColor(sw);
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
          <button type="button" className="canvas-btn" onClick={() => zoomAt(1 / 1.25)}>
            −
          </button>
          <span className="canvas-size-readout">{Math.round(zoom * 100)}%</span>
          <button type="button" className="canvas-btn" onClick={() => zoomAt(1.25)}>
            +
          </button>
          <button type="button" className="canvas-btn" onClick={centerView}>
            Center
          </button>
          <button type="button" className="canvas-btn" disabled={!canUndo} onClick={() => void handleUndo()}>
            Undo
          </button>
          <button type="button" className="canvas-btn" onClick={handleExportPng}>
            PNG
          </button>
          {currentUser?.role === "admin" && (
            <button
              type="button"
              className="canvas-btn canvas-btn-danger"
              onClick={() => void handleClear()}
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
        onPointerLeave={() => {
          setCursorPos(null);
          finishPointer();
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
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span className="canvas-live-dot" />
            <strong>LIVE</strong>
          </span>
          <span>{strokeCount.toLocaleString()} strokes</span>
          {lastAuthor && <span>Last: <b>{lastAuthor}</b></span>}
          {error && <span className="canvas-status-err">{error}</span>}
        </div>
        <div className="canvas-status-group">
          <span>Scroll to pan · Ctrl/Pinch to zoom · Hold Space to drag</span>
          <span>({camCoord.x}, {camCoord.y})</span>
        </div>
      </div>
    </div>
  );
}
