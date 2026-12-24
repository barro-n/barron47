import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { UPLOAD_CHUNK_BYTES } from "../app/lib/upload-chunks.ts";
import { saveUploadChunk } from "../app/lib/upload-store.ts";

test("movie uploads exceed 25 MB, replay chunks safely, and publish only when complete", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "b47-upload-"));
  const destination = path.join(dir, "movie.mp4");
  const id = randomUUID();
  const total = 13 * UPLOAD_CHUNK_BYTES + 3;
  try {
    await writeFile(destination, "old movie");
    const first = Buffer.alloc(UPLOAD_CHUNK_BYTES, 1);
    assert.equal(await saveUploadChunk(id, destination, total, 0, first), first.length);
    assert.equal(await saveUploadChunk(id, destination, total, 0, first), first.length);
    assert.equal(await readFile(destination, "utf8"), "old movie");
    await assert.rejects(
      saveUploadChunk(id, destination, total, 2 * UPLOAD_CHUNK_BYTES, first),
      { status: 409 },
    );
    const middle = Buffer.alloc(UPLOAD_CHUNK_BYTES, 2);
    for (let offset = first.length; offset < total - 3; offset += middle.length) {
      assert.equal(await saveUploadChunk(id, destination, total, offset, middle), offset + middle.length);
    }
    const last = Buffer.from("end");
    assert.equal(await saveUploadChunk(id, destination, total, total - 3, last), total);
    assert.equal(await saveUploadChunk(id, destination, total, total - 3, last), total);
    assert.equal((await stat(destination)).size, total);
    const written = await readFile(destination);
    assert.equal(written[0], 1);
    assert.equal(written[first.length], 2);
    assert.equal(written.subarray(-3).toString(), "end");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
