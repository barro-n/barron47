import fs from "node:fs";
import path from "node:path";

const DEFAULT_RETENTION_DAYS = 30;
const BACKUP_FILE_RE = /^canvas-backup-(\d{4}-\d{2}-\d{2})\.json$/;

export function getCanvasBackupDir(): string {
  const custom = process.env.CANVAS_BACKUP_DIR?.trim();
  if (custom) return custom;
  const dataDir = process.env.DATA_DIR?.trim() || "./data";
  return path.join(dataDir, "canvas-backups");
}

function formatUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Write at most one daily canvas backup (`canvas-backup-YYYY-MM-DD.json`) per day,
 * using atomic write+rename and pruning snapshots older than `retentionDays`.
 */
export function writeDailyCanvasBackup<T extends { strokes?: unknown[] }>(
  backupDir: string,
  doc: T,
  options: { now?: Date; force?: boolean; retentionDays?: number } = {},
): { written: boolean; filename: string; path: string } {
  const now = options.now ?? new Date();
  const dateKey = formatUtcDateKey(now);
  const filename = `canvas-backup-${dateKey}.json`;
  const targetPath = path.join(backupDir, filename);

  if (!options.force && fs.existsSync(targetPath)) {
    return { written: false, filename, path: targetPath };
  }

  fs.mkdirSync(backupDir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  const payload = {
    backedUpAt: now.toISOString(),
    dateKey,
    strokeCount: Array.isArray(doc.strokes) ? doc.strokes.length : 0,
    doc,
  };
  fs.writeFileSync(tmpPath, JSON.stringify(payload), "utf8");
  fs.renameSync(tmpPath, targetPath);

  const retentionDays = Math.max(1, options.retentionDays ?? DEFAULT_RETENTION_DAYS);
  pruneOldCanvasBackups(backupDir, retentionDays);

  return { written: true, filename, path: targetPath };
}

function pruneOldCanvasBackups(backupDir: string, retentionDays: number): void {
  try {
    const files = fs
      .readdirSync(backupDir)
      .filter((name) => BACKUP_FILE_RE.test(name))
      .sort()
      .reverse();
    for (const old of files.slice(retentionDays)) {
      try {
        fs.unlinkSync(path.join(backupDir, old));
      } catch {
        // Ignore individual unlink failures
      }
    }
  } catch {
    // Ignore directory read errors
  }
}

export function listCanvasBackups(
  backupDir: string,
): Array<{ filename: string; dateKey: string; bytes: number }> {
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((name) => BACKUP_FILE_RE.test(name))
    .sort()
    .reverse()
    .map((filename) => {
      const match = BACKUP_FILE_RE.exec(filename);
      const stat = fs.statSync(path.join(backupDir, filename));
      return { filename, dateKey: match?.[1] ?? "", bytes: stat.size };
    });
}

export function readCanvasBackup<T>(backupDir: string, filename: string): T | null {
  if (!BACKUP_FILE_RE.test(filename)) return null;
  const target = path.join(backupDir, filename);
  if (!fs.existsSync(target)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(target, "utf8")) as { doc?: T };
    return raw.doc ?? null;
  } catch {
    return null;
  }
}
