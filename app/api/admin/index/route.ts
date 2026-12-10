import { NextResponse } from "next/server";

/**
 * Fallback route when Vite's local content middleware is not running.
 * In `vinext dev`, `/api/admin/index` persists to `data/content-index.json`.
 */
export async function GET() {
  return NextResponse.json({ items: [], storage: "client-fallback" });
}
