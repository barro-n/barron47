"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getBeeRank } from "@/app/lib/spelling-bee";
import { getWordleCycleDate } from "@/app/lib/wordle";
import "./spelling-bee.css";

const BEE_STATE_KEY = "barron47-spelling-bee-state-v1";

type SavedBeeState = {
  date: string;
  puzzleNumber: number;
  foundWords: string[];
  pangramsFound: string[];
  score: number;
};

type BeeMeta = {
  date: string;
  puzzleNumber: number;
  centerLetter: string;
  outerLetters: string[];
  maxScore: number;
  wordCount: number;
};

function loadSavedBee(today: string): SavedBeeState | null {
  try {
    const raw = window.localStorage.getItem(BEE_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedBeeState>;
    if (
      parsed.date === today &&
      Array.isArray(parsed.foundWords) &&
      typeof parsed.score === "number"
    ) {
      return {
        date: parsed.date,
        puzzleNumber: typeof parsed.puzzleNumber === "number" ? parsed.puzzleNumber : 1,
        foundWords: parsed.foundWords.filter((w): w is string => typeof w === "string"),
        pangramsFound: Array.isArray(parsed.pangramsFound)
          ? parsed.pangramsFound.filter((w): w is string => typeof w === "string")
          : [],
        score: parsed.score,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export default function SpellingBeeGame() {
  const [meta, setMeta] = useState<BeeMeta | null>(null);
  const [outerOrder, setOuterOrder] = useState<string[]>([]);
  const [currentInput, setCurrentInput] = useState("");
  const [foundWords, setFoundWords] = useState<string[]>([]);
  const [pangramsFound, setPangramsFound] = useState<string[]>([]);
  const [score, setScore] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [shake, setShake] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const showToast = useCallback((msg: string, duration = 1600) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, duration);
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const res = await fetch("/api/spelling-bee/today", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as BeeMeta;
        if (!active) return;
        setMeta(data);
        setOuterOrder(data.outerLetters);
        const saved = loadSavedBee(data.date || getWordleCycleDate());
        if (saved) {
          setFoundWords(saved.foundWords);
          setPangramsFound(saved.pangramsFound);
          setScore(saved.score);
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
    if (!hydrated || !meta) return;
    try {
      const payload: SavedBeeState = {
        date: meta.date,
        puzzleNumber: meta.puzzleNumber,
        foundWords,
        pangramsFound,
        score,
      };
      window.localStorage.setItem(BEE_STATE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [hydrated, meta, foundWords, pangramsFound, score]);

  const rank = useMemo(
    () => getBeeRank(score, meta?.maxScore ?? 1),
    [score, meta?.maxScore],
  );

  const shuffleOuter = useCallback(() => {
    setOuterOrder((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
      return next;
    });
  }, []);

  const triggerShake = useCallback(() => {
    setShake(true);
    window.setTimeout(() => setShake(false), 360);
  }, []);

  const submitWord = useCallback(async () => {
    if (!meta || submitting) return;
    const word = currentInput.trim().toUpperCase();
    if (!word) return;
    if (word.length < 4) {
      showToast("Too short");
      triggerShake();
      return;
    }
    if (!word.includes(meta.centerLetter)) {
      showToast(`Missing center letter (${meta.centerLetter})`);
      triggerShake();
      return;
    }
    if (foundWords.includes(word)) {
      showToast("Already found");
      triggerShake();
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/spelling-bee/guess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word, date: meta.date, foundWords }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        word?: string;
        points?: number;
        isPangram?: boolean;
      };
      if (!res.ok || !data.ok || !data.word || typeof data.points !== "number") {
        showToast(data.error || "Not in word list");
        triggerShake();
        return;
      }
      setFoundWords((prev) => [...prev, data.word!].sort());
      if (data.isPangram) {
        setPangramsFound((prev) => [...prev, data.word!]);
      }
      setScore((prev) => prev + data.points!);
      setCurrentInput("");
      showToast(
        data.isPangram ? `PANGRAM! +${data.points}` : `Nice! +${data.points}`,
        data.isPangram ? 2200 : 1200,
      );
    } catch {
      showToast("Network error");
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  }, [meta, submitting, currentInput, foundWords, showToast, triggerShake]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !meta) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        void submitWord();
      } else if (e.key === "Backspace") {
        setCurrentInput((prev) => prev.slice(0, -1));
      } else if (e.key === " ") {
        e.preventDefault();
        shuffleOuter();
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        const letter = e.key.toUpperCase();
        setCurrentInput((prev) => (prev.length < 18 ? prev + letter : prev));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [meta, submitWord, shuffleOuter]);

  if (!meta) {
    return (
      <section className="bee-shell" aria-label="Spelling Bee">
        <div className="bee-loading">Loading today&apos;s Spelling Bee…</div>
      </section>
    );
  }

  return (
    <section className="bee-shell" aria-label="Spelling Bee">
      <div className="bee-header">
        <div>
          <span className="bee-kicker">DAILY PUZZLE #{meta.puzzleNumber}</span>
          <h2 className="bee-title">Spelling Bee</h2>
        </div>
        <div className="bee-score-pill">
          <strong>{rank.name}</strong>
          <span>{score} pts</span>
        </div>
      </div>

      <div className="bee-progress-wrap">
        <div className="bee-progress-bar">
          <span style={{ width: `${rank.pct}%` }} />
        </div>
        <div className="bee-progress-meta">
          <span>{foundWords.length} / {meta.wordCount} words</span>
          {rank.nextName && rank.nextAt !== null && (
            <span>Next: {rank.nextName} ({rank.nextAt})</span>
          )}
        </div>
      </div>

      <div className="bee-layout">
        <div className="bee-play-col">
          <div className={`bee-input-wrap${shake ? " shake" : ""}`}>
            {toast && <div className="bee-toast" role="status">{toast}</div>}
            <div className="bee-input" aria-live="polite">
              {currentInput ? (
                currentInput.split("").map((ch, idx) => (
                  <span
                    key={idx}
                    className={
                      ch === meta.centerLetter
                        ? "bee-ch center"
                        : meta.outerLetters.includes(ch)
                          ? "bee-ch"
                          : "bee-ch invalid"
                    }
                  >
                    {ch}
                  </span>
                ))
              ) : (
                <span className="bee-placeholder">Type or click</span>
              )}
              <span className="bee-cursor" aria-hidden="true" />
            </div>
          </div>

          <div className="bee-hive" aria-label="Letter honeycomb">
            <div className="bee-hex-row top">
              <button type="button" className="bee-hex" onClick={() => setCurrentInput((p) => p + (outerOrder[0] ?? ""))}>
                {outerOrder[0]}
              </button>
              <button type="button" className="bee-hex" onClick={() => setCurrentInput((p) => p + (outerOrder[1] ?? ""))}>
                {outerOrder[1]}
              </button>
            </div>
            <div className="bee-hex-row mid">
              <button type="button" className="bee-hex" onClick={() => setCurrentInput((p) => p + (outerOrder[2] ?? ""))}>
                {outerOrder[2]}
              </button>
              <button
                type="button"
                className="bee-hex center"
                aria-label={`Center letter ${meta.centerLetter}`}
                onClick={() => setCurrentInput((p) => p + meta.centerLetter)}
              >
                {meta.centerLetter}
              </button>
              <button type="button" className="bee-hex" onClick={() => setCurrentInput((p) => p + (outerOrder[3] ?? ""))}>
                {outerOrder[3]}
              </button>
            </div>
            <div className="bee-hex-row bot">
              <button type="button" className="bee-hex" onClick={() => setCurrentInput((p) => p + (outerOrder[4] ?? ""))}>
                {outerOrder[4]}
              </button>
              <button type="button" className="bee-hex" onClick={() => setCurrentInput((p) => p + (outerOrder[5] ?? ""))}>
                {outerOrder[5]}
              </button>
            </div>
          </div>

          <div className="bee-controls">
            <button
              type="button"
              className="bee-btn"
              onClick={() => setCurrentInput((p) => p.slice(0, -1))}
            >
              Delete
            </button>
            <button
              type="button"
              className="bee-btn icon"
              aria-label="Shuffle letters"
              title="Shuffle (Space)"
              onClick={shuffleOuter}
            >
              ↻
            </button>
            <button
              type="button"
              className="bee-btn enter"
              disabled={submitting}
              onClick={() => void submitWord()}
            >
              Enter
            </button>
          </div>
        </div>

        <aside className="bee-found-panel">
          <h3>You have found {foundWords.length} word{foundWords.length === 1 ? "" : "s"}</h3>
          {foundWords.length === 0 ? (
            <p className="bee-found-empty">Find words using at least 4 letters and always include <strong>{meta.centerLetter}</strong>.</p>
          ) : (
            <ul className="bee-found-list">
              {foundWords.map((w) => (
                <li key={w} className={pangramsFound.includes(w) ? "pangram" : undefined}>
                  {w}
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </section>
  );
}
