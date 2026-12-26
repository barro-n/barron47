"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Cs2GameEngine } from "./engine/game";
import type { HudSnapshot, UpgradeId, WeaponId } from "./engine/types";
import { Cs2Hud } from "./hud";
import { Cs2Menus } from "./menus";
import "./cs2.css";

interface Cs2AppProps {
  visible?: boolean;
}

const INITIAL_HUD: HudSnapshot = {
  phase: "menu",
  pointerLocked: false,
  hp: 100,
  maxHp: 100,
  armor: 50,
  maxArmor: 50,
  stamina: 1,
  money: 500,
  xp: 0,
  xpNext: 100,
  level: 1,
  wave: 1,
  waveBreakTimer: 0,
  zombiesRemaining: 0,
  zombiesAlive: 0,
  score: 0,
  kills: 0,
  headshots: 0,
  combo: 1,
  comboTimer: 0,
  currentZone: "T Spawn",
  activeSlot: 0,
  weapons: [],
  reloading: false,
  reloadProgress: 0,
  scoped: false,
  crosshairSpread: 0,
  hitMarker: 0,
  hitMarkerHeadshot: false,
  damageFlash: 0,
  damageDirAngle: 0,
  waveBanner: null,
  activeUpgrades: {},
  draftChoices: [],
  killFeed: [],
  fps: 60,
  muted: false,
  musicVolume: 0.35,
  sfxVolume: 0.7,
  sensitivity: 1.0,
  playerX: 0,
  playerZ: 32,
  playerYaw: 0,
  radarBlips: [],
  survivalTimeSec: 0,
};

export function Cs2App({ visible = true }: Cs2AppProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Cs2GameEngine | null>(null);
  const lastHudUpdateRef = useRef<number>(0);

  const [snapshot, setSnapshot] = useState<HudSnapshot>(INITIAL_HUD);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const phaseRef = useRef(snapshot.phase);
  const draftChoicesRef = useRef(snapshot.draftChoices);
  useEffect(() => {
    phaseRef.current = snapshot.phase;
    draftChoicesRef.current = snapshot.draftChoices;
  }, [snapshot.phase, snapshot.draftChoices]);

  // Mount / unmount the Three.js game engine
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new Cs2GameEngine(host, (next) => {
      const now = performance.now();
      // Always push phase transitions immediately; throttle high-frequency ticks slightly (~30 Hz max)
      if (next.phase !== phaseRef.current || now - lastHudUpdateRef.current >= 32) {
        lastHudUpdateRef.current = now;
        setSnapshot(next);
      }
    });
    engineRef.current = engine;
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

  // Keyboard shortcuts for 1-of-3 draft cards
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== "draft") return;
      if (e.repeat) return;
      const idx = e.key === "1" ? 0 : e.key === "2" ? 1 : e.key === "3" ? 2 : -1;
      if (idx === -1) return;
      const choice = draftChoicesRef.current[idx];
      if (!choice) return;
      e.preventDefault();
      engineRef.current?.selectUpgrade(choice.id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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

  const handleStart = useCallback(() => engineRef.current?.startGame(), []);
  const handleResume = useCallback(() => engineRef.current?.resumeGame(), []);
  const handleRestart = useCallback(() => engineRef.current?.restartGame(), []);
  const handleReturnToMenu = useCallback(() => engineRef.current?.returnToMenu(), []);
  const handleSelectUpgrade = useCallback(
    (id: UpgradeId) => engineRef.current?.selectUpgrade(id),
    [],
  );
  const handleBuyWeapon = useCallback((id: WeaponId) => {
    engineRef.current?.buyWeapon(id);
  }, []);
  const handleRefillAmmo = useCallback(() => {
    engineRef.current?.refillAmmo();
  }, []);
  const handlePackAPunch = useCallback(() => {
    engineRef.current?.packAPunchActive();
  }, []);
  const handleCloseArmory = useCallback(() => engineRef.current?.closeArmory(), []);
  const handleOpenArmory = useCallback(() => engineRef.current?.openArmory(), []);
  const handleSetMuted = useCallback((m: boolean) => engineRef.current?.setMuted(m), []);
  const handleSetMusicVolume = useCallback(
    (v: number) => engineRef.current?.setMusicVolume(v),
    [],
  );
  const handleSetSfxVolume = useCallback(
    (v: number) => engineRef.current?.setSfxVolume(v),
    [],
  );
  const handleSetSensitivity = useCallback(
    (v: number) => engineRef.current?.setSensitivity(v),
    [],
  );

  return (
    <div ref={rootRef} className="cs2-root">
      <div ref={canvasHostRef} className="cs2-canvas-host" />

      <Cs2Hud snapshot={snapshot} />

      <Cs2Menus
        snapshot={snapshot}
        onStart={handleStart}
        onResume={handleResume}
        onRestart={handleRestart}
        onReturnToMenu={handleReturnToMenu}
        onSelectUpgrade={handleSelectUpgrade}
        onBuyWeapon={handleBuyWeapon}
        onRefillAmmo={handleRefillAmmo}
        onPackAPunch={handlePackAPunch}
        onCloseArmory={handleCloseArmory}
        onOpenArmory={handleOpenArmory}
        onSetMuted={handleSetMuted}
        onSetMusicVolume={handleSetMusicVolume}
        onSetSfxVolume={handleSetSfxVolume}
        onSetSensitivity={handleSetSensitivity}
      />

      <button
        type="button"
        className="cs2-fs-btn"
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

export default Cs2App;
