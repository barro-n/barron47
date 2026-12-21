"use client";

/* eslint-disable @next/next/no-img-element -- Admin preview renders uploaded thumbnails and extracted article images directly. */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  APP_REGISTRY,
  STARTER_READER_ITEMS,
  createBlankArticle,
  inferDefaultTargetApp,
  inferKindFromFilename,
  loadLocalContentIndex,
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
import ArticleEditor, { type ArticleDraft } from "./ArticleEditor";
import "./admin.css";

type AdminTab = "upload" | "article" | "index" | "chat";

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

async function uploadBinaryFile(file: File): Promise<{
  filename: string;
  sizeBytes: number;
  mime: string;
  fileUrl: string;
}> {
  const res = await fetch("/api/admin/upload", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "x-file-name": encodeURIComponent(file.name),
      "content-type": file.type || "application/octet-stream",
    },
    body: file,
  });
  const payload = (await res.json().catch(() => ({}))) as {
    filename?: string;
    sizeBytes?: number;
    mime?: string;
    fileUrl?: string;
    error?: string;
  };
  if (res.status === 401 || res.status === 403) {
    throw new AdminAuthError(payload.error || "Admin session expired. Sign in again.");
  }
  if (!res.ok || !payload.filename || !payload.fileUrl) {
    throw new Error(payload.error || `Upload failed (HTTP ${res.status}).`);
  }
  return {
    filename: payload.filename,
    sizeBytes: payload.sizeBytes ?? file.size,
    mime: payload.mime ?? (file.type || "application/octet-stream"),
    fileUrl: payload.fileUrl,
  };
}

export default function AdminPage() {
  const [authChecking, setAuthChecking] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [authConfigured, setAuthConfigured] = useState(true);
  const [devBypassAllowed, setDevBypassAllowed] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [passcode, setPasscode] = useState("");
  const [authError, setAuthError] = useState("");

  const [tab, setTab] = useState<AdminTab>("upload");
  const [chatCount, setChatCount] = useState<number>(0);
  const [chatBackupDir, setChatBackupDir] = useState<string>("/var/lib/barron47/chat-backups");
  const [chatBackups, setChatBackups] = useState<ChatBackupEntry[]>([]);
  const [chatBusy, setChatBusy] = useState<boolean>(false);
  const [chatConfirmClear, setChatConfirmClear] = useState<boolean>(false);
  const [items, setItems] = useState<ContentItem[]>([]);
  const [storageMode, setStorageMode] = useState<"disk" | "local">("local");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // File upload form state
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
  const [indexFilterApp, setIndexFilterApp] = useState<string>("all");
  const [indexFilterKind, setIndexFilterKind] = useState<string>("all");
  const [indexFilterStatus, setIndexFilterStatus] = useState<IndexStatusFilter>("active");
  const [indexSort, setIndexSort] = useState<IndexSortKey>("newest");
  const [selectedIndexIds, setSelectedIndexIds] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Right-hand Published Content editor state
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
            }>)
          : null,
      )
      .then((data) => {
        if (!active) return;
        if (data) {
          const host = window.location.hostname;
          const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
          setUnlocked(Boolean(data.authenticated));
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
    setPasscode("");
    setAuthError(message);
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
        const next = entry.isBuiltin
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
  }, []);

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
      setStatusMessage(`Updated "${updated.title}".`);
    } catch (err) {
      if (!(err instanceof AdminAuthError)) {
        setStatusMessage(err instanceof Error ? err.message : "Failed to save changes.");
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const submitLogin = async (secret: string) => {
    setUnlocking(true);
    setAuthError("");
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ passcode: secret }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setAuthError(data.error || `Login failed (HTTP ${res.status}).`);
        return;
      }
      setUnlocked(true);
      setPasscode("");
    } catch {
      setAuthError("Could not reach admin login endpoint.");
    } finally {
      setUnlocking(false);
    }
  };

  const handleUnlock = (event: React.FormEvent) => {
    event.preventDefault();
    if (!passcode.trim()) {
      setAuthError("Enter admin passcode.");
      return;
    }
    void submitLogin(passcode);
  };

  const applySelectedFile = (file: File) => {
    setSelectedFile(file);
    setUploadError("");
    const inferredKind = inferKindFromFilename(file.name);
    setFileKind(inferredKind);
    setFileTargetApp(inferDefaultTargetApp(inferredKind));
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
      const uploaded = await uploadBinaryFile(selectedFile);
      const { filename, sizeBytes, mime: mimeType, fileUrl } = uploaded;

      let thumbnailUrl: string | undefined;
      if (supportsThumbnail(fileKind) && thumbnailFile) {
        const uploadedThumb = await uploadBinaryFile(thumbnailFile);
        thumbnailUrl = uploadedThumb.fileUrl;
      }

      const item: ContentItem = {
        id: `${resolvedApp}-${Date.now()}`,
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
        ...(fileKind === "movie"
          ? {
              year: Number.parseInt(movieYear, 10) || new Date().getFullYear(),
              director: movieDirector.trim() || "Unknown",
              genre: movieGenre,
              resolution: "HD",
            }
          : {}),
      };

      await persistItem(item);
      setStatusMessage(`Uploaded "${item.title}" → ${resolvedApp}`);
      setSelectedFile(null);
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
  }, []);

  const openBlankArticle = useCallback(() => {
    setExtractError("");
    setArticleDraft({
      editingItemId: null,
      title: "Untitled Article",
      targetApp: "reader",
      customApp: "",
      tags: "article",
      article: createBlankArticle(),
    });
  }, []);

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

  const activeManagedEntries = useMemo(
    () => managedEntries.filter((entry) => !entry.isHidden),
    [managedEntries],
  );

  const groupedByApp = useMemo(() => {
    const appLabel = (id: string) =>
      APP_REGISTRY.find((entry) => entry.id === id)?.name ?? id.toUpperCase();
    const groups: Array<{ appId: string; label: string; entries: ManagedEntry[] }> = [];
    for (const appId of knownAppIds) {
      const groupEntries = activeManagedEntries.filter((entry) => entry.item.targetApp === appId);
      if (groupEntries.length > 0) {
        groups.push({ appId, label: appLabel(appId), entries: groupEntries });
      }
    }
    return groups;
  }, [activeManagedEntries, knownAppIds]);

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
    const targets = managedEntries.filter((entry) => selectedIndexIds.includes(entry.item.id));
    if (targets.length === 0) return;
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
    const targets = managedEntries.filter(
      (entry) => selectedIndexIds.includes(entry.item.id) && (entry.isHidden || entry.isModified),
    );
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      let latest = items;
      for (const entry of targets) {
        latest = entry.isBuiltin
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
            <h1>Content Ingestion</h1>
          </div>

          {!authConfigured && (
            <p className="admin-error" role="alert">
              Missing <code>ADMIN_PASSWORD_HASH</code> / <code>ADMIN_SESSION_SECRET</code>.
            </p>
          )}

          <form onSubmit={handleUnlock} className="admin-auth-form">
            <label htmlFor="admin-passcode">PASSCODE</label>
            <input
              id="admin-passcode"
              type="password"
              value={passcode}
              onChange={(event) => {
                setPasscode(event.target.value);
                if (authError) setAuthError("");
              }}
              autoComplete="current-password"
              autoFocus
            />
            {authError && (
              <p className="admin-error" role="alert">
                {authError}
              </p>
            )}
            <div className="admin-auth-actions">
              <button
                type="submit"
                className="admin-btn-primary"
                disabled={unlocking || !authConfigured}
              >
                {unlocking ? "Unlocking…" : "Unlock"}
              </button>
              {devBypassAllowed && (
                <button
                  type="button"
                  className="admin-btn-ghost"
                  disabled={unlocking}
                  onClick={() => void submitLogin("barron47")}
                >
                  Dev Unlock
                </button>
              )}
            </div>
          </form>

          <div className="admin-auth-footer">
            <span>{devBypassAllowed ? "Local" : ""}</span>
            <Link href="/">← barron47</Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <div className="admin-brand">
          <span className="admin-storage-pill">
            {storageMode === "disk" ? "DISK" : "LOCAL"}
          </span>
        </div>

        <nav className="admin-nav" aria-label="Admin sections">
          <button
            type="button"
            className={tab === "upload" ? "admin-tab active" : "admin-tab"}
            onClick={() => setTab("upload")}
          >
            Upload
          </button>
          <button
            type="button"
            className={tab === "article" ? "admin-tab active" : "admin-tab"}
            onClick={() => setTab("article")}
          >
            Article
          </button>
          <button
            type="button"
            className={tab === "index" ? "admin-tab active" : "admin-tab"}
            onClick={() => setTab("index")}
          >
            Index ({activeManagedEntries.length})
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
            }}
          >
            Chat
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
                setPasscode("");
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
        <aside className="admin-sidebar">
          <h2>Apps</h2>
          <div className="admin-registry-list">
            {APP_REGISTRY.map((app) => {
              const count = items.filter((item) => item.targetApp === app.id).length;
              return (
                <div key={app.id} className="admin-registry-card">
                  <div className="admin-registry-row">
                    <strong>
                      {app.code} · {app.name}
                    </strong>
                    <span className={app.status === "live" ? "badge-live" : "badge-planned"}>
                      {app.status}
                    </span>
                  </div>
                  <small>{app.accepts}</small>
                  <span className="admin-registry-count">{count} indexed</span>
                </div>
              );
            })}
          </div>
        </aside>

        <section className="admin-main">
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
                      setFileTargetApp(inferDefaultTargetApp(nextKind));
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

              {uploadError && (
                <p className="admin-error" role="alert">
                  {uploadError}
                </p>
              )}

              <div className="admin-form-actions">
                <button type="submit" className="admin-btn-primary" disabled={uploading}>
                  {uploading ? "Uploading…" : "Upload"}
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
                <h2>Index ({filteredEntries.length})</h2>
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
                    Export JSON
                  </button>
                </div>
              </div>

              <div className="admin-index-filters">
                <input
                  type="search"
                  className="admin-index-search"
                  value={indexQuery}
                  onChange={(event) => setIndexQuery(event.target.value)}
                  placeholder="Search title, filename, tags, id…"
                  aria-label="Search listings"
                />
                <select
                  value={indexFilterApp}
                  onChange={(event) => setIndexFilterApp(event.target.value)}
                  aria-label="Filter by target app"
                >
                  <option value="all">All apps</option>
                  {knownAppIds.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </select>
                <select
                  value={indexFilterKind}
                  onChange={(event) => setIndexFilterKind(event.target.value)}
                  aria-label="Filter by kind"
                >
                  <option value="all">All types</option>
                  <option value="movie">movie</option>
                  <option value="article">article</option>
                  <option value="pdf">pdf</option>
                  <option value="music">music</option>
                  <option value="image">image</option>
                  <option value="file">file</option>
                </select>
                <select
                  value={indexFilterStatus}
                  onChange={(event) => setIndexFilterStatus(event.target.value as IndexStatusFilter)}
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
                  {selectedIndexIds.length > 0 && (
                    <div className="admin-bulk-actions">
                      <span className="admin-bulk-count">{selectedIndexIds.length} selected</span>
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
                            <span className="admin-app-pill">{item.targetApp}</span>
                            <span className="admin-kind-pill">{item.kind.toUpperCase()}</span>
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
                            href={getDeepLinkHref(item)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-btn-ghost"
                          >
                            Open ↗
                          </a>
                          {item.kind === "article" && (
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
                            Edit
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
                                {entry.isBuiltin ? "Hide" : "Delete"}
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
            </div>
          )}
        </section>

        {/* Right-Hand Bar: Published Content Listings Segregated by App */}
        <aside className="admin-published-bar" aria-label="Published content by app">
          <div className="admin-published-head">
            <h2>Published</h2>
            <span>{activeManagedEntries.length}</span>
          </div>

          {editingItem && editingEntry ? (
            <form className="admin-edit-card" onSubmit={handleSaveEdit}>
              <div className="admin-edit-head">
                <div className="admin-edit-title-row">
                  <strong>Edit</strong>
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
                <input
                  type="text"
                  value={editTargetApp}
                  onChange={(event) => setEditTargetApp(event.target.value)}
                  required
                />
              </label>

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

              {editingItem.kind === "article" && (
                <button
                  type="button"
                  className="admin-btn-ghost"
                  onClick={() => openArticleInEditor(editingItem)}
                >
                  Edit Body &amp; Images
                </button>
              )}

              <div className="admin-edit-actions">
                <div className="admin-edit-danger-group">
                  {!editingEntry.isHidden &&
                    (confirmDeleteId === editingItem.id ? (
                      <>
                        <button
                          type="button"
                          className="admin-btn-danger"
                          onClick={() => void removeManagedEntry(editingEntry)}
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
                        onClick={() => setConfirmDeleteId(editingItem.id)}
                      >
                        {editingEntry.isBuiltin ? "Hide" : "Delete"}
                      </button>
                    ))}
                  {(editingEntry.isModified || editingEntry.isHidden) && (
                    <button
                      type="button"
                      className="admin-btn-ghost"
                      onClick={() => void restoreManagedEntry(editingEntry)}
                    >
                      {editingEntry.isHidden ? "Restore" : "Reset"}
                    </button>
                  )}
                </div>
                <button type="submit" className="admin-btn-primary" disabled={savingEdit}>
                  {savingEdit ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          ) : groupedByApp.length === 0 ? (
            <p className="admin-muted">Nothing published.</p>
          ) : (
            <div className="admin-app-groups">
              {groupedByApp.map((group) => (
                <div key={group.appId} className="admin-app-group">
                  <div className="admin-app-group-head">
                    <strong>{group.label}</strong>
                    <span>{group.entries.length}</span>
                  </div>
                  <div className="admin-app-group-list">
                    {group.entries.map((entry) => {
                      const { item } = entry;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="admin-published-item"
                          onClick={() => startEditingItem(item)}
                        >
                          {supportsThumbnail(item.kind) && item.thumbnailUrl && (
                            <img
                              src={item.thumbnailUrl}
                              alt=""
                              className="admin-published-thumb"
                            />
                          )}
                          <div className="admin-published-text">
                            <strong>{item.title}</strong>
                            <small>
                              {item.kind.toUpperCase()}
                              {entry.isModified ? " · EDITED" : ""}
                              {item.filename ? ` · ${item.filename}` : ""}
                            </small>
                          </div>
                          <span className="admin-edit-cue">Edit</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
