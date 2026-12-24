"use client";

import SubtitleEditor, { saveSubtitles, type SubtitleDraft } from "./SubtitleEditor";
import { useEffect, useState } from "react";
import type { ContentItem } from "@/app/lib/content-index";
import { formatFileSize, mediaStreamUrl, SHELF_GENRES, type ServerFileRecord } from "@/app/shelf/catalog";

export default function ExistingShelfFile({
  listedFiles,
  onSave,
  uploadPoster,
}: {
  listedFiles: ReadonlySet<string>;
  onSave: (item: ContentItem) => Promise<void>;
  uploadPoster: (file: File) => Promise<{ fileUrl: string }>;
}) {
  const [files, setFiles] = useState<ServerFileRecord[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [loadedRefresh, setLoadedRefresh] = useState(-1);
  const [filename, setFilename] = useState("");
  const [title, setTitle] = useState("");
  const [poster, setPoster] = useState<File | null>(null);
  const [subtitles, setSubtitles] = useState<SubtitleDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch("/api/shelf/files", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as { files?: ServerFileRecord[] };
        if (!Array.isArray(data.files)) throw new Error();
        if (controller.signal.aborted) return;
        setFiles(data.files);
        setLoadError("");
      } catch {
        if (!controller.signal.aborted) setLoadError("Could not load Shelf files from the server.");
      } finally {
        if (!controller.signal.aborted) setLoadedRefresh(refresh);
      }
    };
    void load();
    return () => controller.abort();
  }, [refresh]);

  const loading = loadedRefresh !== refresh;
  const available = files.filter((file) => !listedFiles.has(file.filename));
  const file = available.find((entry) => entry.filename === filename);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || saving || loading || loadError || !title.trim()) return;
    const fields = new FormData(event.currentTarget);
    const text = (key: string) => String(fields.get(key) ?? "").trim();
    setSaving(true);
    setSaveError("");
    try {
      const thumbnailUrl = poster ? (await uploadPoster(poster)).fileUrl : undefined;
      await onSave({
        id: `local-${file.filename}`,
        targetApp: "shelf",
        kind: "movie",
        title: title.trim(),
        filename: file.filename,
        fileUrl: mediaStreamUrl(file.filename),
        sizeBytes: file.sizeBytes,
        mimeType: file.mime,
        createdAt: new Date().toISOString(),
        summary: text("summary"),
        tags: text("tags").split(",").map((tag) => tag.trim()).filter(Boolean),
        year: Number(text("year")) || undefined,
        director: text("director") || undefined,
        genre: text("genre"),
        resolution: text("resolution") || undefined,
        thumbnailUrl,
        subtitles: await saveSubtitles(subtitles, uploadPoster),
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not create the listing.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="admin-panel" onSubmit={save}>
      <div className="admin-panel-head">
        <h2>List server file</h2>
        <button type="button" className="admin-btn-ghost" disabled={loading || saving}
          onClick={() => setRefresh((value) => value + 1)}>Refresh files</button>
      </div>
      {loading ? <p role="status">Loading server files…</p> : loadError ? <p role="alert">{loadError}</p> :
        available.length === 0 ? <p>No unlisted Shelf video files found. Edit existing listings in Library.</p> : (
          <>
            <label className="admin-server-file-picker">
              <span>Server file</span>
              <select required disabled={saving} value={file?.filename ?? ""}
                onChange={(event) => {
                  const name = event.target.value;
                  setFilename(name);
                  setTitle(name.replace(/\.[^.]+$/, "").replace(/[._-]+/g, " ").trim());
                  setSaveError("");
                }}>
                <option value="">Choose a file</option>
                {available.map((entry) => <option key={entry.filename} value={entry.filename}>
                  {entry.filename} · {formatFileSize(entry.sizeBytes)}
                </option>)}
              </select>
            </label>
            <fieldset className="admin-form-grid admin-server-file-fields" disabled={saving}>
              <label><span>Title</span><input required value={title} onChange={(event) => setTitle(event.target.value)} /></label>
              <label><span>Year</span><input type="number" name="year" min="1" max="9999" /></label>
              <label><span>Director</span><input name="director" /></label>
              <label><span>Genre</span><select name="genre" defaultValue="Drama">
                {SHELF_GENRES.map((genre) => <option key={genre}>{genre}</option>)}
              </select></label>
              <label><span>Resolution</span><input name="resolution" placeholder="1080p" /></label>
              <label><span>Tags</span><input name="tags" placeholder="Comma-separated tags" /></label>
              <label><span>Synopsis</span><textarea name="summary" rows={3} /></label>
              <label><span>Poster</span><input type="file" accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(event) => setPoster(event.target.files?.[0] ?? null)} /></label>
            </fieldset>
            <SubtitleEditor drafts={subtitles} onChange={setSubtitles} disabled={saving} />
            {saveError && <p className="admin-error" role="alert">{saveError}</p>}
            <div className="admin-form-actions">
              <button className="admin-btn-primary" type="submit" disabled={!file || saving || !title.trim()}>
                {saving ? "Saving…" : "Create listing"}
              </button>
            </div>
          </>
        )}
    </form>
  );
}
