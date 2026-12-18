import { NextResponse } from "next/server";
import { isHttpsRequest, isSameOriginRequest } from "@/app/lib/admin-auth";
import { normalizeWebRequestHeaders } from "@/app/lib/admin-http";
import { buildClearUserSessionCookie } from "@/app/lib/user-auth";

export async function POST(request: Request) {
  const headers = normalizeWebRequestHeaders(request);
  if (!isSameOriginRequest(headers)) {
    return NextResponse.json({ error: "Cross-origin logout requests are not allowed." }, { status: 403 });
  }
  const secure = isHttpsRequest(headers);
  return NextResponse.json(
    { ok: true, authenticated: false },
    { status: 200, headers: { "Set-Cookie": buildClearUserSessionCookie(secure) } },
  );
}
