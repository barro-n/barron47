import assert from "node:assert/strict";
import test from "node:test";
import { buildWorkspacePath, parseWorkspaceLink } from "../app/workspace/workspace-link.ts";

test("workspace URL restores window positions, focus order, minimized panes and independent selections", () => {
  const workspace = {
    panes: [
      { id: "news", position: "right", hidden: true },
      { id: "reader", position: "left" },
      { id: "shelf", position: { x: 28, y: 42, width: 540, height: 490 }, restore: "right" },
    ],
    selections: {
      news: { app: "news", channel: "cbs", cat: "world" },
      reader: { app: "reader", item: "article & notes" },
      shelf: { app: "shelf", movie: "heat", play: true, t: 136 },
    },
  };
  const url = new URL(buildWorkspacePath(workspace), "https://barron47.com");
  assert.deepEqual(parseWorkspaceLink(url.search), workspace);
});

test("legacy single-window links stay supported and malformed layouts are safely ignored", () => {
  assert.equal(parseWorkspaceLink("?movie=heat"), undefined);
  assert.equal(buildWorkspacePath({
    panes: [{ id: "reader", position: "full" }],
    selections: { reader: { app: "reader", item: "test" } },
  }), "/intercept?item=test");
  assert.deepEqual(parseWorkspaceLink("?windows=bad,reader,reader,shelf&reader-window=-1,0,400,400&shelf-window=right&minimized=shelf").panes, [
    { id: "reader", position: "full" },
    { id: "shelf", position: "right", hidden: true },
  ]);
});
