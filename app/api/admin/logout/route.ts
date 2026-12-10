import { NextResponse } from "next/server";
import { normalizeWebRequestHeaders, processAdminLogout } from "@/app/lib/admin-http";

export async function POST(request: Request) {
  const result = processAdminLogout(normalizeWebRequestHeaders(request));
  const response = NextResponse.json(result.body, { status: result.status });
  if (result.setCookie) {
    response.headers.set("set-cookie", result.setCookie);
  }
  return response;
}
