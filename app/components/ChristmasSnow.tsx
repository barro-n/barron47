"use client";

import { useEffect, useRef } from "react";
import type { SnowMode } from "@/app/deep-link";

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

export function ChristmasSnow({ mode = "gentle" }: { mode?: Exclude<SnowMode, "off"> }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;

    const applySize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    applySize();
    const flakeCount = mode === "blizzard" ? 130 : 72;
    const flakes = Array.from({ length: flakeCount }, () => createFlake(width, height, mode));
    let rafId = 0;
    let lastTime = performance.now();

    const onResize = () => {
      applySize();
      for (const flake of flakes) {
        if (flake.x > width) flake.x = Math.random() * width;
        if (flake.y > height) flake.y = Math.random() * height;
      }
    };
    window.addEventListener("resize", onResize);

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.phase += dt * 1.4;
        f.x += (f.vx + Math.sin(f.phase) * 14) * dt;
        f.y += f.vy * dt;

        if (f.x < -10) f.x = width + 10;
        else if (f.x > width + 10) f.x = -10;

        // Recycle at the bottom without depositing or accumulating snow.
        if (f.y - f.r > height) {
          flakes[i] = createFlake(width, height, mode, true);
          continue;
        }

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha.toFixed(2)})`;
        ctx.fill();
        ctx.lineWidth = 0.85;
        ctx.strokeStyle = `rgba(130, 130, 136, ${(f.alpha * 0.55).toFixed(2)})`;
        ctx.stroke();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const syncVisibility = () => {
      window.cancelAnimationFrame(rafId);
      if (document.visibilityState === "visible") {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    document.addEventListener("visibilitychange", syncVisibility);
    syncVisibility();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, [mode]);

  return <canvas ref={canvasRef} className="portal-snow-canvas" aria-hidden="true" />;
}
