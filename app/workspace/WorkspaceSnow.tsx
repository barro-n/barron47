import { memo, useEffect, useRef } from "react";
import {
  createSnowDrift,
  depositSnowflake,
  drawSnowDrift,
  getSnowSurfaceY,
  resizeSnowDrift,
  stepSnowDrift,
} from "../snow-drift";

export const WorkspaceSnow = memo(function WorkspaceSnow() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 1;
    let height = 1;
    let frame = 0;
    let last = 0;
    const drift = createSnowDrift(width, { maxHeight: 14 });
    const flakes = Array.from({ length: 120 }, () => ({
      x: Math.random(),
      y: Math.random(),
      radius: 0.65 + Math.random() ** 1.5 * 1.9,
      speed: 15 + Math.random() * 30,
      wind: 2 + Math.random() * 12,
      phase: Math.random() * Math.PI * 2,
    }));

    function draw(now: number) {
      if (document.hidden) {
        frame = 0;
        last = 0;
        return;
      }
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      ctx!.clearRect(0, 0, width, height);
      stepSnowDrift(drift, "gentle", motion.matches ? 0 : dt);
      const count = Math.min(flakes.length, Math.max(35, Math.floor(width * height / 8500)));
      ctx!.beginPath();
      ctx!.fillStyle = "#141514";
      for (let i = 0; i < count; i++) {
        const flake = flakes[i];
        if (!motion.matches) {
          flake.x = (flake.x + (flake.wind + Math.sin(now / 1800 + flake.phase) * 8) * dt / width + 1) % 1;
          flake.y += flake.speed * dt / height;
          if (flake.y * height >= getSnowSurfaceY(drift, flake.x * width, height)) {
            depositSnowflake(drift, flake.x * width, flake.radius, "gentle");
            flake.y = -flake.radius / height;
            flake.x = Math.random();
          }
        }
        const x = flake.x * width;
        const y = flake.y * height;
        ctx!.moveTo(x + flake.radius, y);
        ctx!.arc(x, y, flake.radius, 0, Math.PI * 2);
      }
      ctx!.fill();
      drawSnowDrift(ctx!, drift, height, {
        subtle: "rgba(248, 248, 245, 0.35)",
        body: "rgba(248, 248, 245, 0.7)",
        crest: "rgba(248, 248, 245, 0.9)",
      });
      if (!motion.matches) frame = requestAnimationFrame(draw);
    }

    const restart = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
      if (!document.hidden) frame = requestAnimationFrame(draw);
    };
    const resize = () => {
      width = Math.max(1, canvas.clientWidth);
      height = Math.max(1, canvas.clientHeight);
      resizeSnowDrift(drift, width);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      restart();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    motion.addEventListener("change", restart);
    document.addEventListener("visibilitychange", restart);
    resize();
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", restart);
      document.removeEventListener("visibilitychange", restart);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <canvas ref={ref} className="workspace-snow" aria-hidden="true" />;
});
