import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDeepLinkSearch,
  buildDeepLinkUrl,
  canonicalDeepLinkPath,
  parseDeepLink,
  parseTimestampParam,
} from "../app/deep-link.ts";

test("parseTimestampParam parses integer seconds, mm:ss, hh:mm:ss, and h/m/s units", () => {
  assert.equal(parseTimestampParam("420"), 420);
  assert.equal(parseTimestampParam("90.8"), 90);
  assert.equal(parseTimestampParam("7:15"), 435);
  assert.equal(parseTimestampParam("1:02:03"), 3723);
  assert.equal(parseTimestampParam("2m30s"), 150);
  assert.equal(parseTimestampParam("1h5s"), 3605);
  assert.equal(parseTimestampParam("-5"), undefined);
  assert.equal(parseTimestampParam("invalid"), undefined);
  assert.equal(parseTimestampParam(null), undefined);
});

test("parseDeepLink resolves app aliases, implicit targets, playback flags, and snow mode", () => {
  assert.deepEqual(parseDeepLink(""), { app: null });

  assert.deepEqual(parseDeepLink("?item=hello-world"), {
    app: "reader",
    item: "hello-world",
  });

  assert.deepEqual(parseDeepLink("?app=tci&article=barron47-architecture"), {
    app: "reader",
    item: "barron47-architecture",
  });

  assert.deepEqual(parseDeepLink("?app=news&channel=bloomberg&cat=markets"), { app: null });
  assert.deepEqual(parseDeepLink("?app=nws"), { app: null });
  assert.deepEqual(parseDeepLink("?ch=bloomberg&category=markets"), { app: null });
});

test("buildDeepLinkSearch and buildDeepLinkUrl serialize minimal shareable URLs", () => {
  assert.equal(buildDeepLinkSearch({ app: null }), "");
  assert.equal(buildDeepLinkSearch({ app: "tetris" }), "?app=tetris");
  assert.equal(
    buildDeepLinkUrl("https://barron47.com/", "/", {
      app: "reader",
      item: "hello-world",
    }),
    "https://barron47.com/?app=reader&item=hello-world",
  );
});

test("Multivision and legacy Raptor aliases resolve to the same app", () => {
  assert.deepEqual(parseDeepLink("?app=multivision"), { app: "multivision" });
  assert.deepEqual(parseDeepLink("?app=raptor"), { app: "multivision" });
});

test("Multivision serializes its public name while preserving legacy route compatibility", () => {
  assert.equal(buildDeepLinkSearch({ app: "multivision" }), "?app=multivision");
  assert.equal(buildDeepLinkUrl("https://barron47.com", "/", { app: "multivision" }), "https://barron47.com/?app=multivision");
  assert.equal(buildDeepLinkUrl("https://barron47.com", "/raptor", { app: "multivision" }), "https://barron47.com/multivision");
  assert.equal(canonicalDeepLinkPath("/raptor/"), "/multivision");
  assert.equal(canonicalDeepLinkPath("/intercept"), "/intercept");
});
