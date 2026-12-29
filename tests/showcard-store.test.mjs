import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  getPublicShowcardSlides,
  loadShowcardSlides,
  saveShowcardSlides,
} from "../app/lib/showcard-store.ts";

test("showcard store returns defaults, persists changes, sanitizes fields, and filters enabled slides", () => {
  const prevDataDir = process.env.DATA_DIR;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "barron47-showcard-"));
  process.env.DATA_DIR = tmpDir;

  try {
    const defaults = loadShowcardSlides();
    assert.equal(defaults.length, 3);
    assert.equal(defaults[0].id, "highcard");

    const saved = saveShowcardSlides([
      {
        id: "First Slide!",
        enabled: true,
        badge: "LIVE",
        title: "HIGHCARD",
        body: "Play now",
        logoUrl: "javascript:alert(1)", // rejected
        appId: "iptv",
        logoHeight: 64,
        ctaLabel: "Play",
      },
      {
        id: "hidden-slide",
        enabled: false,
        badge: "OFF",
        title: "Hidden",
        body: "Not shown publicly",
      },
    ]);

    assert.equal(saved.length, 2);
    assert.equal(saved[0].logoUrl, undefined);
    assert.equal(saved[0].appId, "iptv");

    const publicSlides = getPublicShowcardSlides();
    assert.equal(publicSlides.length, 1);
    assert.equal(publicSlides[0].logoHeight, 64);
    assert.equal(publicSlides[0].title, "HIGHCARD");
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
  }
});
