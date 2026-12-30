"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WeaponId } from "@/app/cs2/engine/types";
import { WEAPONS } from "@/app/cs2/engine/weapons";
import { DmEngine } from "./engine/dm-game";
import {
  DM_WEAPON_ORDER,
  type DmDifficulty,
  type DmHudSnapshot,
  type DmKillFeedEntry,
  type DmRadarBlip,
  type DmScoreboardRow,
} from "./engine/types";
import {
  MATCH_DURATION,
  RELAYS,
  RELAY_DURATION,
  RELAY_RADIUS,
  SCORE_LIMIT,
  SWITCHYARD,
} from "./engine/switchyard";
import "./dm.css";

interface DmAppProps {
  visible?: boolean;
}

const RADAR_SIZE = 148;
const RADAR_RANGE = 34;
const STREAK_PIP_COUNT = 5;

type MenuTab = "play" | "loadout" | "settings" | "controls";
type CrosshairColorId = "green" | "cyan" | "gold" | "white";

const CROSSHAIR_COLORS: { id: CrosshairColorId; label: string; hex: string }[] = [
  { id: "green", label: "Green", hex: "#22ff55" },
  { id: "cyan", label: "Cyan", hex: "#4cd7f6" },
  { id: "gold", label: "Gold", hex: "#e5a93c" },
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

const QUICK_SLOTS: { key: string; label: string; weapons: WeaponId[] }[] = [
  { key: "1", label: "PRI", weapons: ["m4a4", "ak47", "awp", "p90", "nova"] },
  { key: "2", label: "SEC", weapons: ["deagle", "usp"] },
  { key: "3", label: "KNIFE", weapons: ["knife"] },
];

const KEYBINDS: { key: string; action: string }[] = [
  { key: "WASD", action: "Move / Strafe" },
  { key: "SHIFT", action: "Toggle sprint" },
  { key: "X", action: "Toggle tactical sprint" },
  { key: "E / C", action: "Dash / Slide" },
  { key: "CTRL", action: "Crouch" },
  { key: "SPACE", action: "Jump" },
  { key: "LMB", action: "Fire / Slash" },
  { key: "RMB", action: "Hold to aim / Toggle AWP scope" },
  { key: "R", action: "Reload" },
  { key: "1–8", action: "Select Weapon" },
  { key: "B", action: "Buy Menu" },
  { key: "TAB", action: "Scoreboard" },
  { key: "ESC", action: "Pause Menu" },
];

const LAUNCH_CONTROLS: { key: string; label: string }[] = [
  { key: "WASD", label: "Move" },
  { key: "SHIFT", label: "Sprint" },
  { key: "X", label: "Tac sprint" },
  { key: "E", label: "Dash" },
  { key: "SPACE", label: "Jump" },
  { key: "CTRL", label: "Crouch" },
  { key: "LMB", label: "Fire" },
  { key: "RMB", label: "Aim" },
  { key: "R", label: "Reload" },
  { key: "B", label: "Buy" },
  { key: "TAB", label: "Scores" },
];

const STORAGE_KEYS = {
  crosshairColor: "dm_crosshair_color",
  crosshairDot: "dm_crosshair_dot",
  sensitivity: "dm_sensitivity",
  sfxVolume: "dm_sfx_volume",
  fov: "dm_fov",
  difficulty: "dm_difficulty",
  startingWeapon: "dm_starting_weapon",
} as const;

function readStoredCrosshairColor(): CrosshairColorId {
  if (typeof window === "undefined") return "green";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.crosshairColor);
    if (raw === "green" || raw === "cyan" || raw === "gold" || raw === "white") {
      return raw;
    }
    if (raw === "amber") return "gold";
  } catch {
    // Ignore storage errors
  }
  return "green";
}

function readStoredCrosshairDot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.crosshairDot);
    if (raw === "0" || raw === "false") return false;
    if (raw === "1" || raw === "true") return true;
  } catch {
    // Ignore storage errors
  }
  return false;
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
  sprintMode: null,
  weaponId: "m4a4",
  mag: WEAPONS.m4a4.magSize,
  reserve: WEAPONS.m4a4.reserveMax,
  reloading: false,
  reloadProgress: 0,
  scoped: false,
  aimingDownSights: false,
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

// Pre-rendered CS2 circular slate radar backdrop (cached once at DPR 1).
let cachedRadarBackdrop: HTMLCanvasElement | null = null;
function getRadarBackdrop(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (cachedRadarBackdrop) return cachedRadarBackdrop;

  const off = document.createElement("canvas");
  off.width = RADAR_SIZE;
  off.height = RADAR_SIZE;
  const ctx = off.getContext("2d");
  if (!ctx) return null;

  const cx = RADAR_SIZE / 2;
  const cy = RADAR_SIZE / 2;
  const radius = RADAR_SIZE / 2 - 1;

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  // Dark cool-slate CS2 tactical backdrop
  ctx.fillStyle = "rgba(15, 20, 26, 0.9)";
  ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);

  // Subtle concentric range rings
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.68, 0, Math.PI * 2);
  ctx.stroke();

  // Axis ticks
  ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, RADAR_SIZE);
  ctx.moveTo(0, cy);
  ctx.lineTo(RADAR_SIZE, cy);
  ctx.stroke();

  // Crisp white directional FOV cone
  ctx.fillStyle = "rgba(245, 247, 250, 0.11)";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, radius * 0.95, -Math.PI * 0.72, -Math.PI * 0.28);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(245, 247, 250, 0.22)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(-Math.PI * 0.72) * radius, cy + Math.sin(-Math.PI * 0.72) * radius);
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(-Math.PI * 0.28) * radius, cy + Math.sin(-Math.PI * 0.28) * radius);
  ctx.stroke();

  cachedRadarBackdrop = off;
  return off;
}

const ShieldIcon = memo(function ShieldIcon() {
  return (
    <svg className="dm-vital-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.2L2.5 3.3v4.4c0 3.3 2.3 6 5.5 7.1 3.2-1.1 5.5-3.8 5.5-7.1V3.3L8 1.2zm0 1.7l3.9 1.5v3.3c0 2.4-1.6 4.5-3.9 5.4V2.9z" />
    </svg>
  );
});

const PlusIcon = memo(function PlusIcon() {
  return (
    <svg className="dm-vital-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M6.4 2h3.2v4.4H14v3.2H9.6V14H6.4V9.6H2V6.4h4.4V2z" />
    </svg>
  );
});

const SkullIcon = memo(function SkullIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.5C4.7 1.5 2.5 3.8 2.5 6.8c0 1.8.8 3.2 2.1 4.1V13h2v-1.2h2.8V13h2v-2.1c1.3-.9 2.1-2.3 2.1-4.1 0-3-2.2-5.3-5.5-5.3zM5.8 8.3a1.2 1.2 0 110-2.4 1.2 1.2 0 010 2.4zm4.4 0a1.2 1.2 0 110-2.4 1.2 1.2 0 010 2.4z" />
    </svg>
  );
});

const HeadshotIcon = memo(function HeadshotIcon() {
  return (
    <span className="dm-kf-hs" title="Headshot">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <circle cx="8" cy="8" r="4.8" />
        <line x1="8" y1="1" x2="8" y2="4.2" />
        <line x1="8" y1="11.8" x2="8" y2="15" />
        <line x1="1" y1="8" x2="4.2" y2="8" />
        <line x1="11.8" y1="8" x2="15" y2="8" />
      </svg>
    </span>
  );
});

const CrosshairControls = memo(function CrosshairControls({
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
  const activeHex = CROSSHAIR_COLORS.find((c) => c.id === color)?.hex ?? "#22ff55";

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
});

const DmRadar = memo(function DmRadar({
  playerX,
  playerZ,
  playerYaw,
  radarBlips,
  relayIndex,
  relayStatus,
  fps,
  showRelay,
}: {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  radarBlips: DmRadarBlip[];
  relayIndex: number;
  relayStatus: DmHudSnapshot["relayStatus"];
  fps: number;
  showRelay: boolean;
}) {
  const radarRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = radarRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (canvas.width !== RADAR_SIZE || canvas.height !== RADAR_SIZE) {
      canvas.width = RADAR_SIZE;
      canvas.height = RADAR_SIZE;
    }

    const cx = RADAR_SIZE / 2;
    const cy = RADAR_SIZE / 2;
    const radius = RADAR_SIZE / 2 - 1;
    const scale = (radius - 10) / RADAR_RANGE;

    ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    const backdrop = getRadarBackdrop();
    if (backdrop) {
      ctx.drawImage(backdrop, 0, 0);
    } else {
      ctx.fillStyle = "rgba(15, 20, 26, 0.9)";
      ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);
    }

    const cosY = Math.cos(playerYaw);
    const sinY = Math.sin(playerYaw);

    const px = (x: number, z: number) => cx + ((x - playerX) * cosY - (z - playerZ) * sinY) * scale;
    const py = (x: number, z: number) => cy + ((x - playerX) * sinY + (z - playerZ) * cosY) * scale;

    // Crisp CS2 wall/cover geometry
    for (let i = 0; i < SWITCHYARD.blocks.length; i++) {
      const { id, aabb: a, surface } = SWITCHYARD.blocks[i];
      if (id === "yard") continue;
      ctx.fillStyle =
        surface === "grating" ? "rgba(120, 152, 184, 0.36)" : "rgba(148, 163, 184, 0.25)";
      ctx.beginPath();
      ctx.moveTo(px(a.minX, a.minZ), py(a.minX, a.minZ));
      ctx.lineTo(px(a.minX, a.maxZ), py(a.minX, a.maxZ));
      ctx.lineTo(px(a.maxX, a.maxZ), py(a.maxX, a.maxZ));
      ctx.lineTo(px(a.maxX, a.minZ), py(a.maxX, a.minZ));
      ctx.closePath();
      ctx.fill();
    }

    // Active relay marker (only in bots Relay DM mode)
    if (showRelay) {
      const relay = RELAYS[relayIndex];
      const rx = px(relay.x, relay.z);
      const ry = py(relay.x, relay.z);
      const relayDist = Math.hypot(rx - cx, ry - cy);
      const relayClamp = Math.min(1, (radius - 17) / Math.max(1, relayDist));
      const markX = cx + (rx - cx) * relayClamp;
      const markY = cy + (ry - cy) * relayClamp;
      const relayColor =
        relayStatus === "contested" || relayStatus === "enemy"
          ? "#e5a93c"
          : relayStatus === "holding"
            ? "#5e98d9"
            : "#dbeafe";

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
    }

    // Enemy dots (CS2 red dots with crisp dark border + firing ring)
    for (let i = 0; i < radarBlips.length; i++) {
      const blip = radarBlips[i];
      const dx = blip.x - playerX;
      const dz = blip.z - playerZ;
      const fwd = -dx * sinY - dz * cosY;
      const right = dx * cosY - dz * sinY;
      const dist = Math.hypot(right, fwd);
      const clamped = Math.min(dist, RADAR_RANGE);
      const factor = dist > 0.001 ? (clamped / dist) * scale : 0;
      const bx = cx + right * factor;
      const by = cy - fwd * factor;

      if (blip.firing) {
        ctx.strokeStyle = "rgba(224, 72, 60, 0.85)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(bx, by, 6.2, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = "#e0483c";
      ctx.beginPath();
      ctx.arc(bx, by, blip.isBrute ? 3.8 : 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(0, 0, 0, 0.8)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // World cardinal ticks rotating with player yaw
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cardDist = radius - 9;
    const dirs = [
      { l: "N", x: 0, z: -1, hot: true },
      { l: "E", x: 1, z: 0, hot: false },
      { l: "S", x: 0, z: 1, hot: false },
      { l: "W", x: -1, z: 0, hot: false },
    ];
    for (let i = 0; i < 4; i++) {
      const c = dirs[i];
      const fwd = -c.x * sinY - c.z * cosY;
      const right = c.x * cosY - c.z * sinY;
      ctx.fillStyle = c.hot ? "#e5a93c" : "rgba(245, 247, 250, 0.48)";
      ctx.font = c.hot
        ? '800 9px "Barlow Condensed", "Arial Narrow", ui-sans-serif, sans-serif'
        : '700 8px "Barlow Condensed", "Arial Narrow", ui-sans-serif, sans-serif';
      ctx.fillText(c.l, cx + right * cardDist, cy - fwd * cardDist);
    }

    // Player chevron (CT steel-blue border + crisp white fill)
    ctx.fillStyle = "#f5f7fa";
    ctx.strokeStyle = "#5e98d9";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5.6);
    ctx.lineTo(cx + 4.2, cy + 4.2);
    ctx.lineTo(cx, cy + 1.9);
    ctx.lineTo(cx - 4.2, cy + 4.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }, [playerX, playerZ, playerYaw, radarBlips, relayIndex, relayStatus, showRelay]);

  return (
    <div className="dm-radar-block">
      <div className="dm-radar-ring">
        <canvas ref={radarRef} className="dm-radar-canvas" />
      </div>
      <div className="dm-radar-meta">
        <span>SWITCHYARD</span>
        <span>{Math.round(fps)} FPS</span>
      </div>
    </div>
  );
});

const KillFeedList = memo(function KillFeedList({ entries }: { entries: DmKillFeedEntry[] }) {
  return (
    <div className="dm-killfeed">
      {entries.slice(0, 5).map((entry) => {
        const cls = entry.killerIsPlayer
          ? "is-local-kill"
          : entry.victimIsPlayer
            ? "is-local-death"
            : "";
        return (
          <div
            key={entry.id}
            className={`dm-kf-item ${cls}`.trim()}
            style={{ opacity: Math.max(0.32, 1 - Math.max(0, entry.age - 3.5) / 2.5) }}
          >
            <span className={`dm-kf-killer ${entry.killerIsPlayer ? "is-ct" : "is-t"}`.trim()}>
              {entry.killer}
            </span>
            <span className="dm-kf-weapon">
              {WEAPONS[entry.weapon]?.shortName ?? entry.weapon}
            </span>
            {entry.headshot && <HeadshotIcon />}
            <span className={`dm-kf-victim ${entry.victimIsPlayer ? "is-ct" : "is-t"}`.trim()}>
              {entry.victim}
            </span>
          </div>
        );
      })}
    </div>
  );
});

const ScoreboardTable = memo(function ScoreboardTable({ rows }: { rows: DmScoreboardRow[] }) {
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
                  <span
                    className={`dm-alive-dot ${row.alive ? "is-alive" : ""} ${row.isPlayer ? "is-ct" : ""}`.trim()}
                  />
                  <span>{row.name}</span>
                  {row.isPlayer && <span className="dm-badge-you">YOU</span>}
                </div>
              </td>
              <td className="dm-cell-weapon">{WEAPONS[row.weapon]?.shortName ?? row.weapon}</td>
              <td className="is-num is-pts">{row.score}</td>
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
});

const WeaponStatBars = memo(function WeaponStatBars({ weaponId }: { weaponId: WeaponId }) {
  const stats = useMemo(() => getWeaponBars(weaponId), [weaponId]);
  return (
    <div className="dm-wstat-list">
      <div className="dm-wstat-row">
        <span className="dm-wstat-label">DMG</span>
        <div className="dm-wstat-track">
          <div className="dm-wstat-fill is-gold" style={{ width: `${stats.dmgPct}%` }} />
        </div>
        <span className="dm-wstat-val">{stats.dmgLabel}</span>
      </div>
      <div className="dm-wstat-row">
        <span className="dm-wstat-label">ROF</span>
        <div className="dm-wstat-track">
          <div className="dm-wstat-fill is-ct" style={{ width: `${stats.rofPct}%` }} />
        </div>
        <span className="dm-wstat-val">{stats.rofLabel}</span>
      </div>
      <div className="dm-wstat-row">
        <span className="dm-wstat-label">MAG</span>
        <div className="dm-wstat-track">
          <div className="dm-wstat-fill is-light" style={{ width: `${stats.magPct}%` }} />
        </div>
        <span className="dm-wstat-val">{stats.magLabel}</span>
      </div>
    </div>
  );
});

const PFP_COLORS = [
  "#3b82f6",
  "#eab308",
  "#ef4444",
  "#10b981",
  "#a855f7",
  "#f97316",
  "#06b6d4",
  "#ec4899",
];

function getPfpBg(row: DmScoreboardRow): string {
  if (row.isPlayer) return "linear-gradient(145deg, #2563eb 0%, #1d4ed8 100%)";
  const base = PFP_COLORS[(row.colorIndex ?? 0) % PFP_COLORS.length];
  return `linear-gradient(145deg, ${base} 0%, #111827 120%)`;
}

export function DmApp({ visible = true }: DmAppProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DmEngine | null>(null);

  const [snapshot, setSnapshot] = useState<DmHudSnapshot>(INITIAL_HUD);
  const [selfAvatarUrl, setSelfAvatarUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        if (!active || !raw || typeof raw !== "object") return;
        const data = raw as { authenticated?: boolean; user?: { avatarUrl?: string | null } };
        if (data.authenticated && data.user?.avatarUrl) {
          setSelfAvatarUrl(data.user.avatarUrl);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [menuTab, setMenuTab] = useState<MenuTab>("play");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [crosshairColor, setCrosshairColor] = useState<CrosshairColorId>(readStoredCrosshairColor);
  const [crosshairDot, setCrosshairDot] = useState<boolean>(readStoredCrosshairDot);
  const [startingWeapon, setStartingWeapon] = useState<WeaponId>(readStoredStartingWeapon);
  const [savedSensitivity, setSavedSensitivity] = useState<number>(() =>
    readStoredNumber(STORAGE_KEYS.sensitivity, 1.0, 0.2, 2.5),
  );
  const [savedFov, setSavedFov] = useState<number>(() =>
    readStoredNumber(STORAGE_KEYS.fov, 76, 60, 105),
  );
  const [savedSfxVolume, setSavedSfxVolume] = useState<number>(() =>
    readStoredNumber(STORAGE_KEYS.sfxVolume, 0.7, 0, 1),
  );
  const [difficulty, setDifficulty] = useState<DmDifficulty>(readStoredDifficulty);
  const [lobbyStatus, setLobbyStatus] = useState<{ playerCount: number; maxPlayers: number }>({
    playerCount: 0,
    maxPlayers: 12,
  });

  // Poll public deathmatch lobby status while on the menu.
  useEffect(() => {
    if (!visible || snapshot.phase !== "menu") return;
    let active = true;
    let controller: AbortController | null = null;

    const fetchStatus = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const res = await fetch("/api/dm/lobby/status", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          playerCount?: unknown;
          maxPlayers?: unknown;
        };
        if (!active) return;
        if (typeof data.playerCount === "number" && typeof data.maxPlayers === "number") {
          setLobbyStatus({
            playerCount: Math.max(0, data.playerCount),
            maxPlayers: Math.max(1, data.maxPlayers),
          });
        }
      } catch {
        // Ignore transient poll errors / aborts
      }
    };

    void fetchStatus();
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, 5000);

    return () => {
      active = false;
      window.clearInterval(timer);
      controller?.abort();
    };
  }, [visible, snapshot.phase]);

  // Mount the engine once.
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new DmEngine(host, setSnapshot);
    engineRef.current = engine;
    engine.setSensitivity(readStoredNumber(STORAGE_KEYS.sensitivity, 1.0, 0.2, 2.5));
    engine.setSfxVolume(readStoredNumber(STORAGE_KEYS.sfxVolume, 0.7, 0, 1));
    engine.setDifficulty(readStoredDifficulty());
    engine.setFov(readStoredNumber(STORAGE_KEYS.fov, 76, 60, 105));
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

  const handlePlayPublic = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    void engine.playPublicLobby(startingWeapon);
  }, [startingWeapon]);

  const handlePlayBots = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.playWithBots();
    engine.selectWeapon(startingWeapon);
  }, [startingWeapon]);

  const handlePlayNavClick = useCallback(() => {
    if (menuTab !== "play") {
      setMenuTab("play");
      return;
    }
    handlePlayPublic();
  }, [handlePlayPublic, menuTab]);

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

  const handleSetFov = useCallback((v: number) => {
    const clamped = Math.round(Math.max(60, Math.min(105, v)));
    setSavedFov(clamped);
    writeStorage(STORAGE_KEYS.fov, String(clamped));
    engineRef.current?.setFov(clamped);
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
  const crosshairHex = CROSSHAIR_COLORS.find((c) => c.id === crosshairColor)?.hex ?? "#22ff55";
  const effectiveDifficulty = snapshot.difficulty ?? difficulty;
  const killerDamage = snapshot.lastKillerDamageDealt ?? 0;
  const killerHits = snapshot.lastKillerHits ?? 0;
  const hpVal = Math.max(0, Math.ceil(snapshot.hp));
  const armorVal = Math.max(0, Math.ceil(snapshot.armor));
  const hpPct =
    snapshot.maxHp > 0 ? Math.max(0, Math.min(100, (snapshot.hp / snapshot.maxHp) * 100)) : 0;
  const armorPct =
    snapshot.maxArmor > 0
      ? Math.max(0, Math.min(100, (snapshot.armor / snapshot.maxArmor) * 100))
      : 0;
  const dashFillPct = Math.max(0, Math.min(100, (snapshot.dashReady ?? snapshot.stamina) * 100));
  const dashReady = (snapshot.dashReady ?? snapshot.stamina) >= 0.99;
  const isDashing = Boolean(snapshot.dashing);

  const xhairGap = Math.round(4 + Math.min(34, snapshot.crosshairSpread * 250));
  const dmgDeg = (snapshot.damageDirAngle * 180) / Math.PI;
  const isLowHp = snapshot.hp <= 30;
  const isLowAmmo =
    !activeWeapon.isMelee && snapshot.mag <= Math.max(2, Math.ceil(activeWeapon.magSize * 0.25));
  const relay = RELAYS[snapshot.relayIndex];
  const nextRelay = RELAYS[(snapshot.relayIndex + 1) % RELAYS.length];
  const relayStatusLabel = {
    open: "OPEN",
    holding: "HOLDING",
    enemy: "ENEMY",
    contested: "CONTESTED",
  }[snapshot.relayStatus];
  const isPublicDm = snapshot.mode === "public-dm";
  const lobbyPlayerCount = snapshot.lobbyPlayerCount ?? lobbyStatus.playerCount;
  const lobbyMaxPlayers = snapshot.lobbyMaxPlayers ?? lobbyStatus.maxPlayers;
  const activeStreak = snapshot.streak ?? 0;

  return (
    <div ref={rootRef} className="dm-root">
      <div ref={canvasHostRef} className="dm-canvas-host" />

      {/* =====================================================================
          CS2 In-Game HUD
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

          {/* Classic CS2 Crosshair */}
          {!snapshot.scoped && !snapshot.aimingDownSights && (
            <div
              className="dm-crosshair"
              style={{ ["--dm-xhair-color" as string]: crosshairHex }}
            >
              <span className="dm-xhair-line dm-xhair-top" style={{ top: -(xhairGap + 6) }} />
              <span className="dm-xhair-line dm-xhair-bottom" style={{ top: xhairGap }} />
              <span className="dm-xhair-line dm-xhair-left" style={{ left: -(xhairGap + 6) }} />
              <span className="dm-xhair-line dm-xhair-right" style={{ left: xhairGap }} />
              {crosshairDot && <span className="dm-xhair-dot" />}
            </div>
          )}

          {/* Hitmarker X (white hit · gold HS · red kill) */}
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

          {/* Elimination / Streak Toast */}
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
            <DmRadar
              playerX={snapshot.playerX}
              playerZ={snapshot.playerZ}
              playerYaw={snapshot.playerYaw}
              radarBlips={snapshot.radarBlips}
              relayIndex={snapshot.relayIndex}
              relayStatus={snapshot.relayStatus}
              fps={snapshot.fps}
              showRelay={!isPublicDm}
            />
          </div>

          {/* Top Center — CS2 Deathmatch Timer + Player PFP & Score Strip */}
          <div className="dm-hud-tc">
            <div className="dm-cs2-top-hud">
              <div className="dm-cs2-clock">
                {isPublicDm ? (
                  <>
                    <span className="dm-live-dot" />
                    <span className="dm-cs2-clock-val">{lobbyPlayerCount}/{lobbyMaxPlayers}</span>
                    <span className="dm-cs2-clock-sub">FFA DM</span>
                  </>
                ) : (
                  <>
                    <span className="dm-cs2-clock-val">{formatClock(snapshot.matchTimeRemaining)}</span>
                    <span className="dm-cs2-clock-sub">FT {snapshot.scoreLimit}</span>
                  </>
                )}
              </div>

              <div className="dm-cs2-ffa-strip" aria-label="Player scores">
                {snapshot.scoreboard.slice(0, 12).map((row, idx) => {
                  const isLeader = idx === 0 && row.score > 0;
                  const initials = (row.isPlayer ? "YOU" : row.name)
                    .replace(/[^a-zA-Z0-9]/g, "")
                    .slice(0, 2)
                    .toUpperCase() || "P";
                  const avatarSrc = row.avatarUrl ?? (row.isPlayer ? (snapshot.playerAvatarUrl ?? selfAvatarUrl) : null);
                  return (
                    <div
                      key={row.id}
                      className={`dm-cs2-pfp-tile${row.isPlayer ? " is-self" : ""}${isLeader ? " is-leader" : ""}${!row.alive ? " is-dead" : ""}`}
                      title={`${row.isPlayer ? "YOU" : row.name} — ${row.score} pts (${row.kills}K / ${row.deaths}D)`}
                    >
                      <div className="dm-cs2-pfp-box" style={{ background: getPfpBg(row) }}>
                        {avatarSrc ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img src={avatarSrc} alt="" className="dm-cs2-pfp-img" />
                        ) : (
                          <span className="dm-cs2-pfp-initials">{initials}</span>
                        )}
                        {isLeader && <span className="dm-cs2-pfp-crown" aria-hidden="true">★</span>}
                        {!row.alive && <span className="dm-cs2-pfp-dead" aria-hidden="true">✕</span>}
                      </div>
                      <div className="dm-cs2-pfp-score">{row.score}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {!isPublicDm && (
              <div className="dm-relay-card" data-status={snapshot.relayStatus}>
                <div className="dm-relay-title">
                  <span className="dm-relay-badge">{relayStatusLabel}</span>
                  <strong>{snapshot.activeRelayName ?? relay.name}</strong>
                  <span className="dm-relay-clock">{Math.ceil(snapshot.relayTime)}s</span>
                </div>
                <div className="dm-relay-track">
                  <div style={{ width: `${snapshot.relayProgress * 100}%` }} />
                </div>
                <div className="dm-relay-next">NEXT · {nextRelay.name}</div>
              </div>
            )}
            {isPublicDm && snapshot.lobbyError && (
              <div className="dm-lobby-err">{snapshot.lobbyError}</div>
            )}

            {snapshot.pointerLocked && snapshot.spawnProtected && (
              <div className="dm-spawn-protection">SPAWN PROTECTED</div>
            )}
            {!snapshot.pointerLocked && !snapshot.weaponMenuOpen && !snapshot.scoreboardOpen && (
              <div className="dm-unlock-strip">
                CLICK TO AIM · [B] BUY · [TAB] SCORES · [ESC] PAUSE
              </div>
            )}
          </div>

          {/* Top Right — CS2 Killfeed */}
          <div className="dm-hud-tr">
            <KillFeedList entries={snapshot.killFeed} />
          </div>

          {/* Bottom Center — CS2 Streak Pips + Health / Armor / Dash */}
          <div className="dm-hud-bc">
            {(snapshot.sprintMode || snapshot.stamina < 0.99) && (
              <div className="dm-sprint-meter">
                <span>{snapshot.sprintMode === "tactical" ? "TAC SPRINT" : snapshot.sprintMode ? "SPRINT" : "STAMINA"}</span>
                <progress aria-label="Sprint stamina" max={1} value={snapshot.stamina} />
              </div>
            )}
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
              <div className="dm-vital-divider" />
              <div
                className={`dm-vital-cell is-dash ${dashReady ? "is-ready" : ""} ${isDashing ? "is-active" : ""}`.trim()}
              >
                <div className="dm-dash-head">
                  <span className="dm-kcap is-xs">E</span>
                  <span>DASH</span>
                </div>
                <div className="dm-vital-track is-dash-track">
                  <div className="dm-vital-fill is-dash" style={{ width: `${dashFillPct}%` }} />
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Right — CS2 Weapon / Ammo / Slots */}
          <div className="dm-hud-br">
            <div className="dm-slot-strip">
              {QUICK_SLOTS.map((slot) => {
                const active = slot.weapons.includes(snapshot.weaponId);
                return (
                  <span
                    key={slot.key}
                    className={`dm-slot-pill ${active ? "is-active" : ""}`.trim()}
                  >
                    <strong>{slot.key}</strong>
                    {slot.label}
                  </span>
                );
              })}
            </div>
            <div className="dm-ammo-panel">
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
              <div className="dm-kc-stat-label">
                {isPublicDm ? snapshot.lobbyError ?? "Respawning" : snapshot.pointerLocked ? "Respawning" : "Click to resume"}
              </div>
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
                <div className="dm-kicker">
                  {isPublicDm
                    ? `SWITCHYARD · PUBLIC DM · ${lobbyPlayerCount}/${lobbyMaxPlayers} ONLINE`
                    : "SWITCHYARD · RELAY DM"}
                </div>
                <h2 className="dm-modal-title">Scoreboard</h2>
              </div>
              <div className="dm-sb-meta">
                <span>{isPublicDm ? "DEATHMATCH" : `FIRST TO ${snapshot.scoreLimit}`}</span>
                <strong>
                  {isPublicDm
                    ? `${lobbyPlayerCount}/${lobbyMaxPlayers}`
                    : formatClock(snapshot.matchTimeRemaining)}
                </strong>
              </div>
            </div>
            <ScoreboardTable rows={snapshot.scoreboard} />
          </div>
        </div>
      )}

      {/* =====================================================================
          B Weapon Buy Menu
          ===================================================================== */}
      {snapshot.phase === "playing" && snapshot.weaponMenuOpen && (
        <div className="dm-overlay">
          <div className="dm-modal is-buy">
            <div className="dm-modal-head">
              <div>
                <div className="dm-kicker">LOADOUT · FREE EQUIP</div>
                <h2 className="dm-modal-title">Buy Menu</h2>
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
          CS2 Launch / Main Menu Overlay
          ===================================================================== */}
      {snapshot.phase === "menu" && (
        <div className="dm-menu-shell">
          <div className="dm-menu-scrim" aria-hidden="true" />

          <div className="dm-menu-left">
            <header className="dm-wordmark">
              <div className="dm-logo-badge">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/constant-strike-2-official.png"
                  alt="Constant Strike 2"
                  className="dm-logo-img"
                />
              </div>
              <div className="dm-mode-readout">
                <span className="dm-mode-pill">PUBLIC DM</span>
                <span>SWITCHYARD</span>
                <span className="dm-wf-dot">·</span>
                <span className="dm-lobby-online">
                  <span className="dm-live-dot" />
                  {lobbyStatus.playerCount}/{lobbyStatus.maxPlayers} ONLINE
                </span>
              </div>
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
              <span>{starterDef.shortName}</span>
              <span className="dm-wf-dot">·</span>
              <span>{effectiveDifficulty.toUpperCase()} BOTS</span>
            </div>
          </div>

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
                        <span>Field of View</span>
                        <span className="dm-slider-val">{savedFov}°</span>
                      </div>
                      <input
                        className="dm-slider"
                        type="range"
                        min="60"
                        max="105"
                        step="1"
                        value={savedFov}
                        onChange={(e) => handleSetFov(parseFloat(e.target.value))}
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

          {/* Bottom Launch Dock */}
          <div className="dm-launch-dock">
            <div className="dm-control-strip" aria-label="Quick controls">
              {LAUNCH_CONTROLS.map((item) => (
                <span key={item.key} className="dm-cs-item">
                  <span className="dm-kcap">{item.key}</span>
                  <span>{item.label}</span>
                </span>
              ))}
            </div>
            <div className="dm-launch-bar">
              <div className="dm-quick-toggles">
                <label className="dm-qt-slider">
                  <span>SENS</span>
                  <input
                    className="dm-slider is-compact"
                    type="range"
                    min="0.2"
                    max="2.5"
                    step="0.05"
                    value={savedSensitivity}
                    onChange={(e) => handleSetSensitivity(parseFloat(e.target.value))}
                  />
                  <strong>{savedSensitivity.toFixed(1)}</strong>
                </label>
                <label className="dm-qt-slider">
                  <span>FOV</span>
                  <input
                    className="dm-slider is-compact"
                    type="range"
                    min="60"
                    max="105"
                    step="1"
                    value={savedFov}
                    onChange={(e) => handleSetFov(parseFloat(e.target.value))}
                  />
                  <strong>{savedFov}</strong>
                </label>
                <button
                  type="button"
                  className={`dm-chip is-compact ${snapshot.muted ? "is-muted" : ""}`.trim()}
                  onClick={() => handleSetMuted(!snapshot.muted)}
                  aria-pressed={snapshot.muted}
                >
                  {snapshot.muted ? "MUTED" : "SFX ON"}
                </button>
              </div>
              <div className="dm-launch-stack">
                <div className="dm-lobby-pill">
                  <span className="dm-live-dot" />
                  <span>
                    {lobbyStatus.playerCount} / {lobbyStatus.maxPlayers} ONLINE · DEATHMATCH · SWITCHYARD
                  </span>
                </div>
                <button type="button" className="dm-launch-btn" onClick={handlePlayPublic}>
                  JOIN PUBLIC LOBBY
                </button>
                <button type="button" className="dm-launch-btn-secondary" onClick={handlePlayBots}>
                  PLAY WITH BOTS
                </button>
              </div>
            </div>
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
                <div className="dm-kicker">PAUSED · SWITCHYARD</div>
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
                  <span>Field of View</span>
                  <span className="dm-slider-val">{savedFov}°</span>
                </div>
                <input
                  className="dm-slider"
                  type="range"
                  min="60"
                  max="105"
                  step="1"
                  value={savedFov}
                  onChange={(e) => handleSetFov(parseFloat(e.target.value))}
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
              {!isPublicDm && (
                <button type="button" className="dm-btn is-ghost is-grow" onClick={handleRestart}>
                  Restart Match
                </button>
              )}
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
                <div className="dm-kicker">SWITCHYARD · RELAY DM</div>
                <h2 className="dm-modal-title">Match Complete</h2>
              </div>
              <div className="dm-end-summary">
                <span>
                  <strong>{snapshot.playerScore}</strong> PTS
                </span>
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
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
          </svg>
        ) : (
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
          </svg>
        )}
      </button>
    </div>
  );
}

export default DmApp;
