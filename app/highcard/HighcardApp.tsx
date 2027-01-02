"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getContrastBoxColors } from "@/app/lib/color-contrast";
import { getFlagUrl } from "@/app/lib/flags";
import {
  BOSS_BLINDS,
  DECK_DEFS,
  getBlindTarget,
  getHandStatsForLevel,
  HAND_ORDER,
  HAND_TABLE,
  JOKER_DEFS,
  STAKE_DEFS,
} from "@/app/highcard/engine/content";
import { createSeededRng, generateRunSeed, shuffle } from "@/app/highcard/engine/rng";
import {
  activeBoss as getActiveBoss,
  forcedCardId,
  addCardToDeck,
  applyEndOfRoundWithJokers,
  applyPackPlanet,
  applySpectralEffect,
  applyTarotCard,
  buyAndUseShopConsumable,
  buyShopItem,
  buyVoucher,
  canRerollBoss,
  createRun,
  discardSelected,
  getBaseDiscards,
  getBaseHands,
  getBossDescription,
  getInterestCap,
  getMaxConsumables,
  getMaxHandSize,
  getMaxJokers,
  getOrbitalHand,
  getOxPenalizedHands,
  getRerollDiscount,
  markPackOpened,
  nextRound,
  playSelectedHand,
  reorderHand,
  reorderJokers,
  rerollBossBlind,
  rerollShop,
  selectBlind,
  sellConsumable,
  sellJoker,
  shiftPendingTagPack,
  skipBlind,
  usePlanetCard as applyPlanetCard,
  type RunState,
} from "@/app/highcard/engine/run";
import { formatMult, formatScore } from "@/app/highcard/engine/format";
import { evaluateSelection, getCopyCompatibility, isCardDebuffedByBoss } from "@/app/highcard/engine/scoring";
import {
  applyVoucherDiscount,
  rollAnteVoucher,
  rollPackChoices,
  rollShopPacks,
  VOUCHER_DEFS,
  type PackOffer,
} from "@/app/highcard/engine/packs";
import {
  getRerollCost,
  getSellValue,
  PLANET_DEFS,
  TAROT_DEFS,
  type ConsumableOffer,
  type ShopOffer,
} from "@/app/highcard/engine/shop";
import type { BossBlindId, Card, DeckId, HandId, JokerId, ScoreStep, StakeId } from "@/app/highcard/engine/types";
import { highcardAudio } from "./audio";
import {
  ACHIEVEMENTS,
  discoverJoker,
  discoverPlanet,
  discoverSpectral,
  discoverTarot,
  discoverVoucher,
  evaluateAchievements,
  getCollectionProgress,
  loadCollection,
  saveCollection,
  type HighcardCollection,
} from "./collection";
import { formatRank, HighcardCard } from "./HighcardCard";
import { HighcardTutorial } from "./HighcardTutorial";
import { SPECTRAL_DEFS } from "@/app/highcard/engine/spectral";
import { getTagDef, TAG_DEFS } from "@/app/highcard/engine/tags";
import { getJokerSprite, getPlanetSprite, getSpectralSprite, getTagSprite, getTarotSprite } from "./pixel-art";
import { PixelSpriteView } from "./PixelSpriteView";
import {
  clearRunState,
  hasAnsweredTutorial,
  loadBestStats,
  loadRunState,
  recordRunProgress,
  rememberTutorialAnswer,
  saveRunState,
  type HighcardBestStats,
} from "./storage";
import "./highcard.css";

type LocalPopup = {
  label: string;
  tone: "chips" | "mult" | "xmult" | "money" | "retrigger" | "bad";
};

function sortCards(cards: Card[], mode: "rank" | "suit"): Card[] {
  const suitOrder = { spades: 0, hearts: 1, clubs: 2, diamonds: 3 };
  return [...cards].sort((a, b) => {
    if (mode === "rank") {
      if (b.rank !== a.rank) return b.rank - a.rank;
      return suitOrder[a.suit] - suitOrder[b.suit];
    }
    if (suitOrder[a.suit] !== suitOrder[b.suit]) return suitOrder[a.suit] - suitOrder[b.suit];
    return b.rank - a.rank;
  });
}

function getJokerDisplayDescription(
  jokerId: JokerId,
  run: RunState,
): string {
  const base = JOKER_DEFS[jokerId].description;
  if (jokerId === "abstract_joker") {
    return `${base} (Currently +${run.jokers.length * 3} Mult)`;
  }
  if (jokerId === "satellite") {
    const leveledHands = run.planetTypesUsed?.length ?? Object.values(run.handLevels).filter((lv) => lv > 1).length;
    return `${base} (Currently +$${leveledHands})`;
  }
  if (jokerId === "bull") {
    return `${base} (Currently +${Math.max(0, run.money * 2)} Chips)`;
  }
  if (jokerId === "bootstraps") {
    return `${base} (Currently +${Math.max(0, Math.floor(run.money / 5) * 2)} Mult)`;
  }
  if (jokerId === "blue_joker") {
    return `${base} (Currently +${run.drawPile.length * 2} Chips)`;
  }
  if (jokerId === "stencil") {
    const stencilCount = run.jokers.filter((j) => !j.disabled && j.id === "stencil").length;
    const empty = Math.max(0, getMaxJokers(run) - run.jokers.length) + stencilCount;
    return `${base} (Currently X${Math.max(1, empty)})`;
  }
  if (jokerId === "steel_joker") {
    const steelCount = [...run.hand, ...run.drawPile, ...run.discardPile].filter((c) => c.enhancement === "steel").length;
    return `${base} (Currently X${Math.round((1 + steelCount * 0.2) * 100) / 100})`;
  }
  if (jokerId === "driver_license") {
    const enhancedCount = [...run.hand, ...run.drawPile, ...run.discardPile].filter((c) => c.enhancement !== "none").length;
    return `${base} (${enhancedCount}/16)`;
  }
  return base;
}

function getFoolTarget(lastUsed?: ConsumableOffer | null): ConsumableOffer | null {
  if (!lastUsed || lastUsed.kind === "spectral") return null;
  if (lastUsed.kind === "tarot" && lastUsed.tarotId === "fool") return null;
  return lastUsed;
}

function getTarotHint(
  tarot: Extract<ConsumableOffer, { kind: "tarot" }>,
  lastUsed?: ConsumableOffer | null,
): string {
  const { effect } = tarot;
  switch (effect.kind) {
    case "double_money":
      return "Double money (max +$20)";
    case "joker_value":
      return "Total sell value of Jokers (max +$50)";
    case "copy":
      return "Select 2: left becomes right";
    case "enhance":
      return `Up to ${effect.maxCards} → ${effect.enhancement}`;
    case "suit":
      return `Up to ${effect.maxCards} → ${effect.suit}`;
    case "rank_up":
      return `Up to ${effect.maxCards}: +1 rank`;
    case "destroy":
      return `Destroy up to ${effect.maxCards} selected card(s)`;
    case "last_consumable": {
      const target = getFoolTarget(lastUsed);
      return target ? `Creates copy of ${target.name}` : "Copy last Tarot or Planet used (None)";
    }
    case "spawn_planets":
      return `Create up to ${effect.count} random Planets`;
    case "spawn_tarots":
      return `Create up to ${effect.count} random Tarots`;
    case "wheel_edition":
      return "1 in 4: add Foil/Holo/Poly to Joker";
    case "spawn_joker":
      return "Create a random Joker (needs room)";
  }
}

function computePackCardDiffWithAdded(
  beforeAllDeckIds: ReadonlySet<string>,
  beforePackCards: readonly Card[],
  afterState: RunState,
): {
  cards: Card[];
  addedIds: string[];
  modifiedIds: string[];
  destroyedIds: string[];
} {
  const allAfter = [...afterState.hand, ...afterState.drawPile, ...afterState.discardPile];
  const afterById = new Map(allAfter.map((c) => [c.id, c]));
  const addedIds: string[] = [];
  const modifiedIds: string[] = [];
  const destroyedIds: string[] = [];
  const cards: Card[] = [];

  for (const prev of beforePackCards) {
    const next = afterById.get(prev.id);
    if (!next) {
      destroyedIds.push(prev.id);
      cards.push(prev);
      continue;
    }
    const changed =
      prev.rank !== next.rank ||
      prev.suit !== next.suit ||
      prev.enhancement !== next.enhancement ||
      prev.edition !== next.edition ||
      prev.seal !== next.seal;
    if (changed) modifiedIds.push(prev.id);
    cards.push(next);
  }

  for (const candidate of allAfter) {
    if (!beforeAllDeckIds.has(candidate.id)) {
      addedIds.push(candidate.id);
      cards.push(candidate);
    }
  }

  return { cards, addedIds, modifiedIds, destroyedIds };
}

export default function HighcardApp() {
  const [run, setRun] = useState<RunState>(() => createRun(generateRunSeed()));
  const [selectedDeck, setSelectedDeck] = useState<DeckId>("red");
  const [selectedStake, setSelectedStake] = useState<StakeId>("white");
  const [manualIds, setSelectedIds] = useState<string[]>([]);
  const forcedId = forcedCardId(run);
  const selectedIds = useMemo(() => {
    const ids = manualIds.filter((id) => id !== forcedId && run.hand.some((card) => card.id === id));
    return forcedId ? [forcedId, ...ids.slice(0, 4)] : ids;
  }, [manualIds, forcedId, run.hand]);
  const [speed, setSpeed] = useState<1 | 2 | 4>(() => {
    try {
      const raw = globalThis.localStorage?.getItem("barron47-highcard-prefs-v1");
      if (raw) {
        const parsed = JSON.parse(raw) as { speed?: number };
        if (parsed.speed === 1 || parsed.speed === 2 || parsed.speed === 4) return parsed.speed;
      }
    } catch { /* ignore */ }
    return 2;
  });
  const [soundOn, setSoundOn] = useState(() => {
    try {
      const raw = globalThis.localStorage?.getItem("barron47-highcard-prefs-v1");
      if (raw) {
        const parsed = JSON.parse(raw) as { soundOn?: boolean };
        if (typeof parsed.soundOn === "boolean") return parsed.soundOn;
      }
    } catch { /* ignore */ }
    return true;
  });
  const musicOn = true;
  const [inspectedDeckCard, setInspectedDeckCard] = useState<string | null>(null);
  useEffect(() => {
    try {
      globalThis.localStorage?.setItem("barron47-highcard-prefs-v1", JSON.stringify({ speed, soundOn }));
    } catch { /* ignore */ }
  }, [speed, soundOn]);
  const [view, setView] = useState<"title" | "game">("title");
  useEffect(() => {
    highcardAudio.setMusic(musicOn && soundOn, "menu");
  }, [musicOn, soundOn]);
  const [tutorial, setTutorial] = useState<"first-play" | "replay" | null>(null);
  const [titleJokers, setTitleJokers] = useState<JokerId[]>([]);
  const [seedInput, setSeedInput] = useState("");
  const [hasSavedRun, setHasSavedRun] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showDeck, setShowDeck] = useState(false);
  const [deckViewMode, setDeckViewMode] = useState<"draw" | "full">("draw");
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboard, setLeaderboard] = useState<
    Array<{
      id: string;
      rank: number;
      username: string;
      bestAnte: number;
      highestHand: number;
      won: boolean;
      color: string | null;
      avatarUrl?: string | null;
      flag: string | null;
    }>
  >([]);
  const ownedVouchers = useMemo(() => run.ownedVouchers ?? [], [run.ownedVouchers]);
  const [sortMode, setSortMode] = useState<"rank" | "suit">("rank");
  const [boughtPacks, setBoughtPacks] = useState<Set<string>>(new Set());
  const [openPack, setOpenPack] = useState<{
    offer: PackOffer;
    choices: Array<ShopOffer | Card>;
    picksRemaining: number;
    packCards?: Card[];
    packSelectedIds?: string[];
    result?: {
      title: string;
      summary: string;
      cards: Card[];
      addedIds: string[];
      modifiedIds: string[];
      destroyedIds: string[];
    };
  } | null>(null);
  const [packMinimized, setPackMinimized] = useState(false);
  const [showCollection, setShowCollection] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [confirmNewRun, setConfirmNewRun] = useState(false);
  const [sfxVol, setSfxVol] = useState<number>(75);
  const [musicVol, setMusicVol] = useState<number>(35);
  const [uiScale, setUiScale] = useState<number>(1);
  const [autoFitScale, setAutoFitScale] = useState<number>(1);
  const [dismissRotatePrompt, setDismissRotatePrompt] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [collTab, setCollTab] = useState<"jokers" | "planets" | "tarots" | "spectrals" | "vouchers" | "tags" | "bosses" | "modifiers" | "badges">("jokers");
  const [infoTab, setInfoTab] = useState<"hands" | "vouchers" | "blinds">("hands");
  const [shaking, setShaking] = useState(false);
  const [burstKey, setBurstKey] = useState<number>(0);
  const [burstTone, setBurstTone] = useState<"gold" | "glass" | "mult">("gold");
  const [scoreFlash, setScoreFlash] = useState<{ key: number; total: number; defeated: boolean } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [accountUser, setAccountUser] = useState<{
    username: string;
    role?: "admin" | "user";
    isPreview?: boolean;
  } | null>(null);
  const [syncReady, setSyncReady] = useState(false);
  const [collection, setCollection] = useState<HighcardCollection>({
    discoveredJokers: [],
    discoveredPlanets: [],
    discoveredTarots: [],
    unlockedAchievements: [],
    maxMoney: 0,
    maxHandScore: 0,
    maxAnte: 0,
    wins: 0,
  });
  const [bestStats, setBestStats] = useState<HighcardBestStats>({
    bestAnte: 0,
    highestHand: 0,
    wins: 0,
    runsPlayed: 0,
  });

  const [scoringHand, setScoringHand] = useState(false);
  const [animatedBank, setAnimatedBank] = useState<number | null>(null);
  const isEndOfRound = animatedBank !== null;
  const isScoring = scoringHand || isEndOfRound;
  const liveJokersRef = useRef(run.jokers);
  useEffect(() => {
    liveJokersRef.current = run.jokers;
  }, [run.jokers]);
  const [playedCards, setPlayedCards] = useState<Card[]>([]);
  const [scoringCardIds, setScoringCardIds] = useState<Set<string>>(new Set());
  const [displayChips, setDisplayChips] = useState(0);
  const [displayMult, setDisplayMult] = useState(0);
  const [displayHandLabel, setDisplayHandLabel] = useState<string | null>(null);
  const [cardPopups, setCardPopups] = useState<Record<string, LocalPopup>>({});
  const [jokerPopups, setJokerPopups] = useState<Record<string, LocalPopup>>({});
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const tutorialAnswered = useRef(false);
  const victoryRecordedSeedRef = useRef<string | null>(null);
  const dragJokerIdx = useRef<number | null>(null);
  const dragCardIdx = useRef<number | null>(null);
  const dragPackCardIdx = useRef<number | null>(null);
  const timerIds = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of timerIds.current) window.clearTimeout(id);
    timerIds.current = [];
  };

  useEffect(() => () => {
    clearTimers();
    highcardAudio.stopMusic();
  }, []);

  // Switch music groove slightly warmer/faster on Boss Blinds
  useEffect(() => {
    highcardAudio.setMusicIntensity(run.phase === "playing" && run.blind === "boss");
  }, [run.phase, run.blind]);

  // Track fullscreen state and support locking orientation to landscape where browsers allow it.
  useEffect(() => {
    const syncFullscreen = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    syncFullscreen();
    document.addEventListener("fullscreenchange", syncFullscreen);
    document.addEventListener("webkitfullscreenchange", syncFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
      document.removeEventListener("webkitfullscreenchange", syncFullscreen);
    };
  }, []);

  const toggleFullscreen = async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const activeEl = doc.fullscreenElement || doc.webkitFullscreenElement;
    try {
      if (activeEl) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        return;
      }
      const target = (rootRef.current ?? document.documentElement) as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (target.requestFullscreen) {
        await target.requestFullscreen();
      } else if (target.webkitRequestFullscreen) {
        await target.webkitRequestFullscreen();
      }
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (type: "landscape") => Promise<void>;
      };
      if (orientation?.lock) {
        await orientation.lock("landscape");
      }
    } catch {
      // Orientation lock or fullscreen is unsupported in some mobile browsers (e.g. iOS Safari tabs).
    }
  };

  // Auto-scale gameplay UI to fit its portal window cleanly on resize
  useEffect(() => {
    if (view !== "game") return;
    const node = rootRef.current?.parentElement ?? rootRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = node.clientWidth;
      const h = node.clientHeight;
      if (w <= 0 || h <= 0) return;
      const isPortraitNarrow = window.innerWidth <= 780 && window.innerHeight >= window.innerWidth;
      const isLandscapePhone = window.innerWidth > window.innerHeight && window.innerHeight <= 540;
      if (isPortraitNarrow || isLandscapePhone) {
        setAutoFitScale(1);
        return;
      }
      const next = Math.min(w / 960, h / 580);
      setAutoFitScale(Math.max(0.68, Math.min(1.45, Math.round(next * 100) / 100)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [view]);

  // Hydrate saved run & best stats after mount (deferred to avoid synchronous setState in useEffect).
  useEffect(() => {
    const tid = window.setTimeout(() => {
      const rareJokers = Object.values(JOKER_DEFS).filter((joker) => joker.rarity === "rare");
      setTitleJokers(shuffle(rareJokers, Math.random).slice(0, 4).map((joker) => joker.id));
      const saved = loadRunState();
      if (saved && saved.phase !== "game_over") {
        if (saved.phase === "victory") victoryRecordedSeedRef.current = `${saved.seed}:${saved.ante}:${saved.blind}`;
        setRun(saved);
        setHasSavedRun(true);
      }
      setBestStats(loadBestStats());
      setCollection(loadCollection());
      try {
        const savedScale = Number(window.localStorage.getItem("barron47-highcard-ui-scale"));
        if (Number.isFinite(savedScale) && savedScale >= 0.7 && savedScale <= 1.5) {
          setUiScale(savedScale);
        }
        const savedAudio = JSON.parse(window.localStorage.getItem("barron47-highcard-audio-v1") || "null") as {
          sfx?: number;
          music?: number;
        } | null;
        if (savedAudio) {
          if (typeof savedAudio.sfx === "number") {
            const s = Math.max(0, Math.min(100, Math.round(savedAudio.sfx)));
            setSfxVol(s);
            highcardAudio.setSfxVolume(s / 100);
          }
          if (typeof savedAudio.music === "number") {
            const m = Math.max(0, Math.min(100, Math.round(savedAudio.music)));
            setMusicVol(m);
            highcardAudio.setMusicVolume(m / 100);
          }
        }
      } catch {
        // ignore storage errors
      }
      setHydrated(true);
    }, 0);

    // Check signed-in account and merge server-saved HIGHCARD progress
    void fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(async (raw) => {
        const data = raw as {
          authenticated?: boolean;
          user?: { username?: string; role?: "admin" | "user"; isPreview?: boolean };
        } | null;
        if (!data?.authenticated || !data.user?.username) return;
        const user = {
          username: data.user.username,
          role: data.user.role,
          isPreview: Boolean(data.user.isPreview),
        };
        setAccountUser(user);
        if (user.isPreview) return;

        const progRes = await fetch("/api/highcard/progress", { cache: "no-store" });
        if (!progRes.ok) return;
        const progJson = (await progRes.json()) as {
          progress?: { collection?: HighcardCollection; bestStats?: HighcardBestStats } | null;
        };
        const remote = progJson.progress;
        if (remote?.collection) {
          setCollection((prev) => {
            const union = <T extends string>(a: readonly T[], b: readonly T[]): T[] => [...new Set([...a, ...b])];
            const merged: HighcardCollection = {
              discoveredJokers: union(prev.discoveredJokers, remote.collection!.discoveredJokers),
              discoveredPlanets: union(prev.discoveredPlanets, remote.collection!.discoveredPlanets),
              discoveredTarots: union(prev.discoveredTarots, remote.collection!.discoveredTarots),
              unlockedAchievements: union(prev.unlockedAchievements, remote.collection!.unlockedAchievements),
              maxMoney: Math.max(prev.maxMoney, remote.collection!.maxMoney),
              maxHandScore: Math.max(prev.maxHandScore, remote.collection!.maxHandScore),
              maxAnte: Math.max(prev.maxAnte, remote.collection!.maxAnte),
              wins: Math.max(prev.wins, remote.collection!.wins),
            };
            saveCollection(merged);
            return merged;
          });
        }
        if (remote?.bestStats) {
          setBestStats((prev) => ({
            bestAnte: Math.max(prev.bestAnte, remote.bestStats!.bestAnte),
            highestHand: Math.max(prev.highestHand, remote.bestStats!.highestHand),
            wins: Math.max(prev.wins, remote.bestStats!.wins),
            runsPlayed: Math.max(prev.runsPlayed, remote.bestStats!.runsPlayed),
          }));
        }
        setSyncReady(true);
      })
      .catch(() => {});

    return () => window.clearTimeout(tid);
  }, []);

  // Debounced sync of collection, best stats, and leaderboard entry to the user's account
  useEffect(() => {
    if (!hydrated || !syncReady || !accountUser || accountUser.isPreview) return;
    const tid = window.setTimeout(() => {
      void fetch("/api/highcard/progress", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collection, bestStats }),
      }).catch(() => {});
      if (bestStats.bestAnte >= 1 && bestStats.highestHand > 0) {
        void fetch("/api/highcard/leaderboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bestAnte: bestStats.bestAnte,
            highestHand: bestStats.highestHand,
            won: bestStats.wins > 0,
          }),
        }).catch(() => {});
      }
    }, 1000);
    return () => window.clearTimeout(tid);
  }, [collection, bestStats, hydrated, syncReady, accountUser]);

  // Update discovery collection & achievements whenever run state progresses (unseeded runs only).
  useEffect(() => {
    if (!hydrated || view !== "game" || run.isSeeded) return;
    const tid = window.setTimeout(() => {
      setCollection((prev) => {
        let next: HighcardCollection = {
          ...prev,
          maxMoney: Math.max(prev.maxMoney, run.money),
          maxAnte: Math.max(prev.maxAnte, run.ante),
          maxHandScore: Math.max(prev.maxHandScore, run.lastScoreResult?.total ?? 0),
          wins: run.phase === "victory" ? Math.max(prev.wins, 1) : prev.wins,
        };
        for (const j of run.jokers) next = discoverJoker(next, j.id);
        for (const v of run.ownedVouchers ?? []) next = discoverVoucher(next, v);
        for (const c of run.consumables) {
          if (c.kind === "planet") next = discoverPlanet(next, c.handId);
          else if (c.kind === "tarot") next = discoverTarot(next, c.tarotId);
          else next = discoverSpectral(next, c.spectralId as Parameters<typeof discoverSpectral>[1]);
        }
        next = evaluateAchievements(next, { playedHandId: run.lastScoreResult?.hand.handId });
        saveCollection(next);
        return next;
      });
    }, 0);
    return () => window.clearTimeout(tid);
  }, [run, hydrated, view]);
  useEffect(() => {
    if (!hydrated || view !== "game") return;
    if (run.phase === "game_over") {
      clearRunState();
      const tid = window.setTimeout(() => setHasSavedRun(false), 0);
      const nextBest = recordRunProgress(run, { won: false });
      const tid2 = window.setTimeout(() => setBestStats(nextBest), 0);
      return () => {
        window.clearTimeout(tid);
        window.clearTimeout(tid2);
      };
    }
    saveRunState(run);
    const victoryKey = `${run.seed}:${run.ante}:${run.blind}`;
    const shouldRecordWin = run.phase === "victory" && victoryRecordedSeedRef.current !== victoryKey;
    if (shouldRecordWin) victoryRecordedSeedRef.current = victoryKey;
    const nextBest = recordRunProgress(run, {
      won: shouldRecordWin,
    });
    const tid = window.setTimeout(() => {
      setHasSavedRun(true);
      setBestStats(nextBest);
    }, 0);
    return () => window.clearTimeout(tid);
  }, [run, hydrated, view]);

  const activeBoss: BossBlindId | null =
    run.blind === "boss" && (run.phase === "playing" || run.phase === "round_eval" || run.phase === "blind_select")
      ? getActiveBoss(run)
      : null;

  const playedIdSet = useMemo(() => new Set(playedCards.map((c) => c.id)), [playedCards]);

  const visibleHand = useMemo(
    () =>
      run.hand
        .filter((c) => !isScoring || !playedIdSet.has(c.id))
        .map((c) => ({
          ...c,
          debuffed: isCardDebuffedByBoss(c, activeBoss, run.playedCardIdsThisAnte),
        })),
    [run.hand, activeBoss, run.playedCardIdsThisAnte, isScoring, playedIdSet],
  );

  const selectedCards = useMemo(
    () => visibleHand.filter((c) => selectedIds.includes(c.id)),
    [visibleHand, selectedIds],
  );

  const previewEval = useMemo(() => {
    if (isScoring || run.phase !== "playing" || !selectedCards.length || selectedCards.some((c) => c.faceDown)) return null;
    return evaluateSelection({
      playedCards: selectedCards, jokers: run.jokers, handLevels: run.handLevels, bossBlind: activeBoss,
    });
  }, [isScoring, run.phase, selectedCards, run.jokers, run.handLevels, activeBoss]);

  const previewId = previewEval?.hand.handId;
  const blocked = previewId && (
    (activeBoss === "the_eye" && run.roundHands.includes(previewId)) ||
    (activeBoss === "the_mouth" && run.roundHands.length > 0 && run.roundHands[0] !== previewId)
  );
  const psychicMiss = activeBoss === "the_psychic" && selectedCards.length > 0 && selectedCards.length < 5;
  const scoringIds = new Set(previewEval?.hand.scoringCards.filter((c) => !c.debuffed).map((c) => c.id));
  const selectionHint = isScoring || !selectedCards.length ? null
    : blocked ? activeBoss === "the_eye" ? "The Eye · Repeat scores 0" : `The Mouth · Play ${HAND_TABLE[run.roundHands[0]].name} or score 0`
    : psychicMiss ? "The Psychic · Play 5 cards or score 0"
    : !previewEval ? "Face-down cards · Hand hidden"
    : activeBoss === "the_ox" && previewId === run.oxHandId ? "The Ox · Bank resets to $0"
    : activeBoss === "the_tooth" ? `The Tooth · −$${Math.min(run.money, selectedCards.length)}`
    : `Scoring cards · ${scoringIds.size}/${selectedCards.length}${forcedId ? " · Locked card required" : ""}`;

  const toggleCard = useCallback(
    (cardId: string) => {
      if (isScoring || run.phase !== "playing" || cardId === forcedId) return;
      const removing = selectedIds.includes(cardId);
      if (!removing && selectedIds.length >= 5) {
        if (soundOn) highcardAudio.error();
        return;
      }
      if (soundOn) highcardAudio.select(!removing);
      const remaining = selectedIds.filter((id) => id !== forcedId && id !== cardId);
      setStatusBanner(null);
      setSelectedIds(removing ? remaining : [...remaining, cardId]);
    },
    [isScoring, run.phase, soundOn, forcedId, selectedIds],
  );

  const handleSort = useCallback((mode: "rank" | "suit") => {
    setSortMode(mode);
    setRun((prev) => ({ ...prev, hand: sortCards(prev.hand, mode) }));
    if (soundOn) highcardAudio.sort();
  }, [soundOn]);

  const handleMoveSelected = useCallback((direction: -1 | 1) => {
    if (selectedIds.length !== 1) return;
    const id = selectedIds[0];
    setRun((prev) => {
      const idx = prev.hand.findIndex((card) => card.id === id);
      if (idx < 0) return prev;
      const target = idx + direction;
      if (target < 0 || target >= prev.hand.length) return prev;
      return reorderHand(prev, idx, target);
    });
    if (soundOn) highcardAudio.reorder();
  }, [selectedIds, soundOn]);

  const handleDiscard = useCallback(() => {
    if (isScoring || run.phase !== "playing" || selectedIds.length === 0 || run.discardsRemaining <= 0) {
      if (soundOn) highcardAudio.error();
      return;
    }
    const next = discardSelected(run, selectedIds);
    if (next === run) {
      if (soundOn) highcardAudio.error();
      return;
    }
    setStatusBanner(null);
    if (soundOn) highcardAudio.discard();
    setRun({ ...next, hand: sortCards(next.hand, sortMode) });
    setSelectedIds([]);
  }, [isScoring, run, selectedIds, soundOn, sortMode]);

  const handlePlayHand = useCallback(() => {
    if (isScoring || run.phase !== "playing" || selectedIds.length === 0 || run.handsRemaining <= 0) {
      if (soundOn) highcardAudio.error();
      return;
    }

    const chosen = visibleHand
      .filter((c) => selectedIds.includes(c.id))
      .map((c) => (c.faceDown ? { ...c, faceDown: false } : c));
    const next = playSelectedHand(run, selectedIds);
    if (next === run || !next.lastScoreResult) {
      setStatusBanner(
        activeBoss === "the_eye" || activeBoss === "the_mouth"
          ? `${BOSS_BLINDS[activeBoss].name} blocked that hand type!`
          : "Cannot play that hand.",
      );
      if (soundOn) highcardAudio.error();
      return;
    }

    const result = next.lastScoreResult;
    setStatusBanner(result.notAllowed ? result.steps[0]?.label ?? "Not Allowed" : null);
    setScoringHand(true);
    setPlayedCards(chosen);
    setScoringCardIds(new Set(result.hand.scoringCards.map((c) => c.id)));
    setDisplayHandLabel(result.notAllowed ? result.hand.name : `${result.hand.name} Lv.${result.level}`);
    setDisplayChips(result.baseChips);
    setDisplayMult(result.baseMult);
    setCardPopups({});
    setJokerPopups({});
    if (soundOn) highcardAudio.play();

    const stepDelay = Math.max(95, Math.round(350 / speed));
    let elapsed = Math.round(170 / speed);

    const toneForStep = (step: ScoreStep): LocalPopup["tone"] => {
      if (step.kind === "chips") return "chips";
      if (step.kind === "mult") return "mult";
      if (step.kind === "x_mult") return "xmult";
      if (step.kind === "money") return "money";
      if (step.kind === "retrigger") return "retrigger";
      return "bad";
    };

    const labelForStep = (step: ScoreStep): string => {
      if (step.kind === "chips") return `+${step.value}`;
      if (step.kind === "mult") return `+${step.value}`;
      if (step.kind === "x_mult") return `X${step.value}`;
      if (step.kind === "money") return `+$${step.value}`;
      if (step.kind === "retrigger") return "Again!";
      if (step.kind === "debuffed") return "Debuffed";
      if (step.kind === "shatter") return "Shattered!";
      return step.label;
    };

    result.steps.forEach((step, idx) => {
      if (step.kind === "base") return;
      const tid = window.setTimeout(() => {
        setDisplayChips(step.chipsAfter);
        setDisplayMult(step.multAfter);
        const pop: LocalPopup = { label: labelForStep(step), tone: toneForStep(step) };

        if (step.source === "card") {
          setCardPopups({ [step.sourceId]: pop });
        } else if (step.source === "held") {
          if (liveJokersRef.current.some((j) => j.instanceId === step.sourceId)) {
            setJokerPopups({ [step.sourceId]: pop });
          } else {
            setCardPopups({ [step.sourceId]: pop });
          }
        } else if (step.source === "joker") {
          setJokerPopups({ [step.sourceId]: pop });
        } else if (step.source === "boss") {
          setStatusBanner(step.label);
        }

        if (soundOn) {
          if (step.kind === "chips") highcardAudio.chip(idx);
          else if (step.kind === "mult") highcardAudio.mult(idx);
          else if (step.kind === "x_mult") {
            highcardAudio.xMult(idx);
            setShaking(true);
            setBurstTone("mult");
            setBurstKey((k) => k + 1);
            window.setTimeout(() => setShaking(false), 240);
          } else if (step.kind === "retrigger") highcardAudio.retrigger();
          else if (step.kind === "shatter") {
            highcardAudio.shatter();
            setShaking(true);
            setBurstTone("glass");
            setBurstKey((k) => k + 1);
            window.setTimeout(() => setShaking(false), 240);
          }
        }
      }, elapsed);
      timerIds.current.push(tid);
      elapsed += stepDelay;
    });

    const endId = window.setTimeout(() => {
      setCardPopups({});
      setJokerPopups({});
      setPlayedCards([]);
      setScoringCardIds(new Set());
      setSelectedIds([]);
      setScoringHand(false);
      setDisplayHandLabel(null);
      setDisplayChips(0);
      setDisplayMult(0);

      // Preserve player's live drag order while keeping updated Joker fields (faceDown: false, Egg sellValue, Rocket counter) from `next.jokers`.
      const nextJokerById = new Map(next.jokers.map((j) => [j.instanceId, j]));
      const orderedNext = liveJokersRef.current
        .map((j) => nextJokerById.get(j.instanceId))
        .filter((j): j is NonNullable<typeof j> => Boolean(j));
      const finalJokers = orderedNext.length === next.jokers.length ? orderedNext : next.jokers;

      if (next.phase === "round_eval") {
        const evaluated = applyEndOfRoundWithJokers(next, finalJokers, result.hand.handId);
        const eorSteps = evaluated.endOfRoundSteps ?? [];
        const preGoldMoney = evaluated.money - (evaluated.endOfRoundGoldPaid ?? 0);

        if (eorSteps.length > 0) {
          // Run separate animated left-to-right held-in-hand pass before showing Blind Defeated!
          // Persist the settled run. Only the bank display animates.
          setAnimatedBank(preGoldMoney);
          setStatusBanner("End of round · Held in hand");
          setRun(evaluated);
          let eorElapsed = Math.round(180 / speed);
          let runningMoney = preGoldMoney;
          const eorDelay = Math.max(120, Math.round(360 / speed));

          eorSteps.forEach((step) => {
            const tid = window.setTimeout(() => {
              if (step.kind === "gold") {
                runningMoney += step.value;
                setAnimatedBank(runningMoney);
                setCardPopups({ [step.cardId]: { label: step.label, tone: "money" } });
                if (soundOn) highcardAudio.cashout();
              } else if (step.kind === "blue_seal") {
                setCardPopups({ [step.cardId]: { label: step.label, tone: "chips" } });
                if (soundOn) highcardAudio.planet();
              } else if (step.kind === "retrigger") {
                setCardPopups({ [step.cardId]: { label: step.label, tone: "retrigger" } });
                if (soundOn) highcardAudio.retrigger();
              }
            }, eorElapsed);
            timerIds.current.push(tid);
            eorElapsed += eorDelay;
          });

          const finishEorId = window.setTimeout(() => {
            setCardPopups({});
            setAnimatedBank(null);
            if (soundOn) highcardAudio.roundClear();
            setBurstTone("gold");
            setBurstKey((k) => k + 1);
            const extinctNote = !run.grosMichelExtinct && next.grosMichelExtinct ? " · Gros Michel Extinct!" : "";
            setStatusBanner(`+${formatScore(result.total)} · Blind Defeated!${extinctNote}`);
          }, eorElapsed + Math.round(220 / speed));
          timerIds.current.push(finishEorId);
          return;
        }

        setRun({ ...evaluated, jokers: finalJokers });
      } else {
        setRun(
          next.phase === "playing"
            ? { ...next, jokers: finalJokers, hand: sortCards(next.hand, sortMode) }
            : { ...next, jokers: finalJokers },
        );
      }

      if (result.total > 0 && !result.notAllowed) {
        const flashKey = Date.now();
        const defeated = next.phase === "round_eval" || next.phase === "victory";
        setScoreFlash({ key: flashKey, total: result.total, defeated });
        const clearFlashId = window.setTimeout(() => {
          setScoreFlash((prev) => (prev?.key === flashKey ? null : prev));
        }, defeated ? 1150 : 850);
        timerIds.current.push(clearFlashId);
      }

      if (next.phase === "round_eval" || next.phase === "victory") {
        if (soundOn) highcardAudio.roundClear();
        setBurstTone("gold");
        setBurstKey((k) => k + 1);
        const extinctNote = !run.grosMichelExtinct && next.grosMichelExtinct ? " · Gros Michel Extinct!" : "";
        setStatusBanner(`+${formatScore(result.total)} · Blind Defeated!${extinctNote}`);
      } else if (result.total >= 5000 && soundOn) {
        highcardAudio.bigHit();
        setBurstTone("mult");
        setBurstKey((k) => k + 1);
        setStatusBanner(`+${formatScore(result.total)}`);
      } else if (next.phase === "game_over") {
        if (soundOn) highcardAudio.error();
      } else {
        setStatusBanner(`+${formatScore(result.total)}`);
      }
    }, elapsed + Math.round(260 / speed));

    timerIds.current.push(endId);
  }, [isScoring, run, selectedIds, visibleHand, activeBoss, soundOn, speed, sortMode]);

  const handleUseConsumable = (item: ConsumableOffer) => {
    if (isScoring) return;
    if (item.kind === "planet") {
      const next = applyPlanetCard(run, item.handId, item.id);
      if (next === run) {
        if (soundOn) highcardAudio.error();
        if (item.secret && !run.handCounts[item.handId]) {
          setStatusBanner("Play that secret hand first to unlock it.");
        } else {
          setStatusBanner(`Cannot use ${item.name} right now.`);
        }
        return;
      }
      setRun(next);
      setStatusBanner(`${item.name}: ${HAND_TABLE[item.handId].name} Lv.${next.handLevels[item.handId]}!`);
      if (soundOn) highcardAudio.planet();
      return;
    }

    if (item.kind === "spectral") {
      const inPack = Boolean(openPack?.packCards?.length);
      const targetPool = inPack && openPack?.packSelectedIds?.length ? openPack.packSelectedIds : selectedIds;
      const packCardIds = inPack ? openPack!.packCards!.map((c) => c.id) : undefined;
      const beforeAllIds = inPack
        ? new Set([...run.hand, ...run.drawPile, ...run.discardPile].map((c) => c.id))
        : null;
      const next = applySpectralEffect(run, item.spectralId, targetPool, item.id, packCardIds);
      if (next === run) {
        if (soundOn) highcardAudio.error();
        setStatusBanner(`Cannot use ${item.name} right now (select a card or free a Joker slot).`);
        return;
      }
      setRun(next);
      setSelectedIds([]);
      if (inPack && beforeAllIds && openPack?.packCards) {
        const diff = computePackCardDiffWithAdded(beforeAllIds, openPack.packCards, next);
        const kept = diff.cards.filter((c) => !diff.destroyedIds.includes(c.id));
        setOpenPack((prev) =>
          prev
            ? { ...prev, packCards: kept, packSelectedIds: [] }
            : prev,
        );
      }
      setStatusBanner(next.lastSpectralSummary ? `${item.name}: ${next.lastSpectralSummary}` : `Used ${item.name}!`);
      if (soundOn) highcardAudio.tarot();
      return;
    }

    const inPack = Boolean(openPack?.packCards?.length);
    const activeTargetIds = inPack && openPack?.packSelectedIds?.length ? openPack.packSelectedIds : selectedIds;
    const beforeAllIds = inPack
      ? new Set([...run.hand, ...run.drawPile, ...run.discardPile].map((c) => c.id))
      : null;
    const next = applyTarotCard(run, item.id, activeTargetIds, inPack ? { allowAnyPile: true } : undefined);
    if (next === run) {
      if (soundOn) highcardAudio.error();
      const { effect } = item;
      if (
        effect.kind === "enhance" ||
        effect.kind === "suit" ||
        effect.kind === "rank_up" ||
        effect.kind === "copy" ||
        effect.kind === "destroy"
      ) {
        if (run.phase !== "playing" && !inPack) {
          setStatusBanner(`Enter a blind and select cards to use ${item.name}.`);
          return;
        }
        const maxCards = effect.kind === "copy" ? 2 : effect.maxCards;
        if (effect.kind === "copy" && activeTargetIds.length !== 2) {
          setStatusBanner(`${item.name}: select exactly 2 cards (left becomes right).`);
          return;
        }
        if (activeTargetIds.length === 0) {
          setStatusBanner(`${item.name}: select 1–${maxCards} card${maxCards > 1 ? "s" : ""} first.`);
          return;
        }
        if (activeTargetIds.length > maxCards) {
          setStatusBanner(`${item.name}: select at most ${maxCards} card${maxCards > 1 ? "s" : ""}.`);
          return;
        }
      }
      setStatusBanner(getTarotHint(item, run.lastUsedConsumable));
      return;
    }
    setRun(next);
    setSelectedIds([]);
    if (inPack && beforeAllIds && openPack?.packCards) {
      const diff = computePackCardDiffWithAdded(beforeAllIds, openPack.packCards, next);
      const kept = diff.cards.filter((c) => !diff.destroyedIds.includes(c.id));
      setOpenPack((prev) =>
        prev
          ? { ...prev, packCards: kept, packSelectedIds: [] }
          : prev,
      );
    }
    setStatusBanner(
      next.lastTarotSummary
        ? `${item.name}: ${next.lastTarotSummary}`
        : item.effect.kind === "enhance"
          ? `${item.name}: ${activeTargetIds.length} card${activeTargetIds.length > 1 ? "s" : ""} → ${item.effect.enhancement}!`
          : `Used ${item.name}!`,
    );
    if (soundOn) highcardAudio.tarot();
  };

  const startNewRun = (customSeed?: string) => {
    clearTimers();
    const trimmed = (customSeed ?? "").trim().toUpperCase().slice(0, 16);
    const isSeeded = trimmed.length > 0;
    const cleanedSeed = trimmed || generateRunSeed();
    const fresh = createRun(cleanedSeed, { deck: selectedDeck, stake: selectedStake, seeded: isSeeded });
    setSelectedIds([]);
    setPlayedCards([]);
    setCardPopups({});
    setJokerPopups({});
    setStatusBanner(null);
    setDisplayChips(0);
    setDisplayMult(0);
    setDisplayHandLabel(null);
    setScoringHand(false);
    setAnimatedBank(null);
    setScoreFlash(null);
    setRun(fresh);
    victoryRecordedSeedRef.current = null;
    setBoughtPacks(new Set());
    setOpenPack(null);
    setPackMinimized(false);
    setHasSavedRun(true);
    saveRunState(fresh);
    if (!isSeeded) {
      setBestStats(recordRunProgress(fresh, { isNewRun: true }));
    }
    setView("game");
    if (soundOn) highcardAudio.play();
  };

  const handleRestart = () => {
    startNewRun(seedInput);
  };

  const handleTitlePlay = () => {
    if (!hasSavedRun && bestStats.runsPlayed === 0 && !tutorialAnswered.current && !hasAnsweredTutorial()) {
      setTutorial("first-play");
    } else {
      startNewRun(seedInput);
    }
  };

  const markTutorialAnswered = () => {
    tutorialAnswered.current = true;
    rememberTutorialAnswer();
  };

  // Keyboard shortcuts during play
  useEffect(() => {
    if (view !== "game") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === "Escape") {
        if (confirmNewRun) { setConfirmNewRun(false); return; }
        if (showSettings) { setShowSettings(false); return; }
        if (showLeaderboard) { setShowLeaderboard(false); return; }
        if (showCollection) { setShowCollection(false); return; }
        if (showDeck) { setShowDeck(false); return; }
        if (showInfo) { setShowInfo(false); return; }
        if (openPack && !packMinimized) { setPackMinimized(true); return; }
      }
      if (run.phase !== "playing" || isScoring || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (showInfo || showDeck || showCollection || showSettings || showLeaderboard || confirmNewRun || (openPack && !packMinimized)) return;
      if (e.key >= "1" && e.key <= "8") {
        const idx = Number(e.key) - 1;
        if (visibleHand[idx]) toggleCard(visibleHand[idx].id);
      } else if (e.key === "d" || e.key === "D") {
        handleDiscard();
      } else if (e.key === "r" || e.key === "R") {
        handleSort("rank");
      } else if (e.key === "s" || e.key === "S") {
        handleSort("suit");
      } else if (e.key === "Enter" || e.key === " ") {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handlePlayHand();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, run.phase, isScoring, visibleHand, selectedIds.length, showInfo, showDeck, showCollection, showSettings, showLeaderboard, confirmNewRun, openPack, packMinimized, toggleCard, handleDiscard, handleSort, handlePlayHand]);

  const blindLabel =
    run.blind === "small"
      ? "Small Blind"
      : run.blind === "big"
        ? "Big Blind"
        : BOSS_BLINDS[run.bossBlind].name;

  const shownChips = isScoring ? displayChips : blocked || psychicMiss ? 0 : previewEval?.chips ?? 0;
  const shownMult = isScoring ? displayMult : blocked || psychicMiss ? 0 : previewEval?.mult ?? 0;
  const shownLabel = isScoring
    ? displayHandLabel
    : previewEval
      ? `${previewEval.hand.name} Lv.${previewEval.level}`
      : run.phase === "shop"
        ? "Shop"
        : run.phase === "blind_select"
          ? "Choose Blind"
          : selectedCards.length ? "Hidden hand" : "Select 1–5 cards";

  const shopPacks = useMemo(
    () =>
      run.phase === "shop"
        ? run.shop?.packs ??
          rollShopPacks(`${run.seed}-${run.ante}-${run.blind}-packs`, {
            discount: ownedVouchers.includes("clearance_sale") ? 0.25 : 0,
          })
        : [],
    [run.phase, run.shop?.packs, run.seed, run.ante, run.blind, ownedVouchers],
  );

  const anteVoucher = useMemo(() => {
    if (run.phase !== "shop") return null;
    if (run.shopVoucher === null) return null;
    if (run.shopVoucher && !ownedVouchers.includes(run.shopVoucher) && VOUCHER_DEFS[run.shopVoucher]) {
      return VOUCHER_DEFS[run.shopVoucher];
    }
    if (run.shopVoucher === undefined) {
      return rollAnteVoucher(run.seed, run.ante, ownedVouchers);
    }
    return null;
  }, [run.phase, run.shopVoucher, run.seed, run.ante, ownedVouchers]);

  const launchPack = (pack: PackOffer, state: RunState) => {
    const mostPlayedHand = getOxPenalizedHands(state.handCounts)[0] ?? "high_card";
    const choices = rollPackChoices(
      `${state.seed}-${state.ante}-${state.blind}-${pack.id}`,
      pack.kind,
      {
        choiceCount: pack.choiceCount,
        playedHands: Object.keys(state.handCounts) as HandId[],
        mostPlayedHand,
        ownedJokers: state.jokers.map((joker) => joker.id),
        ownedConsumables: state.consumables,
        vouchers: state.ownedVouchers,
        grosMichelExtinct: state.grosMichelExtinct,
        stake: state.stake,
        showman: state.jokers.some((j) => !j.disabled && j.id === "showman"),
      },
    );
    const packRng = createSeededRng(JSON.stringify([state.seed, state.ante, state.blind, pack.id, "hand"]));
    const packCards =
      pack.kind === "arcana" || pack.kind === "spectral"
        ? shuffle([...state.hand, ...state.drawPile, ...state.discardPile], packRng).slice(0, getMaxHandSize(state))
        : undefined;
    setOpenPack({ offer: pack, choices, picksRemaining: pack.pickCount ?? 1, packCards, packSelectedIds: [] });
    setPackMinimized(false);
    if (soundOn) highcardAudio.packTear();
  };

  const closePackAndCheckQueue = (currentState: RunState) => {
    if (currentState.pendingTagPacks && currentState.pendingTagPacks.length > 0) {
      const [nextPack] = currentState.pendingTagPacks;
      const shifted = shiftPendingTagPack(currentState);
      setRun(shifted);
      launchPack(nextPack, shifted);
      return;
    }
    setOpenPack(null);
    setPackMinimized(false);
  };

  const handleOpenPack = (pack: PackOffer) => {
    if (openPack) {
      setStatusBanner(`Finish or skip ${openPack.offer.name} first.`);
      return;
    }
    const cost = pack.cost;
    const alreadyOpened = boughtPacks.has(pack.id) || (run.shop?.openedPackIds?.includes(pack.id) ?? false);
    if (run.money < cost || alreadyOpened) return;
    const nextRun = markPackOpened(run, pack.id, cost);
    if (nextRun === run) return;
    setRun(nextRun);
    setBoughtPacks((prev) => new Set([...prev, pack.id]));
    launchPack(pack, nextRun);
  };

  const handlePickPackChoice = (choice: ShopOffer | Card) => {
    if ("rank" in choice) {
      const totalCards = run.drawPile.length + run.hand.length + run.discardPile.length;
      const uniqueCard: Card = {
        ...choice,
        id: `${choice.suit}-${choice.rank}-std-${run.ante}-${totalCards + 1}`,
      };
      const next = addCardToDeck(run, uniqueCard);
      setRun(next);
      setStatusBanner(`Added ${formatRank(choice.rank)} of ${choice.suit} to deck!`);
      if ((openPack?.picksRemaining ?? 1) > 1) {
        setOpenPack((prev) => prev ? { ...prev, picksRemaining: prev.picksRemaining - 1, choices: prev.choices.filter((c) => c !== choice) } : prev);
      } else {
        closePackAndCheckQueue(next);
      }
      if (soundOn) highcardAudio.roundClear();
      return;
    }
    if (choice.kind === "joker") {
      if (choice.edition !== "negative" && run.jokers.length >= getMaxJokers(run)) {
        setStatusBanner(`Joker slots full (${getMaxJokers(run)}/${getMaxJokers(run)}). Minimize pack to sell a Joker.`);
        if (soundOn) highcardAudio.error();
        return;
      }
      const next: RunState = {
        ...run,
        jokers: [
          ...run.jokers,
          {
            instanceId: `pk-${run.ante}-${run.blind}-${run.jokers.length}-${choice.id}`,
            id: choice.jokerId,
            edition: choice.edition,
            sellValue: choice.rental ? 1 : Math.max(1, Math.floor(choice.cost / 2)),
            ...(choice.eternal ? { eternal: true } : {}),
            ...(choice.perishable ? { perishable: true, perishTally: choice.perishTally ?? 5 } : {}),
            ...(choice.rental ? { rental: true } : {}),
          },
        ],
      };
      setRun(next);
      setStatusBanner(`Added ${choice.name}!`);
      if ((openPack?.picksRemaining ?? 1) > 1) {
        setOpenPack((prev) => prev ? { ...prev, picksRemaining: prev.picksRemaining - 1, choices: prev.choices.filter((c) => c !== choice) } : prev);
      } else {
        closePackAndCheckQueue(next);
      }
      if (soundOn) highcardAudio.roundClear();
      return;
    }
    if (choice.kind === "planet") {
      const next = applyPackPlanet(run, choice.handId, choice);
      setRun(next);
      if (!run.isSeeded) {
        setCollection((prev) => {
          const updated = discoverPlanet(prev, choice.handId);
          saveCollection(updated);
          return updated;
        });
      }
      setStatusBanner(`${choice.name}: ${HAND_TABLE[choice.handId].name} leveled up!`);
      if ((openPack?.picksRemaining ?? 1) > 1) {
        setOpenPack((prev) => prev ? { ...prev, picksRemaining: prev.picksRemaining - 1, choices: prev.choices.filter((c) => c !== choice) } : prev);
      } else {
        closePackAndCheckQueue(next);
      }
      if (soundOn) highcardAudio.roundClear();
      return;
    }
    if (choice.kind === "spectral") {
      const beforePackCards = openPack?.packCards ?? [];
      const beforeAllIds = new Set([...run.hand, ...run.drawPile, ...run.discardPile].map((c) => c.id));
      const targetIds = openPack?.packSelectedIds ?? [];
      const packCardIds = beforePackCards.map((c) => c.id);
      const next = applySpectralEffect(run, choice.spectralId, targetIds, undefined, packCardIds);
      if (next === run) {
        setStatusBanner(`${choice.name}: select a target card or free a Joker slot first.`);
        if (soundOn) highcardAudio.error();
        return;
      }
      setRun(next);
      if (!run.isSeeded) {
        setCollection((prev) => {
          const updated = discoverSpectral(prev, choice.spectralId as Parameters<typeof discoverSpectral>[1]);
          saveCollection(updated);
          return updated;
        });
      }
      const diff = computePackCardDiffWithAdded(beforeAllIds, beforePackCards, next);
      const summary = next.lastSpectralSummary ?? `Used ${choice.name}!`;
      setStatusBanner(`${choice.name}: ${summary}`);
      setOpenPack((prev) =>
        prev
          ? {
              ...prev,
              picksRemaining: Math.max(0, prev.picksRemaining - 1),
              choices: prev.choices.filter((c) => c !== choice),
              packSelectedIds: [],
              result: {
                title: choice.name,
                summary,
                cards: diff.cards,
                addedIds: diff.addedIds,
                modifiedIds: diff.modifiedIds,
                destroyedIds: diff.destroyedIds,
              },
            }
          : prev,
      );
      if (soundOn) highcardAudio.tarot();
      return;
    }
    if (choice.kind === "tarot") {
      const beforePackCards = openPack?.packCards ?? [];
      const beforeAllIds = new Set([...run.hand, ...run.drawPile, ...run.discardPile].map((c) => c.id));
      const targetIds = openPack?.packSelectedIds ?? [];
      const next = applyTarotCard(run, choice, targetIds, { allowAnyPile: true });
      if (next === run) {
        const { effect } = choice;
        if (
          effect.kind === "enhance" ||
          effect.kind === "suit" ||
          effect.kind === "rank_up" ||
          effect.kind === "copy" ||
          effect.kind === "destroy"
        ) {
          const maxCards = effect.kind === "copy" ? 2 : effect.maxCards;
          if (effect.kind === "copy" && targetIds.length !== 2) {
            setStatusBanner(`${choice.name}: select exactly 2 cards first (left becomes right).`);
          } else if (targetIds.length === 0) {
            setStatusBanner(`${choice.name}: select 1–${maxCards} card${maxCards > 1 ? "s" : ""} first.`);
          } else if (targetIds.length > maxCards) {
            setStatusBanner(`${choice.name}: select at most ${maxCards} card${maxCards > 1 ? "s" : ""}.`);
          } else {
            setStatusBanner(getTarotHint(choice, run.lastUsedConsumable));
          }
        } else {
          setStatusBanner(`${choice.name}: could not apply (check available slots).`);
        }
        if (soundOn) highcardAudio.error();
        return;
      }
      setRun(next);
      if (!run.isSeeded) {
        setCollection((prev) => {
          const updated = discoverTarot(prev, choice.tarotId);
          saveCollection(updated);
          return updated;
        });
      }
      const diff = computePackCardDiffWithAdded(beforeAllIds, beforePackCards, next);
      const summary = next.lastTarotSummary ?? `Used ${choice.name}!`;
      setStatusBanner(`${choice.name}: ${summary}`);
      setOpenPack((prev) =>
        prev
          ? {
              ...prev,
              picksRemaining: Math.max(0, prev.picksRemaining - 1),
              choices: prev.choices.filter((c) => c !== choice),
              packSelectedIds: [],
              result: {
                title: choice.name,
                summary,
                cards: diff.cards,
                addedIds: diff.addedIds,
                modifiedIds: diff.modifiedIds,
                destroyedIds: diff.destroyedIds,
              },
            }
          : prev,
      );
      if (soundOn) highcardAudio.tarot();
    }
  };

  const voucherPrice = anteVoucher ? applyVoucherDiscount(anteVoucher.cost, ownedVouchers) : 0;
  const handleBuyVoucher = () => {
    if (!anteVoucher) return;
    if (run.money < voucherPrice) return;
    const next = buyVoucher(run, anteVoucher.id);
    if (next === run) return;
    setRun(next);
    setStatusBanner(`Voucher: ${anteVoucher.name}!`);
    if (soundOn) highcardAudio.voucher();
  };

  const rerollPrice = run.shop
    ? run.freeRerolls > 0
      ? 0
      : getRerollCost(run.shop.paidRerolls, getRerollDiscount(run), run.shop.d6Active ? 0 : 5)
    : 5;

  const updateAudio = (nextSfx: number, nextMusic: number) => {
    setSfxVol(nextSfx);
    setMusicVol(nextMusic);
    setSoundOn(nextSfx > 0);
    highcardAudio.setSfxVolume(nextSfx / 100);
    highcardAudio.setMusicVolume(nextMusic / 100);
    try {
      window.localStorage.setItem(
        "barron47-highcard-audio-v1",
        JSON.stringify({ sfx: nextSfx, music: nextMusic }),
      );
    } catch {
      // ignore storage errors
    }
  };

  const applyUiScale = (next: number) => {
    const clamped = Math.round(Math.max(0.7, Math.min(1.5, next)) * 100) / 100;
    setUiScale(clamped);
    try {
      window.localStorage.setItem("barron47-highcard-ui-scale", String(clamped));
    } catch {
      // ignore storage errors
    }
  };

  const isAdmin = accountUser?.role === "admin";

  const handleGodUnlockAll = () => {
    const unlocked: HighcardCollection = {
      discoveredJokers: Object.keys(JOKER_DEFS) as JokerId[],
      discoveredPlanets: PLANET_DEFS.map((p) => p.handId),
      discoveredTarots: TAROT_DEFS.map((t) => t.tarotId),
      unlockedAchievements: ACHIEVEMENTS.map((a) => a.id),
      maxMoney: Math.max(collection.maxMoney, 100),
      maxHandScore: Math.max(collection.maxHandScore, 100000),
      maxAnte: Math.max(collection.maxAnte, 10),
      wins: Math.max(collection.wins, 1),
    };
    setCollection(unlocked);
    saveCollection(unlocked);
    setStatusBanner(`God Mode: Unlocked all ${Object.keys(JOKER_DEFS).length + PLANET_DEFS.length + TAROT_DEFS.length} items & ${ACHIEVEMENTS.length} badges!`);
  };

  const handleGodResetCollection = () => {
    const empty: HighcardCollection = {
      discoveredJokers: [],
      discoveredPlanets: [],
      discoveredTarots: [],
      unlockedAchievements: [],
      maxMoney: 0,
      maxHandScore: 0,
      maxAnte: 0,
      wins: 0,
    };
    setCollection(empty);
    saveCollection(empty);
    setStatusBanner("God Mode: Collection reset.");
  };

  const renderSettingsModal = () =>
    showSettings ? (
      <div className="hc-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowSettings(false)}>
        <div className="hc-modal" style={{ maxWidth: "420px" }} onClick={(e) => e.stopPropagation()}>
          <div className="hc-modal-head">
            <strong>Settings</strong>
            <button type="button" className="hc-btn-sub" onClick={() => setShowSettings(false)}>
              Close
            </button>
          </div>

          <div className="hc-settings-group">
            <span className="hc-settings-label">UI Scale · Auto ({Math.round(autoFitScale * uiScale * 100)}%)</span>
            <input
              type="range"
              min={70}
              max={150}
              step={5}
              value={Math.round(uiScale * 100)}
              onChange={(e) => applyUiScale(Number(e.target.value) / 100)}
              className="hc-scale-range"
              aria-label="UI Scale multiplier"
            />
          </div>

          <div className="hc-settings-group">
            <span className="hc-settings-label">Sound Effects · {sfxVol}%</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={sfxVol}
              onChange={(e) => updateAudio(Number(e.target.value), musicVol)}
              className="hc-scale-range"
              aria-label="Sound Effects Volume"
            />
            <span className="hc-settings-label">Music · {musicVol}%</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={musicVol}
              onChange={(e) => {
                const nextMusic = Number(e.target.value);
                updateAudio(sfxVol, nextMusic);
                if (nextMusic > 0) highcardAudio.startMusic();
              }}
              className="hc-scale-range"
              aria-label="Music Volume"
            />
          </div>

          <div className="hc-settings-group">
            <span className="hc-settings-label">Game Speed</span>
            <div className="hc-coll-tabs">
              {([1, 2, 4] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  className={`hc-coll-tab${speed === spd ? " active" : ""}`}
                  onClick={() => setSpeed(spd)}
                >
                  {spd}×
                </button>
              ))}
            </div>
          </div>

          {isAdmin && (
            <div className="hc-settings-group hc-god-panel">
              <span className="hc-settings-label" style={{ color: "#f3c158" }}>
                Admin God Mode
              </span>
              <div className="hc-god-grid">
                <button type="button" className="hc-btn-play sm" onClick={handleGodUnlockAll}>
                  Unlock All ({Object.keys(JOKER_DEFS).length + PLANET_DEFS.length + TAROT_DEFS.length}/{Object.keys(JOKER_DEFS).length + PLANET_DEFS.length + TAROT_DEFS.length})
                </button>
                <button type="button" className="hc-btn-sub" onClick={handleGodResetCollection}>
                  Reset Collection
                </button>
                <button
                  type="button"
                  className="hc-btn-sub"
                  onClick={() => setRun((prev) => ({ ...prev, money: prev.money + 100 }))}
                >
                  +$100 Money
                </button>
                <button
                  type="button"
                  className="hc-btn-sub"
                  onClick={() =>
                    setRun((prev) =>
                      prev.phase === "playing"
                        ? { ...prev, roundScore: Math.max(prev.roundScore, prev.target) }
                        : prev,
                    )
                  }
                >
                  Set Target Score
                </button>
                <button
                  type="button"
                  className="hc-btn-sub"
                  onClick={() => {
                    const keys = Object.keys(JOKER_DEFS) as JokerId[];
                    const id = keys[Math.floor(Math.random() * keys.length)];
                    setRun((prev) => ({
                      ...prev,
                      jokers: [
                        ...prev.jokers,
                        {
                          instanceId: `god-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                          id,
                          edition: "polychrome",
                          sellValue: 5,
                        },
                      ],
                    }));
                  }}
                >
                  + Poly Joker
                </button>
                <button
                  type="button"
                  className="hc-btn-sub"
                  onClick={() => {
                    setShowSettings(false);
                    setShowCollection(true);
                  }}
                >
                  Open Collection
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    ) : null;

  const renderConfirmModal = () =>
    confirmNewRun ? (
      <div className="hc-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setConfirmNewRun(false)}>
        <div className="hc-modal" style={{ maxWidth: "360px", textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
          <div className="hc-modal-head">
            <strong>Start New Run?</strong>
          </div>
          <p style={{ margin: 0, color: "#cbd5e1" }}>
            Your current saved run (Ante {run.ante}) will be wiped.
          </p>
          <div className="hc-overlay-actions">
            <button type="button" className="hc-btn-sub" onClick={() => setConfirmNewRun(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="hc-btn-discard"
              onClick={() => {
                setConfirmNewRun(false);
                highcardAudio.startMusic();
                startNewRun(seedInput);
              }}
            >
              Start New Run
            </button>
          </div>
        </div>
      </div>
    ) : null;

  const openLeaderboardModal = () => {
    setShowLeaderboard(true);
    void fetch("/api/highcard/leaderboard", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        const data = raw as { entries?: typeof leaderboard } | null;
        if (Array.isArray(data?.entries)) setLeaderboard(data.entries);
      })
      .catch(() => {});
  };

  const renderLeaderboardModal = () =>
    showLeaderboard ? (
      <div className="hc-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowLeaderboard(false)}>
        <div className="hc-modal" style={{ maxWidth: "540px" }} onClick={(e) => e.stopPropagation()}>
          <div className="hc-modal-head">
            <strong>HIGHCARD Leaderboard · Top 100</strong>
            <button type="button" className="hc-btn-sub" onClick={() => setShowLeaderboard(false)}>
              Close
            </button>
          </div>
          {leaderboard.length === 0 ? (
            <div className="hc-modal-foot" style={{ textAlign: "center", padding: "18px 0" }}>
              No scores yet — sign in and play a run to claim #1!
            </div>
          ) : (
            <div className="hc-hand-table hc-lb-table">
              {leaderboard.map((entry) => {
                const flagUrl = getFlagUrl(entry.flag);
                const nameColors = entry.color ? getContrastBoxColors(entry.color, "#f8fafc") : null;
                return (
                  <div key={entry.id} className="hc-hand-table-row hc-lb-row">
                    <span className="hc-lb-player">
                      <strong className={`hc-lb-rank${entry.rank <= 3 ? " top" : ""}`}>
                        #{entry.rank}
                      </strong>
                      {entry.avatarUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={entry.avatarUrl}
                          alt=""
                          width={20}
                          height={20}
                          className="hc-lb-avatar"
                        />
                      )}
                      {flagUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={flagUrl}
                          alt=""
                          title={entry.flag ? entry.flag.toUpperCase() : undefined}
                          width={16}
                          height={11}
                          className="hc-lb-flag"
                        />
                      )}
                      <a
                        href={`/u/${encodeURIComponent(entry.username)}`}
                        className={`hc-lb-name${nameColors ? " has-color" : ""}`}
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
                      {entry.won && <span className="hc-lb-star" title="Ante 8 Winner">★</span>}
                    </span>
                    <span className="hc-hand-table-nums">
                      <span className="hc-pill hc-pill-chips sm">Ante {entry.bestAnte}</span>
                      <span className="hc-pill hc-pill-mult sm">{entry.highestHand.toLocaleString()}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    ) : null;

  const collProgress = getCollectionProgress(collection);

  const renderCollectionModal = () =>
    showCollection ? (
      <div className="hc-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowCollection(false)}>
        <div className="hc-modal" style={{ maxWidth: "600px" }} onClick={(e) => e.stopPropagation()}>
          <div className="hc-modal-head">
            <strong>Collection · {collProgress.discovered}/{collProgress.total} ({Math.round(collProgress.pct)}%)</strong>
            <button type="button" className="hc-btn-sub" onClick={() => setShowCollection(false)}>
              Close
            </button>
          </div>
          <div className="hc-modal-foot" style={{ marginTop: "-4px" }}>
            {accountUser && !accountUser.isPreview
              ? `Synced to @${accountUser.username}`
              : accountUser?.isPreview
                ? `Preview mode (@${accountUser.username}) · saved locally`
                : "Local only · sign in to sync progress to your account"}
          </div>
          <div className="hc-coll-bar">
            <span style={{ width: `${collProgress.pct}%` }} />
          </div>
          <div className="hc-coll-tabs">
            {(["jokers", "planets", "tarots", "spectrals", "vouchers", "tags", "bosses", "modifiers", "badges"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                className={`hc-coll-tab${collTab === tab ? " active" : ""}`}
                onClick={() => setCollTab(tab)}
              >
                {tab === "jokers"
                  ? `Jokers (${collection.discoveredJokers.length}/${Object.keys(JOKER_DEFS).length})`
                  : tab === "planets"
                    ? `Planets (${collection.discoveredPlanets.length}/${PLANET_DEFS.length})`
                    : tab === "tarots"
                      ? `Tarots (${collection.discoveredTarots.length}/${TAROT_DEFS.length})`
                      : tab === "spectrals"
                        ? `Spectrals (${collection.discoveredSpectrals?.length ?? 0}/${SPECTRAL_DEFS.length})`
                        : tab === "vouchers"
                          ? `Vouchers (${collection.discoveredVouchers?.length ?? 0}/${Object.keys(VOUCHER_DEFS).length})`
                          : tab === "tags"
                            ? `Tags (${Object.keys(TAG_DEFS).length})`
                            : tab === "bosses"
                              ? `Bosses (${Object.keys(BOSS_BLINDS).length})`
                              : tab === "badges"
                                ? `Badges (${collection.unlockedAchievements.length}/${ACHIEVEMENTS.length})`
                                : "Modifiers"}
              </button>
            ))}
          </div>

          {collTab === "jokers" && (
            <div className="hc-coll-grid">
              {(Object.keys(JOKER_DEFS) as JokerId[]).map((jId) => {
                const def = JOKER_DEFS[jId];
                const found = collection.discoveredJokers.includes(jId);
                return (
                  <div key={jId} className={`hc-coll-item${found ? "" : " locked"}`}>
                    <PixelSpriteView sprite={getJokerSprite(jId)} size={28} small locked={!found} />
                    <div className="hc-coll-item-name">{found ? def.name : "???"}</div>
                    <div className="hc-coll-item-desc">{found ? def.description : def.rarity.toUpperCase()}</div>
                  </div>
                );
              })}
            </div>
          )}

          {collTab === "planets" && (
            <div className="hc-coll-grid">
              {PLANET_DEFS.map((p) => {
                const found = collection.discoveredPlanets.includes(p.handId);
                return (
                  <div key={p.handId} className={`hc-coll-item${found ? "" : " locked"}`}>
                    <PixelSpriteView sprite={getPlanetSprite(p.handId)} size={28} small locked={!found} />
                    <div className="hc-coll-item-name">{found ? p.name : "???"}</div>
                    <div className="hc-coll-item-desc">{found ? HAND_TABLE[p.handId].name : "Planet"}</div>
                  </div>
                );
              })}
            </div>
          )}

          {collTab === "tarots" && (
            <div className="hc-coll-grid">
              {TAROT_DEFS.map((t) => {
                const found = collection.discoveredTarots.includes(t.tarotId);
                return (
                  <div key={t.tarotId} className={`hc-coll-item${found ? "" : " locked"}`}>
                    <PixelSpriteView sprite={getTarotSprite(t.tarotId)} size={28} small locked={!found} />
                    <div className="hc-coll-item-name">{found ? t.name : "???"}</div>
                    <div className="hc-coll-item-desc">
                      {found ? getTarotHint({ ...t, kind: "tarot", id: t.tarotId }) : "Tarot"}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {collTab === "badges" && (
            <div className="hc-ach-list">
              {ACHIEVEMENTS.map((ach) => {
                const unlocked = collection.unlockedAchievements.includes(ach.id);
                return (
                  <div key={ach.id} className={`hc-ach-row${unlocked ? " unlocked" : ""}`}>
                    <div>
                      <div className="hc-coll-item-name">{ach.name}</div>
                      <div className="hc-coll-item-desc">{ach.description}</div>
                    </div>
                    <span className="hc-ach-badge">{unlocked ? "UNLOCKED" : "LOCKED"}</span>
                  </div>
                );
              })}
            </div>
          )}

          {collTab === "spectrals" && (
            <div className="hc-coll-grid">
              {SPECTRAL_DEFS.map((s) => {
                const found = collection.discoveredSpectrals?.includes(s.spectralId) ?? false;
                return (
                  <div key={s.spectralId} className={`hc-coll-item${found ? "" : " locked"}`}>
                    <PixelSpriteView sprite={getSpectralSprite(s.spectralId)} size={28} small locked={!found} />
                    <div className="hc-coll-item-name">{found ? s.name : "???"}</div>
                    <div className="hc-coll-item-desc">{found ? s.description : "Spectral"}</div>
                  </div>
                );
              })}
            </div>
          )}

          {collTab === "vouchers" && (
            <div className="hc-coll-grid">
              {Object.values(VOUCHER_DEFS).map((v) => {
                const found = collection.discoveredVouchers?.includes(v.id) ?? false;
                return (
                  <div key={v.id} className={`hc-coll-item${found ? "" : " locked"}`}>
                    <div className="hc-coll-item-name">{found ? v.name : "???"}</div>
                    <div className="hc-coll-item-desc">{found ? `$${v.cost} · ${v.description}` : "Discover by purchasing"}</div>
                  </div>
                );
              })}
            </div>
          )}

          {collTab === "tags" && (
            <div className="hc-coll-grid">
              {Object.values(TAG_DEFS).map((tag) => (
                <div key={tag.id} className="hc-coll-item">
                  <PixelSpriteView sprite={getTagSprite(tag.id)} size={24} small />
                  <div className="hc-coll-item-name">{tag.name}</div>
                  <div className="hc-coll-item-desc">Ante {tag.minAnte}+ · {tag.description}</div>
                </div>
              ))}
            </div>
          )}

          {collTab === "bosses" && (
            <div className="hc-coll-grid">
              {Object.values(BOSS_BLINDS).map((b) => (
                <div key={b.id} className="hc-coll-item">
                  <div className="hc-coll-item-name">{b.name}</div>
                  <div className="hc-coll-item-desc">
                    Ante {b.minAnte}+ · {b.scoreMultiplier}× · {b.description}
                  </div>
                </div>
              ))}
            </div>
          )}

          {collTab === "modifiers" && (
            <div className="hc-ach-list">
              {[
                { name: "Enhancements", desc: "Bonus (+30 Chips) · Mult (+4 Mult) · Wild (all suits) · Glass (×2 Mult, 1/4 break) · Steel (×1.5 held) · Stone (+50 Chips) · Gold (+$3 held end of round) · Lucky (1/5 +20 Mult, 1/15 +$20)" },
                { name: "Editions", desc: "Foil (+50 Chips) · Holographic (+10 Mult) · Polychrome (×1.5 Mult)" },
                { name: "Seals", desc: "Gold (+$3 when scored) · Red (retrigger once) · Blue (Planet of final played hand if held on clear) · Purple (random Tarot when discarded)" },
                { name: "Skip Tags", desc: "Small Blind (+$5 immediately) · Big Blind (1 Free Shop Reroll)" },
              ].map((row) => (
                <div key={row.name} className="hc-ach-row unlocked">
                  <div>
                    <div className="hc-coll-item-name">{row.name}</div>
                    <div className="hc-coll-item-desc">{row.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    ) : null;

  if (tutorial) {
    return <HighcardTutorial
      firstPlay={tutorial === "first-play"}
      uiScale={uiScale}
      onAccept={markTutorialAnswered}
      onExit={() => setTutorial(null)}
      onPlay={() => {
        markTutorialAnswered();
        setTutorial(null);
        startNewRun(seedInput);
      }}
    />;
  }

  const renderRotateOverlay = () => {
    if (dismissRotatePrompt) return null;
    return (
      <div className="hc-rotate-overlay" role="dialog" aria-modal="true" aria-label="Rotate device">
        <div className="hc-rotate-card">
          <div className="hc-rotate-icon" aria-hidden="true">
            <svg width="56" height="56" viewBox="0 0 64 64" fill="none">
              <rect x="20" y="8" width="24" height="44" rx="4" stroke="#facc15" strokeWidth="3" fill="#0f2920" />
              <circle cx="32" cy="45" r="2.5" fill="#facc15" />
              <path d="M12 36a22 22 0 0 1 8-19" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M16 14l5 2-2 5" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <h3>Rotate Your Phone</h3>
          <p>HIGHCARD plays best in landscape mode.</p>
          <div className="hc-rotate-actions">
            <button
              type="button"
              className="hc-btn-play"
              onClick={() => {
                void toggleFullscreen();
              }}
            >
              Fullscreen &amp; Rotate
            </button>
            <button
              type="button"
              className="hc-btn-sub"
              onClick={() => setDismissRotatePrompt(true)}
            >
              Play in portrait anyway
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (view === "title") {
    return (
      <div ref={rootRef} className="hc-root hc-title-screen">
        <div className="hc-title-bg-cards" aria-hidden="true">
          {titleJokers.map((id, index) => (
            <div key={id} className={`hc-float-card c${index + 1}`}>
              <PixelSpriteView sprite={getJokerSprite(id)} size={34} />
              <span>{JOKER_DEFS[id].name}</span>
            </div>
          ))}
        </div>

        <div className="hc-title-card">
          <h1 className="hc-title-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/highcard-logo-v2.png" alt="HIGHCARD" width={2172} height={724} />
          </h1>
          <div className="hc-title-brand">
            <span>ONLY ON</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/docslogos/barron47-wordmark-white.png"
              alt="barron47"
              className="hc-title-brand-logo"
            />
          </div>
          <div className="hc-title-stats">
            <div>
              <span>Best Ante</span>
              <strong>{bestStats.bestAnte || "—"}</strong>
            </div>
            <div>
              <span>Best Hand</span>
              <strong>{bestStats.highestHand > 0 ? bestStats.highestHand.toLocaleString() : "—"}</strong>
            </div>
            <div>
              <span>Wins</span>
              <strong>{bestStats.wins}</strong>
            </div>
            <div>
              <span>Runs</span>
              <strong>{bestStats.runsPlayed}</strong>
            </div>
          </div>

          <div className="hc-title-actions">
            {hasSavedRun && (
              <button
                type="button"
                className="hc-btn-play hc-title-btn"
                onClick={() => {
                  highcardAudio.startMusic();
                  setView("game");
                  if (soundOn) highcardAudio.cashout();
                }}
              >
                Continue Run (Ante {run.ante})
              </button>
            )}
            <button
              type="button"
              className={hasSavedRun ? "hc-btn-discard hc-title-btn" : "hc-btn-play hc-title-btn"}
              disabled={!hydrated}
              onClick={() => {
                highcardAudio.startMusic();
                if (hasSavedRun && run.phase !== "game_over") {
                  setConfirmNewRun(true);
                  return;
                }
                handleTitlePlay();
              }}
            >
              {hasSavedRun ? "New Run" : "Play"}
            </button>
            <button
              type="button"
              className="hc-btn-sub hc-title-btn"
              onClick={() => {
                markTutorialAnswered();
                setTutorial("replay");
              }}
            >
              Tutorial
            </button>
            <button
              type="button"
              className="hc-btn-sub hc-title-btn"
              onClick={openLeaderboardModal}
            >
              Leaderboard
            </button>
            <button
              type="button"
              className="hc-btn-sub hc-title-btn"
              onClick={() => setShowCollection(true)}
            >
              Collection ({collProgress.discovered}/{collProgress.total})
            </button>
            <button
              type="button"
              className="hc-btn-sub hc-title-btn"
              onClick={() => setShowSettings(true)}
            >
              {isAdmin ? "Settings & God Mode" : "Settings"}
            </button>
          </div>

          <div style={{ display: "grid", gap: "6px", gridTemplateColumns: "1fr 1fr" }}>
            <label className="hc-seed-input-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "3px" }}>
              <span>Deck</span>
              <select
                value={selectedDeck}
                onChange={(e) => setSelectedDeck(e.target.value as DeckId)}
                style={{
                  background: "#0f141c",
                  color: "#f8fafc",
                  border: "1px solid #2b3440",
                  borderRadius: "6px",
                  padding: "4px 6px",
                  fontSize: "13px",
                }}
              >
                {(Object.keys(DECK_DEFS) as DeckId[]).map((id) => (
                  <option key={id} value={id}>
                    {DECK_DEFS[id].name}
                  </option>
                ))}
              </select>
            </label>
            <label className="hc-seed-input-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "3px" }}>
              <span>Stake</span>
              <select
                value={selectedStake}
                onChange={(e) => setSelectedStake(e.target.value as StakeId)}
                style={{
                  background: "#0f141c",
                  color: "#f8fafc",
                  border: "1px solid #2b3440",
                  borderRadius: "6px",
                  padding: "4px 6px",
                  fontSize: "13px",
                }}
              >
                {(Object.keys(STAKE_DEFS) as StakeId[]).map((id) => (
                  <option key={id} value={id}>
                    {STAKE_DEFS[id].name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="hc-modal-foot" style={{ marginTop: "-4px" }}>
            {DECK_DEFS[selectedDeck].description} · {STAKE_DEFS[selectedStake].description}
          </div>

          <label className="hc-seed-input-row">
            <span>Seed</span>
            <input
              type="text"
              maxLength={16}
              placeholder="Random"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value.toUpperCase())}
            />
          </label>
          <div className="hc-modal-foot">
            {accountUser && !accountUser.isPreview
              ? `Synced to @${accountUser.username}`
              : accountUser?.isPreview
                ? `Preview (@${accountUser.username}) · saved locally`
                : "Saved locally · sign in to sync to your account"}
          </div>
        </div>
        {renderCollectionModal()}
        {renderLeaderboardModal()}
        {renderSettingsModal()}
        {renderConfirmModal()}
        {renderRotateOverlay()}
      </div>
    );
  }

  const anteThemeClass = run.endless
    ? "ante-endless"
    : run.ante >= 8
      ? "ante-late"
      : run.ante >= 4
        ? "ante-mid"
        : "";
  const bossThemeClass = run.blind === "boss" && run.phase === "playing" ? "is-boss-blind" : "";

  return (
    <div
      ref={rootRef}
      className={`hc-root ${anteThemeClass} ${bossThemeClass}${shaking ? " hc-shake" : ""}${activeBoss ? " hc-boss-active" : ""}`}
      data-boss={activeBoss ?? undefined}
      style={{ zoom: Math.round(autoFitScale * uiScale * 100) / 100 } as React.CSSProperties}
    >
      {scoreFlash && (
        <div
          key={scoreFlash.key}
          className={`hc-score-flash${scoreFlash.defeated ? " defeated" : ""}`}
          aria-hidden="true"
        >
          +{scoreFlash.total.toLocaleString()}
        </div>
      )}
      {burstKey > 0 && (
        <div key={burstKey} className={`hc-burst tone-${burstTone}`} aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <span
              key={i}
              style={
                {
                  "--dx": `${Math.cos((i / 14) * Math.PI * 2) * (70 + (i % 3) * 35)}px`,
                  "--dy": `${Math.sin((i / 14) * Math.PI * 2) * (50 + (i % 2) * 35)}px`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}
      <aside className="hc-sidebar">
        <div className="hc-blind-card">
          <div className="hc-blind-kicker">
            ANTE {run.ante} {run.endless ? "· ENDLESS" : "/ 8"}
          </div>
          <div className="hc-blind-name">{blindLabel}</div>
          {run.blind === "boss" && (
            <div className="hc-blind-desc">
              {run.phase === "playing" && !activeBoss ? "Boss ability disabled" : getBossDescription(run.bossBlind, run.oxHandId)}
            </div>
          )}
          <div className="hc-target-row">
            <span>Score at least</span>
            <strong>{formatScore(run.target)}</strong>
          </div>
          <div className="hc-round-score">
            <span>Round score</span>
            <strong>{formatScore(run.roundScore)}</strong>
          </div>
        </div>

        <div className={`hc-score-box${run.phase === "playing" && shownChips * shownMult > 0 && shownChips * shownMult >= run.target - run.roundScore ? " on-fire" : ""}`}>
          <div className="hc-hand-name">{shownLabel}</div>
          <div className={`hc-equation${run.phase === "playing" && shownChips * shownMult > 0 && shownChips * shownMult >= run.target - run.roundScore ? " on-fire" : ""}`}>
            <span className="hc-pill hc-pill-chips">{formatScore(shownChips)}</span>
            <span className="hc-times">×</span>
            <span className="hc-pill hc-pill-mult">{formatMult(shownMult)}</span>
          </div>
        </div>

        <div className="hc-stats-grid">
          <div className="hc-stat">
            <span className="hc-stat-label">Hands</span>
            <strong className="hc-stat-val blue">{run.handsRemaining}</strong>
          </div>
          <div className="hc-stat">
            <span className="hc-stat-label">Discards</span>
            <strong className="hc-stat-val red">{run.discardsRemaining}</strong>
          </div>
          <div className="hc-stat hc-stat-wide">
            <span className="hc-stat-label">Money</span>
            <strong className="hc-stat-val gold">${animatedBank ?? run.money}</strong>
          </div>
        </div>

        <div className="hc-side-actions">
          <button type="button" className="hc-btn-sub" onClick={() => setView("title")}>
            Menu
          </button>
          <button type="button" className="hc-btn-sub" onClick={() => setShowInfo(true)}>
            Info
          </button>
          <button type="button" className="hc-btn-sub" onClick={() => setShowDeck(true)} title="View deck">
            Deck
          </button>
          <button type="button" className="hc-btn-sub" onClick={() => setShowCollection(true)}>
            Collection
          </button>
          <button type="button" className="hc-btn-sub" onClick={openLeaderboardModal} title="Leaderboard">
            Top
          </button>
          <button
            type="button"
            className="hc-btn-sub"
            aria-label={isAdmin ? "Settings and God Mode" : "Settings"}
            title={isAdmin ? "Settings & God Mode" : "Settings"}
            onClick={() => setShowSettings(true)}
            style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}
          >
            {isAdmin ? (
              "God"
            ) : (
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <rect x="6" y="1" width="4" height="2" />
                <rect x="6" y="13" width="4" height="2" />
                <rect x="1" y="6" width="2" height="4" />
                <rect x="13" y="6" width="2" height="4" />
                <rect x="3" y="3" width="2" height="2" />
                <rect x="11" y="3" width="2" height="2" />
                <rect x="3" y="11" width="2" height="2" />
                <rect x="11" y="11" width="2" height="2" />
                <path d="M4 4h8v8H4V4zm2 2v4h4V6H6z" />
              </svg>
            )}
          </button>
          <button type="button" className="hc-btn-sub" onClick={() => setSpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))}>
            {speed}×
          </button>
          <button
            type="button"
            className="hc-btn-sub hc-btn-fullscreen"
            onClick={() => {
              void toggleFullscreen();
            }}
            title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          >
            {isFullscreen ? "Exit Full" : "Fullscreen"}
          </button>
        </div>

        {run.freeRerolls > 0 ? (
          <div className="hc-seed" style={{ color: "#facc15" }}>
            {`FREE REROLLS: ${run.freeRerolls}`}
          </div>
        ) : null}

        {run.isSeeded && (
          <div className="hc-seed" style={{ color: "#fbbf24" }}>
            SEEDED RUN
          </div>
        )}

        {(run.phase === "game_over" || run.phase === "victory") && (
          <div className="hc-seed">SEED: {String(run.seed)}</div>
        )}
      </aside>

      <main className="hc-table">
        {/* Top bar: Jokers + Consumables */}
        <section className="hc-top-row" aria-label="Jokers and consumables">
          <div className="hc-joker-row">
            <div className="hc-row-meta">Jokers {run.jokers.length}/{getMaxJokers(run)}</div>
            <div className="hc-jokers">
              {run.jokers.map((joker, idx) => {
                const def = JOKER_DEFS[joker.id];
                const pop = jokerPopups[joker.instanceId];
                return (
                  <div
                    key={joker.instanceId}
                    className={joker.faceDown ? "hc-joker" : `hc-joker rarity-${def.rarity}${joker.edition !== "base" ? ` ed-${joker.edition}` : ""}${joker.disabled ? " disabled" : ""}${pop ? " triggered" : ""}`}
                    draggable={!isEndOfRound}
                    onDragStart={() => {
                      dragJokerIdx.current = idx;
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      const from = dragJokerIdx.current;
                      if (!isEndOfRound && from !== null && from !== idx) {
                        setRun((prev) => reorderJokers(prev, from, idx));
                      }
                      dragJokerIdx.current = null;
                    }}
                  >
                    {pop && <span className={`hc-popup tone-${pop.tone}`}>{pop.label}</span>}
                    {joker.faceDown ? (
                      <>
                        <div className="hc-joker-name">?</div>
                        <div className="hc-joker-desc">Flipped by Amber Acorn</div>
                      </>
                    ) : (
                      <>
                        <PixelSpriteView sprite={getJokerSprite(joker.id)} size={34} />
                        <span className={`hc-rarity-pill r-${def.rarity}`}>{def.rarity}</span>
                        {joker.edition !== "base" && (
                          <span className="hc-compat-badge compatible" style={{ fontSize: "8px" }}>
                            {joker.edition === "foil"
                              ? "Foil +50"
                              : joker.edition === "holographic"
                                ? "Holo +10M"
                                : joker.edition === "polychrome"
                                  ? "Poly X1.5"
                                  : "Negative +1"}
                          </span>
                        )}
                        <div className="hc-joker-name">{def.name}</div>
                        {(joker.eternal || joker.perishable || joker.rental) && (
                          <div style={{ display: "flex", gap: "3px", flexWrap: "wrap", justifyContent: "center" }}>
                            {joker.eternal && <span className="hc-compat-badge incompatible" style={{ fontSize: "8px" }}>Eternal</span>}
                            {joker.perishable && <span className="hc-compat-badge incompatible" style={{ fontSize: "8px" }}>Perish {joker.perishTally ?? 0}/5</span>}
                            {joker.rental && <span className="hc-compat-badge compatible" style={{ fontSize: "8px" }}>Rental -$3</span>}
                          </div>
                        )}
                        {joker.disabled && (
                          <span className="hc-joker-disabled-badge">Disabled</span>
                        )}
                        <div className="hc-joker-desc">
                          {getJokerDisplayDescription(joker.id, run)}
                          {joker.id === "yorick" && ` X${1 + (joker.counter ?? 0)} · ${joker.discardProgress ?? 0}/23`}
                          {joker.id === "canio" && ` X${1 + (joker.counter ?? 0)}`}
                          {joker.id === "rocket" && ` (+$${1 + 2 * (joker.counter ?? 0)})`}
                          {(joker.id === "green_joker" || joker.id === "ride_the_bus" || joker.id === "spare_trousers") && ` (+${joker.counter ?? 0} Mult)`}
                          {(joker.id === "runner" || joker.id === "square_joker") && ` (+${joker.counter ?? 0} Chips)`}
                          {joker.id === "constellation" && ` (X${Math.round((1 + (joker.counter ?? 0) * 0.1) * 100) / 100})`}
                          {(joker.id === "hologram" || joker.id === "lucky_cat") && ` (X${Math.round((1 + (joker.counter ?? 0) * 0.25) * 100) / 100})`}
                          {joker.id === "glass_joker" && ` (X${Math.round((1 + (joker.counter ?? 0) * 0.75) * 100) / 100})`}
                        </div>
                        {(joker.id === "blueprint" || joker.id === "brainstorm") && (() => {
                          const compat = getCopyCompatibility(run.jokers, idx);
                          if (compat === "none") return null;
                          return (
                            <span className={`hc-compat-badge ${compat}`}>
                              {compat === "compatible" ? "Compatible" : "Incompatible"}
                            </span>
                          );
                        })()}
                      </>
                    )}
                    <div style={{ display: "flex", gap: "4px", width: "100%", alignItems: "center" }}>
                      {idx > 0 && (
                        <button
                          type="button"
                          className="hc-btn-sub"
                          style={{ padding: "1px 5px", fontSize: "10px" }}
                          aria-label={`Move ${joker.faceDown ? "hidden Joker" : def.name} left`}
                          disabled={isEndOfRound}
                          onClick={() => {
                            setRun((prev) => reorderJokers(prev, idx, idx - 1));
                            if (soundOn) highcardAudio.reorder();
                          }}
                        >
                          ‹
                        </button>
                      )}
                      <button
                        type="button"
                        className="hc-joker-sell"
                        style={{ flex: 1 }}
                        disabled={isScoring || Boolean(joker.eternal)}
                        onClick={() => {
                          setRun((prev) => sellJoker(prev, joker.instanceId));
                          if (soundOn) highcardAudio.sell();
                        }}
                      >
                        {joker.eternal ? "Eternal" : `Sell $${joker.sellValue}`}
                      </button>
                      {idx < run.jokers.length - 1 && (
                        <button
                          type="button"
                          className="hc-btn-sub"
                          style={{ padding: "1px 5px", fontSize: "10px" }}
                          aria-label={`Move ${joker.faceDown ? "hidden Joker" : def.name} right`}
                          disabled={isEndOfRound}
                          onClick={() => {
                            setRun((prev) => reorderJokers(prev, idx, idx + 1));
                            if (soundOn) highcardAudio.reorder();
                          }}
                        >
                          ›
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="hc-consumables-col">
            <div className="hc-row-meta">Items {run.consumables.length}/{getMaxConsumables(run)}</div>
            <div className="hc-consumables">
              {run.consumables.map((item) => (
                <div key={item.id} className={`hc-consumable kind-${item.kind}${item.negative ? " negative" : ""}`}>
                  <PixelSpriteView
                    sprite={
                      item.kind === "planet"
                        ? getPlanetSprite(item.handId)
                        : item.kind === "spectral"
                          ? getSpectralSprite(item.spectralId)
                          : getTarotSprite(item.tarotId)
                    }
                    size={28}
                    small
                  />
                  <div className="hc-joker-name">{item.name}</div>
                  <div className="hc-joker-desc">
                    {item.kind === "planet"
                      ? `${HAND_TABLE[item.handId].name} (+${HAND_TABLE[item.handId].levelChips}/+${HAND_TABLE[item.handId].levelMult})`
                      : item.kind === "spectral"
                        ? item.description
                        : getTarotHint(item, run.lastUsedConsumable)}
                  </div>
                  <div style={{ display: "flex", gap: "4px", width: "100%" }}>
                    <button
                      type="button"
                      className="hc-joker-sell"
                      style={{ flex: 1 }}
                      disabled={isScoring}
                      onClick={() => handleUseConsumable(item)}
                    >
                      Use
                    </button>
                    <button
                      type="button"
                      className="hc-joker-sell"
                      style={{ flex: 1 }}
                      disabled={isScoring}
                      onClick={() => {
                        setRun((prev) => sellConsumable(prev, item.id));
                        if (soundOn) highcardAudio.sell();
                      }}
                    >
                      Sell ${getSellValue(item.cost)}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Center stage varies by phase */}
        <section className="hc-stage">
          {statusBanner && <div className="hc-banner">{statusBanner}</div>}
          {selectionHint && (
            <div className={`hc-banner${selectionHint && (blocked || psychicMiss) ? " hc-warning" : ""}`} role="status">
              {selectionHint}
            </div>
          )}

          {playedCards.length > 0 && (
            <div className="hc-played-row">
              {playedCards.map((card) => (
                <HighcardCard
                  key={card.id}
                  card={card}
                  compact
                  scoring={scoringCardIds.has(card.id)}
                  unscored={!scoringCardIds.has(card.id)}
                  popup={cardPopups[card.id] ?? null}
                />
              ))}
            </div>
          )}

          {run.phase === "blind_select" && (
            <div className="hc-blind-grid">
              {(["small", "big", "boss"] as const).map((kind) => {
                const isCurrent = run.blind === kind;
                const isPast =
                  (kind === "small" && (run.blind === "big" || run.blind === "boss")) ||
                  (kind === "big" && run.blind === "boss");
                const boss = kind === "boss" ? BOSS_BLINDS[run.bossBlind] : undefined;
                const stakeMult = STAKE_DEFS[run.stake ?? "white"]?.targetMultiplier ?? 1;
                const target = Math.round(getBlindTarget(run.ante, kind, boss) * stakeMult);
                return (
                  <div
                    key={kind}
                    className={`hc-blind-option${isCurrent ? " current" : ""}${isPast ? " past" : ""}`}
                  >
                    <div className="hc-blind-opt-kind">
                      {kind === "small" ? "Small Blind" : kind === "big" ? "Big Blind" : boss!.name}
                    </div>
                    <div className="hc-blind-opt-target">{formatScore(target)}</div>
                    {boss && <div className="hc-blind-opt-desc">{getBossDescription(run.bossBlind, run.oxHandId)}</div>}
                    {isCurrent && (
                      <div className="hc-overlay-actions">
                        <button
                          type="button"
                          className="hc-btn-play"
                          disabled={Boolean(openPack)}
                          onClick={() => {
                            setRun((prev) => {
                              const dealt = selectBlind(prev);
                              return { ...dealt, hand: sortCards(dealt.hand, sortMode) };
                            });
                            setStatusBanner(null);
                            if (soundOn) highcardAudio.play();
                          }}
                        >
                          Select
                        </button>
                        {kind !== "boss" && (
                          <button
                            type="button"
                            className="hc-btn-sub"
                            disabled={Boolean(openPack)}
                            onClick={() => {
                              const next = skipBlind(run);
                              setStatusBanner(next.lastSkipSummary ?? "Blind skipped!");
                              if (soundOn) highcardAudio.cashout();
                              if (next.pendingTagPacks && next.pendingTagPacks.length > 0) {
                                const [firstPack] = next.pendingTagPacks;
                                const shifted = shiftPendingTagPack(next);
                                setRun(shifted);
                                launchPack(firstPack, shifted);
                              } else {
                                setRun(next);
                              }
                            }}
                          >
                            Skip
                          </button>
                        )}
                        {kind === "boss" && (ownedVouchers.includes("directors_cut") || ownedVouchers.includes("retcon")) && (
                          <button
                            type="button"
                            className="hc-btn-sub"
                            disabled={!canRerollBoss(run)}
                            onClick={() => {
                              const next = rerollBossBlind(run);
                              if (next !== run) {
                                setRun(next);
                                setStatusBanner(`Rerolled Boss Blind → ${BOSS_BLINDS[next.bossBlind].name}!`);
                                if (soundOn) highcardAudio.reroll();
                              }
                            }}
                          >
                            Reroll $10
                          </button>
                        )}
                      </div>
                    )}
                    {isPast && (
                      <div className="hc-blind-opt-done">
                        {run.skippedBlinds?.includes(kind as "small" | "big") ? "Skipped" : "Cleared"}
                      </div>
                    )}
                    {kind !== "boss" && (() => {
                      const tagId = kind === "small" ? run.smallTag : run.bigTag;
                      const tagDef = tagId ? getTagDef(tagId) : null;
                      if (!tagDef) return null;
                      const orbitalHand = tagDef.id === "orbital" ? getOrbitalHand(run, kind) : null;
                      const tagDesc = orbitalHand
                        ? `Upgrade ${HAND_TABLE[orbitalHand].name} by 3 levels`
                        : tagDef.description;
                      const tagShort = orbitalHand ? HAND_TABLE[orbitalHand].name : tagDef.shortLabel;
                      return (
                        <div className="hc-blind-tag-wrap" tabIndex={0} aria-label={`${tagDef.name}: ${tagDesc}`}>
                          <PixelSpriteView sprite={getTagSprite(tagDef.id)} size={20} small />
                          <span className="hc-blind-tag-label">{tagShort}</span>
                          <div className="hc-blind-tag-tooltip" role="tooltip">
                            <strong>{tagDef.name}</strong>
                            <span>{tagDesc}</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}

          {!isEndOfRound && run.phase === "round_eval" && run.roundPayout && (
            <div className="hc-overlay-card">
              <h3>Blind Defeated!</h3>
              <div className="hc-payout-rows">
                <div><span>Base reward</span><strong>+${run.roundPayout.base}</strong></div>
                <div><span>{run.deck === "green" ? "Hands & discards bonus" : "Unused hands"}</span><strong>+${run.roundPayout.unusedHands}</strong></div>
                {run.roundPayout.jokerBonuses?.map((bonus, idx) => (
                  <div key={idx}><span>{bonus.name}</span><strong>+${bonus.amount}</strong></div>
                ))}
                <div><span>Interest</span><strong>+${run.roundPayout.interest}</strong></div>
                <div className="total"><span>Total</span><strong>+${run.roundPayout.total}</strong></div>
              </div>
              <button
                type="button"
                className="hc-btn-play"
                onClick={() => {
                  setRun((prev) => nextRound(prev));
                  setStatusBanner(null);
                  if (soundOn) highcardAudio.cashout();
                }}
              >
                Cash Out → Shop
              </button>
            </div>
          )}

          {run.phase === "shop" && run.shop && (
            <div className={`hc-shop-panel${openPack && !packMinimized ? " is-pack-open" : ""}`}>
              <div className="hc-shop-head">
                <strong>Shop</strong>
                <div className="hc-overlay-actions">
                  <button
                    type="button"
                    className="hc-btn-sub"
                    disabled={run.money < rerollPrice}
                    onClick={() => {
                      const next = rerollShop(run);
                      if (next !== run) {
                        setRun(next);
                        if (soundOn) highcardAudio.reroll();
                      }
                    }}
                  >
                    Reroll {rerollPrice === 0 ? "(FREE)" : `$${rerollPrice}`}
                  </button>
                  <button
                    type="button"
                    className="hc-btn-play"
                    disabled={Boolean(openPack)}
                    onClick={() => {
                      setOpenPack(null);
                      setPackMinimized(false);
                      setRun((prev) => nextRound(prev));
                      setStatusBanner(null);
                      if (soundOn) highcardAudio.play();
                    }}
                  >
                    Next Round
                  </button>
                </div>
              </div>

              <div className="hc-shop-offers">
                {run.shop.offers.length === 0 ? (
                  <div className="hc-shop-empty">Sold out! Reroll or continue.</div>
                ) : (
                  run.shop.offers.map((offer) => {
                    if (offer.kind === "card") {
                      return (
                        <div key={offer.id} className="hc-shop-item kind-card" style={{ alignItems: "center" }}>
                          <div className="hc-shop-badge">CARD</div>
                          <HighcardCard card={offer.card} compact disabled />
                          <button
                            type="button"
                            className="hc-btn-play sm"
                            style={{ width: "100%" }}
                            disabled={run.money < offer.cost}
                            onClick={() => {
                              const next = buyShopItem(run, offer.id);
                              if (next !== run) {
                                setRun(next);
                                setStatusBanner(`Added ${formatRank(offer.card.rank)} of ${offer.card.suit} to deck!`);
                                if (soundOn) highcardAudio.buy();
                              }
                            }}
                          >
                            Buy ${offer.cost}
                          </button>
                        </div>
                      );
                    }
                    const desc =
                      offer.kind === "joker"
                        ? JOKER_DEFS[offer.jokerId].description
                        : offer.kind === "planet"
                          ? `${HAND_TABLE[offer.handId].name} (+${HAND_TABLE[offer.handId].levelChips}/+${HAND_TABLE[offer.handId].levelMult})`
                          : offer.kind === "spectral"
                            ? offer.description
                            : getTarotHint(offer, run.lastUsedConsumable);
                    const full =
                      (offer.kind === "joker" && offer.edition !== "negative" && run.jokers.length >= getMaxJokers(run)) ||
                      (offer.kind !== "joker" && run.consumables.length >= getMaxConsumables(run));
                    const canBuyAndUse =
                      offer.kind === "planet" ||
                      (offer.kind === "tarot" &&
                        (offer.effect.kind === "double_money" ||
                          offer.effect.kind === "joker_value" ||
                          offer.effect.kind === "last_consumable" ||
                          offer.effect.kind === "spawn_planets" ||
                          offer.effect.kind === "spawn_tarots" ||
                          offer.effect.kind === "wheel_edition" ||
                          offer.effect.kind === "spawn_joker"));
                    const buyAndUseBlocked =
                      offer.kind === "tarot" &&
                      ((offer.effect.kind === "last_consumable" &&
                        (!getFoolTarget(run.lastUsedConsumable) || run.consumables.length >= getMaxConsumables(run))) ||
                        ((offer.effect.kind === "spawn_planets" || offer.effect.kind === "spawn_tarots") &&
                          run.consumables.length >= getMaxConsumables(run)) ||
                        (offer.effect.kind === "wheel_edition" && !run.jokers.some((j) => j.edition === "base")) ||
                        (offer.effect.kind === "spawn_joker" && run.jokers.length >= getMaxJokers(run)));
                    return (
                      <div
                        key={offer.id}
                        className={`hc-shop-item kind-${offer.kind}${
                          offer.kind === "joker" ? ` rarity-${offer.rarity} ed-${offer.edition}` : ""
                        }`}
                      >
                        <div className="hc-shop-badge">
                          {offer.kind === "joker" ? (
                            <span className={`hc-rarity-pill r-${offer.rarity}`}>{offer.rarity}</span>
                          ) : (
                            offer.kind.toUpperCase()
                          )}
                        </div>
                        <PixelSpriteView
                          sprite={
                            offer.kind === "joker"
                              ? getJokerSprite(offer.jokerId)
                              : offer.kind === "planet"
                                ? getPlanetSprite(offer.handId)
                                : offer.kind === "spectral"
                                  ? getSpectralSprite(offer.spectralId)
                                  : getTarotSprite(offer.tarotId)
                          }
                          size={34}
                        />
                        <div className="hc-joker-name">{offer.name}</div>
                        {offer.kind === "joker" && (offer.eternal || offer.perishable || offer.rental) && (
                          <div style={{ display: "flex", gap: "3px", flexWrap: "wrap", justifyContent: "center" }}>
                            {offer.eternal && <span className="hc-compat-badge incompatible" style={{ fontSize: "8px" }}>Eternal</span>}
                            {offer.perishable && <span className="hc-compat-badge incompatible" style={{ fontSize: "8px" }}>Perishable</span>}
                            {offer.rental && <span className="hc-compat-badge compatible" style={{ fontSize: "8px" }}>Rental</span>}
                          </div>
                        )}
                        <div className="hc-joker-desc">{desc}</div>
                        <div style={{ display: "flex", gap: "4px", width: "100%", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="hc-btn-play sm"
                            style={{ flex: 1 }}
                            disabled={run.money < offer.cost || full}
                            onClick={() => {
                              const next = buyShopItem(run, offer.id);
                              if (next !== run) {
                                setRun(next);
                                setStatusBanner(`Bought ${offer.name}!`);
                                if (soundOn) highcardAudio.buy();
                              }
                            }}
                          >
                            {full ? "Full" : `Buy $${offer.cost}`}
                          </button>
                          {canBuyAndUse && (
                            <button
                              type="button"
                              className="hc-btn-sub"
                              style={{ flex: 1 }}
                              disabled={run.money < offer.cost || buyAndUseBlocked}
                              onClick={() => {
                                const next = buyAndUseShopConsumable(run, offer.id);
                                if (next !== run) {
                                  setRun(next);
                                  if (!run.isSeeded) {
                                    setCollection((prev) => {
                                      const updated =
                                        offer.kind === "planet"
                                          ? discoverPlanet(prev, offer.handId)
                                          : discoverTarot(prev, offer.tarotId);
                                      saveCollection(updated);
                                      return updated;
                                    });
                                  }
                                  setStatusBanner(
                                    offer.kind === "tarot" && next.lastTarotSummary
                                      ? `${offer.name}: ${next.lastTarotSummary}`
                                      : `Used ${offer.name}!`,
                                  );
                                  if (soundOn) {
                                    if (offer.kind === "planet") highcardAudio.planet();
                                    else highcardAudio.tarot();
                                  }
                                }
                              }}
                            >
                              Use ${offer.cost}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="hc-shop-extras">
                {shopPacks.map((pack) => {
                  const sold = boughtPacks.has(pack.id) || (run.shop?.openedPackIds?.includes(pack.id) ?? false);
                  const cost = pack.cost;
                  return (
                    <div key={pack.id} className={`hc-pack-card kind-${pack.kind}`}>
                      <div className="hc-shop-badge">PACK</div>
                      <div className="hc-joker-name" style={{ color: "#ffffff" }}>{pack.name}</div>
                      <div className="hc-joker-desc" style={{ color: "#cbd5e1" }}>{pack.description}</div>
                      <button
                        type="button"
                        className="hc-btn-play sm"
                        disabled={sold || Boolean(openPack) || run.money < cost}
                        onClick={() => handleOpenPack(pack)}
                      >
                        {sold ? "Opened" : `Open $${cost}`}
                      </button>
                    </div>
                  );
                })}

                {anteVoucher && (
                  <div className="hc-voucher-card">
                    <div className="hc-shop-badge" style={{ color: "#f3c158" }}>VOUCHER</div>
                    <div className="hc-joker-name" style={{ color: "#ffffff" }}>{anteVoucher.name}</div>
                    <div className="hc-joker-desc" style={{ color: "#fde68a" }}>{anteVoucher.description}</div>
                    <button
                      type="button"
                      className="hc-btn-play sm"
                      disabled={run.money < voucherPrice}
                      onClick={handleBuyVoucher}
                    >
                      Buy ${voucherPrice}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {run.phase === "victory" && (
            <div className="hc-overlay-card">
              <h3>You Beat Ante 8!</h3>
              <div className="hc-payout-rows" style={{ width: "100%", textAlign: "left" }}>
                <div><span>Deck / Stake</span><strong>{DECK_DEFS[run.deck ?? "red"].name} · {STAKE_DEFS[run.stake ?? "white"].name}</strong></div>
                <div><span>Final Bank</span><strong>${run.money}</strong></div>
                <div><span>Hands Played</span><strong>{Object.values(run.handCounts).reduce((a, b) => a + (b ?? 0), 0)}</strong></div>
                <div><span>Jokers</span><strong>{run.jokers.length}/{getMaxJokers(run)}</strong></div>
                <div><span>Seed</span><strong>{String(run.seed)}</strong></div>
              </div>
              {(!accountUser || accountUser.isPreview) && (
                <div
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid rgba(250, 204, 21, 0.45)",
                    background: "rgba(15, 23, 42, 0.78)",
                    display: "grid",
                    gap: "8px",
                    fontSize: "11px",
                    color: "#e2e8f0",
                  }}
                >
                  <span>
                    Score saved locally — sign in or create an account to keep your stats and post to the leaderboard.
                  </span>
                  <div className="hc-overlay-actions" style={{ marginTop: 0 }}>
                    <a
                      href="/login?next=%2Fhighcard"
                      className="hc-btn-play sm"
                      style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                    >
                      Sign In to Save Score
                    </a>
                    <a
                      href="/signup?next=%2Fhighcard"
                      className="hc-btn-sub"
                      style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                    >
                      Create Account
                    </a>
                  </div>
                </div>
              )}
              <div className="hc-overlay-actions">
                <button
                  type="button"
                  className="hc-btn-play"
                  onClick={() => {
                    setRun((prev) => nextRound(prev));
                    setStatusBanner("Endless Mode!");
                  }}
                >
                  Endless Mode
                </button>
                <button type="button" className="hc-btn-discard" onClick={handleRestart}>
                  New Run
                </button>
              </div>
            </div>
          )}

          {run.phase === "game_over" && (
            <div className="hc-overlay-card">
              <h3>Game Over</h3>
              <div className="hc-payout-rows" style={{ width: "100%", textAlign: "left" }}>
                <div><span>Reached</span><strong>Ante {run.ante} ({blindLabel})</strong></div>
                <div><span>Round Score</span><strong>{formatScore(run.roundScore)} / {formatScore(run.target)}</strong></div>
                <div><span>Hands Played</span><strong>{Object.values(run.handCounts).reduce((a, b) => a + (b ?? 0), 0)}</strong></div>
                <div><span>Jokers / Bank</span><strong>{run.jokers.length} Jokers · ${run.money}</strong></div>
                <div><span>Seed</span><strong>{String(run.seed)}</strong></div>
              </div>
              {(!accountUser || accountUser.isPreview) && (
                <div
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid rgba(250, 204, 21, 0.45)",
                    background: "rgba(15, 23, 42, 0.78)",
                    display: "grid",
                    gap: "8px",
                    fontSize: "11px",
                    color: "#e2e8f0",
                  }}
                >
                  <span>
                    Score saved locally — sign in or create an account to keep your stats and post to the leaderboard.
                  </span>
                  <div className="hc-overlay-actions" style={{ marginTop: 0 }}>
                    <a
                      href="/login?next=%2Fhighcard"
                      className="hc-btn-play sm"
                      style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                    >
                      Sign In to Save Score
                    </a>
                    <a
                      href="/signup?next=%2Fhighcard"
                      className="hc-btn-sub"
                      style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                    >
                      Create Account
                    </a>
                  </div>
                </div>
              )}
              <button type="button" className="hc-btn-play" onClick={handleRestart}>
                New Run
              </button>
            </div>
          )}
        </section>

        {/* Hand (shown during playing phase) */}
        {(run.phase === "playing" || isEndOfRound) && (
          <section className="hc-hand-area">
            <div className="hc-hand-row">
              {visibleHand.map((card, idx) => (
                <HighcardCard
                  key={card.id}
                  card={card}
                  selected={selectedIds.includes(card.id)}
                  locked={card.id === forcedId}
                  unscored={Boolean(previewEval && selectedIds.includes(card.id) && (blocked || psychicMiss || !scoringIds.has(card.id)))}
                  disabled={isScoring}
                  draggable={!isScoring}
                  popup={cardPopups[card.id] ?? null}
                  onClick={() => toggleCard(card.id)}
                  onDragStart={() => {
                    dragCardIdx.current = idx;
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    const from = dragCardIdx.current;
                    if (!isScoring && from !== null && from !== idx) {
                      setRun((prev) => reorderHand(prev, from, idx));
                      if (soundOn) highcardAudio.reorder();
                    }
                    dragCardIdx.current = null;
                  }}
                />
              ))}
            </div>

            <div className="hc-controls">
              <button
                type="button"
                className="hc-btn-play"
                disabled={isScoring || selectedIds.length === 0 || run.handsRemaining <= 0}
                onClick={handlePlayHand}
              >
                {blocked || psychicMiss ? "Play for 0" : "Play Hand"}
              </button>
              <div className="hc-sort-group">
                <button type="button" className="hc-btn-sub" disabled={isScoring} onClick={() => handleSort("rank")}>
                  Rank
                </button>
                <button type="button" className="hc-btn-sub" disabled={isScoring} onClick={() => handleSort("suit")}>
                  Suit
                </button>
                {selectedIds.length === 1 && (
                  <>
                    <button
                      type="button"
                      className="hc-btn-sub"
                      disabled={isScoring}
                      title="Move selected card left"
                      aria-label="Move selected card left"
                      onClick={() => handleMoveSelected(-1)}
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      className="hc-btn-sub"
                      disabled={isScoring}
                      title="Move selected card right"
                      aria-label="Move selected card right"
                      onClick={() => handleMoveSelected(1)}
                    >
                      ›
                    </button>
                  </>
                )}
              </div>
              <button
                type="button"
                className="hc-btn-discard"
                disabled={isScoring || selectedIds.length === 0 || run.discardsRemaining <= 0}
                onClick={handleDiscard}
              >
                Discard
              </button>
              <button
                type="button"
                className="hc-btn-sub hc-deck-btn"
                onClick={() => setShowDeck(true)}
                title="View remaining deck"
              >
                <span className="hc-deck-mini-stack" aria-hidden="true" />
                <span>Deck {run.drawPile.length}/{run.drawPile.length + run.hand.length + run.discardPile.length}</span>
              </button>
            </div>
          </section>
        )}
      </main>

      {showInfo && (
        <div className="hc-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowInfo(false)}>
          <div className="hc-modal" style={{ maxWidth: "560px" }} onClick={(e) => e.stopPropagation()}>
            <div className="hc-modal-head">
              <strong>Run Info</strong>
              <button type="button" className="hc-btn-sub" onClick={() => setShowInfo(false)}>
                Close
              </button>
            </div>
            <div className="hc-coll-tabs">
              {(["hands", "vouchers", "blinds"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`hc-coll-tab${infoTab === tab ? " active" : ""}`}
                  onClick={() => setInfoTab(tab)}
                >
                  {tab === "hands" ? "Poker Hands" : tab === "vouchers" ? `Vouchers (${ownedVouchers.length})` : "Blinds & Stats"}
                </button>
              ))}
            </div>
            {infoTab === "hands" && (() => {
              const oxTarget = run.oxHandId ?? getOxPenalizedHands(run.handCounts)[0] ?? "high_card";
              return (
                <>
                  <div className="hc-hand-table">
                    {HAND_ORDER.map((id: HandId) => {
                      const def = HAND_TABLE[id];
                      const lv = run.handLevels[id] ?? 1;
                      const st = getHandStatsForLevel(id, lv);
                      const played = run.handCounts[id] ?? 0;
                      const isOxTarget = run.bossBlind === "the_ox" && oxTarget === id;
                      return (
                        <div key={id} className="hc-hand-table-row">
                          <span>
                            {def.name} <small>Lv.{lv} · Played {played}</small>
                            {isOxTarget && <small style={{ color: "#fb7185", marginLeft: 6 }}>[Ox $0]</small>}
                          </span>
                          <span className="hc-hand-table-nums">
                            <span className="hc-pill hc-pill-chips sm">{st.chips}</span>
                            <span>×</span>
                            <span className="hc-pill hc-pill-mult sm">{st.mult}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="hc-modal-foot">
                    Best Ante: {bestStats.bestAnte || 1} · Highest Hand: {formatScore(bestStats.highestHand)} · Wins: {bestStats.wins}
                  </div>
                </>
              );
            })()}
            {infoTab === "vouchers" && (
              <div style={{ display: "grid", gap: "8px" }}>
                <div className="hc-modal-foot">
                  Hand Size: {getMaxHandSize(run)} · Hands/Round: {getBaseHands(run)} · Discards/Round: {getBaseDiscards(run)} · Items: {getMaxConsumables(run)} · Interest Cap: ${getInterestCap(run)} · Reroll Mod: {getRerollDiscount(run) === 0 ? "$0" : getRerollDiscount(run) > 0 ? `-$${getRerollDiscount(run)}` : `+$${Math.abs(getRerollDiscount(run))}`}
                </div>
                {ownedVouchers.length === 0 ? (
                  <div className="hc-modal-foot">No vouchers owned yet.</div>
                ) : (
                  <div className="hc-ach-list">
                    {ownedVouchers.map((id) => {
                      const def = VOUCHER_DEFS[id];
                      return (
                        <div key={id} className="hc-ach-row unlocked">
                          <div>
                            <div className="hc-coll-item-name">{def.name}</div>
                            <div className="hc-coll-item-desc">{def.description}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            {infoTab === "blinds" && (() => {
              const smallTagDef = run.smallTag ? getTagDef(run.smallTag) : null;
              const bigTagDef = run.bigTag ? getTagDef(run.bigTag) : null;
              const statusFor = (kind: "small" | "big" | "boss") => {
                if (run.blind === kind) {
                  if (run.phase === "playing") return "ACTIVE";
                  if (run.phase === "shop" || run.phase === "round_eval" || run.phase === "victory") return "CLEARED";
                  return "UP NEXT";
                }
                if (kind === "small" && (run.blind === "big" || run.blind === "boss")) {
                  return run.skippedBlinds?.includes("small") ? "SKIPPED" : "CLEARED";
                }
                if (kind === "big" && run.blind === "boss") {
                  return run.skippedBlinds?.includes("big") ? "SKIPPED" : "CLEARED";
                }
                return kind.toUpperCase();
              };
              return (
                <div className="hc-ach-list">
                  <div className="hc-ach-row unlocked">
                    <div>
                      <div className="hc-coll-item-name">Small Blind · Ante {run.ante}</div>
                      <div className="hc-coll-item-desc">
                        {smallTagDef
                          ? `${smallTagDef.name}: ${smallTagDef.id === "orbital" ? `Upgrade ${HAND_TABLE[getOrbitalHand(run, "small")].name} by 3 levels` : smallTagDef.description}`
                          : "Skip reward available"}
                      </div>
                    </div>
                    <span className="hc-ach-badge">{statusFor("small")}</span>
                  </div>
                  <div className="hc-ach-row unlocked">
                    <div>
                      <div className="hc-coll-item-name">Big Blind · Ante {run.ante}</div>
                      <div className="hc-coll-item-desc">
                        {bigTagDef
                          ? `${bigTagDef.name}: ${bigTagDef.id === "orbital" ? `Upgrade ${HAND_TABLE[getOrbitalHand(run, "big")].name} by 3 levels` : bigTagDef.description}`
                          : "Skip reward available"}
                      </div>
                    </div>
                    <span className="hc-ach-badge">{statusFor("big")}</span>
                  </div>
                  <div className="hc-ach-row unlocked">
                    <div>
                      <div className="hc-coll-item-name">{BOSS_BLINDS[run.bossBlind].name}</div>
                      <div className="hc-coll-item-desc">{getBossDescription(run.bossBlind, run.oxHandId)}</div>
                    </div>
                    <span className="hc-ach-badge">{statusFor("boss")}</span>
                  </div>
                  <div className="hc-modal-foot">
                    {DECK_DEFS[run.deck ?? "red"].name} · {STAKE_DEFS[run.stake ?? "white"].name} · Free Rerolls: {run.freeRerolls} · Pending Tags: {run.pendingTags?.length ?? 0}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {openPack && packMinimized && (
        <div
          className="hc-banner"
          style={{
            position: "absolute",
            top: 10,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 80,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span>{openPack.offer.name} waiting</span>
          <button type="button" className="hc-btn-play sm" onClick={() => setPackMinimized(false)}>
            Back to Pack
          </button>
        </div>
      )}

      {openPack && !packMinimized && (
        <div className="hc-pack-tray" role="region" aria-label={openPack.offer.name}>
          <div style={{ display: "grid", gap: "8px" }}>
            <div className="hc-modal-head">
              <strong>
                {openPack.result
                  ? `${openPack.result.title} · Result`
                  : `${openPack.offer.name} · Pick ${openPack.picksRemaining}`}
              </strong>
              <div style={{ display: "flex", gap: "6px" }}>
                {!openPack.result && (openPack.offer.kind === "buffoon" || openPack.offer.kind === "standard") && (
                  <button type="button" className="hc-btn-sub" onClick={() => setPackMinimized(true)}>
                    {openPack.offer.kind === "buffoon" ? "Manage Jokers" : "View Table"}
                  </button>
                )}
                {!openPack.result && openPack.offer.kind === "standard" && (
                  <button type="button" className="hc-btn-sub" onClick={() => setShowDeck(true)}>
                    Deck
                  </button>
                )}
                {openPack.result ? (
                  <button
                    type="button"
                    className="hc-btn-play sm"
                    onClick={() => {
                      if (openPack.picksRemaining > 0 && openPack.choices.length > 0) {
                        const destroyed = new Set(openPack.result?.destroyedIds ?? []);
                        const nextCards = openPack.result?.cards.filter((c) => !destroyed.has(c.id));
                        setOpenPack((prev) => prev ? { ...prev, result: undefined, packCards: nextCards ?? prev.packCards } : prev);
                      } else {
                        closePackAndCheckQueue(run);
                      }
                    }}
                  >
                    Continue
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hc-btn-sub"
                    onClick={() => {
                      closePackAndCheckQueue(run);
                      setStatusBanner(null);
                    }}
                  >
                    Skip
                  </button>
                )}
              </div>
            </div>
            {openPack.result ? (
              <div style={{ display: "grid", gap: "10px", textAlign: "center" }}>
                <div style={{ color: "#fde68a", fontSize: "14px", fontWeight: 700 }}>
                  {openPack.result.summary}
                </div>
                {openPack.result.cards.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "center", padding: "6px 0" }}>
                    {openPack.result.cards.map((card) => {
                      const isAdded = openPack.result!.addedIds.includes(card.id);
                      const isModified = openPack.result!.modifiedIds.includes(card.id);
                      const isDestroyed = openPack.result!.destroyedIds.includes(card.id);
                      const badge = isDestroyed ? "Destroyed" : isAdded ? "Added" : isModified ? "Modified" : null;
                      const badgeTone = isDestroyed ? "destroyed" : isAdded ? "added" : "modified";
                      return (
                        <div
                          key={`${badgeTone}-${card.id}`}
                          className={`hc-pack-card-wrap${isDestroyed ? " destroyed" : ""}`}
                        >
                          {badge && <span className={`hc-pack-diff-badge ${badgeTone}`}>{badge}</span>}
                          <HighcardCard card={card} compact disabled />
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="hc-overlay-actions">
                  <button
                    type="button"
                    className="hc-btn-play"
                    onClick={() => closePackAndCheckQueue(run)}
                  >
                    Continue
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Show targetable, reorderable cards WHILE deciding inside Tarot/Spectral packs */}
                {openPack.packCards && openPack.packCards.length > 0 && (
                  <div style={{ display: "grid", gap: "6px" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", justifyContent: "center", padding: "2px 0" }}>
                      {openPack.packCards.map((card, idx) => {
                        const isPicked = openPack.packSelectedIds?.includes(card.id) ?? false;
                        return (
                          <HighcardCard
                            key={card.id}
                            card={card}
                            compact
                            selected={isPicked}
                            draggable
                            onDragStart={() => {
                              dragPackCardIdx.current = idx;
                            }}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => {
                              const from = dragPackCardIdx.current;
                              dragPackCardIdx.current = null;
                              if (from === null || from === idx) return;
                              setOpenPack((prev) => {
                                if (!prev?.packCards) return prev;
                                const nextCards = [...prev.packCards];
                                const [moved] = nextCards.splice(from, 1);
                                nextCards.splice(idx, 0, moved);
                                return { ...prev, packCards: nextCards };
                              });
                              if (soundOn) highcardAudio.reorder();
                            }}
                            onClick={() => {
                              setOpenPack((prev) => {
                                if (!prev) return prev;
                                const cur = prev.packSelectedIds ?? [];
                                const nextIds = cur.includes(card.id)
                                  ? cur.filter((id) => id !== card.id)
                                  : [...cur, card.id];
                                return { ...prev, packSelectedIds: nextIds };
                              });
                            }}
                          />
                        );
                      })}
                    </div>
                    <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "8px", fontSize: "11px", color: "#cbd5e1" }}>
                      <span>Select card(s) to target, drag to reorder</span>
                      {openPack.packSelectedIds?.length === 1 && (
                        <>
                          <button
                            type="button"
                            className="hc-btn-sub"
                            style={{ padding: "1px 6px", fontSize: "11px" }}
                            aria-label="Move selected pack card left"
                            onClick={() => {
                              const id = openPack.packSelectedIds![0];
                              setOpenPack((prev) => {
                                if (!prev?.packCards) return prev;
                                const idx = prev.packCards.findIndex((c) => c.id === id);
                                if (idx <= 0) return prev;
                                const nextCards = [...prev.packCards];
                                const [moved] = nextCards.splice(idx, 1);
                                nextCards.splice(idx - 1, 0, moved);
                                return { ...prev, packCards: nextCards };
                              });
                              if (soundOn) highcardAudio.reorder();
                            }}
                          >
                            ‹
                          </button>
                          <button
                            type="button"
                            className="hc-btn-sub"
                            style={{ padding: "1px 6px", fontSize: "11px" }}
                            aria-label="Move selected pack card right"
                            onClick={() => {
                              const id = openPack.packSelectedIds![0];
                              setOpenPack((prev) => {
                                if (!prev?.packCards) return prev;
                                const idx = prev.packCards.findIndex((c) => c.id === id);
                                if (idx < 0 || idx >= prev.packCards.length - 1) return prev;
                                const nextCards = [...prev.packCards];
                                const [moved] = nextCards.splice(idx, 1);
                                nextCards.splice(idx + 1, 0, moved);
                                return { ...prev, packCards: nextCards };
                              });
                              if (soundOn) highcardAudio.reorder();
                            }}
                          >
                            ›
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
                <div className="hc-shop-offers">
                  {openPack.choices.map((choice) => {
                    if ("rank" in choice || choice.kind === "card") {
                      const cardObj = "rank" in choice ? choice : choice.card;
                      return (
                        <div key={choice.id} className="hc-shop-item" style={{ alignItems: "center" }}>
                          <HighcardCard card={cardObj} compact disabled />
                          <button
                            type="button"
                            className="hc-btn-play sm"
                            onClick={() => handlePickPackChoice(cardObj)}
                          >
                            Add to Deck
                          </button>
                        </div>
                      );
                    }
                    return (
                      <div key={choice.id} className={`hc-shop-item kind-${choice.kind}`}>
                        <PixelSpriteView
                          sprite={
                            choice.kind === "joker"
                              ? getJokerSprite(choice.jokerId)
                              : choice.kind === "planet"
                                ? getPlanetSprite(choice.handId)
                                : choice.kind === "spectral"
                                  ? getSpectralSprite(choice.spectralId)
                                  : getTarotSprite(choice.tarotId)
                          }
                          size={32}
                        />
                        <div className="hc-joker-name">{choice.name}</div>
                        <div className="hc-joker-desc">
                          {choice.kind === "joker"
                            ? JOKER_DEFS[choice.jokerId].description
                            : choice.kind === "planet"
                              ? `${HAND_TABLE[choice.handId].name} (+${HAND_TABLE[choice.handId].levelChips}/+${HAND_TABLE[choice.handId].levelMult})`
                              : choice.kind === "spectral"
                                ? choice.description
                                : getTarotHint(choice, run.lastUsedConsumable)}
                        </div>
                        <button
                          type="button"
                          className="hc-btn-play sm"
                          onClick={() => handlePickPackChoice(choice)}
                        >
                          {choice.kind === "tarot" || choice.kind === "spectral" ? "Use" : "Pick"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showDeck && (
        <div className="hc-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowDeck(false)}>
          <div className="hc-modal" style={{ maxWidth: "620px" }} onClick={(e) => e.stopPropagation()}>
            <div className="hc-modal-head">
              <strong>
                Deck Viewer · Draw Pile ({run.drawPile.length}) · Hand ({run.hand.length}) · Discard ({run.discardPile.length})
              </strong>
              <button type="button" className="hc-btn-sub" onClick={() => setShowDeck(false)}>
                Close
              </button>
            </div>
            <div className="hc-coll-tabs">
              <button
                type="button"
                className={`hc-coll-tab${deckViewMode === "draw" ? " active" : ""}`}
                onClick={() => setDeckViewMode("draw")}
              >
                Draw Pile ({run.drawPile.length})
              </button>
              <button
                type="button"
                className={`hc-coll-tab${deckViewMode === "full" ? " active" : ""}`}
                onClick={() => setDeckViewMode("full")}
              >
                Full Deck ({run.drawPile.length + run.hand.length + run.discardPile.length})
              </button>
            </div>
            <div className="hc-modal-foot" style={{ minHeight: "20px", color: "#fde68a" }}>
              {inspectedDeckCard ?? "Hover, focus, or tap any card below to inspect its modifiers."}
            </div>
            {(["spades", "hearts", "clubs", "diamonds"] as const).map((suit) => {
              const sourcePool =
                deckViewMode === "full"
                  ? [...run.drawPile, ...run.hand, ...run.discardPile]
                  : run.drawPile;
              const suitCards = sortCards(
                sourcePool.filter((c) => c.suit === suit),
                "rank",
              );
              const sym = suit === "spades" ? "♠" : suit === "hearts" ? "♥" : suit === "clubs" ? "♣" : "♦";
              const col = suit === "hearts" ? "#fb7185" : suit === "diamonds" ? "#fdba74" : suit === "clubs" ? "#86efac" : "#e2e8f0";
              return (
                <div key={suit} className="hc-deck-suit-row">
                  <span className="hc-deck-suit-label" style={{ color: col }}>
                    {sym} ({suitCards.length})
                  </span>
                  <div className="hc-deck-suit-cards">
                    {suitCards.length === 0 ? (
                      <span style={{ color: "#64748b", fontSize: "13px" }}>
                        {deckViewMode === "full" ? "None in Deck" : "None left in Draw"}
                      </span>
                    ) : (
                      suitCards.map((c) => {
                        const isDebuffed = isCardDebuffedByBoss(c, activeBoss, run.playedCardIdsThisAnte);
                        const modParts = [
                          c.enhancement !== "none" ? c.enhancement : null,
                          c.edition !== "base" ? c.edition : null,
                          c.seal !== "none" ? `${c.seal} seal` : null,
                          isDebuffed ? "debuffed" : null,
                        ].filter(Boolean);
                        const desc = `${formatRank(c.rank)} of ${suit}${modParts.length > 0 ? ` (${modParts.join(", ")})` : ""}`;
                        return (
                          <span
                            key={c.id}
                            tabIndex={0}
                            className={`hc-deck-pip${c.enhancement !== "none" ? ` enh-${c.enhancement}` : ""}${
                              isDebuffed ? " debuffed" : ""
                            }`}
                            title={desc}
                            aria-label={desc}
                            onMouseEnter={() => setInspectedDeckCard(desc)}
                            onFocus={() => setInspectedDeckCard(desc)}
                            onClick={() => setInspectedDeckCard(desc)}
                          >
                            {formatRank(c.rank)}
                            {c.edition !== "base" && <small className="hc-deck-tag">✦</small>}
                            {c.seal !== "none" && (
                              <span
                                className={`hc-deck-seal seal-${c.seal}`}
                                aria-label={`${c.seal} seal`}
                              />
                            )}
                          </span>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
            <div className="hc-modal-foot">
              Draw: {run.drawPile.length} · Hand: {run.hand.length} · Discard: {run.discardPile.length} · Total Deck: {run.drawPile.length + run.hand.length + run.discardPile.length}
            </div>
          </div>
        </div>
      )}

      {renderCollectionModal()}
      {renderLeaderboardModal()}
      {renderSettingsModal()}
      {renderConfirmModal()}
      {renderRotateOverlay()}
    </div>
  );
}
