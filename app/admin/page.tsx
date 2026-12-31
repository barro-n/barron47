"use client";

/* eslint-disable @next/next/no-img-element -- Admin preview renders uploaded thumbnails and extracted article images directly. */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apps, ids, isDevOnlyApp } from "@/app/workspace/apps";
import {
  APP_REGISTRY,
  STARTER_READER_ITEMS,
  createBlankArticle,
  inferDefaultTargetApp,
  inferKindFromFilename,
  linkedDoc,
  loadLocalContentIndex,
  normalizeContentItem,
  recomputeArticleMetrics,
  sanitizeContentIndex,
  saveLocalContentIndex,
  type ContentItem,
  type ContentKind,
  type ExtractedArticle,
} from "@/app/lib/content-index";
import {
  SHELF_CATALOG,
  formatFileSize,
  shelfCatalogToContentItems,
} from "@/app/shelf/catalog";
import { UPLOAD_CHUNK_BYTES } from "@/app/lib/upload-chunks";
import SubtitleEditor, { saveSubtitles, type SubtitleDraft } from "./SubtitleEditor";
import ExistingShelfFile from "./ExistingShelfFile";
import HealthDashboard from "./HealthDashboard";
import { RolesEditor } from "./RolesEditor";
import { ShowcardEditor } from "./ShowcardEditor";
import { DesktopIconsEditor } from "./DesktopIconsEditor";
import { UnivisionEditor } from "./UnivisionEditor";
import { RoleBadge } from "@/app/components/RoleBadge";
import type { RoleBadgeData } from "@/app/lib/roles-store";
import ArticleEditor, { type ArticleDraft } from "./ArticleEditor";
import { getContrastBoxColors } from "@/app/lib/color-contrast";
import { getFlagUrl } from "@/app/lib/flags";
import { ProfileView } from "@/app/u/[username]/ProfileView";
import "./admin.css";

type AdminTab =
  | "upload"
  | "server-file"
  | "article"
  | "index"
  | "chat"
  | "leaderboard"
  | "users"
  | "docs"
  | "barrongpt"
  | "preview"
  | "health"
  | "showcard"
  | "desktop-icons"
  | "univision"
  | "roles";

type BarronGptConfig = {
  enabled: boolean;
  ollamaUrl: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  topP: number;
  maxTokens: number;
};

type ManagedDoc = {
  slug: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  body: string;
  updatedAt: string;
};

type ManagedUser = {
  id: string;
  tier: "t1" | "t2";
  username: string;
  email: string | null;
  role: "admin" | "user";
  emailVerified: boolean;
  avatarUrl?: string | null;
  color?: string | null;
  flag?: string | null;
  createdAt?: string;
  lastSeenAt?: string | null;
  customRoleId?: string | null;
  customRole?: RoleBadgeData | null;
};

type ManagedLeaderboardEntry = {
  id: string;
  userId: string;
  username: string;
  score: number;
  lines: number;
  level: number;
  createdAt: string;
  rank: number;
  avatarUrl: string | null;
  color: string | null;
  flag: string | null;
};

type ManagedTypesiteEntry = {
  id: string;
  userId: string;
  username: string;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  elapsedSec: number;
  createdAt: string;
  rank: number;
  avatarUrl: string | null;
  color: string | null;
  flag: string | null;
};

type ManagedHighcardEntry = {
  id: string;
  userId: string;
  username: string;
  bestAnte: number;
  highestHand: number;
  won: boolean;
  createdAt: string;
  rank: number;
  avatarUrl: string | null;
  color: string | null;
  flag: string | null;
};

type PreviewSessionUser = {
  id: string;
  tier: "t1" | "t2";
  username: string;
  email: string | null;
  role: "admin" | "user";
  emailVerified: boolean;
  isPreview?: boolean;
};

type ChatBackupEntry = {
  filename: string;
  sizeBytes: number;
  createdAt: string;
};
type IndexStatusFilter = "active" | "hidden" | "all";
type IndexSortKey = "newest" | "title" | "type";

interface ManagedEntry {
  item: ContentItem;
  isBuiltin: boolean;
  isModified: boolean;
  isHidden: boolean;
}

const appName = (id: string) =>
  APP_REGISTRY.find((app) => app.id === id)?.name ?? id;

const getDeepLinkHref = (item: ContentItem): string => {
  if (item.targetApp === "shelf") return `/?app=shelf&movie=${encodeURIComponent(item.id)}`;
  if (item.targetApp === "reader") return `/?app=reader&item=${encodeURIComponent(item.id)}`;
  return `/?app=${encodeURIComponent(item.targetApp)}`;
};

const supportsThumbnail = (kind: ContentKind) => kind === "movie" || kind === "music";

class AdminAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminAuthError";
  }
}

const uploadSessions = new WeakMap<File, { id: string; offset: number; result?: UploadedFile }>();
type UploadedFile = { filename: string; sizeBytes: number; mime: string; fileUrl: string };

type ChunkPayload = Partial<UploadedFile> & { nextOffset?: number; error?: string };
const uploadRetryDelays = [1000, 2500, 5000, 10000];

async function uploadBinaryFile(
  file: File,
  onProgress?: (saved: number) => void,
  onRetry?: (attempt: number, seconds: number) => void,
): Promise<UploadedFile> {
  if (!file.size) throw new Error("Select a file that is not empty.");
  const session = uploadSessions.get(file) ?? { id: crypto.randomUUID(), offset: 0 };
  uploadSessions.set(file, session);
  onProgress?.(session.offset);
  if (session.result) return session.result;

  while (session.offset < file.size) {
    const end = Math.min(session.offset + UPLOAD_CHUNK_BYTES, file.size);
    const body = file.slice(session.offset, end);
    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      let payload: ChunkPayload = {};
      try {
        response = await fetch("/api/admin/upload", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "x-file-name": encodeURIComponent(file.name),
            "x-upload-id": session.id,
            "x-upload-offset": String(session.offset),
            "x-upload-size": String(file.size),
            "content-type": "application/octet-stream",
          },
          body,
          signal: AbortSignal.timeout(120_000),
        });
        const data: unknown = await response.json().catch(() => null);
        if (data && typeof data === "object") payload = data as ChunkPayload;
      } catch {
        // A request may have reached disk even if the acknowledgement was lost.
      }

      const status = response?.status;
      if (status === 401 || status === 403) {
        throw new AdminAuthError(payload.error || "Admin session expired. Sign in again.");
      }
      if (status === 410) {
        uploadSessions.delete(file);
        throw new Error("The server no longer has this upload session. Press Retry upload to start over.");
      }
      if (response?.ok && payload.nextOffset === end) {
        if (end < file.size || (payload.filename && payload.fileUrl && payload.mime)) {
          session.offset = end;
          onProgress?.(end);
          if (payload.filename && payload.fileUrl && payload.mime && end === file.size) {
            session.result = { filename: payload.filename, fileUrl: payload.fileUrl, mime: payload.mime, sizeBytes: file.size };
            return session.result;
          }
          break;
        }
      }

      const temporary = status === undefined || response?.ok ||
        [408, 425, 429, 502, 503, 504, 520, 521, 522, 523, 524].includes(status ?? 0);
      if (!temporary) throw new Error(payload.error || `Upload stopped (HTTP ${status}).`);
      if (attempt === uploadRetryDelays.length) {
        const reason = response?.ok ? "The server did not confirm the chunk" :
          status === undefined ? "The connection was interrupted" : `The server returned HTTP ${status}`;
        throw new Error(`${reason}. ${formatFileSize(session.offset)} of ${formatFileSize(file.size)} confirmed. Press Retry upload to continue.`);
      }
      const retryAfter = response?.headers.get("Retry-After");
      const retryAfterMs = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 :
        retryAfter ? Date.parse(retryAfter) - Date.now() : 0;
      if (retryAfterMs > 60_000) {
        throw new Error(`The server asked to wait ${Math.ceil(retryAfterMs / 1000)} seconds before retrying. Your progress is saved.`);
      }
      const delay = Math.max(uploadRetryDelays[attempt], retryAfterMs || 0);
      onRetry?.(attempt + 1, Math.ceil(delay / 1000));
      await new Promise<void>((resolve) => window.setTimeout(resolve, delay));
    }
  }
  throw new Error("The server did not confirm the completed file.");
}

export default function AdminPage() {
  const [authChecking, setAuthChecking] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [signedInUser, setSignedInUser] = useState<string | null>(null);
  const [authConfigured, setAuthConfigured] = useState(true);
  const [devBypassAllowed, setDevBypassAllowed] = useState(false);

  const [tab, setTab] = useState<AdminTab>("index");
  const isContentTab = tab === "upload" || tab === "server-file" || tab === "article" || tab === "index";
  const [chatCount, setChatCount] = useState<number>(0);
  const [chatBackupDir, setChatBackupDir] = useState<string>("/var/lib/barron47/chat-backups");
  const [canvasBackupDir, setCanvasBackupDir] = useState<string>("./data/canvas-backups");
  const [canvasStrokeCount, setCanvasStrokeCount] = useState(0);
  const [canvasBackups, setCanvasBackups] = useState<Array<{ filename: string; dateKey: string; bytes: number }>>([]);
  const [canvasBackupBusy, setCanvasBackupBusy] = useState(false);
  const [chatBackups, setChatBackups] = useState<ChatBackupEntry[]>([]);
  const [chatBusy, setChatBusy] = useState<boolean>(false);
  const [chatConfirmClear, setChatConfirmClear] = useState<boolean>(false);
  const [previewUser, setPreviewUser] = useState<PreviewSessionUser | null>(null);
  const [previewBusy, setPreviewBusy] = useState<boolean>(false);
  const [devMode, setDevMode] = useState<boolean>(false);
  const [devModeBusy, setDevModeBusy] = useState<boolean>(false);
  const [bgptConfig, setBgptConfig] = useState<BarronGptConfig>({
    enabled: true,
    ollamaUrl: "http://127.0.0.1:11434",
    model: "smollm2:360m",
    systemPrompt: "",
    temperature: 1.15,
    topP: 0.92,
    maxTokens: 90,
  });
  const [bgptBusy, setBgptBusy] = useState<boolean>(false);
  const [bgptTestPrompt, setBgptTestPrompt] = useState<string>("Say hi to barron47.com in one sentence.");
  const [bgptTestReply, setBgptTestReply] = useState<string | null>(null);

  // Leaderboard management state
  const [lbApp, setLbApp] = useState<"tetris" | "typesite" | "highcard">("tetris");
  const [lbEntries, setLbEntries] = useState<ManagedLeaderboardEntry[]>([]);
  const [tsEntries, setTsEntries] = useState<ManagedTypesiteEntry[]>([]);
  const [hcEntries, setHcEntries] = useState<ManagedHighcardEntry[]>([]);
  const [lbQuery, setLbQuery] = useState("");
  const [lbLoading, setLbLoading] = useState(false);
  const [lbConfirmDeleteId, setLbConfirmDeleteId] = useState<string | null>(null);
  const [lbConfirmClearAll, setLbConfirmClearAll] = useState(false);

  // User management state
  const [managedUsers, setManagedUsers] = useState<ManagedUser[]>([]);
  const [profilePopup, setProfilePopup] = useState<string | null>(null);
  const [userQuery, setUserQuery] = useState("");
  const [userFilter, setUserFilter] = useState<"all" | "t1" | "t2" | "admin">("all");
  const [usersLoading, setUsersLoading] = useState(false);
  const [userConfirmDeleteId, setUserConfirmDeleteId] = useState<string | null>(null);
  const [renamingUserId, setRenamingUserId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);

  // Docs editor state
  const [managedDocs, setManagedDocs] = useState<ManagedDoc[]>([]);
  const [activeDocSlug, setActiveDocSlug] = useState("privacy");
  const [docEyebrow, setDocEyebrow] = useState("Whitepaper");
  const [docTitle, setDocTitle] = useState("");
  const [docSubtitle, setDocSubtitle] = useState("");
  const [docBody, setDocBody] = useState("");
  const [docLoading, setDocLoading] = useState(false);
  const [docSaving, setDocSaving] = useState(false);
  const [docCreating, setDocCreating] = useState(false);
  const [newDocSlug, setNewDocSlug] = useState("");
  const [docConfirmDelete, setDocConfirmDelete] = useState(false);
  const [items, setItems] = useState<ContentItem[]>([]);
  const [storageMode, setStorageMode] = useState<"disk" | "local">("local");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // File upload form state
  const [uploadSubtitles, setUploadSubtitles] = useState<SubtitleDraft[]>([]);
  const [editSubtitles, setEditSubtitles] = useState<SubtitleDraft[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [fileTitle, setFileTitle] = useState("");
  const [fileKind, setFileKind] = useState<ContentKind>("movie");
  const [fileTargetApp, setFileTargetApp] = useState("shelf");
  const [customAppSlug, setCustomAppSlug] = useState("");
  const [fileTags, setFileTags] = useState("");
  const [fileSummary, setFileSummary] = useState("");
  const [movieYear, setMovieYear] = useState("");
  const [movieDirector, setMovieDirector] = useState("");
  const [movieGenre, setMovieGenre] = useState("Documentary");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadPhase, setUploadPhase] = useState("Saving file");
  const [uploadError, setUploadError] = useState("");

  // Web article extractor & block editor state
  const [articleUrl, setArticleUrl] = useState(
    "https://www.brookings.edu/articles/what-does-kims-state-visit-to-beijing-mean-for-the-korean-peninsula-and-beyond/",
  );
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState("");
  const [articleDraft, setArticleDraft] = useState<ArticleDraft | null>(null);
  const [publishingArticle, setPublishingArticle] = useState(false);

  // Content index filter & management
  const [indexQuery, setIndexQuery] = useState("");
  const [indexFilterApp, setIndexFilterApp] = useState("shelf");
  const [indexFilterKind, setIndexFilterKind] = useState<string>("all");
  const [indexFilterStatus, setIndexFilterStatus] = useState<IndexStatusFilter>("active");
  const [indexSort, setIndexSort] = useState<IndexSortKey>("newest");
  const [selectedIndexIds, setSelectedIndexIds] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Listing metadata is independent of the article and document editors.
  const showDialog = useCallback((dialog: HTMLDialogElement | null) => {
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editTargetApp, setEditTargetApp] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editYear, setEditYear] = useState("");
  const [editDirector, setEditDirector] = useState("");
  const [editGenre, setEditGenre] = useState("Documentary");
  const [editResolution, setEditResolution] = useState("");
  const [editThumbUrl, setEditThumbUrl] = useState<string | undefined>(undefined);
  const [editThumbFile, setEditThumbFile] = useState<File | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/session", { credentials: "same-origin", cache: "no-store" })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{
              authenticated?: boolean;
              configured?: boolean;
              devBypassAllowed?: boolean;
              isAdminRole?: boolean;
              signedInUser?: string | null;
            }>)
          : null,
      )
      .then((data) => {
        if (!active) return;
        if (data) {
          const host = window.location.hostname;
          const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
          setUnlocked(Boolean(data.isAdminRole));
          setSignedInUser(data.signedInUser ?? null);
          setAuthConfigured(data.configured ?? true);
          setDevBypassAllowed(Boolean(data.devBypassAllowed) && isLocalHost);
        }
      })
      .catch(() => {
        // Keep locked if session check fails
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const thumbnailPreview = useMemo(
    () => (thumbnailFile ? URL.createObjectURL(thumbnailFile) : null),
    [thumbnailFile],
  );

  useEffect(() => {
    return () => {
      if (thumbnailPreview) URL.revokeObjectURL(thumbnailPreview);
    };
  }, [thumbnailPreview]);

  const editThumbPreview = useMemo(
    () => (editThumbFile ? URL.createObjectURL(editThumbFile) : null),
    [editThumbFile],
  );

  useEffect(() => {
    return () => {
      if (editThumbPreview) URL.revokeObjectURL(editThumbPreview);
    };
  }, [editThumbPreview]);

  const loadIndex = useCallback(async () => {
    const localItems = loadLocalContentIndex();
    try {
      const response = await fetch("/api/admin/index");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { items?: unknown; storage?: string };
      const serverItems = sanitizeContentIndex(data.items);
      if (data.storage === "disk") {
        setStorageMode("disk");
        setItems(serverItems);
        saveLocalContentIndex(serverItems);
        return;
      }
      setStorageMode("local");
      setItems(localItems);
    } catch {
      setStorageMode("local");
      setItems(localItems);
    }
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    const frame = window.requestAnimationFrame(() => {
      void loadIndex();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [unlocked, loadIndex]);

  const handleAuthExpired = useCallback((message: string) => {
    setUnlocked(false);
    setStatusMessage(message);
  }, []);

  const builtinItems = useMemo(
    () => [...STARTER_READER_ITEMS, ...shelfCatalogToContentItems(SHELF_CATALOG)],
    [],
  );

  const builtinIds = useMemo(
    () => new Set(builtinItems.map((entry) => entry.id)),
    [builtinItems],
  );

  const managedEntries = useMemo<ManagedEntry[]>(() => {
    const byId = new Map<string, ContentItem>();
    for (const entry of items) {
      byId.set(entry.id, entry);
    }
    const merged: ManagedEntry[] = [];
    for (const base of builtinItems) {
      const override = byId.get(base.id);
      if (override) {
        merged.push({
          item: override,
          isBuiltin: true,
          isModified: !override.hidden,
          isHidden: Boolean(override.hidden),
        });
      } else {
        merged.push({
          item: base,
          isBuiltin: true,
          isModified: false,
          isHidden: false,
        });
      }
    }
    for (const custom of items) {
      if (builtinIds.has(custom.id)) continue;
      merged.push({
        item: custom,
        isBuiltin: false,
        isModified: false,
        isHidden: Boolean(custom.hidden),
      });
    }
    return merged;
  }, [builtinItems, builtinIds, items]);

  const saveServerRecord = useCallback(
    async (item: ContentItem): Promise<ContentItem[]> => {
      item = normalizeContentItem(item);
      const res = await fetch("/api/admin/index", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(item),
      });
      const data = (await res.json().catch(() => ({}))) as { items?: unknown; error?: string };
      if (res.status === 401 || res.status === 403) {
        const msg = data.error || "Admin session expired. Sign in again.";
        handleAuthExpired(msg);
        throw new AdminAuthError(msg);
      }
      if (!res.ok) {
        throw new Error(data.error || `Failed to save index (HTTP ${res.status}).`);
      }
      return Array.isArray(data.items)
        ? sanitizeContentIndex(data.items)
        : [item, ...items.filter((entry) => entry.id !== item.id)];
    },
    [items, handleAuthExpired],
  );

  const deleteServerRecord = useCallback(
    async (id: string): Promise<ContentItem[]> => {
      const res = await fetch(`/api/admin/index/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      const data = (await res.json().catch(() => ({}))) as { items?: unknown; error?: string };
      if (res.status === 401 || res.status === 403) {
        const msg = data.error || "Admin session expired. Sign in again.";
        handleAuthExpired(msg);
        throw new AdminAuthError(msg);
      }
      if (!res.ok) {
        throw new Error(data.error || `Delete failed (HTTP ${res.status}).`);
      }
      return Array.isArray(data.items)
        ? sanitizeContentIndex(data.items)
        : items.filter((entry) => entry.id !== id);
    },
    [items, handleAuthExpired],
  );

  const syncNextItems = useCallback((next: ContentItem[]) => {
    setItems(next);
    saveLocalContentIndex(next);
    setStorageMode("disk");
  }, []);

  const persistItem = useCallback(
    async (item: ContentItem) => {
      const next = await saveServerRecord(item);
      syncNextItems(next);
    },
    [saveServerRecord, syncNextItems],
  );

  const removeManagedEntry = useCallback(
    async (entry: ManagedEntry) => {
      try {
        const next = entry.isBuiltin
          ? await saveServerRecord({ ...entry.item, hidden: true })
          : await deleteServerRecord(entry.item.id);
        syncNextItems(next);
        setConfirmDeleteId(null);
        setSelectedIndexIds((prev) => prev.filter((id) => id !== entry.item.id));
        if (editingId === entry.item.id) setEditingId(null);
        setStatusMessage(
          entry.isBuiltin
            ? `Hidden "${entry.item.title}".`
            : `Deleted "${entry.item.title}".`,
        );
      } catch (err) {
        if (!(err instanceof AdminAuthError)) {
          setStatusMessage(err instanceof Error ? err.message : "Could not remove listing.");
        }
      }
    },
    [saveServerRecord, deleteServerRecord, syncNextItems, editingId],
  );

  const restoreManagedEntry = useCallback(
    async (entry: ManagedEntry) => {
      try {
        const next = entry.isBuiltin && !entry.isHidden
          ? await deleteServerRecord(entry.item.id)
          : await saveServerRecord({ ...entry.item, hidden: false });
        syncNextItems(next);
        setConfirmDeleteId(null);
        setStatusMessage(
          entry.isHidden ? `Restored "${entry.item.title}".` : `Reset "${entry.item.title}" to default.`,
        );
      } catch (err) {
        if (!(err instanceof AdminAuthError)) {
          setStatusMessage(err instanceof Error ? err.message : "Could not restore listing.");
        }
      }
    },
    [deleteServerRecord, saveServerRecord, syncNextItems],
  );

  const startEditingItem = useCallback((item: ContentItem) => {
    setEditingId(item.id);
    setConfirmDeleteId(null);
    setEditTitle(item.title);
    setEditTargetApp(item.targetApp);
    setEditTags(item.tags.join(", "));
    setEditSummary(item.summary);
    setEditYear(item.year ? String(item.year) : "");
    setEditDirector(item.director ?? "");
    setEditGenre(item.genre ?? "Documentary");
    setEditResolution(item.resolution ?? "");
    setEditThumbUrl(item.thumbnailUrl);
    setEditThumbFile(null);
    setEditSubtitles((item.subtitles ?? []).map((track, index) => ({ ...track, id: String(index) })));
  }, []);

  const openLibrary = (app: string, status: IndexStatusFilter = "active") => {
    setTab("index");
    setIndexFilterApp(app);
    setIndexFilterStatus(status);
    setIndexFilterKind("all");
    setIndexQuery("");
    setSelectedIndexIds([]);
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    const existing = managedEntries.find((entry) => entry.item.id === editingId)?.item;
    if (!existing) return;

    setSavingEdit(true);
    try {
      let nextThumbUrl = editThumbUrl;
      if (supportsThumbnail(existing.kind) && editThumbFile) {
        const uploadedThumb = await uploadBinaryFile(editThumbFile);
        if (uploadedThumb?.fileUrl) {
          nextThumbUrl = uploadedThumb.fileUrl;
        }
      }

      const updated: ContentItem = {
        ...existing,
        title: editTitle.trim() || existing.title,
        targetApp: editTargetApp.trim().toLowerCase().replace(/[^a-z0-9-]/g, "") || existing.targetApp,
        tags: editTags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        summary: editSummary.trim(),
        ...(existing.kind === "movie" && existing.targetApp === "shelf" && {
          subtitles: await saveSubtitles(editSubtitles, uploadBinaryFile),
        }),
        ...(supportsThumbnail(existing.kind) ? { thumbnailUrl: nextThumbUrl } : {}),
        ...(existing.kind === "movie"
          ? {
              year: Number.parseInt(editYear, 10) || existing.year,
              director: editDirector.trim() || existing.director,
              genre: editGenre,
              resolution: editResolution.trim() || existing.resolution,
            }
          : {}),
        ...(existing.article
          ? {
              article: {
                ...existing.article,
                title: editTitle.trim() || existing.article.title,
              },
            }
          : {}),
      };

      await persistItem(updated);
      setEditThumbFile(null);
      setEditingId(null);
      if (existing.targetApp !== updated.targetApp) openLibrary(updated.targetApp, updated.hidden ? "hidden" : "active");
      setStatusMessage(`Updated "${updated.title}".`);
    } catch (err) {
      if (!(err instanceof AdminAuthError)) {
        setStatusMessage(err instanceof Error ? err.message : "Failed to save changes.");
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const applySelectedFile = (file: File) => {
    if (uploading) return;
    setUploadProgress(0);
    setUploadSubtitles([]);
    setSelectedFile(file);
    setUploadError("");
    const inferredKind = inferKindFromFilename(file.name);
    setFileKind(inferredKind);
    if (indexFilterApp === "all") setFileTargetApp(inferDefaultTargetApp(inferredKind));
    if (!supportsThumbnail(inferredKind)) {
      setThumbnailFile(null);
    }
    const cleanTitle = file.name
      .replace(/\.[^.]+$/, "")
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
    setFileTitle(cleanTitle);
  };

  const handleUploadSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (uploading) return;
    if (!selectedFile) {
      setUploadError("Select a file to upload.");
      return;
    }
    const resolvedApp =
      fileTargetApp === "__custom__"
        ? customAppSlug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "")
        : fileTargetApp;
    if (!resolvedApp) {
      setUploadError("Enter a custom app slug (e.g. research).");
      return;
    }

    setUploading(true);
    setUploadError("");
    setStatusMessage(null);

    try {
      setUploadPhase("Saving file");
      const uploaded = await uploadBinaryFile(selectedFile, (saved) => {
        setUploadProgress(saved);
        setUploadPhase("Saving file");
      }, (attempt, seconds) => {
        setUploadPhase(`Retrying chunk (${attempt}/${uploadRetryDelays.length}) in ${seconds}s`);
      });
      const { filename, sizeBytes, mime: mimeType, fileUrl } = uploaded;

      let thumbnailUrl: string | undefined;
      if (supportsThumbnail(fileKind) && thumbnailFile) {
        setUploadPhase("Saving thumbnail");
        const uploadedThumb = await uploadBinaryFile(thumbnailFile);
        thumbnailUrl = uploadedThumb.fileUrl;
      }

      if (uploadSubtitles.length) setUploadPhase("Saving subtitles");
      const subtitles = fileKind === "movie" && resolvedApp === "shelf" && uploadSubtitles.length
        ? await saveSubtitles(uploadSubtitles, uploadBinaryFile) : undefined;
      const item: ContentItem = {
        id: `${resolvedApp}-${uploadSessions.get(selectedFile)?.id ?? crypto.randomUUID()}`,
        title: fileTitle.trim() || filename,
        kind: fileKind,
        targetApp: resolvedApp,
        createdAt: new Date().toISOString(),
        tags: fileTags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        summary: fileSummary.trim() || `Uploaded ${filename} (${formatFileSize(sizeBytes)}).`,
        filename,
        fileUrl,
        mimeType,
        sizeBytes,
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
        ...(subtitles && { subtitles }),
        ...(fileKind === "movie"
          ? {
              year: Number.parseInt(movieYear, 10) || new Date().getFullYear(),
              director: movieDirector.trim() || "Unknown",
              genre: movieGenre,
              resolution: "HD",
            }
          : {}),
      };

      setUploadPhase("Adding to library");
      await persistItem(item);
      openLibrary(resolvedApp);
      setStatusMessage(`Uploaded "${item.title}" → ${resolvedApp}`);
      setSelectedFile(null);
      setUploadSubtitles([]);
      setThumbnailFile(null);
      setFileTitle("");
      setFileSummary("");
      setFileTags("");
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const openArticleInEditor = useCallback((item: ContentItem) => {
    if (articleDraft?.editingItemId === item.id) { setTab("article"); return; }
    if (articleDraft && !window.confirm("Replace the current article draft?")) return;
    const isKnownApp = APP_REGISTRY.some((app) => app.id === item.targetApp);
    const baseArticle: ExtractedArticle = item.article ?? {
      url: item.sourceUrl ?? "",
      title: item.title,
      byline: null,
      siteName: "barron47",
      publishedAt: item.createdAt.slice(0, 10),
      excerpt: item.summary,
      leadImage: null,
      images: [],
      blocks: item.summary ? [{ type: "paragraph", text: item.summary }] : [],
      wordCount: 0,
      readingMinutes: 1,
    };
    setArticleDraft({
      editingItemId: item.id,
      title: item.title,
      targetApp: isKnownApp ? item.targetApp : "__custom__",
      customApp: isKnownApp ? "" : item.targetApp,
      tags: item.tags.join(", "),
      article: baseArticle,
    });
    setExtractError("");
    setEditingId(null);
    setTab("article");
  }, [articleDraft]);

  const openBlankArticle = useCallback(() => {
    if (articleDraft && !window.confirm("Replace the current article draft?")) return;
    setExtractError("");
    setArticleDraft({
      editingItemId: null,
      title: "Untitled Article",
      targetApp: "reader",
      customApp: "",
      tags: "article",
      article: createBlankArticle(),
    });
  }, [articleDraft]);

  const uploadEditorImage = useCallback(
    async (file: File): Promise<string> => {
      try {
        const uploaded = await uploadBinaryFile(file);
        return uploaded.fileUrl;
      } catch (err) {
        if (err instanceof AdminAuthError) {
          handleAuthExpired(err.message);
        }
        throw err;
      }
    },
    [handleAuthExpired],
  );

  const handleExtractArticle = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!articleUrl.trim()) return;
    if (articleDraft && !window.confirm("Replace the current article draft?")) return;
    setExtracting(true);
    setExtractError("");
    setStatusMessage(null);

    try {
      const response = await fetch("/api/admin/extract", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: articleUrl.trim() }),
      });
      const data = (await response.json()) as { article?: ExtractedArticle; error?: string };
      if (response.status === 401 || response.status === 403) {
        handleAuthExpired(data.error || "Admin session expired. Sign in again.");
        return;
      }
      if (!response.ok || !data.article) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }
      setArticleDraft({
        editingItemId: null,
        title: data.article.title,
        targetApp: "reader",
        customApp: "",
        tags: "article, research",
        article: data.article,
      });
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : "Could not extract article.");
    } finally {
      setExtracting(false);
    }
  };

  const handlePublishArticle = async () => {
    if (!articleDraft) return;
    const resolvedApp =
      articleDraft.targetApp === "__custom__"
        ? articleDraft.customApp.trim().toLowerCase().replace(/[^a-z0-9-]/g, "")
        : articleDraft.targetApp;
    if (!resolvedApp) {
      setExtractError("Enter a target app slug.");
      return;
    }

    setPublishingArticle(true);
    setExtractError("");
    const nextArticle = recomputeArticleMetrics({
      ...articleDraft.article,
      title: articleDraft.title.trim() || articleDraft.article.title,
    });
    const existing = articleDraft.editingItemId
      ? managedEntries.find((entry) => entry.item.id === articleDraft.editingItemId)?.item
      : undefined;

    if (articleDraft.editingItemId && !existing) {
      setExtractError("This listing was removed. Cancel the edit to return to the library.");
      setPublishingArticle(false);
      return;
    }
    const item: ContentItem = {
      ...(existing ?? {}),
      id: existing?.id ?? `article-${Date.now()}`,
      title: nextArticle.title,
      kind: "article",
      targetApp: resolvedApp,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      tags: articleDraft.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      summary: nextArticle.excerpt,
      sourceUrl: nextArticle.url || undefined,
      article: nextArticle,
    };

    try {
      await persistItem(item);
      setArticleDraft(null);
      openLibrary(resolvedApp, item.hidden ? "hidden" : "active");
      setStatusMessage(
        existing ? `Saved "${item.title}".` : `Published "${item.title}" → ${resolvedApp}`,
      );
    } catch (err) {
      if (!(err instanceof AdminAuthError)) {
        setExtractError(err instanceof Error ? err.message : "Failed to save article.");
      }
    } finally {
      setPublishingArticle(false);
    }
  };

  const knownAppIds = useMemo(() => {
    const ids = new Set(APP_REGISTRY.map((a) => a.id));
    for (const entry of managedEntries) ids.add(entry.item.targetApp);
    return Array.from(ids);
  }, [managedEntries]);

  const currentDoc = managedDocs.find((doc) => doc.slug === activeDocSlug);
  const docLinks = managedEntries.filter(({ item }) => linkedDoc(item) === activeDocSlug);
  const docDirty = docCreating || (currentDoc && (
    currentDoc.title !== docTitle || currentDoc.subtitle !== docSubtitle ||
    currentDoc.body !== docBody || currentDoc.eyebrow !== docEyebrow
  ));

  const selectDoc = (doc: ManagedDoc) => {
    if (docDirty && !window.confirm("Discard unsaved document changes?")) return;
    setDocCreating(false);
    setDocConfirmDelete(false);
    setActiveDocSlug(doc.slug);
    setDocEyebrow(doc.eyebrow);
    setDocTitle(doc.title);
    setDocSubtitle(doc.subtitle);
    setDocBody(doc.body);
  };

  const openDocs = async (slug?: string) => {
    if (docLoading || docSaving) return;
    setTab("docs");
    setDocConfirmDelete(false);
    if (managedDocs.length && !slug) return;
    if (slug && !docCreating && currentDoc?.slug === slug) return;
    setDocLoading(true);
    try {
      const res = await fetch("/api/admin/docs", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) throw new Error();
      const { docs }: { docs: ManagedDoc[] } = await res.json();
      if (!Array.isArray(docs) || !docs.length) throw new Error();
      setManagedDocs(docs);
      const picked = docs.find((doc) => doc.slug === (slug ?? activeDocSlug));
      if (slug && !picked) setStatusMessage("Linked document was not found. Check the Cartesian listing.");
      if (picked || !currentDoc) selectDoc(picked ?? docs[0]);
    } catch {
      setStatusMessage("Could not load documents. Select Docs to retry.");
    } finally {
      setDocLoading(false);
    }
  };

  const listDocument = async (doc: ManagedDoc) => {
    if (docLinks.length || docSaving || storageMode !== "disk") return;
    setDocSaving(true);
    try {
      await persistItem({
        id: `docs-${doc.slug}-${crypto.randomUUID()}`,
        title: doc.title,
        summary: doc.subtitle,
        targetApp: "reader",
        kind: "document",
        tags: ["docs", doc.eyebrow],
        sourceUrl: `https://docs.barron47.com/docs/${doc.slug}`,
        createdAt: new Date().toISOString(),
      });
      setStatusMessage("Listed under Cartesian Documents.");
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Could not create listing.");
    } finally {
      setDocSaving(false);
    }
  };

  const filteredEntries = useMemo(() => {
    const query = indexQuery.trim().toLowerCase();
    const filtered = managedEntries.filter((entry) => {
      if (indexFilterStatus === "active" && entry.isHidden) return false;
      if (indexFilterStatus === "hidden" && !entry.isHidden) return false;
      if (indexFilterApp !== "all" && entry.item.targetApp !== indexFilterApp) return false;
      if (indexFilterKind !== "all" && entry.item.kind !== indexFilterKind) return false;
      if (!query) return true;
      const haystack = [
        entry.item.id,
        entry.item.title,
        entry.item.summary,
        entry.item.targetApp,
        entry.item.kind,
        entry.item.filename ?? "",
        entry.item.director ?? "",
        entry.item.tags.join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });

    return [...filtered].sort((a, b) => {
      if (indexSort === "title") {
        return a.item.title.localeCompare(b.item.title);
      }
      if (indexSort === "type") {
        return (
          a.item.targetApp.localeCompare(b.item.targetApp) ||
          a.item.kind.localeCompare(b.item.kind) ||
          a.item.title.localeCompare(b.item.title)
        );
      }
      return b.item.createdAt.localeCompare(a.item.createdAt);
    });
  }, [managedEntries, indexFilterStatus, indexFilterApp, indexFilterKind, indexQuery, indexSort]);

  const editingEntry = useMemo(
    () => (editingId ? managedEntries.find((entry) => entry.item.id === editingId) ?? null : null),
    [managedEntries, editingId],
  );
  const editingItem = editingEntry?.item ?? null;

  const toggleSelectIndexId = (id: string) => {
    setSelectedIndexIds((prev) =>
      prev.includes(id) ? prev.filter((entryId) => entryId !== id) : [...prev, id],
    );
  };

  const filteredSelectedCount = useMemo(
    () => filteredEntries.filter((entry) => selectedIndexIds.includes(entry.item.id)).length,
    [filteredEntries, selectedIndexIds],
  );

  const toggleSelectAllFiltered = () => {
    if (filteredEntries.length === 0) return;
    const filteredIds = filteredEntries.map((entry) => entry.item.id);
    if (filteredSelectedCount === filteredEntries.length) {
      setSelectedIndexIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedIndexIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const bulkRemoveSelected = async () => {
    if (selectedIndexIds.length === 0 || bulkBusy) return;
    const targets = filteredEntries.filter((entry) => selectedIndexIds.includes(entry.item.id));
    if (!targets.length || !window.confirm(`Remove ${targets.length} visible listing(s)? Custom listings will be deleted. Built-ins will be hidden.`)) return;
    setBulkBusy(true);
    try {
      let latest = items;
      for (const entry of targets) {
        latest = entry.isBuiltin
          ? await saveServerRecord({ ...entry.item, hidden: true })
          : await deleteServerRecord(entry.item.id);
      }
      syncNextItems(latest);
      if (editingId && selectedIndexIds.includes(editingId)) setEditingId(null);
      setSelectedIndexIds([]);
      setConfirmDeleteId(null);
      setStatusMessage(`Removed ${targets.length} listing(s).`);
    } catch (err) {
      if (!(err instanceof AdminAuthError)) {
        setStatusMessage(err instanceof Error ? err.message : "Bulk remove failed.");
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkRestoreSelected = async () => {
    if (selectedIndexIds.length === 0 || bulkBusy) return;
    const targets = filteredEntries.filter(
      (entry) => selectedIndexIds.includes(entry.item.id) && (entry.isHidden || entry.isModified),
    );
    if (!targets.length || !window.confirm(`Restore or reset ${targets.length} listing(s)? Built-in edits will be reset.`)) return;
    setBulkBusy(true);
    try {
      let latest = items;
      for (const entry of targets) {
        latest = entry.isBuiltin && !entry.isHidden
          ? await deleteServerRecord(entry.item.id)
          : await saveServerRecord({ ...entry.item, hidden: false });
      }
      syncNextItems(latest);
      setSelectedIndexIds([]);
      setConfirmDeleteId(null);
      setStatusMessage(`Restored ${targets.length} listing(s).`);
    } catch (err) {
      if (!(err instanceof AdminAuthError)) {
        setStatusMessage(err instanceof Error ? err.message : "Bulk restore failed.");
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleImportJson = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const imported = sanitizeContentIndex(parsed);
      if (imported.length === 0) {
        setStatusMessage("No valid items in JSON.");
        return;
      }
      setBulkBusy(true);
      let latest = items;
      for (const entry of imported) {
        latest = await saveServerRecord(entry);
      }
      syncNextItems(latest);
      setStatusMessage(`Imported ${imported.length} item(s).`);
    } catch (err) {
      if (!(err instanceof AdminAuthError)) {
        setStatusMessage(err instanceof Error ? err.message : "Could not import JSON.");
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(items, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "barron47-content-index.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (authChecking) {
    return (
      <main className="admin-auth-shell">
        <div className="admin-auth-card">
          <div className="admin-auth-head">
            <h1>Admin</h1>
          </div>
        </div>
      </main>
    );
  }

  if (!unlocked) {
    return (
      <main className="admin-auth-shell">
        <div className="admin-auth-card">
          <div className="admin-auth-head">
            <h1>Admin Access Required</h1>
          </div>

          <div style={{ display: "grid", gap: "14px", fontSize: "13px", lineHeight: 1.5, textAlign: "left" }}>
            {signedInUser ? (
              <p className="admin-error" role="alert" style={{ margin: 0 }}>
                Signed in as <strong>{signedInUser}</strong>. This console is only accessible to
                accounts with the <strong>admin</strong> role.
              </p>
            ) : (
              <p style={{ margin: 0, color: "#333333" }}>
                Sign in with an <strong>admin</strong> account to open the admin console.
              </p>
            )}

            <div className="admin-auth-actions" style={{ marginTop: 0, alignItems: "center" }}>
              {!signedInUser && (
                <Link href="/login?next=/admin" className="admin-btn-primary">
                  Sign In
                </Link>
              )}
              <Link href="/" className="admin-btn-ghost">
                ← Back to barron47
              </Link>
            </div>
          </div>

          <div className="admin-auth-footer">
            <span>{authConfigured ? "Role-gated" : ""}</span>
            <span>{devBypassAllowed ? "Local" : ""}</span>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <div className="admin-brand">
          <strong>barron47.com &mdash; Admin</strong>
          <span className="admin-storage-pill">
            {storageMode === "disk" ? "DISK" : "LOCAL"}
          </span>
        </div>

        <nav className="admin-nav" aria-label="Admin sections">
          <button type="button" className={tab === "health" ? "admin-tab active" : "admin-tab"} onClick={() => setTab("health")}>Health</button>
          <button type="button" className={tab === "showcard" ? "admin-tab active" : "admin-tab"} onClick={() => setTab("showcard")}>Showcard</button>
          <button type="button" className={tab === "desktop-icons" ? "admin-tab active" : "admin-tab"} onClick={() => setTab("desktop-icons")}>App Icons</button>
          {["shelf", "reader"].map((app) => (
            <button key={app} type="button"
              className={isContentTab && indexFilterApp === app ? "admin-tab active" : "admin-tab"}
              onClick={() => openLibrary(app)}>
              {app === "reader" ? "Cartesian" : "Shelf"}
            </button>
          ))}
          <button type="button" className={tab === "docs" ? "admin-tab active" : "admin-tab"}
            onClick={() => void openDocs()}>
            Docs
          </button>
          <button type="button"
            className={isContentTab && !["shelf", "reader"].includes(indexFilterApp) ? "admin-tab active" : "admin-tab"}
            onClick={() => openLibrary("all")}>
            All content
          </button>
          <button
            type="button"
            className={tab === "chat" ? "admin-tab active" : "admin-tab"}
            onClick={() => {
              setTab("chat");
              setChatConfirmClear(false);
              void fetch("/api/admin/chat", { credentials: "same-origin", cache: "no-store" })
                .then((res) => (res.ok ? res.json() : null))
                .then((raw) => {
                  const data = raw as {
                    count?: number;
                    backupDir?: string;
                    backups?: ChatBackupEntry[];
                  } | null;
                  if (!data) return;
                  if (typeof data.count === "number") setChatCount(data.count);
                  if (typeof data.backupDir === "string") setChatBackupDir(data.backupDir);
                  if (Array.isArray(data.backups)) setChatBackups(data.backups);
                })
                .catch(() => {});
              void fetch("/api/admin/canvas-backups", { cache: "no-store" })
                .then((res) => (res.ok ? res.json() : null))
                .then((raw) => {
                  const data = raw as {
                    strokeCount?: number;
                    backupDir?: string;
                    backups?: Array<{ filename: string; dateKey: string; bytes: number }>;
                  } | null;
                  if (!data) return;
                  if (typeof data.strokeCount === "number") setCanvasStrokeCount(data.strokeCount);
                  if (typeof data.backupDir === "string") setCanvasBackupDir(data.backupDir);
                  if (Array.isArray(data.backups)) setCanvasBackups(data.backups);
                })
                .catch(() => {});
            }}
          >
            Chat
          </button>
          <button
            type="button"
            className={tab === "leaderboard" ? "admin-tab active" : "admin-tab"}
            onClick={() => {
              setTab("leaderboard");
              setLbConfirmDeleteId(null);
              setLbConfirmClearAll(false);
              setLbLoading(true);
              void Promise.all([
                fetch("/api/admin/leaderboard", { credentials: "same-origin", cache: "no-store" })
                  .then((res) => (res.ok ? res.json() : null))
                  .then((raw) => {
                    const data = raw as { entries?: ManagedLeaderboardEntry[] } | null;
                    if (Array.isArray(data?.entries)) setLbEntries(data.entries);
                  })
                  .catch(() => {}),
                fetch("/api/admin/typesite-leaderboard", { credentials: "same-origin", cache: "no-store" })
                  .then((res) => (res.ok ? res.json() : null))
                  .then((raw) => {
                    const data = raw as { entries?: ManagedTypesiteEntry[] } | null;
                    if (Array.isArray(data?.entries)) setTsEntries(data.entries);
                  })
                  .catch(() => {}),
                fetch("/api/admin/highcard-leaderboard", { credentials: "same-origin", cache: "no-store" })
                  .then((res) => (res.ok ? res.json() : null))
                  .then((raw) => {
                    const data = raw as { entries?: ManagedHighcardEntry[] } | null;
                    if (Array.isArray(data?.entries)) setHcEntries(data.entries);
                  })
                  .catch(() => {}),
              ]).finally(() => setLbLoading(false));
            }}
          >
            Leaderboard
          </button>
          <button
            type="button"
            className={tab === "users" ? "admin-tab active" : "admin-tab"}
            onClick={() => {
              setTab("users");
              setUserConfirmDeleteId(null);
              setUsersLoading(true);
              void fetch("/api/admin/users", { credentials: "same-origin", cache: "no-store" })
                .then((res) => (res.ok ? res.json() : null))
                .then((raw) => {
                  const data = raw as { users?: ManagedUser[] } | null;
                  if (Array.isArray(data?.users)) setManagedUsers(data.users);
                })
                .catch(() => {})
                .finally(() => setUsersLoading(false));
            }}
          >
            Users
          </button>
          <button
            type="button"
            className={tab === "barrongpt" ? "admin-tab active" : "admin-tab"}
            onClick={() => {
              setTab("barrongpt");
              void fetch("/api/admin/barrongpt", { credentials: "same-origin", cache: "no-store" })
                .then((res) => (res.ok ? res.json() : null))
                .then((raw) => {
                  const data = raw as { config?: BarronGptConfig } | null;
                  if (data?.config) setBgptConfig(data.config);
                })
                .catch(() => {});
            }}
          >
            barronGPT
          </button>
          <button
            type="button"
            className={tab === "preview" ? "admin-tab active" : "admin-tab"}
            onClick={() => {
              setTab("preview");
              void fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" })
                .then((res) => (res.ok ? res.json() : null))
                .then((raw) => {
                  const data = raw as { authenticated?: boolean; user?: PreviewSessionUser } | null;
                  setPreviewUser(data?.authenticated && data.user ? data.user : null);
                })
                .catch(() => setPreviewUser(null));
              void fetch("/api/admin/dev-mode", { credentials: "same-origin", cache: "no-store" })
                .then((res) => (res.ok ? res.json() : null))
                .then((raw) => {
                  const data = raw as { enabled?: boolean } | null;
                  setDevMode(Boolean(data?.enabled));
                })
                .catch(() => setDevMode(false));
            }}
          >
            View As
          </button>
          <button
            type="button"
            className={tab === "univision" ? "admin-tab active" : "admin-tab"}
            onClick={() => setTab("univision")}
          >
            Univision
          </button>
          <button
            type="button"
            className={tab === "roles" ? "admin-tab active" : "admin-tab"}
            onClick={() => setTab("roles")}
          >
            Roles
          </button>
        </nav>

        <div className="admin-top-right">
          <Link href="/" className="admin-btn-ghost">
            Desktop ↗
          </Link>
          <button
            type="button"
            className="admin-btn-ghost"
            onClick={() => {
              void fetch("/api/admin/logout", {
                method: "POST",
                credentials: "same-origin",
              }).finally(() => {
                setUnlocked(false);
              });
            }}
          >
            Lock
          </button>
        </div>
      </header>

      {statusMessage && (
        <div className="admin-toast" role="status">
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage(null)}>
            ×
          </button>
        </div>
      )}

      <div className="admin-content">
        <section className="admin-main">
          {tab === "health" && <HealthDashboard />}
          {tab === "showcard" && <ShowcardEditor />}
          {tab === "desktop-icons" && <DesktopIconsEditor />}
          {tab === "univision" && <UnivisionEditor />}
          {tab === "roles" && <RolesEditor />}
          {isContentTab && (
            <nav className="admin-subnav" aria-label="Content tools">
              <button type="button" className={tab === "index" ? "admin-subtab active" : "admin-subtab"}
                onClick={() => setTab("index")}>
                Library
              </button>
              <button type="button" className={tab === "upload" ? "admin-subtab active" : "admin-subtab"}
                onClick={() => {
                  if (!selectedFile) {
                    setFileTargetApp(indexFilterApp === "all" ? inferDefaultTargetApp(fileKind) : indexFilterApp);
                  } else if (indexFilterApp !== "all" && fileTargetApp !== indexFilterApp) {
                    if (!window.confirm("Move the pending upload to this app?")) return;
                    setFileTargetApp(indexFilterApp);
                  }
                  setTab("upload");
                }}>
                {uploading ? "Upload in progress" : selectedFile ? "Upload details" : "Upload file"}
              </button>
              {indexFilterApp === "shelf" && (
                <button type="button" className={tab === "server-file" ? "admin-subtab active" : "admin-subtab"}
                  onClick={() => setTab("server-file")}>
                  List server file
                </button>
              )}
              {(indexFilterApp === "reader" || indexFilterApp === "all" || tab === "article") && (
                <button type="button" className={tab === "article" ? "admin-subtab active" : "admin-subtab"}
                  onClick={() => setTab("article")}>
                  {articleDraft ? "Resume article" : "New article"}
                </button>
              )}
              {indexFilterApp === "reader" && (
                <button type="button" className="admin-subtab" onClick={() => void openDocs()}>
                  Manage linked Docs ↗
                </button>
              )}
            </nav>
          )}

          {tab === "server-file" && storageMode !== "disk" && (
            <div className="admin-panel">
              <p>The server library must be loaded before creating a listing.</p>
              <button type="button" className="admin-btn-ghost" onClick={() => void loadIndex()}>Reload library</button>
            </div>
          )}
          {tab === "server-file" && storageMode === "disk" && (
            <ExistingShelfFile
              listedFiles={new Set(managedEntries.flatMap(({ item }) =>
                item.targetApp === "shelf" && item.filename ? [item.filename] : []
              ))}
              uploadPoster={uploadBinaryFile}
              onSave={async (item) => {
                await persistItem(item);
                openLibrary("shelf");
                setStatusMessage(`Listed "${item.title}" in Shelf.`);
              }}
            />
          )}

          {tab === "upload" && (
            <form className="admin-panel" onSubmit={handleUploadSubmit}>
              <div className="admin-panel-head">
                <h2>Upload</h2>
                <span>/media · /uploads</span>
              </div>

              <div
                className={dragActive ? "admin-dropzone active" : "admin-dropzone"}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                  const dropped = event.dataTransfer.files?.[0];
                  if (dropped) applySelectedFile(dropped);
                }}
              >
                <input
                  id="admin-file-input"
                  disabled={uploading}
                  type="file"
                  accept=".mp4,.m4v,.mkv,.mov,.webm,.pdf,.md,.txt,.doc,.docx,.epub,.csv,.json,.png,.jpg,.jpeg,.webp,.mp3,.wav,.flac,.m4a,.ogg"
                  onChange={(event) => {
                    const picked = event.target.files?.[0];
                    if (picked) applySelectedFile(picked);
                  }}
                />
                <label htmlFor="admin-file-input">
                  {selectedFile ? (
                    <>
                      <strong>{selectedFile.name}</strong>
                      <span>
                        {formatFileSize(selectedFile.size)} · {selectedFile.type || "binary"}
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>Drop file or browse</strong>
                      <span>MP4, MKV, MOV, MP3, FLAC, PDF, MD, TXT, CSV, JSON</span>
                    </>
                  )}
                </label>
              </div>

              <div className="admin-form-grid">
                <label>
                  <span>Title</span>
                  <input
                    type="text"
                    value={fileTitle}
                    onChange={(event) => setFileTitle(event.target.value)}
                    placeholder="Display title"
                    required
                  />
                </label>

                <label>
                  <span>Content Type</span>
                  <select
                    value={fileKind}
                    onChange={(event) => {
                      const nextKind = event.target.value as ContentKind;
                      setFileKind(nextKind);
                      if (indexFilterApp === "all") setFileTargetApp(inferDefaultTargetApp(nextKind));
                      if (!supportsThumbnail(nextKind)) {
                        setThumbnailFile(null);
                      }
                    }}
                  >
                    <option value="movie">Movie / Video</option>
                    <option value="music">Music / Audio</option>
                    <option value="pdf">PDF / White Paper</option>
                    <option value="document">Document / Markdown / Text</option>
                    <option value="other">Other Asset</option>
                  </select>
                </label>

                <label>
                  <span>Target App</span>
                  <select
                    value={fileTargetApp}
                    onChange={(event) => setFileTargetApp(event.target.value)}
                  >
                    {APP_REGISTRY.map((app) => (
                      <option key={app.id} value={app.id}>
                        {app.name} ({app.status})
                      </option>
                    ))}
                    {knownAppIds.filter((id) => !APP_REGISTRY.some((app) => app.id === id)).map((id) => (
                      <option key={id} value={id}>{id}</option>
                    ))}
                    <option value="__custom__">+ New / Future App Slug…</option>
                  </select>
                </label>

                {fileTargetApp === "__custom__" && (
                  <label>
                    <span>Custom App Slug</span>
                    <input
                      type="text"
                      value={customAppSlug}
                      onChange={(event) => setCustomAppSlug(event.target.value)}
                      placeholder="e.g. research, archive, podcasts"
                      required
                    />
                  </label>
                )}

                {supportsThumbnail(fileKind) && (
                  <div className="admin-thumb-field span-2">
                    <span className="admin-field-label">
                      {fileKind === "movie" ? "Poster Thumbnail (2:3 Portrait)" : "Album / Track Cover Art"}
                    </span>
                    <div className="admin-thumb-row">
                      {thumbnailPreview ? (
                        <img
                          src={thumbnailPreview}
                          alt="Thumbnail preview"
                          className={
                            fileKind === "movie"
                              ? "admin-thumb-preview portrait"
                              : "admin-thumb-preview square"
                          }
                        />
                      ) : (
                        <div
                          className={
                            fileKind === "movie"
                              ? "admin-thumb-placeholder portrait"
                              : "admin-thumb-placeholder square"
                          }
                        >
                          No image
                        </div>
                      )}
                      <div className="admin-thumb-controls">
                        <input
                          id="admin-thumb-input"
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={(event) => {
                            const picked = event.target.files?.[0] ?? null;
                            setThumbnailFile(picked);
                          }}
                        />
                        {thumbnailFile && (
                          <button
                            type="button"
                            className="admin-btn-ghost"
                            onClick={() => setThumbnailFile(null)}
                          >
                            Remove Thumbnail
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {fileKind === "movie" && (
                  <>
                    <label>
                      <span>Year</span>
                      <input
                        type="number"
                        value={movieYear}
                        onChange={(event) => setMovieYear(event.target.value)}
                        placeholder="2024"
                      />
                    </label>
                    <label>
                      <span>Director</span>
                      <input
                        type="text"
                        value={movieDirector}
                        onChange={(event) => setMovieDirector(event.target.value)}
                        placeholder="Director name"
                      />
                    </label>
                    <label>
                      <span>Genre</span>
                      <select
                        value={movieGenre}
                        onChange={(event) => setMovieGenre(event.target.value)}
                      >
                        <option value="Documentary">Documentary</option>
                        <option value="Crime">Crime</option>
                        <option value="Thriller">Thriller</option>
                        <option value="Sci-Fi">Sci-Fi</option>
                        <option value="Drama">Drama</option>
                      </select>
                    </label>
                  </>
                )}

                <label className="span-2">
                  <span>Tags (comma separated)</span>
                  <input
                    type="text"
                    value={fileTags}
                    onChange={(event) => setFileTags(event.target.value)}
                    placeholder="whitepaper, policy, cinema"
                  />
                </label>

                <label className="span-2">
                  <span>Summary / Notes</span>
                  <textarea
                    rows={3}
                    value={fileSummary}
                    onChange={(event) => setFileSummary(event.target.value)}
                    placeholder="Optional short description"
                  />
                </label>
              </div>

              {fileKind === "movie" && fileTargetApp === "shelf" && (
                <SubtitleEditor drafts={uploadSubtitles} onChange={setUploadSubtitles} disabled={uploading} />
              )}
              {selectedFile && (uploading || uploadError) && (
                <div>
                  <progress aria-label="File saved on server" value={uploadProgress} max={selectedFile.size || 1} />
                  <p role="status">
                    {uploading ? uploadPhase : "Upload stopped"} · {formatFileSize(uploadProgress)} of {formatFileSize(selectedFile.size)} saved
                  </p>
                </div>
              )}

              {uploadError && (
                <p className="admin-error" role="alert">
                  {uploadError}
                </p>
              )}

              <div className="admin-form-actions">
                <button type="submit" className="admin-btn-primary" disabled={uploading}>
                  {uploading ? "Uploading…" : uploadError ? "Retry upload" : "Upload"}
                </button>
              </div>
            </form>
          )}

          {tab === "article" && (
            <div className="admin-panel">
              <div className="admin-panel-head">
                <h2>{articleDraft?.editingItemId ? "Edit Article" : "Web Article"}</h2>
                <button type="button" className="admin-btn-ghost" onClick={openBlankArticle}>
                  New Blank
                </button>
              </div>

              <form className="admin-url-row" onSubmit={handleExtractArticle}>
                <input
                  type="url"
                  value={articleUrl}
                  onChange={(event) => setArticleUrl(event.target.value)}
                  placeholder="https://..."
                  required
                />
                <button type="submit" className="admin-btn-primary" disabled={extracting}>
                  {extracting ? "Extracting…" : "Extract"}
                </button>
              </form>

              {extractError && !articleDraft && (
                <p className="admin-error" role="alert">
                  {extractError}
                </p>
              )}

              {articleDraft && (
                <ArticleEditor
                  draft={articleDraft}
                  onChange={setArticleDraft}
                  onUploadImage={uploadEditorImage}
                  onSave={() => void handlePublishArticle()}
                  onCancel={() => {
                    setArticleDraft(null);
                    setTab("index");
                    setExtractError("");
                  }}
                  saving={publishingArticle}
                  error={extractError}
                />
              )}
            </div>
          )}

          {tab === "index" && (
            <div className="admin-panel">
              <div className="admin-panel-head">
                <h2>{indexFilterApp === "all" ? "All content" : appName(indexFilterApp)} ({filteredEntries.length})</h2>
                {indexFilterApp === "all" && (
                <div className="admin-index-controls">
                  <label className="admin-btn-ghost admin-file-btn">
                    Import JSON
                    <input
                      type="file"
                      accept="application/json,.json"
                      disabled={bulkBusy}
                      onChange={(event) => void handleImportJson(event)}
                    />
                  </label>
                  <button type="button" className="admin-btn-ghost" onClick={handleExportJson}>
                    Export index JSON
                  </button>
                </div>
                )}
              </div>

              <div className="admin-index-filters">
                <input
                  type="search"
                  className="admin-index-search"
                  value={indexQuery}
                  onChange={(event) => { setIndexQuery(event.target.value); setSelectedIndexIds([]); setConfirmDeleteId(null); }}
                  placeholder="Search title, filename, tags, id…"
                  aria-label="Search listings"
                />
                <select
                  value={indexFilterApp}
                  onChange={(event) => openLibrary(event.target.value)}
                  aria-label="Filter by target app"
                >
                  <option value="all">All apps</option>
                  {knownAppIds.map((id) => (
                    <option key={id} value={id}>
                      {appName(id)}
                    </option>
                  ))}
                </select>
                <select
                  value={indexFilterKind}
                  onChange={(event) => { setIndexFilterKind(event.target.value); setSelectedIndexIds([]); setConfirmDeleteId(null); }}
                  aria-label="Filter by kind"
                >
                  <option value="all">All types</option>
                  <option value="movie">movie</option>
                  <option value="article">article</option>
                  <option value="pdf">pdf</option>
                  <option value="music">music</option>
                  <option value="document">Document</option>
                  <option value="other">Other</option>
                </select>
                <select
                  value={indexFilterStatus}
                  onChange={(event) => { setIndexFilterStatus(event.target.value as IndexStatusFilter); setSelectedIndexIds([]); setConfirmDeleteId(null); }}
                  aria-label="Filter by status"
                >
                  <option value="active">Active</option>
                  <option value="hidden">Hidden</option>
                  <option value="all">All status</option>
                </select>
                <select
                  value={indexSort}
                  onChange={(event) => setIndexSort(event.target.value as IndexSortKey)}
                  aria-label="Sort listings"
                >
                  <option value="newest">Newest</option>
                  <option value="title">Title</option>
                  <option value="type">App / Type</option>
                </select>
              </div>

              {filteredEntries.length > 0 && (
                <div className="admin-index-bulkbar">
                  <label className="admin-select-all">
                    <input
                      type="checkbox"
                      checked={
                        filteredEntries.length > 0 && filteredSelectedCount === filteredEntries.length
                      }
                      onChange={toggleSelectAllFiltered}
                    />
                    <span>Select all ({filteredEntries.length})</span>
                  </label>
                  {filteredSelectedCount > 0 && (
                    <div className="admin-bulk-actions">
                      <span className="admin-bulk-count">{filteredSelectedCount} selected</span>
                      <button
                        type="button"
                        className="admin-btn-danger"
                        disabled={bulkBusy}
                        onClick={() => void bulkRemoveSelected()}
                      >
                        Remove Selected
                      </button>
                      <button
                        type="button"
                        className="admin-btn-ghost"
                        disabled={bulkBusy}
                        onClick={() => void bulkRestoreSelected()}
                      >
                        Restore Selected
                      </button>
                      <button
                        type="button"
                        className="admin-btn-ghost"
                        disabled={bulkBusy}
                        onClick={() => setSelectedIndexIds([])}
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>
              )}

              {filteredEntries.length === 0 ? (
                <div className="admin-empty">
                  <p>No items.</p>
                </div>
              ) : (
                <div className="admin-index-table">
                  {filteredEntries.map((entry) => {
                    const { item } = entry;
                    const slug = linkedDoc(item);
                    const selected = selectedIndexIds.includes(item.id);
                    const confirming = confirmDeleteId === item.id;
                    return (
                      <article
                        key={item.id}
                        className={entry.isHidden ? "admin-index-row is-hidden" : "admin-index-row"}
                      >
                        <label className="admin-row-check">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleSelectIndexId(item.id)}
                            aria-label={`Select ${item.title}`}
                          />
                        </label>
                        <div className="admin-index-main">
                          <div className="admin-index-badges">
                            <span className="admin-app-pill">{appName(item.targetApp)}</span>
                            <span className="admin-kind-pill">{slug ? "DOCS LINK" : item.kind.toUpperCase()}</span>
                            {entry.isBuiltin && (
                              <span className="admin-status-pill builtin">BUILT-IN</span>
                            )}
                            {entry.isModified && (
                              <span className="admin-status-pill modified">MODIFIED</span>
                            )}
                            {entry.isHidden && (
                              <span className="admin-status-pill hidden">HIDDEN</span>
                            )}
                            {item.year ? <span>{item.year}</span> : null}
                            {item.resolution ? <span>{item.resolution}</span> : null}
                            {item.sizeBytes ? <span>{formatFileSize(item.sizeBytes)}</span> : null}
                            {item.article ? <span>{item.article.wordCount} words</span> : null}
                          </div>
                          <strong>{item.title}</strong>
                          <p>{item.summary}</p>
                          {item.filename && <code>{item.filename}</code>}
                          {item.sourceUrl && (
                            <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer">
                              {item.sourceUrl}
                            </a>
                          )}
                        </div>
                        <div className="admin-index-actions">
                          <a
                            href={slug ? item.sourceUrl : getDeepLinkHref(item)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-btn-ghost"
                          >
                            Open ↗
                          </a>
                          {slug && (
                            <button type="button" className="admin-btn-ghost" onClick={() => void openDocs(slug)}>
                              Edit in Docs
                            </button>
                          )}
                          {!slug && item.kind === "article" && (
                            <button
                              type="button"
                              className="admin-btn-ghost"
                              onClick={() => openArticleInEditor(item)}
                            >
                              Edit Body
                            </button>
                          )}
                          <button
                            type="button"
                            className="admin-btn-ghost"
                            onClick={() => startEditingItem(item)}
                          >
                            Edit listing
                          </button>
                          {(entry.isModified || entry.isHidden) && (
                            <button
                              type="button"
                              className="admin-btn-ghost"
                              onClick={() => void restoreManagedEntry(entry)}
                            >
                              {entry.isHidden ? "Restore" : "Reset"}
                            </button>
                          )}
                          {!entry.isHidden &&
                            (confirming ? (
                              <>
                                <button
                                  type="button"
                                  className="admin-btn-danger"
                                  onClick={() => void removeManagedEntry(entry)}
                                >
                                  Confirm?
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn-ghost"
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="admin-btn-danger"
                                onClick={() => setConfirmDeleteId(item.id)}
                              >
                                {entry.isBuiltin ? "Hide" : slug ? "Unlink" : "Delete"}
                              </button>
                            ))}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {tab === "chat" && (
            <div className="admin-panel">
              <div className="admin-panel-head">
                <h2>Site Chat</h2>
                <span>{chatCount} messages</span>
              </div>

              <p style={{ fontSize: "13px", opacity: 0.85, margin: "0 0 12px" }}>
                Backups are saved outside the website files at:{" "}
                <code>{chatBackupDir}</code>
              </p>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "16px" }}>
                <button
                  type="button"
                  className="admin-btn-ghost"
                  disabled={chatBusy || chatCount === 0}
                  onClick={() => {
                    setChatBusy(true);
                    void fetch("/api/admin/chat", {
                      method: "POST",
                      credentials: "same-origin",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "backup" }),
                    })
                      .then(async (res) => {
                        const data = (await res.json().catch(() => ({}))) as {
                          error?: string;
                          count?: number;
                          backupFile?: string | null;
                          backupDir?: string;
                          backups?: ChatBackupEntry[];
                        };
                        if (!res.ok) throw new Error(data.error || "Backup failed.");
                        if (typeof data.count === "number") setChatCount(data.count);
                        if (typeof data.backupDir === "string") setChatBackupDir(data.backupDir);
                        if (Array.isArray(data.backups)) setChatBackups(data.backups);
                        setStatusMessage(
                          data.backupFile
                            ? `Backed up chat to ${data.backupFile}`
                            : "No messages to back up.",
                        );
                      })
                      .catch((err) => {
                        setStatusMessage(err instanceof Error ? err.message : "Backup failed.");
                      })
                      .finally(() => setChatBusy(false));
                  }}
                >
                  Backup Now
                </button>

                {chatConfirmClear ? (
                  <>
                    <button
                      type="button"
                      className="admin-btn-danger"
                      disabled={chatBusy}
                      onClick={() => {
                        setChatBusy(true);
                        void fetch("/api/admin/chat", {
                          method: "POST",
                          credentials: "same-origin",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "clear" }),
                        })
                          .then(async (res) => {
                            const data = (await res.json().catch(() => ({}))) as {
                              error?: string;
                              count?: number;
                              clearedCount?: number;
                              backupFile?: string | null;
                              backupDir?: string;
                              backups?: ChatBackupEntry[];
                            };
                            if (!res.ok) throw new Error(data.error || "Clear failed.");
                            setChatCount(typeof data.count === "number" ? data.count : 0);
                            if (typeof data.backupDir === "string") setChatBackupDir(data.backupDir);
                            if (Array.isArray(data.backups)) setChatBackups(data.backups);
                            setChatConfirmClear(false);
                            setStatusMessage(
                              data.backupFile
                                ? `Cleared ${data.clearedCount ?? 0} messages (saved to ${data.backupFile})`
                                : "Chat was already empty.",
                            );
                          })
                          .catch((err) => {
                            setStatusMessage(err instanceof Error ? err.message : "Clear failed.");
                          })
                          .finally(() => setChatBusy(false));
                      }}
                    >
                      Confirm Backup &amp; Clear
                    </button>
                    <button
                      type="button"
                      className="admin-btn-ghost"
                      disabled={chatBusy}
                      onClick={() => setChatConfirmClear(false)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="admin-btn-danger"
                    disabled={chatBusy}
                    onClick={() => setChatConfirmClear(true)}
                  >
                    Clear Chat (Backup First)
                  </button>
                )}
              </div>

              <div className="admin-panel-head" style={{ marginTop: "8px" }}>
                <h2>Saved Backups</h2>
                <span>{chatBackups.length}</span>
              </div>

              {chatBackups.length === 0 ? (
                <p style={{ fontSize: "13px", opacity: 0.75, marginTop: "10px" }}>
                  No chat backups yet.
                </p>
              ) : (
                <div className="admin-index-list" style={{ marginTop: "8px" }}>
                  {chatBackups.map((b) => (
                    <article key={b.filename} className="admin-index-card">
                      <div>
                        <strong>{b.filename}</strong>
                        <div style={{ fontSize: "12px", opacity: 0.75 }}>
                          {formatFileSize(b.sizeBytes)} · {new Date(b.createdAt).toLocaleString()}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              <div className="admin-panel-head" style={{ marginTop: "18px" }}>
                <h2>Daily Canvas Backups ({canvasStrokeCount} live strokes)</h2>
                <span>{canvasBackups.length}</span>
              </div>
              <p style={{ fontSize: "12px", opacity: 0.75, margin: "4px 0 8px" }}>
                Folder: <code>{canvasBackupDir}</code> (automatic 1×/day, 30-day retention)
              </p>
              <div style={{ display: "flex", gap: "8px", marginBottom: "10px" }}>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={canvasBackupBusy}
                  onClick={() => {
                    setCanvasBackupBusy(true);
                    void fetch("/api/admin/canvas-backups", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "backup" }),
                    })
                      .then(async (res) => {
                        const data = (await res.json()) as {
                          error?: string;
                          strokeCount?: number;
                          backupFile?: string;
                          backupDir?: string;
                          backups?: Array<{ filename: string; dateKey: string; bytes: number }>;
                        };
                        if (!res.ok) throw new Error(data.error || "Canvas backup failed.");
                        if (typeof data.strokeCount === "number") setCanvasStrokeCount(data.strokeCount);
                        if (typeof data.backupDir === "string") setCanvasBackupDir(data.backupDir);
                        if (Array.isArray(data.backups)) setCanvasBackups(data.backups);
                        setStatusMessage(`Saved canvas backup ${data.backupFile ?? ""}`);
                      })
                      .catch((err) => setStatusMessage(err instanceof Error ? err.message : "Canvas backup failed."))
                      .finally(() => setCanvasBackupBusy(false));
                  }}
                >
                  {canvasBackupBusy ? "Working…" : "Backup Canvas Now"}
                </button>
              </div>
              {canvasBackups.length === 0 ? (
                <p style={{ fontSize: "13px", opacity: 0.75 }}>No canvas backups yet.</p>
              ) : (
                <div className="admin-index-list">
                  {canvasBackups.map((b) => (
                    <article key={b.filename} className="admin-index-card">
                      <div>
                        <strong>{b.filename}</strong>
                        <div style={{ fontSize: "12px", opacity: 0.75 }}>
                          {formatFileSize(b.bytes)} · {b.dateKey}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="admin-btn-ghost"
                        disabled={canvasBackupBusy}
                        onClick={() => {
                          setCanvasBackupBusy(true);
                          void fetch("/api/admin/canvas-backups", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "restore", filename: b.filename }),
                          })
                            .then(async (res) => {
                              const data = (await res.json()) as { error?: string; strokeCount?: number };
                              if (!res.ok) throw new Error(data.error || "Restore failed.");
                              if (typeof data.strokeCount === "number") setCanvasStrokeCount(data.strokeCount);
                              setStatusMessage(`Restored canvas from ${b.filename} (${data.strokeCount ?? 0} strokes)`);
                            })
                            .catch((err) => setStatusMessage(err instanceof Error ? err.message : "Restore failed."))
                            .finally(() => setCanvasBackupBusy(false));
                        }}
                      >
                        Restore
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "leaderboard" && (
            <div className="admin-panel" style={{ display: "grid", gap: "12px" }}>
              <div className="admin-subnav" role="tablist" aria-label="Leaderboard games">
                <button
                  type="button"
                  role="tab"
                  aria-selected={lbApp === "tetris"}
                  className={lbApp === "tetris" ? "admin-subtab active" : "admin-subtab"}
                  onClick={() => {
                    setLbApp("tetris");
                    setLbConfirmDeleteId(null);
                    setLbConfirmClearAll(false);
                    setLbLoading(true);
                    void fetch("/api/admin/leaderboard", { credentials: "same-origin", cache: "no-store" })
                      .then((res) => (res.ok ? res.json() : null))
                      .then((raw) => {
                        const data = raw as { entries?: ManagedLeaderboardEntry[] } | null;
                        if (Array.isArray(data?.entries)) setLbEntries(data.entries);
                      })
                      .finally(() => setLbLoading(false));
                  }}
                >
                  Tetris ({lbEntries.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={lbApp === "typesite"}
                  className={lbApp === "typesite" ? "admin-subtab active" : "admin-subtab"}
                  onClick={() => {
                    setLbApp("typesite");
                    setLbConfirmDeleteId(null);
                    setLbConfirmClearAll(false);
                    setLbLoading(true);
                    void fetch("/api/admin/typesite-leaderboard", {
                      credentials: "same-origin",
                      cache: "no-store",
                    })
                      .then((res) => (res.ok ? res.json() : null))
                      .then((raw) => {
                        const data = raw as { entries?: ManagedTypesiteEntry[] } | null;
                        if (Array.isArray(data?.entries)) setTsEntries(data.entries);
                      })
                      .finally(() => setLbLoading(false));
                  }}
                >
                  TypeSite ({tsEntries.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={lbApp === "highcard"}
                  className={lbApp === "highcard" ? "admin-subtab active" : "admin-subtab"}
                  onClick={() => {
                    setLbApp("highcard");
                    setLbConfirmDeleteId(null);
                    setLbConfirmClearAll(false);
                    setLbLoading(true);
                    void fetch("/api/admin/highcard-leaderboard", {
                      credentials: "same-origin",
                      cache: "no-store",
                    })
                      .then((res) => (res.ok ? res.json() : null))
                      .then((raw) => {
                        const data = raw as { entries?: ManagedHighcardEntry[] } | null;
                        if (Array.isArray(data?.entries)) setHcEntries(data.entries);
                      })
                      .finally(() => setLbLoading(false));
                  }}
                >
                  HIGHCARD ({hcEntries.length})
                </button>
              </div>

              <div className="admin-panel-head">
                <h2>
                  {lbApp === "typesite"
                    ? "TypeSite"
                    : lbApp === "highcard"
                      ? "HIGHCARD"
                      : "Tetris"}{" "}
                  Leaderboard Management
                </h2>
                <span>
                  {lbApp === "typesite"
                    ? tsEntries.length
                    : lbApp === "highcard"
                      ? hcEntries.length
                      : lbEntries.length}{" "}
                  / 100
                </span>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                <input
                  type="search"
                  placeholder="Filter by username..."
                  value={lbQuery}
                  onChange={(e) => setLbQuery(e.target.value)}
                  style={{ flex: 1, minWidth: "180px", padding: "6px 10px" }}
                />
                <button
                  type="button"
                  className="admin-btn-ghost"
                  disabled={lbLoading}
                  onClick={() => {
                    setLbLoading(true);
                    const endpoint =
                      lbApp === "typesite"
                        ? "/api/admin/typesite-leaderboard"
                        : lbApp === "highcard"
                          ? "/api/admin/highcard-leaderboard"
                          : "/api/admin/leaderboard";
                    void fetch(endpoint, { credentials: "same-origin", cache: "no-store" })
                      .then((res) => (res.ok ? res.json() : null))
                      .then((raw) => {
                        if (lbApp === "typesite") {
                          const data = raw as { entries?: ManagedTypesiteEntry[] } | null;
                          if (Array.isArray(data?.entries)) setTsEntries(data.entries);
                        } else if (lbApp === "highcard") {
                          const data = raw as { entries?: ManagedHighcardEntry[] } | null;
                          if (Array.isArray(data?.entries)) setHcEntries(data.entries);
                        } else {
                          const data = raw as { entries?: ManagedLeaderboardEntry[] } | null;
                          if (Array.isArray(data?.entries)) setLbEntries(data.entries);
                        }
                      })
                      .finally(() => setLbLoading(false));
                  }}
                >
                  {lbLoading ? "Refreshing…" : "Refresh"}
                </button>
                {lbConfirmClearAll ? (
                  <>
                    <button
                      type="button"
                      className="admin-btn-danger"
                      onClick={() => {
                        const endpoint =
                          lbApp === "typesite"
                            ? "/api/admin/typesite-leaderboard"
                            : lbApp === "highcard"
                              ? "/api/admin/highcard-leaderboard"
                              : "/api/admin/leaderboard";
                        void fetch(endpoint, {
                          method: "DELETE",
                          credentials: "same-origin",
                        })
                          .then(async (res) => {
                            const data = (await res.json().catch(() => ({}))) as {
                              error?: string;
                              entries?: unknown[];
                            };
                            if (!res.ok) throw new Error(data.error || "Clear failed.");
                            if (lbApp === "typesite") {
                              setTsEntries(
                                Array.isArray(data.entries) ? (data.entries as ManagedTypesiteEntry[]) : [],
                              );
                            } else if (lbApp === "highcard") {
                              setHcEntries(
                                Array.isArray(data.entries) ? (data.entries as ManagedHighcardEntry[]) : [],
                              );
                            } else {
                              setLbEntries(
                                Array.isArray(data.entries)
                                  ? (data.entries as ManagedLeaderboardEntry[])
                                  : [],
                              );
                            }
                            setLbConfirmClearAll(false);
                            setStatusMessage(
                              `Cleared ${
                                lbApp === "typesite"
                                  ? "TypeSite"
                                  : lbApp === "highcard"
                                    ? "HIGHCARD"
                                    : "Tetris"
                              } leaderboard.`,
                            );
                          })
                          .catch((err) => {
                            setStatusMessage(err instanceof Error ? err.message : "Clear failed.");
                          });
                      }}
                    >
                      Confirm Clear All
                    </button>
                    <button
                      type="button"
                      className="admin-btn-ghost"
                      onClick={() => setLbConfirmClearAll(false)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="admin-btn-danger"
                    disabled={
                      (lbApp === "typesite"
                        ? tsEntries.length
                        : lbApp === "highcard"
                          ? hcEntries.length
                          : lbEntries.length) === 0
                    }
                    onClick={() => setLbConfirmClearAll(true)}
                  >
                    Clear All
                  </button>
                )}
              </div>

              {lbApp === "typesite" ? (
                lbLoading && tsEntries.length === 0 ? (
                  <p style={{ fontSize: "13px", opacity: 0.75 }}>Loading leaderboard…</p>
                ) : tsEntries.length === 0 ? (
                  <p style={{ fontSize: "13px", opacity: 0.75 }}>TypeSite leaderboard is currently empty.</p>
                ) : (
                  <div className="admin-index-list">
                    {tsEntries
                      .filter((entry) => {
                        const q = lbQuery.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          entry.username.toLowerCase().includes(q) ||
                          entry.userId.toLowerCase().includes(q)
                        );
                      })
                      .map((entry) => {
                        const flagUrl = getFlagUrl(entry.flag);
                        const nameColors = entry.color ? getContrastBoxColors(entry.color, "#111111") : null;
                        return (
                          <article
                            key={entry.id}
                            className="admin-index-card"
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: "10px",
                            }}
                          >
                            <div style={{ display: "grid", gap: "3px", minWidth: 0 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                                <strong>#{entry.rank}</strong>
                                {entry.avatarUrl && (
                                  <img
                                    src={entry.avatarUrl}
                                    alt=""
                                    width={18}
                                    height={18}
                                    style={{
                                      width: 18,
                                      height: 18,
                                      borderRadius: 3,
                                      objectFit: "cover",
                                      border: "1px solid rgba(0,0,0,0.25)",
                                    }}
                                  />
                                )}
                                {flagUrl && (
                                  <img
                                    src={flagUrl}
                                    alt=""
                                    width={15}
                                    height={10}
                                    style={{
                                      width: 15,
                                      height: 10,
                                      imageRendering: "pixelated",
                                      border: "1px solid rgba(0,0,0,0.25)",
                                    }}
                                  />
                                )}
                                <strong
                                  style={
                                    nameColors
                                      ? {
                                          color: nameColors.color,
                                          backgroundColor: nameColors.backgroundColor,
                                          border: `1px solid ${nameColors.borderColor}`,
                                          borderRadius: 4,
                                          padding: "1px 6px",
                                        }
                                      : undefined
                                  }
                                >
                                  {entry.username}
                                </strong>
                                <span style={{ fontWeight: 700 }}>{entry.wpm} wpm</span>
                              </div>
                              <div style={{ fontSize: "12px", opacity: 0.75 }}>
                                {entry.accuracy}% acc · raw {entry.rawWpm} · {entry.elapsedSec}s ·{" "}
                                {new Date(entry.createdAt).toLocaleString()}
                              </div>
                            </div>

                            <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                              {lbConfirmDeleteId === entry.id ? (
                                <>
                                  <button
                                    type="button"
                                    className="admin-btn-danger"
                                    onClick={() => {
                                      void fetch(
                                        `/api/admin/typesite-leaderboard/${encodeURIComponent(entry.id)}`,
                                        { method: "DELETE", credentials: "same-origin" },
                                      )
                                        .then(async (res) => {
                                          const data = (await res.json().catch(() => ({}))) as {
                                            error?: string;
                                            entries?: ManagedTypesiteEntry[];
                                          };
                                          if (!res.ok) throw new Error(data.error || "Delete failed.");
                                          if (Array.isArray(data.entries)) setTsEntries(data.entries);
                                          setLbConfirmDeleteId(null);
                                          setStatusMessage(
                                            `Removed ${entry.username}'s score (${entry.wpm} wpm).`,
                                          );
                                        })
                                        .catch((err) => {
                                          setStatusMessage(
                                            err instanceof Error ? err.message : "Delete failed.",
                                          );
                                        });
                                    }}
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-btn-ghost"
                                    onClick={() => setLbConfirmDeleteId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="admin-btn-ghost"
                                  onClick={() => setLbConfirmDeleteId(entry.id)}
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                  </div>
                )
              ) : lbApp === "highcard" ? (
                lbLoading && hcEntries.length === 0 ? (
                  <p style={{ fontSize: "13px", opacity: 0.75 }}>Loading leaderboard…</p>
                ) : hcEntries.length === 0 ? (
                  <p style={{ fontSize: "13px", opacity: 0.75 }}>HIGHCARD leaderboard is currently empty.</p>
                ) : (
                  <div className="admin-index-list">
                    {hcEntries
                      .filter((entry) => {
                        const q = lbQuery.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          entry.username.toLowerCase().includes(q) ||
                          entry.userId.toLowerCase().includes(q)
                        );
                      })
                      .map((entry) => {
                        const flagUrl = getFlagUrl(entry.flag);
                        const nameColors = entry.color ? getContrastBoxColors(entry.color, "#111111") : null;
                        return (
                          <article
                            key={entry.id}
                            className="admin-index-card"
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: "10px",
                            }}
                          >
                            <div style={{ display: "grid", gap: "3px", minWidth: 0 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                                <strong>#{entry.rank}</strong>
                                {entry.avatarUrl && (
                                  <img
                                    src={entry.avatarUrl}
                                    alt=""
                                    width={18}
                                    height={18}
                                    style={{
                                      width: 18,
                                      height: 18,
                                      borderRadius: 3,
                                      objectFit: "cover",
                                      border: "1px solid rgba(0,0,0,0.25)",
                                    }}
                                  />
                                )}
                                {flagUrl && (
                                  <img
                                    src={flagUrl}
                                    alt=""
                                    width={15}
                                    height={10}
                                    style={{
                                      width: 15,
                                      height: 10,
                                      imageRendering: "pixelated",
                                      border: "1px solid rgba(0,0,0,0.25)",
                                    }}
                                  />
                                )}
                                <strong
                                  style={
                                    nameColors
                                      ? {
                                          color: nameColors.color,
                                          backgroundColor: nameColors.backgroundColor,
                                          border: `1px solid ${nameColors.borderColor}`,
                                          borderRadius: 4,
                                          padding: "1px 6px",
                                        }
                                      : undefined
                                  }
                                >
                                  {entry.username}
                                </strong>
                                {entry.won && <span title="Ante 8 Winner">★</span>}
                                <span style={{ fontWeight: 700 }}>Ante {entry.bestAnte}</span>
                              </div>
                              <div style={{ fontSize: "12px", opacity: 0.75 }}>
                                Best hand {entry.highestHand.toLocaleString()} ·{" "}
                                {new Date(entry.createdAt).toLocaleString()}
                              </div>
                            </div>

                            <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                              {lbConfirmDeleteId === entry.id ? (
                                <>
                                  <button
                                    type="button"
                                    className="admin-btn-danger"
                                    onClick={() => {
                                      void fetch(
                                        `/api/admin/highcard-leaderboard/${encodeURIComponent(entry.id)}`,
                                        { method: "DELETE", credentials: "same-origin" },
                                      )
                                        .then(async (res) => {
                                          const data = (await res.json().catch(() => ({}))) as {
                                            error?: string;
                                            entries?: ManagedHighcardEntry[];
                                          };
                                          if (!res.ok) throw new Error(data.error || "Delete failed.");
                                          if (Array.isArray(data.entries)) setHcEntries(data.entries);
                                          setLbConfirmDeleteId(null);
                                          setStatusMessage(
                                            `Removed ${entry.username}'s HIGHCARD score (Ante ${entry.bestAnte}).`,
                                          );
                                        })
                                        .catch((err) => {
                                          setStatusMessage(
                                            err instanceof Error ? err.message : "Delete failed.",
                                          );
                                        });
                                    }}
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-btn-ghost"
                                    onClick={() => setLbConfirmDeleteId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="admin-btn-ghost"
                                  onClick={() => setLbConfirmDeleteId(entry.id)}
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                  </div>
                )
              ) : lbLoading && lbEntries.length === 0 ? (
                <p style={{ fontSize: "13px", opacity: 0.75 }}>Loading leaderboard…</p>
              ) : lbEntries.length === 0 ? (
                <p style={{ fontSize: "13px", opacity: 0.75 }}>Leaderboard is currently empty.</p>
              ) : (
                <div className="admin-index-list">
                  {lbEntries
                    .filter((entry) => {
                      const q = lbQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        entry.username.toLowerCase().includes(q) ||
                        entry.userId.toLowerCase().includes(q)
                      );
                    })
                    .map((entry) => {
                      const flagUrl = getFlagUrl(entry.flag);
                      const nameColors = entry.color ? getContrastBoxColors(entry.color, "#111111") : null;
                      return (
                        <article
                          key={entry.id}
                          className="admin-index-card"
                          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}
                        >
                          <div style={{ display: "grid", gap: "3px", minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                              <strong>#{entry.rank}</strong>
                              {entry.avatarUrl && (
                                <img
                                  src={entry.avatarUrl}
                                  alt=""
                                  width={18}
                                  height={18}
                                  style={{
                                    width: 18,
                                    height: 18,
                                    borderRadius: 3,
                                    objectFit: "cover",
                                    border: "1px solid rgba(0,0,0,0.25)",
                                  }}
                                />
                              )}
                              {flagUrl && (
                                <img
                                  src={flagUrl}
                                  alt=""
                                  width={15}
                                  height={10}
                                  style={{ width: 15, height: 10, imageRendering: "pixelated", border: "1px solid rgba(0,0,0,0.25)" }}
                                />
                              )}
                              <strong
                                style={
                                  nameColors
                                    ? {
                                        color: nameColors.color,
                                        backgroundColor: nameColors.backgroundColor,
                                        border: `1px solid ${nameColors.borderColor}`,
                                        borderRadius: 4,
                                        padding: "1px 6px",
                                      }
                                    : undefined
                                }
                              >
                                {entry.username}
                              </strong>
                              <span style={{ fontWeight: 700 }}>{entry.score.toLocaleString()} pts</span>
                            </div>
                            <div style={{ fontSize: "12px", opacity: 0.75 }}>
                              Lv {entry.level} · {entry.lines} lines · {new Date(entry.createdAt).toLocaleString()}
                            </div>
                          </div>

                          <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                            {lbConfirmDeleteId === entry.id ? (
                              <>
                                <button
                                  type="button"
                                  className="admin-btn-danger"
                                  onClick={() => {
                                    void fetch(`/api/admin/leaderboard/${encodeURIComponent(entry.id)}`, {
                                      method: "DELETE",
                                      credentials: "same-origin",
                                    })
                                      .then(async (res) => {
                                        const data = (await res.json().catch(() => ({}))) as {
                                          error?: string;
                                          entries?: ManagedLeaderboardEntry[];
                                        };
                                        if (!res.ok) throw new Error(data.error || "Delete failed.");
                                        if (Array.isArray(data.entries)) setLbEntries(data.entries);
                                        setLbConfirmDeleteId(null);
                                        setStatusMessage(`Removed ${entry.username}'s score (${entry.score.toLocaleString()}).`);
                                      })
                                      .catch((err) => {
                                        setStatusMessage(err instanceof Error ? err.message : "Delete failed.");
                                      });
                                  }}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn-ghost"
                                  onClick={() => setLbConfirmDeleteId(null)}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="admin-btn-ghost"
                                onClick={() => setLbConfirmDeleteId(entry.id)}
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {tab === "users" && (() => {
            const q = userQuery.trim().toLowerCase();
            const t1Count = managedUsers.filter((u) => u.tier === "t1").length;
            const t2Count = managedUsers.filter((u) => u.tier === "t2").length;
            const adminCount = managedUsers.filter((u) => u.role === "admin").length;
            const filteredUsers = managedUsers.filter((u) => {
              if (userFilter === "t1" && u.tier !== "t1") return false;
              if (userFilter === "t2" && u.tier !== "t2") return false;
              if (userFilter === "admin" && u.role !== "admin") return false;
              if (!q) return true;
              return (
                u.username.toLowerCase().includes(q) ||
                (u.email || "").toLowerCase().includes(q) ||
                u.id.toLowerCase().includes(q) ||
                u.role.toLowerCase().includes(q) ||
                u.tier.toLowerCase().includes(q) ||
                (u.flag || "").toLowerCase().includes(q)
              );
            });

            return (
              <div className="admin-panel" style={{ display: "grid", gap: "12px" }}>
                <div className="admin-panel-head">
                  <h2>User Management</h2>
                  <span>
                    {managedUsers.length} total · {t1Count} T1 · {t2Count} T2 · {adminCount} admin
                  </span>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                  <input
                    type="search"
                    placeholder="Search username, email, ID, flag..."
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    style={{ flex: 1, minWidth: "200px", padding: "6px 10px" }}
                  />
                  {(["all", "t1", "t2", "admin"] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={userFilter === key ? "admin-btn-primary" : "admin-btn-ghost"}
                      onClick={() => setUserFilter(key)}
                    >
                      {key.toUpperCase()}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="admin-btn-ghost"
                    disabled={usersLoading}
                    onClick={() => {
                      setUsersLoading(true);
                      void fetch("/api/admin/users", { credentials: "same-origin", cache: "no-store" })
                        .then((res) => (res.ok ? res.json() : null))
                        .then((raw) => {
                          const data = raw as { users?: ManagedUser[] } | null;
                          if (Array.isArray(data?.users)) setManagedUsers(data.users);
                        })
                        .finally(() => setUsersLoading(false));
                    }}
                  >
                    {usersLoading ? "Refreshing…" : "Refresh"}
                  </button>
                </div>

                {usersLoading && managedUsers.length === 0 ? (
                  <p style={{ fontSize: "13px", opacity: 0.75 }}>Loading users…</p>
                ) : filteredUsers.length === 0 ? (
                  <p style={{ fontSize: "13px", opacity: 0.75 }}>No matching users found.</p>
                ) : (
                  <div className="admin-index-list">
                    {filteredUsers.map((u) => {
                      const flagUrl = getFlagUrl(u.flag);
                      const nameColors = u.color ? getContrastBoxColors(u.color, "#111111") : null;
                      const lastSeenMs = u.lastSeenAt ? Date.parse(u.lastSeenAt) : NaN;
                      const ageMs = Number.isFinite(lastSeenMs) ? Date.now() - lastSeenMs : Infinity;
                      const isOnlineNow = ageMs >= 0 && ageMs < 5 * 60_000;
                      const lastOnlineLabel = !Number.isFinite(lastSeenMs)
                        ? "Never"
                        : ageMs < 2 * 60_000
                          ? "Online now"
                          : ageMs < 60 * 60_000
                            ? `${Math.floor(ageMs / 60_000)}m ago`
                            : ageMs < 24 * 60 * 60_000
                              ? `${Math.floor(ageMs / (60 * 60_000))}h ago`
                              : ageMs < 7 * 24 * 60 * 60_000
                                ? `${Math.floor(ageMs / (24 * 60 * 60_000))}d ago`
                                : new Date(lastSeenMs).toLocaleDateString();
                      return (
                        <article
                          key={u.id}
                          className="admin-index-card"
                          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                            <button
                              type="button"
                              onClick={() => setProfilePopup(u.username)}
                              title={`View ${u.username}'s profile`}
                              style={{
                                padding: 0,
                                border: 0,
                                background: "transparent",
                                cursor: "pointer",
                                flexShrink: 0,
                                borderRadius: "50%",
                              }}
                            >
                              {u.avatarUrl ? (
                                <img
                                  src={u.avatarUrl}
                                  alt=""
                                  width={34}
                                  height={34}
                                  style={{
                                    width: 34,
                                    height: 34,
                                    borderRadius: "50%",
                                    objectFit: "cover",
                                    border: "1px solid rgba(0,0,0,0.25)",
                                    display: "block",
                                  }}
                                />
                              ) : (
                                <div
                                  style={{
                                    width: 34,
                                    height: 34,
                                    borderRadius: "50%",
                                    background: "rgba(0,0,0,0.08)",
                                    display: "grid",
                                    placeItems: "center",
                                    fontWeight: 700,
                                    fontSize: "13px",
                                    color: u.color || "#333",
                                  }}
                                >
                                  {u.username.slice(0, 1).toUpperCase()}
                                </div>
                              )}
                            </button>

                            <div style={{ display: "grid", gap: "2px", minWidth: 0 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                                {flagUrl && (
                                  <img
                                    src={flagUrl}
                                    alt=""
                                    title={u.flag ? u.flag.toUpperCase() : undefined}
                                    width={15}
                                    height={10}
                                    style={{ width: 15, height: 10, imageRendering: "pixelated", border: "1px solid rgba(0,0,0,0.25)" }}
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => setProfilePopup(u.username)}
                                  title={`Open ${u.username}'s profile`}
                                  style={{
                                    border: nameColors ? `1px solid ${nameColors.borderColor}` : "1px solid transparent",
                                    borderRadius: 4,
                                    padding: nameColors ? "1px 6px" : 0,
                                    background: nameColors ? nameColors.backgroundColor : "transparent",
                                    color: nameColors ? nameColors.color : "inherit",
                                    fontWeight: 700,
                                    fontSize: "13px",
                                    cursor: "pointer",
                                  }}
                                >
                                  {u.username}
                                </button>
                                <RoleBadge role={u.customRole} size="xs" />
                                <span
                                  style={{
                                    fontSize: "10px",
                                    fontWeight: 700,
                                    padding: "1px 5px",
                                    borderRadius: "3px",
                                    background: u.role === "admin" ? "#6d1a2c" : "rgba(0,0,0,0.1)",
                                    color: u.role === "admin" ? "#ffffff" : "inherit",
                                    textTransform: "uppercase",
                                  }}
                                >
                                  {u.role}
                                </span>
                                <span
                                  style={{
                                    fontSize: "10px",
                                    fontWeight: 700,
                                    padding: "1px 5px",
                                    borderRadius: "3px",
                                    background: u.tier === "t2" && u.emailVerified ? "#1d4ed8" : "rgba(0,0,0,0.08)",
                                    color: u.tier === "t2" && u.emailVerified ? "#ffffff" : "inherit",
                                  }}
                                >
                                  {u.tier === "t2"
                                    ? u.emailVerified
                                      ? "T2 · VERIFIED"
                                      : "T2 · UNVERIFIED"
                                    : "T1 · BASIC"}
                                </span>
                              </div>
                              <div style={{ fontSize: "12px", opacity: 0.78 }}>
                                {u.email || "No email"} · ID: <code>{u.id}</code>
                                {u.createdAt ? ` · Joined ${new Date(u.createdAt).toLocaleDateString()}` : ""}
                                {" · "}
                                <span
                                  title={u.lastSeenAt ? new Date(u.lastSeenAt).toLocaleString() : "No recorded activity"}
                                  style={{
                                    fontWeight: isOnlineNow ? 700 : 400,
                                    color: isOnlineNow ? "#15803d" : "inherit",
                                  }}
                                >
                                  {isOnlineNow ? "● " : ""}Last online: {lastOnlineLabel}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div style={{ display: "flex", gap: "6px", flexShrink: 0, alignItems: "center", flexWrap: "wrap" }}>
                            {renamingUserId === u.id ? (
                              <>
                                <input
                                  type="text"
                                  value={renameDraft}
                                  minLength={3}
                                  maxLength={24}
                                  placeholder="new_username"
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  style={{ width: "130px", padding: "4px 6px", fontSize: "12px" }}
                                />
                                <button
                                  type="button"
                                  className="admin-btn-primary"
                                  disabled={renameBusy}
                                  onClick={() => {
                                    setRenameBusy(true);
                                    void fetch(`/api/admin/users/${encodeURIComponent(u.id)}`, {
                                      method: "PATCH",
                                      credentials: "same-origin",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ username: renameDraft }),
                                    })
                                      .then(async (res) => {
                                        const data = (await res.json().catch(() => ({}))) as {
                                          error?: string;
                                          users?: ManagedUser[];
                                          user?: ManagedUser;
                                        };
                                        if (!res.ok) throw new Error(data.error || "Rename failed.");
                                        if (Array.isArray(data.users)) setManagedUsers(data.users);
                                        setRenamingUserId(null);
                                        setRenameDraft("");
                                        setStatusMessage(
                                          `Renamed ${u.username} → ${data.user?.username ?? renameDraft}.`,
                                        );
                                      })
                                      .catch((err) => {
                                        setStatusMessage(err instanceof Error ? err.message : "Rename failed.");
                                      })
                                      .finally(() => setRenameBusy(false));
                                  }}
                                >
                                  {renameBusy ? "Saving…" : "Save"}
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn-ghost"
                                  disabled={renameBusy}
                                  onClick={() => {
                                    setRenamingUserId(null);
                                    setRenameDraft("");
                                  }}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : userConfirmDeleteId === u.id ? (
                              <>
                                <button
                                  type="button"
                                  className="admin-btn-danger"
                                  onClick={() => {
                                    void fetch(`/api/admin/users/${encodeURIComponent(u.id)}`, {
                                      method: "DELETE",
                                      credentials: "same-origin",
                                    })
                                      .then(async (res) => {
                                        const data = (await res.json().catch(() => ({}))) as {
                                          error?: string;
                                          users?: ManagedUser[];
                                        };
                                        if (!res.ok) throw new Error(data.error || "Delete failed.");
                                        if (Array.isArray(data.users)) setManagedUsers(data.users);
                                        setUserConfirmDeleteId(null);
                                        setStatusMessage(`Deleted user ${u.username}.`);
                                      })
                                      .catch((err) => {
                                        setStatusMessage(err instanceof Error ? err.message : "Delete failed.");
                                      });
                                  }}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn-ghost"
                                  onClick={() => setUserConfirmDeleteId(null)}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="admin-btn-ghost"
                                  onClick={() => {
                                    setUserConfirmDeleteId(null);
                                    setRenamingUserId(u.id);
                                    setRenameDraft(u.username);
                                  }}
                                >
                                  Rename
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn-ghost"
                                  disabled={u.role === "admin" && u.username === signedInUser}
                                  title={
                                    u.role === "admin" && u.username === signedInUser
                                      ? "You cannot delete your own active admin account"
                                      : undefined
                                  }
                                  onClick={() => setUserConfirmDeleteId(u.id)}
                                >
                                  Delete
                                </button>
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {tab === "docs" && (
            <div className="admin-panel" style={{ display: "grid", gap: "12px" }}>
              <div className="admin-panel-head">
                <h2>Docs Editor</h2>
                <span>{docCreating ? "New document" : `/docs/${activeDocSlug}`}</span>
              </div>

              <div className="admin-subnav" role="tablist" aria-label="Documents">
                {managedDocs.map((d) => (
                  <button
                    key={d.slug}
                    type="button"
                    role="tab"
                    aria-selected={!docCreating && activeDocSlug === d.slug}
                    className={!docCreating && activeDocSlug === d.slug ? "admin-subtab active" : "admin-subtab"}
                    disabled={docSaving || docLoading}
                    onClick={() => selectDoc(d)}
                  >
                    {d.slug}
                  </button>
                ))}
                <button
                  type="button"
                  className={docCreating ? "admin-subtab active" : "admin-subtab"}
                  onClick={() => {
                    if (docSaving || docLoading || (docDirty && !window.confirm("Discard unsaved document changes?"))) return;
                    setDocCreating(true);
                    setDocConfirmDelete(false);
                    setNewDocSlug("");
                    setDocEyebrow("Document");
                    setDocTitle("");
                    setDocSubtitle("");
                    setDocBody("## Overview\n\nWrite your document content here.\n");
                  }}
                >
                  + New Doc
                </button>
                {!docCreating && (
                  <a
                    href={`/docs/${encodeURIComponent(activeDocSlug)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="admin-btn-ghost"
                    style={{ marginLeft: "auto" }}
                  >
                    Open Doc ↗
                  </a>
                )}
              </div>

              {!docCreating && !docLoading && currentDoc && (
                <div className="admin-doc-listings">
                  <strong>Cartesian</strong>
                  {docLinks.length ? docLinks.map((link) => {
                    const { item, isHidden, isBuiltin } = link;
                    return (
                      <div key={item.id} className="admin-index-controls">
                        <span>{item.title} · {isHidden ? "Hidden" : "Listed under Documents"}</span>
                        <button type="button" className="admin-btn-ghost" onClick={() => startEditingItem(item)}>
                          Edit listing
                        </button>
                        <button type="button" className="admin-btn-ghost" disabled={docSaving}
                          onClick={() => {
                            if (isHidden) void restoreManagedEntry(link);
                            else if (window.confirm("Remove this listing from Cartesian? The document stays public in Docs.")) {
                              void removeManagedEntry(link);
                            }
                          }}>
                          {isHidden ? "Restore" : isBuiltin ? "Hide" : "Unlink"}
                        </button>
                      </div>
                    );
                  }) : (
                    <button type="button" className="admin-btn-ghost" disabled={docSaving || Boolean(docDirty) || storageMode !== "disk"}
                      onClick={() => void listDocument(currentDoc)}>
                      List under Documents
                    </button>
                  )}
                  <p className="admin-muted">
                    Docs appear only under Cartesian Documents. Each listing has its own title and summary.
                    {storageMode !== "disk" && " Waiting for the server index to verify links."}
                    {docDirty && " Save changes before creating a listing."}
                    {docLinks.length > 0 && activeDocSlug !== "privacy" && " Unlink before deleting the document."}
                  </p>
                </div>
              )}
              {docLoading ? (
                <p style={{ fontSize: "13px", opacity: 0.75 }}>Loading document…</p>
              ) : !currentDoc && !docCreating ? (
                <button type="button" className="admin-btn-ghost" onClick={() => void openDocs()}>Retry loading Docs</button>
              ) : (
                <form
                  style={{ display: "grid", gap: "10px" }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const targetSlug = (docCreating ? newDocSlug : activeDocSlug)
                      .trim()
                      .toLowerCase()
                      .replace(/[^a-z0-9-_]/g, "");
                    if (!targetSlug) {
                      setStatusMessage("Enter a valid slug (letters, numbers, -, _).");
                      return;
                    }
                    if (docCreating && managedDocs.some((doc) => doc.slug === targetSlug)) {
                      setStatusMessage("This slug already exists. Edit the existing document or choose another slug.");
                      return;
                    }
                    setDocSaving(true);
                    void fetch(`/api/admin/docs/${encodeURIComponent(targetSlug)}`, {
                      method: "PUT",
                      credentials: "same-origin",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        eyebrow: docEyebrow,
                        title: docTitle,
                        subtitle: docSubtitle,
                        body: docBody,
                      }),
                    })
                      .then(async (res) => {
                        const data = (await res.json().catch(() => ({}))) as {
                          error?: string;
                          docs?: ManagedDoc[];
                        };
                        if (!res.ok) throw new Error(data.error || "Could not save document.");
                        if (Array.isArray(data.docs)) setManagedDocs(data.docs);
                        setActiveDocSlug(targetSlug);
                        setDocCreating(false);
                        setNewDocSlug("");
                        setStatusMessage(`Saved /docs/${targetSlug}.`);
                      })
                      .catch((err) => {
                        setStatusMessage(
                          err instanceof Error ? err.message : "Could not save document.",
                        );
                      })
                      .finally(() => setDocSaving(false));
                  }}
                >
                  <div className="admin-form-grid">
                    {docCreating && (
                      <label className="span-2">
                        <span>URL Slug (e.g. rules, faq, changelog)</span>
                        <input
                          type="text"
                          required
                          placeholder="my-new-doc"
                          value={newDocSlug}
                          onChange={(e) => setNewDocSlug(e.target.value)}
                        />
                      </label>
                    )}
                    <label>
                      <span>Eyebrow / Label</span>
                      <input
                        type="text"
                        value={docEyebrow}
                        onChange={(e) => setDocEyebrow(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Title</span>
                      <input
                        type="text"
                        required
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                      />
                    </label>
                    <label className="span-2">
                      <span>Lead / Subtitle</span>
                      <input
                        type="text"
                        value={docSubtitle}
                        onChange={(e) => setDocSubtitle(e.target.value)}
                      />
                    </label>
                    <label className="span-2">
                      <span>Body (Markdown: ## heading, - bullet, **bold**, `code`, &gt; callout, --- divider)</span>
                      <textarea
                        required
                        rows={20}
                        value={docBody}
                        onChange={(e) => setDocBody(e.target.value)}
                        style={{ fontFamily: "ui-monospace, Menlo, Monaco, monospace", fontSize: "12px", lineHeight: 1.5 }}
                      />
                    </label>
                  </div>

                  <div className="admin-form-actions">
                    {!docCreating && activeDocSlug !== "privacy" && !docLinks.length && storageMode === "disk" && (
                      docConfirmDelete ? (
                        <>
                          <button
                            type="button"
                            className="admin-btn-danger"
                            onClick={() => {
                              void fetch(`/api/admin/docs/${encodeURIComponent(activeDocSlug)}`, {
                                method: "DELETE",
                                credentials: "same-origin",
                              })
                                .then(async (res) => {
                                  const data = (await res.json().catch(() => ({}))) as {
                                    error?: string;
                                    docs?: ManagedDoc[];
                                  };
                                  if (!res.ok) throw new Error(data.error || "Delete failed.");
                                  const next = Array.isArray(data.docs) ? data.docs : [];
                                  setManagedDocs(next);
                                  setDocConfirmDelete(false);
                                  if (next[0]) {
                                    setActiveDocSlug(next[0].slug);
                                    setDocEyebrow(next[0].eyebrow);
                                    setDocTitle(next[0].title);
                                    setDocSubtitle(next[0].subtitle);
                                    setDocBody(next[0].body);
                                  }
                                  setStatusMessage(`Deleted /docs/${activeDocSlug}.`);
                                })
                                .catch((err) => {
                                  setStatusMessage(
                                    err instanceof Error ? err.message : "Delete failed.",
                                  );
                                });
                            }}
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            className="admin-btn-ghost"
                            onClick={() => setDocConfirmDelete(false)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="admin-btn-ghost"
                          onClick={() => setDocConfirmDelete(true)}
                        >
                          Delete Doc
                        </button>
                      )
                    )}
                    <button type="submit" className="admin-btn-primary" disabled={docSaving}>
                      {docSaving ? "Saving…" : docCreating ? "Create Document" : "Save Document"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {tab === "barrongpt" && (
            <div className="admin-panel" style={{ display: "grid", gap: "14px", maxWidth: "760px" }}>
              <div className="admin-panel-head">
                <h2>barronGPT Configuration</h2>
                <span>{bgptConfig.enabled ? `Ollama · ${bgptConfig.model}` : "Disabled"}</span>
              </div>

              <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: "bold", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  style={{ width: "auto" }}
                  checked={bgptConfig.enabled}
                  onChange={(e) => setBgptConfig((c) => ({ ...c, enabled: e.target.checked }))}
                />
                Enable barronGPT (Ollama LLM)
              </label>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: "bold" }}>
                  Model
                  <input
                    type="text"
                    value={bgptConfig.model}
                    onChange={(e) => setBgptConfig((c) => ({ ...c, model: e.target.value }))}
                  />
                  <span style={{ display: "flex", gap: "6px", flexWrap: "wrap", fontWeight: "normal" }}>
                    {["smollm2:360m", "qwen2.5:0.5b", "llama3.2:1b"].map((m) => (
                      <button
                        key={m}
                        type="button"
                        className="admin-btn-ghost"
                        style={{ minHeight: "22px", padding: "2px 7px", fontSize: "10px" }}
                        onClick={() => setBgptConfig((c) => ({ ...c, model: m }))}
                      >
                        {m}
                      </button>
                    ))}
                  </span>
                </label>

                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: "bold" }}>
                  Ollama URL
                  <input
                    type="text"
                    value={bgptConfig.ollamaUrl}
                    onChange={(e) => setBgptConfig((c) => ({ ...c, ollamaUrl: e.target.value }))}
                  />
                </label>
              </div>

              <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: "bold" }}>
                System Prompt
                <textarea
                  rows={4}
                  value={bgptConfig.systemPrompt}
                  onChange={(e) => setBgptConfig((c) => ({ ...c, systemPrompt: e.target.value }))}
                />
              </label>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "12px" }}>
                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: "bold" }}>
                  Temperature ({bgptConfig.temperature.toFixed(2)})
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    value={bgptConfig.temperature}
                    onChange={(e) => setBgptConfig((c) => ({ ...c, temperature: Number(e.target.value) }))}
                  />
                </label>

                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: "bold" }}>
                  Top P ({bgptConfig.topP.toFixed(2)})
                  <input
                    type="range"
                    min="0.1"
                    max="1"
                    step="0.02"
                    value={bgptConfig.topP}
                    onChange={(e) => setBgptConfig((c) => ({ ...c, topP: Number(e.target.value) }))}
                  />
                </label>

                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: "bold" }}>
                  Max Tokens
                  <input
                    type="number"
                    min={20}
                    max={300}
                    value={bgptConfig.maxTokens}
                    onChange={(e) => setBgptConfig((c) => ({ ...c, maxTokens: Number(e.target.value) }))}
                  />
                </label>
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="admin-btn-primary"
                  disabled={bgptBusy}
                  onClick={() => {
                    setBgptBusy(true);
                    void fetch("/api/admin/barrongpt", {
                      method: "PUT",
                      credentials: "same-origin",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(bgptConfig),
                    })
                      .then(async (res) => {
                        const data = (await res.json().catch(() => ({}))) as {
                          config?: BarronGptConfig;
                          error?: string;
                        };
                        if (!res.ok) throw new Error(data.error || "Could not save barronGPT config.");
                        if (data.config) setBgptConfig(data.config);
                        setStatusMessage("Saved barronGPT configuration.");
                      })
                      .catch((err) => {
                        setStatusMessage(
                          err instanceof Error ? err.message : "Could not save barronGPT config.",
                        );
                      })
                      .finally(() => setBgptBusy(false));
                  }}
                >
                  {bgptBusy ? "Saving…" : "Save Config"}
                </button>
              </div>

              <div className="admin-panel-head" style={{ marginTop: "6px" }}>
                <h2>Quick Test</h2>
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  type="text"
                  value={bgptTestPrompt}
                  onChange={(e) => setBgptTestPrompt(e.target.value)}
                  placeholder="Test prompt..."
                />
                <button
                  type="button"
                  className="admin-btn-ghost"
                  disabled={bgptBusy}
                  onClick={() => {
                    setBgptBusy(true);
                    setBgptTestReply(null);
                    void fetch("/api/barrongpt", {
                      method: "POST",
                      credentials: "same-origin",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ prompt: bgptTestPrompt }),
                    })
                      .then(async (res) => {
                        const data = (await res.json().catch(() => ({}))) as {
                          reply?: string;
                          engine?: string;
                          model?: string;
                          error?: string;
                        };
                        if (!res.ok) throw new Error(data.error || "Test failed.");
                        setBgptTestReply(
                          `[${data.engine || "unknown"} · ${data.model || "?"}] ${data.reply || ""}`,
                        );
                      })
                      .catch((err) => {
                        setBgptTestReply(err instanceof Error ? err.message : "Test failed.");
                      })
                      .finally(() => setBgptBusy(false));
                  }}
                >
                  Test Reply
                </button>
              </div>
              {bgptTestReply && (
                <div
                  style={{
                    background: "#f8f8fa",
                    border: "1px solid #d4d4d8",
                    padding: "10px 12px",
                    fontSize: "12px",
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {bgptTestReply}
                </div>
              )}
            </div>
          )}

          {tab === "preview" && (
            <div className="admin-panel" style={{ display: "grid", gap: "14px" }}>
              <div className="admin-panel-head">
                <h2>View Site as User Tier</h2>
                <span>{previewUser ? `${previewUser.tier.toUpperCase()} active` : "Signed out"}</span>
              </div>

              <p style={{ fontSize: "13px", lineHeight: 1.45, margin: 0, opacity: 0.88 }}>
                Switch your browser&apos;s user session cookie to preview the site as a{" "}
                <strong>T1 (Basic)</strong> or <strong>T2 (Full, verified email)</strong> user.
                This does <strong>not</strong> create or modify any real accounts in{" "}
                <code>data/users.json</code>, and your admin panel stays unlocked.
              </p>

              <div className="admin-index-card" style={{ display: "grid", gap: "6px" }}>
                <strong>Current User Session</strong>
                {previewUser ? (
                  <div style={{ fontSize: "13px", display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                    <span>
                      <code>{previewUser.username}</code> ({previewUser.tier.toUpperCase()}
                      {previewUser.tier === "t2"
                        ? previewUser.emailVerified
                          ? " · verified"
                          : " · unverified"
                        : " · basic"}
                      )
                    </span>
                    {previewUser.isPreview && (
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          padding: "1px 6px",
                          borderRadius: "3px",
                          background: "rgba(29, 78, 216, 0.16)",
                          color: "#1d4ed8",
                        }}
                      >
                        PREVIEW MODE
                      </span>
                    )}
                  </div>
                ) : (
                  <span style={{ fontSize: "13px", opacity: 0.75 }}>
                    No user session active (viewing as signed-out guest).
                  </span>
                )}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                {(["t1", "t2"] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    className="admin-btn-primary"
                    disabled={previewBusy}
                    onClick={() => {
                      setPreviewBusy(true);
                      void fetch("/api/admin/view-as", {
                        method: "POST",
                        credentials: "same-origin",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ mode: tier }),
                      })
                        .then(async (res) => {
                          const data = (await res.json().catch(() => ({}))) as {
                            error?: string;
                            user?: PreviewSessionUser | null;
                          };
                          if (!res.ok) throw new Error(data.error || "Could not switch preview tier.");
                          setPreviewUser(data.user ?? null);
                          setStatusMessage(
                            tier === "t2"
                              ? "Now viewing site as T2 (Full · verified email) user."
                              : "Now viewing site as T1 (Basic) user.",
                          );
                        })
                        .catch((err) => {
                          setStatusMessage(
                            err instanceof Error ? err.message : "Could not switch preview tier.",
                          );
                        })
                        .finally(() => setPreviewBusy(false));
                    }}
                  >
                    {tier === "t1" ? "View as T1 User" : "View as T2 User"}
                  </button>
                ))}

                <button
                  type="button"
                  className="admin-btn-ghost"
                  disabled={previewBusy || !previewUser}
                  onClick={() => {
                    setPreviewBusy(true);
                    void fetch("/api/admin/view-as", {
                      method: "POST",
                      credentials: "same-origin",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ mode: "clear" }),
                    })
                      .then(async (res) => {
                        const data = (await res.json().catch(() => ({}))) as { error?: string };
                        if (!res.ok) throw new Error(data.error || "Could not clear session.");
                        setPreviewUser(null);
                        setStatusMessage("Exited user preview (signed out of user session).");
                      })
                      .catch((err) => {
                        setStatusMessage(
                          err instanceof Error ? err.message : "Could not clear session.",
                        );
                      })
                      .finally(() => setPreviewBusy(false));
                  }}
                >
                  Exit Preview (Sign Out)
                </button>
              </div>

              <div className="admin-panel-head" style={{ marginTop: "6px" }}>
                <h2>Development Mode</h2>
                <span>{devMode ? "Enabled" : "Off"}</span>
              </div>
              <p className="admin-help" style={{ margin: 0 }}>
                When enabled, apps marked <code>devOnly: true</code> in{" "}
                <code>app/workspace/apps.ts</code> appear on the portal for your admin session only.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
                <button
                  type="button"
                  className={devMode ? "admin-btn-danger" : "admin-btn-primary"}
                  disabled={devModeBusy}
                  onClick={() => {
                    const next = !devMode;
                    setDevModeBusy(true);
                    void fetch("/api/admin/dev-mode", {
                      method: "POST",
                      credentials: "same-origin",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ enabled: next }),
                    })
                      .then(async (res) => {
                        const data = (await res.json().catch(() => ({}))) as {
                          enabled?: boolean;
                          error?: string;
                        };
                        if (!res.ok) throw new Error(data.error || "Could not toggle dev mode.");
                        setDevMode(Boolean(data.enabled));
                        setStatusMessage(
                          data.enabled
                            ? "Development Mode enabled (visible only to your admin session)."
                            : "Development Mode disabled.",
                        );
                      })
                      .catch((err) => {
                        setStatusMessage(
                          err instanceof Error ? err.message : "Could not toggle dev mode.",
                        );
                      })
                      .finally(() => setDevModeBusy(false));
                  }}
                >
                  {devMode ? "Disable Dev Mode" : "Enable Dev Mode"}
                </button>
                <span style={{ fontSize: "12px", opacity: 0.8 }}>
                  {(() => {
                    const devApps = ids.filter((id) => isDevOnlyApp(id)).map((id) => apps[id].name);
                    return devApps.length > 0
                      ? `Dev-only apps: ${devApps.join(", ")}`
                      : "No dev-only apps registered yet.";
                  })()}
                </span>
              </div>

              <div className="admin-panel-head" style={{ marginTop: "6px" }}>
                <h2>Open Site</h2>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                <a href="/" target="_blank" rel="noopener noreferrer" className="admin-btn-ghost">
                  Open Home ↗
                </a>
                <a href="/account" target="_blank" rel="noopener noreferrer" className="admin-btn-ghost">
                  Open Account ↗
                </a>
                <a href="/tetris" target="_blank" rel="noopener noreferrer" className="admin-btn-ghost">
                  Open Tetris ↗
                </a>
              </div>
            </div>
          )}
        </section>

        {editingItem && editingEntry && (
          <dialog className="admin-listing-dialog" aria-label="Edit listing"
            ref={showDialog}
            onCancel={(event) => {
              if (savingEdit) event.preventDefault();
              else setEditingId(null);
            }}>
            <form className="admin-edit-card" onSubmit={handleSaveEdit}>
              <div className="admin-edit-head">
                <div className="admin-edit-title-row">
                  <strong>Edit listing · {editingItem.title}</strong>
                  {editingEntry.isBuiltin && (
                    <span className="admin-status-pill builtin">BUILT-IN</span>
                  )}
                  {editingEntry.isModified && (
                    <span className="admin-status-pill modified">MODIFIED</span>
                  )}
                  {editingEntry.isHidden && (
                    <span className="admin-status-pill hidden">HIDDEN</span>
                  )}
                </div>
                <button
                  type="button"
                  className="admin-btn-ghost"
                  disabled={savingEdit}
                  onClick={() => {
                    setEditingId(null);
                    setConfirmDeleteId(null);
                  }}
                >
                  Cancel
                </button>
              </div>

              <label>
                <span>Title</span>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                  required
                />
              </label>

              <label>
                <span>Target App</span>
                <datalist id="admin-targets">
                  {knownAppIds.map((id) => <option key={id} value={id}>{appName(id)}</option>)}
                </datalist>
                <input
                  type="text"
                  list="admin-targets"
                  disabled={editingEntry.isBuiltin || Boolean(linkedDoc(editingItem))}
                  value={editTargetApp}
                  onChange={(event) => setEditTargetApp(event.target.value)}
                  required
                />
              </label>

              {linkedDoc(editingItem) && (
                <label>
                  <span>Cartesian Section</span>
                  <input type="text" value="Documents" disabled />
                </label>
              )}

              {supportsThumbnail(editingItem.kind) && (
                <div className="admin-thumb-field">
                  <span className="admin-field-label">
                    {editingItem.kind === "movie" ? "Poster Thumbnail" : "Cover Art"}
                  </span>
                  {(editThumbPreview || editThumbUrl) && (
                    <img
                      src={editThumbPreview ?? editThumbUrl}
                      alt={editTitle}
                      className={
                        editingItem.kind === "movie"
                          ? "admin-thumb-preview portrait"
                          : "admin-thumb-preview square"
                      }
                    />
                  )}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(event) => setEditThumbFile(event.target.files?.[0] ?? null)}
                  />
                </div>
              )}

              {editingItem.kind === "movie" && editingItem.targetApp === "shelf" && (
                <SubtitleEditor drafts={editSubtitles} onChange={setEditSubtitles} disabled={savingEdit} />
              )}
              {editingItem.kind === "movie" && (
                <div className="admin-edit-mini-grid">
                  <label>
                    <span>Year</span>
                    <input
                      type="number"
                      value={editYear}
                      onChange={(event) => setEditYear(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>Genre</span>
                    <select
                      value={editGenre}
                      onChange={(event) => setEditGenre(event.target.value)}
                    >
                      <option value="Documentary">Documentary</option>
                      <option value="Crime">Crime</option>
                      <option value="Thriller">Thriller</option>
                      <option value="Sci-Fi">Sci-Fi</option>
                      <option value="Drama">Drama</option>
                    </select>
                  </label>
                  <label>
                    <span>Director</span>
                    <input
                      type="text"
                      value={editDirector}
                      onChange={(event) => setEditDirector(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>Resolution</span>
                    <input
                      type="text"
                      value={editResolution}
                      onChange={(event) => setEditResolution(event.target.value)}
                      placeholder="1080p"
                    />
                  </label>
                </div>
              )}

              <label>
                <span>Tags</span>
                <input
                  type="text"
                  value={editTags}
                  onChange={(event) => setEditTags(event.target.value)}
                />
              </label>

              <label>
                <span>Summary</span>
                <textarea
                  rows={3}
                  value={editSummary}
                  onChange={(event) => setEditSummary(event.target.value)}
                />
              </label>

              <div className="admin-edit-actions">
                <button type="submit" className="admin-btn-primary" disabled={savingEdit}>
                  {savingEdit ? "Saving…" : "Save listing"}
                </button>
              </div>
            </form>
          </dialog>
        )}

        {profilePopup && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${profilePopup}'s profile`}
            onClick={() => setProfilePopup(null)}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(0, 0, 0, 0.55)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 16,
              zIndex: 1200,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%",
                maxWidth: 460,
                maxHeight: "calc(100dvh - 32px)",
                display: "flex",
                flexDirection: "column",
                background: "#ffffff",
                border: "2px solid #000000",
                boxShadow: "0 18px 48px rgba(0, 0, 0, 0.4)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "8px 12px",
                  background: "#6d1a2c",
                  color: "#ffffff",
                  fontWeight: 700,
                  fontSize: 13,
                }}
              >
                <span>Profile — {profilePopup}</span>
                <button
                  type="button"
                  onClick={() => setProfilePopup(null)}
                  aria-label="Close profile popup"
                  style={{
                    background: "#ffffff",
                    color: "#000000",
                    border: "1px solid #000000",
                    padding: "1px 8px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  ×
                </button>
              </div>
              <div style={{ overflowY: "auto", flex: 1 }}>
                <ProfileView username={profilePopup} embedded />
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
