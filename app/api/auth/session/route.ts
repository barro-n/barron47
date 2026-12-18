import { NextResponse } from "next/server";
import { parseCookieValue } from "@/app/lib/admin-auth";
import { USER_SESSION_COOKIE, verifyUserSessionToken } from "@/app/lib/user-auth";

export async function GET(request: Request) {
  const token = parseCookieValue(request.headers.get("cookie"), USER_SESSION_COOKIE);
  const session = verifyUserSessionToken(token);
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({
    authenticated: true,
    user: { id: session.sub, username: session.username, role: session.role },
  });
}
