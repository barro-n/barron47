"use client";

import { useCallback, useEffect, useState } from "react";
import { type ConnectionsDifficulty, type ConnectionsGroup } from "@/app/lib/connections";
import { getTodayWordleDate } from "@/app/lib/wordle";
import "./connections.css";

const CONN_STATE_KEY = "barron47-connections-state-v1";

type SavedConnState = {
  date: string;
  puzzleNumber: number;
  remainingWords: string[];
  solvedGroups: ConnectionsGroup[];
  mistakesLeft: number;
  status: "playing" | "won" | "lost";
};

function loadSaved(today: string): SavedConnState | null {
  try {
    const raw = window.localStorage.getItem(CONN_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedConnState>;
    if (
      parsed.date === today &&
      Array.isArray(parsed.remainingWords) &&
      Array.isArray(parsed.solvedGroups) &&
      typeof parsed.mistakesLeft === "number" &&
      (parsed.status === "playing" || parsed.status === "won" || parsed.status === "lost")
    ) {
      return {
        date: parsed.date,
        puzzleNumber: typeof parsed.puzzleNumber === "number" ? parsed.puzzleNumber : 1,
        remainingWords: parsed.remainingWords.filter((w): w is string => typeof w === "string"),
        solvedGroups: parsed.solvedGroups,
        mistakesLeft: parsed.mistakesLeft,
        status: parsed.status,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

const DIFF_LABELS: Record<ConnectionsDifficulty, string> = {
  yellow: "Straightforward",
  green: "Moderate",
  blue: "Tricky",
  purple: "Wordplay",
};

export default function ConnectionsGame() {
  const [date, setDate] = useState("");
  const [puzzleNumber, setPuzzleNumber] = useState(1);
  const [remainingWords, setRemainingWords] = useState<string[]>([]);
  const [solvedGroups, setSolvedGroups] = useState<ConnectionsGroup[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [mistakesLeft, setMistakesLeft] = useState(4);
  const [status, setStatus] = useState<"playing" | "won" | "lost">("playing");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const showToast = useCallback((msg: string, duration = 1800) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, duration);
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const res = await fetch("/api/connections/today", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          date: string;
          puzzleNumber: number;
          words: string[];
        };
        if (!active) return;
        const today = data.date || getTodayWordleDate();
        setDate(today);
        setPuzzleNumber(data.puzzleNumber);
        const saved = loadSaved(today);
        if (saved) {
          setRemainingWords(saved.remainingWords);
          setSolvedGroups(saved.solvedGroups);
          setMistakesLeft(saved.mistakesLeft);
          setStatus(saved.status);
        } else {
          setRemainingWords(data.words);
        }
      } catch {
        // leave empty state if offline
      } finally {
        if (active) setHydrated(true);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !date) return;
    try {
      const payload: SavedConnState = {
        date,
        puzzleNumber,
        remainingWords,
        solvedGroups,
        mistakesLeft,
        status,
      };
      window.localStorage.setItem(CONN_STATE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [hydrated, date, puzzleNumber, remainingWords, solvedGroups, mistakesLeft, status]);

  const toggleWord = (word: string) => {
    if (status !== "playing" || submitting) return;
    setSelected((prev) => {
      if (prev.includes(word)) return prev.filter((w) => w !== word);
      if (prev.length >= 4) return prev;
      return [...prev, word];
    });
  };

  const shuffleWords = () => {
    setRemainingWords((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
      return next;
    });
  };

  const submitGuess = async () => {
    if (status !== "playing" || submitting || selected.length !== 4 || !date) return;
    const isFinalMistake = mistakesLeft <= 1;
    setSubmitting(true);
    try {
      const res = await fetch("/api/connections/guess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          words: selected,
          date,
          solvedIds: solvedGroups.map((g) => g.id),
          reveal: isFinalMistake,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        correct?: boolean;
        oneAway?: boolean;
        error?: string;
        group?: ConnectionsGroup;
        revealGroups?: ConnectionsGroup[];
      };
      if (!res.ok || !data.ok) {
        showToast(data.error || "Invalid guess");
        return;
      }
      if (data.correct && data.group) {
        const nextSolved = [...solvedGroups, data.group];
        const solvedSet = new Set(data.group.words);
        setSolvedGroups(nextSolved);
        setRemainingWords((prev) => prev.filter((w) => !solvedSet.has(w)));
        setSelected([]);
        if (nextSolved.length === 4) {
          setStatus("won");
          showToast("Perfect! You solved it!", 2600);
        }
      } else {
        setShake(true);
        window.setTimeout(() => setShake(false), 380);
        const nextMistakes = Math.max(0, mistakesLeft - 1);
        setMistakesLeft(nextMistakes);
        if (nextMistakes === 0) {
          setStatus("lost");
          if (Array.isArray(data.revealGroups)) {
            setSolvedGroups(data.revealGroups);
            setRemainingWords([]);
          }
          setSelected([]);
          showToast("Out of tries — answers revealed", 2800);
        } else {
          showToast(data.oneAway ? "One away…" : "Not quite — try again");
        }
      }
    } catch {
      showToast("Network error");
    } finally {
      setSubmitting(false);
    }
  };

  if (!hydrated) {
    return (
      <section className="conn-shell" aria-label="Connections">
        <div className="conn-loading">Loading today&apos;s Connections…</div>
      </section>
    );
  }

  return (
    <section className="conn-shell" aria-label="Connections">
      <div className="conn-header">
        <div>
          <span className="conn-kicker">DAILY PUZZLE #{puzzleNumber}</span>
          <h2 className="conn-title">Connections</h2>
        </div>
        <div className="conn-mistakes">
          <span>Mistakes left</span>
          <div className="conn-dots" aria-label={`${mistakesLeft} mistakes remaining`}>
            {Array.from({ length: 4 }, (_, i) => (
              <span key={i} className={`conn-dot${i < mistakesLeft ? " active" : ""}`} />
            ))}
          </div>
        </div>
      </div>

      {toast && <div className="conn-toast" role="status">{toast}</div>}

      <div className="conn-board">
        {solvedGroups.map((group) => (
          <div
            key={group.id}
            className={`conn-solved-row diff-${group.difficulty}`}
            title={DIFF_LABELS[group.difficulty]}
          >
            <strong>{group.title}</strong>
            <span>{group.words.join(", ")}</span>
          </div>
        ))}

        {remainingWords.length > 0 && (
          <div className={`conn-grid${shake ? " shake" : ""}`}>
            {remainingWords.map((word) => {
              const isSel = selected.includes(word);
              return (
                <button
                  key={word}
                  type="button"
                  className={`conn-tile${isSel ? " selected" : ""}`}
                  disabled={status !== "playing" || submitting}
                  aria-pressed={isSel}
                  onClick={() => toggleWord(word)}
                >
                  {word}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {status === "playing" && (
        <div className="conn-controls">
          <button type="button" className="conn-btn" onClick={shuffleWords}>
            Shuffle
          </button>
          <button
            type="button"
            className="conn-btn"
            disabled={selected.length === 0}
            onClick={() => setSelected([])}
          >
            Deselect All
          </button>
          <button
            type="button"
            className="conn-btn submit"
            disabled={selected.length !== 4 || submitting}
            onClick={() => void submitGuess()}
          >
            Submit
          </button>
        </div>
      )}
    </section>
  );
}
