"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WeaponId } from "@/app/cs2/engine/types";
import { WEAPONS } from "@/app/cs2/engine/weapons";
import { DmEngine } from "./engine/dm-game";
import {
  DM_WEAPON_ORDER,
  type DmDifficulty,
  type DmHudSnapshot,
  type DmScoreboardRow,
} from "./engine/types";
import { MATCH_DURATION, RELAYS, RELAY_DURATION, RELAY_RADIUS, SCORE_LIMIT, SWITCHYARD } from "./engine/switchyard";
import "./dm.css";

interface DmAppProps {
  visible?: boolean;
}

const RADAR_SIZE = 152;
const STREAK_PIP_COUNT = 5;

type MenuTab = "play" | "loadout" | "settings" | "controls";
type CrosshairColorId = "green" | "gold" | "cyan" | "white";

const CROSSHAIR_COLORS: { id: CrosshairColorId; label: string; hex: string }[] = [
  { id: "green", label: "Green", hex: "#4ade80" },
  { id: "gold", label: "Gold", hex: "#e8b923" },
  { id: "cyan", label: "Cyan", hex: "#38bdf8" },
  { id: "white", label: "White", hex: "#f5f7fa" },
];

const DIFFICULTY_OPTIONS: { id: DmDifficulty; label: string }[] = [
  { id: "easy", label: "Easy" },
  { id: "normal", label: "Normal" },
  { id: "hard", label: "Hard" },
  { id: "pro", label: "Pro" },
];

const WEAPON_GROUPS: { id: string; title: string; items: WeaponId[] }[] = [
  { id: "rifles", title: "Rifles", items: ["m4a4", "ak47", "awp"] },
  { id: "smg-shotgun", title: "SMG & Shotgun", items: ["p90", "nova"] },
  { id: "pistols-melee", title: "Pistols & Melee", items: ["deagle", "usp", "knife"] },
];

const KEYBINDS: { key: string; action: string }[] = [
  { key: "WASD", action: "Move / Strafe" },
  { key: "SHIFT", action: "Walk / Sprint" },
  { key: "CTRL", action: "Crouch" },
  { key: "SPACE", action: "Jump" },
  { key: "LMB", action: "Fire / Slash" },
  { key: "RMB", action: "Scope (AWP)" },
  { key: "R", action: "Reload" },
  { key: "1–8", action: "Select Weapon" },
  { key: "B", action: "Buy / Loadout" },
  { key: "TAB", action: "Scoreboard" },
  { key: "ESC", action: "Pause Menu" },
];

const STORAGE_KEYS = {
  crosshairColor: "dm_crosshair_color",
  crosshairDot: "dm_crosshair_dot",
  sensitivity: "dm_sensitivity",
  sfxVolume: "dm_sfx_volume",
  difficulty: "dm_difficulty",
  startingWeapon: "dm_starting_weapon",
} as const;

function readStoredCrosshairColor(): CrosshairColorId {
  if (typeof window === "undefined") return "green";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.crosshairColor);
    if (raw === "green" || raw === "gold" || raw === "cyan" || raw === "white") {
      return raw;
    }
    if (raw === "amber") return "gold";
  } catch {
    // Ignore storage errors
  }
  return "green";
}

function readStoredCrosshairDot(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.crosshairDot);
    if (raw === "0" || raw === "false") return false;
    if (raw === "1" || raw === "true") return true;
  } catch {
    // Ignore storage errors
  }
  return true;
}

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const n = Number.parseFloat(raw);
    if (Number.isFinite(n)) {
      return Math.max(min, Math.min(max, n));
    }
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

function readStoredDifficulty(): DmDifficulty {
  if (typeof window === "undefined") return "normal";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.difficulty);
    if (raw === "easy" || raw === "normal" || raw === "hard" || raw === "pro") {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return "normal";
}

function readStoredStartingWeapon(): WeaponId {
  if (typeof window === "undefined") return "m4a4";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.startingWeapon) as WeaponId | null;
    if (raw && DM_WEAPON_ORDER.includes(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return "m4a4";
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors
  }
}

const INITIAL_HUD: DmHudSnapshot = {
  phase: "menu",
  pointerLocked: false,
  hp: 100,
  maxHp: 100,
  armor: 100,
  maxArmor: 100,
  stamina: 1,
  weaponId: "m4a4",
  mag: WEAPONS.m4a4.magSize,
  reserve: WEAPONS.m4a4.reserveMax,
  reloading: false,
  reloadProgress: 0,
  scoped: false,
  crosshairSpread: 0,
  hitMarker: 0,
  hitMarkerHeadshot: false,
  hitMarkerKill: false,
  spawnProtected: false,
  damageFlash: 0,
  damageDirAngle: 0,
  respawnTimer: 0,
  killedBy: null,
  matchTimeRemaining: MATCH_DURATION,
  scoreLimit: SCORE_LIMIT,
  playerScore: 0,
  relayIndex: 0,
  relayTime: RELAY_DURATION,
  relayProgress: 0,
  relayStatus: "open",
  playerKills: 0,
  playerDeaths: 0,
  playerHeadshots: 0,
  playerRank: 1,
  scoreboard: [],
  scoreboardOpen: false,
  weaponMenuOpen: false,
  killFeed: [],
  playerX: 0,
  playerZ: 0,
  playerYaw: 0,
  radarBlips: [],
  fps: 60,
  muted: false,
  sensitivity: 1.0,
  sfxVolume: 0.7,
  winnerName: null,
};

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m.toString().padStart(2, "0")}:${rem.toString().padStart(2, "0")}`;
}

function formatKd(kills: number, deaths: number): string {
  if (deaths <= 0) return kills > 0 ? kills.toFixed(1) : "0.0";
  return (kills / deaths).toFixed(2);
}

function getWeaponBars(id: WeaponId): {
  dmgLabel: string;
  dmgPct: number;
  rofLabel: string;
  rofPct: number;
  magLabel: string;
  magPct: number;
} {
  const w = WEAPONS[id];
  const rawDmg = w.pellets > 1 ? w.damage * w.pellets : w.damage;
  const dmgPct = Math.round(Math.min(100, Math.pow(Math.min(rawDmg, 260) / 260, 0.58) * 100));
  const rofPct = Math.round(Math.min(100, (w.fireRateRpm / 900) * 100));
  const magPct = w.isMelee ? 100 : Math.round(Math.min(100, (w.magSize / 50) * 100));
  return {
    dmgLabel: w.pellets > 1 ? `${w.damage}×${w.pellets}` : `${w.damage}`,
    dmgPct,
    rofLabel: `${w.fireRateRpm}`,
    rofPct,
    magLabel: w.isMelee ? "∞" : `${w.magSize}`,
    magPct,
  };
}

function ShieldIcon() {
  return (
    <svg className="dm-vital-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.2L2.5 3.3v4.4c0 3.3 2.3 6 5.5 7.1 3.2-1.1 5.5-3.8 5.5-7.1V3.3L8 1.2zm0 1.7l3.9 1.5v3.3c0 2.4-1.6 4.5-3.9 5.4V2.9z" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg className="dm-vital-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M6.4 2h3.2v4.4H14v3.2H9.6V14H6.4V9.6H2V6.4h4.4V2z" />
    </svg>
  );
}

function SkullIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.5C4.7 1.5 2.5 3.8 2.5 6.8c0 1.8.8 3.2 2.1 4.1V13h2v-1.2h2.8V13h2v-2.1c1.3-.9 2.1-2.3 2.1-4.1 0-3-2.2-5.3-5.5-5.3zM5.8 8.3a1.2 1.2 0 110-2.4 1.2 1.2 0 010 2.4zm4.4 0a1.2 1.2 0 110-2.4 1.2 1.2 0 010 2.4z" />
    </svg>
  );
}

function HeadshotIcon() {
  return (
    <span className="dm-kf-hs" title="Headshot">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <circle cx="8" cy="8" r="5" />
        <line x1="8" y1="1" x2="8" y2="4.2" />
        <line x1="8" y1="11.8" x2="8" y2="15" />
        <line x1="1" y1="8" x2="4.2" y2="8" />
        <line x1="11.8" y1="8" x2="15" y2="8" />
      </svg>
      <span>HS</span>
    </span>
  );
}

function CrosshairControls({
  color,
  showDot,
  onColorChange,
  onToggleDot,
}: {
  color: CrosshairColorId;
  showDot: boolean;
  onColorChange: (c: CrosshairColorId) => void;
  onToggleDot: () => void;
}) {
  const activeHex = CROSSHAIR_COLORS.find((c) => c.id === color)?.hex ?? "#4ade80";

  return (
    <div className="dm-setting-block">
      <div className="dm-setting-head">
        <span>Crosshair</span>
        <div
          className="dm-xhair-preview"
          style={{ ["--dm-xhair-color" as string]: activeHex }}
          aria-hidden="true"
        >
          <span className="dm-xp-top" />
          <span className="dm-xp-bottom" />
          <span className="dm-xp-left" />
          <span className="dm-xp-right" />
          {showDot && <span className="dm-xp-dot" />}
        </div>
      </div>
      <div className="dm-swatch-row" role="group" aria-label="Crosshair color">
        {CROSSHAIR_COLORS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`dm-chip ${color === opt.id ? "is-active" : ""}`.trim()}
            onClick={() => onColorChange(opt.id)}
            aria-pressed={color === opt.id}
          >
            <span className="dm-chip-swatch" style={{ backgroundColor: opt.hex }} />
            <span>{opt.label}</span>
          </button>
        ))}
        <button
          type="button"
          className={`dm-chip dm-chip-dot ${showDot ? "is-active" : ""}`.trim()}
          onClick={onToggleDot}
          aria-pressed={showDot}
        >
          Dot
        </button>
      </div>
    </div>
  );
}

function DmRadar({ snapshot }: { snapshot: DmHudSnapshot }) {
  const radarRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = radarRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = RADAR_SIZE * dpr;
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    const cx = RADAR_SIZE / 2;
    const cy = RADAR_SIZE / 2;
    const radius = RADAR_SIZE / 2 - 2;
    const radarRange = 34;
    const scale = (radius - 10) / radarRange;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    // Matte slate radial backdrop
    const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
    bgGrad.addColorStop(0, "rgba(25, 34, 44, 0.88)");
    bgGrad.addColorStop(0.75, "rgba(13, 18, 24, 0.92)");
    bgGrad.addColorStop(1, "rgba(8, 11, 15, 0.96)");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    // Subtle concentric rings
    ctx.strokeStyle = "rgba(245, 247, 250, 0.08)";
    ctx.lineWidth = 1;
    for (const frac of [0.34, 0.68]) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle cross axis
    ctx.strokeStyle = "rgba(245, 247, 250, 0.06)";
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, RADAR_SIZE);
    ctx.moveTo(0, cy);
    ctx.lineTo(RADAR_SIZE, cy);
    ctx.stroke();

    // Forward FOV cone
    const coneGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, radius * 0.92);
    coneGrad.addColorStop(0, "rgba(245, 247, 250, 0.16)");
    coneGrad.addColorStop(1, "rgba(245, 247, 250, 0.01)");
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius * 0.92, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(245, 247, 250, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(-Math.PI * 0.72) * radius, cy + Math.sin(-Math.PI * 0.72) * radius);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(-Math.PI * 0.28) * radius, cy + Math.sin(-Math.PI * 0.28) * radius);
    ctx.stroke();

    const cosY = Math.cos(snapshot.playerYaw);
    const sinY = Math.sin(snapshot.playerYaw);
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.018);

    const project = (x: number, z: number) => {
      const dx = x - snapshot.playerX;
      const dz = z - snapshot.playerZ;
      return [cx + (dx * cosY - dz * sinY) * scale, cy + (dx * sinY + dz * cosY) * scale] as const;
    };

    for (const { id, aabb: a, surface } of SWITCHYARD.blocks) {
      if (id === "yard") continue;
      ctx.fillStyle = surface === "grating" ? "rgba(139,179,203,.32)" : "rgba(143,164,184,.23)";
      ctx.beginPath();
      ctx.moveTo(...project(a.minX, a.minZ));
      ctx.lineTo(...project(a.minX, a.maxZ));
      ctx.lineTo(...project(a.maxX, a.maxZ));
      ctx.lineTo(...project(a.maxX, a.minZ));
      ctx.closePath();
      ctx.fill();
    }

    const relay = RELAYS[snapshot.relayIndex];
    const [rx, ry] = project(relay.x, relay.z);
    const relayDist = Math.hypot(rx - cx, ry - cy);
    const relayClamp = Math.min(1, (radius - 19) / Math.max(1, relayDist));
    const markX = cx + (rx - cx) * relayClamp;
    const markY = cy + (ry - cy) * relayClamp;
    const relayColor = snapshot.relayStatus === "contested" ? "#ffb04c" : "#64f5e2";
    ctx.strokeStyle = relayColor;
    ctx.lineWidth = 1.5;
    if (relayClamp === 1) {
      ctx.beginPath();
      ctx.arc(markX, markY, RELAY_RADIUS * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = relayColor;
    ctx.beginPath();
    ctx.moveTo(markX, markY - 4.5);
    ctx.lineTo(markX + 4.5, markY);
    ctx.lineTo(markX, markY + 4.5);
    ctx.lineTo(markX - 4.5, markY);
    ctx.closePath();
    ctx.fill();

    // Enemy blips
    for (const blip of snapshot.radarBlips) {
      const dx = blip.x - snapshot.playerX;
      const dz = blip.z - snapshot.playerZ;
      const fwd = -dx * sinY - dz * cosY;
      const right = dx * cosY - dz * sinY;
      const dist = Math.hypot(right, fwd);
      const clamped = Math.min(dist, radarRange);
      const factor = dist > 0.001 ? (clamped / dist) * scale : 0;
      const bx = cx + right * factor;
      const by = cy - fwd * factor;

      if (blip.firing) {
        ctx.strokeStyle = `rgba(226, 74, 59, ${0.42 + pulse * 0.5})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(bx, by, 5.2 + pulse * 3.8, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = "#e24a3b";
      ctx.beginPath();
      ctx.arc(bx, by, blip.isBrute ? 3.8 : 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // World cardinal ticks rotating with player yaw
    const cardinals: { label: string; wx: number; wz: number; isNorth?: boolean }[] = [
      { label: "N", wx: 0, wz: -1, isNorth: true },
      { label: "E", wx: 1, wz: 0 },
      { label: "S", wx: 0, wz: 1 },
      { label: "W", wx: -1, wz: 0 },
    ];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const c of cardinals) {
      const fwd = -c.wx * sinY - c.wz * cosY;
      const right = c.wx * cosY - c.wz * sinY;
      const tx = cx + right * (radius - 9);
      const ty = cy - fwd * (radius - 9);

      if (c.isNorth) {
        ctx.fillStyle = "rgba(232, 185, 35, 0.96)";
        ctx.font = '800 9px "Barlow Condensed", "Arial Narrow", ui-sans-serif, sans-serif';
      } else {
        ctx.fillStyle = "rgba(245, 247, 250, 0.55)";
        ctx.font = '700 8px "Barlow Condensed", "Arial Narrow", ui-sans-serif, sans-serif';
      }
      ctx.fillText(c.label, tx, ty);
    }

    // Player chevron centered pointing UP
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = "#f5f7fa";
    ctx.strokeStyle = "#0a0e12";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -5.8);
    ctx.lineTo(4.2, 4.2);
    ctx.lineTo(0, 1.8);
    ctx.lineTo(-4.2, 4.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }, [snapshot.playerX, snapshot.playerZ, snapshot.playerYaw, snapshot.radarBlips, snapshot.relayIndex, snapshot.relayStatus]);

  return (
    <div className="dm-radar-block">
      <div className="dm-radar-ring">
        <canvas
          ref={radarRef}
          className="dm-radar-canvas"
          style={{ width: RADAR_SIZE, height: RADAR_SIZE }}
        />
      </div>
      <div className="dm-radar-meta">
        <span>SWITCHYARD</span>
        <span>{Math.round(snapshot.fps)} FPS</span>
      </div>
    </div>
  );
}

function ScoreboardTable({ rows }: { rows: DmScoreboardRow[] }) {
  return (
    <div className="dm-table-wrap">
      <table className="dm-table">
        <thead>
          <tr>
            <th className="is-rank">#</th>
            <th>Player</th>
            <th>Weapon</th>
            <th className="is-num">PTS</th>
            <th className="is-num">K</th>
            <th className="is-num">D</th>
            <th className="is-num">HS</th>
            <th className="is-num">K/D</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr
              key={row.id}
              className={`${row.isPlayer ? "is-player" : ""} ${!row.alive ? "is-dead" : ""}`.trim()}
            >
              <td className="is-rank">{idx + 1}</td>
              <td>
                <div className="dm-player-cell">
                  <span className={`dm-alive-dot ${row.alive ? "is-alive" : ""}`.trim()} />
                  <span>{row.name}</span>
                  {row.isPlayer && <span className="dm-badge-you">YOU</span>}
                </div>
              </td>
              <td className="dm-cell-weapon">{WEAPONS[row.weapon]?.shortName ?? row.weapon}</td>
              <td className="is-num is-kills">{row.score}</td>
              <td className="is-num">{row.kills}</td>
              <td className="is-num">{row.deaths}</td>
              <td className="is-num">{row.headshots}</td>
              <td className="is-num">{formatKd(row.kills, row.deaths)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WeaponStatBars({ weaponId }: { weaponId: WeaponId }) {
  const stats = getWeaponBars(weaponId);
  return (
    <div className="dm-wstat-list">
      <div className="dm-wstat-row">
        <span className="dm-wstat-label">DMG</span>
        <div className="dm-wstat-track">
          <div className="dm-wstat-fill" style={{ width: `${stats.dmgPct}%` }} />
        </div>
        <span className="dm-wstat-val">{stats.dmgLabel}</span>
      </div>
      <div className="dm-wstat-row">
        <span className="dm-wstat-label">ROF</span>
        <div className="dm-wstat-track">
          <div className="dm-wstat-fill is-steel" style={{ width: `${stats.rofPct}%` }} />
        </div>
        <span className="dm-wstat-val">{stats.rofLabel}</span>
      </div>
      <div className="dm-wstat-row">
        <span className="dm-wstat-label">MAG</span>
        <div className="dm-wstat-track">
          <div className="dm-wstat-fill is-neutral" style={{ width: `${stats.magPct}%` }} />
        </div>
        <span className="dm-wstat-val">{stats.magLabel}</span>
      </div>
    </div>
  );
}

export function DmApp({ visible = true }: DmAppProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DmEngine | null>(null);

  const [snapshot, setSnapshot] = useState<DmHudSnapshot>(INITIAL_HUD);
  const [menuTab, setMenuTab] = useState<MenuTab>("play");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [crosshairColor, setCrosshairColor] = useState<CrosshairColorId>(readStoredCrosshairColor);
  const [crosshairDot, setCrosshairDot] = useState<boolean>(readStoredCrosshairDot);
  const [startingWeapon, setStartingWeapon] = useState<WeaponId>(readStoredStartingWeapon);
  const [savedSensitivity, setSavedSensitivity] = useState<number>(() =>
    readStoredNumber(STORAGE_KEYS.sensitivity, 1.0, 0.2, 2.5),
  );
  const [savedSfxVolume, setSavedSfxVolume] = useState<number>(() =>
    readStoredNumber(STORAGE_KEYS.sfxVolume, 0.7, 0, 1),
  );
  const [difficulty, setDifficulty] = useState<DmDifficulty>(readStoredDifficulty);

  // Mount the engine once. It publishes HUD telemetry at 20 Hz plus combat and UI events.
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new DmEngine(host, setSnapshot);
    engineRef.current = engine;
    engine.setSensitivity(readStoredNumber(STORAGE_KEYS.sensitivity, 1.0, 0.2, 2.5));
    engine.setSfxVolume(readStoredNumber(STORAGE_KEYS.sfxVolume, 0.7, 0, 1));
    engine.setDifficulty(readStoredDifficulty());
    engine.setVisible(visible);

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync portal tab visibility
  useEffect(() => {
    engineRef.current?.setVisible(visible);
  }, [visible]);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === rootRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const launchWithLoadout = useCallback(
    (engine: DmEngine, starter: WeaponId) => {
      engine.startMatch();
      engine.selectWeapon(starter);
    },
    [],
  );

  const handleStart = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    launchWithLoadout(engine, startingWeapon);
  }, [launchWithLoadout, startingWeapon]);

  const handlePlayNavClick = useCallback(() => {
    if (menuTab !== "play") {
      setMenuTab("play");
      return;
    }
    handleStart();
  }, [handleStart, menuTab]);

  const handleResume = useCallback(() => engineRef.current?.resumeMatch(), []);
  const handleRestart = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.restartMatch();
    engine.selectWeapon(startingWeapon);
  }, [startingWeapon]);

  const handleReturnToMenu = useCallback(() => {
    setMenuTab("play");
    engineRef.current?.returnToMenu();
  }, []);

  const handleSelectWeapon = useCallback((id: WeaponId) => {
    engineRef.current?.selectWeapon(id);
  }, []);

  const handleSelectStartingWeapon = useCallback((id: WeaponId) => {
    setStartingWeapon(id);
    writeStorage(STORAGE_KEYS.startingWeapon, id);
    engineRef.current?.selectWeapon(id);
  }, []);

  const handleCloseWeaponMenu = useCallback(() => {
    engineRef.current?.closeWeaponMenu();
  }, []);

  const handleSetMuted = useCallback((m: boolean) => engineRef.current?.setMuted(m), []);

  const handleSetSensitivity = useCallback((v: number) => {
    const clamped = Math.max(0.2, Math.min(2.5, v));
    setSavedSensitivity(clamped);
    writeStorage(STORAGE_KEYS.sensitivity, clamped.toFixed(2));
    engineRef.current?.setSensitivity(clamped);
  }, []);

  const handleSetSfxVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setSavedSfxVolume(clamped);
    writeStorage(STORAGE_KEYS.sfxVolume, clamped.toFixed(2));
    engineRef.current?.setSfxVolume(clamped);
  }, []);

  const handleSetCrosshairColor = useCallback((c: CrosshairColorId) => {
    setCrosshairColor(c);
    writeStorage(STORAGE_KEYS.crosshairColor, c);
  }, []);

  const handleToggleCrosshairDot = useCallback(() => {
    setCrosshairDot((prev) => {
      const next = !prev;
      writeStorage(STORAGE_KEYS.crosshairDot, next ? "1" : "0");
      return next;
    });
  }, []);

  const handleSetDifficulty = useCallback((d: DmDifficulty) => {
    setDifficulty(d);
    writeStorage(STORAGE_KEYS.difficulty, d);
    engineRef.current?.setDifficulty(d);
  }, []);

  const activeWeapon = WEAPONS[snapshot.weaponId] ?? WEAPONS.m4a4;
  const starterDef = WEAPONS[startingWeapon] ?? WEAPONS.m4a4;
  const crosshairHex =
    CROSSHAIR_COLORS.find((c) => c.id === crosshairColor)?.hex ?? "#4ade80";
  const effectiveDifficulty = snapshot.difficulty ?? difficulty;
  const killerDamage = snapshot.lastKillerDamageDealt ?? 0;
  const killerHits = snapshot.lastKillerHits ?? 0;
  const hpVal = Math.max(0, Math.ceil(snapshot.hp));
  const armorVal = Math.max(0, Math.ceil(snapshot.armor));
  const hpPct = snapshot.maxHp > 0 ? Math.max(0, Math.min(100, (snapshot.hp / snapshot.maxHp) * 100)) : 0;
  const armorPct = snapshot.maxArmor > 0 ? Math.max(0, Math.min(100, (snapshot.armor / snapshot.maxArmor) * 100)) : 0;
  const xhairGap = Math.round(4 + Math.min(36, snapshot.crosshairSpread * 260));
  const dmgDeg = (snapshot.damageDirAngle * 180) / Math.PI;
  const isLowHp = snapshot.hp <= 30;
  const isLowAmmo =
    !activeWeapon.isMelee && snapshot.mag <= Math.max(2, Math.ceil(activeWeapon.magSize * 0.25));
  const leaderScore = snapshot.leaderScore ?? 0;
  const relay = RELAYS[snapshot.relayIndex];
  const nextRelay = RELAYS[(snapshot.relayIndex + 1) % RELAYS.length];
  const relayStatus = {
    open: "Hold the ring",
    holding: "Scoring",
    enemy: "Enemy holding",
    contested: "Contested",
  }[snapshot.relayStatus];
  const playerBarPct = Math.min(100, (snapshot.playerScore / Math.max(1, snapshot.scoreLimit)) * 100);
  const leaderBarPct = Math.min(100, (leaderScore / Math.max(1, snapshot.scoreLimit)) * 100);
  const activeStreak = snapshot.streak ?? 0;

  return (
    <div ref={rootRef} className="dm-root">
      <div ref={canvasHostRef} className="dm-canvas-host" />

      {/* =====================================================================
          Active CS2 In-Game HUD
          ===================================================================== */}
      {snapshot.phase === "playing" && (
        <div className="dm-hud" aria-hidden="true">
          {/* Damage vignette & directional arc */}
          {snapshot.damageFlash > 0.01 && (
            <>
              <div
                className="dm-damage-vignette"
                style={{ opacity: Math.min(0.85, snapshot.damageFlash * 0.85) }}
              />
              <div className="dm-damage-arc-wrap">
                <div
                  className="dm-damage-arc"
                  style={{
                    opacity: Math.min(0.95, snapshot.damageFlash),
                    transform: `rotate(${dmgDeg}deg)`,
                  }}
                />
              </div>
            </>
          )}

          {/* AWP Mil-Dot Scope */}
          {snapshot.scoped && (
            <div className={`dm-scope${snapshot.crosshairSpread > 0.006 ? " is-unstable" : ""}`}>
              <div className="dm-scope-ring" />
              <div className="dm-scope-h" />
              <div className="dm-scope-v" />
              <div className="dm-scope-ticks-h">
                <span />
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
              <div className="dm-scope-ticks-v">
                <span />
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
              <div className="dm-scope-dot" />
            </div>
          )}

          {/* Classic CS Crosshair */}
          {!snapshot.scoped && (
            <div
              className="dm-crosshair"
              style={{ ["--dm-xhair-color" as string]: crosshairHex }}
            >
              <span className="dm-xhair-line dm-xhair-top" style={{ top: -(xhairGap + 7) }} />
              <span className="dm-xhair-line dm-xhair-bottom" style={{ top: xhairGap }} />
              <span className="dm-xhair-line dm-xhair-left" style={{ left: -(xhairGap + 7) }} />
              <span className="dm-xhair-line dm-xhair-right" style={{ left: xhairGap }} />
              {crosshairDot && <span className="dm-xhair-dot" />}
            </div>
          )}

          {/* Hitmarker X */}
          {snapshot.hitMarker > 0.02 && (
            <div
              className={`dm-hitmarker${snapshot.hitMarkerHeadshot ? " is-hs" : ""}${snapshot.hitMarkerKill ? " is-kill" : ""}`}
              style={{ opacity: Math.min(1, snapshot.hitMarker) }}
            >
              <span />
              <span />
              <span />
              <span />
              {snapshot.hitMarkerKill && <i />}
            </div>
          )}

          {/* Killstreak Banner */}
          {snapshot.streakBanner && (
            <div
              key={`${snapshot.streakBanner}-${activeStreak}`}
              className="dm-streak-banner"
            >
              {snapshot.streakBanner}
            </div>
          )}

          {/* Top Left — CS2 Circular Radar */}
          <div className="dm-hud-tl">
            <DmRadar snapshot={snapshot} />
          </div>

          {/* Top Center — CS2 Match Strip */}
          <div className="dm-hud-tc">
            <div className="dm-match-strip">
              <div className="dm-ms-side is-player">
                <div className="dm-ms-score">{snapshot.playerScore}</div>
                <div className="dm-ms-track">
                  <div className="dm-ms-fill is-gold" style={{ width: `${playerBarPct}%` }} />
                </div>
              </div>
              <div className="dm-ms-clock">
                <div className="dm-ms-time">{formatClock(snapshot.matchTimeRemaining)}</div>
                <div className="dm-ms-limit">FT {snapshot.scoreLimit}</div>
              </div>
              <div className="dm-ms-side is-leader">
                <div className="dm-ms-score">{leaderScore}</div>
                <div className="dm-ms-track">
                  <div className="dm-ms-fill is-steel" style={{ width: `${leaderBarPct}%` }} />
                </div>
              </div>
            </div>
            <div className="dm-relay-card" data-status={snapshot.relayStatus}>
              <div className="dm-relay-title">
                <strong>{relay.name}</strong>
                <span>{Math.ceil(snapshot.relayTime)}s</span>
              </div>
              <div className="dm-relay-detail">
                <span>{relayStatus}</span>
                <span>Next · {nextRelay.name}</span>
              </div>
              <div className="dm-relay-track">
                <div style={{ width: `${snapshot.relayProgress * 100}%` }} />
              </div>
            </div>
            {snapshot.leaderName && (
              <div className="dm-leader-line">
                <span>LEADER:</span>
                <strong>{snapshot.leaderName}</strong>
                <span className="dm-leader-pts">{leaderScore}</span>
              </div>
            )}
            {snapshot.pointerLocked && snapshot.spawnProtected && (
              <div className="dm-spawn-protection">SPAWN PROTECTED · FIRING ENDS IT</div>
            )}
            {!snapshot.pointerLocked && !snapshot.weaponMenuOpen && !snapshot.scoreboardOpen && (
              <div className="dm-unlock-strip">
                CLICK TO AIM · [B] BUY · [TAB] SCORES · [ESC] PAUSE
              </div>
            )}
          </div>

          {/* Top Right — CS2 Kill Feed */}
          <div className="dm-hud-tr">
            <div className="dm-killfeed">
              {snapshot.killFeed.slice(0, 5).map((entry) => {
                const cls = entry.killerIsPlayer
                  ? "is-player-kill"
                  : entry.victimIsPlayer
                    ? "is-player-death"
                    : "";
                return (
                  <div
                    key={entry.id}
                    className={`dm-kf-item ${cls}`.trim()}
                    style={{ opacity: Math.max(0.28, 1 - Math.max(0, entry.age - 3.5) / 2.5) }}
                  >
                    <span className={`dm-kf-killer ${entry.killerIsPlayer ? "is-me" : ""}`.trim()}>
                      {entry.killer}
                    </span>
                    <span className="dm-kf-weapon">
                      {WEAPONS[entry.weapon]?.shortName ?? entry.weapon}
                    </span>
                    {entry.headshot && <HeadshotIcon />}
                    <span className={`dm-kf-victim ${entry.victimIsPlayer ? "is-me" : ""}`.trim()}>
                      {entry.victim}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Center — CS2 Killstreak Pips + Health & Armor */}
          <div className="dm-hud-bc">
            <div className="dm-streak-pips">
              {Array.from({ length: STREAK_PIP_COUNT }, (_, idx) => {
                const lit = idx < activeStreak;
                const hot = activeStreak >= 4 && lit;
                return (
                  <div
                    key={idx}
                    className={`dm-streak-pip ${lit ? "is-lit" : ""} ${hot ? "is-hot" : ""}`.trim()}
                  >
                    <SkullIcon />
                  </div>
                );
              })}
            </div>
            <div className="dm-vitals-bar">
              <div className={`dm-vital-cell is-hp ${isLowHp ? "is-low" : ""}`.trim()}>
                <div className="dm-vital-readout">
                  <PlusIcon />
                  <span className="dm-vital-num">{hpVal}</span>
                </div>
                <div className="dm-vital-track">
                  <div
                    className={`dm-vital-fill is-hp ${isLowHp ? "is-low" : ""}`.trim()}
                    style={{ width: `${hpPct}%` }}
                  />
                </div>
              </div>
              <div className="dm-vital-divider" />
              <div className="dm-vital-cell is-armor">
                <div className="dm-vital-readout">
                  <ShieldIcon />
                  <span className="dm-vital-num">{armorVal}</span>
                </div>
                <div className="dm-vital-track">
                  <div className="dm-vital-fill is-armor" style={{ width: `${armorPct}%` }} />
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Right — CS2 Weapon Stack + Ammo */}
          <div className="dm-hud-br">
            <div className="dm-weapon-label">{activeWeapon.name}</div>
            {activeWeapon.isMelee ? (
              <div className="dm-ammo-readout">
                <span className="dm-ammo-mag">∞</span>
              </div>
            ) : (
              <div className="dm-ammo-readout">
                <span className={`dm-ammo-mag ${isLowAmmo ? "is-low" : ""}`.trim()}>
                  {snapshot.mag}
                </span>
                <span className="dm-ammo-sep">/</span>
                <span className="dm-ammo-reserve">{snapshot.reserve}</span>
              </div>
            )}
            <div className="dm-reload-track">
              {snapshot.reloading && (
                <div
                  className="dm-reload-fill"
                  style={{ width: `${Math.min(100, snapshot.reloadProgress * 100)}%` }}
                />
              )}
            </div>
            <div className="dm-weapon-footer">
              <span className="dm-kcap">B</span> BUY
              <span className="dm-wf-dot">·</span>
              <span className="dm-kcap">TAB</span> SCORES
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          Respawn Killer Card
          ===================================================================== */}
      {snapshot.phase === "respawning" && (
        <div className="dm-overlay is-respawn">
          <div className="dm-killer-card">
            <div className="dm-kc-accent" />
            <div className="dm-kc-body">
              <div className="dm-kc-kicker">Eliminated By</div>
              <div className="dm-kc-name">{snapshot.killedBy ?? "Enemy"}</div>
            </div>
            <div className="dm-kc-divider" />
            <div className="dm-kc-stats">
              <div className="dm-kc-stat-label">Damage Given</div>
              <div className="dm-kc-stat-val">
                {killerDamage > 0 ? (
                  <>
                    <strong>{Math.round(killerDamage)}</strong> in{" "}
                    <strong>
                      {killerHits} {killerHits === 1 ? "hit" : "hits"}
                    </strong>
                  </>
                ) : (
                  <span className="dm-kc-none">0 in 0 hits</span>
                )}
              </div>
            </div>
            <div className="dm-kc-divider" />
            <div className="dm-kc-timer">
              <div className="dm-kc-stat-label">{snapshot.pointerLocked ? "Respawning" : "Click to resume"}</div>
              <div className="dm-kc-countdown">{Math.max(0, snapshot.respawnTimer).toFixed(1)}s</div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB Live Scoreboard
          ===================================================================== */}
      {snapshot.phase === "playing" && snapshot.scoreboardOpen && !snapshot.weaponMenuOpen && (
        <div className="dm-overlay is-passthrough">
          <div className="dm-modal is-wide">
            <div className="dm-modal-head">
              <div>
                <div className="dm-kicker">SWITCHYARD · RELAY</div>
                <h2 className="dm-modal-title">Scoreboard</h2>
              </div>
              <div className="dm-sb-meta">
                <span>FIRST TO {snapshot.scoreLimit}</span>
                <strong>{formatClock(snapshot.matchTimeRemaining)}</strong>
              </div>
            </div>
            <ScoreboardTable rows={snapshot.scoreboard} />
          </div>
        </div>
      )}

      {/* =====================================================================
          B Weapon Buy / Loadout Overlay
          ===================================================================== */}
      {snapshot.phase === "playing" && snapshot.weaponMenuOpen && (
        <div className="dm-overlay">
          <div className="dm-modal is-buy">
            <div className="dm-modal-head">
              <div>
                <div className="dm-kicker">LOADOUT · FREE EQUIP</div>
                <h2 className="dm-modal-title">Select Weapon</h2>
              </div>
              <button type="button" className="dm-btn is-ghost" onClick={handleCloseWeaponMenu}>
                Close <span className="dm-kcap">B</span>
              </button>
            </div>
            <div className="dm-buy-columns">
              {WEAPON_GROUPS.map((group) => (
                <div key={group.id} className="dm-buy-col">
                  <div className="dm-buy-col-title">{group.title}</div>
                  <div className="dm-buy-list">
                    {group.items.map((wId) => {
                      const w = WEAPONS[wId];
                      const hotkey = DM_WEAPON_ORDER.indexOf(wId) + 1;
                      const isActive = snapshot.weaponId === wId;
                      return (
                        <button
                          key={wId}
                          type="button"
                          className={`dm-buy-card ${isActive ? "is-active" : ""}`.trim()}
                          onClick={() => handleSelectWeapon(wId)}
                        >
                          <div className="dm-buy-card-top">
                            <span className="dm-buy-key">{hotkey}</span>
                            <span className="dm-buy-name">{w.shortName}</span>
                            {isActive && <span className="dm-buy-tag">EQUIPPED</span>}
                          </div>
                          <div className="dm-buy-full">{w.name}</div>
                          <WeaponStatBars weaponId={wId} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          CS2 Main Menu
          ===================================================================== */}
      {snapshot.phase === "menu" && (
        <div className="dm-menu-shell">
          <div className="dm-menu-scrim" aria-hidden="true" />

          {/* Top-left CS2 Wordmark */}
          <div className="dm-menu-left">
            <header className="dm-wordmark">
              <div className="dm-logo-badge">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/constant-strike-2-official.png"
                  alt="Constant Strike 2 — Tactical Offensive"
                  className="dm-logo-img"
                />
              </div>
              <div className="dm-eyebrow">SWITCHYARD · RELAY</div>
              <div className="dm-brand-rule" />
            </header>

            <nav className="dm-nav" aria-label="Main Menu">
              <button
                type="button"
                className={`dm-nav-item ${menuTab === "play" ? "is-active" : ""}`.trim()}
                onClick={handlePlayNavClick}
              >
                Play
              </button>
              <button
                type="button"
                className={`dm-nav-item ${menuTab === "loadout" ? "is-active" : ""}`.trim()}
                onClick={() => setMenuTab((t) => (t === "loadout" ? "play" : "loadout"))}
              >
                Loadout
              </button>
              <button
                type="button"
                className={`dm-nav-item ${menuTab === "settings" ? "is-active" : ""}`.trim()}
                onClick={() => setMenuTab((t) => (t === "settings" ? "play" : "settings"))}
              >
                Settings
              </button>
              <button
                type="button"
                className={`dm-nav-item ${menuTab === "controls" ? "is-active" : ""}`.trim()}
                onClick={() => setMenuTab((t) => (t === "controls" ? "play" : "controls"))}
              >
                Controls
              </button>
            </nav>

            <div className="dm-menu-foot-meta">
              <span>STARTER: {starterDef.shortName}</span>
              <span className="dm-wf-dot">·</span>
              <span>BOTS: {effectiveDifficulty.toUpperCase()}</span>
            </div>
          </div>

          {/* Right-adjacent clean drawer when browsing Loadout / Settings / Controls */}
          {menuTab !== "play" && (
            <aside className="dm-menu-drawer">
              {menuTab === "loadout" && (
                <>
                  <div className="dm-drawer-head">
                    <div>
                      <div className="dm-kicker">Starting Loadout</div>
                      <h2 className="dm-drawer-title">Weapons</h2>
                    </div>
                    <span className="dm-drawer-note">Click to set spawn weapon</span>
                  </div>
                  <div className="dm-menu-weapon-grid">
                    {DM_WEAPON_ORDER.map((wId, idx) => {
                      const w = WEAPONS[wId];
                      const isSelected = startingWeapon === wId;
                      return (
                        <button
                          key={wId}
                          type="button"
                          className={`dm-buy-card ${isSelected ? "is-active" : ""}`.trim()}
                          onClick={() => handleSelectStartingWeapon(wId)}
                        >
                          <div className="dm-buy-card-top">
                            <span className="dm-buy-key">{idx + 1}</span>
                            <span className="dm-buy-name">{w.shortName}</span>
                            {isSelected && <span className="dm-buy-tag">ACTIVE</span>}
                          </div>
                          <div className="dm-buy-full">{w.name}</div>
                          <WeaponStatBars weaponId={wId} />
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {menuTab === "settings" && (
                <>
                  <div className="dm-drawer-head">
                    <div>
                      <div className="dm-kicker">Preferences</div>
                      <h2 className="dm-drawer-title">Settings</h2>
                    </div>
                    <button
                      type="button"
                      className="dm-btn is-ghost is-sm"
                      onClick={() => handleSetMuted(!snapshot.muted)}
                    >
                      {snapshot.muted ? "Unmute Audio" : "Mute Audio"}
                    </button>
                  </div>
                  <div className="dm-settings-stack">
                    <div className="dm-setting-block">
                      <div className="dm-setting-head">
                        <span>Bot Difficulty</span>
                      </div>
                      <div className="dm-diff-row" role="group" aria-label="Bot difficulty">
                        {DIFFICULTY_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={`dm-chip is-grow ${effectiveDifficulty === opt.id ? "is-active" : ""}`.trim()}
                            onClick={() => handleSetDifficulty(opt.id)}
                            aria-pressed={effectiveDifficulty === opt.id}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <CrosshairControls
                      color={crosshairColor}
                      showDot={crosshairDot}
                      onColorChange={handleSetCrosshairColor}
                      onToggleDot={handleToggleCrosshairDot}
                    />

                    <label className="dm-slider-block">
                      <div className="dm-setting-head">
                        <span>Mouse Sensitivity</span>
                        <span className="dm-slider-val">{savedSensitivity.toFixed(2)}</span>
                      </div>
                      <input
                        className="dm-slider"
                        type="range"
                        min="0.2"
                        max="2.5"
                        step="0.05"
                        value={savedSensitivity}
                        onChange={(e) => handleSetSensitivity(parseFloat(e.target.value))}
                      />
                    </label>

                    <label className="dm-slider-block">
                      <div className="dm-setting-head">
                        <span>SFX Volume</span>
                        <span className="dm-slider-val">{Math.round(savedSfxVolume * 100)}%</span>
                      </div>
                      <input
                        className="dm-slider"
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={savedSfxVolume}
                        onChange={(e) => handleSetSfxVolume(parseFloat(e.target.value))}
                      />
                    </label>
                  </div>
                </>
              )}

              {menuTab === "controls" && (
                <>
                  <div className="dm-drawer-head">
                    <div>
                      <div className="dm-kicker">Input Map</div>
                      <h2 className="dm-drawer-title">Controls</h2>
                    </div>
                  </div>
                  <div className="dm-keybind-list">
                    {KEYBINDS.map((b) => (
                      <div key={b.key} className="dm-keybind-row">
                        <span className="dm-keybind-action">{b.action}</span>
                        <span className="dm-kcap is-wide">{b.key}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </aside>
          )}

          <div className="dm-launch-bar">
            <p className="dm-relay-rules">
              Score 1 per elimination or every 1.6s alone in the active ring. First to {snapshot.scoreLimit}.
            </p>
            <button type="button" className="dm-launch-btn" onClick={handleStart}>
              PLAY
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          Pause Menu
          ===================================================================== */}
      {snapshot.phase === "paused" && (
        <div className="dm-overlay">
          <div className="dm-modal is-pause">
            <div className="dm-modal-head">
              <div>
                <div className="dm-kicker">MATCH PAUSED · SWITCHYARD</div>
                <h2 className="dm-modal-title">Constant-Strike</h2>
              </div>
              <div className="dm-sb-meta">
                <span>SCORE</span>
                <strong>
                  {snapshot.playerScore} / {snapshot.scoreLimit}
                </strong>
              </div>
            </div>

            <div className="dm-settings-stack">
              <CrosshairControls
                color={crosshairColor}
                showDot={crosshairDot}
                onColorChange={handleSetCrosshairColor}
                onToggleDot={handleToggleCrosshairDot}
              />

              <label className="dm-slider-block">
                <div className="dm-setting-head">
                  <span>Mouse Sensitivity</span>
                  <span className="dm-slider-val">{savedSensitivity.toFixed(2)}</span>
                </div>
                <input
                  className="dm-slider"
                  type="range"
                  min="0.2"
                  max="2.5"
                  step="0.05"
                  value={savedSensitivity}
                  onChange={(e) => handleSetSensitivity(parseFloat(e.target.value))}
                />
              </label>

              <label className="dm-slider-block">
                <div className="dm-setting-head">
                  <span>SFX Volume</span>
                  <span className="dm-slider-val">{Math.round(savedSfxVolume * 100)}%</span>
                </div>
                <input
                  className="dm-slider"
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={savedSfxVolume}
                  onChange={(e) => handleSetSfxVolume(parseFloat(e.target.value))}
                />
              </label>
            </div>

            <div className="dm-action-row">
              <button type="button" className="dm-btn is-gold is-grow" onClick={handleResume}>
                Resume
              </button>
              <button
                type="button"
                className="dm-btn is-ghost"
                onClick={() => handleSetMuted(!snapshot.muted)}
              >
                {snapshot.muted ? "Unmute" : "Mute"}
              </button>
            </div>
            <div className="dm-action-row is-tight">
              <button type="button" className="dm-btn is-ghost is-grow" onClick={handleRestart}>
                Restart Match
              </button>
              <button type="button" className="dm-btn is-ghost is-grow" onClick={handleReturnToMenu}>
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          Match End Screen
          ===================================================================== */}
      {snapshot.phase === "ended" && (
        <div className="dm-overlay">
          <div className="dm-modal is-wide">
            <div className="dm-winner-strip">
              <span className="dm-winner-tag">WINNER</span>
              <span className="dm-winner-name">{snapshot.winnerName ?? "—"}</span>
            </div>
            <div className="dm-modal-head">
              <div>
                <div className="dm-kicker">SWITCHYARD · RELAY</div>
                <h2 className="dm-modal-title">Match Complete</h2>
              </div>
              <div className="dm-end-summary">
                <span><strong>{snapshot.playerScore}</strong> PTS</span>
                <span>
                  <strong>{snapshot.playerKills}</strong> K
                </span>
                <span>
                  <strong>{snapshot.playerDeaths}</strong> D
                </span>
                <span>
                  <strong>{snapshot.playerHeadshots}</strong> HS
                </span>
                <span className="is-rank">
                  RANK <strong>#{snapshot.playerRank}</strong>
                </span>
              </div>
            </div>
            <ScoreboardTable rows={snapshot.scoreboard} />
            <div className="dm-action-row">
              <button type="button" className="dm-btn is-gold is-grow" onClick={handleRestart}>
                Play Again
              </button>
              <button type="button" className="dm-btn is-ghost is-grow" onClick={handleReturnToMenu}>
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Toggle */}
      <button
        type="button"
        className="dm-fs-btn"
        onClick={toggleFullscreen}
        title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
        aria-label={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
      >
        {isFullscreen ? (
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
          </svg>
        ) : (
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
          </svg>
        )}
      </button>
    </div>
  );
}

export default DmApp;
