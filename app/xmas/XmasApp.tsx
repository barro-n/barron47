"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getChristmasCountdown, type ChristmasCountdown } from "./countdown";
import {
  createSnowDrift,
  depositSnowflake,
  drawSnowDrift,
  getSnowSurfaceY,
  resizeSnowDrift,
  stepSnowDrift,
  type SnowMode,
} from "../snow-drift";
import "./xmas.css";

export type { SnowMode };

type LightMode = "twinkle" | "chase" | "steady";

type Snowflake = {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
};

const TREE_LINES = [
  "          ★          ",
  "         /|\\         ",
  "        /*|o\\        ",
  "       /o|+|*\\       ",
  "      /*|@|o|*\\      ",
  "     /o|*|+|@|o\\     ",
  "    /*|@|o|*|+|*\\    ",
  "   /o|+|*|@|o|*|o\\   ",
  "  /*|o|@|+|*|o|@|*\\  ",
  " /o|*|+|o|@|*|+|o|@\\ ",
  "/__|__|__|__|__|__|__\\",
  "         |||         ",
  "         |||         ",
] as const;

const ORNAMENT_CHARS = new Set(["o", "*", "+", "@"]);
const ORNAMENT_COLORS = ["#ff2e4c", "#ffd500", "#00e5ff", "#2dff7a", "#ff8c1a"] as const;

function playJingleChime() {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const notes: Array<[number, number, number]> = [
      [659.25, 0.0, 0.12],
      [659.25, 0.16, 0.12],
      [659.25, 0.32, 0.24],
      [659.25, 0.62, 0.12],
      [659.25, 0.78, 0.12],
      [659.25, 0.94, 0.24],
      [659.25, 1.24, 0.12],
      [783.99, 1.4, 0.12],
      [523.25, 1.56, 0.14],
      [587.33, 1.74, 0.1],
      [659.25, 1.88, 0.34],
    ];
    const now = ctx.currentTime + 0.02;
    for (const [freq, offset, dur] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.04, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.02);
    }
    window.setTimeout(() => void ctx.close(), 2500);
  } catch {
    /* Audio playback may be blocked by browser policy. */
  }
}

export default function XmasApp({
  snowMode: controlledSnowMode,
  onCycleSnow,
}: {
  snowMode?: SnowMode;
  onCycleSnow?: () => void;
} = {}) {
  const [countdown, setCountdown] = useState<ChristmasCountdown | null>(null);
  const [lightMode, setLightMode] = useState<LightMode>("twinkle");
  const [localSnowMode, setLocalSnowMode] = useState<SnowMode>("gentle");
  const snowMode = controlledSnowMode ?? localSnowMode;
  const [tickPhase, setTickPhase] = useState(0);
  const [starBurst, setStarBurst] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const snowModeRef = useRef<SnowMode>(snowMode);

  useEffect(() => {
    snowModeRef.current = snowMode;
  }, [snowMode]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setCountdown(getChristmasCountdown());
    });
    const timer = window.setInterval(() => {
      setCountdown(getChristmasCountdown());
      setTickPhase((p) => (p + 1) % 60);
    }, 500);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let width = stage.clientWidth || 380;
    let height = stage.clientHeight || 220;
    const drift = createSnowDrift(width, {
      maxHeight: 12,
      warmupSeconds: 18,
      rampSeconds: 20,
      maxAccumulationSeconds: 150,
    });

    const resize = () => {
      if (!stage || !canvas) return;
      width = Math.max(200, stage.clientWidth);
      height = Math.max(160, stage.clientHeight);
      resizeSnowDrift(drift, width);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext("2d");
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(stage);

    const flakes: Snowflake[] = Array.from({ length: 75 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1 + Math.random() * 2,
      vy: 18 + Math.random() * 34,
      vx: (Math.random() - 0.5) * 18,
      alpha: 0.35 + Math.random() * 0.65,
    }));

    let frame = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, width, height);
        const mode = snowModeRef.current;
        if (!reduced) {
          stepSnowDrift(drift, mode, dt);
        }
        if (mode !== "off") {
          const activeCount = mode === "blizzard" ? flakes.length : 34;
          const speedMult = mode === "blizzard" ? 2.2 : 1;
          const wind = mode === "blizzard" ? 38 : 6;
          for (let i = 0; i < activeCount; i++) {
            const f = flakes[i];
            if (!reduced) {
              f.y += f.vy * speedMult * dt;
              f.x += (f.vx + wind) * dt;
              const surfaceY = getSnowSurfaceY(drift, f.x, height);
              if (f.y >= surfaceY) {
                depositSnowflake(drift, f.x, f.r, mode);
                f.y = -4;
                f.x = Math.random() * width;
              }
              if (f.x > width + 4) f.x = -4;
              if (f.x < -4) f.x = width + 4;
            }
            ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
            ctx.fillRect(Math.round(f.x), Math.round(f.y), Math.ceil(f.r), Math.ceil(f.r));
          }
        }
        drawSnowDrift(ctx, drift, height);
      }
      if (!reduced) frame = window.requestAnimationFrame(draw);
    };

    frame = window.requestAnimationFrame(draw);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, []);

  const cycleLights = useCallback(() => {
    setLightMode((current) =>
      current === "twinkle" ? "chase" : current === "chase" ? "steady" : "twinkle",
    );
  }, []);

  const cycleSnow = useCallback(() => {
    if (onCycleSnow) {
      onCycleSnow();
      return;
    }
    setLocalSnowMode((current) =>
      current === "gentle" ? "blizzard" : current === "blizzard" ? "off" : "gentle",
    );
  }, [onCycleSnow]);

  const handleStarClick = useCallback(() => {
    setStarBurst(true);
    setTickPhase((p) => p + 1);
    window.setTimeout(() => setStarBurst(false), 600);
  }, []);

  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div className="xmas-app">
      <header className="xmas-banner">
        <span className="xmas-badge">DEC 25</span>
        <strong>
          {countdown?.isChristmasDay
            ? "MERRY CHRISTMAS!"
            : countdown
              ? `COUNTDOWN TO CHRISTMAS ${countdown.targetYear}`
              : "COUNTDOWN TO CHRISTMAS"}
        </strong>
      </header>

      <section className="xmas-clock-grid" aria-label="Time remaining until Christmas">
        <div className="xmas-digit-card xmas-red">
          <strong>{countdown ? pad(countdown.days) : "--"}</strong>
          <span>DAYS</span>
        </div>
        <div className="xmas-digit-card xmas-green">
          <strong>{countdown ? pad(countdown.hours) : "--"}</strong>
          <span>HRS</span>
        </div>
        <div className="xmas-digit-card xmas-gold">
          <strong>{countdown ? pad(countdown.minutes) : "--"}</strong>
          <span>MIN</span>
        </div>
        <div className="xmas-digit-card xmas-cyan">
          <strong>{countdown ? pad(countdown.seconds) : "--"}</strong>
          <span>SEC</span>
        </div>
      </section>

      <section className="xmas-stage" ref={stageRef} aria-label="Interactive ASCII Christmas tree">
        <canvas ref={canvasRef} className="xmas-snow-canvas" aria-hidden="true" />
        <pre
          className={starBurst ? "xmas-tree burst" : "xmas-tree"}
          onClick={handleStarClick}
          title="Click tree to pulse lights"
        >
          {TREE_LINES.map((line, rowIdx) => (
            <span key={rowIdx} className="xmas-tree-line">
              {[...line].map((ch, colIdx) => {
                if (ch === "★") {
                  return (
                    <span key={colIdx} className="xmas-star">
                      {ch}
                    </span>
                  );
                }
                if (ORNAMENT_CHARS.has(ch)) {
                  const colorIdx = (rowIdx * 3 + colIdx) % ORNAMENT_COLORS.length;
                  const lit =
                    lightMode === "steady" ||
                    (lightMode === "chase"
                      ? (rowIdx + tickPhase) % 3 === 0
                      : (rowIdx + colIdx + tickPhase) % 2 === 0);
                  return (
                    <span
                      key={colIdx}
                      className={lit ? "xmas-ornament lit" : "xmas-ornament"}
                      style={{ color: ORNAMENT_COLORS[colorIdx] }}
                    >
                      {ch}
                    </span>
                  );
                }
                if (ch === "|") {
                  return (
                    <span key={colIdx} className="xmas-trunk">
                      {ch}
                    </span>
                  );
                }
                return (
                  <span key={colIdx} className="xmas-pine">
                    {ch}
                  </span>
                );
              })}
              {"\n"}
            </span>
          ))}
        </pre>

        <div className="xmas-gifts-row">
          <button
            type="button"
            className="xmas-gift xmas-gift-red"
            onClick={handleStarClick}
            aria-label="Pulse tree lights"
          >
            <pre aria-hidden="true">{" .-. \n[===]\n|_+_|"}</pre>
          </button>
          <button
            type="button"
            className="xmas-gift xmas-gift-gold"
            onClick={handleStarClick}
            aria-label="Pulse tree lights"
          >
            <pre aria-hidden="true">{" .*. \n{+++}\n|_#_|"}</pre>
          </button>
        </div>
      </section>

      <footer className="xmas-controls">
        <button type="button" onClick={cycleLights}>
          LIGHTS: {lightMode.toUpperCase()}
        </button>
        <button type="button" onClick={cycleSnow}>
          SNOW: {snowMode.toUpperCase()}
        </button>
        <button type="button" onClick={playJingleChime}>
          PLAY CHIME
        </button>
      </footer>
    </div>
  );
}
