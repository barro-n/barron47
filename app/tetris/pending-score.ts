export const PENDING_SCORE_KEY = "barron47-tetris-pending-score-v1";

export type PendingTetrisScore = {
  score: number;
  lines: number;
  level: number;
  savedAt: string;
};

export function savePendingScore(payload: { score: number; lines: number; level: number }): void {
  if (!Number.isFinite(payload.score) || payload.score <= 0) return;
  const entry: PendingTetrisScore = {
    score: Math.floor(payload.score),
    lines: Math.max(0, Math.floor(payload.lines)),
    level: Math.max(1, Math.floor(payload.level)),
    savedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(PENDING_SCORE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

export function loadPendingScore(): PendingTetrisScore | null {
  try {
    const raw = window.localStorage.getItem(PENDING_SCORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingTetrisScore>;
    if (
      typeof parsed?.score !== "number" ||
      !Number.isFinite(parsed.score) ||
      parsed.score <= 0
    ) {
      return null;
    }
    return {
      score: Math.floor(parsed.score),
      lines: typeof parsed.lines === "number" && Number.isFinite(parsed.lines) ? Math.max(0, Math.floor(parsed.lines)) : 0,
      level: typeof parsed.level === "number" && Number.isFinite(parsed.level) ? Math.max(1, Math.floor(parsed.level)) : 1,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearPendingScore(): void {
  try {
    window.localStorage.removeItem(PENDING_SCORE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getSafeNextPath(raw: string | null | undefined, fallback = "/account"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return fallback;
  if (trimmed.startsWith("/login") || trimmed.startsWith("/signup")) return fallback;
  return trimmed;
}
