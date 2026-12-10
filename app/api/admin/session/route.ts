import { NextResponse } from "next/server";
import { getAdminSessionStatus, normalizeWebRequestHeaders } from "@/app/lib/admin-http";

export async function GET(request: Request) {
  const status = getAdminSessionStatus(normalizeWebRequestHeaders(request));
  return NextResponse.json(status, {
    headers: { "cache-control": "no-store" },
  });
}
