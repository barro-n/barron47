import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, {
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

test("server-renders the barron47 workspace with no initial panes", async () => {
  const response = await render("/");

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
  assert.match(html, /class="workspace swiss-shell loading-layout"/);
  assert.match(html, /class="desk-clock"/);
  assert.match(html, /aria-label="App launcher"/);
  assert.doesNotMatch(html, /aria-label="Arrange windows"|class="counter"|Scratchpad/);
  assert.equal((html.match(/class="titlebar"/g) ?? []).length, 0);
  assert.doesNotMatch(html, /<iframe/);
  assert.match(html, /href="\/intercept"/);
  assert.match(html, /href="\/shelf"/);
  assert.match(html, /href="\/wire"/);
  assert.match(html, /href="\/tetris"/);
  assert.doesNotMatch(html, /UNCLASSIFIED/i);
  assert.doesNotMatch(html, /EDITION:/i);
  assert.doesNotMatch(html, /SYSTEM ARCHIVE/i);
  assert.doesNotMatch(html, /class="shelf-app"/);
  assert.doesNotMatch(html, /class="tci-paper"/);
  assert.doesNotMatch(html, /class="news-deck"/);
  assert.doesNotMatch(html, /id="tetris-root"/);
  assert.doesNotMatch(html, /class="taskbar"/);
  assert.doesNotMatch(html, /id="launcher-/);
  assert.doesNotMatch(html, /Sunmeadow/i);
  assert.doesNotMatch(html, /Your site is taking shape/);
  assert.doesNotMatch(html, /codex-preview/);
  assert.doesNotMatch(html, /react-loading-skeleton/);
  assert.doesNotMatch(html, /self-host command surface|bareen/i);
});

test("server-renders dedicated routes for intercept, shelf, wire, and tetris", async () => {
  const checks = [
    ["/intercept", /class="tci-paper"/],
    ["/shelf", /class="shelf-app"/],
    ["/wire", /class="news-deck"/],
    ["/tetris", /id="tetris-root"/],
    ["/?movie=heat", /class="shelf-app"/],
    ["/?app=tci", /class="tci-paper"/],
    ["/?app=nws", /class="news-deck"/],
  ];
  for (const [path, pattern] of checks) {
    const response = await render(path);
    assert.equal(response.status, 200, `Expected 200 for ${path}`);
    const html = await response.text();
    assert.match(html, path === "/tetris" ? /class="pane focused"/ : /class="pane focused maximized"/);
    assert.equal((html.match(/class="titlebar"/g) ?? []).length, 1);
    assert.match(html, pattern);
  }
});

test("restores multiple open windows from a shared workspace link", async () => {
  const response = await render("/?windows=reader,shelf&reader-window=left&shelf-window=right&item=example&movie=heat");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.equal((html.match(/class="titlebar"/g) ?? []).length, 2);
  assert.match(html, /class="tci-paper"/);
  assert.match(html, /class="shelf-app"/);
  assert.match(html, /aria-label="Copy workspace link"/);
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
