import path from "node:path";
import { readJsonSafe, writeJsonAtomic } from "./json-store";
import { ids as validAppIds, type AppId } from "../workspace/apps";
import { DEFAULT_DESKTOP_ICONS, type DesktopIconItem } from "./desktop-icons-shared";

export { DEFAULT_DESKTOP_ICONS, type DesktopIconItem };

const STORE_FILE = "desktop-icons.json";
const MAX_ICONS = 12;

function sanitizeHex(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

function sanitizeText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value.trim().slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizeLogoUrl(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("..")) {
    return fallback;
  }
  return trimmed.slice(0, 240);
}

function sanitizeAppId(value: unknown, fallback: AppId): AppId {
  if (typeof value === "string" && (validAppIds as readonly string[]).includes(value)) {
    return value as AppId;
  }
  return fallback;
}

export function sanitizeDesktopIcons(raw: unknown): DesktopIconItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_DESKTOP_ICONS.map((item) => ({ ...item }));
  }
  const seenIds = new Set<string>();
  const out: DesktopIconItem[] = [];
  for (let i = 0; i < raw.length && out.length < MAX_ICONS; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const fallback = DEFAULT_DESKTOP_ICONS[i % DEFAULT_DESKTOP_ICONS.length];
    let id = sanitizeText(rec.id, `icon-${i + 1}`, 40).replace(/[^a-zA-Z0-9_-]/g, "");
    if (!id) id = `icon-${i + 1}`;
    while (seenIds.has(id)) id = `${id}-${out.length + 1}`;
    seenIds.add(id);

    out.push({
      id,
      appId: sanitizeAppId(rec.appId, fallback.appId),
      label: sanitizeText(rec.label, fallback.label, 48),
      logoUrl: sanitizeLogoUrl(rec.logoUrl, fallback.logoUrl),
      bgColor: sanitizeHex(rec.bgColor, fallback.bgColor),
      borderColor: sanitizeHex(rec.borderColor, fallback.borderColor),
      buttonBg: sanitizeHex(rec.buttonBg, fallback.buttonBg),
      buttonText: sanitizeText(rec.buttonText, fallback.buttonText, 24),
      enabled: rec.enabled !== false,
    });
  }
  return out;
}

function getStoreFilePath(): string {
  return path.join(process.env.DATA_DIR || "./data", STORE_FILE);
}

export function loadDesktopIcons(): DesktopIconItem[] {
  const res = readJsonSafe<unknown>(getStoreFilePath());
  if (res.status !== "ok" || !res.value) {
    return DEFAULT_DESKTOP_ICONS.map((item) => ({ ...item }));
  }
  return sanitizeDesktopIcons(res.value);
}

export function saveDesktopIcons(raw: unknown): DesktopIconItem[] {
  const sanitized = sanitizeDesktopIcons(raw);
  writeJsonAtomic(getStoreFilePath(), sanitized);
  return sanitized;
}

export function getPublicDesktopIcons(): DesktopIconItem[] {
  return loadDesktopIcons().filter((item) => item.enabled);
}
