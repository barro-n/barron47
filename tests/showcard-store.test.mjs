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
import { DEFAULT_SHOWCARD_ACCENT, showcardAccentStyle } from "../app/lib/showcard-theme.ts";
import { ids, isDevOnlyApp } from "../app/workspace/apps.ts";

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
        accentColor: "#C1FA42",
        ctaLabel: "Play",
      },
      {
        id: "hidden-slide",
        enabled: false,
        badge: "OFF",
        title: "Hidden",
        body: "Not shown publicly",
        accentColor: "red; color: black",
      },
    ]);

    assert.equal(saved.length, 2);
    assert.equal(saved[0].logoUrl, undefined);
    assert.equal(saved[0].appId, "iptv");
    assert.equal(saved[0].accentColor, "#c1fa42");
    assert.equal(saved[1].accentColor, undefined);

    const publicSlides = getPublicShowcardSlides();
    assert.equal(publicSlides.length, 1);
    assert.equal(publicSlides[0].logoHeight, 64);
    assert.equal(publicSlides[0].title, "HIGHCARD");
    assert.equal(publicSlides[0].accentColor, "#c1fa42");
    assert.equal(loadShowcardSlides()[0].accentColor, "#c1fa42");
    assert.equal(saveShowcardSlides([{ ...saved[0], accentColor: undefined }])[0].accentColor, undefined);

    const appSlides = saveShowcardSlides([
      ...ids.map(appId => ({ id: appId, appId, title: appId, enabled: true })),
      { id: "invalid", appId: "not-a-real-app", enabled: true },
    ]);
    assert.deepEqual(appSlides.slice(0, ids.length).map(s => s.appId), ids);
    assert.equal(appSlides.at(-1).appId, undefined);
    assert.deepEqual(getPublicShowcardSlides().filter(s => s.appId).map(s => s.appId), ids.filter(id => !isDevOnlyApp(id)));
    assert.deepEqual(getPublicShowcardSlides(true).filter(s => s.appId).map(s => s.appId), ids);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
  }
});

test("showcard accents preserve the maroon default and choose readable button text", () => {
  assert.equal(showcardAccentStyle(undefined)["--showcard-accent"], DEFAULT_SHOWCARD_ACCENT);
  assert.equal(showcardAccentStyle("invalid")["--showcard-accent"], DEFAULT_SHOWCARD_ACCENT);
  assert.equal(showcardAccentStyle(DEFAULT_SHOWCARD_ACCENT)["--showcard-accent-text"], "#ffffff");
  assert.equal(showcardAccentStyle("#c1fa42")["--showcard-accent-text"], "#000000");
  assert.equal(showcardAccentStyle("#ffffff")["--showcard-accent-text"], "#000000");
  assert.equal(showcardAccentStyle("#000000")["--showcard-accent-text"], "#ffffff");
});
