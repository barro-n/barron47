import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import test from "node:test";
import {
  formatFileSize,
  formatRuntime,
  formatTimestamp,
  mediaStreamUrl,
  progressPercent,
  SHELF_CATALOG,
} from "../app/shelf/catalog.ts";

test("Shelf catalog includes Surveillance Camera Man and valid portrait posters", async () => {
  const featured = SHELF_CATALOG.find((m) => m.id === "surveillance-camera-man");
  assert.ok(featured);
  assert.equal(featured.filename, "surveillancecameraman.mp4");
  assert.equal(featured.featured, true);

  for (const movie of SHELF_CATALOG) {
    await access(new URL(`../public${movie.poster}`, import.meta.url));
  }
});

test("Shelf formatters compute runtime, file sizes, timestamps, and progress", () => {
  assert.equal(formatRuntime(3056), "51m");
  assert.equal(formatRuntime(7200), "2h");
  assert.equal(formatRuntime(10200), "2h 50m");
  assert.equal(formatFileSize(271_772_387), "259 MB");
  assert.equal(formatFileSize(4_820_000_000), "4.49 GB");
  assert.equal(formatTimestamp(65), "1:05");
  assert.equal(formatTimestamp(3661), "1:01:01");
  assert.equal(
    mediaStreamUrl("surveillancecameraman.mp4"),
    "/api/shelf/media/surveillancecameraman.mp4",
  );
  assert.equal(
    mediaStreamUrl("surveillancecameraman.mp4", true),
    "/api/shelf/media/surveillancecameraman.mp4?download=1",
  );
  assert.equal(progressPercent({ currentTime: 1500, duration: 3000, updatedAt: 1 }), 50);
  assert.equal(progressPercent(undefined), 0);
});
