import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { censorProfanity } from "./profanity";
import { getRoleBadgeById, type RoleBadgeData } from "./roles-store";
import { findUserById, loadUsers, type UserRecord } from "./user-auth";

export type DirectMessage = {
  id: string;
  fromUserId: string;
  toUserId: string;
  text: string;
  createdAt: string;
  readAt: string | null;
};

export type PublicChatUser = {
  id: string;
  username: string;
  color: string | null;
  flag: string | null;
  avatarUrl: string | null;
  customRole: RoleBadgeData | null;
};

export type ConversationSummary = {
  peer: PublicChatUser;
  lastMessage: string;
  lastAt: string;
  lastFromMe: boolean;
  unreadCount: number;
};

const MAX_MESSAGES = 5000;
const MAX_MESSAGE_AGE_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

function getMessagesFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "messages.json");
}

function toPublicUser(u: UserRecord): PublicChatUser {
  return {
    id: u.id,
    username: u.username,
    color: u.color || null,
    flag: u.flag || null,
    avatarUrl: u.avatarUrl || null,
    customRole: getRoleBadgeById(u.customRoleId),
  };
}

function loadMessages(): DirectMessage[] {
  const file = getMessagesFilePath();
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const all = parsed as DirectMessage[];
  const cutoff = Date.now() - MAX_MESSAGE_AGE_MS;
  const fresh = all.filter((m) => {
    const ts = m?.createdAt ? Date.parse(m.createdAt) : NaN;
    return Number.isFinite(ts) && ts >= cutoff;
  });
  if (fresh.length !== all.length) {
    try {
      saveMessages(fresh);
    } catch {
      // ignore prune write failures on read
    }
  }
  return fresh;
}

function saveMessages(messages: DirectMessage[]): void {
  const file = getMessagesFilePath();
  const cutoff = Date.now() - MAX_MESSAGE_AGE_MS;
  const fresh = messages.filter((m) => {
    const ts = m?.createdAt ? Date.parse(m.createdAt) : NaN;
    return Number.isFinite(ts) && ts >= cutoff;
  });
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(fresh.slice(-MAX_MESSAGES), null, 2) + "\n", "utf8");
}

export function searchPublicUsers(query: string, excludeUserId: string): PublicChatUser[] {
  const q = query.trim().toLowerCase();
  const users = loadUsers();
  return users
    .filter((u) => u.id !== excludeUserId)
    .filter((u) => !q || (u.username || "").toLowerCase().includes(q))
    .slice(0, 20)
    .map(toPublicUser);
}

export function getUnreadCount(userId: string): number {
  const msgs = loadMessages();
  let count = 0;
  for (const m of msgs) {
    if (m.toUserId === userId && !m.readAt) count += 1;
  }
  return count;
}

export function listUserConversations(userId: string): {
  conversations: ConversationSummary[];
  totalUnread: number;
} {
  const msgs = loadMessages();
  const usersById = new Map(loadUsers().map((u) => [u.id, u]));
  const map = new Map<string, ConversationSummary>();
  let totalUnread = 0;

  for (const m of msgs) {
    const isIncoming = m.toUserId === userId;
    const isOutgoing = m.fromUserId === userId;
    if (!isIncoming && !isOutgoing) continue;
    const peerId = isIncoming ? m.fromUserId : m.toUserId;
    const peerUser = usersById.get(peerId);
    if (!peerUser) continue;

    if (isIncoming && !m.readAt) totalUnread += 1;

    const existing = map.get(peerId);
    const isUnread = isIncoming && !m.readAt;
    if (!existing) {
      map.set(peerId, {
        peer: toPublicUser(peerUser),
        lastMessage: censorProfanity(m.text),
        lastAt: m.createdAt,
        lastFromMe: isOutgoing,
        unreadCount: isUnread ? 1 : 0,
      });
    } else {
      if (isUnread) existing.unreadCount += 1;
      if (m.createdAt >= existing.lastAt) {
        existing.lastMessage = censorProfanity(m.text);
        existing.lastAt = m.createdAt;
        existing.lastFromMe = isOutgoing;
      }
    }
  }

  const conversations = Array.from(map.values()).sort((a, b) =>
    b.lastAt.localeCompare(a.lastAt),
  );
  return { conversations, totalUnread };
}

export function getThreadMessages(
  userId: string,
  peerUserId: string,
): { peer: PublicChatUser; messages: DirectMessage[]; totalUnread: number } | null {
  const peerUser = findUserById(peerUserId);
  if (!peerUser) return null;

  const msgs = loadMessages();
  let dirty = false;
  const now = new Date().toISOString();
  const thread: DirectMessage[] = [];
  let totalUnread = 0;

  for (let i = 0; i < msgs.length; i += 1) {
    const m = msgs[i];
    const inThread =
      (m.fromUserId === userId && m.toUserId === peerUserId) ||
      (m.fromUserId === peerUserId && m.toUserId === userId);
    if (inThread) {
      if (m.toUserId === userId && !m.readAt) {
        msgs[i] = { ...m, readAt: now };
        dirty = true;
      }
      thread.push({ ...msgs[i], text: censorProfanity(msgs[i].text) });
    } else if (m.toUserId === userId && !m.readAt) {
      totalUnread += 1;
    }
  }

  if (dirty) saveMessages(msgs);
  return { peer: toPublicUser(peerUser), messages: thread, totalUnread };
}

export function sendDirectMessage(
  fromUserId: string,
  toUserId: string,
  rawText: string,
): { ok: true; message: DirectMessage } | { ok: false; status: number; error: string } {
  const text = censorProfanity(rawText.trim().slice(0, 500));
  if (!text) return { ok: false, status: 400, error: "Message cannot be empty." };
  if (fromUserId === toUserId) {
    return { ok: false, status: 400, error: "You cannot message yourself." };
  }
  const recipient = findUserById(toUserId);
  if (!recipient) {
    return { ok: false, status: 404, error: "Recipient not found." };
  }

  const message: DirectMessage = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fromUserId,
    toUserId,
    text,
    createdAt: new Date().toISOString(),
    readAt: null,
  };
  const msgs = loadMessages();
  msgs.push(message);
  saveMessages(msgs);
  return { ok: true, message };
}
