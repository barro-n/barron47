import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { listCanvasBackups, readCanvasBackup, writeDailyCanvasBackup } from "../app/lib/canvas-backup.ts";
import {
  addCanvasStroke,
  clearCanvasDoc,
  deleteCanvasStroke,
  getCanvasDelta,
} from "../app/lib/canvas-store.ts";

test("canvas store persists strokes, supports delta polling, undo ownership, and admin clear", () => {
  const prevDataDir = process.env.DATA_DIR;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "barron47-canvas-"));
  process.env.DATA_DIR = tmpDir;

  try {
    const empty = getCanvasDelta(0);
    assert.equal(empty.strokes.length, 0);

    const added = addCanvasStroke({
      brush: "neon",
      color: "#ff00aa",
      size: 12,
      points: [[10, 20], [50, 80]],
      author: "alice",
      userId: "u1",
    });
    assert.equal(added.ok, true);
    if (!added.ok) return;

    const added2 = addCanvasStroke({
      brush: "spray",
      color: "#00ffcc",
      size: 20,
      points: [[100, 100]],
      author: "bob",
      userId: "u2",
    });
    assert.equal(added2.ok, true);
    if (!added2.ok) return;

    // Delta fetch since first stroke returns only second stroke
    const delta = getCanvasDelta(added.stroke.seq);
    assert.equal(delta.strokes.length, 1);
    assert.equal(delta.strokes[0].id, added2.stroke.id);

    // Non-owner cannot delete another user's stroke
    const forbidden = deleteCanvasStroke(added.stroke.id, { userId: "u2", isAdmin: false });
    assert.equal(forbidden.ok, false);
    assert.equal(forbidden.status, 403);

    // Owner can undo their own stroke
    const undone = deleteCanvasStroke(added.stroke.id, { userId: "u1", isAdmin: false });
    assert.equal(undone.ok, true);
    assert.equal(getCanvasDelta(0).strokes.length, 1);

    // Clear resets strokes
    clearCanvasDoc();
    assert.equal(getCanvasDelta(0).strokes.length, 0);
  } finally {
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("daily canvas backup writes once per day, prunes old snapshots, and restores cleanly", () => {
  const backupDir = mkdtempSync(path.join(os.tmpdir(), "barron47-canvas-backup-"));
  const sampleDoc = { version: 1, nextSeq: 2, resetAt: null, strokes: [{ id: "s1", seq: 1 }] };

  const day1 = new Date("2026-12-28T12:00:00.000Z");
  const first = writeDailyCanvasBackup(backupDir, sampleDoc, { now: day1, retentionDays: 2 });
  assert.equal(first.written, true);
  assert.equal(first.filename, "canvas-backup-2026-12-28.json");

  const duplicate = writeDailyCanvasBackup(backupDir, sampleDoc, { now: day1, retentionDays: 2 });
  assert.equal(duplicate.written, false);

  writeDailyCanvasBackup(backupDir, sampleDoc, { now: new Date("2026-12-29T12:00:00.000Z"), retentionDays: 2 });
  writeDailyCanvasBackup(backupDir, sampleDoc, { now: new Date("2026-12-30T12:00:00.000Z"), retentionDays: 2 });

  const list = listCanvasBackups(backupDir);
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((b) => b.dateKey), ["2026-12-30", "2026-12-29"]);

  const restored = readCanvasBackup(backupDir, "canvas-backup-2026-12-30.json");
  assert.deepEqual(restored, sampleDoc);

  rmSync(backupDir, { recursive: true, force: true });
});
