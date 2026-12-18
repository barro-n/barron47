import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDeepLinkSearch,
  buildDeepLinkUrl,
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

  assert.deepEqual(parseDeepLink("?app=shelf&movie=surveillance-camera-man&t=2m15s"), {
    app: "shelf",
    movie: "surveillance-camera-man",
    play: true,
    t: 135,
  });

  assert.deepEqual(parseDeepLink("?movie=heat&play=0"), {
    app: "shelf",
    movie: "heat",
    play: false,
  });

  assert.deepEqual(parseDeepLink("?item=hello-world"), {
    app: "reader",
    item: "hello-world",
  });

  assert.deepEqual(parseDeepLink("?app=tci&article=barron47-architecture"), {
    app: "reader",
    item: "barron47-architecture",
  });

  assert.deepEqual(parseDeepLink("?app=news&channel=bloomberg&cat=markets"), {
    app: "news",
    channel: "bloomberg",
    cat: "markets",
  });
});

test("buildDeepLinkSearch and buildDeepLinkUrl serialize minimal shareable URLs", () => {
  assert.equal(buildDeepLinkSearch({ app: null }), "");
  assert.equal(buildDeepLinkSearch({ app: "tetris" }), "?app=tetris");
  assert.equal(
    buildDeepLinkSearch({
      app: "shelf",
      movie: "surveillance-camera-man",
      play: true,
      t: 420.9,
    }),
    "?app=shelf&movie=surveillance-camera-man&play=1&t=420",
  );
  assert.equal(
    buildDeepLinkSearch({
      app: "shelf",
      movie: "surveillance-camera-man",
      play: false,
      t: 120,
    }),
    "?app=shelf&movie=surveillance-camera-man",
  );
  assert.equal(
    buildDeepLinkSearch({
      app: "news",
      channel: "bloomberg",
      cat: "all",
    }),
    "?app=news&channel=bloomberg",
  );
  assert.equal(
    buildDeepLinkUrl("https://barron47.com/", "/", {
      app: "reader",
      item: "hello-world",
    }),
    "https://barron47.com/?app=reader&item=hello-world",
  );
});

test("playback links preserve an explicit zero-second seek", () => {
  assert.equal(buildDeepLinkSearch({app:"shelf",movie:"heat",play:true,t:0}), "?app=shelf&movie=heat&play=1&t=0");
});
