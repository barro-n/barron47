"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  adjacentUnfinishedCrosswordClue,
  cellKey,
  firstAvailableCrosswordCell,
  nextUnfilledCrosswordCell,
  crosswordBackspaceAction,
  crosswordClueAtCell,
  getCrosswordFitCellSize,
  stepCrosswordCell,
  type CrosswordCheckMode,
  type CrosswordDirection,
  type CrosswordVariant,
  type PublicCrosswordClue,
  type PublicCrosswordPuzzle,
} from "@/app/lib/crossword";
import { loadCrosswordProgress, saveCrosswordProgress, type SavedCrosswordState } from "@/app/lib/crossword-progress";
import "./crossword.css";

const AUTO_CHECK_STORAGE_KEY = "barron47-crossword-autocheck";

type CheckResult = {
  solved?: boolean;
  checked?: SavedCrosswordState["checks"];
  revealed?: Record<string, string>;
};

function requestCheck(
  puzzle: PublicCrosswordPuzzle,
  variant: CrosswordVariant,
  cells: Record<string, string>,
  mode: CrosswordCheckMode,
  options?: { clue?: PublicCrosswordClue | null; cell?: { row: number; col: number }; signal?: AbortSignal },
) {
  return fetch("/api/crossword/check", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      variant, date: puzzle.date, puzzleId: puzzle.puzzleId, mode, cells,
      clueNumber: options?.clue?.number, direction: options?.clue?.direction,
      row: options?.cell?.row, col: options?.cell?.col,
    }),
    signal: options?.signal,
  });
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
  const [autoCheck, setAutoCheck] = useState(true);
  const [helperOpen, setHelperOpen] = useState(false);
  const helperRef = useRef<HTMLDivElement | null>(null);
  const helperId = useId();
  const [zoom, setZoom] = useState(100);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const acrossClueButtonRef = useRef<HTMLButtonElement | null>(null);
  const downClueButtonRef = useRef<HTMLButtonElement | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const activePuzzleRef = useRef<string | null>(null);
  const editRevisionRef = useRef(0);
  const explicitlySelectedCellRef = useRef<string | null>(null);
  const focusInput = useCallback(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    let active = true;
    void fetch(`/api/crossword/today?variant=${variant}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Unable to load today's puzzle.");
        return (await res.json()) as PublicCrosswordPuzzle;
      })
      .then((data) => {
        if (!active) return;
        editRevisionRef.current++;
        explicitlySelectedCellRef.current = null;
        activePuzzleRef.current = data.date + ":" + data.puzzleId;
        setPuzzle(data);
        setError(null);
        setBusy(false);
        setHelperOpen(false);
        try {
          setAutoCheck(window.localStorage.getItem(AUTO_CHECK_STORAGE_KEY) !== "off");
        } catch {
          // Default to on when storage is not available.
        }
        let saved: SavedCrosswordState | null = null;
        try {
          saved = loadCrosswordProgress(window.localStorage, data);
        } catch {
          // The browser may deny storage access.
        }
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
        if (saved?.selected && saved.direction) {
          setSelected(saved.selected);
          setDirection(saved.direction);
        } else {
          const firstClue = data.across[0] ?? data.down[0];
          if (firstClue) {
            setSelected(firstAvailableCrosswordCell(firstClue, saved?.cells ?? {}));
            setDirection(firstClue.direction);
          }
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

  // The input only exists after the puzzle has rendered. Clicking non-interactive
  // parts of the desktop window must return keyboard focus without changing
  // the selected cell. Leave real controls (including the header search) alone.
  useEffect(() => {
    if (!puzzle?.puzzleId) return;
    const input = inputRef.current;
    if (!input) return;
    const panel = input.closest(".win-app");
    const surface = panel ?? input.closest(".tci-paper") ?? input.closest(".cw-root");
    if (!panel || panel.classList.contains("focused")) focusInput();

    const refocusOnClick = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(
        "input, textarea, select, button, a[href], [role='button'], [contenteditable]:not([contenteditable='false'])",
      )) return;
      focusInput();
    };
    surface?.addEventListener("click", refocusOnClick);
    return () => surface?.removeEventListener("click", refocusOnClick);
  }, [puzzle?.puzzleId, focusInput]);

  useEffect(() => {
    if (!helperOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !helperRef.current?.contains(event.target)) setHelperOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !helperRef.current?.contains(document.activeElement)) return;
      event.preventDefault();
      setHelperOpen(false);
      focusInput();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [helperOpen, focusInput]);

  // Persist each committed move, including completion, before the next paint.
  useLayoutEffect(() => {
    if (!puzzle || puzzle.variant !== variant ||
      activePuzzleRef.current !== puzzle.date + ":" + puzzle.puzzleId) return;
    try {
      saveCrosswordProgress(window.localStorage, puzzle, {
        cells, checks, elapsedSec, solved, selected, direction,
      });
    } catch {
      // The browser may deny storage access.
    }
  }, [puzzle, variant, cells, checks, elapsedSec, solved, selected, direction]);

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

  const acrossClue = useMemo(() => puzzle ? crosswordClueAtCell(puzzle, "across", selected) : null, [puzzle, selected]);
  const downClue = useMemo(() => puzzle ? crosswordClueAtCell(puzzle, "down", selected) : null, [puzzle, selected]);
  const activeClue = direction === "across" ? acrossClue : downClue;

  // On mobile, fit the full board into the actual space left after the
  // masthead, game header and active clue (including wrapped clues).
  useLayoutEffect(() => {
    const board = boardRef.current;
    const scroll = board?.closest<HTMLElement>(".tci-scroll");
    const root = board?.closest<HTMLElement>(".cw-root");
    if (!puzzle || !board || !scroll || !root) return;
    const mobile = window.matchMedia("(max-width: 780px)");
    const fit = () => {
      if (!mobile.matches) {
        board.style.removeProperty("--cw-fit-cell-size");
        return;
      }
      const offset = board.getBoundingClientRect().top - scroll.getBoundingClientRect().top - scroll.clientTop + scroll.scrollTop;
      const height = scroll.clientHeight - offset - 6;
      const size = `${getCrosswordFitCellSize(puzzle.rows, puzzle.cols, board.clientWidth, height)}px`;
      if (board.style.getPropertyValue("--cw-fit-cell-size") !== size) board.style.setProperty("--cw-fit-cell-size", size);
    };
    fit();
    // Defer observer-triggered writes to avoid resizing an observed box
    // during ResizeObserver's delivery cycle.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer.observe(scroll);
    observer.observe(root);
    observer.observe(board);
    mobile.addEventListener("change", fit);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      mobile.removeEventListener("change", fit);
      board.style.removeProperty("--cw-fit-cell-size");
    };
  }, [puzzle, activeClue, solved, zoom]);

  // Keep both intersecting clues visible in their own scrollable columns. Do not
  // scroll the whole Cartesian window when keyboard navigation changes clues.
  useLayoutEffect(() => {
    for (const button of [acrossClueButtonRef.current, downClueButtonRef.current]) {
      const list = button?.closest(".cw-clue-list");
      if (!button || !list) continue;
      const item = button.getBoundingClientRect();
      const viewport = list.getBoundingClientRect();
      const top = viewport.top + list.clientTop;
      const bottom = top + list.clientHeight;
      if (item.top < top || item.height > list.clientHeight) {
        list.scrollTop += item.top - top;
      } else if (item.bottom > bottom) {
        list.scrollTop += item.bottom - bottom;
      }
    }
  }, [acrossClue, downClue, direction, zoom]);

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
    (axis: CrosswordDirection, delta: -1 | 1) => {
      if (!puzzle) return;
      const next = stepCrosswordCell(puzzle, selected, axis, delta);
      if (next) setSelected(next);
    },
    [puzzle, selected],
  );

  const handleServerCheck = useCallback(
    async (mode: CrosswordCheckMode) => {
      focusInput();
      if (!puzzle) return;
      const currentKey = puzzle.date + ":" + puzzle.puzzleId;
      const revision = editRevisionRef.current;
      setBusy(true);
      try {
        const res = await requestCheck(puzzle, variant, cells, mode, { clue: activeClue, cell: mode === "reveal-letter" ? selected : undefined });
        if (activePuzzleRef.current !== currentKey) return;
        if (res.status === 409) {
          activePuzzleRef.current = null;
          setPuzzle(null);
          setReloadKey((value) => value + 1);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as CheckResult;
        if (activePuzzleRef.current !== currentKey || editRevisionRef.current !== revision) return;
        if (data.revealed && Object.keys(data.revealed).length > 0) {
          editRevisionRef.current++;
          setCells((prev) => ({ ...prev, ...data.revealed }));
        }
        if (data.checked) setChecks((prev) => ({ ...prev, ...data.checked }));
        if (data.solved) setSolved(true);
      } catch {
        // Leave the user's current entries intact if checking is unavailable.
      } finally {
        if (activePuzzleRef.current === currentKey) setBusy(false);
      }
    },
    [puzzle, variant, cells, activeClue, selected, focusInput],
  );

  // Check immediately after an edit; cancel outdated requests without ever
  // delaying keyboard input. Even with autocheck off, check completion.
  useEffect(() => {
    if (!puzzle || solved || busy || !Object.values(cells).some(Boolean)) return;
    const allFilled = puzzle.layout.every((row, r) =>
      [...row].every((cell, c) => cell === "#" || Boolean(cells[cellKey(r, c)])),
    );
    if (!autoCheck && !allFilled) return;
    const currentKey = puzzle.date + ":" + puzzle.puzzleId;
    const revision = editRevisionRef.current;
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted &&
      activePuzzleRef.current === currentKey && editRevisionRef.current === revision;
    void (async () => {
      try {
        const res = await requestCheck(puzzle, variant, cells, "puzzle", { signal: controller.signal });
        if (!isCurrent()) return;
        if (res.status === 409) {
          activePuzzleRef.current = null;
          setPuzzle(null);
          setReloadKey((value) => value + 1);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as CheckResult;
        if (!isCurrent()) return;
        if (autoCheck && data.checked) setChecks((prev) => ({ ...prev, ...data.checked }));
        if (data.solved) setSolved(true);
      } catch {
        // No error for canceled/background checks; manual checks remain available.
      }
    })();
    return () => controller.abort();
  }, [puzzle, variant, cells, autoCheck, busy, solved]);

  const setCellLetter = useCallback(
    (r: number, c: number, letter: string) => {
      if (!puzzle || solved) return;
      const k = cellKey(r, c);
      if ((cells[k] || "") !== letter) {
        editRevisionRef.current++;
        setCells((prev) => ({ ...prev, [k]: letter }));
        setChecks((prev) => {
          if (!prev[k]) return prev;
          const copy = { ...prev };
          delete copy[k];
          return copy;
        });
      }

      if (letter) {
        const next = nextUnfilledCrosswordCell(puzzle, direction, { row: r, col: c }, cells);
        if (next) setSelected(next);
      }
    },
    [puzzle, solved, cells, direction],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement | HTMLDivElement>) => {
      if (!puzzle) return;
      const deliberateErase = explicitlySelectedCellRef.current === cellKey(selected.row, selected.col);
      explicitlySelectedCellRef.current = null;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (direction !== "across") setDirection("across");
        else stepCell("across", 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (direction !== "across") setDirection("across");
        else stepCell("across", -1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (direction !== "down") setDirection("down");
        else stepCell("down", 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (direction !== "down") setDirection("down");
        else stepCell("down", -1);
      } else if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const next = adjacentUnfinishedCrosswordClue(puzzle, direction, selected, cells, checks, e.shiftKey);
        if (next) {
          e.preventDefault();
          setDirection(next.clue.direction);
          setSelected(next.selected);
        }
      } else if (e.key === " ") {
        e.preventDefault();
        setDirection((d) => (d === "across" ? "down" : "across"));
      } else if (e.key === "Delete") {
        e.preventDefault();
        if (!solved) setCellLetter(selected.row, selected.col, "");
      } else if (e.key === "Backspace") {
        e.preventDefault();
        if (solved) return;
        const action = crosswordBackspaceAction(
          puzzle, direction, selected, cells, checks, autoCheck, deliberateErase || e.shiftKey,
        );
        if (action.erase) setCellLetter(action.erase.row, action.erase.col, "");
        setSelected(action.selected);
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        setCellLetter(selected.row, selected.col, e.key.toUpperCase());
      }
    },
    [puzzle, direction, stepCell, selected, cells, checks, autoCheck, solved, setCellLetter],
  );

  const handleCellClick = (r: number, c: number) => {
    if (!isCellOpen(r, c)) return;
    explicitlySelectedCellRef.current = cellKey(r, c);
    if (selected.row === r && selected.col === c) {
      setDirection((d) => (d === "across" ? "down" : "across"));
    } else {
      setSelected({ row: r, col: c });
    }
    focusInput();
  };

  const handleClueClick = (clue: PublicCrosswordClue) => {
    explicitlySelectedCellRef.current = null;
    setDirection(clue.direction);
    setSelected(firstAvailableCrosswordCell(clue, cells));
    focusInput();
  };

  const handleCopyShare = () => {
    focusInput();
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

  const cellSize = Math.round((variant === "mini" ? 56 : Math.min(40, Math.floor(450 / puzzle.cols))) * zoom / 100);
  const copyright = puzzle.source === "USA TODAY" && puzzle.copyright?.trim().toLowerCase() === "universal uclick"
    ? ""
    : puzzle.copyright;

  return (
    <div className="cw-root" data-variant={variant} style={{ "--cw-zoom": zoom / 100 } as React.CSSProperties}>
      <div className="cw-header">
        <div className="cw-title-group">
          <h2>{variant === "mini" ? "The Mini" : "Cartesian Crossword"}</h2>
          <div className="cw-meta">
            #{puzzle.puzzleNumber} · {puzzle.title} · {puzzle.date}
            {puzzle.source && <><br />{puzzle.source}{puzzle.author ? ` · ${puzzle.author}` : ""}{copyright ? ` · ${copyright}` : ""}</>}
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
        <div className="cw-helper" ref={helperRef}>
          <button
            type="button"
            className={`cw-btn cw-helper-toggle${helperOpen ? " primary" : ""}`}
            aria-label="Puzzle helpers"
            aria-expanded={helperOpen}
            aria-controls={helperId}
            title="Puzzle helpers"
            onClick={() => {
              setHelperOpen(!helperOpen);
              if (helperOpen) focusInput();
            }}
          >
            <svg className="cw-helper-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9.5" />
              <circle cx="12" cy="12" r="5.1" />
              <path d="M10 2.8v4.5m4-4.5v4.5m-4 9.4v4.5m4-4.5v4.5M2.8 10h4.5m-4.5 4h4.5m9.4-4h4.5m-4.5 4h4.5" />
            </svg>
          </button>
          {helperOpen && (
            <div id={helperId} className="cw-helper-menu" role="group" aria-label="Puzzle helpers">
              {([
                ["word", "Check Word"],
                ["puzzle", "Check Puzzle"],
                ["reveal-letter", "Reveal Letter"],
                ["reveal-word", "Reveal Word"],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className="cw-helper-item"
                  disabled={busy || solved}
                  onClick={() => {
                    setHelperOpen(false);
                    void handleServerCheck(mode);
                  }}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className="cw-helper-item cw-helper-autocheck"
                aria-pressed={autoCheck}
                onClick={() => {
                  setHelperOpen(false);
                  editRevisionRef.current++;
                  const next = !autoCheck;
                  setAutoCheck(next);
                  try {
                    window.localStorage.setItem(AUTO_CHECK_STORAGE_KEY, next ? "on" : "off");
                  } catch {
                    // Keep the setting for this session if storage is unavailable.
                  }
                  focusInput();
                }}
              >
                Auto-check <span className={`cw-helper-status${autoCheck ? " is-on" : ""}`}>{autoCheck ? "On" : "Off"}</span>
              </button>
            </div>
          )}
        </div>
        <div className="cw-zoom-controls" role="group" aria-label="Puzzle size">
          <button type="button" className="cw-btn" aria-label="Decrease puzzle size" disabled={zoom <= 80}
            onClick={() => { setZoom((value) => Math.max(80, value - 10)); focusInput(); }}>
            −
          </button>
          <button type="button" className="cw-btn" aria-label="Increase puzzle size" disabled={zoom >= 150}
            onClick={() => { setZoom((value) => Math.min(150, value + 10)); focusInput(); }}>
            +
          </button>
        </div>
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
        <div className="cw-board-wrap" ref={boardRef}>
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
              ["--cw-preferred-cell-size" as string]: `${cellSize}px`,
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
                const isSelected = acrossClue?.number === cl.number;
                const isActive = isSelected && direction === "across";
                return (
                  <li key={`a-${cl.number}`}>
                    <button
                      type="button"
                      className={`cw-clue-item${isActive ? " is-active" : isSelected ? " is-crossing" : ""}`}
                      ref={isSelected ? acrossClueButtonRef : undefined}
                      aria-current={isSelected ? "true" : undefined}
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
                const isSelected = downClue?.number === cl.number;
                const isActive = isSelected && direction === "down";
                return (
                  <li key={`d-${cl.number}`}>
                    <button
                      type="button"
                      className={`cw-clue-item${isActive ? " is-active" : isSelected ? " is-crossing" : ""}`}
                      ref={isSelected ? downClueButtonRef : undefined}
                      aria-current={isSelected ? "true" : undefined}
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
