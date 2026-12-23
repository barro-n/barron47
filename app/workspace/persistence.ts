export const WORKSPACE_STORAGE_KEY = "barron47-workspace-v1";
export type SavedWindow = { id: string; x: number; y: number; w: number; h: number; minimized: boolean; maximized: boolean };

export function restoreWindows(raw: string | null, validIds: readonly string[], width: number, height: number): SavedWindow[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (!Array.isArray(saved)) return [];
    const seen = new Set<string>();
    return saved.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const win = entry as SavedWindow;
      if (!validIds.includes(win.id) || seen.has(win.id) || ![win.x, win.y, win.w, win.h].every(Number.isFinite)) return [];
      seen.add(win.id);
      const w = Math.min(Math.max(300, win.w), Math.max(300, width));
      const h = Math.min(Math.max(260, win.h), Math.max(260, height - 100));
      return [{ id: win.id, x: Math.max(0, Math.min(win.x, width - w)), y: Math.max(60, Math.min(win.y, height - 100)), w, h, minimized: win.minimized === true, maximized: win.maximized === true }];
    });
  } catch { return []; }
}
