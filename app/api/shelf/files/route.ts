import { NextResponse } from "next/server";

/**
 * Fallback route for environments where Vite's localMediaServer middleware is not active.
 * In `vinext dev`, `/api/shelf/files` is served directly by the local media middleware in `vite.config.ts`.
 */
export async function GET() {
  return NextResponse.json({
    files: [
      {
        filename: "surveillancecameraman.mp4",
        sizeBytes: 271_772_387,
        mime: "video/mp4",
      },
    ],
  });
}
