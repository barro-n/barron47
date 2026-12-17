import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the barron47 desktop shell", async () => {
  const [response, pageSource] = await Promise.all([
    render(),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
  ]);
  const snowOnly = /const BLIZZARD_ONLY_MODE = true\b/.test(pageSource);

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>barron47<\/title>/i);
  assert.doesNotMatch(html, /<meta[^>]+name="description"/i);
  assert.match(html, /<meta[^>]+property="og:image"[^>]+og-image\.png/i);
  assert.match(html, /<meta[^>]+name="twitter:card"[^>]+content="summary_large_image"/i);
  assert.match(html, /<link[^>]+rel="icon"[^>]+favicon\.ico/i);
  assert.match(html, /<link[^>]+rel="apple-touch-icon"[^>]+apple-touch-icon\.png/i);
  assert.match(html, /barron47/);
  assert.doesNotMatch(html, /id="launcher-(?:archive|library|game|projects|console|systems)"/);
  assert.doesNotMatch(html, /Sunmeadow/i);
  if (snowOnly) {
    assert.match(html, /class="os-shell snow-only"/);
    assert.match(html, /class="desktop-snow-canvas"/);
    assert.match(html, /class="ascii-wallpaper"/);
    assert.doesNotMatch(html, /class="taskbar"/);
    assert.doesNotMatch(html, /class="festive-lights"/);
    assert.doesNotMatch(html, /class="desktop-cat"/);
    assert.doesNotMatch(html, /id="launcher-/);
  } else {
    assert.match(html, /Shelf/);
    assert.match(html, /id="launcher-shelf"/);
    assert.match(html, /The Cartesian Intercept/);
    assert.match(html, /id="launcher-reader"/);
    assert.match(html, /Tetris/);
    assert.match(html, /id="launcher-tetris"/);
    assert.match(html, /News/);
    assert.match(html, /id="launcher-news"/);
    assert.match(html, /Christmas/);
    assert.match(html, /id="launcher-xmas"/);
    assert.doesNotMatch(html, /id="window-xmas"/);
    assert.match(html, /class="taskbar"/);
  }
  assert.doesNotMatch(html, /Your site is taking shape/);
  assert.doesNotMatch(html, /codex-preview/);
  assert.doesNotMatch(html, /react-loading-skeleton/);
  assert.doesNotMatch(html, /self-host command surface|bareen/i);
});

test("removes starter preview and legacy game artifacts", async () => {
  const [page, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(page, /SkeletonPreview|_sites-preview|codex-preview|Sunmeadow/);
  assert.doesNotMatch(page, /bareen-mark|self-host command surface|Homebase/);
  assert.doesNotMatch(layout, /Starter Project|codex-preview|_sites-preview|bareen/i);
  assert.doesNotMatch(packageJson, /react-loading-skeleton|three|pdfjs-dist|epubjs|shelf:build/);

  await access(new URL("../public/retro-desktop-reference.png", import.meta.url));
  await access(new URL("../public/favicon.ico", import.meta.url));
  await access(new URL("../public/favicon.svg", import.meta.url));
  await access(new URL("../public/og-image.png", import.meta.url));
  await access(new URL("../public/apple-touch-icon.png", import.meta.url));
  await access(new URL("../public/posters/surveillance-camera-man.svg", import.meta.url));

  for (const removed of [
    "../app/game",
    "../app/ShelfApp.tsx",
    "../public/shelf",
    "../public/game",
    "../public/models",
    "../public/library-icon.png",
    "../public/library-icon.webp",
    "../public/archive-icon.png",
    "../app/_sites-preview/SkeletonPreview.tsx",
  ]) {
    await assert.rejects(access(new URL(removed, import.meta.url)));
  }
});
