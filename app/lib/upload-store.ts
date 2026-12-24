import { randomUUID } from "node:crypto";
import { appendFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

type Upload = {
  destination: string;
  partial: string;
  total: number;
  offset: number;
  busy: boolean;
  timer?: ReturnType<typeof setTimeout>;
};
const uploads = new Map<string, Upload>();

export class UploadRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function saveUploadChunk(
  id: string, destination: string, total: number, offset: number, body: Buffer,
) {
  let upload = uploads.get(id);
  if (!upload) {
    if (offset !== 0) throw new UploadRequestError(410, "Upload expired. Retry to start again.");
    upload = { destination, partial: path.join(path.dirname(destination), `.upload-${randomUUID()}.part`), total, offset: 0, busy: false };
    uploads.set(id, upload);
  }
  if (upload.destination !== destination || upload.total !== total || offset > upload.offset) {
    throw new UploadRequestError(409, "Upload details changed. Select the file again.");
  }
  if (upload.busy) throw new UploadRequestError(425, "A chunk is still being saved. Retry in a moment.");
  clearTimeout(upload.timer);
  upload.busy = true;
  try {
    if (offset === upload.offset && upload.offset < total) {
      if (offset === 0) {
        await mkdir(path.dirname(destination), { recursive: true });
        await writeFile(upload.partial, body, { flag: "wx" });
      } else {
        await appendFile(upload.partial, body);
      }
      const next = offset + body.length;
      if (next === total) await rename(upload.partial, destination);
      upload.offset = next;
    }
    return upload.offset;
  } catch (error) {
    uploads.delete(id);
    // A failed exclusive create could belong to a previous process.
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      await rm(upload.partial, { force: true }).catch(() => {});
    }
    throw error;
  } finally {
    upload.busy = false;
    if (uploads.has(id)) {
      upload.timer = setTimeout(() => {
        uploads.delete(id);
        if (upload.offset < total) void rm(upload.partial, { force: true }).catch(() => {});
      }, 60 * 60 * 1000);
      upload.timer.unref();
    }
  }
}
