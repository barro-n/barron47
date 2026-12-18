import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const USER_SESSION_COOKIE = "barron47_session";
export const USER_SESSION_TTL_SEC = 7 * 24 * 60 * 60;

export type UserRole = "admin" | "user";

export type UserRecord = {
  id: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
};

export type SessionPayload = {
  sub: string;
  username: string;
  role: UserRole;
  iat: number;
  exp: number;
};

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;

let ephemeralDevSecret: string | null = null;
const loginAttempts = new Map<string, number[]>();

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production";
}

function getSessionSecret(): string | null {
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

function getUsersFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "users.json");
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

export function loadUsers(): UserRecord[] {
  const envJson = process.env.USERS_JSON?.trim();
  if (envJson) {
    try {
      const parsed = JSON.parse(envJson);
      return Array.isArray(parsed) ? (parsed as UserRecord[]) : [];
    } catch {
      return [];
    }
  }
  try {
    const raw = readFileSync(getUsersFilePath(), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UserRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveUsers(users: UserRecord[]): void {
  const filePath = getUsersFilePath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(users, null, 2) + "\n", "utf8");
}

export function findUserByUsername(username: string): UserRecord | undefined {
  const normalized = username.trim().toLowerCase();
  if (!normalized) return undefined;
  return loadUsers().find((u) => u.username.toLowerCase() === normalized);
}

export function createUserSessionToken(user: Pick<UserRecord, "id" | "username" | "role">): string | null {
  const secret = getSessionSecret();
  if (!secret) return null;
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: user.id,
    username: user.username,
    role: user.role,
    iat: now,
    exp: now + USER_SESSION_TTL_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyUserSessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const secret = getSessionSecret();
  if (!secret) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;

  const expectedSig = createHmac("sha256", secret).update(encoded).digest("base64url");
  if (sig.length !== expectedSig.length) return null;
  try {
    if (!timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expectedSig, "utf8"))) return null;
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.username || !payload.exp || now >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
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

function pruneUserAttempts(ip: string, nowMs: number): number[] {
  const cutoff = nowMs - LOGIN_WINDOW_MS;
  const recent = (loginAttempts.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length > 0) loginAttempts.set(ip, recent);
  else loginAttempts.delete(ip);
  return recent;
}

export function checkUserLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const nowMs = Date.now();
  const recent = pruneUserAttempts(ip, nowMs);
  if (recent.length < LOGIN_MAX_ATTEMPTS) return { allowed: true, retryAfterSec: 0 };
  const oldest = recent[0] ?? nowMs;
  return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + LOGIN_WINDOW_MS - nowMs) / 1000)) };
}

export function recordFailedUserLogin(ip: string): void {
  const nowMs = Date.now();
  const recent = pruneUserAttempts(ip, nowMs);
  recent.push(nowMs);
  loginAttempts.set(ip, recent);
}

export function clearUserLoginFailures(ip: string): void {
  loginAttempts.delete(ip);
}
