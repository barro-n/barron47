import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const ADMIN_SESSION_COOKIE = "barron47_admin_session";
export const ADMIN_SESSION_TTL_SEC = 12 * 60 * 60;

const DEV_FALLBACK_PASSCODE = "barron47";
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;

let ephemeralDevSecret: string | null = null;
const loginAttempts = new Map<string, number[]>();

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function safeEqualStrings(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Generate a salted scrypt password digest formatted for ADMIN_PASSWORD_HASH. */
export function hashAdminPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function isAdminAuthConfigured(): boolean {
  if (!isProductionEnv()) return true;
  const hasPassword = Boolean(
    process.env.ADMIN_PASSWORD_HASH?.trim() || process.env.ADMIN_PASSWORD?.trim(),
  );
  const secret = process.env.ADMIN_SESSION_SECRET?.trim() ?? "";
  return hasPassword && secret.length >= 16;
}

function getSessionSecret(): string | null {
  const configured = process.env.ADMIN_SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (!isProductionEnv()) {
    if (!ephemeralDevSecret) {
      ephemeralDevSecret = randomBytes(32).toString("hex");
    }
    return ephemeralDevSecret;
  }
  return null;
}

/** Verify a submitted admin password against ADMIN_PASSWORD_HASH, ADMIN_PASSWORD, or dev fallback. */
export function verifyAdminPassword(password: string): { ok: boolean; configured: boolean } {
  const hashSpec = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (hashSpec) {
    const parts = hashSpec.split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt" || !parts[1] || !parts[2]) {
      return { ok: false, configured: false };
    }
    try {
      const expected = Buffer.from(parts[2], "hex");
      const actual = scryptSync(password, parts[1], expected.length);
      return {
        ok: actual.length === expected.length && timingSafeEqual(actual, expected),
        configured: true,
      };
    } catch {
      return { ok: false, configured: false };
    }
  }

  const plain = process.env.ADMIN_PASSWORD?.trim();
  if (plain) {
    return { ok: safeEqualStrings(password, plain), configured: true };
  }

  if (!isProductionEnv()) {
    return { ok: safeEqualStrings(password, DEV_FALLBACK_PASSCODE), configured: true };
  }

  return { ok: false, configured: false };
}

/** Mint an HMAC-SHA256 signed session cookie token. */
export function createAdminSessionToken(nowMs: number = Date.now()): string | null {
  const secret = getSessionSecret();
  if (!secret) return null;
  const expiresAt = nowMs + ADMIN_SESSION_TTL_SEC * 1000;
  const nonce = randomBytes(12).toString("hex");
  const payload = `${nowMs}.${expiresAt}.${nonce}`;
  const sig = createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

/** Verify an HMAC-SHA256 signed session cookie token in constant time. */
export function verifyAdminSessionToken(
  token: string | undefined | null,
  nowMs: number = Date.now(),
): boolean {
  if (!token) return false;
  const secret = getSessionSecret();
  if (!secret) return false;

  const parts = token.split(".");
  if (parts.length !== 4) return false;

  const [issuedRaw, expiresRaw, nonce, sig] = parts;
  if (!issuedRaw || !expiresRaw || !nonce || !sig) return false;

  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || nowMs >= expiresAt) return false;

  const payload = `${issuedRaw}.${expiresRaw}.${nonce}`;
  const expectedSig = createHmac("sha256", secret).update(payload).digest("hex");
  if (sig.length !== expectedSig.length) return false;

  try {
    return timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expectedSig, "utf8"));
  } catch {
    return false;
  }
}

export function parseCookieValue(
  cookieHeader: string | null | undefined,
  name: string,
): string | undefined {
  if (!cookieHeader) return undefined;
  const chunks = cookieHeader.split(";");
  for (const chunk of chunks) {
    const eq = chunk.indexOf("=");
    if (eq <= 0) continue;
    const key = chunk.slice(0, eq).trim();
    if (key === name) {
      return decodeURIComponent(chunk.slice(eq + 1).trim());
    }
  }
  return undefined;
}

export function buildSessionCookieHeader(token: string, secure: boolean): string {
  const attrs = [
    `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${ADMIN_SESSION_TTL_SEC}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function buildClearSessionCookieHeader(secure: boolean): string {
  const attrs = [
    `${ADMIN_SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function isHttpsRequest(headers: {
  forwardedProto?: string | null;
  protocol?: string | null;
}): boolean {
  const proto = headers.forwardedProto?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return true;
  return headers.protocol?.toLowerCase() === "https:";
}

/** Verify browser Origin header matches Host / X-Forwarded-Host on mutating requests. */
export function isSameOriginRequest(headers: {
  origin?: string | null;
  host?: string | null;
  forwardedHost?: string | null;
}): boolean {
  const origin = headers.origin?.trim();
  if (!origin) return true;
  const targetHost = (headers.forwardedHost || headers.host)?.split(",")[0]?.trim().toLowerCase();
  if (!targetHost) return false;
  try {
    return new URL(origin).host.toLowerCase() === targetHost;
  } catch {
    return false;
  }
}

function isLoopbackIp(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const ip = raw.trim().toLowerCase();
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
}

function shouldTrustCloudflareHeaders(): boolean {
  const flag = process.env.TRUST_CF_HEADERS?.trim().toLowerCase();
  return flag === "1" || flag === "true";
}

export function extractClientIp(headers: {
  cfConnectingIp?: string | null;
  xForwardedFor?: string | null;
  remoteAddress?: string | null;
}): string {
  const remote = headers.remoteAddress?.trim() || "";
  const fromLocalProxy = !remote || isLoopbackIp(remote);

  // Only trust CF-Connecting-IP when explicitly enabled (e.g. origin firewalled
  // to Cloudflare IPs) AND the socket connection came from a local reverse proxy.
  if (fromLocalProxy && shouldTrustCloudflareHeaders()) {
    const cf = headers.cfConnectingIp?.trim();
    if (cf) return cf;
  }

  // When behind a local reverse proxy (Caddy), use the rightmost hop appended by
  // the proxy rather than the attacker-controllable leftmost X-Forwarded-For value.
  if (fromLocalProxy && headers.xForwardedFor) {
    const hops = headers.xForwardedFor
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (hops.length > 0) return hops[hops.length - 1];
  }

  return remote || "unknown";
}

function pruneAttempts(ip: string, nowMs: number): number[] {
  const cutoff = nowMs - LOGIN_WINDOW_MS;
  const recent = (loginAttempts.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length > 0) loginAttempts.set(ip, recent);
  else loginAttempts.delete(ip);
  return recent;
}

export function checkLoginRateLimit(
  ip: string,
  nowMs: number = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  const recent = pruneAttempts(ip, nowMs);
  if (recent.length < LOGIN_MAX_ATTEMPTS) {
    return { allowed: true, retryAfterSec: 0 };
  }
  const oldest = recent[0] ?? nowMs;
  const retryAfterSec = Math.max(1, Math.ceil((oldest + LOGIN_WINDOW_MS - nowMs) / 1000));
  return { allowed: false, retryAfterSec };
}

export function recordFailedLogin(ip: string, nowMs: number = Date.now()): void {
  const recent = pruneAttempts(ip, nowMs);
  recent.push(nowMs);
  loginAttempts.set(ip, recent);
}

export function clearLoginFailures(ip: string): void {
  loginAttempts.delete(ip);
}
