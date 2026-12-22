import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type BackupChatMessage = {
  id?: string;
  user?: string;
  text?: string;
  createdAt?: string;
  [key: string]: unknown;
};

/** Build a message fingerprint for deduplication even if an older message lacks an id. */
function messageKey(msg: BackupChatMessage): string {
  if (typeof msg.id === "string" && msg.id.trim()) return `id:${msg.id.trim()}`;
  return `fp:${msg.createdAt ?? ""}|${msg.user ?? ""}|${msg.text ?? ""}`;
}

/** Collect all message keys already persisted across existing chat-backup-*.json files. */
export function collectBackedUpMessageKeys(backupDir: string): Set<string> {
  const keys = new Set<string>();
  let files: string[] = [];
  try {
    files = fs
      .readdirSync(backupDir)
      .filter((name) => name.startsWith("chat-backup-") && name.endsWith(".json"));
  } catch {
    return keys;
  }

  for (const filename of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(backupDir, filename), "utf8"));
      if (!Array.isArray(parsed)) continue;
      for (const item of parsed) {
        if (item && typeof item === "object") {
          keys.add(messageKey(item as BackupChatMessage));
        }
      }
    } catch {
      // Skip unreadable/corrupt backup file so other backups still proceed
    }
  }
  return keys;
}

/**
 * Write only messages that have NOT already been backed up in `backupDir`,
 * using a collision-proof unique filename so manual and automatic backups never overlap.
 */
export function writeNonOverlappingChatBackup(
  backupDir: string,
  messages: BackupChatMessage[],
  prefix: "chat-backup-" | "chat-backup-auto-" = "chat-backup-",
): { filename: string | null; backedUpCount: number; skippedDuplicates: number } {
  if (messages.length === 0) {
    return { filename: null, backedUpCount: 0, skippedDuplicates: 0 };
  }

  fs.mkdirSync(backupDir, { recursive: true });
  const existingKeys = collectBackedUpMessageKeys(backupDir);
  const fresh: BackupChatMessage[] = [];
  let skippedDuplicates = 0;

  for (const msg of messages) {
    const key = messageKey(msg);
    if (existingKeys.has(key)) {
      skippedDuplicates += 1;
      continue;
    }
    existingKeys.add(key);
    fresh.push(msg);
  }

  if (fresh.length === 0) {
    return { filename: null, backedUpCount: 0, skippedDuplicates };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  let filename = `${prefix}${stamp}-${crypto.randomBytes(3).toString("hex")}.json`;
  while (fs.existsSync(path.join(backupDir, filename))) {
    filename = `${prefix}${stamp}-${crypto.randomBytes(4).toString("hex")}.json`;
  }

  fs.writeFileSync(
    path.join(backupDir, filename),
    JSON.stringify(fresh, null, 2) + "\n",
    "utf8",
  );

  return { filename, backedUpCount: fresh.length, skippedDuplicates };
}
