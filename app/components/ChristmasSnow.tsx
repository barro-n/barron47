"use client";

import { useEffect, useRef } from "react";
import { parseDeepLink } from "@/app/deep-link";
import {
  createSnowDrift,
  depositSnowflake,
  drawSnowDrift,
  fillSnowDriftToMax,
  getSnowSurfaceY,
  resizeSnowDrift,
  stepSnowDrift,
  type SnowMode,
} from "@/app/snow-drift";

type Flake = {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  phase: number;
  alpha: number;
};

function createFlake(width: number, height: number, mode: SnowMode, spawnTop = false): Flake {
  const speedScale = mode === "blizzard" ? 1.85 : 1;
  return {
    x: Math.random() * width,
    y: spawnTop ? -Math.random() * 40 : Math.random() * height,
    r: 1.1 + Math.random() * (mode === "blizzard" ? 2.6 : 2.1),
    vy: (22 + Math.random() * 34) * speedScale,
    vx: (mode === "blizzard" ? 28 + Math.random() * 32 : -8 + Math.random() * 16),
    phase: Math.random() * Math.PI * 2,
    alpha: 0.45 + Math.random() * 0.5,
  };
}

// 21-wide x 30-tall pixel-art snowman matching the 4px snow drift blocks
const SNOWMAN_SPRITE: readonly string[] = [
  ".......#######.......",
  ".......#######.......",
  ".......#######.......",
  ".......#######.......",
  ".......MMMMMMM.......",
  ".....###########.....",
  "........OOOOO........",
  ".......OwwwwwO.......",
  "......OwKwwwKwO......",
  "......OwwwwCCCOCC....",
  "......OwwKwwwKwO.....",
  ".......OwKKKKwO......",
  ".......MMMMMMM.......",
  "......MMMMMMMmm......",
  "......OwwwwwO.mm.....",
  "T....OwwwwKwwO.mm...T",
  ".TT.OwwwwwwwswO..TT..",
  "..TTOwwwwKwwswO.TT...",
  "...TOwwwwwwwswOT.....",
  "....OwwwwKwwswO......",
  ".....OwwwwwssO.......",
  "......OOOOOOO........",
  ".....OwwwwwwwO.......",
  "....OwwwwwwwwsO......",
  "...OwwwwwwwwwwsO.....",
  "...OwwwwwwwwwwsO.....",
  "...OwwwwwwwwwssO.....",
  "....OwwwwwwwssO......",
  ".....OwwwwwssO.......",
  "......OOOOOOO........",
];

const SNOWMAN_COLORS: Record<string, string> = {
  w: "#ffffff",
  s: "#d9d9e2",
  O: "#8c8c96",
  "#": "#111113",
  M: "#6d1a2c",
  m: "#4a0f1c",
  K: "#18181b",
  C: "#e67e22",
  T: "#5c4033",
};

function drawPixelBall(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radiusPx: number,
  px: number,
  angle: number,
): void {
  const r = Math.max(2, Math.round(radiusPx));
  const r2 = r * r;
  const inner2 = (r - 1) * (r - 1);
  // Rotate a subtle cool-gray shade spot so the snowball visibly rolls.
  const sx = Math.cos(angle) * r * 0.38;
  const sy = Math.sin(angle) * r * 0.38;
  const ox = Math.round(cx / px) * px;
  const oy = Math.round(cy / px) * px;

  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      if (d2 > inner2) {
        ctx.fillStyle = SNOWMAN_COLORS.O;
      } else if ((dx - sx) * (dx - sx) + (dy - sy) * (dy - sy) < (r * 0.55) * (r * 0.55)) {
        ctx.fillStyle = SNOWMAN_COLORS.s;
      } else {
        ctx.fillStyle = SNOWMAN_COLORS.w;
      }
      ctx.fillRect(ox + dx * px, oy + dy * px, px, px);
    }
  }
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function drawSnowmanBuild(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  drift: { width: number; binWidth: number; heights: Float32Array },
  canvasHeight: number,
  pixelSize: number,
  progress: number,
): void {
  if (progress <= 0) return;
  const px = Math.max(2, Math.round(pixelSize));
  const cols = SNOWMAN_SPRITE[0].length;
  const rows = SNOWMAN_SPRITE.length;
  const totalW = cols * px;
  const totalH = rows * px;
  const baseGroundY = getSnowSurfaceY(drift as Parameters<typeof getSnowSurfaceY>[0], centerX, canvasHeight) + px;

  // Stage 4: Finished pixel-art snowman with accessories settling in
  if (progress >= 0.84) {
    const settleT = easeOutCubic((progress - 0.84) / 0.16);
    const bounceY = Math.sin(settleT * Math.PI) * -px * 1.5;
    const startX = Math.round((centerX - totalW / 2) / px) * px;
    const startY = Math.round((baseGroundY - totalH + bounceY) / px) * px;
    for (let r = 0; r < rows; r++) {
      const line = SNOWMAN_SPRITE[r];
      for (let c = 0; c < cols; c++) {
        const ch = line[c];
        const color = SNOWMAN_COLORS[ch];
        if (!color) continue;
        ctx.fillStyle = color;
        ctx.fillRect(startX + c * px, startY + r * px, px, px);
      }
    }
    return;
  }

  // Target centers of the three stacked snowballs (in px grid units)
  const baseTargetR = 5.2;
  const midTargetR = 4;
  const headTargetR = 3;
  const baseTargetY = baseGroundY - baseTargetR * px;
  const midTargetY = baseGroundY - (baseTargetR * 1.85 + midTargetR) * px;
  const headTargetY = baseGroundY - (baseTargetR * 1.85 + midTargetR * 1.8 + headTargetR) * px;

  // Stage 1: Base snowball rolls in from left, growing as it picks up snow
  if (progress > 0) {
    const t = Math.min(1, progress / 0.36);
    const e = easeOutCubic(t);
    const startX = centerX - 180;
    const x = startX + (centerX - startX) * e;
    const r = 2.6 + (baseTargetR - 2.6) * e;
    const groundY = getSnowSurfaceY(drift as Parameters<typeof getSnowSurfaceY>[0], x, canvasHeight) + px;
    const y = groundY - r * px;
    const angle = e * Math.PI * 3.5;
    drawPixelBall(ctx, x, y, r, px, angle);
  }

  // Stage 2: Middle snowball rolls in from right and hops up onto the base
  if (progress > 0.28) {
    const raw = Math.min(1, (progress - 0.28) / 0.34);
    const rollT = Math.min(1, raw / 0.72);
    const hopT = Math.max(0, (raw - 0.72) / 0.28);
    const re = easeOutCubic(rollT);
    const startX = centerX + 160;
    const x = rollT < 1 ? startX + (centerX - startX) * re : centerX;
    const r = 2.2 + (midTargetR - 2.2) * re;
    const groundY = getSnowSurfaceY(drift as Parameters<typeof getSnowSurfaceY>[0], x, canvasHeight) + px;
    const rollY = groundY - r * px;
    const he = easeOutCubic(hopT);
    const y = hopT > 0 ? rollY + (midTargetY - rollY) * he - Math.sin(he * Math.PI) * 14 : rollY;
    const angle = -re * Math.PI * 3;
    drawPixelBall(ctx, x, y, r, px, angle);
  }

  // Stage 3: Head snowball rolls in from left and hops up onto the middle
  if (progress > 0.56) {
    const raw = Math.min(1, (progress - 0.56) / 0.28);
    const rollT = Math.min(1, raw / 0.68);
    const hopT = Math.max(0, (raw - 0.68) / 0.32);
    const re = easeOutCubic(rollT);
    const startX = centerX - 135;
    const x = rollT < 1 ? startX + (centerX - startX) * re : centerX;
    const r = 1.8 + (headTargetR - 1.8) * re;
    const groundY = getSnowSurfaceY(drift as Parameters<typeof getSnowSurfaceY>[0], x, canvasHeight) + px;
    const rollY = groundY - r * px;
    const he = easeOutCubic(hopT);
    const y = hopT > 0 ? rollY + (headTargetY - rollY) * he - Math.sin(he * Math.PI) * 18 : rollY;
    const angle = re * Math.PI * 2.5;
    drawPixelBall(ctx, x, y, r, px, angle);
  }

  // Keep target base ball cleanly behind any edge overlap check
  void baseTargetY;
}

export function ChristmasSnow({ previewMaxSnow = false }: { previewMaxSnow?: boolean }) {
  const groundCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const groundCanvas = groundCanvasRef.current;
    const canvas = canvasRef.current;
    if (!groundCanvas || !canvas) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const requested = parseDeepLink(window.location.search).snow;
    const mode: SnowMode = requested ?? "gentle";
    if (mode === "off") return;

    const groundCtx = groundCanvas.getContext("2d");
    const ctx = canvas.getContext("2d");
    if (!groundCtx || !ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const applySize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const [el, c] of [
        [groundCanvas, groundCtx],
        [canvas, ctx],
      ] as const) {
        el.width = Math.max(1, Math.floor(width * dpr));
        el.height = Math.max(1, Math.floor(height * dpr));
        el.style.width = `${width}px`;
        el.style.height = `${height}px`;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    applySize();
    const drift = createSnowDrift(width, {
      binWidth: 4,
      maxHeight: 36,
      warmupSeconds: 4,
      rampSeconds: 10,
      maxAccumulationSeconds: 600,
    });
    if (previewMaxSnow) {
      fillSnowDriftToMax(drift);
    }

    const flakeCount = mode === "blizzard" ? 130 : 72;
    const flakes: Flake[] = Array.from({ length: flakeCount }, () =>
      createFlake(width, height, mode, false),
    );

    let rafId = 0;
    let lastTime = performance.now();
    let elapsedSeconds = previewMaxSnow ? 10 : 0;
    let snowmanBuild = 0;
    let childSnowmanBuild = 0;

    const onResize = () => {
      applySize();
      resizeSnowDrift(drift, width);
    };
    window.addEventListener("resize", onResize);

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (document.visibilityState === "visible") {
        groundCtx.clearRect(0, 0, width, height);
        ctx.clearRect(0, 0, width, height);
        stepSnowDrift(drift, mode, dt);
        elapsedSeconds += dt;

        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];
          f.phase += dt * 1.4;
          f.x += (f.vx + Math.sin(f.phase) * 14) * dt;
          f.y += f.vy * dt;

          if (f.x < -10) f.x = width + 10;
          else if (f.x > width + 10) f.x = -10;

          const surfaceY = getSnowSurfaceY(drift, f.x, height);
          if (f.y + f.r >= surfaceY) {
            depositSnowflake(drift, f.x, f.r, mode);
            flakes[i] = createFlake(width, height, mode, true);
            continue;
          }

          const opacity = f.alpha.toFixed(2);
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${opacity})`;
          ctx.fill();
          ctx.lineWidth = 0.85;
          ctx.strokeStyle = `rgba(130, 130, 136, ${(f.alpha * 0.55).toFixed(2)})`;
          ctx.stroke();
        }

        const showSnowman = elapsedSeconds >= 10;
        if (showSnowman && snowmanBuild < 1) {
          snowmanBuild = Math.min(1, snowmanBuild + dt * 0.22);
        }
        const snowmanX = Math.round(width * 0.5);
        if (snowmanBuild > 0) {
          const pixelSize = width <= 780 ? 3 : 4;
          drawSnowmanBuild(groundCtx, snowmanX, drift, height, pixelSize, snowmanBuild);
        }

        const showChildSnowman = elapsedSeconds >= 40;
        if (showChildSnowman && childSnowmanBuild < 1) {
          childSnowmanBuild = Math.min(1, childSnowmanBuild + dt * 0.24);
        }
        if (childSnowmanBuild > 0) {
          const childX = Math.round(snowmanX + (width <= 780 ? 58 : 82));
          const childPixelSize = width <= 780 ? 2 : 3;
          drawSnowmanBuild(groundCtx, childX, drift, height, childPixelSize, childSnowmanBuild);
        }

        drawSnowDrift(groundCtx, drift, height, {
          subtle: "rgba(180, 180, 186, 0.5)",
          body: "rgba(242, 242, 245, 0.9)",
          crest: "rgba(150, 150, 156, 0.65)",
        });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
    };
  }, [previewMaxSnow]);

  return (
    <>
      <canvas ref={groundCanvasRef} className="portal-snow-ground-canvas" aria-hidden="true" />
      <canvas ref={canvasRef} className="portal-snow-canvas" aria-hidden="true" />
    </>
  );
}
