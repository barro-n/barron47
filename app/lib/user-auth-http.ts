import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  extractClientIp,
  isHttpsRequest,
  isSameOriginRequest,
  parseCookieValue,
} from "./admin-auth";
import {
  isLocalDevBypassAllowed,
  type NormalizedAdminHeaders,
} from "./admin-http";
import { sendVerificationEmail } from "./email";
import { isValidFlagCode } from "./flags";
import { generateTvPassphrase } from "./tv-access";
import {
  createRole,
  deleteRole,
  getRoleBadgeById,
  loadRoles,
  updateRole,
} from "./roles-store";
import { loadTetrisLeaderboard } from "./tetris-leaderboard";
import { loadTypesiteLeaderboard } from "./typesite-leaderboard";
import { loadHighcardLeaderboard } from "./highcard-leaderboard";
import {
  USER_SESSION_COOKIE,
  buildClearUserSessionCookie,
  buildUserSessionCookie,
  checkUserLoginRateLimit,
  clearUserLoginFailures,
  createEmailVerifyToken,
  createUserSessionToken,
  findUserById,
  findUserByIdentifier,
  getUserSessionSecret,
  hashPassword,
  inferUserTier,
  isValidEmail,
  isValidUsername,
  loadUsers,
  normalizeEmail,
  normalizeUsername,
  recordFailedUserLogin,
  saveUsers,
  touchUserLastSeen,
  verifyEmailVerifyToken,
  verifyPassword,
  verifyUserSessionToken,
  type AccountTier,
  type UserRecord,
  type UserRole,
} from "./user-auth";

export type AuthHttpResult = {
  status: number;
  body: Record<string, unknown>;
  setCookies?: string[];
  retryAfterSec?: number;
};

function sanitizeUser(u: UserRecord, includePrivate = false) {
  const tier = inferUserTier(u);
  return {
    id: u.id,
    tier,
    username: u.username || u.email || "user",
    email: u.email || null,
    role: u.role,
    emailVerified: Boolean(u.email && u.emailVerified),
    avatarUrl: u.avatarUrl || null,
    color: u.color || null,
    flag: u.flag || null,
    bio: u.bio || null,
    lastSeenAt: u.lastSeenAt || null,
    customRoleId: u.customRoleId || null,
    customRole: getRoleBadgeById(u.customRoleId),
    createdAt: u.createdAt,
    ...(includePrivate ? { tvPassphrase: u.tvPassphrase || null } : {}),
    visibleScores: {
      tetris: u.visibleScores?.tetris !== false,
      typesite: u.visibleScores?.typesite !== false,
      highcard: u.visibleScores?.highcard !== false,
    },
  };
}

function buildOriginFromHeaders(headers: NormalizedAdminHeaders): string {
  const host = (headers.forwardedHost || headers.host)?.split(",")[0]?.trim() || "barron47.com";
  const proto = isHttpsRequest(headers) ? "https" : "http";
  return `${proto}://${host}`;
}

export function getAuthSession(headers: NormalizedAdminHeaders): AuthHttpResult {
  const token = parseCookieValue(headers.cookie, USER_SESSION_COOKIE);
  const session = verifyUserSessionToken(token);
  if (!session) {
    return { status: 401, body: { authenticated: false } };
  }
  const user = findUserById(session.sub);
  const isPreview =
    session.sub === "preview-t1" ||
    session.sub === "preview-t2" ||
    session.sub === "preview-admin";
  if (!user && !isPreview) {
    return {
      status: 401,
      body: { authenticated: false },
      setCookies: [buildClearUserSessionCookie(isHttpsRequest(headers))],
    };
  }
  if (user) {
    const updatedLastSeen = touchUserLastSeen(user.id);
    if (updatedLastSeen) user.lastSeenAt = updatedLastSeen;
  }
  return {
    status: 200,
    body: {
      authenticated: true,
      user: user
        ? sanitizeUser(user, false)
        : {
            id: session.sub,
            tier: session.tier || "t1",
            username: session.username,
            email: session.email || null,
            role: session.role,
            emailVerified: session.sub === "preview-t2" || session.sub === "preview-admin",
            isPreview: true,
          },
    },
  };
}

export function handleUserLogin(
  headers: NormalizedAdminHeaders,
  body: { identifier?: unknown; email?: unknown; username?: unknown; password?: unknown },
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
    typeof body.identifier === "string"
      ? body.identifier.trim()
      : typeof body.username === "string"
        ? body.username.trim()
        : typeof body.email === "string"
          ? body.email.trim()
          : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!identifier || !password) {
    return { status: 400, body: { error: "Username/email and password are required." } };
  }

  const user = findUserByIdentifier(identifier);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    recordFailedUserLogin(clientIp);
    return { status: 401, body: { error: "Invalid credentials." } };
  }

  const token = createUserSessionToken(user);
  if (!token) {
    return {
      status: 503,
      body: { error: "SESSION_SECRET (16+ chars) is not configured on the server." },
    };
  }

  clearUserLoginFailures(clientIp);
  const updatedLastSeen = touchUserLastSeen(user.id, 0);
  if (updatedLastSeen) user.lastSeenAt = updatedLastSeen;
  const secure = isHttpsRequest(headers);
  return {
    status: 200,
    body: { ok: true, user: sanitizeUser(user, false) },
    setCookies: [buildUserSessionCookie(token, secure)],
  };
}

export function handleUserRegister(
  headers: NormalizedAdminHeaders,
  body: { tier?: unknown; username?: unknown; email?: unknown; password?: unknown },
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

  const tier: AccountTier = body.tier === "t2" ? "t2" : "t1";
  const rawUsername = typeof body.username === "string" ? body.username.trim() : "";
  const rawEmail = typeof body.email === "string" ? body.email.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!isValidUsername(rawUsername)) {
    return {
      status: 400,
      body: { error: "Username must be 3–24 characters (letters, numbers, ., _, -)." },
    };
  }
  if (password.length < 8) {
    return { status: 400, body: { error: "Password must be at least 8 characters." } };
  }

  let email: string | undefined;
  if (tier === "t2") {
    if (!isValidEmail(rawEmail)) {
      return { status: 400, body: { error: "Enter a valid email address for a T2 account." } };
    }
    email = normalizeEmail(rawEmail);
  }

  const username = normalizeUsername(rawUsername);
  const users = loadUsers();
  if (users.some((u) => (u.username || "").toLowerCase() === username)) {
    return { status: 409, body: { error: "That username is already taken." } };
  }
  if (email && users.some((u) => (u.email || "").toLowerCase() === email)) {
    return { status: 409, body: { error: "An account with that email already exists." } };
  }

  const secret = getUserSessionSecret();
  if (!secret) {
    return {
      status: 503,
      body: { error: "SESSION_SECRET (16+ chars) is not configured on the server." },
    };
  }

  const existingPhrases = new Set(
    users.map((u) => u.tvPassphrase).filter((p): p is string => Boolean(p)),
  );
  const user: UserRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    tier,
    username,
    ...(email ? { email, emailVerified: false } : {}),
    passwordHash: hashPassword(password),
    role: "user",
    tvPassphrase: generateTvPassphrase(existingPhrases),
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  saveUsers(users);

  const token = createUserSessionToken(user);
  if (!token) {
    return { status: 503, body: { error: "Could not issue session token." } };
  }

  // Best-effort verification email on T2 signup
  if (tier === "t2" && user.email && process.env.RESEND_API_KEY?.trim()) {
    const verifyToken = createEmailVerifyToken(user);
    if (verifyToken) {
      const verifyUrl = `${buildOriginFromHeaders(headers)}/api/auth/verify-email?token=${encodeURIComponent(verifyToken)}`;
      void sendVerificationEmail({ to: user.email, verifyUrl });
    }
  }

  const secure = isHttpsRequest(headers);
  return {
    status: 201,
    body: { ok: true, user: sanitizeUser(user, false) },
    setCookies: [buildUserSessionCookie(token, secure)],
  };
}

export async function handleUpgradeToT2(
  headers: NormalizedAdminHeaders,
  body: { email?: unknown },
): Promise<AuthHttpResult> {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin requests are not allowed." } };
  }
  const session = verifyUserSessionToken(parseCookieValue(headers.cookie, USER_SESSION_COOKIE));
  if (!session) {
    return { status: 401, body: { error: "Sign in required." } };
  }

  const rawEmail = typeof body.email === "string" ? body.email.trim() : "";
  if (!isValidEmail(rawEmail)) {
    return { status: 400, body: { error: "Enter a valid email address." } };
  }
  const email = normalizeEmail(rawEmail);

  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === session.sub);
  if (idx < 0) return { status: 404, body: { error: "User not found." } };
  if (users.some((u, i) => i !== idx && (u.email || "").toLowerCase() === email)) {
    return { status: 409, body: { error: "That email is already attached to another account." } };
  }

  users[idx] = {
    ...users[idx],
    tier: "t2",
    email,
    emailVerified: false,
  };
  saveUsers(users);

  let emailSent = false;
  if (process.env.RESEND_API_KEY?.trim()) {
    const verifyToken = createEmailVerifyToken(users[idx]);
    if (verifyToken) {
      const verifyUrl = `${buildOriginFromHeaders(headers)}/api/auth/verify-email?token=${encodeURIComponent(verifyToken)}`;
      const sent = await sendVerificationEmail({ to: email, verifyUrl });
      emailSent = sent.ok;
    }
  }

  const token = createUserSessionToken(users[idx]);
  const secure = isHttpsRequest(headers);
  return {
    status: 200,
    body: { ok: true, emailSent, user: sanitizeUser(users[idx]) },
    setCookies: token ? [buildUserSessionCookie(token, secure)] : undefined,
  };
}

export function handleUserLogout(headers: NormalizedAdminHeaders): AuthHttpResult {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin logout requests are not allowed." } };
  }
  const secure = isHttpsRequest(headers);
  return {
    status: 200,
    body: { ok: true, authenticated: false },
    setCookies: [buildClearUserSessionCookie(secure)],
  };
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
  if (!user) return { status: 404, body: { error: "User not found." } };
  if (!user.email) {
    return { status: 400, body: { error: "Add an email address to upgrade to T2 first." } };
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
  if (!payload) return { ok: false, reason: "invalid_or_expired" };
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === payload.sub);
  if (idx < 0) return { ok: false, reason: "user_not_found" };
  if ((users[idx].email || "").toLowerCase() !== payload.email.toLowerCase()) {
    return { ok: false, reason: "email_mismatch" };
  }
  users[idx] = { ...users[idx], tier: "t2", emailVerified: true };
  saveUsers(users);
  return { ok: true };
}

export function handleUpdateProfile(
  headers: NormalizedAdminHeaders,
  body: {
    avatarUrl?: unknown;
    color?: unknown;
    flag?: unknown;
    bio?: unknown;
    visibleScores?: unknown;
  },
): AuthHttpResult {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin requests are not allowed." } };
  }
  const session = verifyUserSessionToken(parseCookieValue(headers.cookie, USER_SESSION_COOKIE));
  if (!session) {
    return { status: 401, body: { error: "Sign in required." } };
  }

  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === session.sub);
  if (idx < 0) return { status: 404, body: { error: "User not found." } };

  const updates: Partial<UserRecord> = {};

  if ("color" in body) {
    if (body.color === null || body.color === "") {
      updates.color = null;
    } else if (typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color.trim())) {
      updates.color = body.color.trim().toLowerCase();
    } else {
      return { status: 400, body: { error: "Color must be a valid #rrggbb hex code." } };
    }
  }

  if ("avatarUrl" in body) {
    if (body.avatarUrl === null || body.avatarUrl === "") {
      updates.avatarUrl = null;
    } else if (typeof body.avatarUrl === "string") {
      const val = body.avatarUrl.trim();
      const validDataUrl = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(val);
      if (!validDataUrl) {
        return { status: 400, body: { error: "Invalid image format. Use JPEG, PNG, or WebP." } };
      }
      if (val.length > 65_536) {
        return { status: 400, body: { error: "Avatar image is too large after downscaling." } };
      }
      updates.avatarUrl = val;
    } else {
      return { status: 400, body: { error: "Invalid avatar payload." } };
    }
  }

  if ("visibleScores" in body && body.visibleScores && typeof body.visibleScores === "object") {
    const vs = body.visibleScores as Record<string, unknown>;
    updates.visibleScores = {
      tetris: vs.tetris !== false,
      typesite: vs.typesite !== false,
      highcard: vs.highcard !== false,
    };
  }

  if ("flag" in body) {
    if (body.flag === null || body.flag === "") {
      updates.flag = null;
    } else if (typeof body.flag === "string" && isValidFlagCode(body.flag)) {
      updates.flag = body.flag.trim().toLowerCase();
    } else {
      return { status: 400, body: { error: "Invalid flag code." } };
    }
  }

  if ("bio" in body) {
    if (body.bio === null || body.bio === "") {
      updates.bio = null;
    } else if (typeof body.bio === "string") {
      updates.bio = body.bio.trim().slice(0, 300) || null;
    } else {
      return { status: 400, body: { error: "Description must be text (max 300 characters)." } };
    }
  }

  users[idx] = { ...users[idx], ...updates };
  saveUsers(users);

  return {
    status: 200,
    body: { ok: true, user: sanitizeUser(users[idx]) },
  };
}

export function handleLocalDevViewAs(
  headers: NormalizedAdminHeaders,
  body: { mode?: unknown },
): AuthHttpResult {
  if (!isLocalDevBypassAllowed(headers)) {
    return { status: 403, body: { error: "Local dev role switching is only available on localhost in development." } };
  }
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin requests are not allowed." } };
  }

  const mode = typeof body.mode === "string" ? body.mode.trim().toLowerCase() : "";
  const secure = isHttpsRequest(headers);
  const secureFlag = secure ? "; Secure" : "";

  if (mode === "guest" || mode === "off" || mode === "clear") {
    return {
      status: 200,
      body: { ok: true, mode: "guest" },
      setCookies: [
        buildClearUserSessionCookie(secure),
        `barron47_dev_mode=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`,
      ],
    };
  }

  if (mode !== "t1" && mode !== "t2" && mode !== "admin") {
    return { status: 400, body: { error: "Mode must be 'guest', 't1', 't2', or 'admin'." } };
  }

  const token = createUserSessionToken({
    id: `preview-${mode}`,
    tier: mode === "t1" ? "t1" : "t2",
    username: `dev-${mode}`,
    email: mode === "t1" ? undefined : `dev-${mode}@localhost`,
    role: mode === "admin" ? "admin" : "user",
  });
  if (!token) {
    return { status: 503, body: { error: "Session signing secret is not configured." } };
  }

  const setCookies = [buildUserSessionCookie(token, secure)];
  if (mode === "admin") {
    setCookies.push(`barron47_dev_mode=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${secureFlag}`);
  } else {
    setCookies.push(`barron47_dev_mode=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`);
  }

  return {
    status: 200,
    body: { ok: true, mode },
    setCookies,
  };
}

export function handleAdminViewAs(
  headers: NormalizedAdminHeaders,
  body: { mode?: unknown },
): AuthHttpResult {
  const mode = typeof body.mode === "string" ? body.mode.trim().toLowerCase() : "";
  const secure = isHttpsRequest(headers);

  if (mode === "clear" || mode === "none") {
    return {
      status: 200,
      body: { ok: true, mode: "clear", authenticated: false, user: null },
      setCookies: [buildClearUserSessionCookie(secure)],
    };
  }

  if (mode !== "t1" && mode !== "t2") {
    return { status: 400, body: { error: 'Mode must be "t1", "t2", or "clear".' } };
  }

  const previewUser: Pick<UserRecord, "id" | "tier" | "username" | "email" | "role"> =
    mode === "t2"
      ? {
          id: "preview-t2",
          tier: "t2",
          username: "preview_t2",
          email: "preview-t2@barron47.local",
          role: "user",
        }
      : {
          id: "preview-t1",
          tier: "t1",
          username: "preview_t1",
          role: "user",
        };

  const token = createUserSessionToken(previewUser);
  if (!token) {
    return {
      status: 503,
      body: { error: "SESSION_SECRET (16+ chars) is not configured on the server." },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      mode,
      authenticated: true,
      user: {
        ...previewUser,
        email: previewUser.email || null,
        emailVerified: mode === "t2",
        isPreview: true,
      },
    },
    setCookies: [buildUserSessionCookie(token, secure)],
  };
}

export function handleGetPublicProfile(rawUsername: string): AuthHttpResult {
  const target = rawUsername.trim().toLowerCase();
  if (!target) return { status: 400, body: { error: "Invalid username." } };
  const user = loadUsers().find((u) => (u.username || "").toLowerCase() === target);
  if (!user) return { status: 404, body: { error: "User not found." } };

  const tetrisBoard = loadTetrisLeaderboard();
  const tetrisIdx = tetrisBoard.findIndex(
    (e) => e.userId === user.id || e.username.toLowerCase() === user.username.toLowerCase(),
  );
  const typesiteBoard = loadTypesiteLeaderboard();
  const typesiteIdx = typesiteBoard.findIndex(
    (e) => e.userId === user.id || e.username.toLowerCase() === user.username.toLowerCase(),
  );
  const highcardBoard = loadHighcardLeaderboard();
  const highcardIdx = highcardBoard.findIndex(
    (e) => e.userId === user.id || e.username.toLowerCase() === user.username.toLowerCase(),
  );
  const showTetris = user.visibleScores?.tetris !== false;
  const showTypesite = user.visibleScores?.typesite !== false;
  const showHighcard = user.visibleScores?.highcard !== false;

  return {
    status: 200,
    body: {
      profile: {
        username: user.username,
        avatarUrl: user.avatarUrl || null,
        color: user.color || null,
        flag: user.flag || null,
        bio: user.bio || null,
        lastSeenAt: user.lastSeenAt || null,
        customRole: getRoleBadgeById(user.customRoleId),
        createdAt: user.createdAt,
        visibleScores: {
          tetris: showTetris,
          typesite: showTypesite,
          highcard: showHighcard,
        },
        tetrisBest:
          showTetris && tetrisIdx >= 0
            ? {
                score: tetrisBoard[tetrisIdx].score,
                rank: tetrisIdx + 1,
                lines: tetrisBoard[tetrisIdx].lines,
                level: tetrisBoard[tetrisIdx].level,
              }
            : null,
        typesiteBest:
          showTypesite && typesiteIdx >= 0
            ? {
                wpm: typesiteBoard[typesiteIdx].wpm,
                accuracy: typesiteBoard[typesiteIdx].accuracy,
                rank: typesiteIdx + 1,
              }
            : null,
        highcardBest:
          showHighcard && highcardIdx >= 0
            ? {
                bestAnte: highcardBoard[highcardIdx].bestAnte,
                highestHand: highcardBoard[highcardIdx].highestHand,
                won: highcardBoard[highcardIdx].won,
                rank: highcardIdx + 1,
              }
            : null,
      },
    },
  };
}

export function handleAdminListUsers(): AuthHttpResult {
  return {
    status: 200,
    body: { users: loadUsers().map((u) => sanitizeUser(u, true)) },
  };
}

export function handleAdminCreateUser(body: {
  username?: unknown;
  email?: unknown;
  password?: unknown;
  role?: unknown;
  tier?: unknown;
}): AuthHttpResult {
  const rawEmail = typeof body.email === "string" ? body.email.trim() : "";
  const rawUsername =
    typeof body.username === "string" && body.username.trim()
      ? body.username.trim()
      : rawEmail.split("@")[0] || "";
  const password = typeof body.password === "string" ? body.password : "";
  const role: UserRole = body.role === "admin" ? "admin" : "user";
  const tier: AccountTier = body.tier === "t2" || rawEmail ? "t2" : "t1";

  if (!isValidUsername(rawUsername)) {
    return { status: 400, body: { error: "Enter a valid username (3–24 chars)." } };
  }
  if (tier === "t2" && !isValidEmail(rawEmail)) {
    return { status: 400, body: { error: "Enter a valid email address." } };
  }
  if (password.length < 8) {
    return { status: 400, body: { error: "Password must be at least 8 characters." } };
  }

  const username = normalizeUsername(rawUsername);
  const email = rawEmail ? normalizeEmail(rawEmail) : undefined;
  const users = loadUsers();
  if (users.some((u) => (u.username || "").toLowerCase() === username)) {
    return { status: 409, body: { error: "Username already exists." } };
  }
  if (email && users.some((u) => (u.email || "").toLowerCase() === email)) {
    return { status: 409, body: { error: "Email already exists." } };
  }

  const existingPhrases = new Set(
    users.map((u) => u.tvPassphrase).filter((p): p is string => Boolean(p)),
  );
  const user: UserRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    tier,
    username,
    ...(email ? { email, emailVerified: false } : {}),
    passwordHash: hashPassword(password),
    role,
    tvPassphrase: generateTvPassphrase(existingPhrases),
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  saveUsers(users);

  return {
    status: 201,
    body: {
      ok: true,
      user: sanitizeUser(user, true),
      users: users.map((u) => sanitizeUser(u, true)),
    },
  };
}

export function handleAdminRenameUser(
  id: string,
  body: { username?: unknown },
): AuthHttpResult {
  const rawUsername = typeof body.username === "string" ? body.username.trim() : "";
  if (!isValidUsername(rawUsername)) {
    return {
      status: 400,
      body: { error: "Username must be 3–24 characters (letters, numbers, ., _, -)." },
    };
  }
  const nextUsername = normalizeUsername(rawUsername);
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === id);
  if (idx < 0) {
    return { status: 404, body: { error: "User not found." } };
  }
  const oldUsername = users[idx].username;
  if (users.some((u, i) => i !== idx && (u.username || "").toLowerCase() === nextUsername)) {
    return { status: 409, body: { error: "That username is already taken." } };
  }

  users[idx] = { ...users[idx], username: nextUsername };
  saveUsers(users);

  // Propagate rename to Tetris leaderboard and site chat (best-effort)
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  try {
    const lbFile = path.join(dataDir, "tetris-leaderboard.json");
    const parsedLb = JSON.parse(readFileSync(lbFile, "utf8"));
    if (Array.isArray(parsedLb)) {
      let changed = false;
      const updatedLb = parsedLb.map((entry: { userId?: string; username?: string }) => {
        if (
          entry &&
          (entry.userId === id ||
            (oldUsername && (entry.username || "").toLowerCase() === oldUsername.toLowerCase()))
        ) {
          changed = true;
          return { ...entry, username: nextUsername };
        }
        return entry;
      });
      if (changed) {
        writeFileSync(lbFile, JSON.stringify(updatedLb, null, 2) + "\n", "utf8");
      }
    }
  } catch {
    // Leaderboard file may not exist yet
  }

  if (oldUsername) {
    try {
      const chatFile = path.join(dataDir, "chat.json");
      const parsedChat = JSON.parse(readFileSync(chatFile, "utf8"));
      if (Array.isArray(parsedChat)) {
        let changed = false;
        const updatedChat = parsedChat.map((msg: { user?: string }) => {
          if (msg && (msg.user || "").toLowerCase() === oldUsername.toLowerCase()) {
            changed = true;
            return { ...msg, user: nextUsername };
          }
          return msg;
        });
        if (changed) {
          writeFileSync(chatFile, JSON.stringify(updatedChat, null, 2) + "\n", "utf8");
        }
      }
    } catch {
      // Chat file may not exist yet
    }
  }

  return {
    status: 200,
    body: {
      ok: true,
      user: sanitizeUser(users[idx], true),
      users: users.map((u) => sanitizeUser(u, true)),
    },
  };
}

export function handleAdminDeleteUser(id: string): AuthHttpResult {
  const users = loadUsers();
  const next = users.filter((u) => u.id !== id);
  if (next.length === users.length) {
    return { status: 404, body: { error: "User not found." } };
  }
  saveUsers(next);
  return { status: 200, body: { ok: true, users: next.map((u) => sanitizeUser(u, true)) } };
}

export function handleAdminAssignUserRole(
  id: string,
  body: { customRoleId?: unknown },
): AuthHttpResult {
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === id);
  if (idx < 0) {
    return { status: 404, body: { error: "User not found." } };
  }
  const rawRoleId = body.customRoleId;
  let nextRoleId: string | null = null;
  if (typeof rawRoleId === "string" && rawRoleId.trim()) {
    const trimmed = rawRoleId.trim();
    const exists = loadRoles().some((r) => r.id === trimmed);
    if (!exists) {
      return { status: 400, body: { error: "Selected role does not exist." } };
    }
    nextRoleId = trimmed;
  }
  users[idx] = { ...users[idx], customRoleId: nextRoleId };
  saveUsers(users);
  return {
    status: 200,
    body: {
      ok: true,
      user: sanitizeUser(users[idx], true),
      users: users.map((u) => sanitizeUser(u, true)),
    },
  };
}

export function handleAdminListRoles(): AuthHttpResult {
  return { status: 200, body: { roles: loadRoles() } };
}

export function handleAdminCreateRole(body: Record<string, unknown>): AuthHttpResult {
  const res = createRole(body);
  if (!res.ok) return { status: 400, body: { error: res.error } };
  return { status: 201, body: { ok: true, role: res.role, roles: res.roles } };
}

export function handleAdminUpdateRole(
  id: string,
  body: Record<string, unknown>,
): AuthHttpResult {
  const res = updateRole(id, body);
  if (!res.ok) return { status: 400, body: { error: res.error } };
  return { status: 200, body: { ok: true, role: res.role, roles: res.roles } };
}

export function handleAdminDeleteRole(id: string): AuthHttpResult {
  const res = deleteRole(id);
  if (!res.ok) return { status: 404, body: { error: res.error } };
  // Clear deleted role from any users holding it
  const users = loadUsers();
  let changed = false;
  const nextUsers = users.map((u) => {
    if (u.customRoleId === id) {
      changed = true;
      return { ...u, customRoleId: null };
    }
    return u;
  });
  if (changed) saveUsers(nextUsers);
  return {
    status: 200,
    body: {
      ok: true,
      roles: res.roles,
      users: nextUsers.map((u) => sanitizeUser(u, true)),
    },
  };
}
