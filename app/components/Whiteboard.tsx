"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

type Stroke = {
  id: string;
  tool: "pen" | "eraser";
  color: string;
  size: number;
  points: Array<[number, number]>;
};

const SWATCHES = ["#000000", "#6d1a2c", "#cc0000", "#1d4ed8", "#15803d", "#ea580c"];

function renderStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  if (!s.points.length) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = s.size;
  if (s.tool === "eraser") {
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = "rgba(0,0,0,1)";
    ctx.fillStyle = "rgba(0,0,0,1)";
  } else {
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
  }

  if (s.points.length === 1) {
    const [x, y] = s.points[0];
    ctx.beginPath();
    ctx.arc(x, y, s.size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(s.points[0][0], s.points[0][1]);
    for (let i = 1; i < s.points.length; i++) {
      ctx.lineTo(s.points[i][0], s.points[i][1]);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function Whiteboard() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const drawingRef = useRef(false);

  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [color, setColor] = useState("#000000");
  const [size, setSize] = useState(4);

  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of strokesRef.current) {
      renderStroke(ctx, s);
    }
    if (activeStrokeRef.current) {
      renderStroke(ctx, activeStrokeRef.current);
    }
  }, []);

  const syncFromServer = useCallback(async () => {
    if (drawingRef.current) return;
    try {
      const res = await fetch("/api/whiteboard", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { strokes?: Stroke[] };
      if (!Array.isArray(data.strokes)) return;
      if (data.strokes.length !== strokesRef.current.length) {
        strokesRef.current = data.strokes;
        redrawAll();
      }
    } catch {
      // ignore transient network error
    }
  }, [redrawAll]);

  // Size canvas to full viewport & redraw on resize
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redrawAll();
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [redrawAll]);

  // Load & poll shared strokes every 4s
  useEffect(() => {
    const init = window.setTimeout(() => {
      void syncFromServer();
    }, 0);
    const id = window.setInterval(() => {
      if (!document.hidden) void syncFromServer();
    }, 4000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(id);
    };
  }, [syncFromServer]);

  function onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const stroke: Stroke = {
      id: `local-${Date.now()}`,
      tool,
      color,
      size,
      points: [[Math.round(e.clientX), Math.round(e.clientY)]],
    };
    activeStrokeRef.current = stroke;
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) renderStroke(ctx, stroke);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const stroke = activeStrokeRef.current;
    if (!drawingRef.current || !stroke) return;
    const x = Math.round(e.clientX);
    const y = Math.round(e.clientY);
    const prev = stroke.points[stroke.points.length - 1];
    if (prev && Math.hypot(x - prev[0], y - prev[1]) < 2) return;
    stroke.points.push([x, y]);
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx && prev) {
      renderStroke(ctx, { ...stroke, points: [prev, [x, y]] });
    }
    if (stroke.points.length >= 380) {
      finishStroke();
    }
  }

  function finishStroke() {
    const stroke = activeStrokeRef.current;
    activeStrokeRef.current = null;
    drawingRef.current = false;
    if (!stroke || stroke.points.length === 0) return;
    strokesRef.current = [...strokesRef.current, stroke];
    void fetch("/api/whiteboard", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tool: stroke.tool,
        color: stroke.color,
        size: stroke.size,
        points: stroke.points,
      }),
    }).catch(() => {});
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        className={`wb-canvas${tool === "eraser" ? " erasing" : ""}`}
        aria-label="Shared background whiteboard"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
      />

      <div className="wb-toolbar" role="toolbar" aria-label="Whiteboard tools">
        <button
          type="button"
          className={tool === "pen" ? "active" : ""}
          onClick={() => setTool("pen")}
        >
          Pen
        </button>
        <button
          type="button"
          className={tool === "eraser" ? "active" : ""}
          onClick={() => setTool("eraser")}
        >
          Eraser
        </button>

        <span className="wb-sep" aria-hidden="true" />

        <div className="wb-swatches">
          {SWATCHES.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={`Color ${swatch}`}
              className={`wb-swatch${tool === "pen" && color === swatch ? " active" : ""}`}
              style={{ background: swatch }}
              onClick={() => {
                setColor(swatch);
                setTool("pen");
              }}
            />
          ))}
          <input
            type="color"
            aria-label="Custom color"
            value={color}
            onChange={(e) => {
              setColor(e.target.value);
              setTool("pen");
            }}
          />
        </div>

        <span className="wb-sep" aria-hidden="true" />

        <label className="wb-size">
          <span>{size}px</span>
          <input
            type="range"
            min={2}
            max={36}
            value={size}
            aria-label="Brush size"
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </label>
      </div>
    </>
  );
}
