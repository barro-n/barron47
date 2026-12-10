"use client";

/* eslint-disable @next/next/no-img-element -- Article editor previews external and uploaded images directly. */

import { useMemo, useState } from "react";
import {
  APP_REGISTRY,
  recomputeArticleMetrics,
  type ArticleBlock,
  type ExtractedArticle,
} from "@/app/lib/content-index";

export type ArticleDraft = {
  editingItemId: string | null;
  title: string;
  targetApp: string;
  customApp: string;
  tags: string;
  article: ExtractedArticle;
};

type BlockKindOption = "paragraph" | "h2" | "h3" | "quote" | "image";

function getBlockKind(block: ArticleBlock): BlockKindOption {
  if (block.type === "heading") return block.level >= 3 ? "h3" : "h2";
  return block.type;
}

function convertBlock(block: ArticleBlock, target: BlockKindOption): ArticleBlock {
  const currentText =
    block.type === "image" ? block.alt || block.src : block.text;
  if (target === "image") {
    return block.type === "image"
      ? block
      : { type: "image", src: /^https?:\/\//i.test(currentText) ? currentText : "", alt: "" };
  }
  if (target === "h2") return { type: "heading", level: 2, text: currentText };
  if (target === "h3") return { type: "heading", level: 3, text: currentText };
  return { type: target, text: currentText };
}

function countDraftWords(blocks: ArticleBlock[]): number {
  return blocks.reduce((sum, block) => {
    if (block.type === "image") return sum;
    return sum + block.text.split(/\s+/).filter(Boolean).length;
  }, 0);
}

export default function ArticleEditor({
  draft,
  onChange,
  onUploadImage,
  onSave,
  onCancel,
  saving,
  error,
}: {
  draft: ArticleDraft;
  onChange: (next: ArticleDraft) => void;
  onUploadImage: (file: File) => Promise<string>;
  onSave: () => void;
  onCancel?: () => void;
  saving: boolean;
  error?: string;
}) {
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [uploadErr, setUploadErr] = useState("");
  const [brokenUrls, setBrokenUrls] = useState<Record<string, true>>({});

  const { article } = draft;
  const wordCount = useMemo(() => countDraftWords(article.blocks), [article.blocks]);
  const readingMinutes = Math.max(1, Math.round(wordCount / 225));

  const updateArticle = (patch: Partial<ExtractedArticle>) => {
    onChange({
      ...draft,
      article: { ...article, ...patch },
    });
  };

  const updateBlock = (index: number, nextBlock: ArticleBlock) => {
    const blocks = article.blocks.map((b, i) => (i === index ? nextBlock : b));
    updateArticle({ blocks });
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= article.blocks.length) return;
    const blocks = [...article.blocks];
    const [item] = blocks.splice(index, 1);
    blocks.splice(target, 0, item);
    updateArticle({ blocks });
  };

  const removeBlock = (index: number) => {
    const blocks = article.blocks.filter((_, i) => i !== index);
    updateArticle({ blocks });
  };

  const insertBlock = (index: number, kind: BlockKindOption) => {
    const fresh: ArticleBlock =
      kind === "image"
        ? { type: "image", src: "", alt: "" }
        : kind === "h2"
          ? { type: "heading", level: 2, text: "" }
          : kind === "h3"
            ? { type: "heading", level: 3, text: "" }
            : { type: kind, text: "" };
    const blocks = [...article.blocks];
    blocks.splice(index, 0, fresh);
    updateArticle({ blocks });
  };

  const handleImageUpload = async (key: string, file: File, onUrl: (url: string) => void) => {
    setUploadingKey(key);
    setUploadErr("");
    try {
      const url = await onUploadImage(file);
      onUrl(url);
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : "Image upload failed.");
    } finally {
      setUploadingKey(null);
    }
  };

  const previewArticle = useMemo(
    () =>
      recomputeArticleMetrics({
        ...article,
        title: draft.title.trim() || article.title,
      }),
    [article, draft.title],
  );

  return (
    <div className="admin-extract-preview">
      <div className="admin-editor-bar">
        <div className="admin-article-meta">
          <span>{wordCount.toLocaleString()} words</span>
          <span>{readingMinutes} min read</span>
          <span>{article.blocks.length} blocks</span>
          {draft.editingItemId && <span className="admin-editing-tag">EDITING</span>}
        </div>
        <div className="admin-editor-modes">
          <button
            type="button"
            className={mode === "edit" ? "admin-tab active" : "admin-tab"}
            onClick={() => setMode("edit")}
          >
            Blocks
          </button>
          <button
            type="button"
            className={mode === "preview" ? "admin-tab active" : "admin-tab"}
            onClick={() => setMode("preview")}
          >
            Preview
          </button>
        </div>
      </div>

      {mode === "preview" ? (
        <div className="admin-blocks-preview">
          <h3>{previewArticle.title}</h3>
          {previewArticle.leadImage && (
            <img
              className="admin-lead-img"
              src={previewArticle.leadImage}
              alt={previewArticle.title}
            />
          )}
          {previewArticle.blocks.map((block, idx) => {
            if (block.type === "heading") {
              return block.level >= 3 ? (
                <h4 key={idx}>{block.text}</h4>
              ) : (
                <h3 key={idx}>{block.text}</h3>
              );
            }
            if (block.type === "quote") {
              return <blockquote key={idx}>{block.text}</blockquote>;
            }
            if (block.type === "image") {
              return (
                <figure key={idx} className="admin-preview-figure">
                  <img src={block.src} alt={block.alt} className="admin-inline-img" />
                  {block.alt && <figcaption>{block.alt}</figcaption>}
                </figure>
              );
            }
            return <p key={idx}>{block.text}</p>;
          })}
        </div>
      ) : (
        <>
          <div className="admin-form-grid">
            <label className="span-2">
              <span>Title</span>
              <input
                type="text"
                value={draft.title}
                onChange={(event) => onChange({ ...draft, title: event.target.value })}
              />
            </label>

            <label>
              <span>Target App</span>
              <select
                value={draft.targetApp}
                onChange={(event) => onChange({ ...draft, targetApp: event.target.value })}
              >
                {APP_REGISTRY.map((app) => (
                  <option key={app.id} value={app.id}>
                    {app.name} ({app.status})
                  </option>
                ))}
                <option value="__custom__">+ Custom slug…</option>
              </select>
            </label>

            {draft.targetApp === "__custom__" ? (
              <label>
                <span>Custom App Slug</span>
                <input
                  type="text"
                  value={draft.customApp}
                  onChange={(event) => onChange({ ...draft, customApp: event.target.value })}
                  placeholder="policy-briefs"
                />
              </label>
            ) : (
              <label>
                <span>Tags</span>
                <input
                  type="text"
                  value={draft.tags}
                  onChange={(event) => onChange({ ...draft, tags: event.target.value })}
                />
              </label>
            )}

            <label>
              <span>Byline</span>
              <input
                type="text"
                value={article.byline ?? ""}
                onChange={(event) => updateArticle({ byline: event.target.value || null })}
              />
            </label>

            <label>
              <span>Source</span>
              <input
                type="text"
                value={article.siteName}
                onChange={(event) => updateArticle({ siteName: event.target.value })}
              />
            </label>

            <label>
              <span>Published Date</span>
              <input
                type="text"
                value={article.publishedAt ?? ""}
                onChange={(event) => updateArticle({ publishedAt: event.target.value || null })}
                placeholder="YYYY-MM-DD"
              />
            </label>

            <label>
              <span>Source URL</span>
              <input
                type="url"
                value={article.url}
                onChange={(event) => updateArticle({ url: event.target.value })}
              />
            </label>

            <label className="span-2">
              <span>Summary / Excerpt</span>
              <textarea
                rows={2}
                value={article.excerpt}
                onChange={(event) => updateArticle({ excerpt: event.target.value })}
              />
            </label>

            <div className="admin-lead-editor span-2">
              <span className="admin-field-label">Lead Image</span>
              <div className="admin-url-row">
                <input
                  type="text"
                  value={article.leadImage ?? ""}
                  onChange={(event) => updateArticle({ leadImage: event.target.value || null })}
                  placeholder="https://... or /api/admin/uploads/..."
                />
                <label className="admin-btn-ghost admin-file-btn">
                  {uploadingKey === "lead" ? "Uploading…" : "Upload"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    disabled={uploadingKey !== null}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) {
                        void handleImageUpload("lead", file, (url) =>
                          updateArticle({ leadImage: url }),
                        );
                      }
                    }}
                  />
                </label>
                {article.leadImage && (
                  <button
                    type="button"
                    className="admin-btn-ghost"
                    onClick={() => updateArticle({ leadImage: null })}
                  >
                    Clear
                  </button>
                )}
              </div>
              {article.leadImage && (
                <div className="admin-img-check">
                  <img
                    className="admin-lead-img"
                    src={article.leadImage}
                    alt={draft.title || article.title}
                    onLoad={() =>
                      setBrokenUrls((prev) => {
                        if (!prev[article.leadImage!]) return prev;
                        const next = { ...prev };
                        delete next[article.leadImage!];
                        return next;
                      })
                    }
                    onError={() =>
                      setBrokenUrls((prev) => ({ ...prev, [article.leadImage!]: true }))
                    }
                  />
                  {brokenUrls[article.leadImage] && (
                    <span className="admin-error">Image failed to load — replace URL or upload.</span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="admin-block-list">
            {article.blocks.map((block, idx) => {
              const kind = getBlockKind(block);
              return (
                <div key={idx} className="admin-block-card">
                  <div className="admin-block-head">
                    <span className="admin-block-idx">#{idx + 1}</span>
                    <select
                      value={kind}
                      aria-label={`Block ${idx + 1} type`}
                      onChange={(event) =>
                        updateBlock(idx, convertBlock(block, event.target.value as BlockKindOption))
                      }
                    >
                      <option value="paragraph">Paragraph</option>
                      <option value="h2">Heading (H2)</option>
                      <option value="h3">Subheading (H3)</option>
                      <option value="quote">Quote</option>
                      <option value="image">Image</option>
                    </select>
                    <div className="admin-block-btns">
                      <button
                        type="button"
                        className="admin-btn-ghost"
                        onClick={() => moveBlock(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Move block up"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="admin-btn-ghost"
                        onClick={() => moveBlock(idx, 1)}
                        disabled={idx === article.blocks.length - 1}
                        aria-label="Move block down"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="admin-btn-ghost"
                        onClick={() => insertBlock(idx + 1, "paragraph")}
                        title="Insert paragraph below"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        className="admin-btn-danger"
                        onClick={() => removeBlock(idx)}
                        aria-label="Delete block"
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  {block.type === "image" ? (
                    <div className="admin-block-image-fields">
                      <div className="admin-url-row">
                        <input
                          type="text"
                          value={block.src}
                          onChange={(event) =>
                            updateBlock(idx, { ...block, src: event.target.value })
                          }
                          placeholder="Image URL or /api/admin/uploads/..."
                        />
                        <label className="admin-btn-ghost admin-file-btn">
                          {uploadingKey === `block-${idx}` ? "Uploading…" : "Upload"}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            disabled={uploadingKey !== null}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.target.value = "";
                              if (file) {
                                void handleImageUpload(`block-${idx}`, file, (url) =>
                                  updateBlock(idx, { ...block, src: url }),
                                );
                              }
                            }}
                          />
                        </label>
                      </div>
                      <input
                        type="text"
                        value={block.alt}
                        onChange={(event) =>
                          updateBlock(idx, { ...block, alt: event.target.value })
                        }
                        placeholder="Alt text / caption"
                      />
                      {block.src && (
                        <div className="admin-img-check">
                          <img
                            src={block.src}
                            alt={block.alt}
                            className="admin-inline-img"
                            onLoad={() =>
                              setBrokenUrls((prev) => {
                                if (!prev[block.src]) return prev;
                                const next = { ...prev };
                                delete next[block.src];
                                return next;
                              })
                            }
                            onError={() =>
                              setBrokenUrls((prev) => ({ ...prev, [block.src]: true }))
                            }
                          />
                          {brokenUrls[block.src] && (
                            <span className="admin-error">
                              Image failed to load — replace URL or upload.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ) : block.type === "heading" ? (
                    <input
                      type="text"
                      value={block.text}
                      onChange={(event) =>
                        updateBlock(idx, { ...block, text: event.target.value })
                      }
                    />
                  ) : (
                    <textarea
                      rows={block.type === "quote" ? 2 : 3}
                      value={block.text}
                      onChange={(event) =>
                        updateBlock(idx, { ...block, text: event.target.value })
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="admin-add-block-bar">
            <button
              type="button"
              className="admin-btn-ghost"
              onClick={() => insertBlock(article.blocks.length, "paragraph")}
            >
              + Paragraph
            </button>
            <button
              type="button"
              className="admin-btn-ghost"
              onClick={() => insertBlock(article.blocks.length, "h2")}
            >
              + Heading
            </button>
            <button
              type="button"
              className="admin-btn-ghost"
              onClick={() => insertBlock(article.blocks.length, "quote")}
            >
              + Quote
            </button>
            <button
              type="button"
              className="admin-btn-ghost"
              onClick={() => insertBlock(article.blocks.length, "image")}
            >
              + Image
            </button>
          </div>
        </>
      )}

      {(uploadErr || error) && (
        <p className="admin-error" role="alert">
          {uploadErr || error}
        </p>
      )}

      <div className="admin-form-actions">
        {onCancel && (
          <button type="button" className="admin-btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="button" className="admin-btn-primary" onClick={onSave} disabled={saving}>
          {saving ? "Saving…" : draft.editingItemId ? "Save Changes" : "Publish"}
        </button>
      </div>
    </div>
  );
}
