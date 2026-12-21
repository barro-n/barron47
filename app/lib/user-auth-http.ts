import {
  extractClientIp,
  isHttpsRequest,
  isSameOriginRequest,
  parseCookieValue,
} from "./admin-auth";
import type { NormalizedAdminHeaders } from "./admin-http";
import { sendVerificationEmail } from "./email";
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from "./totp";
import {
  MFA_PENDING_COOKIE,
  USER_SESSION_COOKIE,
  buildClearMfaPendingCookie,
  buildClearUserSessionCookie,
  buildMfaPendingCookie,
  buildUserSessionCookie,
  checkMfaRateLimit,
  checkUserLoginRateLimit,
  clearMfaFailures,
  clearUserLoginFailures,
  createEmailVerifyToken,
  createMfaPendingToken,
  createUserSessionToken,
  findUserById,
  findUserByIdentifier,
  getUserSessionSecret,
  hashPassword,
  isValidEmail,
  loadUsers,
  normalizeEmail,
  recordFailedMfa,
  recordFailedUserLogin,
  saveUsers,
  verifyEmailVerifyToken,
  verifyMfaPendingToken,
  verifyPassword,
  verifyUserSessionToken,
  type UserRecord,
  type UserRole,
} from "./user-auth";

export type AuthHttpResult = {
  status: number;
  body: Record<string, unknown>;
  setCookies?: string[];
  retryAfterSec?: number;
};

function sanitizeUser(u: UserRecord) {
  return {
    id: u.id,
    email: u.email || u.username,
    username: u.username || u.email,
    role: u.role,
    emailVerified: Boolean(u.emailVerified),
    mfaEnabled: Boolean(u.mfaEnabled && u.mfaSecretEnc),
    recoveryCodesRemaining: u.recoveryCodeHashes?.length ?? 0,
    createdAt: u.createdAt,
  };
}

export function getAuthSession(headers: NormalizedAdminHeaders): AuthHttpResult {
  const token = parseCookieValue(headers.cookie, USER_SESSION_COOKIE);
  const session = verifyUserSessionToken(token);
  if (!session) {
    return { status: 401, body: { authenticated: false } };
  }
  const user = findUserById(session.sub);
  return {
    status: 200,
    body: {
      authenticated: true,
      user: user
        ? sanitizeUser(user)
        : {
            id: session.sub,
            email: session.email,
            username: session.username,
            role: session.role,
            mfaEnabled: false,
          },
    },
  };
}

export function handleUserLogin(
  headers: NormalizedAdminHeaders,
  body: { email?: unknown; username?: unknown; password?: unknown },
): AuthHttpResult {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin login requests are not allowed." } };
  }

  const clientIp = extractClientIp(headers);
  const limit = checkUserLoginRateLimit(clientIp);
  if (!limit.allowed) {
    return {
      status: 429,
      retryAfterSec: limit.retryAfterSec,
      body: { error: `Too many login attempts. Try again in ${limit.retryAfterSec}s.` },
    };
  }

  const identifier =
    typeof body.email === "string"
      ? body.email.trim()
      : typeof body.username === "string"
        ? body.username.trim()
        : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!identifier || !password) {
    return { status: 400, body: { error: "Email and password are required." } };
  }

  const user = findUserByIdentifier(identifier);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    recordFailedUserLogin(clientIp);
    return { status: 401, body: { error: "Invalid email or password." } };
  }

  const secret = getUserSessionSecret();
  if (!secret) {
    return {
      status: 503,
      body: { error: "SESSION_SECRET (16+ chars) is not configured on the server." },
    };
  }

  clearUserLoginFailures(clientIp);
  const secure = isHttpsRequest(headers);

  // If MFA is enabled, issue a short-lived pending cookie instead of the full session
  if (user.mfaEnabled && user.mfaSecretEnc) {
    const pendingToken = createMfaPendingToken(user);
    if (!pendingToken) {
      return { status: 503, body: { error: "Could not start MFA challenge." } };
    }
    return {
      status: 200,
      body: { ok: true, mfaRequired: true, email: user.email || user.username },
      setCookies: [buildMfaPendingCookie(pendingToken, secure)],
    };
  }

  const token = createUserSessionToken(user);
  if (!token) {
    return {
      status: 503,
      body: { error: "SESSION_SECRET (16+ chars) is not configured on the server." },
    };
  }

  return {
    status: 200,
    body: { ok: true, mfaRequired: false, user: sanitizeUser(user) },
    setCookies: [
      buildUserSessionCookie(token, secure),
      buildClearMfaPendingCookie(secure),
    ],
  };
}

export function handleUserRegister(
  headers: NormalizedAdminHeaders,
  body: { email?: unknown; password?: unknown },
): AuthHttpResult {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin registration requests are not allowed." } };
  }

  const clientIp = extractClientIp(headers);
  const limit = checkUserLoginRateLimit(clientIp);
  if (!limit.allowed) {
    return {
      status: 429,
      retryAfterSec: limit.retryAfterSec,
      body: { error: `Too many attempts. Try again in ${limit.retryAfterSec}s.` },
    };
  }

  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!isValidEmail(email)) {
    return { status: 400, body: { error: "Enter a valid email address." } };
  }
  if (password.length < 10) {
    return { status: 400, body: { error: "Password must be at least 10 characters." } };
  }

  const users = loadUsers();
  if (users.some((u) => (u.email || "").toLowerCase() === email)) {
    return { status: 409, body: { error: "An account with that email already exists." } };
  }

  const secret = getUserSessionSecret();
  if (!secret) {
    return {
      status: 503,
      body: { error: "SESSION_SECRET (16+ chars) is not configured on the server." },
    };
  }

  // Self-registered accounts are ALWAYS non-admin ("user")
  const user: UserRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    email,
    username: email.split("@")[0] || email,
    passwordHash: hashPassword(password),
    role: "user",
    createdAt: new Date().toISOString(),
    emailVerified: false,
    mfaEnabled: false,
    mfaSecretEnc: null,
    recoveryCodeHashes: [],
  };
  users.push(user);
  saveUsers(users);

  const token = createUserSessionToken(user);
  if (!token) {
    return { status: 503, body: { error: "Could not issue session token." } };
  }

  // Best-effort verification email on signup (does not block account creation)
  if (process.env.RESEND_API_KEY?.trim()) {
    const verifyToken = createEmailVerifyToken(user);
    if (verifyToken) {
      const origin = buildOriginFromHeaders(headers);
      const verifyUrl = `${origin}/api/auth/verify-email?token=${encodeURIComponent(verifyToken)}`;
      void sendVerificationEmail({ to: user.email, verifyUrl });
    }
  }

  const secure = isHttpsRequest(headers);
  return {
    status: 201,
    body: { ok: true, user: sanitizeUser(user) },
    setCookies: [buildUserSessionCookie(token, secure)],
  };
}

function buildOriginFromHeaders(headers: NormalizedAdminHeaders): string {
  const host = (headers.forwardedHost || headers.host)?.split(",")[0]?.trim() || "barron47.com";
  const proto = isHttpsRequest(headers) ? "https" : "http";
  return `${proto}://${host}`;
}

export async function handleSendVerificationEmail(
  headers: NormalizedAdminHeaders,
): Promise<AuthHttpResult> {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin requests are not allowed." } };
  }
  const session = verifyUserSessionToken(parseCookieValue(headers.cookie, USER_SESSION_COOKIE));
  if (!session) {
    return { status: 401, body: { error: "Sign in required." } };
  }
  const user = findUserById(session.sub);
  if (!user) {
    return { status: 404, body: { error: "User not found." } };
  }
  if (user.emailVerified) {
    return { status: 200, body: { ok: true, alreadyVerified: true } };
  }
  const verifyToken = createEmailVerifyToken(user);
  if (!verifyToken) {
    return { status: 503, body: { error: "SESSION_SECRET is not configured." } };
  }
  const verifyUrl = `${buildOriginFromHeaders(headers)}/api/auth/verify-email?token=${encodeURIComponent(verifyToken)}`;
  const sent = await sendVerificationEmail({ to: user.email, verifyUrl });
  if (!sent.ok) {
    return { status: 502, body: { error: sent.error } };
  }
  return { status: 200, body: { ok: true, sentTo: user.email } };
}

export function handleVerifyEmailToken(token: string | null | undefined): {
  ok: boolean;
  reason?: string;
} {
  const payload = verifyEmailVerifyToken(token);
  if (!payload) {
    return { ok: false, reason: "invalid_or_expired" };
  }
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === payload.sub);
  if (idx < 0) {
    return { ok: false, reason: "user_not_found" };
  }
  if (users[idx].email.toLowerCase() !== payload.email.toLowerCase()) {
    return { ok: false, reason: "email_mismatch" };
  }
  users[idx] = { ...users[idx], emailVerified: true };
  saveUsers(users);
  return { ok: true };
}

export function handleUserLogout(headers: NormalizedAdminHeaders): AuthHttpResult {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin logout requests are not allowed." } };
  }
  const secure = isHttpsRequest(headers);
  return {
    status: 200,
    body: { ok: true, authenticated: false },
    setCookies: [
      buildClearUserSessionCookie(secure),
      buildClearMfaPendingCookie(secure),
    ],
  };
}

export function handleMfaVerify(
  headers: NormalizedAdminHeaders,
  body: { code?: unknown },
): AuthHttpResult {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin MFA requests are not allowed." } };
  }

  const pendingRaw = parseCookieValue(headers.cookie, MFA_PENDING_COOKIE);
  const pending = verifyMfaPendingToken(pendingRaw);
  if (!pending) {
    return { status: 401, body: { error: "MFA session expired. Please sign in again." } };
  }

  const rateKey = `${extractClientIp(headers)}:${pending.sub}`;
  const limit = checkMfaRateLimit(rateKey);
  if (!limit.allowed) {
    return {
      status: 429,
      retryAfterSec: limit.retryAfterSec,
      body: { error: `Too many MFA attempts. Try again in ${limit.retryAfterSec}s.` },
    };
  }

  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!code) {
    return { status: 400, body: { error: "Enter your 6-digit code or a recovery code." } };
  }

  const user = findUserById(pending.sub);
  const secret = getUserSessionSecret();
  if (!user || !user.mfaEnabled || !user.mfaSecretEnc || !secret) {
    return { status: 401, body: { error: "MFA is not configured for this account." } };
  }

  const totpSecret = decryptSecret(user.mfaSecretEnc, secret);
  if (!totpSecret) {
    return { status: 500, body: { error: "Failed to decrypt MFA secret." } };
  }

  let verified = verifyTotpCode(totpSecret, code);
  let usedRecovery = false;

  if (!verified && Array.isArray(user.recoveryCodeHashes) && user.recoveryCodeHashes.length > 0) {
    const remaining = consumeRecoveryCode(code, user.recoveryCodeHashes);
    if (remaining !== null) {
      verified = true;
      usedRecovery = true;
      const users = loadUsers().map((u) =>
        u.id === user.id ? { ...u, recoveryCodeHashes: remaining } : u,
      );
      saveUsers(users);
      user.recoveryCodeHashes = remaining;
    }
  }

  if (!verified) {
    recordFailedMfa(rateKey);
    return { status: 401, body: { error: "Invalid verification code." } };
  }

  clearMfaFailures(rateKey);
  const token = createUserSessionToken(user);
  if (!token) {
    return { status: 503, body: { error: "Could not issue session token." } };
  }

  const secure = isHttpsRequest(headers);
  return {
    status: 200,
    body: {
      ok: true,
      usedRecovery,
      user: sanitizeUser(user),
    },
    setCookies: [
      buildUserSessionCookie(token, secure),
      buildClearMfaPendingCookie(secure),
    ],
  };
}

export function handleMfaSetup(headers: NormalizedAdminHeaders): AuthHttpResult {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin requests are not allowed." } };
  }
  const session = verifyUserSessionToken(parseCookieValue(headers.cookie, USER_SESSION_COOKIE));
  if (!session) {
    return { status: 401, body: { error: "Sign in first to configure MFA." } };
  }
  const secret = generateTotpSecret();
  const recoveryCodes = generateRecoveryCodes(8);
  return {
    status: 200,
    body: {
      secret,
      otpauthUri: buildOtpAuthUri(session.email || session.username, secret),
      recoveryCodes,
    },
  };
}

export function handleMfaEnable(
  headers: NormalizedAdminHeaders,
  body: { secret?: unknown; code?: unknown; recoveryCodes?: unknown },
): AuthHttpResult {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin requests are not allowed." } };
  }
  const session = verifyUserSessionToken(parseCookieValue(headers.cookie, USER_SESSION_COOKIE));
  if (!session) {
    return { status: 401, body: { error: "Sign in required." } };
  }
  const masterSecret = getUserSessionSecret();
  if (!masterSecret) {
    return { status: 503, body: { error: "SESSION_SECRET is not configured." } };
  }

  const totpSecret = typeof body.secret === "string" ? body.secret.trim() : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!totpSecret || !code || !verifyTotpCode(totpSecret, code)) {
    return { status: 400, body: { error: "Invalid 6-digit code. Double-check your authenticator app." } };
  }

  const rawCodes = Array.isArray(body.recoveryCodes)
    ? body.recoveryCodes.filter((c): c is string => typeof c === "string" && c.trim().length >= 6)
    : generateRecoveryCodes(8);

  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === session.sub);
  if (idx < 0) return { status: 404, body: { error: "User not found." } };

  users[idx] = {
    ...users[idx],
    mfaEnabled: true,
    mfaSecretEnc: encryptSecret(totpSecret, masterSecret),
    recoveryCodeHashes: rawCodes.map(hashRecoveryCode),
  };
  saveUsers(users);

  return {
    status: 200,
    body: { ok: true, user: sanitizeUser(users[idx]) },
  };
}

export function handleMfaDisable(
  headers: NormalizedAdminHeaders,
  body: { password?: unknown },
): AuthHttpResult {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin requests are not allowed." } };
  }
  const session = verifyUserSessionToken(parseCookieValue(headers.cookie, USER_SESSION_COOKIE));
  if (!session) {
    return { status: 401, body: { error: "Sign in required." } };
  }
  const password = typeof body.password === "string" ? body.password : "";
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === session.sub);
  if (idx < 0 || !verifyPassword(password, users[idx].passwordHash)) {
    return { status: 401, body: { error: "Current password is incorrect." } };
  }

  users[idx] = {
    ...users[idx],
    mfaEnabled: false,
    mfaSecretEnc: null,
    recoveryCodeHashes: [],
  };
  saveUsers(users);

  return {
    status: 200,
    body: { ok: true, user: sanitizeUser(users[idx]) },
  };
}

export function handleAdminListUsers(): AuthHttpResult {
  return {
    status: 200,
    body: { users: loadUsers().map(sanitizeUser) },
  };
}

export function handleAdminCreateUser(body: {
  email?: unknown;
  password?: unknown;
  role?: unknown;
}): AuthHttpResult {
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const password = typeof body.password === "string" ? body.password : "";
  const role: UserRole = body.role === "admin" ? "admin" : "user";

  if (!isValidEmail(email)) {
    return { status: 400, body: { error: "Enter a valid email address." } };
  }
  if (password.length < 10) {
    return { status: 400, body: { error: "Password must be at least 10 characters." } };
  }

  const users = loadUsers();
  if (users.some((u) => (u.email || "").toLowerCase() === email)) {
    return { status: 409, body: { error: "A user with that email already exists." } };
  }

  const user: UserRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    email,
    username: email.split("@")[0] || email,
    passwordHash: hashPassword(password),
    role,
    createdAt: new Date().toISOString(),
    mfaEnabled: false,
    mfaSecretEnc: null,
    recoveryCodeHashes: [],
  };
  users.push(user);
  saveUsers(users);

  return { status: 201, body: { ok: true, user: sanitizeUser(user), users: users.map(sanitizeUser) } };
}

export function handleAdminDeleteUser(id: string): AuthHttpResult {
  const users = loadUsers();
  const next = users.filter((u) => u.id !== id);
  if (next.length === users.length) {
    return { status: 404, body: { error: "User not found." } };
  }
  saveUsers(next);
  return { status: 200, body: { ok: true, users: next.map(sanitizeUser) } };
}
