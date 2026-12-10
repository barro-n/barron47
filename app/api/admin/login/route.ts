import { NextResponse } from "next/server";
import { normalizeWebRequestHeaders, processAdminLogin } from "@/app/lib/admin-http";

export async function POST(request: Request) {
  let body: { passcode?: unknown } = {};
  try {
    body = (await request.json()) as { passcode?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const result = processAdminLogin(normalizeWebRequestHeaders(request), body);
  const response = NextResponse.json(result.body, { status: result.status });
  if (result.setCookie) {
    response.headers.set("set-cookie", result.setCookie);
  }
  if (result.retryAfterSec) {
    response.headers.set("retry-after", String(result.retryAfterSec));
  }
  return response;
}
