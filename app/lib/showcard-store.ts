import path from "node:path";
import { readJsonSafe, writeJsonAtomic } from "./json-store.ts";
import { sanitizeShowcardAccent } from "./showcard-theme.ts";
import { ids, isDevOnlyApp, type AppId } from "../workspace/apps.ts";

export type ShowcardSlide = {
  id: string;
  enabled: boolean;
  badge: string;
  title: string;
  body: string;
  logoUrl?: string;
  logoHeight?: number;
  accentColor?: string;
  showBarronLogo?: boolean;
  ctaLabel?: string;
  appId?: AppId;
  theme?: "default" | "xmas";
};

export const DEFAULT_SHOWCARD_SLIDES: ShowcardSlide[] = [
  {
    id: "highcard",
    enabled: true,
    badge: "NEW GAME",
    title: "HIGHCARD",
    body: "Play hands, build Jokers, and collect all 69 pixel cards.",
    logoUrl: "/highcard-logo-v2.png",
    showBarronLogo: true,
    ctaLabel: "Play HIGHCARD →",
    appId: "highcard",
    theme: "default",
  },
  {
    id: "christmas-2026",
    enabled: true,
    badge: "",
    title: "Merry Christmas!",
    body: "",
    theme: "xmas",
  },
  {
    id: "barrongpt",
    enabled: true,
    badge: "NEW RELEASE",
    title: "Meet barronGPT",
    body: "Now live on barron47.com.",
    logoUrl: "/docslogos/b-mark-white.png",
    ctaLabel: "Open barronGPT →",
    appId: "barrongpt",
    theme: "default",
  },
];

const VALID_APP_IDS = new Set<string>(ids);

function getShowcardFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "showcard.json");
}

function cleanStr(raw: unknown, maxLen: number): string {
  return typeof raw === "string" ? raw.trim().slice(0, maxLen) : "";
}

function cleanLogoUrl(raw: unknown): string | undefined {
  const s = cleanStr(raw, 200);
  if (!s) return undefined;
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  return undefined;
}

export function sanitizeShowcardSlides(raw: unknown): ShowcardSlide[] {
  if (!Array.isArray(raw)) return DEFAULT_SHOWCARD_SLIDES.map((s) => ({ ...s }));
  const seen = new Set<string>();
  const out: ShowcardSlide[] = [];

  for (const entry of raw.slice(0, 20)) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const rawId = cleanStr(obj.id, 48).toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const id = rawId && !seen.has(rawId) ? rawId : `slide-${out.length + 1}`;
    seen.add(id);

    const appId = cleanStr(obj.appId, 24);
    const logoUrl = cleanLogoUrl(obj.logoUrl);
    const ctaLabel = cleanStr(obj.ctaLabel, 40) || undefined;
    const accentColor = sanitizeShowcardAccent(obj.accentColor);

    out.push({
      id,
      enabled: obj.enabled !== false,
      badge: cleanStr(obj.badge, 32) || "ANNOUNCEMENT",
      title: cleanStr(obj.title, 60) || "Untitled",
      body: cleanStr(obj.body, 180),
      ...(logoUrl ? { logoUrl } : {}),
      ...(accentColor ? { accentColor } : {}),
      ...(typeof obj.logoHeight === "number" && Number.isFinite(obj.logoHeight)
        ? { logoHeight: Math.max(12, Math.min(144, Math.round(obj.logoHeight))) }
        : {}),
      ...(obj.showBarronLogo === true ? { showBarronLogo: true } : {}),
      ...(ctaLabel ? { ctaLabel } : {}),
      ...(VALID_APP_IDS.has(appId) ? { appId: appId as AppId } : {}),
      theme: obj.theme === "xmas" ? "xmas" : "default",
    });
  }

  return out;
}

export function loadShowcardSlides(): ShowcardSlide[] {
  const res = readJsonSafe<unknown>(getShowcardFilePath());
  if (res.status !== "ok") {
    return DEFAULT_SHOWCARD_SLIDES.map((s) => ({ ...s }));
  }
  const obj = res.value as { slides?: unknown } | null;
  if (!obj || !Array.isArray(obj.slides)) {
    return DEFAULT_SHOWCARD_SLIDES.map((s) => ({ ...s }));
  }
  return sanitizeShowcardSlides(obj.slides);
}

export function getPublicShowcardSlides(devMode = false): ShowcardSlide[] {
  return loadShowcardSlides().filter((s) =>
    s.enabled && (!s.appId || devMode || !isDevOnlyApp(s.appId)),
  );
}

export function saveShowcardSlides(rawSlides: unknown): ShowcardSlide[] {
  const slides = sanitizeShowcardSlides(rawSlides);
  writeJsonAtomic(getShowcardFilePath(), { slides, updatedAt: new Date().toISOString() }, 2);
  return slides;
}
