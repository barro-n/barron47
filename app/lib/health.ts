import { readdir, stat, statfs } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { checkBarronGptAvailable } from "./barrongpt.ts";

const recentErrors: Array<{ at: string; method: string; status: number }> = [];
export function recordHttpError(method: string, status: number) {
  if (status < 500) return;
  recentErrors.unshift({ at: new Date().toISOString(), method, status });
  recentErrors.splice(30);
}

export async function storageHealth(directory: string) {
  let bytes = 0;
  let files = 0;
  let inspected = 0;
  let partial = false;
  async function scan(dir: string) {
    try {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (++inspected > 10000) { partial = true; break; }
        const name = path.join(dir, entry.name);
        if (entry.isDirectory()) await scan(name);
        else if (entry.isFile()) { bytes += (await stat(name)).size; files++; }
      }
    } catch { partial = true; }
  }
  await scan(directory);
  try {
    const disk = await statfs(directory);
    return { bytes, files, partial, availableBytes: disk.bavail * disk.bsize, totalBytes: disk.blocks * disk.bsize };
  } catch { return { bytes, files, partial: true, availableBytes: null, totalBytes: null }; }
}

async function backupHealth() {
  const dirs = [...new Set([process.env.CHAT_BACKUP_DIR?.trim() || "/var/lib/barron47/chat-backups", path.join(os.homedir(), "barron47-chat-backups")])];
  const backups: Array<{ at: string; bytes: number }> = [];
  for (const dir of dirs) {
    try {
      for (const name of await readdir(dir)) {
        if (!/^chat-backup-.*\.json$/.test(name)) continue;
        const info = await stat(path.join(dir, name));
        if (info.isFile()) backups.push({ at: info.mtime.toISOString(), bytes: info.size });
      }
    } catch { /* Missing backup directories are reported as no known backups. */ }
  }
  backups.sort((a, b) => b.at.localeCompare(a.at));
  return { count: backups.length, latest: backups[0] ?? null };
}

export async function getHealth(dirs: { dataDir: string; mediaDir: string; uploadsDir: string }) {
  const [data, media, uploads, backups, ollamaAvailable] = await Promise.all([
    storageHealth(dirs.dataDir), storageHealth(dirs.mediaDir), storageHealth(dirs.uploadsDir), backupHealth(), checkBarronGptAvailable(),
  ]);
  return { checkedAt: new Date().toISOString(), uptimeSeconds: Math.floor(process.uptime()), storage: { data, media, uploads }, backups, ollamaAvailable, errors: [...recentErrors] };
}
export type HealthSnapshot = Awaited<ReturnType<typeof getHealth>>;
