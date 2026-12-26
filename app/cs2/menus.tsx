"use client";

import { useEffect, useRef, useState } from "react";
import { getContrastBoxColors } from "@/app/lib/color-contrast";
import { getFlagUrl } from "@/app/lib/flags";
import type { HudSnapshot, UpgradeId, WeaponId } from "./engine/types";
import { BUYABLE_WEAPONS, getEffectiveWeaponStats, getPapCost, MAX_PAP_TIER, WEAPONS } from "./engine/weapons";

interface LeaderboardEntry {
  id?: string;
  rank?: number;
  username: string;
  score: number;
  wave: number;
  kills: number;
  headshots?: number;
  avatarUrl?: string | null;
  color?: string | null;
  flag?: string | null;
}

type SubmitState =
  | { status: "idle" }
  | { status: "submitting" }
  | { status: "saved"; message: string }
  | { status: "signin"; message: string }
  | { status: "error"; message: string };

interface Cs2MenusProps {
  snapshot: HudSnapshot;
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnToMenu: () => void;
  onSelectUpgrade: (id: UpgradeId) => void;
  onBuyWeapon: (id: WeaponId) => void;
  onRefillAmmo: () => void;
  onPackAPunch: () => void;
  onCloseArmory: () => void;
  onOpenArmory: () => void;
  onSetMuted: (muted: boolean) => void;
  onSetMusicVolume: (v: number) => void;
  onSetSfxVolume: (v: number) => void;
  onSetSensitivity: (v: number) => void;
}

function formatSurvivalTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function SettingsSliders({
  snapshot,
  onSetMuted,
  onSetMusicVolume,
  onSetSfxVolume,
  onSetSensitivity,
}: Pick<
  Cs2MenusProps,
  "snapshot" | "onSetMuted" | "onSetMusicVolume" | "onSetSfxVolume" | "onSetSensitivity"
>) {
  return (
    <div className="cs2-card-box">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h3 className="cs2-section-title">Settings</h3>
        <button
          type="button"
          className="cs2-btn cs2-btn-sm"
          onClick={() => onSetMuted(!snapshot.muted)}
        >
          {snapshot.muted ? "Unmute" : "Mute"}
        </button>
      </div>

      <label className="cs2-slider-row">
        <span className="cs2-slider-label">
          <span>Sensitivity</span>
          <span>{snapshot.sensitivity.toFixed(2)}</span>
        </span>
        <input
          type="range"
          min={0.2}
          max={2.5}
          step={0.05}
          value={snapshot.sensitivity}
          onChange={(e) => onSetSensitivity(Number(e.target.value))}
          className="cs2-slider"
        />
      </label>

      <label className="cs2-slider-row">
        <span className="cs2-slider-label">
          <span>Music</span>
          <span>{Math.round(snapshot.musicVolume * 100)}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={snapshot.musicVolume}
          onChange={(e) => onSetMusicVolume(Number(e.target.value))}
          className="cs2-slider"
        />
      </label>

      <label className="cs2-slider-row">
        <span className="cs2-slider-label">
          <span>SFX</span>
          <span>{Math.round(snapshot.sfxVolume * 100)}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={snapshot.sfxVolume}
          onChange={(e) => onSetSfxVolume(Number(e.target.value))}
          className="cs2-slider"
        />
      </label>
    </div>
  );
}

function ControlsLegend() {
  return (
    <div className="cs2-card-box">
      <h3 className="cs2-section-title">Controls</h3>
      <div className="cs2-controls-grid">
        <div className="cs2-control-item">
          <span className="cs2-kbd">WASD</span>
          <span>Move</span>
        </div>
        <div className="cs2-control-item">
          <span className="cs2-kbd">SHIFT</span>
          <span>Sprint</span>
        </div>
        <div className="cs2-control-item">
          <span className="cs2-kbd">SPACE</span>
          <span>Jump</span>
        </div>
        <div className="cs2-control-item">
          <span className="cs2-kbd">LMB</span>
          <span>Fire / Slash</span>
        </div>
        <div className="cs2-control-item">
          <span className="cs2-kbd">RMB</span>
          <span>AWP Scope</span>
        </div>
        <div className="cs2-control-item">
          <span className="cs2-kbd">R</span>
          <span>Reload</span>
        </div>
        <div className="cs2-control-item">
          <span className="cs2-kbd">1-4</span>
          <span>Weapons</span>
        </div>
        <div className="cs2-control-item">
          <span className="cs2-kbd">B</span>
          <span>Armory</span>
        </div>
      </div>
    </div>
  );
}

export function Cs2Menus({
  snapshot,
  onStart,
  onResume,
  onRestart,
  onReturnToMenu,
  onSelectUpgrade,
  onBuyWeapon,
  onRefillAmmo,
  onPackAPunch,
  onCloseArmory,
  onOpenArmory,
  onSetMuted,
  onSetMusicVolume,
  onSetSfxVolume,
  onSetSensitivity,
}: Cs2MenusProps) {
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);
  const [submitState, setSubmitState] = useState<SubmitState>({ status: "idle" });
  const submittedKeyRef = useRef<string | null>(null);

  const toggleLeaderboard = () => {
    const next = !showLeaderboard;
    setShowLeaderboard(next);
    if (!next) return;
    setLbLoading(true);
    setLbError(null);
    fetch("/api/cs2/leaderboard")
      .then(async (res) => {
        if (!res.ok) throw new Error("Leaderboard unavailable.");
        const data = (await res.json()) as
          | LeaderboardEntry[]
          | { entries?: LeaderboardEntry[]; leaderboard?: LeaderboardEntry[] };
        const rows = Array.isArray(data)
          ? data
          : Array.isArray(data.entries)
            ? data.entries
            : Array.isArray(data.leaderboard)
              ? data.leaderboard
              : [];
        setLbEntries(rows);
      })
      .catch(() => {
        setLbError("Leaderboard is not available right now.");
        setLbEntries([]);
      })
      .finally(() => {
        setLbLoading(false);
      });
  };

  // Auto-submit score once per gameover run (only sets state inside async callbacks)
  useEffect(() => {
    if (snapshot.phase !== "gameover") {
      submittedKeyRef.current = null;
      return;
    }
    const runKey = `${snapshot.score}:${snapshot.wave}:${snapshot.kills}:${Math.floor(snapshot.survivalTimeSec)}`;
    if (submittedKeyRef.current === runKey) return;
    submittedKeyRef.current = runKey;

    if (snapshot.score <= 0) return;

    let cancelled = false;
    fetch("/api/cs2/leaderboard", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        score: snapshot.score,
        wave: snapshot.wave,
        kills: snapshot.kills,
        headshots: snapshot.headshots,
        survivalTimeSec: Math.floor(snapshot.survivalTimeSec),
      }),
    })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401) {
          setSubmitState({
            status: "signin",
            message: "Sign in to your portal account to save scores to the leaderboard.",
          });
          return;
        }
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          setSubmitState({
            status: "error",
            message: data?.error || "Could not save score right now.",
          });
          return;
        }
        setSubmitState({ status: "saved", message: "Score submitted to leaderboard." });
      })
      .catch(() => {
        if (cancelled) return;
        setSubmitState({
          status: "error",
          message: "Could not reach leaderboard API.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [snapshot.phase, snapshot.score, snapshot.wave, snapshot.kills, snapshot.headshots, snapshot.survivalTimeSec]);

  if (snapshot.phase === "playing") return null;

  // =========================================================================
  // Title / Menu Overlay
  // =========================================================================
  if (snapshot.phase === "menu") {
    return (
      <div className="cs2-overlay is-menu">
        <div className="cs2-panel">
          <div className="cs2-title-wrap">
            <span className="cs2-kicker">de_dust2_z · Horde Survival</span>
            <h1 className="cs2-title">
              CONSTANT-STRIKE <span className="cs2-title-accent">2</span>
            </h1>
            <p className="cs2-subtitle">
              Hold Dust II against escalating zombie waves. Draft upgrades, buy guns, and Pack-a-Punch.
            </p>
          </div>

          <div className="cs2-btn-row">
            <button type="button" className="cs2-btn cs2-btn-primary" onClick={onStart}>
              Play
            </button>
            <button type="button" className="cs2-btn" onClick={toggleLeaderboard}>
              {showLeaderboard ? "Hide Leaderboard" : "Leaderboard"}
            </button>
          </div>

          {showLeaderboard && (
            <div className="cs2-card-box">
              <h3 className="cs2-section-title">Top Survivors</h3>
              {lbLoading && <div style={{ fontSize: 12, color: "#a1a1aa" }}>Loading...</div>}
              {!lbLoading && lbError && (
                <div style={{ fontSize: 12, color: "#fde68a" }}>{lbError}</div>
              )}
              {!lbLoading && !lbError && lbEntries.length === 0 && (
                <div style={{ fontSize: 12, color: "#a1a1aa" }}>
                  No scores recorded yet. Be the first!
                </div>
              )}
              {!lbLoading && lbEntries.length > 0 && (
                <div className="cs2-lb-list">
                  <div className="cs2-lb-row cs2-lb-head">
                    <span>#</span>
                    <span>Player</span>
                    <span style={{ textAlign: "right" }}>Wave</span>
                    <span style={{ textAlign: "right" }}>Kills</span>
                    <span style={{ textAlign: "right" }}>Score</span>
                  </div>
                  {lbEntries.slice(0, 20).map((entry, idx) => {
                    const rank = entry.rank ?? idx + 1;
                    const contrast = getContrastBoxColors(entry.color, "#f8fafc");
                    const flagUrl = entry.flag ? getFlagUrl(entry.flag) : null;
                    return (
                      <div key={entry.id ?? `${entry.username}-${rank}`} className="cs2-lb-row">
                        <span className="cs2-lb-rank">#{rank}</span>
                        <span className="cs2-lb-player">
                          {entry.avatarUrl && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={entry.avatarUrl}
                              alt=""
                              className="cs2-lb-avatar"
                            />
                          )}
                          {flagUrl && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={flagUrl} alt="" className="cs2-lb-flag" />
                          )}
                          <span
                            className="cs2-lb-name"
                            style={{
                              color: contrast.color,
                              backgroundColor: contrast.backgroundColor,
                              borderColor: contrast.borderColor,
                            }}
                          >
                            {entry.username}
                          </span>
                        </span>
                        <span className="cs2-lb-num">{entry.wave}</span>
                        <span className="cs2-lb-num">{entry.kills}</span>
                        <span className="cs2-lb-num">{entry.score.toLocaleString()}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="cs2-menu-grid">
            <SettingsSliders
              snapshot={snapshot}
              onSetMuted={onSetMuted}
              onSetMusicVolume={onSetMusicVolume}
              onSetSfxVolume={onSetSfxVolume}
              onSetSensitivity={onSetSensitivity}
            />
            <ControlsLegend />
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 1-of-3 Upgrade Draft Cards
  // =========================================================================
  if (snapshot.phase === "draft") {
    return (
      <div className="cs2-overlay">
        <div className="cs2-panel cs2-panel-wide">
          <div className="cs2-title-wrap" style={{ alignItems: "center", textAlign: "center" }}>
            <span className="cs2-kicker">Level {snapshot.level} Reached</span>
            <h2 className="cs2-title" style={{ fontSize: 28 }}>
              CHOOSE AN <span className="cs2-title-accent">UPGRADE</span>
            </h2>
            <p className="cs2-subtitle">Click a card or press [1], [2], or [3]</p>
          </div>

          <div className="cs2-draft-grid">
            {snapshot.draftChoices.slice(0, 3).map((upg, idx) => {
              const currentStacks = snapshot.activeUpgrades[upg.id] ?? 0;
              return (
                <button
                  key={upg.id}
                  type="button"
                  className={`cs2-draft-card rarity-${upg.rarity}`}
                  onClick={() => onSelectUpgrade(upg.id)}
                >
                  <div className="cs2-draft-top">
                    <span
                      className="cs2-draft-icon"
                      style={{ color: upg.accent, borderColor: upg.accent }}
                    >
                      {upg.icon}
                    </span>
                    <span className="cs2-draft-rarity">{upg.rarity}</span>
                  </div>
                  <h3 className="cs2-draft-name">{upg.name}</h3>
                  <p className="cs2-draft-desc">{upg.shortDesc}</p>
                  <div className="cs2-draft-foot">
                    <span>
                      {currentStacks === 0
                        ? "NEW"
                        : `Lv ${currentStacks} → ${currentStacks + 1} / ${upg.maxStacks}`}
                    </span>
                    <span className="cs2-kbd">{idx + 1}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // Armory / Buy Menu
  // =========================================================================
  if (snapshot.phase === "armory") {
    const activeOwned = snapshot.weapons[snapshot.activeSlot] ?? snapshot.weapons[0] ?? null;
    const activeDef = activeOwned ? WEAPONS[activeOwned.id] : null;
    const papCost = activeOwned ? getPapCost(activeOwned) : null;
    const activeEff = activeOwned ? getEffectiveWeaponStats(activeOwned) : null;
    const ammoFull =
      activeOwned != null &&
      activeEff != null &&
      activeOwned.mag >= activeEff.magSize &&
      activeOwned.reserve >= activeEff.reserveMax;
    const canRefill =
      activeDef != null &&
      !activeDef.isMelee &&
      !ammoFull &&
      snapshot.money >= activeDef.ammoCost;
    const canPap = papCost != null && snapshot.money >= papCost;

    return (
      <div className="cs2-overlay">
        <div className="cs2-panel cs2-panel-wide">
          <div className="cs2-armory-head">
            <div>
              <span className="cs2-kicker">Tactical Armory</span>
              <h2 className="cs2-title" style={{ fontSize: 26 }}>
                BUY MENU
              </h2>
            </div>
            <div className="cs2-armory-cash">${snapshot.money.toLocaleString()}</div>
          </div>

          <div className="cs2-armory-grid">
            {BUYABLE_WEAPONS.map((w) => {
              const owned = snapshot.weapons.some((ow) => ow.id === w.id);
              const affordable = snapshot.money >= w.cost;
              return (
                <div
                  key={w.id}
                  className={`cs2-weapon-tile ${owned ? "is-owned" : ""}`}
                >
                  <div className="cs2-weapon-tile-head">
                    <span className="cs2-weapon-tile-name">{w.name}</span>
                    <span className="cs2-weapon-tile-cost">
                      ${w.cost.toLocaleString()}
                    </span>
                  </div>
                  <div className="cs2-weapon-stats">
                    <div>
                      DMG
                      <span className="cs2-weapon-stat-val">
                        {w.pellets > 1 ? `${w.damage}×${w.pellets}` : w.damage}
                      </span>
                    </div>
                    <div>
                      RPM
                      <span className="cs2-weapon-stat-val">{w.fireRateRpm}</span>
                    </div>
                    <div>
                      MAG
                      <span className="cs2-weapon-stat-val">{w.magSize}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`cs2-btn cs2-btn-sm ${owned ? "" : "cs2-btn-amber"}`}
                    disabled={owned || !affordable}
                    onClick={() => onBuyWeapon(w.id)}
                  >
                    {owned ? "Owned" : affordable ? "Buy" : "Need Cash"}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="cs2-armory-actions">
            <div className="cs2-btn-row">
              <button
                type="button"
                className="cs2-btn"
                disabled={!canRefill}
                onClick={onRefillAmmo}
              >
                {activeDef && !activeDef.isMelee
                  ? `Refill ${activeDef.shortName} ($${activeDef.ammoCost})`
                  : "Refill Ammo"}
              </button>

              <button
                type="button"
                className="cs2-btn cs2-btn-amber"
                disabled={!canPap}
                onClick={onPackAPunch}
              >
                {activeOwned && activeOwned.papTier >= MAX_PAP_TIER
                  ? "Pack-a-Punch MAX"
                  : papCost != null
                    ? `Pack-a-Punch Tier ${activeOwned!.papTier + 2} ($${papCost.toLocaleString()})`
                    : "Pack-a-Punch N/A"}
              </button>
            </div>

            <button type="button" className="cs2-btn cs2-btn-primary" onClick={onCloseArmory}>
              Continue (B / ESC)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // Pause Overlay
  // =========================================================================
  if (snapshot.phase === "paused") {
    return (
      <div className="cs2-overlay">
        <div className="cs2-panel cs2-panel-narrow">
          <div className="cs2-title-wrap">
            <span className="cs2-kicker">Wave {snapshot.wave}</span>
            <h2 className="cs2-title" style={{ fontSize: 30 }}>
              PAUSED
            </h2>
          </div>

          <div className="cs2-btn-row">
            <button type="button" className="cs2-btn cs2-btn-primary" onClick={onResume}>
              Resume
            </button>
            {snapshot.waveBreakTimer > 0 && (
              <button type="button" className="cs2-btn cs2-btn-amber" onClick={onOpenArmory}>
                Armory
              </button>
            )}
          </div>

          <SettingsSliders
            snapshot={snapshot}
            onSetMuted={onSetMuted}
            onSetMusicVolume={onSetMusicVolume}
            onSetSfxVolume={onSetSfxVolume}
            onSetSensitivity={onSetSensitivity}
          />

          <div className="cs2-btn-row">
            <button type="button" className="cs2-btn" onClick={onRestart}>
              Restart
            </button>
            <button type="button" className="cs2-btn" onClick={onReturnToMenu}>
              Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // Game Over Overlay
  // =========================================================================
  const hsPct =
    snapshot.kills > 0 ? Math.round((snapshot.headshots / snapshot.kills) * 100) : 0;

  return (
    <div className="cs2-overlay">
      <div className="cs2-panel">
        <div className="cs2-title-wrap" style={{ alignItems: "center", textAlign: "center" }}>
          <span className="cs2-kicker">Overrun</span>
          <h2 className="cs2-title" style={{ fontSize: 36 }}>
            GAME <span className="cs2-title-accent">OVER</span>
          </h2>
        </div>

        <div className="cs2-stats-grid">
          <div className="cs2-stat-box">
            <span className="cs2-stat-label">Wave</span>
            <span className="cs2-stat-value is-amber">{snapshot.wave}</span>
          </div>
          <div className="cs2-stat-box">
            <span className="cs2-stat-label">Time</span>
            <span className="cs2-stat-value">{formatSurvivalTime(snapshot.survivalTimeSec)}</span>
          </div>
          <div className="cs2-stat-box">
            <span className="cs2-stat-label">Kills</span>
            <span className="cs2-stat-value">{snapshot.kills}</span>
          </div>
          <div className="cs2-stat-box">
            <span className="cs2-stat-label">Headshots</span>
            <span className="cs2-stat-value">{hsPct}%</span>
          </div>
          <div className="cs2-stat-box">
            <span className="cs2-stat-label">Score</span>
            <span className="cs2-stat-value is-amber">{snapshot.score.toLocaleString()}</span>
          </div>
        </div>

        {submitState.status !== "idle" && (
          <div
            className={`cs2-submit-note ${
              submitState.status === "saved"
                ? "is-ok"
                : submitState.status === "signin" || submitState.status === "error"
                  ? "is-warn"
                  : ""
            }`}
          >
            {submitState.status === "submitting"
              ? "Submitting score..."
              : submitState.message}
          </div>
        )}

        <div className="cs2-btn-row" style={{ justifyContent: "center" }}>
          <button type="button" className="cs2-btn cs2-btn-primary" onClick={onRestart}>
            Play Again
          </button>
          <button type="button" className="cs2-btn" onClick={onReturnToMenu}>
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}
