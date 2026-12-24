import type { ShelfSubtitle } from "./subtitles.ts";
import type { ContentItem } from "../lib/content-index.ts";

export type ShelfGenre = "Documentary" | "Crime" | "Thriller" | "Sci-Fi" | "Drama";

export type ShelfMovie = {
  id: string;
  title: string;
  year: number;
  runtimeSec: number;
  genre: ShelfGenre;
  director: string;
  rating: string;
  synopsis: string;
  poster: string;
  accent: string;
  filename: string;
  resolution: string;
  container: "MP4" | "MKV";
  sizeBytes: number;
  featured?: boolean;
  subtitles?: ShelfSubtitle[];
};

export type ServerFileRecord = {
  filename: string;
  sizeBytes: number;
  mime: string;
};

export type WatchProgress = {
  currentTime: number;
  duration: number;
  updatedAt: number;
};

export const SHELF_CATALOG: readonly ShelfMovie[] = [
  {
    id: "surveillance-camera-man",
    title: "Surveillance Camera Man",
    year: 2013,
    runtimeSec: 3056,
    genre: "Documentary",
    director: "Anonymous",
    rating: "NR",
    synopsis:
      "Unedited handheld footage of a lone cameraman filming strangers in Seattle businesses, classrooms, and streets without explanation.",
    poster: "/posters/surveillance-camera-man.svg",
    accent: "#dc2626",
    filename: "surveillancecameraman.mp4",
    resolution: "480p",
    container: "MP4",
    sizeBytes: 271_772_387,
    featured: true,
  },
  {
    id: "heat",
    title: "Heat",
    year: 1995,
    runtimeSec: 10200,
    genre: "Crime",
    director: "Michael Mann",
    rating: "R",
    synopsis:
      "A veteran Los Angeles heist crew plans one final score while an obsessive homicide lieutenant closes in on their trail.",
    poster: "/posters/heat.svg",
    accent: "#2563eb",
    filename: "heat.1995.1080p.mp4",
    resolution: "1080p",
    container: "MP4",
    sizeBytes: 4_820_000_000,
  },
  {
    id: "nightcrawler",
    title: "Nightcrawler",
    year: 2014,
    runtimeSec: 7020,
    genre: "Thriller",
    director: "Dan Gilroy",
    rating: "R",
    synopsis:
      "A driven loner breaks into Los Angeles crime journalism, chasing police scanners through the night and blurring the line between observer and participant.",
    poster: "/posters/nightcrawler.svg",
    accent: "#f59e0b",
    filename: "nightcrawler.2014.1080p.mkv",
    resolution: "1080p",
    container: "MKV",
    sizeBytes: 3_640_000_000,
  },
  {
    id: "blade-runner-2049",
    title: "Blade Runner 2049",
    year: 2017,
    runtimeSec: 9840,
    genre: "Sci-Fi",
    director: "Denis Villeneuve",
    rating: "R",
    synopsis:
      "An LAPD replicant uncovers a buried secret that leads him across a decaying California in search of a former blade runner missing for thirty years.",
    poster: "/posters/blade-runner-2049.svg",
    accent: "#ea580c",
    filename: "blade.runner.2049.2160p.mkv",
    resolution: "4K",
    container: "MKV",
    sizeBytes: 11_400_000_000,
  },
  {
    id: "drive",
    title: "Drive",
    year: 2011,
    runtimeSec: 6000,
    genre: "Crime",
    director: "Nicolas Winding Refn",
    rating: "R",
    synopsis:
      "A Hollywood stuntman who moonlights as a getaway driver gets pulled into a botched pawnshop robbery to protect his neighbor.",
    poster: "/posters/drive.svg",
    accent: "#ec4899",
    filename: "drive.2011.1080p.mp4",
    resolution: "1080p",
    container: "MP4",
    sizeBytes: 2_980_000_000,
  },
  {
    id: "the-social-network",
    title: "The Social Network",
    year: 2010,
    runtimeSec: 7200,
    genre: "Drama",
    director: "David Fincher",
    rating: "PG-13",
    synopsis:
      "From a Harvard dorm room to Silicon Valley deposition tables, the founding of Facebook fractures its creators' friendships and ambitions.",
    poster: "/posters/the-social-network.svg",
    accent: "#3b82f6",
    filename: "the.social.network.2010.1080p.mp4",
    resolution: "1080p",
    container: "MP4",
    sizeBytes: 3_410_000_000,
  },
  {
    id: "koyaanisqatsi",
    title: "Koyaanisqatsi",
    year: 1982,
    runtimeSec: 5160,
    genre: "Documentary",
    director: "Godfrey Reggio",
    rating: "NR",
    synopsis:
      "Time-lapse cinematography and a Philip Glass score contrast untouched American landscapes with the accelerating pace of modern cities.",
    poster: "/posters/koyaanisqatsi.svg",
    accent: "#d97706",
    filename: "koyaanisqatsi.1982.1080p.mp4",
    resolution: "1080p",
    container: "MP4",
    sizeBytes: 2_760_000_000,
  },
  {
    id: "thief",
    title: "Thief",
    year: 1981,
    runtimeSec: 7380,
    genre: "Crime",
    director: "Michael Mann",
    rating: "R",
    synopsis:
      "A disciplined Chicago safecracker agrees to work for a crime syndicate in hopes of buying his way out into an ordinary life.",
    poster: "/posters/thief.svg",
    accent: "#06b6d4",
    filename: "thief.1981.1080p.mp4",
    resolution: "1080p",
    container: "MP4",
    sizeBytes: 3_890_000_000,
  },
  {
    id: "uncut-gems",
    title: "Uncut Gems",
    year: 2019,
    runtimeSec: 8100,
    genre: "Thriller",
    director: "Josh & Benny Safdie",
    rating: "R",
    synopsis:
      "A New York Diamond District jeweler stakes everything on a rare Ethiopian opal and a high-risk playoff parlay as creditors close in.",
    poster: "/posters/uncut-gems.svg",
    accent: "#10b981",
    filename: "uncut.gems.2019.1080p.mp4",
    resolution: "1080p",
    container: "MP4",
    sizeBytes: 4_120_000_000,
  },
  {
    id: "memories-of-murder",
    title: "Memories of Murder",
    year: 2003,
    runtimeSec: 7860,
    genre: "Crime",
    director: "Bong Joon-ho",
    rating: "NR",
    synopsis:
      "Two provincial detectives and a methodical Seoul investigator struggle to catch South Korea's first known serial killer in 1986.",
    poster: "/posters/memories-of-murder.svg",
    accent: "#84cc16",
    filename: "memories.of.murder.2003.1080p.mkv",
    resolution: "1080p",
    container: "MKV",
    sizeBytes: 4_450_000_000,
  },
];

export const SHELF_GENRES: readonly ShelfGenre[] = [
  "Documentary",
  "Crime",
  "Thriller",
  "Sci-Fi",
  "Drama",
];

export function formatRuntime(seconds: number): string {
  const totalMin = Math.max(1, Math.round(seconds / 60));
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hrs === 0) return `${mins}m`;
  return mins === 0 ? `${hrs}h` : `${hrs}h ${mins}m`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const gb = 1024 * 1024 * 1024;
  const mb = 1024 * 1024;
  if (bytes >= gb) return `${(bytes / gb).toFixed(2)} GB`;
  if (bytes >= mb) return `${Math.round(bytes / mb)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function formatTimestamp(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function mediaStreamUrl(filename: string, download = false): string {
  const encoded = encodeURIComponent(filename);
  return download ? `/api/shelf/media/${encoded}?download=1` : `/api/shelf/media/${encoded}`;
}

export function progressPercent(progress: WatchProgress | undefined): number {
  if (!progress || !progress.duration || progress.duration <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((progress.currentTime / progress.duration) * 100)));
}

/** Convert built-in Shelf movies into ContentItems so /admin can edit or hide them uniformly. */
export function shelfCatalogToContentItems(catalog: readonly ShelfMovie[] = SHELF_CATALOG): ContentItem[] {
  return catalog.map((movie) => ({
    id: movie.id,
    title: movie.title,
    kind: "movie",
    targetApp: "shelf",
    createdAt: `${movie.year}-01-01T00:00:00.000Z`,
    tags: [movie.genre.toLowerCase()],
    summary: movie.synopsis,
    filename: movie.filename,
    fileUrl: mediaStreamUrl(movie.filename),
    mimeType: movie.container === "MKV" ? "video/x-matroska" : "video/mp4",
    sizeBytes: movie.sizeBytes,
    thumbnailUrl: movie.poster,
    ...(movie.subtitles && { subtitles: movie.subtitles }),
    year: movie.year,
    director: movie.director,
    genre: movie.genre,
    resolution: movie.resolution,
  }));
}

/** Merge SHELF_CATALOG, admin-indexed overrides/extras, and raw server video files. */
export function mergeShelfCatalog(
  catalog: readonly ShelfMovie[],
  indexedMovies: readonly ContentItem[],
  serverFiles: Record<string, ServerFileRecord>,
): ShelfMovie[] {
  const overrideById = new Map<string, ContentItem>();
  const overrideByFilename = new Map<string, ContentItem>();
  for (const item of indexedMovies) {
    overrideById.set(item.id, item);
    if (item.filename) overrideByFilename.set(item.filename, item);
  }

  const knownIds = new Set<string>();
  const knownFilenames = new Set<string>();

  const baseMovies: ShelfMovie[] = [];
  for (const movie of catalog) {
    knownIds.add(movie.id);
    knownFilenames.add(movie.filename);

    const override = overrideById.get(movie.id) ?? overrideByFilename.get(movie.filename);
    if (override?.hidden) continue;

    const filename = override?.filename || movie.filename;
    knownFilenames.add(filename);
    const live = serverFiles[filename];
    const validGenre =
      override?.genre && SHELF_GENRES.includes(override.genre as ShelfGenre)
        ? (override.genre as ShelfGenre)
        : movie.genre;

    baseMovies.push({
      ...movie,
      title: override?.title || movie.title,
      year: override?.year ?? movie.year,
      director: override?.director || movie.director,
      genre: validGenre,
      synopsis: override?.summary || movie.synopsis,
      poster: override?.thumbnailUrl || movie.poster,
      subtitles: override?.subtitles ?? movie.subtitles,
      filename,
      resolution: override?.resolution || movie.resolution,
      container: filename.toLowerCase().endsWith(".mkv") ? "MKV" : movie.container,
      sizeBytes: live?.sizeBytes ?? override?.sizeBytes ?? movie.sizeBytes,
    });
  }

  const adminExtras: ShelfMovie[] = [];
  for (const item of indexedMovies) {
    if (knownIds.has(item.id)) continue;
    if (item.filename && knownFilenames.has(item.filename)) continue;
    if (item.hidden) {
      if (item.filename) knownFilenames.add(item.filename);
      continue;
    }
    if (!item.filename) continue;
    const filename = item.filename;
    knownIds.add(item.id);
    knownFilenames.add(filename);
    const live = serverFiles[filename];
    const validGenre = SHELF_GENRES.includes(item.genre as ShelfGenre)
      ? (item.genre as ShelfGenre)
      : "Documentary";
    adminExtras.push({
      id: item.id,
      title: item.title,
      year: item.year ?? new Date().getFullYear(),
      runtimeSec: 0,
      genre: validGenre,
      director: item.director ?? "Uploaded",
      rating: "NR",
      synopsis: item.summary,
      subtitles: item.subtitles,
      poster: item.thumbnailUrl || "/posters/surveillance-camera-man.svg",
      accent: "#e50914",
      filename,
      resolution: item.resolution ?? "HD",
      container: filename.toLowerCase().endsWith(".mkv") ? "MKV" : "MP4",
      sizeBytes: live?.sizeBytes ?? item.sizeBytes ?? 0,
    });
  }

  const extras: ShelfMovie[] = [];
  for (const file of Object.values(serverFiles)) {
    if (knownFilenames.has(file.filename)) continue;
    const localId = `local-${file.filename}`;
    if (overrideById.get(localId)?.hidden) continue;
    const cleanTitle = file.filename
      .replace(/\.[^.]+$/, "")
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
    extras.push({
      id: localId,
      title: cleanTitle,
      year: new Date().getFullYear(),
      runtimeSec: 0,
      genre: "Documentary",
      director: "Local Server",
      rating: "NR",
      synopsis: `Direct video file located on server (${file.filename}).`,
      poster: "/posters/surveillance-camera-man.svg",
      accent: "#e50914",
      filename: file.filename,
      resolution: "HD",
      container: file.filename.toLowerCase().endsWith(".mkv") ? "MKV" : "MP4",
      sizeBytes: file.sizeBytes,
    });
  }

  return [...adminExtras, ...baseMovies, ...extras];
}
