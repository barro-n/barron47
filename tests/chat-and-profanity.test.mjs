import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { censorProfanity } from "../app/lib/profanity.ts";
import { writeNonOverlappingChatBackup } from "../app/lib/chat-backup.ts";

test("censorProfanity masks swear words and preserves harmless substrings", () => {
  assert.equal(censorProfanity("what the fuck"), "what the ****");
  assert.equal(censorProfanity("SHIT happens"), "**** happens");
  assert.equal(censorProfanity("class asset assess document"), "class asset assess document");
  assert.equal(censorProfanity(""), "");
});

test("writeNonOverlappingChatBackup deduplicates messages across manual and auto backups", () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "barron47-chat-bak-"));
  try {
    const msg1 = { id: "m1", user: "alice", text: "hi", createdAt: "2026-12-22T01:00:00.000Z" };
    const msg2 = { id: "m2", user: "bob", text: "yo", createdAt: "2026-12-22T01:01:00.000Z" };
    const msg3 = { id: "m3", user: "carol", text: "hey", createdAt: "2026-12-22T01:02:00.000Z" };

    // First manual backup saves m1 + m2
    const r1 = writeNonOverlappingChatBackup(tmpDir, [msg1, msg2], "chat-backup-");
    assert.ok(r1.filename);
    assert.equal(r1.backedUpCount, 2);
    assert.equal(r1.skippedDuplicates, 0);

    // Second manual backup with same messages creates NO file and skips both
    const r2 = writeNonOverlappingChatBackup(tmpDir, [msg1, msg2], "chat-backup-");
    assert.equal(r2.filename, null);
    assert.equal(r2.backedUpCount, 0);
    assert.equal(r2.skippedDuplicates, 2);

    // Third backup with m2 (duplicate) + m3 (new) saves ONLY m3 in a distinct file
    const r3 = writeNonOverlappingChatBackup(tmpDir, [msg2, msg3], "chat-backup-auto-");
    assert.ok(r3.filename);
    assert.notEqual(r3.filename, r1.filename);
    assert.equal(r3.backedUpCount, 1);
    assert.equal(r3.skippedDuplicates, 1);

    const files = readdirSync(tmpDir).sort();
    assert.equal(files.length, 2);
    const secondSaved = JSON.parse(readFileSync(path.join(tmpDir, r3.filename), "utf8"));
    assert.deepEqual(secondSaved, [msg3]);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
