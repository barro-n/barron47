import { NextResponse } from "next/server";
import { normalizeWebRequestHeaders, processAdminExtract } from "@/app/lib/admin-http";

export async function POST(request: Request) {
  let body: { url?: unknown } = {};
  try {
    body = (await request.json()) as { url?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const result = await processAdminExtract(normalizeWebRequestHeaders(request), body);
  return NextResponse.json(result.body, { status: result.status });
}
