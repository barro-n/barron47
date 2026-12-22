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

const BOARD_WIDTH = 2400;
const BOARD_HEIGHT = 1600;
const MIN_ZOOM = 0.18;
const MAX_ZOOM = 6;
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

  // Add bright core for neon brush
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

  const [zoom, setZoom] = useState(0.5);
  const [pan, setPan] = useState({ x: 20, y: 20 });
  const zoomRef = useRef(0.5);
  const panRef = useRef({ x: 20, y: 20 });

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

  const applyView = useCallback((nextZoom: number, nextPan: { x: number; y: number }) => {
    const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
    zoomRef.current = clampedZoom;
    panRef.current = nextPan;
    setZoom(clampedZoom);
    setPan(nextPan);
  }, []);

  const fitToViewport = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    if (vw <= 0 || vh <= 0) return;
    const scale = Math.max(MIN_ZOOM, Math.min(1, Math.min((vw - 32) / BOARD_WIDTH, (vh - 32) / BOARD_HEIGHT)));
    const x = Math.round((vw - BOARD_WIDTH * scale) / 2);
    const y = Math.round((vh - BOARD_HEIGHT * scale) / 2);
    applyView(scale, { x, y });
  }, [applyView]);

  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);
    for (const s of strokesRef.current) {
      drawStroke(ctx, s);
    }
    if (activeStrokeRef.current) {
      drawStroke(ctx, activeStrokeRef.current);
    }
  }, []);

  const fetchDelta = useCallback(async (forceFull = false) => {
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
          // Canvas was cleared or a stroke was undone — do a clean full resync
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
          redrawAll();
          return;
        }
        const full = Array.isArray(data.strokes) ? data.strokes : [];
        strokesRef.current = full;
        lastSeqRef.current = full.reduce((m, s) => (s.seq > m ? s.seq : m), 0);
        setStrokeCount(full.length);
        setLastAuthor(full[full.length - 1]?.author ?? null);
        redrawAll();
        return;
      }

      if (Array.isArray(data.strokes) && data.strokes.length > 0) {
        const seen = new Set(strokesRef.current.map((s) => s.id));
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        let added = 0;
        for (const s of data.strokes) {
          if (seen.has(s.id)) continue;
          seen.add(s.id);
          strokesRef.current.push(s);
          if (s.seq > lastSeqRef.current) lastSeqRef.current = s.seq;
          if (ctx) drawStroke(ctx, s);
          added += 1;
        }
        if (added > 0) {
          setStrokeCount(strokesRef.current.length);
          const last = strokesRef.current[strokesRef.current.length - 1];
          if (last) setLastAuthor(last.author);
        }
      }
      setError(null);
    } catch {
      // Ignore transient polling failures
    }
  }, [redrawAll]);

  // Initial fit, auth check, initial load, and live polling
  useEffect(() => {
    const initTimer = window.setTimeout(() => {
      fitToViewport();
      redrawAll();
      void fetchDelta(true);
    }, 0);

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
    };
  }, [fetchDelta, fitToViewport, redrawAll]);

  // Spacebar temporary pan mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.code === "Space") {
        setSpaceHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        setSpaceHeld(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  const effectivePanMode = toolMode === "pan" || spaceHeld;

  const clientToBoard = useCallback((clientX: number, clientY: number): CanvasPoint | null => {
    const vp = viewportRef.current;
    if (!vp) return null;
    const rect = vp.getBoundingClientRect();
    const vx = clientX - rect.left;
    const vy = clientY - rect.top;
    const x = (vx - panRef.current.x) / zoomRef.current;
    const y = (vy - panRef.current.y) / zoomRef.current;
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

      const boardX = (focalX - panRef.current.x) / oldZoom;
      const boardY = (focalY - panRef.current.y) / oldZoom;
      const nextPan = {
        x: focalX - boardX * newZoom,
        y: focalY - boardY * newZoom,
      };
      applyView(newZoom, nextPan);
    },
    [applyView],
  );

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    zoomAt(factor, e.clientX, e.clientY);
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
    const pt = clientToBoard(e.clientX, e.clientY);
    if (!pt) return;
    if (pt[0] < 0 || pt[1] < 0 || pt[0] > BOARD_WIDTH || pt[1] > BOARD_HEIGHT) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    const localStroke: CanvasStroke = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      seq: lastSeqRef.current + 1,
      brush,
      color,
      size,
      points: [[Math.round(pt[0] * 10) / 10, Math.round(pt[1] * 10) / 10]],
      author: currentUser?.username || "guest",
      userId: currentUser?.id || null,
      createdAt: new Date().toISOString(),
    };
    activeStrokeRef.current = localStroke;
    redrawAll();
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    if (vp) {
      const rect = vp.getBoundingClientRect();
      setCursorPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }

    if (panDragRef.current) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      applyView(zoomRef.current, {
        x: panDragRef.current.origX + dx,
        y: panDragRef.current.origY + dy,
      });
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;
    const pt = clientToBoard(e.clientX, e.clientY);
    if (!pt) return;
    const clamped: CanvasPoint = [
      Math.max(0, Math.min(BOARD_WIDTH, Math.round(pt[0] * 10) / 10)),
      Math.max(0, Math.min(BOARD_HEIGHT, Math.round(pt[1] * 10) / 10)),
    ];
    const prev = active.points[active.points.length - 1];
    if (prev && Math.hypot(clamped[0] - prev[0], clamped[1] - prev[1]) < 1.5) return;

    active.points.push(clamped);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (ctx) {
      if (active.brush === "pen" || active.brush === "marker" || active.brush === "eraser" || active.brush === "calligraphy") {
        // Fast incremental segment render for silky smooth drawing
        drawStroke(ctx, { ...active, points: [prev, clamped] });
      } else {
        redrawAll();
      }
    }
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

    // Commit optimistically
    const tempId = active.id;
    strokesRef.current.push(active);
    setStrokeCount(strokesRef.current.length);
    setLastAuthor(active.author);
    redrawAll();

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
            title="Hold Space or drag with middle mouse to pan anytime"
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
          <button type="button" className="canvas-btn" onClick={fitToViewport}>
            Fit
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
        <div
          className="canvas-stage"
          style={{
            width: BOARD_WIDTH,
            height: BOARD_HEIGHT,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          <canvas
            ref={canvasRef}
            width={BOARD_WIDTH}
            height={BOARD_HEIGHT}
            className="canvas-surface"
          />
        </div>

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
          <span>Scroll to zoom · Hold Space / middle-drag to pan</span>
          <span>{BOARD_WIDTH}×{BOARD_HEIGHT}</span>
        </div>
      </div>
    </div>
  );
}
