"use client";

/* eslint-disable @next/next/no-img-element -- Admin preview renders uploaded thumbnails and extracted article images directly. */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  APP_REGISTRY,
  inferDefaultTargetApp,
  inferKindFromFilename,
  loadLocalContentIndex,
  sanitizeContentIndex,
  saveLocalContentIndex,
  type ContentItem,
  type ContentKind,
  type ExtractedArticle,
} from "@/app/lib/content-index";
import { formatFileSize } from "@/app/shelf/catalog";
import "./admin.css";

type AdminTab = "upload" | "article" | "index";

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

  // Web article extractor state (smry.ai style)
  const [articleUrl, setArticleUrl] = useState(
    "https://www.brookings.edu/articles/what-does-kims-state-visit-to-beijing-mean-for-the-korean-peninsula-and-beyond/",
  );
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState("");
  const [extracted, setExtracted] = useState<ExtractedArticle | null>(null);
  const [articleTitle, setArticleTitle] = useState("");
  const [articleTargetApp, setArticleTargetApp] = useState("reader");
  const [articleCustomApp, setArticleCustomApp] = useState("");
  const [articleTags, setArticleTags] = useState("article, research");
  const [publishingArticle, setPublishingArticle] = useState(false);

  // Content index filter
  const [indexFilterApp, setIndexFilterApp] = useState<string>("all");

  // Right-hand Published Content editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editTargetApp, setEditTargetApp] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editYear, setEditYear] = useState("");
  const [editDirector, setEditDirector] = useState("");
  const [editGenre, setEditGenre] = useState("Documentary");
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

  const persistItem = useCallback(
    async (item: ContentItem) => {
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

      const synced = sanitizeContentIndex(data.items);
      const next = synced.length ? synced : [item, ...items.filter((entry) => entry.id !== item.id)];
      setItems(next);
      saveLocalContentIndex(next);
      setStorageMode("disk");
    },
    [items, handleAuthExpired],
  );

  const deleteItem = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/admin/index/${encodeURIComponent(id)}`, {
          method: "DELETE",
          credentials: "same-origin",
        });
        const data = (await res.json().catch(() => ({}))) as { items?: unknown; error?: string };
        if (res.status === 401 || res.status === 403) {
          handleAuthExpired(data.error || "Admin session expired. Sign in again.");
          return;
        }
        if (!res.ok) {
          setStatusMessage(data.error || `Delete failed (HTTP ${res.status}).`);
          return;
        }
        const synced = sanitizeContentIndex(data.items);
        const next = synced.length ? synced : items.filter((entry) => entry.id !== id);
        setItems(next);
        saveLocalContentIndex(next);
        if (editingId === id) setEditingId(null);
        setStatusMessage("Removed item from index.");
      } catch {
        setStatusMessage("Could not delete item from server.");
      }
    },
    [items, editingId, handleAuthExpired],
  );

  const startEditingItem = useCallback((item: ContentItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditTargetApp(item.targetApp);
    setEditTags(item.tags.join(", "));
    setEditSummary(item.summary);
    setEditYear(item.year ? String(item.year) : "");
    setEditDirector(item.director ?? "");
    setEditGenre(item.genre ?? "Documentary");
    setEditThumbUrl(item.thumbnailUrl);
    setEditThumbFile(null);
  }, []);

  const handleSaveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    const existing = items.find((entry) => entry.id === editingId);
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

  const handleExtractArticle = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!articleUrl.trim()) return;
    setExtracting(true);
    setExtractError("");
    setExtracted(null);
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
      setExtracted(data.article);
      setArticleTitle(data.article.title);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : "Could not extract article.");
    } finally {
      setExtracting(false);
    }
  };

  const handlePublishArticle = async () => {
    if (!extracted) return;
    const resolvedApp =
      articleTargetApp === "__custom__"
        ? articleCustomApp.trim().toLowerCase().replace(/[^a-z0-9-]/g, "")
        : articleTargetApp;
    if (!resolvedApp) {
      setExtractError("Enter a target app slug.");
      return;
    }

    setPublishingArticle(true);
    const item: ContentItem = {
      id: `article-${Date.now()}`,
      title: articleTitle.trim() || extracted.title,
      kind: "article",
      targetApp: resolvedApp,
      createdAt: new Date().toISOString(),
      tags: articleTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      summary: extracted.excerpt,
      sourceUrl: extracted.url,
      article: {
        ...extracted,
        title: articleTitle.trim() || extracted.title,
      },
    };
    try {
      await persistItem(item);
      setStatusMessage(`Published "${item.title}" → ${resolvedApp}`);
    } catch (err) {
      if (!(err instanceof AdminAuthError)) {
        setExtractError(err instanceof Error ? err.message : "Failed to publish article.");
      }
    } finally {
      setPublishingArticle(false);
    }
  };

  const knownAppIds = useMemo(() => {
    const ids = new Set(APP_REGISTRY.map((a) => a.id));
    for (const item of items) ids.add(item.targetApp);
    return Array.from(ids);
  }, [items]);

  const groupedByApp = useMemo(() => {
    const appLabel = (id: string) =>
      APP_REGISTRY.find((entry) => entry.id === id)?.name ?? id.toUpperCase();
    const groups: Array<{ appId: string; label: string; items: ContentItem[] }> = [];
    for (const appId of knownAppIds) {
      const groupItems = items.filter((item) => item.targetApp === appId);
      if (groupItems.length > 0) {
        groups.push({ appId, label: appLabel(appId), items: groupItems });
      }
    }
    return groups;
  }, [items, knownAppIds]);

  const filteredIndex = useMemo(() => {
    if (indexFilterApp === "all") return items;
    return items.filter((item) => item.targetApp === indexFilterApp);
  }, [items, indexFilterApp]);

  const editingItem = useMemo(
    () => (editingId ? items.find((entry) => entry.id === editingId) ?? null : null),
    [items, editingId],
  );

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
            <span className="admin-domain">admin.barron47.com</span>
            <h1>Content Ingestion</h1>
            <p>Checking admin session…</p>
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
            <span className="admin-domain">admin.barron47.com</span>
            <h1>Content Ingestion</h1>
            <p>Password-protected admin surface for uploading media, PDFs, white papers, and web articles.</p>
          </div>

          {!authConfigured && (
            <p className="admin-error" role="alert">
              Server auth is not configured. Set <code>ADMIN_PASSWORD_HASH</code> and{" "}
              <code>ADMIN_SESSION_SECRET</code> in your service environment.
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
              placeholder="Enter admin passcode"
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
            <span>{devBypassAllowed ? "Local development mode" : "HttpOnly signed session"}</span>
            <Link href="/">← Back to barron47</Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <div className="admin-brand">
          <span className="admin-domain">admin.barron47.com</span>
          <span className="admin-storage-pill">
            {storageMode === "disk" ? "DISK INDEX ACTIVE" : "LOCAL STORAGE MODE"}
          </span>
        </div>

        <nav className="admin-nav" aria-label="Admin sections">
          <button
            type="button"
            className={tab === "upload" ? "admin-tab active" : "admin-tab"}
            onClick={() => setTab("upload")}
          >
            File Upload
          </button>
          <button
            type="button"
            className={tab === "article" ? "admin-tab active" : "admin-tab"}
            onClick={() => setTab("article")}
          >
            Web Article
          </button>
          <button
            type="button"
            className={tab === "index" ? "admin-tab active" : "admin-tab"}
            onClick={() => setTab("index")}
          >
            Index ({items.length})
          </button>
        </nav>

        <div className="admin-top-right">
          <Link href="/" className="admin-btn-ghost">
            Open Desktop ↗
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
          <h2>App Index Registry</h2>
          <p className="admin-muted">
            Target live apps or stage content for future apps before their UI exists.
          </p>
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
                <h2>Upload File to Server</h2>
                <span>Movies → /media · Audio, PDFs &amp; Docs → /uploads</span>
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
                      <strong>Drop any file here or click to browse</strong>
                      <span>MP4, MKV, MOV, MP3, FLAC, PDF, White Papers, Markdown, TXT, CSV, JSON</span>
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
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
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
                  {uploading ? "Uploading…" : "Upload & Publish to Index"}
                </button>
              </div>
            </form>
          )}

          {tab === "article" && (
            <div className="admin-panel">
              <div className="admin-panel-head">
                <h2>Web Article Extractor</h2>
                <span>Pulls clean title, text, headings &amp; images from any URL</span>
              </div>

              <form className="admin-url-row" onSubmit={handleExtractArticle}>
                <input
                  type="url"
                  value={articleUrl}
                  onChange={(event) => setArticleUrl(event.target.value)}
                  placeholder="https://www.brookings.edu/articles/..."
                  required
                />
                <button type="submit" className="admin-btn-primary" disabled={extracting}>
                  {extracting ? "Extracting…" : "Extract Article"}
                </button>
              </form>

              {extractError && (
                <p className="admin-error" role="alert">
                  {extractError}
                </p>
              )}

              {extracted && (
                <div className="admin-extract-preview">
                  <div className="admin-form-grid">
                    <label className="span-2">
                      <span>Extracted Title</span>
                      <input
                        type="text"
                        value={articleTitle}
                        onChange={(event) => setArticleTitle(event.target.value)}
                      />
                    </label>

                    <label>
                      <span>Target App</span>
                      <select
                        value={articleTargetApp}
                        onChange={(event) => setArticleTargetApp(event.target.value)}
                      >
                        {APP_REGISTRY.map((app) => (
                          <option key={app.id} value={app.id}>
                            {app.name} ({app.status})
                          </option>
                        ))}
                        <option value="__custom__">+ New / Future App Slug…</option>
                      </select>
                    </label>

                    {articleTargetApp === "__custom__" ? (
                      <label>
                        <span>Custom App Slug</span>
                        <input
                          type="text"
                          value={articleCustomApp}
                          onChange={(event) => setArticleCustomApp(event.target.value)}
                          placeholder="e.g. policy-briefs"
                        />
                      </label>
                    ) : (
                      <label>
                        <span>Tags</span>
                        <input
                          type="text"
                          value={articleTags}
                          onChange={(event) => setArticleTags(event.target.value)}
                        />
                      </label>
                    )}
                  </div>

                  <div className="admin-article-meta">
                    <span>{extracted.siteName}</span>
                    {extracted.byline && <span>By {extracted.byline}</span>}
                    <span>{extracted.wordCount.toLocaleString()} words</span>
                    <span>{extracted.readingMinutes} min read</span>
                    <span>{extracted.images.length} images</span>
                  </div>

                  {extracted.leadImage && (
                    <img
                      className="admin-lead-img"
                      src={extracted.leadImage}
                      alt={extracted.title}
                    />
                  )}

                  <div className="admin-blocks-preview">
                    {extracted.blocks.slice(0, 12).map((block, idx) => {
                      if (block.type === "heading") {
                        return <h4 key={idx}>{block.text}</h4>;
                      }
                      if (block.type === "quote") {
                        return <blockquote key={idx}>{block.text}</blockquote>;
                      }
                      if (block.type === "image") {
                        return (
                          <img key={idx} src={block.src} alt={block.alt} className="admin-inline-img" />
                        );
                      }
                      return <p key={idx}>{block.text}</p>;
                    })}
                    {extracted.blocks.length > 12 && (
                      <p className="admin-muted">
                        + {extracted.blocks.length - 12} more blocks extracted…
                      </p>
                    )}
                  </div>

                  <div className="admin-form-actions">
                    <button
                      type="button"
                      className="admin-btn-primary"
                      onClick={() => void handlePublishArticle()}
                      disabled={publishingArticle}
                    >
                      {publishingArticle ? "Publishing…" : "Publish to Index"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "index" && (
            <div className="admin-panel">
              <div className="admin-panel-head">
                <h2>Indexed Content ({filteredIndex.length})</h2>
                <div className="admin-index-controls">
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
                  <button type="button" className="admin-btn-ghost" onClick={handleExportJson}>
                    Export JSON
                  </button>
                </div>
              </div>

              {filteredIndex.length === 0 ? (
                <div className="admin-empty">
                  <p>No items indexed yet. Upload a file or extract a web article to populate the index.</p>
                </div>
              ) : (
                <div className="admin-index-table">
                  {filteredIndex.map((item) => (
                    <article key={item.id} className="admin-index-row">
                      <div className="admin-index-main">
                        <div className="admin-index-badges">
                          <span className="admin-app-pill">{item.targetApp}</span>
                          <span className="admin-kind-pill">{item.kind.toUpperCase()}</span>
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
                        <button
                          type="button"
                          className="admin-btn-ghost"
                          onClick={() => startEditingItem(item)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="admin-btn-danger"
                          onClick={() => void deleteItem(item.id)}
                        >
                          Delete
                        </button>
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
            <h2>Published by App</h2>
            <span>{items.length}</span>
          </div>

          {editingItem ? (
            <form className="admin-edit-card" onSubmit={handleSaveEdit}>
              <div className="admin-edit-head">
                <strong>Edit Listing</strong>
                <button
                  type="button"
                  className="admin-btn-ghost"
                  onClick={() => setEditingId(null)}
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
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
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
                  <label className="span-2">
                    <span>Director</span>
                    <input
                      type="text"
                      value={editDirector}
                      onChange={(event) => setEditDirector(event.target.value)}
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
                <button
                  type="button"
                  className="admin-btn-danger"
                  onClick={() => void deleteItem(editingItem.id)}
                >
                  Delete
                </button>
                <button type="submit" className="admin-btn-primary" disabled={savingEdit}>
                  {savingEdit ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          ) : groupedByApp.length === 0 ? (
            <p className="admin-muted">
              Published items will appear here grouped by app so you can edit or remove them anytime.
            </p>
          ) : (
            <div className="admin-app-groups">
              {groupedByApp.map((group) => (
                <div key={group.appId} className="admin-app-group">
                  <div className="admin-app-group-head">
                    <strong>{group.label}</strong>
                    <span>{group.items.length}</span>
                  </div>
                  <div className="admin-app-group-list">
                    {group.items.map((item) => (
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
                            {item.filename ? ` · ${item.filename}` : ""}
                          </small>
                        </div>
                        <span className="admin-edit-cue">Edit</span>
                      </button>
                    ))}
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
