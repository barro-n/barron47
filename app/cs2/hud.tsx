"use client";

import { useEffect, useRef } from "react";
import type { HudSnapshot, UpgradeId, ZombieArchetype } from "./engine/types";
import { UPGRADE_MAP } from "./engine/upgrades";
import { WEAPONS } from "./engine/weapons";

const RADAR_SIZE = 152;

const BLIP_COLORS: Record<ZombieArchetype, string> = {
  shambler: "#22c55e",
  sprinter: "#f97316",
  brute: "#ef4444",
  spitter: "#a855f7",
  bomber: "#eab308",
};

function papRoman(tier: number): string | null {
  if (tier === 1) return "II";
  if (tier === 2) return "III";
  if (tier > 2) return `T${tier + 1}`;
  return null;
}

interface Cs2HudProps {
  snapshot: HudSnapshot;
}

export function Cs2Hud({ snapshot }: Cs2HudProps) {
  const radarRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = radarRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);
    ctx.fillStyle = "rgba(10, 11, 14, 0.92)";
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

    // Player-centered directional zombie radar (UP = player forward)
    const cx = RADAR_SIZE / 2;
    const cy = RADAR_SIZE / 2;
    const radarRange = 32; // meters
    const scale = (RADAR_SIZE * 0.48) / radarRange;

    // Range rings
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.lineWidth = 1;
    for (const ringM of [10, 20, 30]) {
      ctx.beginPath();
      ctx.arc(cx, cy, ringM * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Forward FOV wedge
    ctx.fillStyle = "rgba(245, 158, 11, 0.08)";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radarRange * scale, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    // Rotate relative to player facing (yaw=0 faces -Z)
    const cosY = Math.cos(snapshot.playerYaw);
    const sinY = Math.sin(snapshot.playerYaw);

    // Zombie blips
    for (const blip of snapshot.radarBlips) {
      const dx = blip.x - snapshot.playerX;
      const dz = blip.z - snapshot.playerZ;
      // Local forward/right in player frame
      const fwd = -dx * sinY - dz * cosY;
      const right = dx * cosY - dz * sinY;
      const dist = Math.hypot(right, fwd);
      const clampedDist = Math.min(dist, radarRange);
      const factor = dist > 0.001 ? (clampedDist / dist) * scale : 0;
      const bx = cx + right * factor;
      const by = cy - fwd * factor;

      ctx.fillStyle = BLIP_COLORS[blip.archetype] ?? "#ef4444";
      ctx.beginPath();
      ctx.arc(bx, by, blip.archetype === "brute" ? 3.8 : 2.8, 0, Math.PI * 2);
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

  if (snapshot.phase === "menu") return null;

  const activeWeaponState = snapshot.weapons[snapshot.activeSlot] ?? snapshot.weapons[0] ?? null;
  const activeWeaponDef = activeWeaponState ? WEAPONS[activeWeaponState.id] : null;
  const papLabel = activeWeaponState ? papRoman(activeWeaponState.papTier) : null;

  const xpPct = snapshot.xpNext > 0 ? Math.min(100, (snapshot.xp / snapshot.xpNext) * 100) : 0;
  const hpPct = snapshot.maxHp > 0 ? Math.max(0, Math.min(100, (snapshot.hp / snapshot.maxHp) * 100)) : 0;
  const armorPct = snapshot.maxArmor > 0 ? Math.max(0, Math.min(100, (snapshot.armor / snapshot.maxArmor) * 100)) : 0;
  const stamPct = Math.max(0, Math.min(100, snapshot.stamina * 100));

  const xhairGap = Math.round(4 + Math.min(28, snapshot.crosshairSpread * 18));
  const dmgDeg = (snapshot.damageDirAngle * 180) / Math.PI;

  const upgradeEntries = (Object.entries(snapshot.activeUpgrades) as Array<[UpgradeId, number | undefined]>).filter(
    (entry): entry is [UpgradeId, number] => typeof entry[1] === "number" && entry[1] > 0,
  );

  const isLowAmmo =
    activeWeaponDef != null &&
    !activeWeaponDef.isMelee &&
    activeWeaponState != null &&
    activeWeaponState.mag <= Math.max(2, Math.ceil(activeWeaponDef.magSize * 0.25));

  return (
    <div className="cs2-hud" aria-hidden="true">
      {/* Directional damage vignette */}
      {snapshot.damageFlash > 0.01 && (
        <>
          <div
            className="cs2-damage-vignette"
            style={{ opacity: Math.min(0.85, snapshot.damageFlash * 0.85) }}
          />
          <div className="cs2-damage-arc-wrap">
            <div
              className="cs2-damage-arc"
              style={{
                opacity: Math.min(0.95, snapshot.damageFlash),
                transform: `rotate(${dmgDeg}deg)`,
              }}
            />
          </div>
        </>
      )}

      {/* AWP Scope overlay */}
      {snapshot.scoped && snapshot.phase === "playing" && (
        <div className="cs2-scope">
          <div className="cs2-scope-ring" />
          <div className="cs2-scope-h" />
          <div className="cs2-scope-v" />
          <div className="cs2-scope-ticks">
            <span className="cs2-scope-tick" />
            <span className="cs2-scope-tick" />
            <span className="cs2-scope-tick" />
            <span className="cs2-scope-tick is-center" />
            <span className="cs2-scope-tick" />
            <span className="cs2-scope-tick" />
            <span className="cs2-scope-tick" />
          </div>
          <div className="cs2-scope-dot" />
        </div>
      )}

      {/* Dynamic CS Crosshair */}
      {!snapshot.scoped && snapshot.phase === "playing" && (
        <div className="cs2-crosshair">
          <span className="cs2-xhair-dot" />
          <span
            className="cs2-xhair-line cs2-xhair-top"
            style={{ top: `${-(xhairGap + 8)}px` }}
          />
          <span
            className="cs2-xhair-line cs2-xhair-bottom"
            style={{ top: `${xhairGap}px` }}
          />
          <span
            className="cs2-xhair-line cs2-xhair-left"
            style={{ left: `${-(xhairGap + 8)}px` }}
          />
          <span
            className="cs2-xhair-line cs2-xhair-right"
            style={{ left: `${xhairGap}px` }}
          />
        </div>
      )}

      {/* Hitmarker */}
      {snapshot.hitMarker > 0.02 && snapshot.phase === "playing" && (
        <div
          className={`cs2-hitmarker ${snapshot.hitMarkerHeadshot ? "is-hs" : ""}`}
          style={{
            opacity: Math.min(1, snapshot.hitMarker),
            transform: `translate(-50%, -50%) scale(${0.92 + snapshot.hitMarker * 0.2})`,
          }}
        >
          <span className="cs2-hm-tick cs2-hm-tl" />
          <span className="cs2-hm-tick cs2-hm-tr" />
          <span className="cs2-hm-tick cs2-hm-bl" />
          <span className="cs2-hm-tick cs2-hm-br" />
        </div>
      )}

      {/* Top Bar */}
      <div className="cs2-top-bar">
        <div className="cs2-top-left">
          <div className="cs2-pill cs2-pill-wave">
            <span className="cs2-pill-label">Wave</span>
            <span className="cs2-pill-amber">{snapshot.wave}</span>
          </div>
          <div className="cs2-pill">
            <span className="cs2-pill-label">Left</span>
            <span>{snapshot.zombiesRemaining}</span>
          </div>
          <div className="cs2-pill">
            <span className="cs2-pill-amber">{snapshot.currentZone.toUpperCase()}</span>
          </div>
        </div>

        <div className="cs2-top-center">
          <div className="cs2-xp-box">
            <div className="cs2-xp-row">
              <span>LVL {snapshot.level}</span>
              <span>
                {Math.floor(snapshot.xp)}/{snapshot.xpNext} XP
              </span>
            </div>
            <div className="cs2-xp-track">
              <div className="cs2-xp-fill" style={{ width: `${xpPct}%` }} />
            </div>
          </div>
        </div>

        <div className="cs2-top-right-stats">
          <div className="cs2-pill">
            <span className="cs2-pill-label">Score</span>
            <span>{snapshot.score.toLocaleString()}</span>
          </div>
          {snapshot.combo > 1 && (
            <div className="cs2-pill cs2-pill-combo">x{snapshot.combo}</div>
          )}
          <div className="cs2-fps">{Math.round(snapshot.fps)} FPS</div>
        </div>
      </div>

      {/* Top Right: Radar + Killfeed */}
      <div className="cs2-top-right-col">
        <div className="cs2-radar-frame">
          <canvas
            ref={radarRef}
            width={RADAR_SIZE}
            height={RADAR_SIZE}
            className="cs2-radar-canvas"
          />
          <div className="cs2-radar-zone">{snapshot.currentZone}</div>
        </div>

        {snapshot.killFeed.length > 0 && (
          <div className="cs2-killfeed">
            {snapshot.killFeed.slice(0, 5).map((entry) => (
              <div
                key={entry.id}
                className={`cs2-kill-row ${entry.headshot ? "is-hs" : ""}`}
                style={{ opacity: Math.max(0.25, 1 - entry.age / 5) }}
              >
                <span>{entry.text}</span>
                {entry.headshot && <span className="cs2-kill-hs-tag">HS</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Wave Banner */}
      {snapshot.waveBanner && (
        <div className="cs2-wave-banner">{snapshot.waveBanner}</div>
      )}

      {/* Break Timer Pill */}
      {snapshot.waveBreakTimer > 0 && snapshot.phase === "playing" && (
        <div className="cs2-break-pill">
          Next wave in {Math.ceil(snapshot.waveBreakTimer)}s · Press [B] Armory
        </div>
      )}

      {/* Pointer Lock Hint */}
      {snapshot.phase === "playing" && !snapshot.pointerLocked && (
        <div className="cs2-lock-hint">Click arena to lock aim · [ESC] Pause</div>
      )}

      {/* Bottom Left: Vitals, Cash, Active Upgrades */}
      <div className="cs2-bottom-left">
        {upgradeEntries.length > 0 && (
          <div className="cs2-upgrade-chips">
            {upgradeEntries.map(([id, count]) => {
              const def = UPGRADE_MAP[id];
              if (!def) return null;
              return (
                <div
                  key={id}
                  className="cs2-upg-chip"
                  style={{ borderColor: def.accent }}
                >
                  <span>{def.icon}</span>
                  {count > 1 && <span className="cs2-upg-chip-cnt">×{count}</span>}
                </div>
              );
            })}
          </div>
        )}

        <div className="cs2-vitals-card">
          <div className="cs2-cash-row">
            <span className="cs2-pill-label">Cash</span>
            <span>${snapshot.money.toLocaleString()}</span>
          </div>

          <div className="cs2-vital-row">
            <span className="cs2-vital-label">HP</span>
            <div className="cs2-bar-track">
              <div className="cs2-bar-hp" style={{ width: `${hpPct}%` }} />
            </div>
            <span className="cs2-vital-val">{Math.ceil(snapshot.hp)}</span>
          </div>

          <div className="cs2-vital-row">
            <span className="cs2-vital-label">ARM</span>
            <div className="cs2-bar-track">
              <div className="cs2-bar-armor" style={{ width: `${armorPct}%` }} />
            </div>
            <span className="cs2-vital-val">{Math.ceil(snapshot.armor)}</span>
          </div>

          <div className="cs2-vital-row">
            <span className="cs2-vital-label">STM</span>
            <div className="cs2-bar-track is-thin">
              <div className="cs2-bar-stamina" style={{ width: `${stamPct}%` }} />
            </div>
            <span className="cs2-vital-val">{Math.round(stamPct)}</span>
          </div>
        </div>
      </div>

      {/* Bottom Right: Weapon & Ammo */}
      <div className="cs2-bottom-right">
        {activeWeaponDef && activeWeaponState && (
          <div className="cs2-weapon-card">
            <div className="cs2-weapon-head">
              <span className="cs2-weapon-name">{activeWeaponDef.name}</span>
              {papLabel && <span className="cs2-pap-badge">{papLabel}</span>}
            </div>
            {activeWeaponDef.isMelee ? (
              <div className="cs2-ammo-row">
                <span className="cs2-ammo-mag">∞</span>
                <span className="cs2-ammo-res">MELEE</span>
              </div>
            ) : (
              <div className="cs2-ammo-row">
                <span className={`cs2-ammo-mag ${isLowAmmo ? "is-low" : ""}`}>
                  {activeWeaponState.mag}
                </span>
                <span className="cs2-ammo-res">/ {activeWeaponState.reserve}</span>
              </div>
            )}
            {snapshot.reloading && (
              <div className="cs2-reload-track">
                <div
                  className="cs2-reload-fill"
                  style={{ width: `${Math.min(100, snapshot.reloadProgress * 100)}%` }}
                />
              </div>
            )}
          </div>
        )}

        <div className="cs2-slot-strip">
          {[0, 1, 2, 3].map((slotIdx) => {
            const w = snapshot.weapons[slotIdx];
            const def = w ? WEAPONS[w.id] : null;
            return (
              <div
                key={slotIdx}
                className={`cs2-slot-item ${
                  snapshot.activeSlot === slotIdx ? "is-active" : ""
                } ${!w ? "is-empty" : ""}`}
              >
                <span className="cs2-slot-key">{slotIdx + 1}</span>
                <span>{def ? def.shortName : "—"}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
