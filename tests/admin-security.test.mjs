import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ADMIN_SESSION_COOKIE,
  checkLoginRateLimit,
  clearLoginFailures,
  createAdminSessionToken,
  hashAdminPassword,
  isSameOriginRequest,
  recordFailedLogin,
  verifyAdminPassword,
  verifyAdminSessionToken,
} from "../app/lib/admin-auth.ts";
import { assertSafePublicUrl, isPrivateOrReservedIp } from "../app/lib/url-safety.ts";
import {
  authorizeAdminMutation,
  getAdminSessionStatus,
  processAdminLogin,
  processAdminLogout,
} from "../app/lib/admin-http.ts";
import {
  createUserSessionToken,
  saveUsers,
  USER_SESSION_COOKIE,
} from "../app/lib/user-auth.ts";
import { createBlankArticle, recomputeArticleMetrics } from "../app/lib/content-index.ts";

test("scrypt password hashing and verification work and fail closed in production without config", () => {
  const prevHash = process.env.ADMIN_PASSWORD_HASH;
  const prevPlain = process.env.ADMIN_PASSWORD;
  const prevSecret = process.env.ADMIN_SESSION_SECRET;
  const prevEnv = process.env.NODE_ENV;

  try {
    process.env.ADMIN_PASSWORD_HASH = hashAdminPassword("correct-horse-battery");
    delete process.env.ADMIN_PASSWORD;
    assert.deepEqual(verifyAdminPassword("correct-horse-battery"), { ok: true, configured: true });
    assert.deepEqual(verifyAdminPassword("wrong-pass"), { ok: false, configured: true });

    // Production without credentials must fail closed rather than falling back to dev passcode.
    delete process.env.ADMIN_PASSWORD_HASH;
    process.env.NODE_ENV = "production";
    assert.deepEqual(verifyAdminPassword("barron47"), { ok: false, configured: false });
  } finally {
    if (prevHash !== undefined) process.env.ADMIN_PASSWORD_HASH = prevHash;
    else delete process.env.ADMIN_PASSWORD_HASH;
    if (prevPlain !== undefined) process.env.ADMIN_PASSWORD = prevPlain;
    else delete process.env.ADMIN_PASSWORD;
    if (prevSecret !== undefined) process.env.ADMIN_SESSION_SECRET = prevSecret;
    else delete process.env.ADMIN_SESSION_SECRET;
    if (prevEnv !== undefined) process.env.NODE_ENV = prevEnv;
    else delete process.env.NODE_ENV;
  }
});

test("HMAC session tokens verify valid tokens, reject tampering, and expire cleanly", () => {
  const prevSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_SESSION_SECRET = "0123456789abcdef0123456789abcdef";

  try {
    const now = 1_700_000_000_000;
    const token = createAdminSessionToken(now);
    assert.ok(token);
    assert.equal(verifyAdminSessionToken(token, now + 1000), true);
    assert.equal(verifyAdminSessionToken(`${token}x`, now + 1000), false);
    assert.equal(verifyAdminSessionToken(token, now + 13 * 60 * 60 * 1000), false);
  } finally {
    if (prevSecret !== undefined) process.env.ADMIN_SESSION_SECRET = prevSecret;
    else delete process.env.ADMIN_SESSION_SECRET;
  }
});

test("login rate limit throttles after 5 failures and clears on reset", () => {
  const ip = "203.0.113.77";
  clearLoginFailures(ip);
  const base = 1_700_000_000_000;

  for (let i = 0; i < 5; i++) {
    assert.equal(checkLoginRateLimit(ip, base + i * 1000).allowed, true);
    recordFailedLogin(ip, base + i * 1000);
  }

  const blocked = checkLoginRateLimit(ip, base + 6000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec > 0);

  clearLoginFailures(ip);
  assert.equal(checkLoginRateLimit(ip, base + 7000).allowed, true);
});

test("same-origin check blocks cross-origin browser requests", () => {
  assert.equal(
    isSameOriginRequest({ origin: "https://barron47.com", host: "barron47.com" }),
    true,
  );
  assert.equal(
    isSameOriginRequest({
      origin: "https://evil.example",
      host: "127.0.0.1:3000",
      forwardedHost: "barron47.com",
    }),
    false,
  );
  assert.equal(isSameOriginRequest({ host: "barron47.com" }), true);
});

test("isPrivateOrReservedIp and assertSafePublicUrl block internal/SSRF targets", async () => {
  for (const blocked of [
    "127.0.0.1",
    "10.0.0.1",
    "172.16.5.4",
    "192.168.1.50",
    "169.254.169.254",
    "100.64.10.2",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
    "fe80::1",
  ]) {
    assert.equal(isPrivateOrReservedIp(blocked), true, `expected ${blocked} to be blocked`);
  }

  for (const pub of ["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"]) {
    assert.equal(isPrivateOrReservedIp(pub), false, `expected ${pub} to be allowed`);
  }

  await assert.rejects(() => assertSafePublicUrl("http://localhost:3000/admin"));
  await assert.rejects(() => assertSafePublicUrl("http://127.0.0.1/secret"));
  await assert.rejects(() => assertSafePublicUrl("http://169.254.169.254/latest/meta-data/"));
  await assert.rejects(() => assertSafePublicUrl("https://user:pass@1.1.1.1/"));
  await assert.rejects(() => assertSafePublicUrl("ftp://1.1.1.1/file"));

  const okUrl = await assertSafePublicUrl("https://1.1.1.1/article");
  assert.equal(okUrl.hostname, "1.1.1.1");
});

test("admin mutations require a live admin role and legacy passcode login is retired", () => {
  const prevSecret = process.env.SESSION_SECRET;
  const prevAdminSecret = process.env.ADMIN_SESSION_SECRET;
  const prevDataDir = process.env.DATA_DIR;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "barron47-admin-auth-"));

  try {
    process.env.SESSION_SECRET = "abcdef0123456789abcdef0123456789";
    process.env.ADMIN_SESSION_SECRET = "abcdef0123456789abcdef0123456789";
    process.env.DATA_DIR = tmpDir;

    const baseHeaders = {
      host: "barron47.com",
      origin: "https://barron47.com",
      forwardedProto: "https",
    };

    // Unauthenticated mutation is rejected
    assert.equal(authorizeAdminMutation(baseHeaders).ok, false);

    // Legacy passcode login endpoint is retired (410 Gone)
    const legacyLogin = processAdminLogin(baseHeaders, { passcode: "anything" });
    assert.equal(legacyLogin.status, 410);

    // Even a valid legacy barron47_admin_session cookie is no longer accepted
    const legacyToken = createAdminSessionToken();
    assert.ok(legacyToken);
    const legacyHeaders = { ...baseHeaders, cookie: `${ADMIN_SESSION_COOKIE}=${legacyToken}` };
    assert.equal(authorizeAdminMutation(legacyHeaders).ok, false);
    assert.equal(getAdminSessionStatus(legacyHeaders).authenticated, false);

    // Real admin user stored in users.json is authorized
    const adminUser = {
      id: "u-admin-1",
      tier: "t1",
      username: "boss",
      passwordHash: "scrypt$aa$bb",
      role: "admin",
      createdAt: new Date().toISOString(),
    };
    saveUsers([adminUser]);
    const userToken = createUserSessionToken(adminUser);
    assert.ok(userToken);
    const authedHeaders = { ...baseHeaders, cookie: `${USER_SESSION_COOKIE}=${userToken}` };

    const status = getAdminSessionStatus(authedHeaders);
    assert.equal(status.authenticated, true);
    assert.equal(status.isAdminRole, true);
    assert.equal(authorizeAdminMutation(authedHeaders).ok, true);

    // Cross-origin request is blocked
    const crossResult = authorizeAdminMutation({ ...authedHeaders, origin: "https://attacker.example" });
    assert.equal(crossResult.ok, false);
    if (!crossResult.ok) assert.equal(crossResult.status, 403);

    // Demoting the user in users.json immediately revokes admin access for the existing token
    saveUsers([{ ...adminUser, role: "user" }]);
    assert.equal(authorizeAdminMutation(authedHeaders).ok, false);
    assert.equal(getAdminSessionStatus(authedHeaders).isAdminRole, false);

    // Deleting the user also immediately revokes access
    saveUsers([]);
    assert.equal(authorizeAdminMutation(authedHeaders).ok, false);

    // Legacy logout still clears any stale barron47_admin_session cookie
    const logout = processAdminLogout(authedHeaders);
    assert.equal(logout.status, 200);
    assert.ok(logout.setCookie?.includes("Max-Age=0"));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    if (prevDataDir !== undefined) process.env.DATA_DIR = prevDataDir;
    else delete process.env.DATA_DIR;
    if (prevSecret !== undefined) process.env.SESSION_SECRET = prevSecret;
    else delete process.env.SESSION_SECRET;
    if (prevAdminSecret !== undefined) process.env.ADMIN_SESSION_SECRET = prevAdminSecret;
    else delete process.env.ADMIN_SESSION_SECRET;
  }
});

test("devBypassAllowed is strictly disabled on non-localhost hosts and when credentials are configured", () => {
  const prevHash = process.env.ADMIN_PASSWORD_HASH;
  const prevPlain = process.env.ADMIN_PASSWORD;
  const prevEnv = process.env.NODE_ENV;

  try {
    delete process.env.ADMIN_PASSWORD_HASH;
    delete process.env.ADMIN_PASSWORD;
    process.env.NODE_ENV = "development";

    assert.equal(getAdminSessionStatus({ host: "localhost:3000" }).devBypassAllowed, true);
    assert.equal(getAdminSessionStatus({ host: "127.0.0.1:3001" }).devBypassAllowed, true);
    assert.equal(getAdminSessionStatus({ host: "barron47.com" }).devBypassAllowed, false);
    assert.equal(
      getAdminSessionStatus({ host: "127.0.0.1:3000", forwardedHost: "barron47.com" })
        .devBypassAllowed,
      false,
    );

    process.env.ADMIN_PASSWORD_HASH = hashAdminPassword("real-password");
    assert.equal(getAdminSessionStatus({ host: "localhost:3000" }).devBypassAllowed, false);
  } finally {
    if (prevHash !== undefined) process.env.ADMIN_PASSWORD_HASH = prevHash;
    else delete process.env.ADMIN_PASSWORD_HASH;
    if (prevPlain !== undefined) process.env.ADMIN_PASSWORD = prevPlain;
    else delete process.env.ADMIN_PASSWORD;
    if (prevEnv !== undefined) process.env.NODE_ENV = prevEnv;
    else delete process.env.NODE_ENV;
  }
});

test("recomputeArticleMetrics trims empty blocks, updates wordCount, and deduplicates images", () => {
  const blank = createBlankArticle();
  assert.equal(blank.title, "Untitled Article");
  assert.equal(blank.blocks.length, 1);

  const edited = recomputeArticleMetrics({
    ...blank,
    title: "  Edited Dispatch  ",
    leadImage: "/api/admin/uploads/hero.png",
    blocks: [
      { type: "heading", level: 2, text: "Section One" },
      { type: "paragraph", text: "   " },
      { type: "paragraph", text: "First body paragraph with six words." },
      { type: "image", src: "", alt: "ignored" },
      { type: "image", src: "/api/admin/uploads/hero.png", alt: "Lead dup" },
      { type: "image", src: "/api/admin/uploads/chart.webp", alt: "Chart" },
      { type: "quote", text: "Short quote" },
    ],
  });

  assert.equal(edited.title, "Edited Dispatch");
  assert.equal(edited.blocks.length, 5);
  assert.equal(edited.wordCount, 10);
  assert.equal(edited.readingMinutes, 1);
  assert.equal(edited.excerpt, "First body paragraph with six words.");
  assert.deepEqual(edited.images, [
    { src: "/api/admin/uploads/hero.png", alt: "  Edited Dispatch  " },
    { src: "/api/admin/uploads/chart.webp", alt: "Chart" },
  ]);
});
