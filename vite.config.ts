import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import vinext from "vinext";
import { defineConfig, type Plugin } from "vite";
import { sites } from "./build/sites-vite-plugin";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

function readHostingConfig(): { d1?: string | null; r2?: string | null } {
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), ".openai", "hosting.json"), "utf8");
    const parsed = JSON.parse(raw) as { d1?: string | null; r2?: string | null };
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const { d1 = null, r2 = null } = readHostingConfig();

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

const VIDEO_MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
};

const UPLOAD_MIME: Record<string, string> = {
  ...VIDEO_MIME,
  ".pdf": "application/pdf",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".epub": "application/epub+zip",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
};

function sanitizeFilename(raw: string): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._ -]/g, "_").trim();
  return base || `upload-${Date.now()}.bin`;
}

function indexFilePath(): string {
  return path.join(process.cwd(), "data", "content-index.json");
}

function readServerIndex(): unknown[] {
  try {
    const raw = fs.readFileSync(indexFilePath(), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeServerIndex(items: unknown[]): void {
  const target = indexFilePath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(items, null, 2), "utf8");
}

function readRequestBody(req: IncomingMessage, maxBytes = 10 * 1024 * 1024): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function resolveFileInDirs(
  filename: string,
  dirs: string[],
  mimeMap: Record<string, string>,
): { fullPath: string; size: number; mime: string } | null {
  const safeName = path.basename(filename);
  if (!safeName || safeName !== filename) return null;
  const ext = path.extname(safeName).toLowerCase();
  const mime = mimeMap[ext] ?? "application/octet-stream";

  for (const dir of dirs) {
    const candidate = path.join(dir, safeName);
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) {
        return { fullPath: candidate, size: stat.size, mime };
      }
    } catch {
      // Check next directory
    }
  }
  return null;
}

function streamFileResponse(
  req: IncomingMessage,
  res: ServerResponse,
  resolved: { fullPath: string; size: number; mime: string },
  download: boolean,
) {
  const { fullPath, size, mime } = resolved;
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", mime);
  res.setHeader("Cache-Control", "public, max-age=3600");
  if (download) {
    res.setHeader("Content-Disposition", `attachment; filename="${path.basename(fullPath)}"`);
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.statusCode = 416;
      res.setHeader("Content-Range", `bytes */${size}`);
      res.end();
      return;
    }

    let start = match[1] ? Number.parseInt(match[1], 10) : 0;
    let end = match[2] ? Number.parseInt(match[2], 10) : size - 1;

    if (!match[1] && match[2]) {
      const suffix = Number.parseInt(match[2], 10);
      start = Math.max(0, size - suffix);
      end = size - 1;
    }

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= size ||
      end < start
    ) {
      res.statusCode = 416;
      res.setHeader("Content-Range", `bytes */${size}`);
      res.end();
      return;
    }

    end = Math.min(end, size - 1);
    const chunkSize = end - start + 1;

    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    res.setHeader("Content-Length", String(chunkSize));

    if (req.method === "HEAD") {
      res.end();
      return;
    }

    const stream = fs.createReadStream(fullPath, { start, end });
    stream.on("error", () => {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
    stream.pipe(res);
    return;
  }

  res.statusCode = 200;
  res.setHeader("Content-Length", String(size));
  if (req.method === "HEAD") {
    res.end();
    return;
  }

  const stream = fs.createReadStream(fullPath);
  stream.on("error", () => {
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
  stream.pipe(res);
}

function listLocalMediaFiles(): Array<{ filename: string; sizeBytes: number; mime: string }> {
  const rootDir = process.cwd();
  const dirs = [path.join(rootDir, "media"), rootDir];
  const seen = new Set<string>();
  const results: Array<{ filename: string; sizeBytes: number; mime: string }> = [];

  for (const dir of dirs) {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (seen.has(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      const mime = VIDEO_MIME[ext];
      if (!mime) continue;
      try {
        const stat = fs.statSync(path.join(dir, entry.name));
        seen.add(entry.name);
        results.push({ filename: entry.name, sizeBytes: stat.size, mime });
      } catch {
        // Skip unreadable file
      }
    }
  }
  return results;
}

function handleLocalContentRequest(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) {
  if (!req.url) return next();
  const url = new URL(req.url, "http://localhost");
  const rootDir = process.cwd();

  // 1. Shelf video file list
  if (url.pathname === "/api/shelf/files") {
    const files = listLocalMediaFiles();
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ files }));
    return;
  }

  // 2. Shelf video Range streaming
  if (url.pathname.startsWith("/api/shelf/media/")) {
    const rawName = decodeURIComponent(url.pathname.slice("/api/shelf/media/".length));
    const resolved = resolveFileInDirs(rawName, [path.join(rootDir, "media"), rootDir], VIDEO_MIME);
    if (!resolved) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Media file not found on server." }));
      return;
    }
    streamFileResponse(req, res, resolved, url.searchParams.get("download") === "1");
    return;
  }

  // 3. Admin uploaded documents / PDFs / general assets
  if (url.pathname.startsWith("/api/admin/uploads/")) {
    const rawName = decodeURIComponent(url.pathname.slice("/api/admin/uploads/".length));
    const resolved = resolveFileInDirs(
      rawName,
      [path.join(rootDir, "uploads"), path.join(rootDir, "media"), rootDir],
      UPLOAD_MIME,
    );
    if (!resolved) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Uploaded file not found on server." }));
      return;
    }
    streamFileResponse(req, res, resolved, url.searchParams.get("download") === "1");
    return;
  }

  // 4. Admin binary file upload (streams directly to disk — supports large MP4s and PDFs)
  if (url.pathname === "/api/admin/upload" && req.method === "POST") {
    const rawHeaderName = String(req.headers["x-file-name"] ?? "");
    const decodedName = rawHeaderName ? decodeURIComponent(rawHeaderName) : `file-${Date.now()}.bin`;
    const filename = sanitizeFilename(decodedName);
    const ext = path.extname(filename).toLowerCase();
    const isVideo = Boolean(VIDEO_MIME[ext]);
    const destDir = path.join(rootDir, isVideo ? "media" : "uploads");
    fs.mkdirSync(destDir, { recursive: true });
    const destPath = path.join(destDir, filename);

    const writeStream = fs.createWriteStream(destPath);
    let sizeBytes = 0;

    req.on("data", (chunk: Buffer) => {
      sizeBytes += chunk.length;
    });

    req.pipe(writeStream);

    writeStream.on("finish", () => {
      const mime = UPLOAD_MIME[ext] ?? "application/octet-stream";
      const fileUrl = isVideo
        ? `/api/shelf/media/${encodeURIComponent(filename)}`
        : `/api/admin/uploads/${encodeURIComponent(filename)}`;
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ filename, sizeBytes, mime, fileUrl, isVideo }));
    });

    writeStream.on("error", () => {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Failed to write uploaded file." }));
    });
    return;
  }

  // 5. Admin shared content index (GET / POST / DELETE)
  if (url.pathname === "/api/admin/index") {
    if (req.method === "GET") {
      const items = readServerIndex();
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ items, storage: "disk" }));
      return;
    }

    if (req.method === "POST") {
      void readRequestBody(req)
        .then((buf) => {
          const item = JSON.parse(buf.toString("utf8")) as { id?: string };
          if (!item || typeof item.id !== "string") {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: "Invalid content item." }));
            return;
          }
          const existing = readServerIndex() as Array<{ id?: string }>;
          const next = [item, ...existing.filter((entry) => entry?.id !== item.id)];
          writeServerIndex(next);
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ item, items: next }));
        })
        .catch(() => {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: "Invalid JSON body." }));
        });
      return;
    }
  }

  if (url.pathname.startsWith("/api/admin/index/") && req.method === "DELETE") {
    const id = decodeURIComponent(url.pathname.slice("/api/admin/index/".length));
    const existing = readServerIndex() as Array<{ id?: string }>;
    const next = existing.filter((entry) => entry?.id !== id);
    writeServerIndex(next);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ deleted: id, items: next }));
    return;
  }

  return next();
}

function localContentServer(): Plugin {
  return {
    name: "barron47-local-content-server",
    configureServer(server) {
      server.middlewares.use(handleLocalContentRequest);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleLocalContentRequest);
    },
  };
}

const localBindingConfig = {
  main: "./worker/index.ts",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async () => {
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    preview: { allowedHosts: ["barron47.com", ".barron47.com"] },
    plugins: [
      localContentServer(),
      vinext(),
      sites(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: localBindingConfig,
      }),
    ],
  };
});
