"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildKeyboardStates,
  createEmptyWordleStats,
  formatWordleShareText,
  getWordleCycleDate,
  recordWordleResult,
  type TileState,
  type WordleStats,
} from "@/app/lib/wordle";
import "./wordle.css";

const STATE_KEY = "barron47-wordle-state-v1";
const STATS_KEY = "barron47-wordle-stats-v1";

type SavedGameState = {
  date: string;
  puzzleNumber: number;
  guesses: string[];
  evaluations: TileState[][];
  status: "playing" | "won" | "lost";
  answer: string | null;
};

const KEY_ROWS: readonly (readonly string[])[] = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["ENTER", "Z", "X", "C", "V", "B", "N", "M", "⌫"],
];

function loadSavedState(todayDate: string): SavedGameState | null {
  try {
    const raw = window.localStorage.getItem(STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedGameState>;
    if (
      parsed.date === todayDate &&
      Array.isArray(parsed.guesses) &&
      Array.isArray(parsed.evaluations) &&
      (parsed.status === "playing" || parsed.status === "won" || parsed.status === "lost")
    ) {
      return {
        date: parsed.date,
        puzzleNumber: typeof parsed.puzzleNumber === "number" ? parsed.puzzleNumber : 1,
        guesses: parsed.guesses.slice(0, 6),
        evaluations: parsed.evaluations.slice(0, 6),
        status: parsed.status,
        answer: typeof parsed.answer === "string" ? parsed.answer : null,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function loadStats(): WordleStats {
  try {
    const raw = window.localStorage.getItem(STATS_KEY);
    if (!raw) return createEmptyWordleStats();
    const parsed = JSON.parse(raw) as Partial<WordleStats>;
    if (
      typeof parsed.played === "number" &&
      typeof parsed.won === "number" &&
      typeof parsed.currentStreak === "number" &&
      typeof parsed.maxStreak === "number" &&
      Array.isArray(parsed.distribution) &&
      parsed.distribution.length === 6
    ) {
      return {
        played: parsed.played,
        won: parsed.won,
        currentStreak: parsed.currentStreak,
        maxStreak: parsed.maxStreak,
        distribution: parsed.distribution.map((n) => (typeof n === "number" ? n : 0)) as WordleStats["distribution"],
        lastCompletedDate: typeof parsed.lastCompletedDate === "string" ? parsed.lastCompletedDate : null,
      };
    }
  } catch {
    // ignore storage errors
  }
  return createEmptyWordleStats();
}

export default function WordleGame() {
  const [date, setDate] = useState<string>("");
  const [puzzleNumber, setPuzzleNumber] = useState<number>(1);
  const [guesses, setGuesses] = useState<string[]>([]);
  const [evaluations, setEvaluations] = useState<TileState[][]>([]);
  const [currentGuess, setCurrentGuess] = useState("");
  const [status, setStatus] = useState<"playing" | "won" | "lost">("playing");
  const [answer, setAnswer] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [shakeRow, setShakeRow] = useState(false);
  const [revealRow, setRevealRow] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [stats, setStats] = useState<WordleStats>(() => createEmptyWordleStats());
  const [showStats, setShowStats] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const showToast = useCallback((msg: string, duration = 1800) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, duration);
  }, []);

  // Hydrate today's puzzle metadata from backend and restore local progress
  useEffect(() => {
    let active = true;
    const init = async () => {
      let today = getWordleCycleDate();
      let num = 1;
      try {
        const res = await fetch("/api/wordle/today", { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as { date?: string; puzzleNumber?: number };
          if (typeof data.date === "string") today = data.date;
          if (typeof data.puzzleNumber === "number") num = data.puzzleNumber;
        }
      } catch {
        // Fallback to local UTC date string
      }
      if (!active) return;
      const saved = loadSavedState(today);
      setDate(today);
      setPuzzleNumber(saved?.puzzleNumber ?? num);
      if (saved) {
        setGuesses(saved.guesses);
        setEvaluations(saved.evaluations);
        setStatus(saved.status);
        setAnswer(saved.answer);
      }
      setStats(loadStats());
      setHydrated(true);
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  // Persist today's game state
  useEffect(() => {
    if (!hydrated || !date) return;
    try {
      const payload: SavedGameState = { date, puzzleNumber, guesses, evaluations, status, answer };
      window.localStorage.setItem(STATE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [hydrated, date, puzzleNumber, guesses, evaluations, status, answer]);

  const keyboardStates = useMemo(
    () => buildKeyboardStates(guesses, evaluations),
    [guesses, evaluations],
  );

  const triggerShake = useCallback(() => {
    setShakeRow(true);
    window.setTimeout(() => setShakeRow(false), 380);
  }, []);

  const submitGuess = useCallback(async () => {
    if (status !== "playing" || submitting || !date) return;
    if (currentGuess.length < 5) {
      showToast("Not enough letters");
      triggerShake();
      return;
    }
    const attempt = guesses.length + 1;
    setSubmitting(true);
    try {
      const res = await fetch("/api/wordle/guess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guess: currentGuess, date, attempt }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        guess?: string;
        states?: TileState[];
        solved?: boolean;
        answer?: string;
        puzzleNumber?: number;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.states)) {
        showToast(data.error || "Invalid guess");
        triggerShake();
        return;
      }

      const nextGuesses = [...guesses, data.guess ?? currentGuess];
      const nextEvaluations = [...evaluations, data.states];
      const rowIndex = nextGuesses.length - 1;

      setGuesses(nextGuesses);
      setEvaluations(nextEvaluations);
      setCurrentGuess("");
      setRevealRow(rowIndex);
      if (typeof data.puzzleNumber === "number") setPuzzleNumber(data.puzzleNumber);

      window.setTimeout(() => {
        setRevealRow((prev) => (prev === rowIndex ? null : prev));
      }, 1500);

      if (data.solved) {
        const winPhrases = ["Genius", "Magnificent", "Impressive", "Splendid", "Great", "Phew"];
        setStatus("won");
        if (data.answer) setAnswer(data.answer);
        setStats((prev) => {
          const next = recordWordleResult(prev, date, true, attempt);
          try {
            window.localStorage.setItem(STATS_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
        window.setTimeout(() => {
          showToast(winPhrases[attempt - 1] ?? "Splendid!", 2600);
          setShowStats(true);
        }, 1450);
      } else if (attempt >= 6) {
        setStatus("lost");
        const revealed = data.answer ?? null;
        if (revealed) setAnswer(revealed);
        setStats((prev) => {
          const next = recordWordleResult(prev, date, false, attempt);
          try {
            window.localStorage.setItem(STATS_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
        window.setTimeout(() => {
          if (revealed) showToast(revealed, 3200);
          setShowStats(true);
        }, 1450);
      }
    } catch {
      showToast("Network error — try again");
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  }, [status, submitting, date, currentGuess, guesses, evaluations, showToast, triggerShake]);

  const handleKey = useCallback(
    (key: string) => {
      if (!hydrated || status !== "playing" || submitting) return;
      if (key === "ENTER") {
        void submitGuess();
        return;
      }
      if (key === "BACKSPACE" || key === "⌫") {
        setCurrentGuess((prev) => prev.slice(0, -1));
        return;
      }
      if (/^[A-Z]$/.test(key) && currentGuess.length < 5) {
        setCurrentGuess((prev) => prev + key);
      }
    },
    [hydrated, status, submitting, submitGuess, currentGuess.length],
  );

  // Physical keyboard support (ignored when typing inside inputs/textareas/selects)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (showStats || showHelp) {
        if (e.key === "Escape") {
          setShowStats(false);
          setShowHelp(false);
        }
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        handleKey("ENTER");
      } else if (e.key === "Backspace") {
        handleKey("BACKSPACE");
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        handleKey(e.key.toUpperCase());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleKey, showStats, showHelp]);

  const handleShare = async () => {
    const text = formatWordleShareText(puzzleNumber, evaluations, status === "won");
    try {
      await navigator.clipboard.writeText(text);
      showToast("Copied results to clipboard!");
    } catch {
      showToast("Could not copy automatically");
    }
  };

  const winPct = stats.played > 0 ? Math.round((stats.won / stats.played) * 100) : 0;
  const maxDist = Math.max(1, ...stats.distribution);

  return (
    <section className="wdl-shell" aria-label="Wordle">
      <div className="wdl-header">
        <div>
          <span className="wdl-kicker">DAILY PUZZLE #{puzzleNumber}</span>
          <h2 className="wdl-title">Wordle</h2>
        </div>
        <div className="wdl-header-actions">
          <button
            type="button"
            className="wdl-icon-btn"
            onClick={() => setShowHelp(true)}
            aria-label="How to play Wordle"
            title="How to play"
          >
            ?
          </button>
          <button
            type="button"
            className="wdl-icon-btn"
            onClick={() => setShowStats(true)}
            aria-label="Wordle statistics"
            title="Statistics"
          >
            Stats
          </button>
        </div>
      </div>

      {toast && (
        <div className="wdl-toast" role="status">
          {toast}
        </div>
      )}

      <div className="wdl-board" role="grid" aria-label="Wordle board">
        {Array.from({ length: 6 }, (_, rowIdx) => {
          const isCurrent = rowIdx === guesses.length && status === "playing";
          const word = rowIdx < guesses.length ? guesses[rowIdx] : isCurrent ? currentGuess : "";
          const evalRow = evaluations[rowIdx];
          const isRevealing = revealRow === rowIdx;
          const isWinningRow = status === "won" && rowIdx === guesses.length - 1 && !isRevealing;

          return (
            <div
              key={rowIdx}
              className={`wdl-row${isCurrent && shakeRow ? " shake" : ""}`}
              role="row"
            >
              {Array.from({ length: 5 }, (_, colIdx) => {
                const letter = word[colIdx] ?? "";
                const state = evalRow?.[colIdx];
                const tileClasses = [
                  "wdl-tile",
                  letter ? "filled" : "",
                  state ? `state-${state}` : "",
                  isRevealing ? "flip" : "",
                  isWinningRow ? "bounce" : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                return (
                  <div
                    key={colIdx}
                    className={tileClasses}
                    role="gridcell"
                    aria-label={letter ? `${letter}${state ? `, ${state}` : ""}` : "empty"}
                    style={
                      isRevealing || isWinningRow
                        ? { animationDelay: `${colIdx * (isRevealing ? 180 : 90)}ms` }
                        : undefined
                    }
                  >
                    {letter}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className="wdl-keyboard" aria-label="On-screen keyboard">
        {KEY_ROWS.map((row, rIdx) => (
          <div key={rIdx} className="wdl-key-row">
            {row.map((key) => {
              const keyState = key.length === 1 ? keyboardStates[key] : undefined;
              const isWide = key === "ENTER" || key === "⌫";
              return (
                <button
                  key={key}
                  type="button"
                  className={`wdl-key${isWide ? " wide" : ""}${keyState ? ` state-${keyState}` : ""}`}
                  disabled={status !== "playing" || submitting}
                  onClick={() => handleKey(key)}
                >
                  {key === "ENTER" ? "Enter" : key}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {status !== "playing" && (
        <div className="wdl-complete-bar">
          <span>
            {status === "won"
              ? `Solved in ${guesses.length}/6!`
              : `Answer: ${answer ?? "—"}`}
          </span>
          <button type="button" className="wdl-share-btn" onClick={() => void handleShare()}>
            Share Results
          </button>
        </div>
      )}

      {showHelp && (
        <div className="wdl-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowHelp(false)}>
          <div className="wdl-modal" onClick={(e) => e.stopPropagation()}>
            <div className="wdl-modal-head">
              <h3>How to Play</h3>
              <button type="button" className="wdl-close-btn" onClick={() => setShowHelp(false)}>
                ×
              </button>
            </div>
            <p className="wdl-help-text">Guess the 5-letter word in 6 tries. A new puzzle unlocks every day at midnight UTC.</p>
            <div className="wdl-example-row">
              <div className="wdl-tile state-correct sm">W</div>
              <div className="wdl-tile filled sm">O</div>
              <div className="wdl-tile filled sm">R</div>
              <div className="wdl-tile filled sm">D</div>
              <div className="wdl-tile filled sm">S</div>
            </div>
            <p className="wdl-help-caption"><strong>W</strong> is in the word and in the correct spot.</p>
            <div className="wdl-example-row">
              <div className="wdl-tile filled sm">P</div>
              <div className="wdl-tile state-present sm">L</div>
              <div className="wdl-tile filled sm">A</div>
              <div className="wdl-tile filled sm">N</div>
              <div className="wdl-tile filled sm">T</div>
            </div>
            <p className="wdl-help-caption"><strong>L</strong> is in the word but in the wrong spot.</p>
            <div className="wdl-example-row">
              <div className="wdl-tile filled sm">C</div>
              <div className="wdl-tile filled sm">R</div>
              <div className="wdl-tile state-absent sm">A</div>
              <div className="wdl-tile filled sm">N</div>
              <div className="wdl-tile filled sm">E</div>
            </div>
            <p className="wdl-help-caption"><strong>A</strong> is not in the word in any spot.</p>
          </div>
        </div>
      )}

      {showStats && (
        <div className="wdl-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowStats(false)}>
          <div className="wdl-modal" onClick={(e) => e.stopPropagation()}>
            <div className="wdl-modal-head">
              <h3>Statistics</h3>
              <button type="button" className="wdl-close-btn" onClick={() => setShowStats(false)}>
                ×
              </button>
            </div>
            <div className="wdl-stats-grid">
              <div><strong>{stats.played}</strong><span>Played</span></div>
              <div><strong>{winPct}%</strong><span>Win %</span></div>
              <div><strong>{stats.currentStreak}</strong><span>Streak</span></div>
              <div><strong>{stats.maxStreak}</strong><span>Max</span></div>
            </div>
            <h4 className="wdl-dist-title">Guess Distribution</h4>
            <div className="wdl-dist">
              {stats.distribution.map((count, i) => {
                const widthPct = Math.max(8, Math.round((count / maxDist) * 100));
                const highlight = status === "won" && guesses.length === i + 1;
                return (
                  <div key={i} className="wdl-dist-row">
                    <span>{i + 1}</span>
                    <div className="wdl-dist-bar-wrap">
                      <div
                        className={`wdl-dist-bar${highlight ? " active" : ""}`}
                        style={{ width: `${count > 0 ? widthPct : 8}%` }}
                      >
                        {count}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {status !== "playing" && (
              <button type="button" className="wdl-share-btn full" onClick={() => void handleShare()}>
                Share Results
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
