"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppLoadingBar } from "@/app/components/AppLoadingBar";
import { RoleBadge } from "@/app/components/RoleBadge";
import type { RoleBadgeData } from "@/app/lib/roles-store";
import { getContrastBoxColors } from "@/app/lib/color-contrast";
import { getFlagUrl } from "@/app/lib/flags";
import {
  clearPendingTypesiteScore,
  loadPendingTypesiteScore,
  savePendingTypesiteScore,
} from "./pending-score";
import { generateWords } from "./words";
import "./typesite.css";

const WORD_COUNT = 50;
const MAX_EXTRA_CHARS = 12;

type AuthUser = {
  id: string;
  username: string;
  tier: "t1" | "t2";
  color?: string | null;
  flag?: string | null;
  customRole?: RoleBadgeData | null;
};

type LeaderboardEntry = {
  id: string;
  userId: string;
  username: string;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  elapsedSec: number;
  createdAt: string;
  rank: number;
  color: string | null;
  avatarUrl?: string | null;
  flag: string | null;
};

type WpmSample = { sec: number; wpm: number; raw: number };

type TestResult = {
  wpm: number;
  rawWpm: number;
  accuracy: number;
  elapsedSec: number;
  correctChars: number;
  incorrectChars: number;
  extraChars: number;
  missedChars: number;
  qualified: boolean;
  rank: number | null;
  isPersonalBest: boolean;
  madeLeaderboard: boolean;
  saveError?: string;
};

export default function TypesiteApp() {
  const [view, setView] = useState<"test" | "leaderboard">("test");
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const currentUserRef = useRef<AuthUser | null>(null);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [bootProgress, setBootProgress] = useState(20);

  const [words, setWords] = useState<string[]>(() => generateWords(WORD_COUNT));
  const [typedWords, setTypedWords] = useState<string[]>(() => Array(WORD_COUNT).fill(""));
  const [wordIdx, setWordIdx] = useState(0);
  const [started, setStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  const [liveWpm, setLiveWpm] = useState(0);
  const [liveTime, setLiveTime] = useState(0);
  const [result, setResult] = useState<TestResult | null>(null);
  const [scrollLine, setScrollLine] = useState(0);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [lbLoading, setLbLoading] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const wordsListRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLCanvasElement>(null);

  const startedAtRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const samplesRef = useRef<WpmSample[]>([]);
  const keystrokesRef = useRef({ total: 0, correct: 0 });
  const wordsRef = useRef(words);
  const typedWordsRef = useRef(typedWords);
  const wordIdxRef = useRef(0);
  const finishedRef = useRef(false);

  const loadLeaderboard = useCallback(async () => {
    setLbLoading(true);
    try {
      const res = await fetch("/api/typesite/leaderboard", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { entries?: LeaderboardEntry[] };
      if (Array.isArray(data.entries)) setLeaderboard(data.entries);
    } catch {
      // ignore transient errors
    } finally {
      setLbLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = window.setTimeout(() => {
      if (!active) return;
      const lbTask = loadLeaderboard().then(() => {
        if (active) setBootProgress((p) => Math.max(p, 65));
      });
      const sessionTask = fetch("/api/auth/session", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((raw) => {
          if (!active) return;
          const data = raw as { authenticated?: boolean; user?: AuthUser } | null;
          const user = data?.authenticated && data.user?.username ? data.user : null;
          currentUserRef.current = user;
          setCurrentUser(user);
          setBootProgress((p) => Math.max(p, 85));

          // Auto-submit a saved guest run right after account creation / sign-in
          if (user) {
            const pending = loadPendingTypesiteScore();
            if (pending) {
              void fetch("/api/typesite/leaderboard", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  wpm: pending.wpm,
                  rawWpm: pending.rawWpm,
                  accuracy: pending.accuracy,
                  elapsedSec: pending.elapsedSec,
                }),
              })
                .then(async (res) => {
                  if (!res.ok) return;
                  const saved = (await res.json().catch(() => ({}))) as {
                    entries?: LeaderboardEntry[];
                    rank?: number | null;
                    qualified?: boolean;
                  };
                  clearPendingTypesiteScore();
                  if (Array.isArray(saved.entries)) setLeaderboard(saved.entries);
                  if (saved.qualified && saved.rank) {
                    setPendingNotice(
                      `Saved your ${pending.wpm} wpm run — Rank #${saved.rank}.`,
                    );
                  } else if (saved.qualified) {
                    setPendingNotice(`Saved your ${pending.wpm} wpm run.`);
                  }
                })
                .catch(() => {});
            }
          }
        })
        .catch(() => {
          if (active) {
            currentUserRef.current = null;
            setCurrentUser(null);
          }
        });

      void Promise.all([lbTask, sessionTask]).finally(() => {
        if (!active) return;
        setBootProgress(100);
        setAuthChecked(true);
      });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(init);
    };
  }, [loadLeaderboard]);

  const updateCaret = useCallback((idx: number, typedLen: number) => {
    const listEl = wordsListRef.current;
    const caretEl = caretRef.current;
    if (!listEl || !caretEl) return;
    const wordEl = listEl.children[idx] as HTMLElement | undefined;
    if (!wordEl) return;

    const lineH = wordEl.offsetHeight || 44;
    const currentLine = Math.round(wordEl.offsetTop / lineH);
    const desiredScroll = Math.max(0, currentLine - 1);
    setScrollLine(desiredScroll);

    let left = wordEl.offsetLeft;
    if (typedLen > 0) {
      const refIdx = Math.min(typedLen - 1, wordEl.children.length - 1);
      const refEl = wordEl.children[refIdx] as HTMLElement | undefined;
      if (refEl) {
        left = wordEl.offsetLeft + refEl.offsetLeft + refEl.offsetWidth;
      }
    }
    const top = wordEl.offsetTop - desiredScroll * lineH;
    caretEl.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  }, []);

  useEffect(() => {
    if (view === "test" && !finished) {
      const frame = window.requestAnimationFrame(() => {
        updateCaret(wordIdx, (typedWords[wordIdx] || "").length);
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [view, finished, wordIdx, typedWords, words, updateCaret]);

  const drawChart = useCallback((samples: WpmSample[], finalWpm: number) => {
    const canvas = chartRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const pts = samples.length > 0 ? samples : [{ sec: 1, wpm: finalWpm, raw: finalWpm }];
    const maxVal = Math.max(40, ...pts.map((p) => Math.max(p.wpm, p.raw)), finalWpm) * 1.15;
    const padL = 36;
    const padR = 14;
    const padT = 12;
    const padB = 22;
    const cw = w - padL - padR;
    const ch = h - padT - padB;

    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.fillStyle = "#969aa4";
    ctx.font = "10px monospace";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + (ch * i) / 3;
      const val = Math.round(maxVal * (1 - i / 3));
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.fillText(String(val), 4, y + 3);
    }

    const toX = (i: number) => (pts.length <= 1 ? padL + cw / 2 : padL + (i / (pts.length - 1)) * cw);
    const toY = (val: number) => padT + ch - (val / maxVal) * ch;

    // Raw line
    ctx.strokeStyle = "rgba(150,154,164,0.45)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(toX(i), toY(p.raw));
      else ctx.lineTo(toX(i), toY(p.raw));
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // WPM line
    ctx.strokeStyle = "#e51923";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(toX(i), toY(p.wpm));
      else ctx.lineTo(toX(i), toY(p.wpm));
    });
    ctx.stroke();

    pts.forEach((p, i) => {
      ctx.fillStyle = "#e51923";
      ctx.beginPath();
      ctx.arc(toX(i), toY(p.wpm), 2.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }, []);

  useEffect(() => {
    if (result) {
      drawChart(samplesRef.current, result.wpm);
    }
  }, [result, drawChart]);

  const computeMetrics = useCallback(() => {
    const start = startedAtRef.current;
    if (!start) return { wpm: 0, raw: 0, elapsed: 0 };
    const elapsed = (performance.now() - start) / 1000;
    if (elapsed <= 0.1) return { wpm: 0, raw: 0, elapsed };

    let correctChars = 0;
    let totalTyped = 0;
    const wList = wordsRef.current;
    const tList = typedWordsRef.current;
    const curIdx = wordIdxRef.current;

    for (let i = 0; i <= curIdx && i < wList.length; i++) {
      const target = wList[i];
      const typed = tList[i] || "";
      totalTyped += typed.length;
      const minLen = Math.min(target.length, typed.length);
      for (let j = 0; j < minLen; j++) {
        if (typed[j] === target[j]) correctChars++;
      }
      if (i < curIdx) {
        totalTyped += 1;
        if (typed === target) correctChars += 1;
      }
    }

    const minutes = elapsed / 60;
    return {
      wpm: Math.round(correctChars / 5 / minutes),
      raw: Math.round(totalTyped / 5 / minutes),
      elapsed,
    };
  }, []);

  const startNewTest = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const fresh = generateWords(WORD_COUNT);
    const emptyTyped = Array<string>(WORD_COUNT).fill("");
    wordsRef.current = fresh;
    typedWordsRef.current = emptyTyped;
    wordIdxRef.current = 0;
    startedAtRef.current = null;
    finishedRef.current = false;
    samplesRef.current = [];
    keystrokesRef.current = { total: 0, correct: 0 };

    setWords(fresh);
    setTypedWords(emptyTyped);
    setWordIdx(0);
    setStarted(false);
    setFinished(false);
    setLiveWpm(0);
    setLiveTime(0);
    setResult(null);
    setScrollLine(0);

    window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      updateCaret(0, 0);
    });
  }, [updateCaret]);

  const finishTest = useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const start = startedAtRef.current ?? performance.now();
    const elapsedSec = Math.max(0.5, Math.round(((performance.now() - start) / 1000) * 10) / 10);
    const wList = wordsRef.current;
    const tList = typedWordsRef.current;

    let correctChars = 0;
    let incorrectChars = 0;
    let extraChars = 0;
    let missedChars = 0;

    for (let i = 0; i < wList.length; i++) {
      const target = wList[i];
      const typed = tList[i] || "";
      const minLen = Math.min(target.length, typed.length);
      for (let j = 0; j < minLen; j++) {
        if (typed[j] === target[j]) correctChars++;
        else incorrectChars++;
      }
      if (typed.length > target.length) {
        extraChars += typed.length - target.length;
      } else if (typed.length < target.length) {
        missedChars += target.length - typed.length;
      }
      if (i < wList.length - 1 && typed === target) {
        correctChars += 1;
      }
    }

    const totalTyped = correctChars + incorrectChars + extraChars;
    const minutes = elapsedSec / 60;
    const wpm = Math.max(0, Math.round(correctChars / 5 / minutes));
    const rawWpm = Math.max(0, Math.round(totalTyped / 5 / minutes));
    const denom = Math.max(1, keystrokesRef.current.total);
    const accuracy = Math.min(100, Math.max(0, Math.round((keystrokesRef.current.correct / denom) * 100)));

    samplesRef.current.push({ sec: elapsedSec, wpm, raw: rawWpm });
    setFinished(true);
    setLiveWpm(wpm);
    setLiveTime(elapsedSec);

    // Automatically submit score to persistent leaderboard!
    let nextResult: TestResult = {
      wpm,
      rawWpm,
      accuracy,
      elapsedSec,
      correctChars,
      incorrectChars,
      extraChars,
      missedChars,
      qualified: accuracy >= 75,
      rank: null,
      isPersonalBest: false,
      madeLeaderboard: false,
    };
    setResult(nextResult);

    // Save locally for guests until they sign in / create an account
    if (!currentUserRef.current) {
      if (accuracy >= 75) {
        savePendingTypesiteScore({ wpm, rawWpm, accuracy, elapsedSec });
      }
      setResult(nextResult);
      return;
    }

    try {
      const res = await fetch("/api/typesite/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wpm, rawWpm, accuracy, elapsedSec }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        qualified?: boolean;
        rank?: number | null;
        isPersonalBest?: boolean;
        madeLeaderboard?: boolean;
        entries?: LeaderboardEntry[];
      };
      if (!res.ok) {
        nextResult = { ...nextResult, saveError: data.error || "Could not save score." };
      } else {
        if (Array.isArray(data.entries)) setLeaderboard(data.entries);
        nextResult = {
          ...nextResult,
          qualified: Boolean(data.qualified),
          rank: data.rank ?? null,
          isPersonalBest: Boolean(data.isPersonalBest),
          madeLeaderboard: Boolean(data.madeLeaderboard),
        };
      }
    } catch {
      nextResult = { ...nextResult, saveError: "Network error saving score." };
    }
    setResult(nextResult);
  }, []);

  const ensureTimer = useCallback(() => {
    if (startedAtRef.current !== null) return;
    startedAtRef.current = performance.now();
    setStarted(true);
    timerRef.current = window.setInterval(() => {
      if (finishedRef.current) return;
      const { wpm, raw, elapsed } = computeMetrics();
      setLiveWpm(wpm);
      setLiveTime(elapsed);
      const sec = Math.floor(elapsed);
      if (sec >= 1 && (samplesRef.current.length === 0 || samplesRef.current[samplesRef.current.length - 1].sec < sec)) {
        samplesRef.current.push({ sec, wpm, raw });
      }
    }, 200);
  }, [computeMetrics]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      startNewTest();
      return;
    }
    if (finishedRef.current || e.ctrlKey || e.metaKey || e.altKey) return;

    const idx = wordIdxRef.current;
    const target = wordsRef.current[idx];
    const cur = typedWordsRef.current[idx] || "";

    if (e.key === "Backspace") {
      e.preventDefault();
      if (cur.length > 0) {
        const next = [...typedWordsRef.current];
        next[idx] = cur.slice(0, -1);
        typedWordsRef.current = next;
        setTypedWords(next);
      } else if (idx > 0 && typedWordsRef.current[idx - 1] !== wordsRef.current[idx - 1]) {
        wordIdxRef.current = idx - 1;
        setWordIdx(idx - 1);
      }
      return;
    }

    if (e.key === " ") {
      e.preventDefault();
      if (cur.length === 0) return;
      ensureTimer();
      const nextIdx = idx + 1;
      wordIdxRef.current = nextIdx;
      setWordIdx(nextIdx);
      if (nextIdx >= WORD_COUNT) {
        void finishTest();
      }
      return;
    }

    if (e.key.length === 1) {
      e.preventDefault();
      if (cur.length >= target.length + MAX_EXTRA_CHARS) return;
      ensureTimer();
      const ch = e.key.toLowerCase();
      keystrokesRef.current.total += 1;
      if (cur.length < target.length && ch === target[cur.length]) {
        keystrokesRef.current.correct += 1;
      }
      const next = [...typedWordsRef.current];
      next[idx] = cur + ch;
      typedWordsRef.current = next;
      setTypedWords(next);

      if (idx === WORD_COUNT - 1 && next[idx] === target) {
        void finishTest();
      }
    }
  };

  const myRank = currentUser
    ? leaderboard.find(
        (e) => e.userId === currentUser.id || e.username.toLowerCase() === currentUser.username.toLowerCase(),
      )
    : undefined;

  useEffect(() => {
    if (!authChecked || view !== "test" || finished) return;
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [authChecked, view, finished]);

  if (!authChecked) {
    return <AppLoadingBar name="TypeSite" progress={bootProgress} />;
  }

  return (
    <div
      className="ts-app"
      onClick={(e) => {
        if (view !== "test" || finished) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest("button, a, input, textarea, select")) return;
        inputRef.current?.focus({ preventScroll: true });
      }}
    >
      <header className="ts-topbar">
        <button
          type="button"
          className="ts-brand"
          onClick={() => {
            setView("test");
            if (!finished) window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/typesite/TypeSite.svg"
            alt="typesite"
            style={{ height: 22, width: "auto", display: "block" }}
          />
        </button>

        <nav className="ts-tabs" aria-label="TypeSite navigation">
          <button
            type="button"
            className={`ts-tab${view === "test" ? " active" : ""}`}
            onClick={() => setView("test")}
          >
            test
          </button>
          <button
            type="button"
            className={`ts-tab${view === "leaderboard" ? " active" : ""}`}
            onClick={() => {
              setView("leaderboard");
              void loadLeaderboard();
            }}
          >
            leaderboard
          </button>
        </nav>

        <div className="ts-user-pill">
          {currentUser ? (
            <>
              {getFlagUrl(currentUser.flag) && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={getFlagUrl(currentUser.flag)!}
                  alt=""
                  width={15}
                  height={10}
                  className="ts-flag"
                />
              )}
              <span style={currentUser.color ? { color: currentUser.color } : undefined}>
                {currentUser.username}
              </span>
              <RoleBadge role={currentUser.customRole} size="xs" />
              {myRank && <strong>{myRank.wpm} wpm</strong>}
            </>
          ) : (
            <span>T1 account required</span>
          )}
        </div>
      </header>

      {pendingNotice && (
        <div
          className="ts-result-banner pb"
          role="status"
          style={{ margin: "10px 16px 0", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}
        >
          <span>{pendingNotice}</span>
          <button
            type="button"
            onClick={() => setPendingNotice(null)}
            style={{ background: "transparent", border: 0, color: "inherit", cursor: "pointer", fontWeight: "bold" }}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      )}

      <main className="ts-main">
        {view === "leaderboard" ? (
          <div className="ts-lb-wrap">
            <div className="ts-lb-head">
              <h2>Top 100 Leaderboard</h2>
              <span>50-word lowercase · 75% min acc · auto-saved</span>
            </div>

            {lbLoading && leaderboard.length === 0 ? (
              <p className="ts-lb-empty">Loading leaderboard…</p>
            ) : leaderboard.length === 0 ? (
              <p className="ts-lb-empty">No qualified runs yet. Be the first on the board!</p>
            ) : (
              <div className="ts-lb-list">
                {leaderboard.map((entry) => {
                  const flagUrl = getFlagUrl(entry.flag);
                  const nameColors = entry.color ? getContrastBoxColors(entry.color, "#111111") : null;
                  const isMe =
                    currentUser &&
                    (entry.userId === currentUser.id ||
                      entry.username.toLowerCase() === currentUser.username.toLowerCase());
                  return (
                    <div key={entry.id} className={`ts-lb-row${isMe ? " me" : ""}`}>
                      <span className="ts-lb-rank">#{entry.rank}</span>
                      <span className="ts-lb-user">
                        {entry.avatarUrl && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={entry.avatarUrl}
                            alt=""
                            width={16}
                            height={16}
                            className="ts-lb-avatar"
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
                            className="ts-lb-flag"
                          />
                        )}
                        <a
                          href={`/u/${encodeURIComponent(entry.username)}`}
                          className={`ts-lb-name${nameColors ? " has-color" : ""}`}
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
                      <span className="ts-lb-acc">{entry.accuracy}%</span>
                      <span className="ts-lb-wpm">{entry.wpm} wpm</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : finished && result ? (
          <div className="ts-results">
            <div
              className={`ts-result-banner${
                result.saveError || !result.qualified ? " warn" : result.isPersonalBest ? " pb" : ""
              }`}
              role="status"
            >
              {result.saveError
                ? result.saveError
                : !result.qualified
                  ? `Accuracy ${result.accuracy}% is below the 75% minimum — run not ranked.`
                  : !currentUser
                    ? `Run saved locally (${result.wpm} wpm). Sign in or create a T1 account to post it to the leaderboard.`
                    : result.isPersonalBest && result.rank
                      ? `Auto-saved! New personal best — Rank #${result.rank} (${result.wpm} wpm)`
                      : result.rank
                        ? `Auto-saved! Current best remains Rank #${result.rank}.`
                        : `Auto-saved! Submitted ${result.wpm} wpm.`}
            </div>
            {!currentUser && result.qualified && (
              <div className="ts-gate-actions" style={{ justifyContent: "center" }}>
                <Link href="/signup?next=/typesite" className="ts-btn ts-btn-primary">
                  Create T1 Account
                </Link>
                <Link href="/login?next=/typesite" className="ts-btn ts-btn-ghost">
                  Sign In
                </Link>
              </div>
            )}

            <div className="ts-result-grid">
              <div>
                <div className="ts-big-stat">
                  <span>wpm</span>
                  <strong className="accent">{result.wpm}</strong>
                </div>
                <div className="ts-big-stat">
                  <span>acc</span>
                  <strong>{result.accuracy}%</strong>
                </div>
              </div>
              <div className="ts-chart-wrap">
                <canvas ref={chartRef} width={600} height={150} />
              </div>
            </div>

            <div className="ts-meta-grid">
              <div className="ts-meta-item">
                <span>raw</span>
                <strong>{result.rawWpm}</strong>
              </div>
              <div className="ts-meta-item">
                <span>time</span>
                <strong>{result.elapsedSec}s</strong>
              </div>
              <div className="ts-meta-item">
                <span>chars</span>
                <strong>
                  {result.correctChars}/{result.incorrectChars}/{result.extraChars}/{result.missedChars}
                </strong>
              </div>
              <div className="ts-meta-item">
                <span>test</span>
                <strong>50 words</strong>
              </div>
            </div>

            <div className="ts-gate-actions">
              <button type="button" className="ts-btn ts-btn-primary" onClick={startNewTest}>
                Next Test (Tab)
              </button>
              <button
                type="button"
                className="ts-btn ts-btn-ghost"
                onClick={() => {
                  setView("leaderboard");
                  void loadLeaderboard();
                }}
              >
                View Leaderboard
              </button>
            </div>
          </div>
        ) : (
          <div className={`ts-arena${started ? " is-typing" : ""}`}>
            <div className="ts-mode-strip">
              <div className="ts-mode-pill">
                <span className="ts-mode-dot" />
                <span>50 words · lowercase · no punctuation</span>
              </div>
              {myRank && (
                <div className="ts-target-note">
                  rank <strong>#{myRank.rank}</strong> · pb <strong>{myRank.wpm} wpm</strong>
                </div>
              )}
            </div>

            <div className="ts-hud">
              <span className="ts-hud-val accent">
                {wordIdx}/{WORD_COUNT}
              </span>
              <span className="ts-hud-sub">{liveWpm} wpm</span>
              <span className="ts-hud-sub">{liveTime.toFixed(1)}s</span>
            </div>

            <div
              className="ts-words-stage"
              onClick={() => inputRef.current?.focus({ preventScroll: true })}
            >
              <input
                ref={inputRef}
                type="text"
                className="ts-hidden-input"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-label="Typing input"
                onKeyDown={handleKeyDown}
              />
              <div className="ts-words-viewport">
                <div className="ts-caret" ref={caretRef} />
                <div
                  className="ts-words-list"
                  ref={wordsListRef}
                  style={{ transform: `translateY(${-scrollLine * 44}px)` }}
                >
                  {words.map((target, idx) => {
                    const typed = typedWords[idx] || "";
                    const isPast = idx < wordIdx;
                    const extra = typed.length > target.length ? typed.slice(target.length) : "";
                    const hasError = isPast && typed !== target;
                    return (
                      <div key={`${idx}-${target}`} className={`ts-word${hasError ? " has-error" : ""}`}>
                        {target.split("").map((ch, cIdx) => {
                          let cls = "ts-letter";
                          if (cIdx < typed.length) {
                            cls += typed[cIdx] === ch ? " correct" : " incorrect";
                          }
                          return (
                            <span key={cIdx} className={cls}>
                              {ch}
                            </span>
                          );
                        })}
                        {extra.split("").map((ch, eIdx) => (
                          <span key={`e-${eIdx}`} className="ts-letter extra">
                            {ch}
                          </span>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="ts-controls">
              <button type="button" className="ts-btn ts-btn-ghost" onClick={startNewTest}>
                ↻ New Test
              </button>
              <span className="ts-hint">Tab to restart · Space to advance</span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
