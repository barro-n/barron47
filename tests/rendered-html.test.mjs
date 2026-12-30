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

test("server-renders the barron47 portal home page with no initial windows", async () => {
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
  assert.match(html, /barron47\.com/);
  assert.match(html, /class="portal-root(?: minimal-desktop)?"/);
  assert.match(html, /class="portal-header"/);
  assert.match(html, /aria-label="Utility shortcuts"/);
  assert.match(html, /class="win-chat"/);
  assert.equal((html.match(/class="win-app/g) ?? []).length, 0);
  assert.match(html, /The Cartesian Intercept/);
  assert.match(html, /Shelf/);
  assert.doesNotMatch(html, />Wire<|portal-ticker|Recent site activity/);
  assert.match(html, /Tetris/);
  assert.match(html, /href="https:\/\/docs\.barron47\.com"/);
  assert.doesNotMatch(html, /Your data is safe\./);
  assert.doesNotMatch(html, /<iframe/);
  assert.doesNotMatch(html, /Sunmeadow/i);
  assert.doesNotMatch(html, /Your site is taking shape/);
  assert.doesNotMatch(html, /codex-preview/);
  assert.doesNotMatch(html, /react-loading-skeleton/);
  assert.doesNotMatch(html, /self-host command surface|bareen/i);
});

test("server-renders dedicated routes inside the new PortalWorkspace", async () => {
  const checks = [
    ["/intercept", /"initialApp\\":\\"reader\\"/],
    ["/shelf", /"initialApp\\":\\"shelf\\"/],
    ["/tetris", /"initialApp\\":\\"tetris\\"/],
    ["/canvas", /"initialApp\\":\\"canvas\\"/],
    ["/typesite", /"initialApp\\":\\"typesite\\"/],
  ];
  for (const [path, pattern] of checks) {
    const response = await render(path);
    assert.equal(response.status, 200, `Expected 200 for ${path}`);
    const html = await response.text();
    assert.match(html, /class="portal-root(?: minimal-desktop)?"/);
    assert.doesNotMatch(html, /class="pane focused/);
    assert.match(html, pattern);
  }
});

test("retired Wire routes return 404", async () => {
  for (const route of ["/wire", "/api/news", "/wire-map.svg"]) {
    const response = await render(route);
    assert.equal(response.status, 404, route);
  }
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
  assert.doesNotMatch(packageJson, /react-loading-skeleton|pdfjs-dist|epubjs|shelf:build/);

  await access(new URL("../public/favicon.ico", import.meta.url));
  await access(new URL("../public/favicon.svg", import.meta.url));
  await access(new URL("../public/og-image.png", import.meta.url));
  await access(new URL("../public/apple-touch-icon.png", import.meta.url));
  await access(new URL("../public/posters/surveillance-camera-man.svg", import.meta.url));

  for (const removed of [
    "../app/game",
    "../app/ShelfApp.tsx",
    "../app/workspace/Workspace.tsx",
    "../app/workspace/Entry.tsx",
    "../app/workspace/workspace.css",
    "../app/components/ChristmasVillage.tsx",
    "../public/shelf",
    "../public/game",
    "../public/library-icon.png",
    "../public/library-icon.webp",
    "../public/archive-icon.png",
    "../app/_sites-preview/SkeletonPreview.tsx",
  ]) {
    await assert.rejects(access(new URL(removed, import.meta.url)));
  }
});
