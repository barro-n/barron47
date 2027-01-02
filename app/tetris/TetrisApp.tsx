"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppLoadingBar } from "@/app/components/AppLoadingBar";
import { getContrastBoxColors } from "@/app/lib/color-contrast";
import { getFlagUrl } from "@/app/lib/flags";
import {
  clearPendingScore,
  loadPendingScore,
  savePendingScore,
  type PendingTetrisScore,
} from "./pending-score";
import {
  BOARD_COLS,
  BUFFER_ROWS,
  createInitialState,
  getGhostY,
  getPieceCells,
  gravityIntervalMs,
  hardDrop,
  holdPiece,
  isGrounded,
  LOCK_DELAY_MS,
  movePiece,
  NEXT_PREVIEW_COUNT,
  PIECE_SHAPES,
  rotatePiece,
  stepGravity,
  VISIBLE_ROWS,
  type LockEvent,
  type PieceType,
  type TetrisState,
} from "./engine";
import "./tetris.css";

const MUSIC_VOLUME_KEY = "barron47-tetris-music-volume";
const HIGH_SCORE_KEY = "barron47-tetris-v1";
const CELL_SIZE = 24;
const DAS_MS = 167;
const ARR_MS = 33;
const SOFT_DROP_MS = 33;

/** Official Tetris Guideline colors tuned for crisp Tron/90s contrast on dark playfields. */
const PIECE_STYLE: Record<PieceType, { fill: string; light: string; dark: string; glow: string }> = {
  I: { fill: "#00dcf5", light: "#9bf6ff", dark: "#007c91", glow: "rgba(0, 220, 245, 0.5)" },
  O: { fill: "#ffd500", light: "#fff29b", dark: "#a88300", glow: "rgba(255, 213, 0, 0.5)" },
  T: { fill: "#b44cff", light: "#e2b8ff", dark: "#6618a8", glow: "rgba(180, 76, 255, 0.5)" },
  S: { fill: "#34e258", light: "#a8f7b8", dark: "#16802d", glow: "rgba(52, 226, 88, 0.5)" },
  Z: { fill: "#ff3858", light: "#ff9eae", dark: "#9e142b", glow: "rgba(255, 56, 88, 0.5)" },
  J: { fill: "#3878ff", light: "#a3c2ff", dark: "#153d9e", glow: "rgba(56, 120, 255, 0.5)" },
  L: { fill: "#ff8c1a", light: "#ffcb94", dark: "#a84f00", glow: "rgba(255, 140, 26, 0.5)" },
};

type PixelParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  age: number;
  life: number;
};

type RowFlash = {
  visibleRow: number;
  age: number;
  life: number;
};

type CellFlash = {
  col: number;
  visibleRow: number;
  color: string;
  age: number;
  life: number;
};

type FxState = {
  particles: PixelParticle[];
  rowFlashes: RowFlash[];
  cellFlashes: CellFlash[];
  shakeY: number;
  shakeAge: number;
  shakeLife: number;
};

function createEmptyFx(): FxState {
  return {
    particles: [],
    rowFlashes: [],
    cellFlashes: [],
    shakeY: 0,
    shakeAge: 0,
    shakeLife: 0,
  };
}

function drawBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  type: PieceType,
  alpha = 1,
) {
  const style = PIECE_STYLE[type];
  ctx.save();
  ctx.globalAlpha = alpha;

  // Base color
  ctx.fillStyle = style.fill;
  ctx.fillRect(x + 1, y + 1, size - 2, size - 2);

  // Classic 90s 3D bevel
  ctx.fillStyle = style.light;
  ctx.fillRect(x + 1, y + 1, size - 2, 2);
  ctx.fillRect(x + 1, y + 1, 2, size - 2);
  ctx.fillStyle = style.dark;
  ctx.fillRect(x + 1, y + size - 3, size - 2, 2);
  ctx.fillRect(x + size - 3, y + 1, 2, size - 2);

  // Subtle Tron inner core
  const inset = Math.max(4, Math.floor(size * 0.24));
  ctx.strokeStyle = "rgba(255, 255, 255, 0.24)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + inset + 0.5, y + inset + 0.5, size - inset * 2 - 1, size - inset * 2 - 1);

  ctx.restore();
}

function drawGhostBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  type: PieceType,
) {
  const style = PIECE_STYLE[type];
  ctx.save();
  ctx.strokeStyle = style.fill;
  ctx.fillStyle = style.glow;
  ctx.globalAlpha = 0.22;
  ctx.fillRect(x + 1.5, y + 1.5, size - 3, size - 3);
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(x + 1.5, y + 1.5, size - 3, size - 3);
  ctx.restore();
}

function MiniPiece({ type, dimmed = false }: { type: PieceType | null; dimmed?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 76;
    const height = 46;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);
    if (!type) return;

    const cells = PIECE_SHAPES[type][0];
    const xs = cells.map(([x]) => x);
    const ys = cells.map(([, y]) => y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const cols = maxX - minX + 1;
    const rows = maxY - minY + 1;
    const cell = 15;
    const ox = Math.floor((width - cols * cell) / 2);
    const oy = Math.floor((height - rows * cell) / 2);

    for (const [cx, cy] of cells) {
      drawBlock(ctx, ox + (cx - minX) * cell, oy + (cy - minY) * cell, cell, type, dimmed ? 0.3 : 1);
    }
  }, [type, dimmed]);

  return <canvas ref={canvasRef} className="tetris-mini-canvas" width={76} height={46} aria-hidden="true" />;
}

type LeaderboardEntry = {
  id: string;
  userId: string;
  username: string;
  score: number;
  lines: number;
  level: number;
  createdAt: string;
  rank: number;
  avatarUrl: string | null;
  color: string | null;
  flag: string | null;
};

type AuthUser = {
  id: string;
  username: string;
  color?: string | null;
  avatarUrl?: string | null;
  flag?: string | null;
};

export default function TetrisApp({ startPaused = false }: { startPaused?: boolean } = {}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const controls = controlsRef.current;
    if (!root || !controls) return;
    const scaleToFit = () => {
      const scale = Math.min(
        Math.max(1, root.clientWidth - 16) / controls.offsetWidth,
        Math.max(1, root.clientHeight - 16) / controls.offsetHeight,
        1.75,
      );
      controls.style.setProperty("--game-scale", String(scale));
    };
    const observer = new ResizeObserver(scaleToFit);
    observer.observe(root);
    observer.observe(controls);
    scaleToFit();
    return () => observer.disconnect();
  }, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [initialState] = useState<TetrisState>(() => createInitialState());
  const stateRef = useRef<TetrisState>(initialState);
  const fxRef = useRef<FxState>(createEmptyFx());
  const lastEventIdRef = useRef(0);
  const reducedMotionRef = useRef(false);

  const [hud, setHud] = useState(() => ({
    score: 0,
    lines: 0,
    level: 1,
    hold: null as PieceType | null,
    holdUsed: false,
    next: initialState.queue.slice(0, NEXT_PREVIEW_COUNT),
    gameOver: false,
  }));
  const [highScore, setHighScore] = useState(0);
  const [paused, setPaused] = useState(startPaused);
  const pausedRef = useRef(startPaused);
  const musicRef = useRef<HTMLAudioElement>(null);
  const [musicVolume, setMusicVolume] = useState(25);

  useEffect(() => {
    const music = musicRef.current;
    if (!music) return;
    music.volume = (musicVolume / 100) * 0.25;
    if (paused || hud.gameOver || musicVolume === 0 || document.hidden) music.pause();
    else void music.play().catch(() => {});
  }, [paused, hud.gameOver, musicVolume]);

  function changeMusicVolume(value: number) {
    setMusicVolume(value);
    try {
      localStorage.setItem(MUSIC_VOLUME_KEY, String(value));
    } catch {
      // The setting still applies for this game.
    }
  }

  // Auth, persistent leaderboard & pending score state
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const showLeaderboardRef = useRef(false);
  const [pendingScore, setPendingScore] = useState<PendingTetrisScore | null>(null);
  const [saveStatus, setSaveStatus] = useState<{ kind: "idle" | "saving" | "saved" | "error"; message?: string }>({
    kind: "idle",
  });
  const [lastSavedRunScore, setLastSavedRunScore] = useState<boolean>(false);
  const autoSubmittedRunRef = useRef<boolean>(false);
  const [tetrisReady, setTetrisReady] = useState(false);
  const [tetrisBootProgress, setTetrisBootProgress] = useState(20);

  const loadLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    try {
      const res = await fetch("/api/tetris/leaderboard", { cache: "no-store" });
      if (!res.ok) {
        setLeaderboardError("Could not load leaderboard.");
        return;
      }
      const data = (await res.json()) as { entries?: LeaderboardEntry[] };
      if (Array.isArray(data.entries)) {
        setLeaderboard(data.entries);
      }
    } catch {
      setLeaderboardError("Network error loading leaderboard.");
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  const submitScoreToServer = useCallback(
    async (payload: { score: number; lines: number; level: number }) => {
      const res = await fetch("/api/tetris/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        rank?: number | null;
        madeLeaderboard?: boolean;
        entries?: LeaderboardEntry[];
      };
      if (!res.ok) {
        return { ok: false as const, status: res.status, error: data.error || "Could not save score." };
      }
      if (Array.isArray(data.entries)) {
        setLeaderboard(data.entries);
      } else {
        void loadLeaderboard();
      }
      return {
        ok: true as const,
        rank: data.rank ?? null,
        madeLeaderboard: Boolean(data.madeLeaderboard),
      };
    },
    [loadLeaderboard],
  );

  // Load auth session, leaderboard, and auto-submit any pending score once signed in
  useEffect(() => {
    let active = true;
    const storedPending = loadPendingScore();

    const init = window.setTimeout(() => {
      if (!active) return;
      const lbTask = loadLeaderboard().then(() => {
        if (active) setTetrisBootProgress((p) => Math.max(p, 65));
      });
      if (storedPending) {
        setPendingScore(storedPending);
      }

      const sessionTask = fetch("/api/auth/session", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then(async (raw) => {
          if (!active) return;
          const data = raw as { authenticated?: boolean; user?: AuthUser } | null;
          const user = data?.authenticated && data.user?.username ? data.user : null;
          setCurrentUser(user);
          setTetrisBootProgress((p) => Math.max(p, 85));

          if (user && storedPending) {
            const result = await submitScoreToServer({
              score: storedPending.score,
              lines: storedPending.lines,
              level: storedPending.level,
            });
            if (!active) return;
            if (result.ok) {
              clearPendingScore();
              setPendingScore(null);
              setSaveStatus({
                kind: "saved",
                message: result.madeLeaderboard
                  ? `Saved ${storedPending.score.toLocaleString()} pts — Rank #${result.rank}!`
                  : `Submitted ${storedPending.score.toLocaleString()} pts (outside Top 100).`,
              });
              setShowLeaderboard(true);
              showLeaderboardRef.current = true;
              pausedRef.current = true;
              setPaused(true);
            } else if (result.status === 400) {
              clearPendingScore();
              setPendingScore(null);
            }
          }
        })
        .catch(() => {
          if (active) setCurrentUser(null);
        });

      void Promise.all([lbTask, sessionTask]).finally(() => {
        if (!active) return;
        setTetrisBootProgress(100);
        setTetrisReady(true);
      });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(init);
    };
  }, [loadLeaderboard, submitScoreToServer]);

  const openLeaderboard = useCallback(() => {
    showLeaderboardRef.current = true;
    setShowLeaderboard(true);
    if (!stateRef.current.gameOver) {
      pausedRef.current = true;
      setPaused(true);
    }
    void loadLeaderboard();
  }, [loadLeaderboard]);

  const closeLeaderboard = useCallback(() => {
    showLeaderboardRef.current = false;
    setShowLeaderboard(false);
    rootRef.current?.focus();
  }, []);

  // Automatically submit score on Game Over for signed-in users (no manual button click)
  useEffect(() => {
    if (!hud.gameOver || !currentUser || hud.score <= 0 || autoSubmittedRunRef.current) return;
    autoSubmittedRunRef.current = true;
    const score = hud.score;
    const lines = hud.lines;
    const level = hud.level;
    const timer = window.setTimeout(() => {
      setSaveStatus({ kind: "saving" });
      void submitScoreToServer({ score, lines, level }).then((result) => {
        if (result.ok) {
          setLastSavedRunScore(true);
          setSaveStatus({
            kind: "saved",
            message: result.madeLeaderboard
              ? `Auto-saved! Rank #${result.rank}!`
              : "Auto-saved (outside Top 100).",
          });
        } else {
          setSaveStatus({ kind: "error", message: result.error });
        }
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hud.gameOver, hud.score, hud.lines, hud.level, currentUser, submitScoreToServer]);

  const handleSaveScoreAndNavigate = useCallback((path: "/signup?next=/tetris" | "/login?next=/tetris") => {
    const state = stateRef.current;
    if (state.score > 0) {
      savePendingScore({ score: state.score, lines: state.lines, level: state.level });
      setPendingScore({
        score: state.score,
        lines: state.lines,
        level: state.level,
        savedAt: new Date().toISOString(),
      });
    }
    window.location.assign(path);
  }, []);

  const userBestOnBoard = currentUser
    ? leaderboard.reduce((max, entry) => {
        const isMe =
          entry.userId === currentUser.id ||
          entry.username.toLowerCase() === currentUser.username.toLowerCase();
        return isMe && entry.score > max ? entry.score : max;
      }, 0)
    : 0;
  const bestAlreadyImported = Boolean(currentUser && highScore > 0 && userBestOnBoard >= highScore);
  const autoImportedRef = useRef<number>(0);

  // Automatically import local best score to the leaderboard when signed in
  useEffect(() => {
    if (!currentUser || leaderboardLoading || highScore <= 0 || bestAlreadyImported) return;
    if (autoImportedRef.current >= highScore) return;
    autoImportedRef.current = highScore;

    void submitScoreToServer({
      score: highScore,
      lines: 0,
      level: 1,
    }).then((result) => {
      if (result.ok) {
        setSaveStatus({
          kind: "saved",
          message: result.madeLeaderboard
            ? `Synced best (${highScore.toLocaleString()} pts) — Rank #${result.rank}!`
            : `Synced best (${highScore.toLocaleString()} pts).`,
        });
      }
    });
  }, [bestAlreadyImported, currentUser, highScore, leaderboardLoading, submitScoreToServer]);

  const triggerLockFx = useCallback((event: LockEvent) => {
    const fx = fxRef.current;
    const reduced = reducedMotionRef.current;
    const pieceColor = PIECE_STYLE[event.type].fill;
    const pieceLight = PIECE_STYLE[event.type].light;

    // 1. Lock flash + small pixel sparks on the landed cells
    for (const [col, row] of event.cells) {
      const visibleRow = row - BUFFER_ROWS;
      if (visibleRow < 0 || visibleRow >= VISIBLE_ROWS) continue;
      fx.cellFlashes.push({
        col,
        visibleRow,
        color: pieceLight,
        age: 0,
        life: 130,
      });
      if (!reduced) {
        const sparkCount = event.kind === "hard-drop" ? 3 : 1;
        for (let s = 0; s < sparkCount; s++) {
          const angle = -Math.PI * (0.15 + Math.random() * 0.7);
          const speed = 45 + Math.random() * 85;
          fx.particles.push({
            x: col * CELL_SIZE + 4 + Math.random() * (CELL_SIZE - 8),
            y: (visibleRow + 1) * CELL_SIZE - 2,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 15,
            size: 2 + Math.floor(Math.random() * 2),
            color: s === 0 ? "#ffffff" : pieceColor,
            age: 0,
            life: 220 + Math.random() * 140,
          });
        }
      }
    }

    // 3. Line-clear flash bars + colorful pixel blast
    if (event.clearedRows.length > 0) {
      const multiBoost = 1 + (event.clearedRows.length - 1) * 0.28;
      if (!reduced) {
        fx.shakeY = Math.min(6, 2.5 * multiBoost);
        fx.shakeAge = 0;
        fx.shakeLife = 140;
      }
      for (const cleared of event.clearedRows) {
        const visibleRow = cleared.row - BUFFER_ROWS;
        if (visibleRow < 0 || visibleRow >= VISIBLE_ROWS) continue;
        fx.rowFlashes.push({
          visibleRow,
          age: 0,
          life: 180,
        });
        const shardsPerCell = reduced ? 2 : 6;
        for (let col = 0; col < BOARD_COLS; col++) {
          const cellType = cleared.colors[col];
          const baseColor = cellType ? PIECE_STYLE[cellType].fill : "#ffffff";
          const lightColor = cellType ? PIECE_STYLE[cellType].light : "#ffffff";
          for (let p = 0; p < shardsPerCell; p++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = (65 + Math.random() * 150) * multiBoost;
            fx.particles.push({
              x: col * CELL_SIZE + (p % 3) * 7 + 4,
              y: visibleRow * CELL_SIZE + Math.floor(p / 3) * 10 + 5,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 65 * multiBoost,
              size: 3 + Math.floor(Math.random() * 3),
              color: p === 0 ? "#ffffff" : p === 1 ? lightColor : baseColor,
              age: 0,
              life: 360 + Math.random() * 240,
            });
          }
        }
      }
    }
  }, []);

  const syncHud = useCallback(
    (next: TetrisState) => {
      if (next.lastEvent && next.lastEvent.id !== lastEventIdRef.current) {
        lastEventIdRef.current = next.lastEvent.id;
        triggerLockFx(next.lastEvent);
      }
      setHud({
        score: next.score,
        lines: next.lines,
        level: next.level,
        hold: next.hold,
        holdUsed: next.holdUsed,
        next: next.queue.slice(0, NEXT_PREVIEW_COUNT),
        gameOver: next.gameOver,
      });
      setHighScore((prev) => {
        if (next.score <= prev) return prev;
        try {
          window.localStorage.setItem(HIGH_SCORE_KEY, String(next.score));
        } catch {
          /* Ignore storage errors. */
        }
        return next.score;
      });
    },
    [triggerLockFx],
  );

  // Load persisted high score & reduced-motion preference on mount.
  useEffect(() => {
    reducedMotionRef.current = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const frame = window.requestAnimationFrame(() => {
      try {
        const savedVolume = localStorage.getItem(MUSIC_VOLUME_KEY);
        if (savedVolume !== null && /^\d{1,3}$/.test(savedVolume)) {
          setMusicVolume(Math.min(100, Number(savedVolume)));
        }
        const raw = Number(window.localStorage.getItem(HIGH_SCORE_KEY));
        if (Number.isFinite(raw) && raw > 0) setHighScore(raw);
      } catch {
        /* Ignore storage errors. */
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const stepFx = useCallback((dt: number) => {
    const fx = fxRef.current;
    const dtSec = dt / 1000;

    if (fx.shakeLife > 0) {
      fx.shakeAge += dt;
      if (fx.shakeAge >= fx.shakeLife) {
        fx.shakeY = 0;
        fx.shakeLife = 0;
      }
    }


    for (let i = fx.rowFlashes.length - 1; i >= 0; i--) {
      fx.rowFlashes[i].age += dt;
      if (fx.rowFlashes[i].age >= fx.rowFlashes[i].life) fx.rowFlashes.splice(i, 1);
    }

    for (let i = fx.cellFlashes.length - 1; i >= 0; i--) {
      fx.cellFlashes[i].age += dt;
      if (fx.cellFlashes[i].age >= fx.cellFlashes[i].life) fx.cellFlashes.splice(i, 1);
    }

    for (let i = fx.particles.length - 1; i >= 0; i--) {
      const p = fx.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        fx.particles.splice(i, 1);
        continue;
      }
      p.vy += 420 * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
    }
  }, []);

  const drawBoard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const state = stateRef.current;
    const fx = fxRef.current;
    const width = BOARD_COLS * CELL_SIZE;
    const height = VISIBLE_ROWS * CELL_SIZE;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const shakeOffset =
      fx.shakeLife > 0 ? Math.sin((1 - fx.shakeAge / fx.shakeLife) * Math.PI) * fx.shakeY : 0;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#050505";
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    if (shakeOffset) ctx.translate(0, shakeOffset);

    // Subtle Tron grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 1; c < BOARD_COLS; c++) {
      ctx.moveTo(c * CELL_SIZE + 0.5, 0);
      ctx.lineTo(c * CELL_SIZE + 0.5, height);
    }
    for (let r = 1; r < VISIBLE_ROWS; r++) {
      ctx.moveTo(0, r * CELL_SIZE + 0.5);
      ctx.lineTo(width, r * CELL_SIZE + 0.5);
    }
    ctx.stroke();


    // Locked blocks
    for (let r = BUFFER_ROWS; r < BUFFER_ROWS + VISIBLE_ROWS; r++) {
      const row = state.board[r];
      const vy = (r - BUFFER_ROWS) * CELL_SIZE;
      for (let c = 0; c < BOARD_COLS; c++) {
        const cellType = row[c];
        if (cellType) drawBlock(ctx, c * CELL_SIZE, vy, CELL_SIZE, cellType);
      }
    }

    // Lock flash overlays
    for (const flash of fx.cellFlashes) {
      const t = 1 - flash.age / flash.life;
      ctx.save();
      ctx.globalAlpha = t * 0.65;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(flash.col * CELL_SIZE + 1, flash.visibleRow * CELL_SIZE + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      ctx.restore();
    }

    // Ghost piece + Active piece
    if (!state.gameOver) {
      const ghostY = getGhostY(state.board, state.active);
      if (ghostY !== state.active.y) {
        for (const [gx, gy] of getPieceCells({ ...state.active, y: ghostY })) {
          const visibleRow = gy - BUFFER_ROWS;
          if (visibleRow >= 0 && visibleRow < VISIBLE_ROWS) {
            drawGhostBlock(ctx, gx * CELL_SIZE, visibleRow * CELL_SIZE, CELL_SIZE, state.active.type);
          }
        }
      }
      const grounded = isGrounded(state.board, state.active);
      const lockAlpha = grounded ? Math.max(0.55, 1 - (state.lockTimerMs / LOCK_DELAY_MS) * 0.35) : 1;
      for (const [ax, ay] of getPieceCells(state.active)) {
        const visibleRow = ay - BUFFER_ROWS;
        if (visibleRow >= 0 && visibleRow < VISIBLE_ROWS) {
          drawBlock(ctx, ax * CELL_SIZE, visibleRow * CELL_SIZE, CELL_SIZE, state.active.type, lockAlpha);
        }
      }
    }

    // Line-clear flash bars
    for (const flash of fx.rowFlashes) {
      const t = 1 - flash.age / flash.life;
      ctx.save();
      ctx.globalAlpha = t * 0.85;
      ctx.fillStyle = "#ffffff";
      const bandH = Math.max(2, CELL_SIZE * t);
      const y = flash.visibleRow * CELL_SIZE + (CELL_SIZE - bandH) / 2;
      ctx.fillRect(0, y, width, bandH);
      ctx.restore();
    }

    // Pixel blast particles
    for (const p of fx.particles) {
      const t = Math.max(0, 1 - p.age / p.life);
      ctx.save();
      ctx.globalAlpha = t;
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      ctx.restore();
    }

    ctx.restore();
  }, []);

  const commit = useCallback(
    (next: TetrisState) => {
      if (next === stateRef.current) return;
      stateRef.current = next;
      syncHud(next);
      drawBoard();
    },
    [drawBoard, syncHud],
  );

  const restart = useCallback(() => {
    const fresh = createInitialState();
    stateRef.current = fresh;
    fxRef.current = createEmptyFx();
    lastEventIdRef.current = 0;
    pausedRef.current = false;
    setPaused(false);
    showLeaderboardRef.current = false;
    setShowLeaderboard(false);
    setSaveStatus({ kind: "idle" });
    setLastSavedRunScore(false);
    autoSubmittedRunRef.current = false;
    drawBoard();
    syncHud(fresh);
    rootRef.current?.focus();
  }, [drawBoard, syncHud]);

  const togglePause = useCallback(() => {
    if (stateRef.current.gameOver) return;
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
    if (!pausedRef.current) rootRef.current?.focus();
  }, []);

  // Input state for DAS / ARR and soft drop
  const inputRef = useRef({
    left: false,
    right: false,
    down: false,
    horizontalDir: 0 as -1 | 0 | 1,
    dasMs: 0,
    arrMs: 0,
    softDropMs: 0,
  });

  // Main 60fps loop handling gravity, lock delay, DAS/ARR, FX particles, and rendering
  useEffect(() => {
    drawBoard();
    let frame = 0;
    let last = performance.now();
    let gravityAcc = 0;

    const tick = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;

      const state = stateRef.current;
      if (!pausedRef.current && !document.hidden) {
        stepFx(dt);

        if (!state.gameOver) {
          let next = state;

          // Horizontal DAS / ARR
          const inp = inputRef.current;
          if (inp.horizontalDir !== 0) {
            inp.dasMs += dt;
            if (inp.dasMs >= DAS_MS) {
              inp.arrMs += dt;
              while (inp.arrMs >= ARR_MS) {
                inp.arrMs -= ARR_MS;
                const moved = movePiece(next, inp.horizontalDir, 0, false);
                if (moved === next) break;
                next = moved;
              }
            }
          }

          // Soft drop vs normal gravity
          const grounded = isGrounded(next.board, next.active);
          if (grounded) {
            gravityAcc = 0;
            next = stepGravity(next, dt);
          } else if (inp.down) {
            inp.softDropMs += dt;
            while (inp.softDropMs >= SOFT_DROP_MS) {
              inp.softDropMs -= SOFT_DROP_MS;
              const dropped = movePiece(next, 0, 1, true);
              if (dropped === next) break;
              next = dropped;
            }
            gravityAcc = 0;
          } else {
            inp.softDropMs = 0;
            const interval = gravityIntervalMs(next.level);
            gravityAcc += dt;
            while (gravityAcc >= interval && !isGrounded(next.board, next.active)) {
              gravityAcc -= interval;
              next = movePiece(next, 0, 1, false);
            }
          }

          if (next !== state) {
            stateRef.current = next;
            syncHud(next);
          }
        }
        drawBoard();
      }
      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [drawBoard, stepFx, syncHud]);

  // Auto-pause on tab hidden
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && !stateRef.current.gameOver) {
        pausedRef.current = true;
        setPaused(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const clearHeldKeys = () => {
    const inp = inputRef.current;
    inp.left = false;
    inp.right = false;
    inp.down = false;
    inp.horizontalDir = 0;
    inp.dasMs = 0;
    inp.arrMs = 0;
    inp.softDropMs = 0;
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const key = event.key;
    const lower = key.toLowerCase();

    if (showLeaderboardRef.current) {
      if (key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeLeaderboard();
      }
      return;
    }

    if (lower === "p" || key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) togglePause();
      return;
    }

    if (stateRef.current.gameOver) {
      if (key === "Enter" || key === " ") {
        event.preventDefault();
        restart();
      }
      return;
    }

    if (pausedRef.current) return;

    const inp = inputRef.current;

    if (key === "ArrowLeft" || lower === "a") {
      event.preventDefault();
      if (!inp.left) {
        inp.left = true;
        inp.horizontalDir = -1;
        inp.dasMs = 0;
        inp.arrMs = 0;
        commit(movePiece(stateRef.current, -1, 0, false));
      }
      return;
    }

    if (key === "ArrowRight" || lower === "d") {
      event.preventDefault();
      if (!inp.right) {
        inp.right = true;
        inp.horizontalDir = 1;
        inp.dasMs = 0;
        inp.arrMs = 0;
        commit(movePiece(stateRef.current, 1, 0, false));
      }
      return;
    }

    if (key === "ArrowDown" || lower === "s") {
      event.preventDefault();
      if (!inp.down) {
        inp.down = true;
        inp.softDropMs = 0;
        commit(movePiece(stateRef.current, 0, 1, true));
      }
      return;
    }

    if (key === " ") {
      event.preventDefault();
      if (!event.repeat) commit(hardDrop(stateRef.current));
      return;
    }

    if (key === "ArrowUp" || lower === "x") {
      event.preventDefault();
      if (!event.repeat) commit(rotatePiece(stateRef.current, 1));
      return;
    }

    if (lower === "z" || key === "Control") {
      event.preventDefault();
      if (!event.repeat) commit(rotatePiece(stateRef.current, -1));
      return;
    }

    if (lower === "c" || key === "Shift") {
      event.preventDefault();
      if (!event.repeat) commit(holdPiece(stateRef.current));
    }
  };

  const handleKeyUp = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const key = event.key;
    const lower = key.toLowerCase();
    const inp = inputRef.current;
    if (key === "ArrowLeft" || lower === "a") {
      inp.left = false;
      inp.horizontalDir = inp.right ? 1 : 0;
      inp.dasMs = 0;
      inp.arrMs = 0;
    } else if (key === "ArrowRight" || lower === "d") {
      inp.right = false;
      inp.horizontalDir = inp.left ? -1 : 0;
      inp.dasMs = 0;
      inp.arrMs = 0;
    } else if (key === "ArrowDown" || lower === "s") {
      inp.down = false;
      inp.softDropMs = 0;
    }
  };

  return (
    <div
      id="tetris-root"
      ref={rootRef}
      className="tetris-app"
      tabIndex={0}
      aria-label="Tetris game. Use arrow keys to move, Up or X to rotate clockwise, Z or Ctrl to rotate counter-clockwise, Space to hard drop, C or Shift to hold, P or Esc to pause."
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          clearHeldKeys();
          if (!stateRef.current.gameOver) {
            pausedRef.current = true;
            setPaused(true);
          }
        }
      }}
    >
      <audio ref={musicRef} src="/audio/tetris-loop.wav" loop preload="none" />
      <div ref={controlsRef} className="tetris-controls">
      {!tetrisReady && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 40,
            background: "#070810",
            display: "grid",
            placeItems: "center",
          }}
        >
          <AppLoadingBar name="Tetris" progress={tetrisBootProgress} />
        </div>
      )}
      <div className="tetris-layout">
        <aside className="tetris-col tetris-left">
          <div className="tetris-panel">
            <span className="tetris-label">HOLD</span>
            <MiniPiece type={hud.hold} dimmed={hud.holdUsed} />
          </div>
          <div className="tetris-panel tetris-stats">
            <div>
              <span className="tetris-label">SCORE</span>
              <strong>{hud.score.toLocaleString()}</strong>
            </div>
            <div>
              <span className="tetris-label">BEST</span>
              <strong>{highScore.toLocaleString()}</strong>
            </div>
            <div>
              <span className="tetris-label">LEVEL</span>
              <strong>{hud.level}</strong>
            </div>
            <div>
              <span className="tetris-label">LINES</span>
              <strong>{hud.lines}</strong>
            </div>
          </div>
          <div className="tetris-actions">
            <button type="button" onClick={togglePause} disabled={hud.gameOver}>
              {paused ? "Resume" : "Pause"}
            </button>
            <button type="button" onClick={restart}>
              Restart
            </button>
            <button type="button" onClick={showLeaderboard ? closeLeaderboard : openLeaderboard}>
              {showLeaderboard ? "Back" : "Ranks"}
            </button>
            <details className="tetris-settings" onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()}>
              <summary>Settings</summary>
              <label>
                Music volume · {musicVolume}%
                <input type="range" min="0" max="100" value={musicVolume}
                  onChange={(e) => changeMusicVolume(e.currentTarget.valueAsNumber)} />
              </label>
            </details>
          </div>
        </aside>

        <div className="tetris-stage-wrap">
          <canvas
            ref={canvasRef}
            className="tetris-canvas"
            width={BOARD_COLS * CELL_SIZE}
            height={VISIBLE_ROWS * CELL_SIZE}
            onClick={() => rootRef.current?.focus()}
          />
          {(paused || hud.gameOver) && !showLeaderboard && (
            <div className="tetris-overlay" role="status">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/tetris-logo.png" alt="Tetris" className="tetris-overlay-logo" />
              <strong>{hud.gameOver ? "GAME OVER" : "PAUSE"}</strong>
              <p>
                {hud.gameOver
                  ? `Final score: ${hud.score.toLocaleString()}`
                  : "Press P, Esc, or Start to play"}
              </p>

              {hud.gameOver && hud.score > 0 && (
                <div className="tetris-overlay-save">
                  {currentUser ? (
                    <>
                      {saveStatus.kind === "saving" && (
                        <p>Auto-saving score…</p>
                      )}
                      {lastSavedRunScore && saveStatus.message && (
                        <p className="tetris-save-ok">{saveStatus.message}</p>
                      )}
                      {saveStatus.kind === "error" && (
                        <p className="tetris-save-err">{saveStatus.message}</p>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="tetris-btn-accent"
                        onClick={() => handleSaveScoreAndNavigate("/signup?next=/tetris")}
                      >
                        Save Score (Create Account)
                      </button>
                      <button
                        type="button"
                        className="tetris-link-btn"
                        onClick={() => handleSaveScoreAndNavigate("/login?next=/tetris")}
                      >
                        Have an account? Sign in
                      </button>
                    </>
                  )}
                </div>
              )}

              <div className="tetris-overlay-actions">
                <button type="button" onClick={hud.gameOver ? restart : togglePause}>
                  {hud.gameOver ? "Play Again" : hud.score === 0 && startPaused ? "Start" : "Resume"}
                </button>
                <button type="button" onClick={openLeaderboard}>
                  Leaderboard
                </button>
              </div>
            </div>
          )}

          {showLeaderboard && (
            <div className="tetris-leaderboard-overlay" role="dialog" aria-label="Tetris Top 100 Leaderboard">
              <div className="tetris-lb-header">
                <strong>TOP 100</strong>
                <div className="tetris-lb-header-btns">
                  <button type="button" onClick={() => void loadLeaderboard()} disabled={leaderboardLoading}>
                    {leaderboardLoading ? "..." : "↻"}
                  </button>
                  <button type="button" onClick={closeLeaderboard}>
                    Close
                  </button>
                </div>
              </div>

              {saveStatus.kind === "saved" && saveStatus.message && (
                <div className="tetris-lb-notice tetris-lb-notice-ok">{saveStatus.message}</div>
              )}

              {saveStatus.kind === "error" && saveStatus.message && (
                <div className="tetris-lb-notice tetris-lb-notice-err">{saveStatus.message}</div>
              )}

              {!currentUser && pendingScore && (
                <div className="tetris-lb-notice">
                  <span>Saved score: {pendingScore.score.toLocaleString()}</span>
                  <button
                    type="button"
                    className="tetris-lb-inline-btn"
                    onClick={() => window.location.assign("/signup?next=/tetris")}
                  >
                    Create Account
                  </button>
                </div>
              )}

              {leaderboardError && (
                <div className="tetris-lb-notice tetris-lb-notice-err">{leaderboardError}</div>
              )}

              <div className="tetris-lb-list">
                {leaderboardLoading && leaderboard.length === 0 && (
                  <p className="tetris-lb-empty">Loading scores...</p>
                )}
                {!leaderboardLoading && !leaderboardError && leaderboard.length === 0 && (
                  <p className="tetris-lb-empty">No scores yet. Be the first!</p>
                )}
                {leaderboard.map((entry) => {
                  const flagUrl = getFlagUrl(entry.flag);
                  const nameColors = entry.color ? getContrastBoxColors(entry.color, "#111111") : null;
                  const isMe =
                    currentUser &&
                    (entry.userId === currentUser.id ||
                      entry.username.toLowerCase() === currentUser.username.toLowerCase());
                  return (
                    <div
                      key={entry.id}
                      className={`tetris-lb-row${isMe ? " tetris-lb-row-me" : ""}`}
                    >
                      <span className="tetris-lb-rank">#{entry.rank}</span>
                      <span className="tetris-lb-user">
                        {entry.avatarUrl && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={entry.avatarUrl}
                            alt=""
                            width={15}
                            height={15}
                            className="tetris-lb-avatar"
                          />
                        )}
                        {flagUrl && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={flagUrl}
                            alt=""
                            title={entry.flag ? entry.flag.toUpperCase() : undefined}
                            width={15}
                            height={10}
                            className="tetris-lb-flag"
                          />
                        )}
                        <a
                          href={`/u/${encodeURIComponent(entry.username)}`}
                          className={`tetris-lb-name${nameColors ? " has-color" : ""}`}
                          style={
                            nameColors
                              ? {
                                  color: nameColors.color,
                                  backgroundColor: nameColors.backgroundColor,
                                  borderColor: nameColors.borderColor,
                                }
                              : undefined
                          }
                        >
                          {entry.username}
                        </a>
                      </span>
                      <span className="tetris-lb-score">{entry.score.toLocaleString()}</span>
                    </div>
                  );
                })}
              </div>

              <div className="tetris-lb-footer">
                {currentUser ? (
                  <span>Signed in as <b>{currentUser.username}</b></span>
                ) : (
                  <button
                    type="button"
                    className="tetris-link-btn"
                    onClick={() => window.location.assign("/signup?next=/tetris")}
                  >
                    Create account to rank
                  </button>
                )}
                <span>Max 100</span>
              </div>
            </div>
          )}
        </div>

        <aside className="tetris-col tetris-right">
          <div className="tetris-panel">
            <span className="tetris-label">NEXT</span>
            <div className="tetris-next-list">
              {hud.next.map((piece, idx) => (
                <MiniPiece key={`${piece}-${idx}`} type={piece} />
              ))}
            </div>
          </div>
          <div className="tetris-panel tetris-keys">
            <span className="tetris-label">KEYS</span>
            <dl>
              <div><dt>← →</dt><dd>Move</dd></div>
              <div><dt>↓</dt><dd>Soft</dd></div>
              <div><dt>Space</dt><dd>Hard</dd></div>
              <div><dt>↑ / X</dt><dd>CW</dd></div>
              <div><dt>Z / Ctrl</dt><dd>CCW</dd></div>
              <div><dt>C / Shift</dt><dd>Hold</dd></div>
              <div><dt>P / Esc</dt><dd>Pause</dd></div>
            </dl>
          </div>
        </aside>
      </div>

      <div className="tetris-touch" aria-label="Touch controls">
        <button type="button" onClick={() => commit(movePiece(stateRef.current, -1, 0, false))}>←</button>
        <button type="button" onClick={() => commit(movePiece(stateRef.current, 0, 1, true))}>↓</button>
        <button type="button" onClick={() => commit(movePiece(stateRef.current, 1, 0, false))}>→</button>
        <button type="button" onClick={() => commit(rotatePiece(stateRef.current, -1))}>↺</button>
        <button type="button" onClick={() => commit(rotatePiece(stateRef.current, 1))}>↻</button>
        <button type="button" onClick={() => commit(holdPiece(stateRef.current))}>HOLD</button>
        <button type="button" onClick={() => commit(hardDrop(stateRef.current))}>DROP</button>
      </div>
      </div>
    </div>
  );
}
