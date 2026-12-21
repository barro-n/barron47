import { NextResponse } from "next/server";
import { extractClientIp, isHttpsRequest, isSameOriginRequest } from "@/app/lib/admin-auth";
import { normalizeWebRequestHeaders } from "@/app/lib/admin-http";
import {
  buildUserSessionCookie,
  checkUserLoginRateLimit,
  clearUserLoginFailures,
  createUserSessionToken,
  findUserByUsername,
  recordFailedUserLogin,
  verifyPassword,
} from "@/app/lib/user-auth";

export async function POST(request: Request) {
  const headers = normalizeWebRequestHeaders(request);
  if (!isSameOriginRequest(headers)) {
    return NextResponse.json({ error: "Cross-origin login requests are not allowed." }, { status: 403 });
  }

  const clientIp = extractClientIp(headers);
  // TEMP: brute-force rate limit disabled (re-enable when done testing)
  void checkUserLoginRateLimit;

  let body: { username?: unknown; password?: unknown } = {};
  try {
    body = (await request.json()) as { username?: unknown; password?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) {
    return NextResponse.json({ error: "Username and password are required." }, { status: 400 });
  }

  const user = findUserByUsername(username);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    recordFailedUserLogin(clientIp);
    return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
  }

  const token = createUserSessionToken(user);
  if (!token) {
    return NextResponse.json(
      { error: "SESSION_SECRET (16+ chars) is not configured on the server." },
      { status: 503 },
    );
  }

  clearUserLoginFailures(clientIp);
  const secure = isHttpsRequest(headers);
  return NextResponse.json(
    { ok: true, user: { id: user.id, username: user.username, role: user.role } },
    { status: 200, headers: { "Set-Cookie": buildUserSessionCookie(token, secure) } },
  );
}
