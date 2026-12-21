import { NextResponse } from "next/server";
import { normalizeWebRequestHeaders } from "@/app/lib/admin-http";
import { handleUserLogin } from "@/app/lib/user-auth-http";

export async function POST(request: Request) {
  const headers = normalizeWebRequestHeaders(request);
  let body: { email?: unknown; username?: unknown; password?: unknown } = {};
  try {
    body = (await request.json()) as { email?: unknown; username?: unknown; password?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const result = handleUserLogin(headers, body);
  const resHeaders = new Headers();
  if (result.setCookies) {
    for (const c of result.setCookies) resHeaders.append("Set-Cookie", c);
  }
  if (result.retryAfterSec) resHeaders.set("Retry-After", String(result.retryAfterSec));
  return NextResponse.json(result.body, { status: result.status, headers: resHeaders });
}
