"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  adjacentCrosswordClue,
  cellKey,
  type CrosswordDirection,
  type CrosswordVariant,
  type PublicCrosswordClue,
  type PublicCrosswordPuzzle,
} from "@/app/lib/crossword";
import "./crossword.css";

type SavedCrosswordState = {
  puzzleId?: string;
  date: string;
  cells: Record<string, string>;
  checks: Record<string, "correct" | "wrong" | "empty">;
  elapsedSec: number;
  solved: boolean;
};

function storageKey(variant: CrosswordVariant): string {
  return `barron47-crossword-${variant}-v1`;
}

function formatClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatCountdown(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function loadSaved(variant: CrosswordVariant, date: string, puzzleId: string): SavedCrosswordState | null {
  try {
    const raw = window.localStorage.getItem(storageKey(variant));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCrosswordState>;
    if (parsed.date !== date || !parsed.cells || typeof parsed.cells !== "object") return null;
    // Earlier saves are safe only for the original built-in puzzle.
    if (parsed.puzzleId !== puzzleId && (parsed.puzzleId || puzzleId.startsWith("usa-"))) return null;
    return {
      date,
      puzzleId,
      cells: parsed.cells as Record<string, string>,
      checks: (parsed.checks && typeof parsed.checks === "object"
        ? parsed.checks
        : {}) as Record<string, "correct" | "wrong" | "empty">,
      elapsedSec: typeof parsed.elapsedSec === "number" ? parsed.elapsedSec : 0,
      solved: Boolean(parsed.solved),
    };
  } catch {
    return null;
  }
}

export default function CrosswordGame({ variant }: { variant: CrosswordVariant }) {
  const [puzzle, setPuzzle] = useState<PublicCrosswordPuzzle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cells, setCells] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, "correct" | "wrong" | "empty">>({});
  const [selected, setSelected] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const [direction, setDirection] = useState<CrosswordDirection>("across");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [solved, setSolved] = useState(false);
  const [countdown, setCountdown] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const activePuzzleRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch(`/api/crossword/today?variant=${variant}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Unable to load today's puzzle.");
        return (await res.json()) as PublicCrosswordPuzzle;
      })
      .then((data) => {
        if (!active) return;
        activePuzzleRef.current = data.date + ":" + data.puzzleId;
        setPuzzle(data);
        setError(null);
        setBusy(false);
        const saved = loadSaved(variant, data.date, data.puzzleId);
        if (saved) {
          setCells(saved.cells);
          setChecks(saved.checks);
          setElapsedSec(saved.elapsedSec);
          setSolved(saved.solved);
        } else {
          setCells({});
          setChecks({});
          setElapsedSec(0);
          setSolved(false);
        }
        // Start with the first clue, so both the selection and orientation agree.
        const firstClue = data.across[0] ?? data.down[0];
        if (firstClue) {
          setSelected({ row: firstClue.row, col: firstClue.col });
          setDirection(firstClue.direction);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load puzzle.");
      });
    return () => {
      active = false;
    };
  }, [variant, reloadKey]);

  // The input only exists after the puzzle has rendered. Don't take focus
  // from another desktop window if the download completed in the background.
  useEffect(() => {
    if (!puzzle?.puzzleId) return;
    const input = inputRef.current;
    const panel = input?.closest(".win-app");
    if (input && (!panel || panel.classList.contains("focused"))) {
      input.focus({ preventScroll: true });
    }
  }, [puzzle?.puzzleId]);

  // Persist progress per day/variant
  useEffect(() => {
    if (!puzzle) return;
    try {
      const payload: SavedCrosswordState = {
        date: puzzle.date,
        puzzleId: puzzle.puzzleId,
        cells,
        checks,
        elapsedSec,
        solved,
      };
      window.localStorage.setItem(storageKey(variant), JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [puzzle, variant, cells, checks, elapsedSec, solved]);

  // Solve timer
  useEffect(() => {
    if (!puzzle || solved) return;
    const t = window.setInterval(() => {
      setElapsedSec((n) => n + 1);
    }, 1000);
    return () => window.clearInterval(t);
  }, [puzzle, solved]);

  // Countdown to next 12:00 PM CST refresh
  useEffect(() => {
    if (!puzzle?.nextRefreshAt) return;
    const targetMs = new Date(puzzle.nextRefreshAt).getTime();
    let refreshed = false;
    const tick = () => {
      const remaining = targetMs - Date.now();
      setCountdown(formatCountdown(remaining));
      if (remaining <= 0 && !refreshed) {
        refreshed = true;
        activePuzzleRef.current = null;
        setPuzzle(null);
        setReloadKey((value) => value + 1);
      }
    };
    const init = window.setTimeout(tick, 0);
    const t = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(t);
    };
  }, [puzzle?.nextRefreshAt]);

  const activeClue: PublicCrosswordClue | null = useMemo(() => {
    if (!puzzle) return null;
    const list = direction === "across" ? puzzle.across : puzzle.down;
    const hit = list.find((cl) => {
      if (direction === "across") {
        return cl.row === selected.row && selected.col >= cl.col && selected.col < cl.col + cl.length;
      }
      return cl.col === selected.col && selected.row >= cl.row && selected.row < cl.row + cl.length;
    });
    return hit ?? list[0] ?? null;
  }, [puzzle, direction, selected]);

  const activeWordKeys = useMemo(() => {
    const set = new Set<string>();
    if (!activeClue) return set;
    for (let i = 0; i < activeClue.length; i++) {
      const r = activeClue.direction === "down" ? activeClue.row + i : activeClue.row;
      const c = activeClue.direction === "across" ? activeClue.col + i : activeClue.col;
      set.add(cellKey(r, c));
    }
    return set;
  }, [activeClue]);

  const isCellOpen = useCallback(
    (r: number, c: number) =>
      Boolean(puzzle && r >= 0 && r < puzzle.rows && c >= 0 && c < puzzle.cols && puzzle.layout[r][c] !== "#"),
    [puzzle],
  );

  const stepCell = useCallback(
    (deltaRow: number, deltaCol: number) => {
      if (!puzzle) return;
      let r = selected.row + deltaRow;
      let c = selected.col + deltaCol;
      while (r >= 0 && r < puzzle.rows && c >= 0 && c < puzzle.cols) {
        if (puzzle.layout[r][c] !== "#") {
          setSelected({ row: r, col: c });
          return;
        }
        r += deltaRow;
        c += deltaCol;
      }
    },
    [puzzle, selected],
  );

  const handleServerCheck = useCallback(
    async (
      mode: "word" | "puzzle" | "reveal-word" | "reveal-puzzle",
      overrideCells?: Record<string, string>,
    ) => {
      if (!puzzle) return;
      const currentKey = puzzle.date + ":" + puzzle.puzzleId;
      setBusy(true);
      try {
        const res = await fetch("/api/crossword/check", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            variant,
            date: puzzle.date,
            puzzleId: puzzle.puzzleId,
            mode,
            cells: overrideCells ?? cells,
            clueNumber: activeClue?.number,
            direction: activeClue?.direction ?? direction,
          }),
        });
        if (activePuzzleRef.current !== currentKey) return;
        if (res.status === 409) {
          activePuzzleRef.current = null;
          setPuzzle(null);
          setReloadKey((value) => value + 1);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          solved?: boolean;
          checked?: Record<string, "correct" | "wrong" | "empty">;
          revealed?: Record<string, string>;
        };
        if (activePuzzleRef.current !== currentKey) return;
        if (data.revealed && Object.keys(data.revealed).length > 0) {
          setCells((prev) => ({ ...prev, ...data.revealed }));
        }
        if (data.checked) {
          setChecks((prev) => ({ ...prev, ...data.checked }));
        }
        if (data.solved) {
          setSolved(true);
        }
      } finally {
        if (activePuzzleRef.current === currentKey) setBusy(false);
      }
    },
    [puzzle, variant, cells, activeClue, direction],
  );

  const setCellLetter = useCallback(
    (r: number, c: number, letter: string) => {
      if (!puzzle || solved) return;
      const k = cellKey(r, c);
      const nextCells = { ...cells, [k]: letter };
      setCells(nextCells);
      setChecks((prev) => {
        if (!prev[k]) return prev;
        const copy = { ...prev };
        delete copy[k];
        return copy;
      });

      if (letter) {
        const nextR = direction === "down" ? r + 1 : r;
        const nextC = direction === "across" ? c + 1 : c;
        if (isCellOpen(nextR, nextC)) {
          setSelected({ row: nextR, col: nextC });
        }
        // Auto-check when every open cell is filled
        let allFilled = true;
        for (let rr = 0; rr < puzzle.rows; rr++) {
          for (let cc = 0; cc < puzzle.cols; cc++) {
            if (puzzle.layout[rr][cc] !== "#" && !nextCells[cellKey(rr, cc)]) {
              allFilled = false;
              break;
            }
          }
          if (!allFilled) break;
        }
        if (allFilled) {
          void handleServerCheck("puzzle", nextCells);
        }
      }
    },
    [puzzle, solved, cells, direction, isCellOpen, handleServerCheck],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement | HTMLDivElement>) => {
      if (!puzzle) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (direction !== "across") setDirection("across");
        else stepCell(0, 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (direction !== "across") setDirection("across");
        else stepCell(0, -1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (direction !== "down") setDirection("down");
        else stepCell(1, 0);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (direction !== "down") setDirection("down");
        else stepCell(-1, 0);
      } else if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const clue = adjacentCrosswordClue(puzzle, direction, selected, e.shiftKey);
        if (clue) {
          e.preventDefault();
          setSelected({ row: clue.row, col: clue.col });
        }
      } else if (e.key === " ") {
        e.preventDefault();
        setDirection((d) => (d === "across" ? "down" : "across"));
      } else if (e.key === "Backspace") {
        e.preventDefault();
        const k = cellKey(selected.row, selected.col);
        if (cells[k]) {
          setCellLetter(selected.row, selected.col, "");
        } else {
          const prevR = direction === "down" ? selected.row - 1 : selected.row;
          const prevC = direction === "across" ? selected.col - 1 : selected.col;
          if (isCellOpen(prevR, prevC)) {
            setSelected({ row: prevR, col: prevC });
            setCellLetter(prevR, prevC, "");
          }
        }
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        setCellLetter(selected.row, selected.col, e.key.toUpperCase());
      }
    },
    [puzzle, direction, stepCell, selected, cells, setCellLetter, isCellOpen],
  );

  const handleCellClick = (r: number, c: number) => {
    if (!isCellOpen(r, c)) return;
    if (selected.row === r && selected.col === c) {
      setDirection((d) => (d === "across" ? "down" : "across"));
    } else {
      setSelected({ row: r, col: c });
    }
    inputRef.current?.focus();
  };

  const handleClueClick = (clue: PublicCrosswordClue) => {
    setDirection(clue.direction);
    setSelected({ row: clue.row, col: clue.col });
    inputRef.current?.focus();
  };

  const handleClear = () => {
    setCells({});
    setChecks({});
    setSolved(false);
    setElapsedSec(0);
    inputRef.current?.focus();
  };

  const handleCopyShare = () => {
    if (!puzzle || !navigator.clipboard) return;
    const label = variant === "mini" ? "Cartesian Mini" : "Cartesian Crossword";
    const text = `${label} #${puzzle.puzzleNumber} (${puzzle.date}) — Solved in ${formatClock(elapsedSec)}`;
    void navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  if (error) {
    return (
      <div className="cw-root">
        <p style={{ color: "#991b1b" }}>{error}</p>
      </div>
    );
  }

  if (!puzzle) {
    return (
      <div className="cw-root">
        <p style={{ color: "#52525b", fontSize: "13px" }}>Loading puzzle…</p>
      </div>
    );
  }

  const cellSize = variant === "mini" ? 56 : Math.min(40, Math.floor(450 / puzzle.cols));

  return (
    <div className="cw-root">
      <div className="cw-header">
        <div className="cw-title-group">
          <h2>{variant === "mini" ? "The Mini" : "Cartesian Crossword"}</h2>
          <div className="cw-meta">
            #{puzzle.puzzleNumber} · {puzzle.title} · {puzzle.date}
            {puzzle.source && <><br />{puzzle.source}{puzzle.author ? ` · ${puzzle.author}` : ""}{puzzle.copyright ? ` · ${puzzle.copyright}` : ""}</>}
          </div>
        </div>
        <div className="cw-status-group">
          <span className="cw-timer" aria-label="Elapsed time">
            {formatClock(elapsedSec)}
          </span>
          {countdown ? (
            <span className="cw-refresh" title="Refreshes daily at 12:00 PM CST">
              Next in {countdown} · 12:00 CST
            </span>
          ) : null}
        </div>
      </div>

      {solved ? (
        <div className="cw-solved-banner" role="status">
          <span>
            <strong>Puzzle complete!</strong> Solved in {formatClock(elapsedSec)}.
          </span>
          <button type="button" className="cw-btn primary" onClick={handleCopyShare}>
            {copied ? "Copied!" : "Copy Result"}
          </button>
        </div>
      ) : null}

      <div className="cw-toolbar">
        <button
          type="button"
          className="cw-btn primary"
          disabled={busy || solved}
          onClick={() => void handleServerCheck("word")}
        >
          Check Word
        </button>
        <button
          type="button"
          className="cw-btn"
          disabled={busy || solved}
          onClick={() => void handleServerCheck("puzzle")}
        >
          Check Puzzle
        </button>
        <button
          type="button"
          className="cw-btn"
          disabled={busy || solved}
          onClick={() => void handleServerCheck("reveal-word")}
        >
          Reveal Word
        </button>
        <button
          type="button"
          className="cw-btn"
          disabled={busy || solved}
          onClick={() => void handleServerCheck("reveal-puzzle")}
        >
          Reveal Puzzle
        </button>
        <button type="button" className="cw-btn" onClick={handleClear}>
          Clear
        </button>
      </div>

      {activeClue ? (
        <div className="cw-active-clue-bar">
          <strong>
            {activeClue.number}
            {activeClue.direction === "across" ? "A" : "D"}
          </strong>
          <span>{activeClue.clue}</span>
        </div>
      ) : null}

      <div className="cw-layout">
        <div className="cw-board-wrap">
          <input
            ref={inputRef}
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-label="Crossword input"
            className="cw-hidden-input"
            value=""
            onChange={() => undefined}
            onKeyDown={handleKeyDown}
          />
          <div
            className="cw-grid"
            role="grid"
            style={{
              gridTemplateColumns: `repeat(${puzzle.cols}, var(--cw-cell-size))`,
              ["--cw-cell-size" as string]: `${cellSize}px`,
            }}
            onKeyDown={handleKeyDown}
            tabIndex={0}
          >
            {puzzle.layout.map((rowStr, r) =>
              rowStr.split("").map((ch, c) => {
                const k = cellKey(r, c);
                if (ch === "#") {
                  return <div key={k} className="cw-cell is-block" aria-hidden="true" />;
                }
                const isActive = selected.row === r && selected.col === c;
                const isInWord = activeWordKeys.has(k);
                const status = checks[k];
                const cls = [
                  "cw-cell",
                  isInWord ? "is-in-word" : "",
                  isActive ? "is-active" : "",
                  puzzle.circles?.includes(k) ? "is-circled" : "",
                  status === "correct" ? "is-correct" : "",
                  status === "wrong" ? "is-wrong" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                const num = puzzle.cellNumbers[k];
                return (
                  <div
                    key={k}
                    role="gridcell"
                    className={cls}
                    onClick={() => handleCellClick(r, c)}
                  >
                    {num ? <span className="cw-num">{num}</span> : null}
                    <span className="cw-letter">{cells[k] || ""}</span>
                  </div>
                );
              }),
            )}
          </div>
        </div>

        <div className="cw-clues">
          <div className="cw-clue-col">
            <h3>Across</h3>
            <ul className="cw-clue-list">
              {puzzle.across.map((cl) => {
                const isActive =
                  activeClue?.direction === "across" && activeClue.number === cl.number;
                return (
                  <li key={`a-${cl.number}`}>
                    <button
                      type="button"
                      className={`cw-clue-item${isActive ? " is-active" : ""}`}
                      onClick={() => handleClueClick(cl)}
                    >
                      <b>{cl.number}</b>
                      {cl.clue}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="cw-clue-col">
            <h3>Down</h3>
            <ul className="cw-clue-list">
              {puzzle.down.map((cl) => {
                const isActive =
                  activeClue?.direction === "down" && activeClue.number === cl.number;
                return (
                  <li key={`d-${cl.number}`}>
                    <button
                      type="button"
                      className={`cw-clue-item${isActive ? " is-active" : ""}`}
                      onClick={() => handleClueClick(cl)}
                    >
                      <b>{cl.number}</b>
                      {cl.clue}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
