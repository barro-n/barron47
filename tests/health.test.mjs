import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { storageHealth } from "../app/lib/health.ts";
test("storage health counts files without following symlinks and reports missing directories", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "b47-health-"));
  try {
    await mkdir(path.join(dir, "nested"));
    await writeFile(path.join(dir, "nested", "sample"), "hello");
    await symlink(dir, path.join(dir, "loop"));
    const result = await storageHealth(dir);
    assert.equal(result.files, 1);
    assert.equal(result.bytes, 5);
    assert.equal(result.partial, false);
    assert.ok(result.totalBytes > 0);
    assert.equal((await storageHealth(path.join(dir, "missing"))).partial, true);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
