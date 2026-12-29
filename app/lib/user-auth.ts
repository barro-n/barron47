import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "./json-store.ts";
import { generateTvPassphrase } from "./tv-access.ts";

export const USER_SESSION_COOKIE = "barron47_session";
export const USER_SESSION_TTL_SEC = 7 * 24 * 60 * 60;
export const EMAIL_VERIFY_TTL_SEC = 24 * 60 * 60;

export type UserRole = "admin" | "user";
export type AccountTier = "t1" | "t2";

export type UserRecord = {
  id: string;
  tier: AccountTier;
  username: string;
  email?: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
  emailVerified?: boolean;
  avatarUrl?: string | null;
  color?: string | null;
  flag?: string | null;
  bio?: string | null;
  lastSeenAt?: string | null;
  customRoleId?: string | null;
  tvPassphrase?: string;
  visibleScores?: {
    tetris?: boolean;
    typesite?: boolean;
    highcard?: boolean;
  };
};

export type SessionPayload = {
  sub: string;
  tier: AccountTier;
  username: string;
  email?: string;
  role: UserRole;
  iat: number;
  exp: number;
};

type EmailVerifyPayload = {
  sub: string;
  email: string;
  purpose: "verify-email";
  exp: number;
};

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;

let ephemeralDevSecret: string | null = null;
const loginAttempts = new Map<string, number[]>();
const lastSeenWriteCache = new Map<string, number>();

export function touchUserLastSeen(userId: string, minIntervalMs = 5 * 60 * 1000): string | null {
  if (!userId || userId.startsWith("preview-")) return null;
  const now = Date.now();
  const cached = lastSeenWriteCache.get(userId);
  if (minIntervalMs > 0 && cached && now - cached < minIntervalMs) {
    return null;
  }
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx < 0) return null;
  const prevMs = users[idx].lastSeenAt ? Date.parse(users[idx].lastSeenAt) : NaN;
  if (minIntervalMs > 0 && Number.isFinite(prevMs) && now - prevMs < minIntervalMs) {
    lastSeenWriteCache.set(userId, prevMs);
    return users[idx].lastSeenAt ?? null;
  }
  const iso = new Date(now).toISOString();
  users[idx] = { ...users[idx], lastSeenAt: iso };
  saveUsers(users);
  lastSeenWriteCache.set(userId, now);
  return iso;
}

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production";
}

export function getUserSessionSecret(): string | null {
  const configured = (process.env.SESSION_SECRET || process.env.ADMIN_SESSION_SECRET)?.trim();
  if (configured && configured.length >= 16) return configured;
  if (!isProductionEnv()) {
    if (!ephemeralDevSecret) {
      ephemeralDevSecret = randomBytes(32).toString("hex");
    }
    return ephemeralDevSecret;
  }
  return null;
}

export function getUsersFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "users.json");
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
}

export function isValidUsername(raw: string): boolean {
  return /^[a-zA-Z0-9._-]{3,24}$/.test(raw.trim());
}

export function inferUserTier(u: Partial<UserRecord>): AccountTier {
  if (u.tier === "t2" || u.tier === "t1") return u.tier;
  return u.email ? "t2" : "t1";
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt" || !parts[1] || !parts[2]) return false;
  try {
    const expected = Buffer.from(parts[2], "hex");
    const actual = scryptSync(password, parts[1], expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function ensureUserTvPassphrases(users: UserRecord[], persist = false): UserRecord[] {
  const existing = new Set<string>();
  for (const u of users) {
    if (typeof u.tvPassphrase === "string" && u.tvPassphrase.trim()) {
      existing.add(u.tvPassphrase.trim().toLowerCase());
    }
  }
  let changed = false;
  const next = users.map((u) => {
    if (typeof u.tvPassphrase === "string" && u.tvPassphrase.trim()) return u;
    const phrase = generateTvPassphrase(existing);
    existing.add(phrase);
    changed = true;
    return { ...u, tvPassphrase: phrase };
  });
  if (changed && persist) {
    try {
      saveUsers(next);
    } catch {
      // Best-effort backfill persistence
    }
  }
  return next;
}

export function loadUsers(): UserRecord[] {
  const envJson = process.env.USERS_JSON?.trim();
  if (envJson) {
    try {
      const parsed = JSON.parse(envJson);
      return Array.isArray(parsed)
        ? ensureUserTvPassphrases(parsed as UserRecord[], false)
        : [];
    } catch {
      return [];
    }
  }
  try {
    const raw = readFileSync(getUsersFilePath(), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? ensureUserTvPassphrases(parsed as UserRecord[], true)
      : [];
  } catch {
    return [];
  }
}

export function saveUsers(users: UserRecord[]): void {
  writeJsonAtomic(getUsersFilePath(), users, 2);
}

export function findUserByIdentifier(identifier: string): UserRecord | undefined {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return undefined;
  return loadUsers().find(
    (u) =>
      (u.username && u.username.toLowerCase() === normalized) ||
      (u.email && u.email.toLowerCase() === normalized),
  );
}

export function findUserById(id: string): UserRecord | undefined {
  return loadUsers().find((u) => u.id === id);
}

function signPayload(payload: object, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySignedPayload<T extends { exp?: number }>(
  token: string | undefined | null,
  secret: string,
): T | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;
  const expectedSig = createHmac("sha256", secret).update(encoded).digest("base64url");
  if (sig.length !== expectedSig.length) return null;
  try {
    if (!timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expectedSig, "utf8"))) return null;
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || now >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createUserSessionToken(
  user: Pick<UserRecord, "id" | "tier" | "username" | "email" | "role">,
): string | null {
  const secret = getUserSessionSecret();
  if (!secret) return null;
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: user.id,
    tier: inferUserTier(user),
    username: user.username || user.email || "user",
    email: user.email,
    role: user.role,
    iat: now,
    exp: now + USER_SESSION_TTL_SEC,
  };
  return signPayload(payload, secret);
}

export function verifyUserSessionToken(token: string | undefined | null): SessionPayload | null {
  const secret = getUserSessionSecret();
  if (!secret) return null;
  const payload = verifySignedPayload<SessionPayload>(token, secret);
  if (!payload || !payload.sub || !(payload.username || payload.email)) return null;
  return payload;
}

export function createEmailVerifyToken(
  user: Pick<UserRecord, "id" | "email" | "username">,
): string | null {
  if (!user.email) return null;
  const secret = getUserSessionSecret();
  if (!secret) return null;
  const now = Math.floor(Date.now() / 1000);
  const payload: EmailVerifyPayload = {
    sub: user.id,
    email: user.email,
    purpose: "verify-email",
    exp: now + EMAIL_VERIFY_TTL_SEC,
  };
  return signPayload(payload, secret);
}

export function verifyEmailVerifyToken(token: string | undefined | null): EmailVerifyPayload | null {
  const secret = getUserSessionSecret();
  if (!secret) return null;
  const payload = verifySignedPayload<EmailVerifyPayload>(token, secret);
  if (!payload || !payload.sub || !payload.email || payload.purpose !== "verify-email") return null;
  return payload;
}

export function buildUserSessionCookie(token: string, secure: boolean): string {
  const attrs = [
    `${USER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${USER_SESSION_TTL_SEC}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function buildClearUserSessionCookie(secure: boolean): string {
  const attrs = [`${USER_SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function getSafeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return "/";
  if (trimmed.startsWith("/login")) return "/";
  return trimmed;
}

function pruneAttempts(ip: string, nowMs: number): number[] {
  const cutoff = nowMs - LOGIN_WINDOW_MS;
  const recent = (loginAttempts.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length > 0) loginAttempts.set(ip, recent);
  else loginAttempts.delete(ip);
  return recent;
}

export function checkUserLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const nowMs = Date.now();
  const recent = pruneAttempts(ip, nowMs);
  if (recent.length < LOGIN_MAX_ATTEMPTS) return { allowed: true, retryAfterSec: 0 };
  const oldest = recent[0] ?? nowMs;
  return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + LOGIN_WINDOW_MS - nowMs) / 1000)) };
}

export function recordFailedUserLogin(ip: string): void {
  const nowMs = Date.now();
  const recent = pruneAttempts(ip, nowMs);
  recent.push(nowMs);
  loginAttempts.set(ip, recent);
}

export function clearUserLoginFailures(ip: string): void {
  loginAttempts.delete(ip);
}
