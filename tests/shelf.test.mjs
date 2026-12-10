import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import test from "node:test";
import {
  formatFileSize,
  formatRuntime,
  formatTimestamp,
  mediaStreamUrl,
  mergeShelfCatalog,
  progressPercent,
  SHELF_CATALOG,
  shelfCatalogToContentItems,
} from "../app/shelf/catalog.ts";
import { mergeReaderItems, STARTER_READER_ITEMS } from "../app/lib/content-index.ts";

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

test("shelfCatalogToContentItems and mergeShelfCatalog handle overrides and hidden tombstones", () => {
  const converted = shelfCatalogToContentItems(SHELF_CATALOG);
  assert.equal(converted.length, SHELF_CATALOG.length);
  const scm = converted.find((item) => item.id === "surveillance-camera-man");
  assert.ok(scm);
  assert.equal(scm.targetApp, "shelf");
  assert.equal(scm.kind, "movie");
  assert.equal(scm.resolution, "480p");

  const secondMovie = SHELF_CATALOG[1];
  const merged = mergeShelfCatalog(
    SHELF_CATALOG,
    [
      {
        ...scm,
        title: "SCM (Edited)",
        director: "Barron",
        resolution: "1080p",
      },
      {
        ...converted.find((item) => item.id === secondMovie.id),
        hidden: true,
      },
      {
        id: "custom-movie-1",
        title: "Custom Upload",
        kind: "movie",
        targetApp: "shelf",
        createdAt: "2026-12-10T00:00:00.000Z",
        tags: ["custom"],
        summary: "Uploaded from admin.",
        filename: "custom.mp4",
        resolution: "720p",
      },
      {
        id: "local-raw.mp4",
        title: "Raw Mp4",
        kind: "movie",
        targetApp: "shelf",
        createdAt: "2026-12-10T00:00:00.000Z",
        tags: [],
        summary: "Hidden raw file.",
        filename: "raw.mp4",
        hidden: true,
      },
    ],
    {
      "raw.mp4": { filename: "raw.mp4", sizeBytes: 1234 },
      "discovered.mkv": { filename: "discovered.mkv", sizeBytes: 5678 },
    },
  );

  const editedScm = merged.find((movie) => movie.id === "surveillance-camera-man");
  assert.ok(editedScm);
  assert.equal(editedScm.title, "SCM (Edited)");
  assert.equal(editedScm.director, "Barron");
  assert.equal(editedScm.resolution, "1080p");

  assert.equal(merged.some((movie) => movie.id === secondMovie.id), false);
  assert.equal(merged.some((movie) => movie.id === "custom-movie-1"), true);
  assert.equal(merged.some((movie) => movie.filename === "raw.mp4"), false);
  assert.equal(merged.some((movie) => movie.filename === "discovered.mkv"), true);
});

test("mergeReaderItems merges precedence and hides tombstoned starter items", () => {
  const starter = STARTER_READER_ITEMS[0];
  const second = STARTER_READER_ITEMS[1];
  const merged = mergeReaderItems(
    [
      { ...starter, title: "Updated Starter" },
      { ...second, hidden: true },
      {
        id: "custom-reader-1",
        title: "Custom Note",
        kind: "article",
        targetApp: "reader",
        createdAt: "2026-12-10T00:00:00.000Z",
        tags: ["note"],
        summary: "Summary",
      },
    ],
    [
      { ...starter, title: "Stale Local Title" },
    ],
  );

  const updated = merged.find((item) => item.id === starter.id);
  assert.ok(updated);
  assert.equal(updated.title, "Updated Starter");
  assert.equal(merged.some((item) => item.id === second.id), false);
  assert.equal(merged.some((item) => item.id === "custom-reader-1"), true);
});
