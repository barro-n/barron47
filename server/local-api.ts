import { UPLOAD_CHUNK_BYTES } from "../app/lib/upload-chunks";
import { saveUploadChunk, UploadRequestError } from "../app/lib/upload-store";
import { getHealth, recordHttpError } from "../app/lib/health";
import { getUserHighcardProgress, saveUserHighcardProgress } from "../app/lib/highcard-store";
import {
  attachHighcardLeaderboardProfiles,
  clearHighcardLeaderboard,
  deleteHighcardScore,
  loadHighcardLeaderboard,
  submitHighcardScore,
} from "../app/lib/highcard-leaderboard";
import { getPublicShowcardSlides, loadShowcardSlides, saveShowcardSlides } from "../app/lib/showcard-store";
import {
  evaluateGuess,
  getDailyWordlePuzzle,
  isValidWordleDate,
  NORMALIZED_WORDLE_ANSWERS,
} from "../app/lib/wordle";
import { validateBeeGuess } from "../app/lib/spelling-bee";
import { getServerDailySpellingBeePuzzle } from "../app/lib/spelling-bee-server";
import {
  checkCrosswordCells,
  getDailyCrosswordPuzzle,
  isValidCrosswordDate,
  toPublicCrosswordPuzzle,
  type CrosswordDirection,
  type CrosswordVariant,
} from "../app/lib/crossword";
import { isDictionaryWord } from "../app/lib/word-dictionary";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { normalizeContentItem, type ContentItem } from "../app/lib/content-index";
import { isSameOriginRequest, extractClientIp } from "../app/lib/admin-auth";
import { sendDirectMessageEmail, sendFeatureRequestEmail } from "../app/lib/email";
import {
  getAuthSession,
  handleAdminCreateUser,
  handleAdminDeleteUser,
  handleAdminListUsers,
  handleAdminRenameUser,
  handleAdminViewAs,
  handleLocalDevViewAs,
  handleGetPublicProfile,
  handleSendVerificationEmail,
  handleUpdateProfile,
  handleUpgradeToT2,
  handleUserLogin,
  handleUserLogout,
  handleUserRegister,
  handleVerifyEmailToken,
} from "../app/lib/user-auth-http";
import { loadUsers } from "../app/lib/user-auth";
import { censorProfanity } from "../app/lib/profanity";
import {
  clearIptvConfig,
  clearPinnedChannel,
  getActiveHubState,
  getAdminQuickPicks,
  getChannelEpg,
  getHubManifest,
  getHubSegment,
  getPinnedChannel,
  getPublicCatalog,
  getPublicIptvConfigStatus,
  leaveHub,
  saveIptvConfig,
  setPinnedChannel,
  tunePinnedHub,
} from "../app/lib/iptv-hub";
import {
  findUserById,
  inferUserTier,
} from "../app/lib/user-auth";
import { writeNonOverlappingChatBackup } from "../app/lib/chat-backup";
import {
  checkBarronGptAvailable,
  generateBarronReplyAsync,
  loadBarronGptConfig,
  saveBarronGptConfig,
} from "../app/lib/barrongpt";
import {
  getThreadMessages,
  listUserConversations,
  searchPublicUsers,
  sendDirectMessage,
} from "../app/lib/messages-store";
import {
  addCanvasStroke,
  clearCanvasDoc,
  deleteCanvasStroke,
  getCanvasDelta,
} from "../app/lib/canvas-store";
import {
  attachTypesiteProfiles,
  clearTypesiteLeaderboard,
  deleteTypesiteScore,
  loadTypesiteLeaderboard,
  submitTypesiteScore,
  TYPESITE_LEADERBOARD_LIMIT,
} from "../app/lib/typesite-leaderboard";
import { deleteDoc, getDocBySlug, loadDocs, saveDoc } from "../app/lib/docs-store";
import {
  attachLeaderboardProfiles,
  clearTetrisLeaderboard,
  deleteTetrisScore,
  loadTetrisLeaderboard,
  submitTetrisScore,
  TETRIS_LEADERBOARD_LIMIT,
} from "../app/lib/tetris-leaderboard";
import {
  authorizeAdminMutation,
  authorizeAdminRole,
  getAdminSessionStatus,
  isLocalDevBypassAllowed,
  processAdminExtract,
  processAdminLogin,
  processAdminLogout,
  type NormalizedAdminHeaders,
} from "../app/lib/admin-http";


const VIDEO_MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
};

const UPLOAD_MIME: Record<string, string> = {
  ...VIDEO_MIME,
  ".vtt": "text/vtt; charset=utf-8",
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
  ".gif": "image/gif",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
};

function resolveStorageDirs() {
  const rootDir = process.cwd();
  const mediaDir = process.env.MEDIA_DIR
    ? path.resolve(process.env.MEDIA_DIR)
    : path.join(rootDir, "media");
  const uploadsDir = process.env.UPLOADS_DIR
    ? path.resolve(process.env.UPLOADS_DIR)
    : path.join(rootDir, "uploads");
  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(rootDir, "data");
  return { rootDir, mediaDir, uploadsDir, dataDir };
}

function mediaSearchDirs(): string[] {
  const { rootDir, mediaDir } = resolveStorageDirs();
  return Array.from(new Set([mediaDir, path.join(rootDir, "media"), rootDir]));
}

function uploadsSearchDirs(): string[] {
  const { rootDir, mediaDir, uploadsDir } = resolveStorageDirs();
  return Array.from(
    new Set([uploadsDir, path.join(rootDir, "uploads"), mediaDir, path.join(rootDir, "media"), rootDir]),
  );
}

function normalizeNodeHeaders(req: IncomingMessage): NormalizedAdminHeaders {
  const header = (name: string): string | null => {
    const val = req.headers[name];
    if (Array.isArray(val)) return val[0] ?? null;
    return typeof val === "string" ? val : null;
  };
  const encrypted = Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
  return {
    cookie: header("cookie"),
    origin: header("origin"),
    host: header("host"),
    forwardedHost: header("x-forwarded-host"),
    forwardedProto: header("x-forwarded-proto"),
    protocol: encrypted ? "https:" : "http:",
    cfConnectingIp: header("cf-connecting-ip"),
    xForwardedFor: header("x-forwarded-for"),
    remoteAddress: req.socket?.remoteAddress ?? null,
  };
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.end(JSON.stringify(body));
}

function sanitizeFilename(raw: string): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._ -]/g, "_").trim();
  return base || `upload-${Date.now()}.bin`;
}

function indexFilePath(): string {
  return path.join(resolveStorageDirs().dataDir, "content-index.json");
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
    req.on("close", () => {
      if (!req.complete) reject(new Error("Request interrupted."));
    });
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
      const realDir = fs.realpathSync(dir);
      const realCandidate = fs.realpathSync(candidate);
      if (!realCandidate.startsWith(realDir + path.sep)) continue;
      const stat = fs.statSync(realCandidate);
      if (stat.isFile()) {
        return { fullPath: realCandidate, size: stat.size, mime };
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
  res.setHeader("X-Content-Type-Options", "nosniff");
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
  const dirs = mediaSearchDirs();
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

const featureRequestHistory = new Map<string, number[]>();

function checkFeatureRequestRateLimit(ip: string): boolean {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const recent = (featureRequestHistory.get(ip) ?? []).filter((ts) => now - ts < windowMs);
  if (recent.length >= 5) {
    featureRequestHistory.set(ip, recent);
    return false;
  }
  recent.push(now);
  featureRequestHistory.set(ip, recent);
  return true;
}

export function handleLocalContentRequest(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) {
  if (!req.url) return next();
  const url = new URL(req.url, "http://localhost");
  const reqHeaders = normalizeNodeHeaders(req);

  res.once("finish", () => recordHttpError(req.method || "GET", res.statusCode));
  if (url.pathname === "/api/admin/health" && req.method === "GET") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) { sendJson(res, auth.status, { error: auth.error }); return; }
    void getHealth(resolveStorageDirs())
      .then((snapshot) => sendJson(res, 200, snapshot, { "Cache-Control": "no-store" }))
      .catch(() => sendJson(res, 500, { error: "Health checks failed." }, { "Cache-Control": "no-store" }));
    return;
  }

  // 0. Admin authentication & URL extraction endpoints
  if (url.pathname === "/api/admin/session" && req.method === "GET") {
    sendJson(res, 200, getAdminSessionStatus(reqHeaders), { "Cache-Control": "no-store" });
    return;
  }

  if (url.pathname === "/api/admin/login" && req.method === "POST") {
    void readRequestBody(req, 32 * 1024)
      .then((buf) => {
        const body = JSON.parse(buf.toString("utf8")) as { passcode?: unknown };
        const result = processAdminLogin(reqHeaders, body);
        const extra: Record<string, string> = {};
        if (result.setCookie) extra["Set-Cookie"] = result.setCookie;
        if (result.retryAfterSec) extra["Retry-After"] = String(result.retryAfterSec);
        sendJson(res, result.status, result.body, extra);
      })
      .catch(() => {
        sendJson(res, 400, { error: "Invalid JSON body." });
      });
    return;
  }

  if (url.pathname === "/api/admin/logout" && req.method === "POST") {
    const result = processAdminLogout(reqHeaders);
    const extra: Record<string, string> = {};
    if (result.setCookie) extra["Set-Cookie"] = result.setCookie;
    sendJson(res, result.status, result.body, extra);
    return;
  }

  if (url.pathname === "/api/admin/extract" && req.method === "POST") {
    void readRequestBody(req, 64 * 1024)
      .then(async (buf) => {
        const body = JSON.parse(buf.toString("utf8")) as { url?: unknown };
        const result = await processAdminExtract(reqHeaders, body);
        sendJson(res, result.status, result.body);
      })
      .catch(() => {
        sendJson(res, 400, { error: "Invalid JSON body." });
      });
    return;
  }

  // 1. Shelf video file list
  if (url.pathname === "/api/shelf/files") {
    const files = listLocalMediaFiles();
    sendJson(res, 200, { files }, { "Cache-Control": "no-store" });
    return;
  }

  // 2. Shelf video Range streaming
  if (url.pathname.startsWith("/api/shelf/media/")) {
    const rawName = decodeURIComponent(url.pathname.slice("/api/shelf/media/".length));
    const resolved = resolveFileInDirs(rawName, mediaSearchDirs(), VIDEO_MIME);
    if (!resolved) {
      sendJson(res, 404, { error: "Media file not found on server." });
      return;
    }
    streamFileResponse(req, res, resolved, url.searchParams.get("download") === "1");
    return;
  }

  // 3. Admin uploaded documents / PDFs / general assets
  if (url.pathname.startsWith("/api/admin/uploads/")) {
    const rawName = decodeURIComponent(url.pathname.slice("/api/admin/uploads/".length));
    const resolved = resolveFileInDirs(rawName, uploadsSearchDirs(), UPLOAD_MIME);
    if (!resolved) {
      sendJson(res, 404, { error: "Uploaded file not found on server." });
      return;
    }
    streamFileResponse(req, res, resolved, url.searchParams.get("download") === "1");
    return;
  }

  // 4. Admin binary file upload (authenticated, extension-allowlisted)
  if (url.pathname === "/api/admin/upload" && req.method === "POST") {
    const auth = authorizeAdminMutation(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }

    const id = String(req.headers["x-upload-id"] ?? "");
    const total = Number(req.headers["x-upload-size"]);
    const offset = Number(req.headers["x-upload-offset"]);
    const length = Math.min(UPLOAD_CHUNK_BYTES, total - offset);
    const declaredLength = req.headers["content-length"];
    if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isSafeInteger(total) || total <= 0 ||
        !Number.isSafeInteger(offset) || offset < 0 || offset >= total || offset % UPLOAD_CHUNK_BYTES !== 0 ||
        (declaredLength !== undefined && Number(declaredLength) !== length)) {
      req.resume();
      sendJson(res, 400, { error: "Invalid upload chunk. Reload the admin page and try again." });
      return;
    }

    let filename: string;
    try {
      filename = sanitizeFilename(decodeURIComponent(String(req.headers["x-file-name"] ?? "")));
    } catch {
      req.resume();
      sendJson(res, 400, { error: "Invalid upload filename." });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const mime = Object.hasOwn(UPLOAD_MIME, ext) ? UPLOAD_MIME[ext] : undefined;
    if (!mime) {
      req.resume();
      sendJson(res, 415, { error: `Unsupported file extension "${ext || "unknown"}".` });
      return;
    }
    const isVideo = Object.hasOwn(VIDEO_MIME, ext);
    const { mediaDir, uploadsDir } = resolveStorageDirs();
    const destination = path.join(isVideo ? mediaDir : uploadsDir, filename);
    void readRequestBody(req, UPLOAD_CHUNK_BYTES)
      .then(async (body) => {
        if (body.length !== length) throw new UploadRequestError(400, "Incomplete upload chunk.");
        const nextOffset = await saveUploadChunk(id, destination, total, offset, body);
        const fileUrl = `${isVideo ? "/api/shelf/media" : "/api/admin/uploads"}/${encodeURIComponent(filename)}`;
        sendJson(res, 200, { nextOffset, ...(nextOffset === total && { filename, sizeBytes: total, mime, fileUrl }) });
      })
      .catch((error: unknown) => {
        if (res.destroyed) return;
        if (error instanceof UploadRequestError) {
          sendJson(res, error.status, { error: error.message });
        } else {
          sendJson(res, 500, { error: "Could not save the upload. Check server disk space and storage permissions." });
        }
      });
    return;
  }

  // 5b. Per-user email + password + TOTP MFA endpoints (Node host, persists to data/users.json)
  if (url.pathname.startsWith("/api/auth/")) {
    const sendAuth = (
      result: { status: number; body: Record<string, unknown>; setCookies?: string[]; retryAfterSec?: number },
    ) => {
      const extra: Record<string, string | string[]> = { "Cache-Control": "no-store" };
      if (result.setCookies?.length) extra["Set-Cookie"] = result.setCookies;
      if (result.retryAfterSec) extra["Retry-After"] = String(result.retryAfterSec);
      res.writeHead(result.status, { "Content-Type": "application/json; charset=utf-8", ...extra });
      res.end(JSON.stringify(result.body));
    };

    if (url.pathname === "/api/auth/session" && req.method === "GET") {
      const authRes = getAuthSession(reqHeaders);
      const userObj =
        authRes.status === 200 && authRes.body.authenticated
          ? (authRes.body.user as { role?: string } | undefined)
          : undefined;
      const devCookie = /(?:^|;\s*)barron47_dev_mode=1(?:;|$)/.test(reqHeaders.cookie || "");
      const devMode = Boolean(userObj?.role === "admin" && devCookie);
      const devViewAsAllowed = isLocalDevBypassAllowed(reqHeaders);
      sendAuth({
        ...authRes,
        body: {
          ...authRes.body,
          ...(devMode ? { devMode: true } : {}),
          ...(devViewAsAllowed ? { devViewAsAllowed: true } : {}),
        },
      });
      return;
    }

    if (url.pathname === "/api/auth/verify-email" && req.method === "GET") {
      const token = url.searchParams.get("token");
      const result = handleVerifyEmailToken(token);
      const location = result.ok
        ? "/account?verified=1"
        : `/account?verify_error=${encodeURIComponent(result.reason || "invalid")}`;
      res.writeHead(302, { Location: location, "Cache-Control": "no-store" });
      res.end();
      return;
    }

    if (url.pathname === "/api/auth/send-verification" && req.method === "POST") {
      req.resume();
      void handleSendVerificationEmail(reqHeaders).then(sendAuth);
      return;
    }

    if (url.pathname === "/api/auth/logout" && req.method === "POST") {
      req.resume();
      sendAuth(handleUserLogout(reqHeaders));
      return;
    }

    if (req.method === "POST") {
      void readRequestBody(req)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          switch (url.pathname) {
            case "/api/auth/login":
              sendAuth(handleUserLogin(reqHeaders, body));
              return;
            case "/api/auth/register":
              sendAuth(handleUserRegister(reqHeaders, body));
              return;
            case "/api/auth/upgrade-t2":
              void handleUpgradeToT2(reqHeaders, body).then(sendAuth);
              return;
            case "/api/auth/profile":
              sendAuth(handleUpdateProfile(reqHeaders, body));
              return;
            default:
              sendJson(res, 404, { error: "Not found." });
          }
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
  }

  // 5b-dev-mode. Admin Development Mode toggle (HttpOnly cookie; only respected for signed-in admins)
  if (url.pathname === "/api/admin/dev-mode") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    const cookieHeader = reqHeaders.cookie || "";
    const isEnabled = /(?:^|;\s*)barron47_dev_mode=1(?:;|$)/.test(cookieHeader);
    if (req.method === "GET") {
      sendJson(res, 200, { enabled: isEnabled }, { "Cache-Control": "no-store" });
      return;
    }
    if (req.method === "POST") {
      void readRequestBody(req, 4 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const nextEnabled = Boolean(body.enabled);
          const secureFlag =
            reqHeaders.forwardedProto === "https" || process.env.NODE_ENV === "production"
              ? "; Secure"
              : "";
          const cookie = nextEnabled
            ? `barron47_dev_mode=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${secureFlag}`
            : `barron47_dev_mode=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`;
          res.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "Set-Cookie": cookie,
          });
          res.end(JSON.stringify({ ok: true, enabled: nextEnabled }));
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
  }

  // 5b-lincoln-cams. City of Lincoln NE public traffic camera locations (ArcGIS FeatureServer, cached 30m)
  if (url.pathname === "/api/lincoln-cams" && req.method === "GET") {
    const ARCGIS_URL =
      "https://services1.arcgis.com/wpJGOi6N4Rq5cqFv/arcgis/rest/services/TrafficCamerasMap_WFL1/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json";
    const g = globalThis as typeof globalThis & {
      __lincolnCamsCache?: { fetchedAt: number; payload: Record<string, unknown> };
    };
    const cached = g.__lincolnCamsCache;
    if (cached && Date.now() - cached.fetchedAt < 30 * 60 * 1000) {
      sendJson(res, 200, cached.payload, { "Cache-Control": "public, max-age=300" });
      return;
    }
    void fetch(ARCGIS_URL, { headers: { Accept: "application/json" } })
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`ArcGIS returned HTTP ${resp.status}`);
        const json = (await resp.json()) as {
          features?: Array<{
            attributes?: {
              OBJECTID?: number;
              Camera_ID?: string;
              Camera_Location?: string;
              LiveHDURL?: string;
              LiveSDURL?: string;
              PhotoURL?: string;
            };
            geometry?: { x?: number; y?: number };
          }>;
        };
        const cameras = (json.features ?? [])
          .map((f) => {
            const a = f.attributes ?? {};
            const lng = f.geometry?.x;
            const lat = f.geometry?.y;
            if (typeof lat !== "number" || typeof lng !== "number") return null;
            return {
              id: String(a.Camera_ID || a.OBJECTID || `${lat},${lng}`),
              name: String(a.Camera_Location || a.Camera_ID || "Traffic Camera"),
              lat,
              lng,
              liveHdUrl: typeof a.LiveHDURL === "string" ? a.LiveHDURL : null,
              liveSdUrl: typeof a.LiveSDURL === "string" ? a.LiveSDURL : null,
              photoUrl: typeof a.PhotoURL === "string" ? a.PhotoURL : null,
            };
          })
          .filter((c): c is NonNullable<typeof c> => Boolean(c));
        const payload = {
          cameras,
          source: "City of Lincoln Transportation and Utilities",
          updatedAt: new Date().toISOString(),
        };
        g.__lincolnCamsCache = { fetchedAt: Date.now(), payload };
        sendJson(res, 200, payload, { "Cache-Control": "public, max-age=300" });
      })
      .catch((err: unknown) => {
        if (cached) {
          sendJson(res, 200, cached.payload, { "Cache-Control": "public, max-age=60" });
          return;
        }
        const msg = err instanceof Error ? err.message : "Unable to load cameras.";
        sendJson(res, 502, { error: msg, cameras: [] });
      });
    return;
  }

  // 5b-crossword. Daily Cartesian Crossword & Mini API (refreshes daily at 12:00 PM CST / 18:00 UTC)
  if (url.pathname === "/api/crossword/today" && req.method === "GET") {
    const rawVariant = url.searchParams.get("variant");
    const variant: CrosswordVariant = rawVariant === "mini" ? "mini" : "crossword";
    const requestedDate = url.searchParams.get("date");
    const safeDate =
      requestedDate && isValidCrosswordDate(requestedDate) ? requestedDate : undefined;
    sendJson(res, 200, toPublicCrosswordPuzzle(variant, safeDate), {
      "Cache-Control": "no-store",
    });
    return;
  }

  if (url.pathname === "/api/crossword/check" && req.method === "POST") {
    if (!isSameOriginRequest(reqHeaders)) {
      req.resume();
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    void readRequestBody(req, 32 * 1024)
      .then((buf) => {
        const body = JSON.parse(buf.toString("utf8") || "{}") as {
          variant?: unknown;
          date?: unknown;
          mode?: unknown;
          cells?: unknown;
          clueNumber?: unknown;
          direction?: unknown;
        };
        const variant: CrosswordVariant = body.variant === "mini" ? "mini" : "crossword";
        const safeDate =
          typeof body.date === "string" && isValidCrosswordDate(body.date)
            ? body.date
            : undefined;
        const mode =
          body.mode === "word" ||
          body.mode === "puzzle" ||
          body.mode === "reveal-word" ||
          body.mode === "reveal-puzzle"
            ? body.mode
            : "puzzle";
        const rawCells =
          body.cells && typeof body.cells === "object"
            ? (body.cells as Record<string, unknown>)
            : {};
        const userCells: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawCells)) {
          if (/^\d+,\d+$/.test(k) && typeof v === "string") {
            userCells[k] = v.slice(0, 1).toUpperCase();
          }
        }
        const direction: CrosswordDirection =
          body.direction === "down" ? "down" : "across";
        const clueNumber =
          typeof body.clueNumber === "number" ? Math.floor(body.clueNumber) : undefined;
        const { puzzle } = getDailyCrosswordPuzzle(variant, safeDate);
        const result = checkCrosswordCells(
          puzzle,
          userCells,
          mode,
          clueNumber ? { number: clueNumber, direction } : undefined,
        );
        sendJson(res, 200, result, { "Cache-Control": "no-store" });
      })
      .catch(() => sendJson(res, 400, { error: "Invalid request body." }));
    return;
  }

  // 5b-wordle. Daily Wordle API (deterministic UTC daily word; never leaks the answer before completion)
  if (url.pathname === "/api/wordle/today" && req.method === "GET") {
    const requestedDate = url.searchParams.get("date");
    const puzzle = getDailyWordlePuzzle(requestedDate && isValidWordleDate(requestedDate) ? requestedDate : undefined);
    sendJson(
      res,
      200,
      {
        date: puzzle.date,
        puzzleNumber: puzzle.puzzleNumber,
        wordLength: 5,
      },
      { "Cache-Control": "no-store" },
    );
    return;
  }

  if (url.pathname === "/api/wordle/guess" && req.method === "POST") {
    if (!isSameOriginRequest(reqHeaders)) {
      req.resume();
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    void readRequestBody(req, 4 * 1024)
      .then((buf) => {
        const body = JSON.parse(buf.toString("utf8") || "{}") as {
          guess?: unknown;
          date?: unknown;
          attempt?: unknown;
        };
        const guess = typeof body.guess === "string" ? body.guess.trim().toUpperCase() : "";
        if (!/^[A-Z]{5}$/.test(guess)) {
          sendJson(res, 400, { error: "Guess must be exactly 5 letters (A–Z)." });
          return;
        }
        if (!NORMALIZED_WORDLE_ANSWERS.includes(guess) && !isDictionaryWord(guess)) {
          sendJson(res, 400, { error: "Not in word list" });
          return;
        }
        const dateParam = typeof body.date === "string" && isValidWordleDate(body.date) ? body.date : undefined;
        const puzzle = getDailyWordlePuzzle(dateParam);
        const states = evaluateGuess(guess, puzzle.word);
        const solved = guess === puzzle.word;
        const attempt = typeof body.attempt === "number" && Number.isFinite(body.attempt) ? Math.floor(body.attempt) : 1;
        const payload: {
          ok: true;
          guess: string;
          date: string;
          puzzleNumber: number;
          states: ReturnType<typeof evaluateGuess>;
          solved: boolean;
          answer?: string;
        } = {
          ok: true,
          guess,
          date: puzzle.date,
          puzzleNumber: puzzle.puzzleNumber,
          states,
          solved,
        };
        if (solved || attempt >= 6) {
          payload.answer = puzzle.word;
        }
        sendJson(res, 200, payload, { "Cache-Control": "no-store" });
      })
      .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
    return;
  }

  // 5b-spelling-bee. Daily Spelling Bee API (deterministic UTC daily puzzle; never leaks word list)
  if (url.pathname === "/api/spelling-bee/today" && req.method === "GET") {
    const requestedDate = url.searchParams.get("date");
    const puzzle = getServerDailySpellingBeePuzzle(
      requestedDate && isValidWordleDate(requestedDate) ? requestedDate : undefined,
    );
    sendJson(
      res,
      200,
      {
        date: puzzle.date,
        puzzleNumber: puzzle.puzzleNumber,
        centerLetter: puzzle.centerLetter,
        outerLetters: puzzle.outerLetters,
        maxScore: puzzle.maxScore,
        wordCount: puzzle.words.length,
      },
      { "Cache-Control": "no-store" },
    );
    return;
  }

  if (url.pathname === "/api/spelling-bee/guess" && req.method === "POST") {
    if (!isSameOriginRequest(reqHeaders)) {
      req.resume();
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    void readRequestBody(req, 4 * 1024)
      .then((buf) => {
        const body = JSON.parse(buf.toString("utf8") || "{}") as {
          word?: unknown;
          date?: unknown;
          foundWords?: unknown;
        };
        const word = typeof body.word === "string" ? body.word : "";
        const dateParam = typeof body.date === "string" && isValidWordleDate(body.date) ? body.date : undefined;
        const foundWords = Array.isArray(body.foundWords)
          ? body.foundWords.filter((item): item is string => typeof item === "string")
          : [];
        const puzzle = getServerDailySpellingBeePuzzle(dateParam);
        const check = validateBeeGuess(word, puzzle, foundWords, isDictionaryWord);
        if (!check.ok) {
          sendJson(res, 400, { ok: false, error: check.error });
          return;
        }
        sendJson(res, 200, check, { "Cache-Control": "no-store" });
      })
      .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
    return;
  }

  // 5b-showcard. Public & Admin Showcard widget configuration
  if (url.pathname === "/api/showcard" && req.method === "GET") {
    sendJson(res, 200, { slides: getPublicShowcardSlides() }, { "Cache-Control": "no-store" });
    return;
  }

  if (url.pathname === "/api/admin/showcard") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    if (req.method === "GET") {
      sendJson(res, 200, { slides: loadShowcardSlides() }, { "Cache-Control": "no-store" });
      return;
    }
    if (req.method === "PUT") {
      void readRequestBody(req, 64 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as { slides?: unknown }) : {};
          const slides = saveShowcardSlides(body.slides);
          sendJson(res, 200, { ok: true, slides }, { "Cache-Control": "no-store" });
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
  }

  // 5b-highcard-lb. HIGHCARD public leaderboard + admin management
  if (
    url.pathname === "/api/admin/highcard-leaderboard" ||
    url.pathname.startsWith("/api/admin/highcard-leaderboard/")
  ) {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    if (url.pathname === "/api/admin/highcard-leaderboard" && req.method === "GET") {
      sendJson(
        res,
        200,
        { entries: attachHighcardLeaderboardProfiles(loadHighcardLeaderboard()) },
        { "Cache-Control": "no-store" },
      );
      return;
    }
    if (url.pathname === "/api/admin/highcard-leaderboard" && req.method === "DELETE") {
      sendJson(res, 200, { ok: true, entries: clearHighcardLeaderboard() }, { "Cache-Control": "no-store" });
      return;
    }
    if (url.pathname.startsWith("/api/admin/highcard-leaderboard/") && req.method === "DELETE") {
      const id = decodeURIComponent(url.pathname.slice("/api/admin/highcard-leaderboard/".length));
      const result = deleteHighcardScore(id);
      sendJson(res, result.ok ? 200 : 404, { ok: result.ok, entries: result.entries });
      return;
    }
  }

  if (url.pathname === "/api/highcard/leaderboard") {
    if (req.method === "GET") {
      sendJson(
        res,
        200,
        { entries: attachHighcardLeaderboardProfiles(loadHighcardLeaderboard()) },
        { "Cache-Control": "no-store" },
      );
      return;
    }
    if (req.method === "POST") {
      if (!isSameOriginRequest(reqHeaders)) {
        req.resume();
        sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
        return;
      }
      const sessionRes = getAuthSession(reqHeaders);
      const userObj =
        sessionRes.status === 200 && sessionRes.body.authenticated
          ? (sessionRes.body.user as { id?: string; username?: string; isPreview?: boolean } | undefined)
          : undefined;
      if (!userObj?.id || !userObj.username) {
        req.resume();
        sendJson(res, 401, { error: "Sign in to save your score to the leaderboard." });
        return;
      }
      if (userObj.isPreview) {
        req.resume();
        sendJson(res, 200, {
          ok: true,
          preview: true,
          entries: attachHighcardLeaderboardProfiles(loadHighcardLeaderboard()),
        });
        return;
      }
      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const result = submitHighcardScore({
            userId: userObj.id!,
            username: userObj.username!,
            bestAnte: body.bestAnte,
            highestHand: body.highestHand,
            won: body.won,
          });
          if (!result.ok) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          sendJson(res, 200, result, { "Cache-Control": "no-store" });
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
  }

  if (url.pathname === "/api/highcard/progress") {
    const sessionRes = getAuthSession(reqHeaders);
    const userObj =
      sessionRes.status === 200 && sessionRes.body.authenticated
        ? (sessionRes.body.user as { id?: string; username?: string; isPreview?: boolean } | undefined)
        : undefined;
    if (!userObj?.id) {
      req.resume();
      sendJson(res, 401, { error: "Sign in to sync HIGHCARD progress." }, { "Cache-Control": "no-store" });
      return;
    }
    if (req.method === "GET") {
      const progress = userObj.isPreview ? null : getUserHighcardProgress(userObj.id);
      sendJson(res, 200, { ok: true, preview: Boolean(userObj.isPreview), progress }, { "Cache-Control": "no-store" });
      return;
    }
    if (req.method === "PUT") {
      if (!isSameOriginRequest(reqHeaders)) {
        req.resume();
        sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
        return;
      }
      if (userObj.isPreview) {
        req.resume();
        sendJson(res, 200, { ok: true, preview: true }, { "Cache-Control": "no-store" });
        return;
      }
      void readRequestBody(req, 64 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as unknown) : {};
          const merged = saveUserHighcardProgress(userObj.id!, body);
          sendJson(res, 200, { ok: true, progress: merged }, { "Cache-Control": "no-store" });
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
  }

  // 5b-local-dev. Localhost-only role switcher (disabled in production & non-localhost hosts)
  if (url.pathname === "/api/dev/view-as" && req.method === "POST") {
    void readRequestBody(req, 4 * 1024)
      .then((buf) => {
        const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
        const result = handleLocalDevViewAs(reqHeaders, body);
        const extra: Record<string, string | string[]> = { "Cache-Control": "no-store" };
        if (result.setCookies?.length) extra["Set-Cookie"] = result.setCookies;
        res.writeHead(result.status, { "Content-Type": "application/json; charset=utf-8", ...extra });
        res.end(JSON.stringify(result.body));
      })
      .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
    return;
  }

  // 5b-view-as. Admin "View as T1 / T2" preview session switcher (does not modify data/users.json)
  if (url.pathname === "/api/admin/view-as" && req.method === "POST") {
    const auth = authorizeAdminMutation(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    void readRequestBody(req, 16 * 1024)
      .then((buf) => {
        const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
        const result = handleAdminViewAs(reqHeaders, body);
        const extra: Record<string, string | string[]> = { "Cache-Control": "no-store" };
        if (result.setCookies?.length) extra["Set-Cookie"] = result.setCookies;
        res.writeHead(result.status, { "Content-Type": "application/json; charset=utf-8", ...extra });
        res.end(JSON.stringify(result.body));
      })
      .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
    return;
  }

  // 5b-admin. Admin user management (data/users.json) — requires signed-in admin role
  if (url.pathname === "/api/admin/users" || url.pathname.startsWith("/api/admin/users/")) {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    if (url.pathname === "/api/admin/users" && req.method === "GET") {
      const result = handleAdminListUsers();
      sendJson(res, result.status, result.body, { "Cache-Control": "no-store" });
      return;
    }
    if (url.pathname === "/api/admin/users" && req.method === "POST") {
      void readRequestBody(req)
        .then((buf) => {
          const body = JSON.parse(buf.toString("utf8")) as Record<string, unknown>;
          const result = handleAdminCreateUser(body);
          sendJson(res, result.status, result.body);
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
    if (url.pathname.startsWith("/api/admin/users/") && req.method === "PATCH") {
      const id = decodeURIComponent(url.pathname.slice("/api/admin/users/".length));
      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const result = handleAdminRenameUser(id, body);
          sendJson(res, result.status, result.body);
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
    if (url.pathname.startsWith("/api/admin/users/") && req.method === "DELETE") {
      const id = decodeURIComponent(url.pathname.slice("/api/admin/users/".length));
      const result = handleAdminDeleteUser(id);
      sendJson(res, result.status, result.body);
      return;
    }
  }

  // 5c. Admin chat backup & clear (backups stored outside repo files)
  if (url.pathname === "/api/admin/chat") {
    const auth = authorizeAdminMutation(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }

    const chatFile = path.join(resolveStorageDirs().dataDir, "chat.json");
    const defaultBackupDir =
      process.env.CHAT_BACKUP_DIR?.trim() || "/var/lib/barron47/chat-backups";

    const getWritableBackupDir = (): string => {
      try {
        fs.mkdirSync(defaultBackupDir, { recursive: true });
        fs.accessSync(defaultBackupDir, fs.constants.W_OK);
        return defaultBackupDir;
      } catch {
        const fallback = path.join(os.homedir(), "barron47-chat-backups");
        fs.mkdirSync(fallback, { recursive: true });
        return fallback;
      }
    };

    const readChat = (): unknown[] => {
      try {
        const parsed = JSON.parse(fs.readFileSync(chatFile, "utf8"));
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };

    const listBackups = (dir: string) => {
      try {
        return fs
          .readdirSync(dir)
          .filter((name) => name.startsWith("chat-backup-") && name.endsWith(".json"))
          .map((filename) => {
            const stat = fs.statSync(path.join(dir, filename));
            return {
              filename,
              sizeBytes: stat.size,
              createdAt: stat.mtime.toISOString(),
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      } catch {
        return [];
      }
    };

    if (req.method === "GET") {
      try {
        const backupDir = getWritableBackupDir();
        const messages = readChat();
        sendJson(
          res,
          200,
          { count: messages.length, backupDir, backups: listBackups(backupDir) },
          { "Cache-Control": "no-store" },
        );
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : "Could not inspect chat backups.",
        });
      }
      return;
    }

    if (req.method === "POST") {
      void readRequestBody(req)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as { action?: string }) : {};
          const action = body.action === "backup" ? "backup" : "clear";
          const backupDir = getWritableBackupDir();
          const messages = readChat();
          let backupFile: string | null = null;
          let backedUpCount = 0;
          let skippedDuplicates = 0;

          if (messages.length > 0) {
            const result = writeNonOverlappingChatBackup(
              backupDir,
              messages as Array<{ id?: string; user?: string; text?: string; createdAt?: string }>,
              "chat-backup-",
            );
            backupFile = result.filename;
            backedUpCount = result.backedUpCount;
            skippedDuplicates = result.skippedDuplicates;
          }

          let clearedCount = 0;
          if (action === "clear") {
            clearedCount = messages.length;
            fs.mkdirSync(path.dirname(chatFile), { recursive: true });
            fs.writeFileSync(chatFile, "[]\n", "utf8");
          }

          const remaining = action === "clear" ? 0 : messages.length;
          sendJson(res, 200, {
            ok: true,
            action,
            count: remaining,
            clearedCount,
            backedUpCount,
            skippedDuplicates,
            backupFile,
            backupDir,
            backups: listBackups(backupDir),
          });
        })
        .catch((err) => {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : "Chat backup/clear failed.",
          });
        });
      return;
    }
  }

  // 5b. Persistent site chat (stored in data/chat.json on the Node host; requires sign-in to post; auto-archives >24h msgs)
  if (url.pathname === "/api/chat") {
    const chatFile = path.join(resolveStorageDirs().dataDir, "chat.json");
    const MAX_AGE_MS = 24 * 60 * 60 * 1000;
    const defaultBackupDir =
      process.env.CHAT_BACKUP_DIR?.trim() || "/var/lib/barron47/chat-backups";

    const getWritableBackupDir = (): string => {
      try {
        fs.mkdirSync(defaultBackupDir, { recursive: true });
        fs.accessSync(defaultBackupDir, fs.constants.W_OK);
        return defaultBackupDir;
      } catch {
        const fallback = path.join(os.homedir(), "barron47-chat-backups");
        fs.mkdirSync(fallback, { recursive: true });
        return fallback;
      }
    };

    const readChat = (): Array<{ id?: string; user?: string; text?: string; createdAt?: string }> => {
      try {
        const parsed = JSON.parse(fs.readFileSync(chatFile, "utf8"));
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };

    const writeChat = (messages: unknown[]) => {
      fs.mkdirSync(path.dirname(chatFile), { recursive: true });
      fs.writeFileSync(chatFile, JSON.stringify(messages.slice(-200), null, 2) + "\n", "utf8");
    };

    const pruneExpired = (
      messages: Array<{ id?: string; user?: string; text?: string; createdAt?: string }>,
    ) => {
      const cutoff = Date.now() - MAX_AGE_MS;
      const expired: typeof messages = [];
      const active: typeof messages = [];
      for (const m of messages) {
        const ts = m?.createdAt ? Date.parse(m.createdAt) : NaN;
        if (Number.isFinite(ts) && ts < cutoff) expired.push(m);
        else active.push(m);
      }
      if (expired.length > 0) {
        try {
          const backupDir = getWritableBackupDir();
          writeNonOverlappingChatBackup(backupDir, expired, "chat-backup-auto-");
        } catch {
          // keep expired messages rather than losing data if backup fails
          return messages;
        }
        writeChat(active);
      }
      return active;
    };

    const attachProfiles = (
      msgs: Array<{ id?: string; user?: string; text?: string; createdAt?: string }>,
    ) => {
      const users = loadUsers();
      const map = new Map<string, { color: string | null; avatarUrl: string | null; flag: string | null }>();
      for (const u of users) {
        if (u.username) {
          map.set(u.username.toLowerCase(), {
            color: u.color || null,
            avatarUrl: u.avatarUrl || null,
            flag: u.flag || null,
          });
        }
      }
      return msgs.map((m) => {
        const prof = m.user ? map.get(m.user.toLowerCase()) : undefined;
        return {
          ...m,
          text: typeof m.text === "string" ? censorProfanity(m.text) : m.text,
          color: prof?.color || null,
          avatarUrl: prof?.avatarUrl || null,
          flag: prof?.flag || null,
        };
      });
    };

    if (req.method === "GET") {
      const active = pruneExpired(readChat());
      sendJson(
        res,
        200,
        { messages: attachProfiles(active.slice(-100)) },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (req.method === "POST") {
      if (!isSameOriginRequest(reqHeaders)) {
        req.resume();
        sendJson(res, 403, { error: "Cross-origin chat requests are not allowed." });
        return;
      }

      const sessionRes = getAuthSession(reqHeaders);
      if (sessionRes.status !== 200 || !sessionRes.body.authenticated) {
        req.resume();
        sendJson(res, 401, { error: "Sign in to post in Site Chat." });
        return;
      }
      const userObj = sessionRes.body.user as { username?: string } | undefined;
      const username = (userObj?.username || "user").slice(0, 24);

      void readRequestBody(req)
        .then((buf) => {
          const body = JSON.parse(buf.toString("utf8")) as { text?: unknown };
          const text = censorProfanity((typeof body.text === "string" ? body.text.trim() : "").slice(0, 400));
          if (!text) {
            sendJson(res, 400, { error: "Message cannot be empty." });
            return;
          }
          const current = pruneExpired(readChat());
          const msg = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            user: username,
            text,
            createdAt: new Date().toISOString(),
          };
          const next = [...current, msg].slice(-200);
          writeChat(next);
          const enriched = attachProfiles(next.slice(-100));
          sendJson(res, 201, { ok: true, message: enriched[enriched.length - 1], messages: enriched });
        })
        .catch(() => {
          sendJson(res, 400, { error: "Invalid JSON body." });
        });
      return;
    }
  }

  // 5d-admin. Admin Tetris leaderboard management — requires signed-in admin role
  if (url.pathname === "/api/admin/leaderboard" || url.pathname.startsWith("/api/admin/leaderboard/")) {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }

    if (url.pathname === "/api/admin/leaderboard" && req.method === "GET") {
      const entries = attachLeaderboardProfiles(loadTetrisLeaderboard());
      sendJson(
        res,
        200,
        { entries, limit: TETRIS_LEADERBOARD_LIMIT },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (url.pathname === "/api/admin/leaderboard" && req.method === "DELETE") {
      const entries = clearTetrisLeaderboard();
      sendJson(res, 200, { ok: true, entries, limit: TETRIS_LEADERBOARD_LIMIT });
      return;
    }

    if (url.pathname.startsWith("/api/admin/leaderboard/") && req.method === "DELETE") {
      const id = decodeURIComponent(url.pathname.slice("/api/admin/leaderboard/".length));
      const result = deleteTetrisScore(id);
      if (!result.ok) {
        sendJson(res, 404, { error: "Leaderboard entry not found." });
        return;
      }
      sendJson(res, 200, { ok: true, entries: result.entries, limit: TETRIS_LEADERBOARD_LIMIT });
      return;
    }
  }

  // 5d. Persistent Tetris leaderboard (top 100, stored in data/tetris-leaderboard.json)
  if (url.pathname === "/api/tetris/leaderboard") {
    if (req.method === "GET") {
      const entries = attachLeaderboardProfiles(loadTetrisLeaderboard());
      sendJson(
        res,
        200,
        { entries, limit: TETRIS_LEADERBOARD_LIMIT },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (req.method === "POST") {
      if (!isSameOriginRequest(reqHeaders)) {
        req.resume();
        sendJson(res, 403, { error: "Cross-origin leaderboard requests are not allowed." });
        return;
      }

      const sessionRes = getAuthSession(reqHeaders);
      if (sessionRes.status !== 200 || !sessionRes.body.authenticated) {
        req.resume();
        sendJson(res, 401, { error: "Sign in or create an account to save your score." });
        return;
      }

      const userObj = sessionRes.body.user as { id?: string; username?: string } | undefined;
      const userId = userObj?.id || "";
      const username = (userObj?.username || "player").slice(0, 24);

      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const result = submitTetrisScore({
            userId,
            username,
            score: body.score,
            lines: body.lines,
            level: body.level,
          });
          if (!result.ok) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          sendJson(res, 201, {
            ok: true,
            entry: result.entry,
            rank: result.rank,
            madeLeaderboard: result.madeLeaderboard,
            entries: result.entries,
            limit: TETRIS_LEADERBOARD_LIMIT,
          });
        })
        .catch(() => {
          sendJson(res, 400, { error: "Invalid JSON body." });
        });
      return;
    }
  }

  // 5e. Live shared interactive Canvas (data/canvas.json)
  if (url.pathname === "/api/canvas" || url.pathname.startsWith("/api/canvas/")) {
    if (url.pathname === "/api/canvas" && req.method === "GET") {
      const since = Number(url.searchParams.get("since") ?? "0");
      sendJson(res, 200, getCanvasDelta(since), { "Cache-Control": "no-store" });
      return;
    }

    if (url.pathname === "/api/canvas" && req.method === "POST") {
      if (!isSameOriginRequest(reqHeaders)) {
        req.resume();
        sendJson(res, 403, { error: "Cross-origin canvas requests are not allowed." });
        return;
      }
      const sessionRes = getAuthSession(reqHeaders);
      if (sessionRes.status !== 200 || !sessionRes.body.authenticated) {
        req.resume();
        sendJson(res, 401, { error: "Sign in with a T1 account to draw on the Canvas." });
        return;
      }
      const userObj = sessionRes.body.user as { id?: string; username?: string } | undefined;

      void readRequestBody(req, 128 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const result = addCanvasStroke({
            brush: body.brush,
            color: body.color,
            size: body.size,
            points: body.points,
            author: userObj?.username || "guest",
            userId: userObj?.id || null,
          });
          if (!result.ok) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          sendJson(res, 201, { ok: true, stroke: result.stroke });
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }

    if (url.pathname === "/api/canvas" && req.method === "DELETE") {
      const auth = authorizeAdminRole(reqHeaders);
      if (!auth.ok) {
        req.resume();
        sendJson(res, auth.status, { error: auth.error });
        return;
      }
      const cleared = clearCanvasDoc();
      sendJson(res, 200, { ok: true, resetAt: cleared.resetAt });
      return;
    }

    if (url.pathname.startsWith("/api/canvas/") && req.method === "DELETE") {
      if (!isSameOriginRequest(reqHeaders)) {
        req.resume();
        sendJson(res, 403, { error: "Cross-origin canvas requests are not allowed." });
        return;
      }
      const id = decodeURIComponent(url.pathname.slice("/api/canvas/".length));
      const sessionRes = getAuthSession(reqHeaders);
      const userObj =
        sessionRes.status === 200 && sessionRes.body.authenticated
          ? (sessionRes.body.user as { id?: string; role?: string } | undefined)
          : undefined;
      const result = deleteCanvasStroke(id, {
        userId: userObj?.id || null,
        isAdmin: userObj?.role === "admin",
      });
      if (!result.ok) {
        sendJson(res, result.status, { error: result.error || "Could not delete stroke." });
        return;
      }
      sendJson(res, 200, { ok: true, deleted: id });
      return;
    }
  }

  // 5f-admin. Admin TypeSite leaderboard management — requires signed-in admin role
  if (
    url.pathname === "/api/admin/typesite-leaderboard" ||
    url.pathname.startsWith("/api/admin/typesite-leaderboard/")
  ) {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }

    if (url.pathname === "/api/admin/typesite-leaderboard" && req.method === "GET") {
      const entries = attachTypesiteProfiles(loadTypesiteLeaderboard());
      sendJson(
        res,
        200,
        { entries, limit: TYPESITE_LEADERBOARD_LIMIT },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (url.pathname === "/api/admin/typesite-leaderboard" && req.method === "DELETE") {
      const entries = clearTypesiteLeaderboard();
      sendJson(res, 200, { ok: true, entries, limit: TYPESITE_LEADERBOARD_LIMIT });
      return;
    }

    if (url.pathname.startsWith("/api/admin/typesite-leaderboard/") && req.method === "DELETE") {
      const id = decodeURIComponent(url.pathname.slice("/api/admin/typesite-leaderboard/".length));
      const result = deleteTypesiteScore(id);
      if (!result.ok) {
        sendJson(res, 404, { error: "Leaderboard entry not found." });
        return;
      }
      sendJson(res, 200, { ok: true, entries: result.entries, limit: TYPESITE_LEADERBOARD_LIMIT });
      return;
    }
  }

  // 5f. Persistent TypeSite leaderboard (top 100, 1 best per user, requires T1+ account to submit)
  if (url.pathname === "/api/typesite/leaderboard") {
    if (req.method === "GET") {
      const entries = attachTypesiteProfiles(loadTypesiteLeaderboard());
      sendJson(
        res,
        200,
        { entries, limit: TYPESITE_LEADERBOARD_LIMIT },
        { "Cache-Control": "no-store" },
      );
      return;
    }

    if (req.method === "POST") {
      if (!isSameOriginRequest(reqHeaders)) {
        req.resume();
        sendJson(res, 403, { error: "Cross-origin leaderboard requests are not allowed." });
        return;
      }

      const sessionRes = getAuthSession(reqHeaders);
      if (sessionRes.status !== 200 || !sessionRes.body.authenticated) {
        req.resume();
        sendJson(res, 401, { error: "A T1 or T2 account is required to play and rank on TypeSite." });
        return;
      }

      const userObj = sessionRes.body.user as { id?: string; username?: string } | undefined;
      const userId = userObj?.id || "";
      const username = (userObj?.username || "player").slice(0, 24);

      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const result = submitTypesiteScore({
            userId,
            username,
            wpm: body.wpm,
            rawWpm: body.rawWpm,
            accuracy: body.accuracy,
            elapsedSec: body.elapsedSec,
          });
          if (!result.ok) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          sendJson(res, 201, {
            ok: true,
            qualified: result.qualified,
            entry: result.entry,
            rank: result.rank,
            madeLeaderboard: result.madeLeaderboard,
            isPersonalBest: result.isPersonalBest,
            entries: result.entries,
            limit: TYPESITE_LEADERBOARD_LIMIT,
          });
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
  }

  // 5g. Editable documentation pages (data/docs.json)
  if (url.pathname === "/api/docs" && req.method === "GET") {
    sendJson(res, 200, { docs: loadDocs() }, { "Cache-Control": "no-store" });
    return;
  }

  if (url.pathname.startsWith("/api/docs/") && req.method === "GET") {
    const slug = decodeURIComponent(url.pathname.slice("/api/docs/".length));
    const doc = getDocBySlug(slug);
    if (!doc) {
      sendJson(res, 404, { error: "Document not found." });
      return;
    }
    sendJson(res, 200, { doc }, { "Cache-Control": "no-store" });
    return;
  }

  if (url.pathname === "/api/admin/docs" && req.method === "GET") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    sendJson(res, 200, { docs: loadDocs() }, { "Cache-Control": "no-store" });
    return;
  }

  if (url.pathname.startsWith("/api/admin/docs/") && req.method === "PUT") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    const slug = decodeURIComponent(url.pathname.slice("/api/admin/docs/".length));
    void readRequestBody(req, 512 * 1024)
      .then((buf) => {
        const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
        const result = saveDoc({
          slug,
          eyebrow: body.eyebrow,
          title: body.title,
          subtitle: body.subtitle,
          body: body.body,
        });
        if (!result.ok) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, doc: result.doc, docs: result.docs });
      })
      .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
    return;
  }

  if (url.pathname.startsWith("/api/admin/docs/") && req.method === "DELETE") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    const slug = decodeURIComponent(url.pathname.slice("/api/admin/docs/".length));
    const result = deleteDoc(slug);
    if (!result.ok) {
      sendJson(res, 404, { error: "Document not found." });
      return;
    }
    sendJson(res, 200, { ok: true, deleted: slug, docs: result.docs });
    return;
  }

  // 5g-ii. Authenticated user search for direct messaging (never exposes email, passwordHash, or tier)
  if (url.pathname === "/api/users/search" && req.method === "GET") {
    const sessionRes = getAuthSession(reqHeaders);
    const sessionUser =
      sessionRes.status === 200 && sessionRes.body.authenticated
        ? (sessionRes.body.user as { id?: string } | undefined)
        : undefined;
    if (!sessionUser?.id) {
      sendJson(res, 401, { error: "Sign in to search users." });
      return;
    }
    const q = url.searchParams.get("q") || "";
    sendJson(
      res,
      200,
      { users: searchPublicUsers(q, sessionUser.id) },
      { "Cache-Control": "no-store" },
    );
    return;
  }

  // 5g-iii. Direct messages API (GET list or ?with=<userId> thread, POST send)
  if (url.pathname === "/api/messages") {
    const sessionRes = getAuthSession(reqHeaders);
    const sessionUser =
      sessionRes.status === 200 && sessionRes.body.authenticated
        ? (sessionRes.body.user as { id?: string } | undefined)
        : undefined;
    if (!sessionUser?.id) {
      req.resume();
      sendJson(res, 401, { error: "Sign in to use messages." });
      return;
    }
    if (req.method === "GET") {
      const peerId = (url.searchParams.get("with") || "").trim();
      if (peerId) {
        const thread = getThreadMessages(sessionUser.id, peerId);
        if (!thread) {
          sendJson(res, 404, { error: "User not found." });
          return;
        }
        sendJson(res, 200, thread, { "Cache-Control": "no-store" });
        return;
      }
      sendJson(res, 200, listUserConversations(sessionUser.id), { "Cache-Control": "no-store" });
      return;
    }
    if (req.method === "POST") {
      if (!isSameOriginRequest(reqHeaders)) {
        req.resume();
        sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
        return;
      }
      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const toUserId = typeof body.toUserId === "string" ? body.toUserId.trim() : "";
          const text = typeof body.text === "string" ? body.text : "";
          const result = sendDirectMessage(sessionUser.id!, toUserId, text);
          if (!result.ok) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          // Notify barron/admin via email on incoming DMs (best-effort, non-blocking)
          const recipient = loadUsers().find((u) => u.id === toUserId);
          if (recipient && (recipient.role === "admin" || recipient.username.toLowerCase() === "barron")) {
            const sender = loadUsers().find((u) => u.id === sessionUser.id);
            const notifyTo =
              recipient.email?.trim() || process.env.CONTACT_EMAIL?.trim() || "barron47@proton.me";
            void sendDirectMessageEmail({
              toEmail: notifyTo,
              fromUsername: sender?.username || "someone",
              message: result.message.text,
            });
          }
          sendJson(res, 201, { ok: true, message: result.message });
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
  }

  // 5h. Public user profile API (never exposes email, passwordHash, or tier)
  if (url.pathname.startsWith("/api/users/") && req.method === "GET") {
    const username = decodeURIComponent(url.pathname.slice("/api/users/".length));
    const result = handleGetPublicProfile(username);
    sendJson(res, result.status, result.body, { "Cache-Control": "no-store" });
    return;
  }

  // 5k-admin. Admin barronGPT config (GET / PUT, persisted to data/barrongpt-config.json)
  if (url.pathname === "/api/admin/barrongpt") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    if (req.method === "GET") {
      sendJson(res, 200, { config: loadBarronGptConfig() }, { "Cache-Control": "no-store" });
      return;
    }
    if (req.method === "PUT") {
      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const config = saveBarronGptConfig(body);
          sendJson(res, 200, { ok: true, config }, { "Cache-Control": "no-store" });
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
  }

  // 5k. barronGPT status + reply endpoint (Ollama only; returns 503 when disabled/offline)
  if (url.pathname === "/api/barrongpt" && req.method === "GET") {
    void checkBarronGptAvailable()
      .then((available) => sendJson(res, 200, { available }, { "Cache-Control": "no-store" }))
      .catch(() => sendJson(res, 200, { available: false }, { "Cache-Control": "no-store" }));
    return;
  }

  if (url.pathname === "/api/barrongpt" && req.method === "POST") {
    if (!isSameOriginRequest(reqHeaders)) {
      req.resume();
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    const sessionRes = getAuthSession(reqHeaders);
    if (sessionRes.status !== 200 || !sessionRes.body.authenticated) {
      req.resume();
      sendJson(res, 401, { error: "Sign in with a T1 account to use barronGPT." });
      return;
    }
    void readRequestBody(req, 24 * 1024)
      .then(async (buf) => {
        const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
        const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 600) : "";
        if (!prompt) {
          sendJson(res, 400, { error: "Enter a prompt." });
          return;
        }
        const history = Array.isArray(body.history)
          ? (body.history as Array<{ role: "user" | "assistant"; content: string }>)
          : [];
        const result = await generateBarronReplyAsync(prompt, history);
        if (!result.ok) {
          sendJson(res, result.status, { error: result.error }, { "Cache-Control": "no-store" });
          return;
        }
        sendJson(
          res,
          200,
          { reply: result.reply, engine: result.engine, model: result.model },
          { "Cache-Control": "no-store" },
        );
      })
      .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
    return;
  }

  // 5i. Feature request web form (persists to data/feature-requests.json + emails via Resend)
  if (url.pathname === "/api/feature-request" && req.method === "POST") {
    if (!isSameOriginRequest(reqHeaders)) {
      req.resume();
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    const clientIp = extractClientIp(reqHeaders);
    if (!checkFeatureRequestRateLimit(clientIp)) {
      req.resume();
      sendJson(res, 429, { error: "Too many submissions. Please wait a bit before sending another." });
      return;
    }
    const sessionRes = getAuthSession(reqHeaders);
    const sessionUser =
      sessionRes.status === 200 && sessionRes.body.authenticated
        ? (sessionRes.body.user as { username?: string } | undefined)
        : undefined;
    if (!sessionUser?.username) {
      req.resume();
      sendJson(res, 401, { error: "Please sign in to submit a feature request." });
      return;
    }

    void readRequestBody(req, 32 * 1024)
      .then(async (buf) => {
        const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
        const email = typeof body.email === "string" ? body.email.trim().slice(0, 120) : "";
        const message = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";

        if (message.length < 5) {
          sendJson(res, 400, { error: "Please enter at least 5 characters." });
          return;
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          sendJson(res, 400, { error: "Enter a valid email address or leave it blank." });
          return;
        }

        const record = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: sessionUser.username,
          email: email || null,
          username: sessionUser.username,
          message,
          createdAt: new Date().toISOString(),
        };

        // Always persist locally so no request is ever lost even if email isn't configured
        const reqFile = path.join(resolveStorageDirs().dataDir, "feature-requests.json");
        try {
          let existing: unknown[] = [];
          try {
            const parsed = JSON.parse(fs.readFileSync(reqFile, "utf8"));
            if (Array.isArray(parsed)) existing = parsed;
          } catch {
            existing = [];
          }
          fs.mkdirSync(path.dirname(reqFile), { recursive: true });
          fs.writeFileSync(reqFile, JSON.stringify([record, ...existing].slice(0, 500), null, 2) + "\n", "utf8");
        } catch {
          // Continue to email delivery
        }

        const mailed = await sendFeatureRequestEmail({
          name: record.name,
          replyTo: record.email,
          username: record.username,
          message: record.message,
        });
        sendJson(res, 201, { ok: true, emailed: mailed.ok });
      })
      .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
    return;
  }

  // 4b. Admin-only IPTV backend source config (credentials never leave server)
  if (url.pathname === "/api/admin/iptv") {
    if (req.method === "GET") {
      const auth = authorizeAdminRole(reqHeaders);
      if (!auth.ok) {
        sendJson(res, auth.status, { error: auth.error });
        return;
      }
      sendJson(res, 200, getPublicIptvConfigStatus(), { "Cache-Control": "no-store" });
      return;
    }

    if (req.method === "POST") {
      const auth = authorizeAdminMutation(reqHeaders);
      if (!auth.ok) {
        req.resume();
        sendJson(res, auth.status, { error: auth.error });
        return;
      }
      void readRequestBody(req)
        .then((buf) => {
          const body = JSON.parse(buf.toString("utf8")) as {
            mode?: "xtream" | "m3u";
            server?: string;
            username?: string;
            password?: string;
            playlistUrl?: string;
          };
          if (body.mode === "m3u") {
            const status = saveIptvConfig({
              mode: "m3u",
              playlistUrl: String(body.playlistUrl ?? ""),
            });
            sendJson(res, 200, status);
            return;
          }
          const status = saveIptvConfig({
            mode: "xtream",
            server: String(body.server ?? ""),
            username: String(body.username ?? ""),
            password: String(body.password ?? ""),
          });
          sendJson(res, 200, status);
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Invalid configuration.";
          sendJson(res, 400, { error: msg });
        });
      return;
    }

    if (req.method === "DELETE") {
      const auth = authorizeAdminMutation(reqHeaders);
      if (!auth.ok) {
        sendJson(res, auth.status, { error: auth.error });
        return;
      }
      clearIptvConfig();
      sendJson(res, 200, getPublicIptvConfigStatus());
      return;
    }
  }

  if (url.pathname === "/api/admin/iptv/catalog" && req.method === "GET") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    const refresh = url.searchParams.get("refresh") === "1";
    void getPublicCatalog(refresh)
      .then((catalog) => {
        sendJson(
          res,
          200,
          { ...catalog, pinnedChannel: getPinnedChannel() },
          { "Cache-Control": "no-store" },
        );
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : "Unable to load channels.";
        sendJson(res, 502, { error: msg, configured: true });
      });
    return;
  }

  if (url.pathname === "/api/admin/iptv/epg" && req.method === "GET") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    const channelId = url.searchParams.get("channelId")?.trim() ?? "";
    if (!channelId) {
      sendJson(res, 400, { error: "Missing channelId." });
      return;
    }
    void getChannelEpg(channelId)
      .then((epg) => {
        sendJson(res, 200, epg, { "Cache-Control": "no-store" });
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : "Unable to load program info.";
        sendJson(res, 502, { error: msg });
      });
    return;
  }

  if (url.pathname === "/api/admin/iptv/channel") {
    if (req.method === "GET") {
      const auth = authorizeAdminRole(reqHeaders);
      if (!auth.ok) {
        sendJson(res, auth.status, { error: auth.error });
        return;
      }
      sendJson(
        res,
        200,
        { pinnedChannel: getPinnedChannel(), hub: getActiveHubState() },
        { "Cache-Control": "no-store" },
      );
      return;
    }
    if (req.method === "POST") {
      const auth = authorizeAdminMutation(reqHeaders);
      if (!auth.ok) {
        req.resume();
        sendJson(res, auth.status, { error: auth.error });
        return;
      }
      void readRequestBody(req)
        .then(async (buf) => {
          const body = JSON.parse(buf.toString("utf8")) as { channelId?: string | null };
          const channelId = String(body.channelId ?? "").trim();
          if (!channelId) {
            clearPinnedChannel();
            sendJson(res, 200, { ok: true, pinnedChannel: null, hub: getActiveHubState() });
            return;
          }
          const pinnedChannel = await setPinnedChannel(channelId);
          sendJson(res, 200, { ok: true, pinnedChannel, hub: getActiveHubState() });
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Unable to set channel.";
          sendJson(res, 400, { error: msg });
        });
      return;
    }
    if (req.method === "DELETE") {
      const auth = authorizeAdminMutation(reqHeaders);
      if (!auth.ok) {
        sendJson(res, auth.status, { error: auth.error });
        return;
      }
      clearPinnedChannel();
      sendJson(res, 200, { ok: true, pinnedChannel: null, hub: getActiveHubState() });
      return;
    }
  }

  // 4c. Univision single-channel shared TV Hub (T2 verified gated, admin bypass)
  if (url.pathname.startsWith("/api/iptv/")) {
    if (!isSameOriginRequest(reqHeaders)) {
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    const sessionRes = getAuthSession(reqHeaders);
    const sessionUser =
      sessionRes.status === 200 && sessionRes.body.authenticated
        ? (sessionRes.body.user as { id?: string; role?: string } | undefined)
        : undefined;
    const localBypass = isLocalDevBypassAllowed(reqHeaders);
    const liveUser = sessionUser?.id ? findUserById(sessionUser.id) : undefined;
    const isAdmin = liveUser?.role === "admin" || sessionUser?.role === "admin" || localBypass;

    if (!sessionUser?.id && !localBypass) {
      sendJson(res, 401, {
        locked: true,
        reason: "signin_required",
        error: "Sign in to access Univision.",
      });
      return;
    }

    const isT2Verified =
      localBypass ||
      Boolean(
        liveUser &&
          inferUserTier(liveUser) === "t2" &&
          liveUser.email &&
          liveUser.emailVerified,
      );

    if (!isAdmin && !isT2Verified) {
      sendJson(res, 403, {
        locked: true,
        reason: "t2_required",
        isAdmin,
        error: "A verified Tier 2 account is required to access Univision.",
      });
      return;
    }

    if (url.pathname === "/api/iptv/catalog" && req.method === "GET") {
      if (!isAdmin) {
        sendJson(res, 403, { error: "Admin access required." });
        return;
      }
      const refresh = url.searchParams.get("refresh") === "1";
      void getPublicCatalog(refresh)
        .then((catalog) => {
          sendJson(
            res,
            200,
            { ...catalog, pinnedChannel: getPinnedChannel(), isAdmin },
            { "Cache-Control": "no-store" },
          );
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Unable to load channels.";
          sendJson(res, 502, { error: msg, configured: true, isAdmin });
        });
      return;
    }

    if (url.pathname === "/api/iptv/state" && req.method === "GET") {
      sendJson(res, 200, { ...getActiveHubState(), isAdmin }, { "Cache-Control": "no-store" });
      return;
    }

    if (url.pathname === "/api/iptv/quick-picks" && req.method === "GET") {
      if (!isAdmin) {
        sendJson(res, 403, { error: "Admin access required." });
        return;
      }
      void getAdminQuickPicks()
        .then((picks) => {
          sendJson(res, 200, { picks }, { "Cache-Control": "no-store" });
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Unable to load quick picks.";
          sendJson(res, 502, { error: msg });
        });
      return;
    }

    if (url.pathname === "/api/iptv/switch" && req.method === "POST") {
      if (!isAdmin) {
        req.resume();
        sendJson(res, 403, { error: "Admin access required." });
        return;
      }
      void readRequestBody(req)
        .then(async (buf) => {
          const body = buf.length
            ? (JSON.parse(buf.toString("utf8")) as { channelId?: string; clientId?: string })
            : {};
          const channelId = String(body.channelId ?? "").trim();
          const clientId = String(body.clientId ?? "").trim().slice(0, 64);
          if (!channelId) {
            sendJson(res, 400, { error: "Missing channelId." });
            return;
          }
          const pinnedChannel = await setPinnedChannel(channelId);
          const result = await tunePinnedHub(clientId);
          sendJson(res, 200, {
            ok: true,
            pinnedChannel,
            hub: result.ok ? result.hub : getActiveHubState(),
          });
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Unable to switch channel.";
          sendJson(res, 400, { error: msg });
        });
      return;
    }

    if (url.pathname === "/api/iptv/tune" && req.method === "POST") {
      void readRequestBody(req)
        .then(async (buf) => {
          const body = buf.length
            ? (JSON.parse(buf.toString("utf8")) as { clientId?: string })
            : {};
          const clientId = String(body.clientId ?? "").trim().slice(0, 64);
          const result = await tunePinnedHub(clientId);
          if (!result.ok) {
            sendJson(res, 404, { error: result.error, hub: getActiveHubState() });
            return;
          }
          sendJson(res, 200, { ok: true, hub: result.hub });
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Unable to tune channel.";
          sendJson(res, 502, { error: msg });
        });
      return;
    }

    if (url.pathname === "/api/iptv/leave" && req.method === "POST") {
      void readRequestBody(req)
        .then((buf) => {
          const body = JSON.parse(buf.toString("utf8")) as { clientId?: string };
          const hub = leaveHub(String(body.clientId ?? "").trim().slice(0, 64));
          sendJson(res, 200, { ok: true, hub });
        })
        .catch(() => sendJson(res, 200, { ok: true }));
      return;
    }

    if (url.pathname === "/api/iptv/hub/manifest.m3u8" && req.method === "GET") {
      const channelId = url.searchParams.get("channel")?.trim() ?? "";
      const clientId = url.searchParams.get("client")?.trim().slice(0, 64) ?? "";
      void getHubManifest(channelId, clientId)
        .then((manifest) => {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(manifest);
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Stream unavailable.";
          sendJson(res, 502, { error: msg });
        });
      return;
    }

    if (url.pathname === "/api/iptv/hub/seg" && req.method === "GET") {
      const token = url.searchParams.get("t")?.trim() ?? "";
      const clientId = url.searchParams.get("client")?.trim().slice(0, 64) ?? "";
      if (!token) {
        sendJson(res, 400, { error: "Missing segment token." });
        return;
      }
      void getHubSegment(token, clientId)
        .then((seg) => {
          res.statusCode = 200;
          res.setHeader("Content-Type", seg.contentType);
          res.setHeader("Cache-Control", seg.isPlaylist ? "no-store" : "private, max-age=10");
          res.end(seg.body);
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Segment unavailable.";
          sendJson(res, 502, { error: msg });
        });
      return;
    }
  }

  // 5. Admin shared content index (public GET, authenticated POST / DELETE)
  if (url.pathname === "/api/admin/index") {
    if (req.method === "GET") {
      const items = readServerIndex();
      sendJson(res, 200, { items, storage: "disk" }, { "Cache-Control": "no-store" });
      return;
    }

    if (req.method === "POST") {
      const auth = authorizeAdminMutation(reqHeaders);
      if (!auth.ok) {
        req.resume();
        sendJson(res, auth.status, { error: auth.error });
        return;
      }

      void readRequestBody(req)
        .then((buf) => {
          const item = JSON.parse(buf.toString("utf8")) as ContentItem;
          if (!item || typeof item.id !== "string") {
            sendJson(res, 400, { error: "Invalid content item." });
            return;
          }
          const normalizedItem = normalizeContentItem(item);
          const existing = readServerIndex() as Array<{ id?: string }>;
          const next = [normalizedItem, ...existing.filter((entry) => entry?.id !== item.id)];
          writeServerIndex(next);
          sendJson(res, 200, { item: normalizedItem, items: next });
        })
        .catch(() => {
          sendJson(res, 400, { error: "Invalid JSON body." });
        });
      return;
    }
  }

  if (url.pathname.startsWith("/api/admin/index/") && req.method === "DELETE") {
    const auth = authorizeAdminMutation(reqHeaders);
    if (!auth.ok) {
      sendJson(res, auth.status, { error: auth.error });
      return;
    }

    const id = decodeURIComponent(url.pathname.slice("/api/admin/index/".length));
    const existing = readServerIndex() as Array<{ id?: string }>;
    const next = existing.filter((entry) => entry?.id !== id);
    writeServerIndex(next);
    sendJson(res, 200, { deleted: id, items: next });
    return;
  }

  return next();
}
