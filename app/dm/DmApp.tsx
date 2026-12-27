"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WeaponId } from "@/app/cs2/engine/types";
import { WEAPONS } from "@/app/cs2/engine/weapons";
import { Dust2DmEngine } from "./engine/dm-game";
import {
  DM_WEAPON_ORDER,
  type DmDifficulty,
  type DmHudSnapshot,
  type DmScoreboardRow,
} from "./engine/types";
import "./dm.css";

interface DmAppProps {
  visible?: boolean;
}

const RADAR_SIZE = 148;

type CrosshairColorId = "green" | "amber" | "cyan" | "white";

const CROSSHAIR_COLORS: { id: CrosshairColorId; label: string; hex: string }[] = [
  { id: "green", label: "Green", hex: "#22c55e" },
  { id: "amber", label: "Amber", hex: "#f59e0b" },
  { id: "cyan", label: "Cyan", hex: "#06b6d4" },
  { id: "white", label: "White", hex: "#ffffff" },
];

const DIFFICULTY_OPTIONS: { id: DmDifficulty; label: string }[] = [
  { id: "easy", label: "Easy" },
  { id: "normal", label: "Normal" },
  { id: "hard", label: "Hard" },
  { id: "pro", label: "Pro" },
];

const STORAGE_KEYS = {
  crosshairColor: "dm_crosshair_color",
  sensitivity: "dm_sensitivity",
  sfxVolume: "dm_sfx_volume",
  difficulty: "dm_difficulty",
} as const;

function readStoredCrosshairColor(): CrosshairColorId {
  if (typeof window === "undefined") return "green";
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.crosshairColor);
    if (raw === "green" || raw === "amber" || raw === "cyan" || raw === "white") {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return "green";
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

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors
  }
}

function CrosshairColorPicker({
  value,
  onChange,
}: {
  value: CrosshairColorId;
  onChange: (c: CrosshairColorId) => void;
}) {
  return (
    <div className="dm-setting-row">
      <span>Crosshair</span>
      <div className="dm-swatch-group" role="group" aria-label="Crosshair color">
        {CROSSHAIR_COLORS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`dm-swatch-btn ${value === opt.id ? "is-active" : ""}`.trim()}
            onClick={() => onChange(opt.id)}
            aria-pressed={value === opt.id}
            title={opt.label}
          >
            <span className="dm-swatch-dot" style={{ backgroundColor: opt.hex }} />
            <span>{opt.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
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
  damageFlash: 0,
  damageDirAngle: 0,
  respawnTimer: 0,
  killedBy: null,
  matchTimeRemaining: 300,
  killLimit: 30,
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
  botCount: 8,
  mapLoaded: false,
  winnerName: null,
};

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

function formatKd(kills: number, deaths: number): string {
  if (deaths <= 0) return kills > 0 ? kills.toFixed(1) : "0.0";
  return (kills / deaths).toFixed(2);
}

function sortedScoreboard(rows: DmScoreboardRow[]): DmScoreboardRow[] {
  return [...rows].sort((a, b) => {
    if (b.kills !== a.kills) return b.kills - a.kills;
    if (a.deaths !== b.deaths) return a.deaths - b.deaths;
    return b.headshots - a.headshots;
  });
}

function DmRadar({ snapshot }: { snapshot: DmHudSnapshot }) {
  const radarRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = radarRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);
    ctx.fillStyle = "rgba(8, 9, 12, 0.94)";
    ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    // Subtle tactical grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const p = (RADAR_SIZE / 4) * i;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, RADAR_SIZE);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(RADAR_SIZE, p);
      ctx.stroke();
    }

    const cx = RADAR_SIZE / 2;
    const cy = RADAR_SIZE / 2;
    const radarRange = 42;
    const scale = (RADAR_SIZE * 0.46) / radarRange;

    // Range rings
    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
    ctx.lineWidth = 1;
    for (const ringM of [14, 28, 42]) {
      ctx.beginPath();
      ctx.arc(cx, cy, ringM * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Forward FOV wedge
    ctx.fillStyle = "rgba(245, 158, 11, 0.09)";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radarRange * scale, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    const cosY = Math.cos(snapshot.playerYaw);
    const sinY = Math.sin(snapshot.playerYaw);
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.02);

    // Bot blips (UP = player forward)
    for (const blip of snapshot.radarBlips) {
      const dx = blip.x - snapshot.playerX;
      const dz = blip.z - snapshot.playerZ;
      const fwd = -dx * sinY - dz * cosY;
      const right = dx * cosY - dz * sinY;
      const dist = Math.hypot(right, fwd);
      const clampedDist = Math.min(dist, radarRange);
      const factor = dist > 0.001 ? (clampedDist / dist) * scale : 0;
      const bx = cx + right * factor;
      const by = cy - fwd * factor;

      if (blip.firing) {
        ctx.strokeStyle = `rgba(245, 158, 11, ${0.55 + pulse * 0.45})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(bx, by, 5.2 + pulse * 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = blip.firing ? "#f59e0b" : blip.isBrute ? "#ef4444" : "#dc2626";
      ctx.beginPath();
      ctx.arc(bx, by, blip.isBrute ? 3.8 : 2.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player chevron centered pointing UP
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -5.5);
    ctx.lineTo(4, 4);
    ctx.lineTo(0, 1.8);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [snapshot.playerX, snapshot.playerZ, snapshot.playerYaw, snapshot.radarBlips]);

  return (
    <div className="dm-radar-wrap">
      <canvas
        ref={radarRef}
        className="dm-radar-canvas"
        width={RADAR_SIZE}
        height={RADAR_SIZE}
      />
      <span className="dm-radar-label">DUST II</span>
      <span className="dm-radar-fps">{Math.round(snapshot.fps)} FPS</span>
    </div>
  );
}

function ScoreboardTable({ rows }: { rows: DmScoreboardRow[] }) {
  const ordered = sortedScoreboard(rows);
  return (
    <div className="dm-table-wrap">
      <table className="dm-table">
        <thead>
          <tr>
            <th style={{ width: 36 }}>#</th>
            <th>Name</th>
            <th>Weapon</th>
            <th className="is-num">K</th>
            <th className="is-num">D</th>
            <th className="is-num">HS</th>
            <th className="is-num">K/D</th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((row, idx) => (
            <tr
              key={row.id}
              className={`${row.isPlayer ? "is-player" : ""} ${!row.alive ? "is-dead" : ""}`.trim()}
            >
              <td>{idx + 1}</td>
              <td>
                {row.name}
                {row.isPlayer && <span className="dm-badge-you">YOU</span>}
              </td>
              <td>{WEAPONS[row.weapon]?.shortName ?? row.weapon}</td>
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

export function DmApp({ visible = true }: DmAppProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Dust2DmEngine | null>(null);
  const lastHudUpdateRef = useRef<number>(0);

  const [snapshot, setSnapshot] = useState<DmHudSnapshot>(INITIAL_HUD);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [crosshairColor, setCrosshairColor] = useState<CrosshairColorId>(readStoredCrosshairColor);
  const [savedSensitivity, setSavedSensitivity] = useState<number>(() =>
    readStoredNumber(STORAGE_KEYS.sensitivity, 1.0, 0.2, 2.5),
  );
  const [savedSfxVolume, setSavedSfxVolume] = useState<number>(() =>
    readStoredNumber(STORAGE_KEYS.sfxVolume, 0.7, 0, 1),
  );
  const [difficulty, setDifficulty] = useState<DmDifficulty>(readStoredDifficulty);

  const phaseRef = useRef(snapshot.phase);
  useEffect(() => {
    phaseRef.current = snapshot.phase;
  }, [snapshot.phase]);

  // Mount / unmount the Three.js Deathmatch engine
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new Dust2DmEngine(host, (next) => {
      const now = performance.now();
      if (next.phase !== phaseRef.current || now - lastHudUpdateRef.current >= 32) {
        lastHudUpdateRef.current = now;
        setSnapshot(next);
      }
    });
    engineRef.current = engine;
    engine.setSensitivity(readStoredNumber(STORAGE_KEYS.sensitivity, 1.0, 0.2, 2.5));
    engine.setSfxVolume(readStoredNumber(STORAGE_KEYS.sfxVolume, 0.7, 0, 1));
    (engine as { setDifficulty?: (d: DmDifficulty) => void }).setDifficulty?.(
      readStoredDifficulty(),
    );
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

  const handleStart = useCallback(() => engineRef.current?.startMatch(), []);
  const handleResume = useCallback(() => engineRef.current?.resumeMatch(), []);
  const handleRestart = useCallback(() => engineRef.current?.restartMatch(), []);
  const handleReturnToMenu = useCallback(() => engineRef.current?.returnToMenu(), []);
  const handleSelectWeapon = useCallback((id: WeaponId) => {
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
  const handleSetDifficulty = useCallback((d: DmDifficulty) => {
    setDifficulty(d);
    writeStorage(STORAGE_KEYS.difficulty, d);
    (engineRef.current as { setDifficulty?: (d: DmDifficulty) => void } | null)?.setDifficulty?.(
      d,
    );
  }, []);

  const activeWeapon = WEAPONS[snapshot.weaponId] ?? WEAPONS.m4a4;
  const crosshairHex =
    CROSSHAIR_COLORS.find((c) => c.id === crosshairColor)?.hex ?? "#22c55e";
  const effectiveDifficulty = snapshot.difficulty ?? difficulty;
  const killerDamage = snapshot.lastKillerDamageDealt ?? 0;
  const killerHits = snapshot.lastKillerHits ?? 0;
  const hpPct = snapshot.maxHp > 0 ? Math.max(0, Math.min(100, (snapshot.hp / snapshot.maxHp) * 100)) : 0;
  const armorPct = snapshot.maxArmor > 0 ? Math.max(0, Math.min(100, (snapshot.armor / snapshot.maxArmor) * 100)) : 0;
  const stamPct = Math.max(0, Math.min(100, snapshot.stamina * 100));
  const xhairGap = Math.round(4 + Math.min(28, snapshot.crosshairSpread * 18));
  const dmgDeg = (snapshot.damageDirAngle * 180) / Math.PI;
  const totalPlayers = Math.max(snapshot.scoreboard.length, snapshot.botCount + 1);
  const isLowHp = snapshot.hp <= 30;
  const isLowAmmo = !activeWeapon.isMelee && snapshot.mag <= Math.max(2, Math.ceil(activeWeapon.magSize * 0.25));

  return (
    <div ref={rootRef} className="dm-root">
      <div ref={canvasHostRef} className="dm-canvas-host" />

      {/* Active FPS HUD */}
      {snapshot.phase === "playing" && (
        <div className="dm-hud" aria-hidden="true">
          {/* Damage vignette & directional arc */}
          {snapshot.damageFlash > 0.01 && (
            <>
              <div
                className="dm-damage-vignette"
                style={{ opacity: Math.min(0.82, snapshot.damageFlash * 0.82) }}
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
            <div className="dm-scope">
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

          {/* Dynamic CS Crosshair (hidden while scoped) */}
          {!snapshot.scoped && (
            <div
              className="dm-crosshair"
              style={{ ["--dm-xhair-color" as string]: crosshairHex }}
            >
              <span className="dm-xhair-line dm-xhair-top" style={{ top: -(xhairGap + 8) }} />
              <span className="dm-xhair-line dm-xhair-bottom" style={{ top: xhairGap }} />
              <span className="dm-xhair-line dm-xhair-left" style={{ left: -(xhairGap + 8) }} />
              <span className="dm-xhair-line dm-xhair-right" style={{ left: xhairGap }} />
              <span className="dm-xhair-dot" />
            </div>
          )}

          {/* Center Killstreak Banner */}
          {snapshot.streakBanner && (
            <div
              key={`${snapshot.streakBanner}-${snapshot.streak ?? 0}`}
              className="dm-streak-banner"
            >
              {snapshot.streakBanner}
            </div>
          )}

          {/* Hitmarker X */}
          {snapshot.hitMarker > 0.02 && (
            <div
              className={`dm-hitmarker ${snapshot.hitMarkerHeadshot ? "is-hs" : ""}`.trim()}
              style={{ opacity: Math.min(1, snapshot.hitMarker) }}
            >
              <span />
              <span />
              <span />
              <span />
            </div>
          )}

          {/* Top Center Match Bar */}
          <div className="dm-top-stack">
            <div className="dm-top-bar">
              <div className="dm-top-cell">
                <span className="dm-top-label">Kills</span>
                <span className="dm-top-value is-amber">
                  {snapshot.playerKills}
                  <span className="dm-top-dim"> / {snapshot.killLimit}</span>
                </span>
              </div>
              <div className="dm-top-cell is-timer">
                <span className="dm-top-label">Time</span>
                <span className="dm-top-value">{formatClock(snapshot.matchTimeRemaining)}</span>
              </div>
              <div className="dm-top-cell">
                <span className="dm-top-label">Rank</span>
                <span className="dm-top-value">
                  #{snapshot.playerRank}
                  <span className="dm-top-dim"> / {totalPlayers}</span>
                </span>
              </div>
            </div>
            {snapshot.leaderName && (
              <div className="dm-leader-chip">
                LEADER: <span className="dm-leader-name">{snapshot.leaderName}</span>
                <span className="dm-leader-kills">({snapshot.leaderKills ?? 0})</span>
              </div>
            )}
          </div>

          {/* Top Right Radar & Kill Feed */}
          <div className="dm-top-right">
            <DmRadar snapshot={snapshot} />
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
                    style={{ opacity: Math.max(0.25, 1 - Math.max(0, entry.age - 3.5) / 2.5) }}
                  >
                    <span className={`dm-kf-killer ${entry.killerIsPlayer ? "is-me" : ""}`.trim()}>
                      {entry.killer}
                    </span>
                    <span className="dm-kf-weapon">
                      {WEAPONS[entry.weapon]?.shortName ?? entry.weapon}
                    </span>
                    {entry.headshot && <span className="dm-kf-hs">[HS]</span>}
                    <span className={`dm-kf-victim ${entry.victimIsPlayer ? "is-me" : ""}`.trim()}>
                      {entry.victim}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Left Vitals */}
          <div className="dm-bottom-left">
            <div className="dm-vital-row">
              <span className="dm-vital-label">HP</span>
              <span className={`dm-vital-num ${isLowHp ? "is-low" : ""}`.trim()}>
                {Math.max(0, Math.ceil(snapshot.hp))}
              </span>
              <div className="dm-vital-bar">
                <div
                  className={`dm-vital-fill is-hp ${isLowHp ? "is-low" : ""}`.trim()}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>
            <div className="dm-vital-row">
              <span className="dm-vital-label">ARM</span>
              <span className="dm-vital-num">{Math.max(0, Math.ceil(snapshot.armor))}</span>
              <div className="dm-vital-bar">
                <div className="dm-vital-fill is-armor" style={{ width: `${armorPct}%` }} />
              </div>
            </div>
            <div className="dm-vital-row">
              <span className="dm-vital-label">STM</span>
              <span className="dm-vital-num" style={{ fontSize: 11, color: "#a1a1aa" }}>
                {Math.round(stamPct)}%
              </span>
              <div className="dm-vital-bar is-thin">
                <div className="dm-vital-fill is-stamina" style={{ width: `${stamPct}%` }} />
              </div>
            </div>
          </div>

          {/* Bottom Right Weapon & Ammo */}
          <div className="dm-bottom-right">
            <span className="dm-weapon-name">{activeWeapon.shortName}</span>
            {activeWeapon.isMelee ? (
              <div className="dm-ammo-line">
                <span className="dm-ammo-mag">∞</span>
              </div>
            ) : (
              <div className="dm-ammo-line">
                <span className={`dm-ammo-mag ${isLowAmmo ? "is-low" : ""}`.trim()}>
                  {snapshot.mag}
                </span>
                <span className="dm-ammo-sep">/</span>
                <span className="dm-ammo-reserve">{snapshot.reserve}</span>
              </div>
            )}
            {snapshot.reloading && (
              <div className="dm-reload-bar">
                <div
                  className="dm-reload-fill"
                  style={{ width: `${Math.min(100, snapshot.reloadProgress * 100)}%` }}
                />
              </div>
            )}
            <span className="dm-weapon-hint">1–8 · [B] WEAPONS</span>
          </div>

          {/* Bottom Center Unlocked Hint */}
          {!snapshot.pointerLocked && !snapshot.weaponMenuOpen && !snapshot.scoreboardOpen && (
            <div className="dm-unlock-hint">
              CLICK TO LOCK AIM · [TAB] SCOREBOARD · [B] WEAPONS · [ESC] PAUSE
            </div>
          )}
        </div>
      )}

      {/* Respawn Banner */}
      {snapshot.phase === "respawning" && (
        <div className="dm-overlay is-respawn">
          <div className="dm-respawn-card">
            <div className="dm-respawn-kicker">Eliminated By</div>
            <div className="dm-respawn-killer">{snapshot.killedBy ?? "Enemy"}</div>
            {killerDamage > 0 && (
              <div className="dm-respawn-dmg">
                You dealt <strong>{Math.round(killerDamage)} dmg</strong> in{" "}
                <strong>
                  {killerHits} {killerHits === 1 ? "hit" : "hits"}
                </strong>
              </div>
            )}
            <div className="dm-respawn-timer">
              Respawning in {Math.max(0, snapshot.respawnTimer).toFixed(1)}s…
            </div>
          </div>
        </div>
      )}

      {/* Live Scoreboard Overlay (TAB) */}
      {snapshot.phase === "playing" && snapshot.scoreboardOpen && !snapshot.weaponMenuOpen && (
        <div className="dm-overlay" style={{ pointerEvents: "none" }}>
          <div className="dm-panel is-wide">
            <div className="dm-panel-head">
              <div>
                <div className="dm-kicker">Dust II · Free-For-All</div>
                <h2 className="dm-title is-compact">Scoreboard</h2>
              </div>
              <div style={{ textAlign: "right", fontSize: 12, color: "#a1a1aa", fontVariantNumeric: "tabular-nums" }}>
                <div>FIRST TO {snapshot.killLimit}</div>
                <div style={{ color: "#ffffff", fontWeight: 700, fontSize: 15 }}>
                  {formatClock(snapshot.matchTimeRemaining)}
                </div>
              </div>
            </div>
            <ScoreboardTable rows={snapshot.scoreboard} />
          </div>
        </div>
      )}

      {/* Weapon Picker (B) */}
      {snapshot.phase === "playing" && snapshot.weaponMenuOpen && (
        <div className="dm-overlay">
          <div className="dm-panel is-wide">
            <div className="dm-panel-head">
              <div>
                <div className="dm-kicker">Loadout · Free Equip</div>
                <h2 className="dm-title is-compact">Weapons</h2>
              </div>
              <button type="button" className="dm-btn" onClick={handleCloseWeaponMenu}>
                Close [B]
              </button>
            </div>
            <div className="dm-weapon-grid">
              {DM_WEAPON_ORDER.map((wId, idx) => {
                const w = WEAPONS[wId];
                const isActive = snapshot.weaponId === wId;
                return (
                  <button
                    key={wId}
                    type="button"
                    className={`dm-weapon-card ${isActive ? "is-active" : ""}`.trim()}
                    onClick={() => handleSelectWeapon(wId)}
                  >
                    <div className="dm-weapon-card-head">
                      <span className="dm-weapon-card-name">{w.name}</span>
                      <span className="dm-kbd">{idx + 1}</span>
                    </div>
                    <div className="dm-weapon-stats">
                      <span>
                        DMG <b>{w.pellets > 1 ? `${w.damage}×${w.pellets}` : w.damage}</b>
                      </span>
                      <span>
                        RPM <b>{w.fireRateRpm}</b>
                      </span>
                      <span>
                        MAG <b>{w.isMelee ? "∞" : w.magSize}</b>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Title Menu */}
      {snapshot.phase === "menu" && (
        <div className="dm-overlay is-menu">
          <div className="dm-panel">
            <div className="dm-kicker">barron47 · tactical arena</div>
            <h1 className="dm-title">Dust II Deathmatch</h1>
            <p className="dm-subtitle">
              FREE-FOR-ALL · {snapshot.botCount} BOTS · FIRST TO {snapshot.killLimit}
            </p>

            <div className="dm-btn-row" style={{ marginTop: 0 }}>
              <button
                type="button"
                className="dm-btn is-primary"
                disabled={!snapshot.mapLoaded}
                onClick={handleStart}
              >
                {snapshot.mapLoaded ? "Play" : "Loading Dust II…"}
              </button>
            </div>

            <div className="dm-settings">
              <div className="dm-setting-row">
                <span>Difficulty</span>
                <div className="dm-diff-group" role="group" aria-label="Bot difficulty">
                  {DIFFICULTY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`dm-diff-pill ${effectiveDifficulty === opt.id ? "is-active" : ""}`.trim()}
                      onClick={() => handleSetDifficulty(opt.id)}
                      aria-pressed={effectiveDifficulty === opt.id}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <CrosshairColorPicker
                value={crosshairColor}
                onChange={handleSetCrosshairColor}
              />
              <label className="dm-slider-row">
                <span>Sensitivity</span>
                <input
                  type="range"
                  min="0.2"
                  max="2.5"
                  step="0.05"
                  value={savedSensitivity}
                  onChange={(e) => handleSetSensitivity(parseFloat(e.target.value))}
                />
                <span className="dm-slider-val">{savedSensitivity.toFixed(2)}</span>
              </label>
              <label className="dm-slider-row">
                <span>SFX Volume</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={savedSfxVolume}
                  onChange={(e) => handleSetSfxVolume(parseFloat(e.target.value))}
                />
                <span className="dm-slider-val">{Math.round(savedSfxVolume * 100)}%</span>
              </label>
            </div>

            <div className="dm-controls-grid">
              <div className="dm-control-item">
                <span className="dm-kbd">WASD</span> Move / Strafe
              </div>
              <div className="dm-control-item">
                <span className="dm-kbd">MOUSE</span> Aim / Fire / Scope
              </div>
              <div className="dm-control-item">
                <span className="dm-kbd">1–8</span> Switch Weapon
              </div>
              <div className="dm-control-item">
                <span className="dm-kbd">B</span> Weapon Picker
              </div>
              <div className="dm-control-item">
                <span className="dm-kbd">R</span> Reload
              </div>
              <div className="dm-control-item">
                <span className="dm-kbd">TAB</span> Scoreboard
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pause Menu */}
      {snapshot.phase === "paused" && (
        <div className="dm-overlay">
          <div className="dm-panel">
            <div className="dm-kicker">Match Paused</div>
            <h2 className="dm-title is-compact">Dust II Deathmatch</h2>

            <div className="dm-settings" style={{ marginTop: 14, borderTop: "none", paddingTop: 0 }}>
              <CrosshairColorPicker
                value={crosshairColor}
                onChange={handleSetCrosshairColor}
              />
              <label className="dm-slider-row">
                <span>Sensitivity</span>
                <input
                  type="range"
                  min="0.2"
                  max="2.5"
                  step="0.05"
                  value={savedSensitivity}
                  onChange={(e) => handleSetSensitivity(parseFloat(e.target.value))}
                />
                <span className="dm-slider-val">{savedSensitivity.toFixed(2)}</span>
              </label>
              <label className="dm-slider-row">
                <span>SFX Volume</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={savedSfxVolume}
                  onChange={(e) => handleSetSfxVolume(parseFloat(e.target.value))}
                />
                <span className="dm-slider-val">{Math.round(savedSfxVolume * 100)}%</span>
              </label>
            </div>

            <div className="dm-btn-row">
              <button type="button" className="dm-btn is-primary" onClick={handleResume}>
                Resume
              </button>
              <button
                type="button"
                className="dm-btn"
                onClick={() => handleSetMuted(!snapshot.muted)}
              >
                {snapshot.muted ? "Unmute" : "Mute"}
              </button>
            </div>
            <div className="dm-btn-row" style={{ marginTop: 8 }}>
              <button type="button" className="dm-btn" style={{ flex: 1 }} onClick={handleRestart}>
                Restart Match
              </button>
              <button type="button" className="dm-btn" style={{ flex: 1 }} onClick={handleReturnToMenu}>
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Match End Screen */}
      {snapshot.phase === "ended" && (
        <div className="dm-overlay">
          <div className="dm-panel is-wide">
            <div className="dm-winner-banner">
              WINNER · {snapshot.winnerName ?? "—"}
            </div>
            <h2 className="dm-title is-compact">Match Complete</h2>
            <p className="dm-subtitle" style={{ marginBottom: 10 }}>
              {snapshot.playerKills} K · {snapshot.playerDeaths} D · {snapshot.playerHeadshots} HS · RANK #{snapshot.playerRank}
            </p>
            <ScoreboardTable rows={snapshot.scoreboard} />
            <div className="dm-btn-row">
              <button type="button" className="dm-btn is-amber" style={{ flex: 1 }} onClick={handleRestart}>
                Play Again
              </button>
              <button type="button" className="dm-btn" style={{ flex: 1 }} onClick={handleReturnToMenu}>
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
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
          </svg>
        )}
      </button>
    </div>
  );
}

export default DmApp;
