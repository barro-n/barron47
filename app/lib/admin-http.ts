import {
  ADMIN_SESSION_COOKIE,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  checkLoginRateLimit,
  clearLoginFailures,
  createAdminSessionToken,
  extractClientIp,
  isAdminAuthConfigured,
  isHttpsRequest,
  isProductionEnv,
  isSameOriginRequest,
  parseCookieValue,
  recordFailedLogin,
  verifyAdminPassword,
  verifyAdminSessionToken,
} from "./admin-auth.ts";
import { extractArticleFromHtml } from "./content-index.ts";
import { fetchSafePublicHtml } from "./url-safety.ts";

export type NormalizedAdminHeaders = {
  cookie?: string | null;
  origin?: string | null;
  host?: string | null;
  forwardedHost?: string | null;
  forwardedProto?: string | null;
  protocol?: string | null;
  cfConnectingIp?: string | null;
  xForwardedFor?: string | null;
  remoteAddress?: string | null;
};

export function normalizeWebRequestHeaders(request: Request): NormalizedAdminHeaders {
  let protocol: string | null = null;
  try {
    protocol = new URL(request.url).protocol;
  } catch {
    protocol = null;
  }
  return {
    cookie: request.headers.get("cookie"),
    origin: request.headers.get("origin"),
    host: request.headers.get("host"),
    forwardedHost: request.headers.get("x-forwarded-host"),
    forwardedProto: request.headers.get("x-forwarded-proto"),
    protocol,
    cfConnectingIp: request.headers.get("cf-connecting-ip"),
    xForwardedFor: request.headers.get("x-forwarded-for"),
  };
}

export function authorizeAdminMutation(
  headers: NormalizedAdminHeaders,
): { ok: true } | { ok: false; status: number; error: string } {
  if (!isSameOriginRequest(headers)) {
    return { ok: false, status: 403, error: "Cross-origin admin requests are not allowed." };
  }
  const token = parseCookieValue(headers.cookie, ADMIN_SESSION_COOKIE);
  if (!verifyAdminSessionToken(token)) {
    return { ok: false, status: 401, error: "Admin authentication required." };
  }
  return { ok: true };
}

function isLocalhostRequest(headers: NormalizedAdminHeaders): boolean {
  const rawHost = (headers.forwardedHost || headers.host)?.split(",")[0]?.trim().toLowerCase() ?? "";
  if (!rawHost) return false;
  const hostname = rawHost.startsWith("[")
    ? rawHost.slice(0, rawHost.indexOf("]") + 1)
    : rawHost.split(":")[0];
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

export function getAdminSessionStatus(headers: NormalizedAdminHeaders): {
  authenticated: boolean;
  configured: boolean;
  devBypassAllowed: boolean;
} {
  const token = parseCookieValue(headers.cookie, ADMIN_SESSION_COOKIE);
  const hasConfiguredCredentials = Boolean(
    process.env.ADMIN_PASSWORD_HASH?.trim() || process.env.ADMIN_PASSWORD?.trim(),
  );
  return {
    authenticated: verifyAdminSessionToken(token),
    configured: isAdminAuthConfigured(),
    devBypassAllowed: !isProductionEnv() && !hasConfiguredCredentials && isLocalhostRequest(headers),
  };
}

export function processAdminLogin(
  headers: NormalizedAdminHeaders,
  body: { passcode?: unknown },
): {
  status: number;
  body: Record<string, unknown>;
  setCookie?: string;
  retryAfterSec?: number;
} {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin login requests are not allowed." } };
  }

  const clientIp = extractClientIp(headers);
  const limit = checkLoginRateLimit(clientIp);
  if (!limit.allowed) {
    return {
      status: 429,
      retryAfterSec: limit.retryAfterSec,
      body: { error: `Too many login attempts. Try again in ${limit.retryAfterSec}s.` },
    };
  }

  const passcode = typeof body?.passcode === "string" ? body.passcode.trim() : "";
  if (!passcode) {
    return { status: 400, body: { error: "Passcode is required." } };
  }

  const verified = verifyAdminPassword(passcode);
  if (!verified.configured) {
    return {
      status: 503,
      body: {
        error:
          "Server admin auth is not configured. Set ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD) and ADMIN_SESSION_SECRET.",
      },
    };
  }

  if (!verified.ok) {
    recordFailedLogin(clientIp);
    return { status: 401, body: { error: "Invalid admin passcode." } };
  }

  const token = createAdminSessionToken();
  if (!token) {
    return {
      status: 503,
      body: { error: "ADMIN_SESSION_SECRET (16+ chars) is not configured on the server." },
    };
  }

  clearLoginFailures(clientIp);
  const secure = isHttpsRequest(headers);
  return {
    status: 200,
    body: { ok: true, authenticated: true },
    setCookie: buildSessionCookieHeader(token, secure),
  };
}

export function processAdminLogout(headers: NormalizedAdminHeaders): {
  status: number;
  body: Record<string, unknown>;
  setCookie?: string;
} {
  if (!isSameOriginRequest(headers)) {
    return { status: 403, body: { error: "Cross-origin logout requests are not allowed." } };
  }
  const secure = isHttpsRequest(headers);
  return {
    status: 200,
    body: { ok: true, authenticated: false },
    setCookie: buildClearSessionCookieHeader(secure),
  };
}

export async function processAdminExtract(
  headers: NormalizedAdminHeaders,
  body: { url?: unknown },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const auth = authorizeAdminMutation(headers);
  if (!auth.ok) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const rawUrl = typeof body?.url === "string" ? body.url.trim() : "";
  if (!rawUrl) {
    return { status: 400, body: { error: "URL is required." } };
  }

  try {
    const { html, finalUrl } = await fetchSafePublicHtml(rawUrl);
    const article = extractArticleFromHtml(html, finalUrl);
    return { status: 200, body: { article } };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Extraction failed.";
    const isClientError =
      /valid http|supported|credentials|hostname|private|reserved|local|internal|redirects|5 MB/i.test(
        message,
      );
    return { status: isClientError ? 400 : 502, body: { error: message } };
  }
}
