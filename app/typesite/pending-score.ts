export const PENDING_TYPESITE_SCORE_KEY = "barron47-typesite-pending-score-v1";

export type PendingTypesiteScore = {
  wpm: number;
  rawWpm: number;
  accuracy: number;
  elapsedSec: number;
  savedAt: string;
};

export function savePendingTypesiteScore(payload: {
  wpm: number;
  rawWpm: number;
  accuracy: number;
  elapsedSec: number;
}): void {
  if (!Number.isFinite(payload.wpm) || payload.wpm <= 0) return;
  const entry: PendingTypesiteScore = {
    wpm: Math.max(0, Math.round(payload.wpm)),
    rawWpm: Math.max(0, Math.round(payload.rawWpm)),
    accuracy: Math.min(100, Math.max(0, Math.round(payload.accuracy))),
    elapsedSec: Math.max(1, Math.round(payload.elapsedSec)),
    savedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(PENDING_TYPESITE_SCORE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

export function loadPendingTypesiteScore(): PendingTypesiteScore | null {
  try {
    const raw = window.localStorage.getItem(PENDING_TYPESITE_SCORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingTypesiteScore>;
    if (
      typeof parsed?.wpm !== "number" ||
      !Number.isFinite(parsed.wpm) ||
      parsed.wpm <= 0
    ) {
      return null;
    }
    return {
      wpm: Math.max(0, Math.round(parsed.wpm)),
      rawWpm:
        typeof parsed.rawWpm === "number" && Number.isFinite(parsed.rawWpm)
          ? Math.max(0, Math.round(parsed.rawWpm))
          : Math.max(0, Math.round(parsed.wpm)),
      accuracy:
        typeof parsed.accuracy === "number" && Number.isFinite(parsed.accuracy)
          ? Math.min(100, Math.max(0, Math.round(parsed.accuracy)))
          : 0,
      elapsedSec:
        typeof parsed.elapsedSec === "number" && Number.isFinite(parsed.elapsedSec)
          ? Math.max(1, Math.round(parsed.elapsedSec))
          : 15,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearPendingTypesiteScore(): void {
  try {
    window.localStorage.removeItem(PENDING_TYPESITE_SCORE_KEY);
  } catch {
    // Ignore storage errors
  }
}
