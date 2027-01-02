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
import { getPublicShopListings, loadShopListings, saveShopListings } from "../app/lib/shop-store";
import {
  getLobbyStatus,
  joinLobby,
  leaveLobby,
  postLobbyEvent,
  syncLobby,
  type DmLobbyPose,
  type DmLobbySyncInput,
} from "../app/dm/engine/lobby-store";
import {
  evaluateGuess,
  isValidWordleDate,
  NORMALIZED_WORDLE_ANSWERS,
} from "../app/lib/wordle";
import { getServerDailyWordlePuzzle } from "../app/lib/wordle-server";
import { validateBeeGuess } from "../app/lib/spelling-bee";
import { getServerDailySpellingBeePuzzleAsync } from "../app/lib/spelling-bee-server";
import {
  checkCrosswordCells,
  isValidCrosswordDate,
  toPublicCrosswordPuzzle,
  type CrosswordDirection,
  type CrosswordVariant,
} from "../app/lib/crossword";
import { getServerDailyCrosswordPuzzle } from "../app/lib/crossword-server";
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
  handleAdminAssignUserRole,
  handleAdminCreateRole,
  handleAdminCreateUser,
  handleAdminDeleteRole,
  handleAdminDeleteUser,
  handleAdminListRoles,
  handleAdminListUsers,
  handleAdminRenameUser,
  handleAdminUpdateRole,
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
import { getRoleMap, toRoleBadge, type RoleBadgeData } from "../app/lib/roles-store";
import {
  clearIptvConfig,
  clearPinnedChannel,
  getActiveHubState,
  getQuickPicks,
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
import { getCanvasBackupDir, listCanvasBackups, readCanvasBackup, writeDailyCanvasBackup } from "../app/lib/canvas-backup";
import { restoreCanvasDocFromBackup } from "../app/lib/canvas-store";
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

interface GlobeNewsStory {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: string;
  country: string;
  coords: [number, number]; // [lng, lat]
  pubDate: string;
}

interface GlobeNewsCache {
  stories: GlobeNewsStory[];
  updatedAt: string;
  expiresAt: number;
}

const GLOBE_NEWS_TTL_MS = 15 * 60 * 1000;
const GLOBE_NEWS_MAX_STORIES = 16;
const GLOBE_NEWS_FEEDS = [
  { source: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { source: "NPR World", url: "https://feeds.npr.org/1004/rss.xml" },
] as const;

interface CountryGeoEntry {
  country: string;
  coords: [number, number]; // [lng, lat]
  patterns: RegExp[];
}

const GLOBE_COUNTRIES: CountryGeoEntry[] = [
  { country: "Ukraine", coords: [30.5234, 50.4501], patterns: [/\bukraine\b/i, /\bukrainian\b/i, /\bkyiv\b/i, /\bkiev\b/i, /\bkharkiv\b/i, /\bodesa\b/i, /\bodessa\b/i, /\bzelensky\b/i] },
  { country: "Russia", coords: [37.6173, 55.7558], patterns: [/\brussia\b/i, /\brussian\b/i, /\bmoscow\b/i, /\bkremlin\b/i, /\bputin\b/i, /\bst\.?\s*petersburg\b/i] },
  { country: "United States", coords: [-77.0369, 38.9072], patterns: [/\bunited states\b/i, /\bamerica\b/i, /\bamerican\b/i, /\bwashington\b/i, /\bnew york\b/i, /\blos angeles\b/i, /\bchicago\b/i, /\bwhite house\b/i, /\bpentagon\b/i, /\bU\.S\.A?\./, /\bUSA\b/] },
  { country: "United Kingdom", coords: [-0.1276, 51.5072], patterns: [/\bunited kingdom\b/i, /\bbritain\b/i, /\bbritish\b/i, /\blondon\b/i, /\bengland\b/i, /\bscotland\b/i, /\bwales\b/i, /\bdowning street\b/i, /\bUK\b/] },
  { country: "France", coords: [2.3522, 48.8566], patterns: [/\bfrance\b/i, /\bfrench\b/i, /\bparis\b/i, /\bmarseille\b/i, /\bmacron\b/i] },
  { country: "Germany", coords: [13.405, 52.52], patterns: [/\bgermany\b/i, /\bgerman\b/i, /\bberlin\b/i, /\bmunich\b/i, /\bfrankfurt\b/i, /\bhamburg\b/i] },
  { country: "Italy", coords: [12.4964, 41.9028], patterns: [/\bitaly\b/i, /\bitalian\b/i, /\brome\b/i, /\bmilan\b/i, /\bnaples\b/i, /\bvenice\b/i] },
  { country: "Spain", coords: [-3.7038, 40.4168], patterns: [/\bspain\b/i, /\bspanish\b/i, /\bmadrid\b/i, /\bbarcelona\b/i, /\bvalencia\b/i] },
  { country: "Poland", coords: [21.0122, 52.2297], patterns: [/\bpoland\b/i, /\bpolish\b/i, /\bwarsaw\b/i, /\bkrakow\b/i] },
  { country: "Netherlands", coords: [4.9041, 52.3676], patterns: [/\bnetherlands\b/i, /\bdutch\b/i, /\bamsterdam\b/i, /\bthe hague\b/i, /\brotterdam\b/i] },
  { country: "Belgium", coords: [4.3517, 50.8503], patterns: [/\bbelgium\b/i, /\bbelgian\b/i, /\bbrussels\b/i, /\bnato\b/i] },
  { country: "Sweden", coords: [18.0686, 59.3293], patterns: [/\bsweden\b/i, /\bswedish\b/i, /\bstockholm\b/i] },
  { country: "Norway", coords: [10.7522, 59.9139], patterns: [/\bnorway\b/i, /\bnorwegian\b/i, /\boslo\b/i] },
  { country: "Finland", coords: [24.9384, 60.1699], patterns: [/\bfinland\b/i, /\bfinnish\b/i, /\bhelsinki\b/i] },
  { country: "Denmark", coords: [12.5683, 55.6761], patterns: [/\bdenmark\b/i, /\bdanish\b/i, /\bcopenhagen\b/i, /\bgreenland\b/i] },
  { country: "Switzerland", coords: [7.4474, 46.948], patterns: [/\bswitzerland\b/i, /\bswiss\b/i, /\bgeneva\b/i, /\bzurich\b/i, /\bbern\b/i] },
  { country: "Greece", coords: [23.7275, 37.9838], patterns: [/\bgreece\b/i, /\bgreek\b/i, /\bathens\b/i] },
  { country: "Portugal", coords: [-9.1393, 38.7223], patterns: [/\bportugal\b/i, /\bportuguese\b/i, /\blisbon\b/i] },
  { country: "Hungary", coords: [19.0402, 47.4979], patterns: [/\bhungary\b/i, /\bhungarian\b/i, /\bbudapest\b/i, /\borban\b/i] },
  { country: "Turkey", coords: [32.8597, 39.9334], patterns: [/\bturkey\b/i, /\bturkiye\b/i, /\bturkish\b/i, /\bankara\b/i, /\bistanbul\b/i, /\berdogan\b/i] },
  { country: "Israel", coords: [35.2137, 31.7683], patterns: [/\bisrael\b/i, /\bisraeli\b/i, /\bjerusalem\b/i, /\btel aviv\b/i, /\bnetanyahu\b/i] },
  { country: "Palestine", coords: [34.4668, 31.5017], patterns: [/\bgaza\b/i, /\bpalestin\w*\b/i, /\bwest bank\b/i, /\bhamas\b/i, /\brafah\b/i] },
  { country: "Lebanon", coords: [35.5018, 33.8938], patterns: [/\blebanon\b/i, /\blebanese\b/i, /\bbeirut\b/i, /\bhezbollah\b/i] },
  { country: "Syria", coords: [36.2765, 33.5138], patterns: [/\bsyria\b/i, /\bsyrian\b/i, /\bdamascus\b/i, /\baleppo\b/i] },
  { country: "Iran", coords: [51.389, 35.6892], patterns: [/\biran\b/i, /\biranian\b/i, /\btehran\b/i] },
  { country: "Iraq", coords: [44.3661, 33.3152], patterns: [/\biraq\b/i, /\biraqi\b/i, /\bbaghdad\b/i] },
  { country: "Saudi Arabia", coords: [46.6753, 24.7136], patterns: [/\bsaudi\b/i, /\briyadh\b/i, /\bjeddah\b/i] },
  { country: "UAE", coords: [55.2708, 25.2048], patterns: [/\bunited arab emirates\b/i, /\bdubai\b/i, /\babu dhabi\b/i, /\bUAE\b/] },
  { country: "Yemen", coords: [44.2067, 15.3694], patterns: [/\byemen\b/i, /\byemeni\b/i, /\bhouthi\w*\b/i, /\bsanaa\b/i] },
  { country: "Egypt", coords: [31.2357, 30.0444], patterns: [/\begypt\b/i, /\begyptian\b/i, /\bcairo\b/i, /\bsuez\b/i] },
  { country: "Sudan", coords: [32.5599, 15.5007], patterns: [/\bsudan\b/i, /\bsudanese\b/i, /\bkhartoum\b/i, /\bdarfur\b/i] },
  { country: "South Africa", coords: [28.0473, -26.2041], patterns: [/\bsouth africa\b/i, /\bjohannesburg\b/i, /\bcape town\b/i, /\bpretoria\b/i] },
  { country: "Nigeria", coords: [7.4951, 9.0579], patterns: [/\bnigeria\b/i, /\bnigerian\b/i, /\blagos\b/i, /\babuja\b/i] },
  { country: "Kenya", coords: [36.8219, -1.2921], patterns: [/\bkenya\b/i, /\bkenyan\b/i, /\bnairobi\b/i] },
  { country: "Ethiopia", coords: [38.7578, 9.032], patterns: [/\bethiopia\b/i, /\bethiopian\b/i, /\baddis ababa\b/i] },
  { country: "DR Congo", coords: [15.2663, -4.4419], patterns: [/\bdr congo\b/i, /\bdemocratic republic of (?:the )?congo\b/i, /\bkinshasa\b/i, /\bcongo\b/i] },
  { country: "Morocco", coords: [-6.8498, 34.0209], patterns: [/\bmorocco\b/i, /\bmoroccan\b/i, /\brabat\b/i, /\bcasablanca\b/i] },
  { country: "China", coords: [116.4074, 39.9042], patterns: [/\bchina\b/i, /\bchinese\b/i, /\bbeijing\b/i, /\bshanghai\b/i, /\bhong kong\b/i, /\bxi jinping\b/i] },
  { country: "Taiwan", coords: [121.5654, 25.033], patterns: [/\btaiwan\b/i, /\btaiwanese\b/i, /\btaipei\b/i] },
  { country: "Japan", coords: [139.6917, 35.6895], patterns: [/\bjapan\b/i, /\bjapanese\b/i, /\btokyo\b/i, /\bosaka\b/i] },
  { country: "South Korea", coords: [126.978, 37.5665], patterns: [/\bsouth korea\b/i, /\bseoul\b/i, /\bkorean\b/i] },
  { country: "North Korea", coords: [125.7625, 39.0392], patterns: [/\bnorth korea\b/i, /\bpyongyang\b/i, /\bkim jong\b/i] },
  { country: "India", coords: [77.209, 28.6139], patterns: [/\bindia\b/i, /\bindian\b/i, /\bnew delhi\b/i, /\bdelhi\b/i, /\bmumbai\b/i, /\bmodi\b/i] },
  { country: "Pakistan", coords: [73.0479, 33.6844], patterns: [/\bpakistan\b/i, /\bpakistani\b/i, /\bislamabad\b/i, /\bkarachi\b/i, /\blahore\b/i] },
  { country: "Afghanistan", coords: [69.2075, 34.5553], patterns: [/\bafghanistan\b/i, /\bafghan\b/i, /\bkabul\b/i, /\btaliban\b/i] },
  { country: "Indonesia", coords: [106.8456, -6.2088], patterns: [/\bindonesia\b/i, /\bindonesian\b/i, /\bjakarta\b/i, /\bbali\b/i] },
  { country: "Philippines", coords: [120.9842, 14.5995], patterns: [/\bphilippines\b/i, /\bphilippine\b/i, /\bfilipino\b/i, /\bmanila\b/i] },
  { country: "Vietnam", coords: [105.8342, 21.0278], patterns: [/\bvietnam\b/i, /\bvietnamese\b/i, /\bhanoi\b/i, /\bho chi minh\b/i] },
  { country: "Thailand", coords: [100.5018, 13.7563], patterns: [/\bthailand\b/i, /\bthai\b/i, /\bbangkok\b/i] },
  { country: "Myanmar", coords: [96.1951, 16.8661], patterns: [/\bmyanmar\b/i, /\bburma\b/i, /\byangon\b/i] },
  { country: "Australia", coords: [149.13, -35.2809], patterns: [/\baustralia\b/i, /\baustralian\b/i, /\bsydney\b/i, /\bmelbourne\b/i, /\bcanberra\b/i] },
  { country: "New Zealand", coords: [174.7762, -41.2865], patterns: [/\bnew zealand\b/i, /\bauckland\b/i, /\bwellington\b/i] },
  { country: "Canada", coords: [-75.6972, 45.4215], patterns: [/\bcanada\b/i, /\bcanadian\b/i, /\bottawa\b/i, /\btoronto\b/i, /\bvancouver\b/i, /\bmontreal\b/i] },
  { country: "Mexico", coords: [-99.1332, 19.4326], patterns: [/\bmexico\b/i, /\bmexican\b/i, /\bmexico city\b/i] },
  { country: "Brazil", coords: [-47.8825, -15.7975], patterns: [/\bbrazil\b/i, /\bbrazilian\b/i, /\bbrasilia\b/i, /\brio de janeiro\b/i, /\bsao paulo\b/i, /\blula\b/i] },
  { country: "Argentina", coords: [-58.3816, -34.6037], patterns: [/\bargentina\b/i, /\bargentine\b/i, /\bbuenos aires\b/i, /\bmilei\b/i] },
  { country: "Colombia", coords: [-74.0721, 4.711], patterns: [/\bcolombia\b/i, /\bcolombian\b/i, /\bbogota\b/i] },
  { country: "Venezuela", coords: [-66.9036, 10.4806], patterns: [/\bvenezuela\b/i, /\bvenezuelan\b/i, /\bcaracas\b/i, /\bmaduro\b/i] },
  { country: "Cuba", coords: [-82.3666, 23.1136], patterns: [/\bcuba\b/i, /\bcuban\b/i, /\bhavana\b/i] },
  { country: "Haiti", coords: [-72.3074, 18.5944], patterns: [/\bhaiti\b/i, /\bhaitian\b/i, /\bport-au-prince\b/i] },
  { country: "Chile", coords: [-70.6693, -33.4489], patterns: [/\bchile\b/i, /\bchilean\b/i, /\bsantiago\b/i] },
];

let globeNewsCache: GlobeNewsCache | null = null;
let globeNewsInflight: Promise<GlobeNewsCache> | null = null;

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function stripHtmlAndTrim(input: string, maxLen: number): string {
  const cleaned = decodeXmlEntities(input)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${(lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trimEnd()}…`;
}

function extractXmlTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = re.exec(block);
  return match ? match[1] : "";
}

function matchCountryForStory(title: string, summary: string): CountryGeoEntry | null {
  for (const entry of GLOBE_COUNTRIES) {
    if (entry.patterns.some((re) => re.test(title))) {
      return entry;
    }
  }
  for (const entry of GLOBE_COUNTRIES) {
    if (entry.patterns.some((re) => re.test(summary))) {
      return entry;
    }
  }
  return null;
}

function parseRssFeedItems(xml: string, source: string): GlobeNewsStory[] {
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
  const stories: GlobeNewsStory[] = [];
  for (const item of itemMatches) {
    const title = stripHtmlAndTrim(extractXmlTag(item, "title"), 140);
    const rawLink = decodeXmlEntities(extractXmlTag(item, "link")).trim();
    if (!title || !/^https?:\/\//i.test(rawLink)) continue;

    const summary = stripHtmlAndTrim(extractXmlTag(item, "description"), 165);
    const rawDate = decodeXmlEntities(extractXmlTag(item, "pubDate")).trim();
    const parsedDate = rawDate ? Date.parse(rawDate) : Number.NaN;
    const pubDate = Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : "";

    const matched = matchCountryForStory(title, summary);
    if (!matched) continue;

    stories.push({
      id: `${matched.country.toLowerCase().replace(/\s+/g, "-")}-${stories.length}-${Math.abs(
        rawLink.split("").reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 0),
      ).toString(36)}`,
      title,
      summary: summary || `Latest dispatch from ${source}.`,
      link: rawLink,
      source,
      country: matched.country,
      coords: matched.coords,
      pubDate,
    });
  }
  return stories;
}

async function fetchGlobeNewsFresh(): Promise<GlobeNewsCache> {
  const settled = await Promise.allSettled(
    GLOBE_NEWS_FEEDS.map(async (feed) => {
      const resp = await fetch(feed.url, {
        signal: AbortSignal.timeout(7000),
        headers: {
          "User-Agent": "barron47-globe-news/1.0",
          Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        },
      });
      if (!resp.ok) {
        throw new Error(`${feed.source} HTTP ${resp.status}`);
      }
      const xml = await resp.text();
      return parseRssFeedItems(xml, feed.source);
    }),
  );

  const collected: GlobeNewsStory[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") {
      collected.push(...result.value);
    }
  }

  collected.sort((a, b) => {
    const ta = a.pubDate ? Date.parse(a.pubDate) : 0;
    const tb = b.pubDate ? Date.parse(b.pubDate) : 0;
    return tb - ta;
  });

  const seenCountries = new Set<string>();
  const deduped: GlobeNewsStory[] = [];
  for (const story of collected) {
    if (seenCountries.has(story.country)) continue;
    seenCountries.add(story.country);
    deduped.push(story);
    if (deduped.length >= GLOBE_NEWS_MAX_STORIES) break;
  }

  if (deduped.length === 0 && globeNewsCache && globeNewsCache.stories.length > 0) {
    return {
      ...globeNewsCache,
      expiresAt: Date.now() + 2 * 60 * 1000,
    };
  }

  const next: GlobeNewsCache = {
    stories: deduped,
    updatedAt: new Date().toISOString(),
    expiresAt: Date.now() + GLOBE_NEWS_TTL_MS,
  };
  globeNewsCache = next;
  return next;
}

async function getGlobeNews(): Promise<{ cache: GlobeNewsCache; cached: boolean }> {
  const now = Date.now();
  if (globeNewsCache && now < globeNewsCache.expiresAt) {
    return { cache: globeNewsCache, cached: true };
  }
  if (!globeNewsInflight) {
    globeNewsInflight = fetchGlobeNewsFresh().finally(() => {
      globeNewsInflight = null;
    });
  }
  const cache = await globeNewsInflight;
  return { cache, cached: false };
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
        const fileUrl = `/api/admin/uploads/${encodeURIComponent(filename)}`;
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

  // 5b-crossword. Daily Cartesian Crossword & Mini API (refreshes daily at 12:00 PM CST / 18:00 UTC)
  if (url.pathname === "/api/crossword/today" && req.method === "GET") {
    const rawVariant = url.searchParams.get("variant");
    const variant: CrosswordVariant = rawVariant === "mini" ? "mini" : "crossword";
    const requestedDate = url.searchParams.get("date");
    const safeDate =
      requestedDate && isValidCrosswordDate(requestedDate) ? requestedDate : undefined;
    void getServerDailyCrosswordPuzzle(variant, safeDate)
      .then((selected) => sendJson(res, 200, toPublicCrosswordPuzzle(variant, safeDate, selected), {
        "Cache-Control": "no-store",
      }))
      .catch(() => sendJson(res, 503, { error: "Crossword temporarily unavailable." }));
    return;
  }

  if (url.pathname === "/api/crossword/check" && req.method === "POST") {
    if (!isSameOriginRequest(reqHeaders)) {
      req.resume();
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    void readRequestBody(req, 32 * 1024)
      .then(async (buf) => {
        const body = JSON.parse(buf.toString("utf8") || "{}") as {
          variant?: unknown;
          date?: unknown;
          puzzleId?: unknown;
          mode?: unknown;
          cells?: unknown;
          clueNumber?: unknown;
          direction?: unknown;
          row?: unknown;
          col?: unknown;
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
          body.mode === "reveal-letter"
            ? body.mode
            : body.mode === undefined ? "puzzle" : null;
        if (!mode) {
          sendJson(res, 400, { error: "Invalid crossword check mode." });
          return;
        }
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
        const { puzzle } = await getServerDailyCrosswordPuzzle(variant, safeDate);
        if (typeof body.puzzleId === "string" && body.puzzleId !== puzzle.id) {
          sendJson(res, 409, { error: "The puzzle has changed. Reload the crossword." });
          return;
        }
        const targetCell = typeof body.row === "number" && typeof body.col === "number" &&
          Number.isInteger(body.row) && Number.isInteger(body.col)
          ? { row: body.row, col: body.col } : undefined;
        if (mode === "reveal-letter" && (!targetCell || !puzzle.grid[targetCell.row]?.[targetCell.col] || puzzle.grid[targetCell.row][targetCell.col] === "#")) {
          sendJson(res, 400, { error: "Select a valid crossword square." });
          return;
        }
        const result = checkCrosswordCells(
          puzzle,
          userCells,
          mode,
          clueNumber ? { number: clueNumber, direction } : undefined,
          targetCell,
        );
        sendJson(res, 200, result, { "Cache-Control": "no-store" });
      })
      .catch(() => sendJson(res, 400, { error: "Invalid request body." }));
    return;
  }

  // 5b-wordle. Daily Wordle API (NYT v2 synced at midnight America/Chicago; fallback to deterministic word; never leaks answer)
  if (url.pathname === "/api/wordle/today" && req.method === "GET") {
    const requestedDate = url.searchParams.get("date");
    void getServerDailyWordlePuzzle(requestedDate && isValidWordleDate(requestedDate) ? requestedDate : undefined)
      .then((puzzle) => {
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
      })
      .catch(() => sendJson(res, 500, { error: "Could not load daily Wordle puzzle." }));
    return;
  }

  if (url.pathname === "/api/wordle/guess" && req.method === "POST") {
    if (!isSameOriginRequest(reqHeaders)) {
      req.resume();
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    void readRequestBody(req, 4 * 1024)
      .then(async (buf) => {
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
        const puzzle = await getServerDailyWordlePuzzle(dateParam);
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

  // 5b-spelling-bee. Daily Spelling Bee API (NYT synced at midnight America/Chicago; fallback to 365-puzzle bank; never leaks word list)
  if (url.pathname === "/api/spelling-bee/today" && req.method === "GET") {
    const requestedDate = url.searchParams.get("date");
    void getServerDailySpellingBeePuzzleAsync(
      requestedDate && isValidWordleDate(requestedDate) ? requestedDate : undefined,
    )
      .then((puzzle) => {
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
      })
      .catch(() => sendJson(res, 500, { error: "Could not load daily Spelling Bee puzzle." }));
    return;
  }

  if (url.pathname === "/api/spelling-bee/guess" && req.method === "POST") {
    if (!isSameOriginRequest(reqHeaders)) {
      req.resume();
      sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
      return;
    }
    void readRequestBody(req, 4 * 1024)
      .then(async (buf) => {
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
        const puzzle = await getServerDailySpellingBeePuzzleAsync(dateParam);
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

  // 5b-shop. Dev-only barron47 Shop storefront & Admin listing management
  if (url.pathname === "/api/shop" && req.method === "GET") {
    const authRes = getAuthSession(reqHeaders);
    const userObj =
      authRes.status === 200 && authRes.body.authenticated
        ? (authRes.body.user as { role?: string } | undefined)
        : undefined;
    const devCookie = /(?:^|;\s*)barron47_dev_mode=1(?:;|$)/.test(reqHeaders.cookie || "");
    const devMode = Boolean(userObj?.role === "admin" && devCookie);
    if (!devMode) {
      sendJson(res, 403, { error: "Shop is currently in dev preview." }, { "Cache-Control": "no-store" });
      return;
    }
    sendJson(res, 200, { listings: getPublicShopListings() }, { "Cache-Control": "no-store" });
    return;
  }

  if (url.pathname === "/api/admin/shop") {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    if (req.method === "GET") {
      sendJson(res, 200, { listings: loadShopListings() }, { "Cache-Control": "no-store" });
      return;
    }
    if (req.method === "PUT") {
      if (!isSameOriginRequest(reqHeaders)) {
        req.resume();
        sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
        return;
      }
      void readRequestBody(req, 128 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as { listings?: unknown }) : {};
          const listings = saveShopListings(body.listings);
          sendJson(res, 200, { ok: true, listings }, { "Cache-Control": "no-store" });
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
  }

  // 5b-showcard. Public & Admin Showcard widget configuration
  if (url.pathname === "/api/showcard" && req.method === "GET") {
    const devCookie = /(?:^|;\s*)barron47_dev_mode=1(?:;|$)/.test(reqHeaders.cookie || "");
    const devMode = devCookie && authorizeAdminRole(reqHeaders).ok;
    sendJson(res, 200, { slides: getPublicShowcardSlides(devMode) }, { "Cache-Control": "no-store" });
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
          if ("customRoleId" in body && !("username" in body)) {
            const result = handleAdminAssignUserRole(id, body);
            sendJson(res, result.status, result.body);
            return;
          }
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

  // 5b-roles. Admin custom display role management
  if (url.pathname === "/api/admin/roles" || url.pathname.startsWith("/api/admin/roles/")) {
    const auth = authorizeAdminRole(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }
    if (url.pathname === "/api/admin/roles" && req.method === "GET") {
      const result = handleAdminListRoles();
      sendJson(res, result.status, result.body, { "Cache-Control": "no-store" });
      return;
    }
    if (url.pathname === "/api/admin/roles" && req.method === "POST") {
      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const result = handleAdminCreateRole(body);
          sendJson(res, result.status, result.body);
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
    if (url.pathname.startsWith("/api/admin/roles/") && req.method === "PATCH") {
      const id = decodeURIComponent(url.pathname.slice("/api/admin/roles/".length));
      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as Record<string, unknown>) : {};
          const result = handleAdminUpdateRole(id, body);
          sendJson(res, result.status, result.body);
        })
        .catch(() => sendJson(res, 400, { error: "Invalid JSON body." }));
      return;
    }
    if (url.pathname.startsWith("/api/admin/roles/") && req.method === "DELETE") {
      const id = decodeURIComponent(url.pathname.slice("/api/admin/roles/".length));
      const result = handleAdminDeleteRole(id);
      sendJson(res, result.status, result.body);
      return;
    }
  }

  // 5d. Admin Canvas daily backups (list, manual snapshot, restore)
  if (url.pathname === "/api/admin/canvas-backups") {
    const auth = authorizeAdminMutation(reqHeaders);
    if (!auth.ok) {
      req.resume();
      sendJson(res, auth.status, { error: auth.error });
      return;
    }

    const backupDir = getCanvasBackupDir();
    if (req.method === "GET") {
      try {
        const current = getCanvasDelta(0);
        sendJson(
          res,
          200,
          { strokeCount: current.strokes.length, backupDir, backups: listCanvasBackups(backupDir) },
          { "Cache-Control": "no-store" },
        );
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : "Could not inspect canvas backups." });
      }
      return;
    }

    if (req.method === "POST") {
      void readRequestBody(req)
        .then((buf) => {
          const body = buf.length ? (JSON.parse(buf.toString("utf8")) as { action?: string; filename?: string }) : {};
          if (body.action === "restore" && typeof body.filename === "string") {
            const doc = readCanvasBackup(backupDir, body.filename);
            if (!doc) {
              sendJson(res, 404, { error: "Backup file not found or invalid." });
              return;
            }
            const restored = restoreCanvasDocFromBackup(doc);
            sendJson(res, 200, {
              ok: true,
              strokeCount: restored.count,
              backupDir,
              backups: listCanvasBackups(backupDir),
            });
            return;
          }
          const current = getCanvasDelta(0);
          const result = writeDailyCanvasBackup(backupDir, current, { force: true });
          sendJson(res, 200, {
            ok: true,
            strokeCount: current.strokes.length,
            backupFile: result.filename,
            backupDir,
            backups: listCanvasBackups(backupDir),
          });
        })
        .catch((err) => {
          sendJson(res, 400, { error: err instanceof Error ? err.message : "Canvas backup action failed." });
        });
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
      const roleMap = getRoleMap();
      const map = new Map<
        string,
        { color: string | null; avatarUrl: string | null; flag: string | null; customRole: RoleBadgeData | null }
      >();
      for (const u of users) {
        if (u.username) {
          map.set(u.username.toLowerCase(), {
            color: u.color || null,
            avatarUrl: u.avatarUrl || null,
            flag: u.flag || null,
            customRole: u.customRoleId ? toRoleBadge(roleMap.get(u.customRoleId)) : null,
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
          customRole: prof?.customRole || null,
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
      sendJson(res, result.status, { error: result.error });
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
        const kind = body.kind === "bug" ? "bug" : "feature";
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
          kind,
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
          name: kind === "bug" ? `${record.name} [Bug Report]` : record.name,
          replyTo: record.email,
          username: record.username,
          message: kind === "bug" ? `[BUG REPORT]\n${record.message}` : record.message,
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
      void getQuickPicks()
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
          const picks = await getQuickPicks();
          if (!picks.some((pick) => pick.channelId === channelId)) {
            sendJson(res, 403, { error: "Choose a channel from the quick picks." });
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

  // 4b. Constant Strike 2 public deathmatch lobby (pure in-memory, same-origin HTTP JSON)
  if (url.pathname === "/api/dm/lobby/status" && req.method === "GET") {
    sendJson(res, 200, getLobbyStatus() as unknown as Record<string, unknown>, {
      "Cache-Control": "no-store",
    });
    return;
  }

  if (url.pathname.startsWith("/api/dm/lobby/") && req.method === "POST") {
    if (!isSameOriginRequest(reqHeaders)) {
      req.resume();
      sendJson(res, 403, { ok: false, error: "Forbidden cross-origin request." });
      return;
    }

    if (url.pathname === "/api/dm/lobby/join") {
      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length
            ? (JSON.parse(buf.toString("utf8")) as {
                name?: string;
                existingId?: string;
                existingToken?: string;
                pose?: Partial<DmLobbyPose>;
              })
            : {};
          const sessionRes = getAuthSession(reqHeaders);
          const sessionUser =
            sessionRes.status === 200 && sessionRes.body.authenticated
              ? (sessionRes.body.user as { username?: string; avatarUrl?: string | null } | undefined)
              : undefined;
          const preferredName = sessionUser?.username || body.name;
          const result = joinLobby({
            name: preferredName,
            avatarUrl: sessionUser?.avatarUrl ?? null,
            existingId: body.existingId,
            existingToken: body.existingToken,
            pose: body.pose,
          });
          sendJson(res, result.ok ? 200 : 409, result as unknown as Record<string, unknown>, {
            "Cache-Control": "no-store",
          });
        })
        .catch(() => {
          sendJson(res, 400, { ok: false, error: "Invalid join request." }, { "Cache-Control": "no-store" });
        });
      return;
    }

    if (url.pathname === "/api/dm/lobby/sync") {
      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length
            ? (JSON.parse(buf.toString("utf8")) as DmLobbySyncInput)
            : {};
          const result = syncLobby(body);
          sendJson(res, result.ok ? 200 : 401, result as unknown as Record<string, unknown>, {
            "Cache-Control": "no-store",
          });
        })
        .catch(() => {
          sendJson(res, 400, { ok: false, error: "Invalid sync request." }, { "Cache-Control": "no-store" });
        });
      return;
    }

    if (url.pathname === "/api/dm/lobby/event") {
      void readRequestBody(req, 16 * 1024)
        .then((buf) => {
          const body = buf.length
            ? (JSON.parse(buf.toString("utf8")) as {
                playerId?: string;
                token?: string;
                event?: unknown;
              })
            : {};
          const result = postLobbyEvent(body);
          sendJson(
            res,
            result.ok ? 200 : result.error === "Invalid lobby session." ? 401 : 400,
            result as unknown as Record<string, unknown>,
            { "Cache-Control": "no-store" },
          );
        })
        .catch(() => {
          sendJson(res, 400, { ok: false, error: "Invalid event request." }, { "Cache-Control": "no-store" });
        });
      return;
    }

    if (url.pathname === "/api/dm/lobby/leave") {
      void readRequestBody(req, 8 * 1024)
        .then((buf) => {
          const body = buf.length
            ? (JSON.parse(buf.toString("utf8")) as { playerId?: string; token?: string })
            : {};
          const result = leaveLobby(body.playerId, body.token);
          sendJson(res, result.ok ? 200 : 400, result as unknown as Record<string, unknown>, {
            "Cache-Control": "no-store",
          });
        })
        .catch(() => {
          sendJson(res, 400, { ok: false, error: "Invalid leave request." }, { "Cache-Control": "no-store" });
        });
      return;
    }
  }

  // 4b. Live Raptor match feed (public CORS JSON from ntv.cx, 60s memory cache, requires T1+ session)
  if ((url.pathname === "/api/multivision/matches" || url.pathname === "/api/raptor/matches") && req.method === "GET") {
    const sessionRes = getAuthSession(reqHeaders);
    if (sessionRes.status !== 200 || !sessionRes.body.authenticated) {
      sendJson(res, 401, { error: "Sign in with a T1 account to use Raptor." }, { "Cache-Control": "no-store" });
      return;
    }
    const FEED_URL = "https://ntv.cx/api/get-matches?server=raptor&type=both";
    const CACHE_MS = 60 * 1000;
    const g = globalThis as typeof globalThis & {
      __raptorMatchesCache?: { fetchedAt: number; payload: Record<string, unknown> };
    };
    const cached = g.__raptorMatchesCache;
    if (cached && Date.now() - cached.fetchedAt < CACHE_MS) {
      sendJson(res, 200, cached.payload, { "Cache-Control": "private, max-age=30" });
      return;
    }

    const safeUrl = (raw: unknown): string | null => {
      if (typeof raw !== "string") return null;
      try {
        const parsed = new URL(raw);
        return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
      } catch {
        return null;
      }
    };

    const normalizeList = (items: unknown) => {
      if (!Array.isArray(items)) return [];
      return items
        .map((raw) => {
          const item = raw as Record<string, unknown>;
          const id = typeof item.id === "string" ? item.id : "";
          const title = typeof item.title === "string" ? item.title.trim() : "";
          if (!id || !title) return null;
          const sources = Array.isArray(item.sources)
            ? item.sources
                .map((s) => {
                  const src = s as Record<string, unknown>;
                  const srcUrl = safeUrl(src.url);
                  if (!srcUrl) return null;
                  return {
                    id: typeof src.id === "string" ? src.id : srcUrl,
                    source: typeof src.source === "string" ? src.source : "stream",
                    url: srcUrl,
                  };
                })
                .filter((s): s is { id: string; source: string; url: string } => Boolean(s))
            : [];
          if (sources.length === 0) return null;
          return {
            id,
            title,
            category: typeof item.category === "string" ? item.category : "Other",
            tournament: typeof item.tournament === "string" ? item.tournament : "",
            date: typeof item.date === "number" ? item.date : 0,
            ends: typeof item.ends === "number" ? item.ends : 0,
            live: Boolean(item.live),
            sources,
          };
        })
        .filter((m): m is NonNullable<typeof m> => Boolean(m));
    };

    void (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const upstream = await fetch(FEED_URL, {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!upstream.ok) throw new Error(`Upstream HTTP ${upstream.status}`);
        const data = (await upstream.json()) as {
          live?: unknown;
          all?: unknown;
          nonLive?: unknown;
        };
        const live = normalizeList(data.live);
        const upcoming = normalizeList(data.nonLive);
        const payload = {
          live,
          upcoming,
          updatedAt: new Date().toISOString(),
        };
        g.__raptorMatchesCache = { fetchedAt: Date.now(), payload };
        sendJson(res, 200, payload, { "Cache-Control": "private, max-age=30" });
      } catch {
        if (cached) {
          sendJson(res, 200, { ...cached.payload, stale: true }, { "Cache-Control": "no-store" });
          return;
        }
        sendJson(res, 502, { error: "Could not load matches from upstream feed." });
      } finally {
        clearTimeout(timer);
      }
    })();
    return;
  }

  // 4c. Live global news pins for the 3D Earth globe (public GET, 15m memory cache)
  if (url.pathname === "/api/lincoln-news" && req.method === "GET") {
    const FEED_URL = "https://www.1011now.com/arc/outboundfeeds/rss/?outputType=xml";
    const g = globalThis as typeof globalThis & {
      __lincolnNewsCache?: { fetchedAt: number; payload: Record<string, unknown> };
    };
    const cached = g.__lincolnNewsCache;
    if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
      sendJson(res, 200, cached.payload, { "Cache-Control": "public, max-age=300" });
      return;
    }
    const strip = (s: string) =>
      s
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/<[^>]+>/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/\s+/g, " ")
        .trim();
    const pick = (block: string, tag: string) => {
      const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
      return m ? strip(m[1]) : "";
    };
    void fetch(FEED_URL, { headers: { Accept: "application/rss+xml, application/xml, text/xml" } })
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`Feed returned HTTP ${resp.status}`);
        const xml = await resp.text();
        const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
        const stories = items
          .slice(0, 8)
          .map((block, idx) => {
            const title = pick(block, "title");
            const link = pick(block, "link");
            if (!title || !/^https?:\/\//i.test(link)) return null;
            const rawDesc = pick(block, "description");
            const summary = rawDesc.length > 150 ? `${rawDesc.slice(0, 147).trimEnd()}…` : rawDesc;
            return {
              id: `lnk-${idx}-${link.slice(-16)}`,
              title,
              summary,
              link,
              pubDate: pick(block, "pubDate") || null,
              source: "10/11 News",
            };
          })
          .filter((s): s is NonNullable<typeof s> => Boolean(s));
        const payload = { stories, updatedAt: new Date().toISOString() };
        g.__lincolnNewsCache = { fetchedAt: Date.now(), payload };
        sendJson(res, 200, payload, { "Cache-Control": "public, max-age=300" });
      })
      .catch((err: unknown) => {
        if (cached) {
          sendJson(res, 200, cached.payload, { "Cache-Control": "public, max-age=60" });
          return;
        }
        sendJson(res, 502, {
          error: err instanceof Error ? err.message : "Unable to load Lincoln news.",
          stories: [],
        });
      });
    return;
  }

  if (url.pathname === "/api/globe-news" && req.method === "GET") {
    void getGlobeNews()
      .then(({ cache, cached }) => {
        sendJson(
          res,
          200,
          {
            stories: cache.stories,
            updatedAt: cache.updatedAt,
            cached,
          },
          { "Cache-Control": "public, max-age=300" },
        );
      })
      .catch(() => {
        if (globeNewsCache && globeNewsCache.stories.length > 0) {
          sendJson(
            res,
            200,
            {
              stories: globeNewsCache.stories,
              updatedAt: globeNewsCache.updatedAt,
              cached: true,
              stale: true,
            },
            { "Cache-Control": "public, max-age=60" },
          );
          return;
        }
        sendJson(
          res,
          200,
          {
            stories: [],
            updatedAt: new Date().toISOString(),
            cached: false,
            error: "Live news feeds temporarily unavailable.",
          },
          { "Cache-Control": "no-store" },
        );
      });
    return;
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
