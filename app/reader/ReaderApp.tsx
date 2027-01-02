"use client";

/* eslint-disable @next/next/no-img-element -- Reader displays extracted web article images directly. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppLoadingBar } from "@/app/components/AppLoadingBar";
import {
  CONTENT_INDEX_STORAGE_KEY,
  linkedDoc,
  loadLocalContentIndex,
  matchesReaderSection,
  mergeReaderItems,
  sanitizeContentIndex,
  saveLocalContentIndex,
  type ContentItem,
} from "@/app/lib/content-index";
function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}
import { buildDeepLinkUrl } from "@/app/deep-link";
import WordleGame from "./WordleGame";
import SpellingBeeGame from "./SpellingBeeGame";
import CrosswordGame from "./CrosswordGame";
import "./games.css";
import "./reader.css";

type ReaderFilter = "games" | "article" | "pdf" | "document";
type ActiveGame = "wordle" | "spelling-bee" | "crossword" | "mini" | null;

function storyLabel(item: ContentItem) {
  if (linkedDoc(item)) return "DOCS ↗";
  return item.article?.siteName ?? (item.kind === "pdf" ? "WHITE PAPER · PDF" : item.kind.toUpperCase());
}

export type ReaderDeepLink = {
  item?: string;
  key: number;
};

export type ReaderRouteState = {
  itemId?: string;
};

export default function ReaderApp({
  initialLink,
  onRouteChange,
}: {
  initialLink?: ReaderDeepLink | null;
  onRouteChange?: (route: ReaderRouteState) => void;
} = {}) {
  const [items, setItems] = useState<ContentItem[]>([]);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [openArticleId, setOpenArticleId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ReaderFilter>("games");
  const [activeGame, setActiveGame] = useState<ActiveGame>(null);
  const [query, setQuery] = useState("");
  const [fontSize, setFontSize] = useState(17);
  const [loading, setLoading] = useState(false);
  const [todayLabel, setTodayLabel] = useState("");
  const [logoFailed, setLogoFailed] = useState(false);
  const [scrolledDown, setScrolledDown] = useState(false);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingItemRef = useRef<string | undefined>(initialLink?.item);
  const onRouteChangeRef = useRef(onRouteChange);

  useEffect(() => {
    onRouteChangeRef.current = onRouteChange;
  }, [onRouteChange]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setTodayLabel(
        new Date().toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        }),
      );
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    let localItems = loadLocalContentIndex().filter((i) => i.targetApp === "reader");
    let serverItems: ContentItem[] = [];
    try {
      const response = await fetch("/api/admin/index", { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as { items?: unknown; storage?: string };
        const all = sanitizeContentIndex(data.items);
        if (data.storage === "disk" && Array.isArray(data.items)) {
          // A successful server snapshot also accounts for unlinked documents.
          localItems = [];
          saveLocalContentIndex(all);
        }
        serverItems = all.filter((i) => i.targetApp === "reader");
      }
    } catch {
      // Fallback to localStorage + starter items
    }

    setItems(mergeReaderItems(serverItems, localItems));
    setInitialLoaded(true);
    setLoading(false);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      void loadItems();
    });
    const onStorage = (event: StorageEvent) => {
      if (event.key === CONTENT_INDEX_STORAGE_KEY) void loadItems();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("storage", onStorage);
    };
  }, [loadItems]);

  const filtered = useMemo(() => {
    if (filter === "games") return [];
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (!matchesReaderSection(item, filter)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.tags.some((tag) => tag.toLowerCase().includes(q)) ||
        (item.filename?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [items, filter, query]);

  const activeItem = useMemo(
    () => (openArticleId ? (items.find((item) => item.id === openArticleId) ?? null) : null),
    [items, openArticleId],
  );

  const resetScroll = useCallback(() => {
    setScrolledDown(false);
    scrollRef.current?.scrollTo({ top: 0 });
    scrollRef.current?.closest(".win-app-body, .pane-body")?.scrollTo({ top: 0 });
  }, []);

  const openGame = (game: ActiveGame) => {
    setActiveGame(game);
    resetScroll();
  };

  const openArticle = useCallback(
    (id: string | null) => {
      if (id) {
        const target = items.find((item) => item.id === id);
        if (target && linkedDoc(target)) {
          window.open(target.sourceUrl, "_blank", "noopener,noreferrer");
          return;
        }
      }
      setOpenArticleId(id);
      resetScroll();
    },
    [items, resetScroll],
  );

  useEffect(() => {
    if (initialLink?.item) {
      pendingItemRef.current = initialLink.item;
    }
  }, [initialLink]);

  useEffect(() => {
    const targetId = pendingItemRef.current;
    if (!targetId) return;
    const match = items.find((item) => item.id === targetId);
    if (!match) return;
    const frame = window.requestAnimationFrame(() => {
      pendingItemRef.current = undefined;
      openArticle(match.id);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [items, initialLink, openArticle]);

  useEffect(() => {
    if (pendingItemRef.current) return;
    onRouteChangeRef.current?.({ itemId: openArticleId ?? undefined });
  }, [openArticleId]);

  const handleCopyItemLink = useCallback((itemId: string) => {
    const url = buildDeepLinkUrl(window.location.origin, "/intercept", {
      app: "reader",
      item: itemId,
    });
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLinkId(itemId);
    window.setTimeout(() => {
      setCopiedLinkId((current) => (current === itemId ? null : current));
    }, 1800);
  }, []);

  const handleScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const top = event.currentTarget.scrollTop;
    setScrolledDown((current) => {
      if (!current && top > 52) return true;
      if (current && top < 16) return false;
      return current;
    });
  }, []);

  const mastheadCollapsed = scrolledDown;

  const handleExportMarkdown = (item: ContentItem) => {
    if (!item.article) return;
    const lines: string[] = [
      `# ${item.title}`,
      "",
      item.article.byline ? `By ${item.article.byline}` : "",
      `Source: ${item.article.url}`,
      "",
      ...item.article.blocks.map((block) => {
        if (block.type === "heading") return `${"#".repeat(Math.min(6, block.level))} ${block.text}\n`;
        if (block.type === "quote") return `> ${block.text}\n`;
        if (block.type === "image") return `![${block.alt}](${block.src})\n`;
        return `${block.text}\n`;
      }),
    ].filter((line) => line !== "");

    const blob = new Blob([lines.join("\n")], { type: "text/markdown; charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${item.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Broadsheet columns: lead story + main column stories on left, white papers/briefings on right.
  const leadStory = filtered[0] ?? null;
  const remainingStories = filtered.slice(1);
  const mainColumnStories = remainingStories.filter((_, idx) => idx % 2 === 1);
  const sideColumnStories = remainingStories.filter((_, idx) => idx % 2 === 0);

  if (!initialLoaded) {
    return <AppLoadingBar name="Intercept" />;
  }

  return (
    <div className="tci-paper" data-crossword-active={filter === "games" && !activeItem && (activeGame === "crossword" || activeGame === "mini") ? "true" : undefined}>
      <header className={mastheadCollapsed ? "tci-masthead collapsed" : "tci-masthead"}>
        <div className="tci-masthead-top">
          <div className="tci-date-col">
            <span className="tci-date">{todayLabel || "Today's Edition"}</span>
          </div>

          <div className="tci-title-col">
            <button
              type="button"
              className="tci-masthead-btn"
              onClick={() => {
                setFilter("games");
                setActiveGame(null);
                openArticle(null);
              }}
              aria-label="The Cartesian Intercept Games"
            >
              {logoFailed ? (
                <span className="tci-brand-name">The Cartesian Intercept</span>
              ) : (
                <img
                  src="/cartesian-intercept-logo.png"
                  alt="The Cartesian Intercept"
                  className="tci-brand-logo"
                  onError={() => setLogoFailed(true)}
                />
              )}
            </button>
          </div>

          <div className="tci-utility-col">
            <button
              type="button"
              className="tci-util-btn"
              onClick={() => void loadItems()}
              disabled={loading}
            >
              {loading ? "Syncing…" : "Refresh"}
            </button>
          </div>
        </div>

        <nav className="tci-section-bar" aria-label="Paper sections">
          <div className="tci-section-links">
            {(
              [
                ["games", "Games"],
                ["article", "Front Page"],
                ["pdf", "White Papers"],
                ["document", "Documents"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={filter === id && !activeItem ? "tci-section-link active" : "tci-section-link"}
                onClick={() => {
                  setFilter(id);
                  if (id === "games") setActiveGame(null);
                  openArticle(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="tci-search-box">
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                if (openArticleId) openArticle(null);
              }}
              placeholder="Search editions…"
              aria-label="Search The Cartesian Intercept"
            />
          </div>
        </nav>
      </header>

      <div className="tci-scroll" ref={scrollRef} onScroll={handleScroll}>
        {activeItem ? (
          <div className="tci-reader-shell">
            <div className="tci-reader-toolbar">
              <button type="button" className="tci-back-btn" onClick={() => openArticle(null)}>
                ← Front Page
              </button>

              <div className="tci-reader-tools">
                {activeItem.kind !== "pdf" && (
                  <>
                    <button
                      type="button"
                      className="tci-util-btn"
                      onClick={() => setFontSize((s) => Math.max(14, s - 1))}
                      aria-label="Decrease text size"
                    >
                      A-
                    </button>
                    <button
                      type="button"
                      className="tci-util-btn"
                      onClick={() => setFontSize((s) => Math.min(22, s + 1))}
                      aria-label="Increase text size"
                    >
                      A+
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="tci-util-btn"
                  onClick={() => handleCopyItemLink(activeItem.id)}
                >
                  {copiedLinkId === activeItem.id ? "Link Copied" : "Share Link"}
                </button>
                {activeItem.sourceUrl && (
                  <a
                    href={activeItem.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tci-util-btn"
                  >
                    Original Source ↗
                  </a>
                )}
                {activeItem.article && (
                  <button
                    type="button"
                    className="tci-util-btn"
                    onClick={() => handleExportMarkdown(activeItem)}
                  >
                    Export .md
                  </button>
                )}
                {activeItem.fileUrl && (
                  <a
                    href={`${activeItem.fileUrl}?download=1`}
                    download={activeItem.filename}
                    className="tci-util-btn solid"
                  >
                    Download File
                  </a>
                )}
              </div>
            </div>

            {activeItem.kind === "pdf" ? (
              <div className="tci-pdf-view">
                <header className="tci-article-header">
                  <span className="tci-kicker">
                    WHITE PAPER · PDF
                    {activeItem.sizeBytes ? ` · ${formatFileSize(activeItem.sizeBytes)}` : ""}
                  </span>
                  <h1>{activeItem.title}</h1>
                  <p className="tci-deck">{activeItem.summary}</p>
                </header>

                {activeItem.fileUrl ? (
                  <iframe className="tci-pdf-frame" src={activeItem.fileUrl} title={activeItem.title} />
                ) : (
                  <div className="tci-pdf-placeholder">
                    <code>{activeItem.filename ?? "document.pdf"}</code>
                    <p>
                      Upload this PDF in{" "}
                      <a href="/admin" target="_blank" rel="noopener noreferrer">
                        /admin
                      </a>{" "}
                      to read it inline here.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <article
                className="tci-article"
                style={{ "--tci-body-size": `${fontSize}px` } as React.CSSProperties}
              >
                <header className="tci-article-header">
                  <span className="tci-kicker">
                    {activeItem.article?.siteName ?? activeItem.kind.toUpperCase()}
                    {activeItem.tags.length ? ` · ${activeItem.tags[0].toUpperCase()}` : ""}
                  </span>
                  <h1>{activeItem.title}</h1>
                  {activeItem.summary && <p className="tci-deck">{activeItem.summary}</p>}
                  <div className="tci-byline-row">
                    {activeItem.article?.byline && <strong>By {activeItem.article.byline}</strong>}
                    {activeItem.article?.publishedAt && (
                      <span>
                        {new Date(`${activeItem.article.publishedAt}T12:00:00`).toLocaleDateString(
                          "en-US",
                          { month: "long", day: "numeric", year: "numeric" },
                        )}
                      </span>
                    )}
                    {activeItem.article && (
                      <span>
                        {activeItem.article.readingMinutes} min read ·{" "}
                        {activeItem.article.wordCount.toLocaleString()} words
                      </span>
                    )}
                  </div>
                </header>

                {activeItem.article?.leadImage && (
                  <figure className="tci-figure">
                    <img
                      key={activeItem.article.leadImage}
                      onError={(e) => {
                        e.currentTarget.hidden = true;
                      }}
                      src={activeItem.article.leadImage}
                      alt={activeItem.title}
                    />
                    {activeItem.article.images[0]?.alt && (
                      <figcaption>{activeItem.article.images[0].alt}</figcaption>
                    )}
                  </figure>
                )}

                <div className="tci-article-body">
                  {activeItem.article?.blocks.length ? (
                    activeItem.article.blocks.map((block, idx) => {
                      if (block.type === "heading") {
                        return block.level >= 3 ? (
                          <h3 key={idx}>{block.text}</h3>
                        ) : (
                          <h2 key={idx}>{block.text}</h2>
                        );
                      }
                      if (block.type === "quote") {
                        return <blockquote key={idx}>{block.text}</blockquote>;
                      }
                      if (block.type === "image") {
                        return (
                          <figure key={idx} className="tci-figure">
                            <img src={block.src} alt={block.alt} loading="lazy" />
                            {block.alt && <figcaption>{block.alt}</figcaption>}
                          </figure>
                        );
                      }
                      return <p key={idx}>{block.text}</p>;
                    })
                  ) : (
                    <p>{activeItem.summary}</p>
                  )}
                </div>
              </article>
            )}
          </div>
        ) : filter === "games" ? (
          activeGame ? (
            <div className="tci-game-view" data-game={activeGame}>
              <div className="tci-game-back-bar">
                <button
                  type="button"
                  className="tci-back-btn"
                  onClick={() => openGame(null)}
                >
                  ← All Games
                </button>
              </div>
              {activeGame === "wordle" ? (
                <WordleGame />
              ) : activeGame === "spelling-bee" ? (
                <SpellingBeeGame />
              ) : (
                <CrosswordGame variant={activeGame === "mini" ? "mini" : "crossword"} />
              )}
            </div>
          ) : (
            <div className="tci-games-hub">
              <div className="tci-games-head">
                <h2>Games</h2>
              </div>
              <div className="tci-games-grid">
                <button
                  type="button"
                  className="tci-game-card"
                  onClick={() => openGame("crossword")}
                >
                  <div className="tci-game-icon" aria-hidden="true">
                    <svg width="68" height="68" viewBox="0 0 68 68" fill="none">
                      <rect x="2" y="2" width="64" height="64" rx="4" fill="#ffffff" stroke="#121212" strokeWidth="2" />
                      <rect x="2" y="2" width="16" height="16" fill="#ffffff" stroke="#121212" strokeWidth="1.5" />
                      <rect x="18" y="2" width="16" height="16" fill="#9bd2f4" stroke="#121212" strokeWidth="1.5" />
                      <rect x="34" y="2" width="16" height="16" fill="#121212" />
                      <rect x="50" y="2" width="16" height="16" fill="#121212" />
                      <rect x="2" y="18" width="16" height="16" fill="#121212" />
                      <rect x="18" y="18" width="16" height="16" fill="#ffffff" stroke="#121212" strokeWidth="1.5" />
                      <rect x="34" y="18" width="16" height="16" fill="#e4f3ff" stroke="#121212" strokeWidth="1.5" />
                      <rect x="50" y="18" width="16" height="16" fill="#121212" />
                      <rect x="2" y="34" width="16" height="16" fill="#121212" />
                      <rect x="18" y="34" width="16" height="16" fill="#121212" />
                      <rect x="34" y="34" width="16" height="16" fill="#e4f3ff" stroke="#121212" strokeWidth="1.5" />
                      <rect x="50" y="34" width="16" height="16" fill="#ffffff" stroke="#121212" strokeWidth="1.5" />
                      <rect x="2" y="50" width="16" height="16" fill="#121212" />
                      <rect x="18" y="50" width="16" height="16" fill="#121212" />
                      <rect x="34" y="50" width="16" height="16" fill="#ffffff" stroke="#121212" strokeWidth="1.5" />
                      <rect x="50" y="50" width="16" height="16" fill="#ffffff" stroke="#121212" strokeWidth="1.5" />
                    </svg>
                  </div>
                  <h3>Crossword</h3>
                  <p>Daily crossword. New puzzle at 12:00 PM CST.</p>
                  <span className="tci-game-cta">Play</span>
                </button>

                <button
                  type="button"
                  className="tci-game-card"
                  onClick={() => openGame("mini")}
                >
                  <div className="tci-game-icon" aria-hidden="true">
                    <svg width="68" height="68" viewBox="0 0 68 68" fill="none">
                      <rect x="2" y="2" width="64" height="64" rx="4" fill="#121212" />
                      <rect x="3.5" y="3.5" width="19.3" height="19.3" fill="#ffffff" />
                      <rect x="24.35" y="3.5" width="19.3" height="19.3" fill="#ffffff" />
                      <rect x="3.5" y="24.35" width="19.3" height="19.3" fill="#e4f3ff" />
                      <rect x="24.35" y="24.35" width="19.3" height="19.3" fill="#9bd2f4" />
                      <rect x="45.2" y="24.35" width="19.3" height="19.3" fill="#e4f3ff" />
                      <rect x="24.35" y="45.2" width="19.3" height="19.3" fill="#ffffff" />
                      <rect x="45.2" y="45.2" width="19.3" height="19.3" fill="#ffffff" />
                    </svg>
                  </div>
                  <h3>The Mini</h3>
                  <p>Fast daily mini crossword. New puzzle at 12:00 PM CST.</p>
                  <span className="tci-game-cta">Play</span>
                </button>

                <button
                  type="button"
                  className="tci-game-card wordle"
                  onClick={() => openGame("wordle")}
                >
                  <div className="tci-game-icon" aria-hidden="true">
                    <svg width="68" height="68" viewBox="0 0 68 68" fill="none">
                      <rect x="2" y="2" width="19" height="19" rx="3" fill="#787c7e" />
                      <rect x="24.5" y="2" width="19" height="19" rx="3" fill="#b59f3b" />
                      <rect x="47" y="2" width="19" height="19" rx="3" fill="#787c7e" />
                      <rect x="2" y="24.5" width="19" height="19" rx="3" fill="#538d4e" />
                      <rect x="24.5" y="24.5" width="19" height="19" rx="3" fill="#538d4e" />
                      <rect x="47" y="24.5" width="19" height="19" rx="3" fill="#b59f3b" />
                      <rect x="2" y="47" width="19" height="19" rx="3" fill="#538d4e" />
                      <rect x="24.5" y="47" width="19" height="19" rx="3" fill="#538d4e" />
                      <rect x="47" y="47" width="19" height="19" rx="3" fill="#538d4e" />
                    </svg>
                  </div>
                  <h3>Wordle</h3>
                  <p>Guess the hidden 5-letter word in 6 tries.</p>
                  <span className="tci-game-cta">Play</span>
                </button>

                <button
                  type="button"
                  className="tci-game-card bee"
                  onClick={() => openGame("spelling-bee")}
                >
                  <div className="tci-game-icon" aria-hidden="true">
                    <svg width="72" height="72" viewBox="0 0 80 80" fill="none">
                      <polygon points="30,11 40,17 40,28 30,34 20,28 20,17" fill="#e6e6e6" stroke="#121212" strokeWidth="1.6" />
                      <polygon points="50,11 60,17 60,28 50,34 40,28 40,17" fill="#e6e6e6" stroke="#121212" strokeWidth="1.6" />
                      <polygon points="20,28 30,34 30,45 20,51 10,45 10,34" fill="#e6e6e6" stroke="#121212" strokeWidth="1.6" />
                      <polygon points="40,28 50,34 50,45 40,51 30,45 30,34" fill="#f7da21" stroke="#121212" strokeWidth="2" />
                      <polygon points="60,28 70,34 70,45 60,51 50,45 50,34" fill="#e6e6e6" stroke="#121212" strokeWidth="1.6" />
                      <polygon points="30,45 40,51 40,62 30,68 20,62 20,51" fill="#e6e6e6" stroke="#121212" strokeWidth="1.6" />
                      <polygon points="50,45 60,51 60,62 50,68 40,62 40,51" fill="#e6e6e6" stroke="#121212" strokeWidth="1.6" />
                    </svg>
                  </div>
                  <h3>Spelling Bee</h3>
                  <p>Make words from 7 letters using the center hex.</p>
                  <span className="tci-game-cta">Play</span>
                </button>
              </div>
            </div>
          )
        ) : filtered.length === 0 ? (
          <div className="tci-empty">
            <p>No selections match your current filter.</p>
            <button
              type="button"
              className="tci-util-btn"
              onClick={() => {
                setFilter("article");
                setQuery("");
                resetScroll();
              }}
            >
              Return to Front Page
            </button>
          </div>
        ) : (
          <div className="tci-broadsheet">
            <div className="tci-main-col">
              {leadStory && (
                <article
                  className="tci-lead-story"
                  onClick={() => openArticle(leadStory.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openArticle(leadStory.id);
                    }
                  }}
                >
                  <div className="tci-lead-copy">
                    <span className="tci-kicker">
                      {storyLabel(leadStory)}
                      {leadStory.article ? ` · ${leadStory.article.readingMinutes} MIN READ` : ""}
                    </span>
                    <h2>{leadStory.title}</h2>
                    <p>{leadStory.summary}</p>
                    <div className="tci-story-meta">
                      {leadStory.article?.byline && <span>By {leadStory.article.byline}</span>}
                      {leadStory.filename && <span>{leadStory.filename}</span>}
                    </div>
                  </div>
                  {leadStory.article?.leadImage && (
                    <div className="tci-lead-media">
                      <img
                        key={leadStory.article.leadImage}
                        onError={(e) => {
                          e.currentTarget.hidden = true;
                        }}
                        src={leadStory.article.leadImage}
                        alt={leadStory.title}
                      />
                    </div>
                  )}
                </article>
              )}

              {mainColumnStories.map((story) => (
                <article
                  key={story.id}
                  className="tci-story-row"
                  onClick={() => openArticle(story.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openArticle(story.id);
                    }
                  }}
                >
                  <span className="tci-kicker">
                    {storyLabel(story)}
                  </span>
                  <h3>{story.title}</h3>
                  <p>{story.summary}</p>
                  <div className="tci-story-meta">
                    {story.article ? (
                      <span>{story.article.readingMinutes} min read</span>
                    ) : story.sizeBytes ? (
                      <span>PDF · {formatFileSize(story.sizeBytes)}</span>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>

            <aside className="tci-side-col" aria-label="Additional selections">
              <div className="tci-side-heading">
                {filter === "pdf"
                  ? "White Papers"
                  : filter === "document"
                    ? "Documents"
                    : "More selections"}
              </div>
              {sideColumnStories.length === 0 ? null : (
                sideColumnStories.map((story) => (
                  <article
                    key={story.id}
                    className="tci-side-card"
                    onClick={() => openArticle(story.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openArticle(story.id);
                      }
                    }}
                  >
                    <span className="tci-kicker">
                      {storyLabel(story)}
                    </span>
                    <h3>{story.title}</h3>
                    <p>{story.summary}</p>
                    <div className="tci-story-meta">
                      {story.filename ? (
                        <span>
                          {story.filename}
                          {story.sizeBytes ? ` · ${formatFileSize(story.sizeBytes)}` : ""}
                        </span>
                      ) : story.article ? (
                        <span>{story.article.readingMinutes} min read</span>
                      ) : null}
                    </div>
                  </article>
                ))
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
