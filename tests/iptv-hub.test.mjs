import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildXtreamApiUrl,
  buildXtreamStreamUrl,
  parseM3uPlaylist,
  rewriteM3u8ManifestWithMapper,
} from "../app/lib/iptv.ts";
import {
  classifyAndScoreChannel,
  clearIptvConfig,
  getPublicIptvConfigStatus,
  isJunkChannelName,
  saveIptvConfig,
  toPublicChannel,
} from "../app/lib/iptv-hub.ts";
import {
  createTvAccessToken,
  generateTvPassphrase,
  isValidTvPassphraseFormat,
  verifyTvAccessToken,
  verifyTvPassphrase,
} from "../app/lib/tv-access.ts";
import { ensureUserTvPassphrases } from "../app/lib/user-auth.ts";

test("parseM3uPlaylist parses groups, logos, and stream URLs", () => {
  const sample = [
    "#EXTM3U",
    '#EXTINF:-1 tvg-logo="https://img.example/a.png" group-title="Sports",Channel One',
    "https://stream.example/live/1.m3u8",
    "#EXTINF:-1,Channel Two",
    "http://stream.example/live/2.m3u8",
  ].join("\n");

  const channels = parseM3uPlaylist(sample);
  assert.equal(channels.length, 2);
  assert.equal(channels[0].name, "Channel One");
  assert.equal(channels[0].group, "Sports");
  assert.equal(channels[0].logo, "https://img.example/a.png");
  assert.equal(channels[1].name, "Channel Two");
  assert.equal(channels[1].group, "General");
});

test("rewriteM3u8ManifestWithMapper hides upstream URLs behind opaque tokens", () => {
  const raw = [
    "#EXTM3U",
    '#EXT-X-KEY:METHOD=AES-128,URI="secret.key"',
    "seg-1.ts",
    "https://secret-provider.example:8080/live/user/pass/seg-2.ts",
  ].join("\n");

  let n = 0;
  const rewritten = rewriteM3u8ManifestWithMapper(
    raw,
    "https://secret-provider.example:8080/live/user/pass/index.m3u8",
    () => `/api/iptv/hub/seg?t=tok${++n}`,
  );

  assert.equal(rewritten.includes("secret-provider.example"), false);
  assert.equal(rewritten.includes("user/pass"), false);
  assert.equal(rewritten.includes("/api/iptv/hub/seg?t=tok1"), true);
  assert.equal(rewritten.includes("/api/iptv/hub/seg?t=tok2"), true);
  assert.equal(rewritten.includes("/api/iptv/hub/seg?t=tok3"), true);
});

test("IPTV backend config masks credentials and strips private fields from public channels", () => {
  const prevDir = process.env.DATA_DIR;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "barron47-iptv-test-"));
  process.env.DATA_DIR = tmpDir;

  try {
    const saved = saveIptvConfig({
      mode: "xtream",
      server: "provider.example:8080",
      username: "secretuser",
      password: "supersecretpassword",
    });

    assert.equal(saved.configured, true);
    assert.equal(saved.source, "disk");
    assert.equal(saved.mode, "xtream");
    assert.equal(saved.serverHost, "provider.example:8080");
    assert.equal(saved.usernameMasked, "se******");
    assert.equal(JSON.stringify(saved).includes("supersecretpassword"), false);
    assert.equal(JSON.stringify(saved).includes("secretuser"), false);

    assert.equal(getPublicIptvConfigStatus().configured, true);

    const apiUrl = buildXtreamApiUrl("provider.example:8080", "secretuser", "pw", "get_live_streams");
    assert.equal(apiUrl.startsWith("http://provider.example:8080/player_api.php?"), true);
    const streamUrl = buildXtreamStreamUrl("provider.example:8080", "u", "p", 42, "live", "m3u8");
    assert.equal(streamUrl, "http://provider.example:8080/live/u/p/42.m3u8");

    const pub = toPublicChannel({
      id: "live-42",
      streamId: 42,
      name: "News HD",
      group: "News",
      url: "http://provider.example:8080/live/u/p/42.m3u8",
      kind: "live",
    });
    assert.equal("url" in pub, false);
    assert.equal("streamId" in pub, false);
    assert.equal("logo" in pub, false);

    clearIptvConfig();
    assert.equal(getPublicIptvConfigStatus().configured, false);
  } finally {
    if (prevDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("channel ranking prioritizes US sports/broadcast and filters junk dividers", () => {
  assert.equal(isJunkChannelName("### SPORTS ###"), true);
  assert.equal(isJunkChannelName("======"), true);
  assert.equal(isJunkChannelName("ESPN HD"), false);

  const nfl = classifyAndScoreChannel({ name: "US: NFL RedZone HD", group: "Sports", kind: "live" });
  const abc = classifyAndScoreChannel({ name: "ABC East HD", group: "US Broadcast", kind: "live" });
  const other = classifyAndScoreChannel({ name: "Random Local 99", group: "Misc", kind: "live" });
  assert.equal(nfl.section, "Sports");
  assert.equal(abc.section, "Broadcast");
  assert.equal(nfl.score > abc.score, true);
  assert.equal(abc.score > other.score, true);
});

test("6-word hyphenated TV passphrase generation, backfill, and cookie verification work", () => {
  const phrase = generateTvPassphrase();
  assert.equal(isValidTvPassphraseFormat(phrase), true);
  assert.equal(phrase.split("-").length, 6);
  assert.equal(verifyTvPassphrase(phrase.toUpperCase().replaceAll("-", " "), phrase), true);
  assert.equal(verifyTvPassphrase("wrong-wrong-wrong-wrong-wrong-wrong", phrase), false);

  const backfilled = ensureUserTvPassphrases(
    [
      {
        id: "u1",
        tier: "t2",
        username: "alice",
        passwordHash: "x",
        role: "user",
        createdAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "u2",
        tier: "t1",
        username: "bob",
        passwordHash: "x",
        role: "user",
        createdAt: "2026-01-01T00:00:00Z",
        tvPassphrase: phrase,
      },
    ],
    false,
  );
  assert.equal(isValidTvPassphraseFormat(backfilled[0].tvPassphrase || ""), true);
  assert.equal(backfilled[1].tvPassphrase, phrase);
  assert.notEqual(backfilled[0].tvPassphrase, backfilled[1].tvPassphrase);

  const secret = "test-secret-with-plenty-of-length";
  const token = createTvAccessToken("u1", secret);
  assert.equal(verifyTvAccessToken(token, "u1", secret), true);
  assert.equal(verifyTvAccessToken(token, "u2", secret), false);
});
