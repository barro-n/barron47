import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const USER_SESSION_COOKIE = "barron47_session";
export const USER_SESSION_TTL_SEC = 7 * 24 * 60 * 60;

export const MFA_PENDING_COOKIE = "barron47_mfa_pending";
export const MFA_PENDING_TTL_SEC = 5 * 60;
export const EMAIL_VERIFY_TTL_SEC = 24 * 60 * 60;

export type UserRole = "admin" | "user";

export type UserRecord = {
  id: string;
  email: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
  emailVerified?: boolean;
  mfaEnabled?: boolean;
  mfaSecretEnc?: string | null;
  recoveryCodeHashes?: string[];
};

export type SessionPayload = {
  sub: string;
  email: string;
  username: string;
  role: UserRole;
  iat: number;
  exp: number;
};

type MfaPendingPayload = {
  sub: string;
  email: string;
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

const MFA_WINDOW_MS = 5 * 60 * 1000;
const MFA_MAX_ATTEMPTS = 5;

let ephemeralDevSecret: string | null = null;
const loginAttempts = new Map<string, number[]>();
const mfaAttempts = new Map<string, number[]>();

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

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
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

export function findUserByIdentifier(identifier: string): UserRecord | undefined {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return undefined;
  return loadUsers().find(
    (u) =>
      (u.email && u.email.toLowerCase() === normalized) ||
      (u.username && u.username.toLowerCase() === normalized),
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
  user: Pick<UserRecord, "id" | "email" | "username" | "role">,
): string | null {
  const secret = getUserSessionSecret();
  if (!secret) return null;
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: user.id,
    email: user.email || user.username,
    username: user.username || user.email,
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
  if (!payload || !payload.sub || !(payload.email || payload.username)) return null;
  return payload;
}

export function createMfaPendingToken(user: Pick<UserRecord, "id" | "email" | "username">): string | null {
  const secret = getUserSessionSecret();
  if (!secret) return null;
  const now = Math.floor(Date.now() / 1000);
  const payload: MfaPendingPayload = {
    sub: user.id,
    email: user.email || user.username,
    exp: now + MFA_PENDING_TTL_SEC,
  };
  return signPayload(payload, secret);
}

export function verifyMfaPendingToken(token: string | undefined | null): MfaPendingPayload | null {
  const secret = getUserSessionSecret();
  if (!secret) return null;
  const payload = verifySignedPayload<MfaPendingPayload>(token, secret);
  if (!payload || !payload.sub) return null;
  return payload;
}

export function createEmailVerifyToken(user: Pick<UserRecord, "id" | "email" | "username">): string | null {
  const secret = getUserSessionSecret();
  if (!secret) return null;
  const now = Math.floor(Date.now() / 1000);
  const payload: EmailVerifyPayload = {
    sub: user.id,
    email: user.email || user.username,
    purpose: "verify-email",
    exp: now + EMAIL_VERIFY_TTL_SEC,
  };
  return signPayload(payload, secret);
}

export function verifyEmailVerifyToken(token: string | undefined | null): EmailVerifyPayload | null {
  const secret = getUserSessionSecret();
  if (!secret) return null;
  const payload = verifySignedPayload<EmailVerifyPayload>(token, secret);
  if (!payload || !payload.sub || payload.purpose !== "verify-email") return null;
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

export function buildMfaPendingCookie(token: string, secure: boolean): string {
  const attrs = [
    `${MFA_PENDING_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${MFA_PENDING_TTL_SEC}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function buildClearMfaPendingCookie(secure: boolean): string {
  const attrs = [`${MFA_PENDING_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=0"];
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

function pruneMap(map: Map<string, number[]>, key: string, windowMs: number, nowMs: number): number[] {
  const cutoff = nowMs - windowMs;
  const recent = (map.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length > 0) map.set(key, recent);
  else map.delete(key);
  return recent;
}

export function checkUserLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const nowMs = Date.now();
  const recent = pruneMap(loginAttempts, ip, LOGIN_WINDOW_MS, nowMs);
  if (recent.length < LOGIN_MAX_ATTEMPTS) return { allowed: true, retryAfterSec: 0 };
  const oldest = recent[0] ?? nowMs;
  return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + LOGIN_WINDOW_MS - nowMs) / 1000)) };
}

export function recordFailedUserLogin(ip: string): void {
  const nowMs = Date.now();
  const recent = pruneMap(loginAttempts, ip, LOGIN_WINDOW_MS, nowMs);
  recent.push(nowMs);
  loginAttempts.set(ip, recent);
}

export function clearUserLoginFailures(ip: string): void {
  loginAttempts.delete(ip);
}

export function checkMfaRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const nowMs = Date.now();
  const recent = pruneMap(mfaAttempts, key, MFA_WINDOW_MS, nowMs);
  if (recent.length < MFA_MAX_ATTEMPTS) return { allowed: true, retryAfterSec: 0 };
  const oldest = recent[0] ?? nowMs;
  return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + MFA_WINDOW_MS - nowMs) / 1000)) };
}

export function recordFailedMfa(key: string): void {
  const nowMs = Date.now();
  const recent = pruneMap(mfaAttempts, key, MFA_WINDOW_MS, nowMs);
  recent.push(nowMs);
  mfaAttempts.set(key, recent);
}

export function clearMfaFailures(key: string): void {
  mfaAttempts.delete(key);
}
