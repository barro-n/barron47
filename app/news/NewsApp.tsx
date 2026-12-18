"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BROADCAST_CHANNELS,
  channelEmbedUrl,
  detectHeadlineRegion,
  parseStreamInput,
  type BroadcastChannel,
  type MarketQuote,
  type NewsCategory,
  type NewsItem,
  type NewsRegion,
  type TunedStream,
} from "./feed-parser";
import "./news.css";

type WireState = {
  items: NewsItem[];
  markets: MarketQuote[];
  liveStatus: Record<string, boolean>;
  updatedAt: string | null;
  activeFeeds: number;
  totalFeeds: number;
  loading: boolean;
  error: string | null;
};

type FilterCategory = "all" | NewsCategory;
type WireDock = "side" | "bottom";

const CATEGORY_TABS: ReadonlyArray<{ id: FilterCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "world", label: "World" },
  { id: "us", label: "US" },
  { id: "markets", label: "Markets" },
  { id: "tech", label: "Tech" },
  { id: "science", label: "Science" },
];

const REGION_META: Record<NewsRegion, { label: string; color: string }> = {
  us: { label: "US", color: "#ef4444" },
  uk: { label: "UK", color: "#a855f7" },
  europe: { label: "EU", color: "#14b8a6" },
  mideast: { label: "ME", color: "#f59e0b" },
  asia: { label: "APAC", color: "#22c55e" },
  global: { label: "GLB", color: "#a1a1aa" },
};

const CHANNEL_ORDER_KEY = "barron47-news-channels-v1";
const NEWS_PREFS_KEY = "barron47-news-prefs-v1";
const VALID_CATEGORIES = new Set<FilterCategory>(["all", "world", "us", "markets", "tech", "science"]);

function sanitizeChannelOrder(raw: unknown): string[] {
  const validIds = new Set(BROADCAST_CHANNELS.map((c) => c.id));
  const seen = new Set<string>();
  const ordered: string[] = [];
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (typeof id === "string" && validIds.has(id) && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
  }
  for (const ch of BROADCAST_CHANNELS) {
    if (!seen.has(ch.id)) ordered.push(ch.id);
  }
  return ordered;
}

function yahooFinanceUrl(symbol: string): string {
  return `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`;
}

function formatRelativeTime(iso: string | null, nowMs: number): string {
  if (!iso) return "LIVE";
  const diffSec = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

export type NewsDeepLink = {
  channel?: string;
  cat?: string;
  key: number;
};

export type NewsRouteState = {
  channelId?: string;
  category?: string;
};

export default function NewsApp({
  visible = true,
  initialLink,
  onRouteChange,
}: {
  visible?: boolean;
  initialLink?: NewsDeepLink | null;
  onRouteChange?: (route: NewsRouteState) => void;
} = {}) {
  const [selectedChannel, setSelectedChannel] = useState<BroadcastChannel>(BROADCAST_CHANNELS[0]);
  const [customStream, setCustomStream] = useState<TunedStream | null>(null);
  const [tunerInput, setTunerInput] = useState("");
  const [tunerError, setTunerError] = useState("");
  const [watch, setWatch] = useState(false);
  const [muted, setMuted] = useState(false);
  const [category, setCategory] = useState<FilterCategory>("all");
  const [nowMs, setNowMs] = useState(0);
  const [prefsHydrated, setPrefsHydrated] = useState(false);

  // Layout controls: minimize headlines, dock side/bottom, swap sides, and resizable split
  const [wireMinimized, setWireMinimized] = useState(false);
  const [wireDock, setWireDock] = useState<WireDock>("side");
  const [wireOnLeft, setWireOnLeft] = useState(false);
  const [splitPercent, setSplitPercent] = useState(74);
  const [bottomWireHeight, setBottomWireHeight] = useState<number | null>(null);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [narrowContainer, setNarrowContainer] = useState(false);

  // Broadcaster order (drag-and-drop reorderable, persisted locally)
  const [channelOrder, setChannelOrder] = useState<string[]>(() => BROADCAST_CHANNELS.map((c) => c.id));
  const [draggedChannelId, setDraggedChannelId] = useState<string | null>(null);
  const [dragOverChannelId, setDragOverChannelId] = useState<string | null>(null);

  const workspaceRef = useRef<HTMLDivElement>(null);
  const initialLinkRef = useRef(initialLink);
  const onRouteChangeRef = useRef(onRouteChange);

  useEffect(() => {
    onRouteChangeRef.current = onRouteChange;
  }, [onRouteChange]);

  useEffect(() => {
    initialLinkRef.current = initialLink;
  }, [initialLink]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const rawPrefs = window.localStorage.getItem(NEWS_PREFS_KEY);
        const rawOrder = window.localStorage.getItem(CHANNEL_ORDER_KEY);
        const parsedPrefs = rawPrefs ? (JSON.parse(rawPrefs) as Record<string, unknown>) : null;

        const orderSource = parsedPrefs?.channelOrder ?? (rawOrder ? JSON.parse(rawOrder) : null);
        const sanitizedOrder = sanitizeChannelOrder(orderSource);
        setChannelOrder(sanitizedOrder);

        const nextMuted = typeof parsedPrefs?.muted === "boolean" ? parsedPrefs.muted : false;
        setMuted(nextMuted);

        const link = initialLinkRef.current;
        const preferredId =
          link?.channel ??
          (typeof parsedPrefs?.selectedChannelId === "string"
            ? parsedPrefs.selectedChannelId
            : sanitizedOrder[0]);
        const targetChannel =
          BROADCAST_CHANNELS.find((c) => c.id === preferredId) ??
          BROADCAST_CHANNELS.find((c) => c.id === sanitizedOrder[0]);
        if (targetChannel) {
          setSelectedChannel(targetChannel);
        }

        if (
          !link?.channel &&
          typeof parsedPrefs?.customStreamInput === "string" &&
          parsedPrefs.customStreamInput
        ) {
          const parsedCustom = parseStreamInput(parsedPrefs.customStreamInput, nextMuted);
          if (parsedCustom) {
            setCustomStream(parsedCustom);
            setTunerInput(parsedPrefs.customStreamInput);
          }
        }

        if (link?.cat && VALID_CATEGORIES.has(link.cat as FilterCategory)) {
          setCategory(link.cat as FilterCategory);
        } else if (
          typeof parsedPrefs?.category === "string" &&
          VALID_CATEGORIES.has(parsedPrefs.category as FilterCategory)
        ) {
          setCategory(parsedPrefs.category as FilterCategory);
        }
        if (typeof parsedPrefs?.wireMinimized === "boolean") {
          setWireMinimized(parsedPrefs.wireMinimized);
        }
        if (parsedPrefs?.wireDock === "side" || parsedPrefs?.wireDock === "bottom") {
          setWireDock(parsedPrefs.wireDock);
        }
        if (typeof parsedPrefs?.wireOnLeft === "boolean") {
          setWireOnLeft(parsedPrefs.wireOnLeft);
        }
        if (typeof parsedPrefs?.splitPercent === "number" && Number.isFinite(parsedPrefs.splitPercent)) {
          setSplitPercent(Math.max(35, Math.min(85, parsedPrefs.splitPercent)));
        }
        if (
          typeof parsedPrefs?.bottomWireHeight === "number" &&
          Number.isFinite(parsedPrefs.bottomWireHeight)
        ) {
          setBottomWireHeight(Math.max(120, Math.min(500, parsedPrefs.bottomWireHeight)));
        }
      } catch {
        // Ignore invalid persisted preferences
      } finally {
        setPrefsHydrated(true);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!prefsHydrated) return;
    if (initialLink?.channel) {
      const ch = BROADCAST_CHANNELS.find((c) => c.id === initialLink.channel);
      if (ch) {
        const frame = window.requestAnimationFrame(() => {
          setCustomStream(null);
          setSelectedChannel(ch);
        });
        return () => window.cancelAnimationFrame(frame);
      }
    }
    if (initialLink?.cat && VALID_CATEGORIES.has(initialLink.cat as FilterCategory)) {
      const frame = window.requestAnimationFrame(() => {
        setCategory(initialLink.cat as FilterCategory);
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [prefsHydrated, initialLink]);

  useEffect(() => {
    if (!prefsHydrated) return;
    onRouteChangeRef.current?.({
      channelId: customStream ? undefined : selectedChannel.id,
      category,
    });
  }, [prefsHydrated, selectedChannel.id, customStream, category]);

  useEffect(() => {
    if (!prefsHydrated) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(CHANNEL_ORDER_KEY, JSON.stringify(channelOrder));
        window.localStorage.setItem(
          NEWS_PREFS_KEY,
          JSON.stringify({
            channelOrder,
            selectedChannelId: selectedChannel.id,
            customStreamInput: customStream ? tunerInput.trim() || customStream.id : null,
            muted,
            category,
            wireMinimized,
            wireDock,
            wireOnLeft,
            splitPercent,
            bottomWireHeight,
          }),
        );
      } catch {
        // Ignore storage quota or privacy restrictions
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [
    prefsHydrated,
    channelOrder,
    selectedChannel.id,
    customStream,
    tunerInput,
    muted,
    category,
    wireMinimized,
    wireDock,
    wireOnLeft,
    splitPercent,
    bottomWireHeight,
  ]);

  const orderedChannels = useMemo(() => {
    const byId = new Map(BROADCAST_CHANNELS.map((c) => [c.id, c]));
    return channelOrder.map((id) => byId.get(id)).filter((ch): ch is BroadcastChannel => Boolean(ch));
  }, [channelOrder]);

  const moveChannel = useCallback((fromId: string, toId: string) => {
    if (fromId === toId) return;
    setChannelOrder((prev) => {
      const next = [...prev];
      const fromIdx = next.indexOf(fromId);
      const toIdx = next.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      try {
        window.localStorage.setItem(CHANNEL_ORDER_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const [wire, setWire] = useState<WireState>({
    items: [],
    markets: [],
    liveStatus: {},
    updatedAt: null,
    activeFeeds: 0,
    totalFeeds: 6,
    loading: true,
    error: null,
  });

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setNowMs(Date.now()));
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, []);

  // Automatically stack headlines below video if the News window is too narrow to keep the video uncrushed.
  useEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const check = () => {
      setNarrowContainer(el.clientWidth > 0 && el.clientWidth < 800);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const loadWire = useCallback(async (force = false) => {
    setWire((current) => ({ ...current, loading: true, error: null }));
    try {
      const response = await fetch(force ? "/api/news?refresh=1" : "/api/news");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as {
        updatedAt: string;
        activeFeeds: number;
        totalFeeds: number;
        items: NewsItem[];
        markets?: MarketQuote[];
        liveStatus?: Record<string, boolean>;
      };
      setWire({
        items: data.items ?? [],
        markets: data.markets ?? [],
        liveStatus: data.liveStatus ?? {},
        updatedAt: data.updatedAt ?? null,
        activeFeeds: data.activeFeeds ?? 0,
        totalFeeds: data.totalFeeds ?? 6,
        loading: false,
        error: data.items?.length ? null : "No headlines available.",
      });
    } catch {
      setWire((current) => ({
        ...current,
        loading: false,
        error: "Could not load headlines.",
      }));
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    const frame = window.requestAnimationFrame(() => {
      void loadWire(false);
    });
    const refreshInterval = window.setInterval(
      () => {
        if (!document.hidden) void loadWire(false);
      },
      3 * 60 * 1000,
    );
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(refreshInterval);
    };
  }, [loadWire, visible]);

  const effectiveDock: WireDock = narrowContainer ? "bottom" : wireDock;

  const startSplitDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const container = workspaceRef.current;
      if (!container) return;
      event.preventDefault();
      const pointerId = event.pointerId;
      event.currentTarget.setPointerCapture?.(pointerId);
      setDraggingSplit(true);

      const onMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        const rect = container.getBoundingClientRect();
        if (effectiveDock === "side") {
          const minVideoPx = 300;
          const minWirePx = 210;
          const total = Math.max(rect.width, minVideoPx + minWirePx);
          const rawVideoPx = wireOnLeft ? rect.right - moveEvent.clientX : moveEvent.clientX - rect.left;
          const clampedVideoPx = Math.max(minVideoPx, Math.min(rawVideoPx, total - minWirePx));
          setSplitPercent(Math.round((clampedVideoPx / total) * 1000) / 10);
        } else {
          const rawWireHeight = rect.bottom - moveEvent.clientY;
          const maxWireHeight = Math.max(140, rect.height - 220);
          setBottomWireHeight(Math.round(Math.max(120, Math.min(rawWireHeight, maxWireHeight))));
        }
      };

      const onUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        setDraggingSplit(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [effectiveDock, wireOnLeft],
  );

  const activeAccent = customStream ? "#f59e0b" : selectedChannel.color;
  const activeEmbedUrl = customStream
    ? (parseStreamInput(customStream.id, muted)?.embedUrl ?? customStream.embedUrl)
    : channelEmbedUrl(selectedChannel.youtubeChannelId, muted);
  const activeSlotNumber = useMemo(() => {
    const idx = orderedChannels.findIndex((c) => c.id === selectedChannel.id);
    return String(idx >= 0 ? idx + 1 : 1).padStart(2, "0");
  }, [orderedChannels, selectedChannel.id]);
  const activeLabel = customStream
    ? `CUSTOM · ${customStream.label}`
    : `${activeSlotNumber} · ${selectedChannel.name.toUpperCase()}`;

  const filteredItems = useMemo(() => {
    if (category === "all") return wire.items;
    return wire.items.filter((item) => item.category === category);
  }, [wire.items, category]);

  const tickerItems = useMemo(() => wire.items.slice(0, 14), [wire.items]);

  const utcClock = useMemo(() => {
    if (!nowMs) return "--:--:-- UTC";
    const d = new Date(nowMs);
    return d.toISOString().slice(11, 19) + " UTC";
  }, [nowMs]);

  const localClock = useMemo(() => {
    if (!nowMs) return "--:--:--";
    return new Date(nowMs).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }, [nowMs]);

  const handleTuneCustom = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseStreamInput(tunerInput, muted);
    if (!parsed) {
      setTunerError("Enter a valid YouTube URL or channel ID.");
      return;
    }
    setTunerError("");
    setCustomStream(parsed);
    setWatch(true);
  };

  const workspaceStyle = useMemo(() => {
    if (wireMinimized) {
      return { gridTemplateColumns: "minmax(0, 1fr)" } as React.CSSProperties;
    }
    if (effectiveDock === "bottom") {
      const feedHeight =
        narrowContainer && bottomWireHeight === null
          ? "minmax(150px, 1.12fr)"
          : `clamp(120px, ${bottomWireHeight ?? 210}px, 100% - 230px)`;
      return {
        gridTemplateRows: `minmax(222px, 1fr) 8px ${feedHeight}`,
        gridTemplateColumns: "minmax(0, 1fr)",
      } as React.CSSProperties;
    }
    const videoTrack = `minmax(300px, ${splitPercent}fr)`;
    const wireTrack = `minmax(180px, ${Math.max(15, 100 - splitPercent)}fr)`;
    return {
      gridTemplateColumns: wireOnLeft
        ? `${wireTrack} 8px ${videoTrack}`
        : `${videoTrack} 8px ${wireTrack}`,
    } as React.CSSProperties;
  }, [wireMinimized, effectiveDock, bottomWireHeight, splitPercent, wireOnLeft, narrowContainer]);

  const showScheduleBanner =
    !customStream && Boolean(selectedChannel.schedule) && wire.liveStatus[selectedChannel.id] === false;

  const monitorSection = (
    <section
      className="news-monitor-col"
      aria-label="Live video"
      style={{ order: !wireMinimized && effectiveDock === "side" && wireOnLeft ? 3 : 1 }}
    >
      <div className="news-monitor">
        {watch && visible ? (
          <>
            <div className="news-monitor-hud">
              <span className="news-hud-tag">{activeLabel}</span>
            </div>
            {showScheduleBanner && (
              <div className="news-schedule-banner" role="status">
                <span className="news-schedule-text">
                  <span className="news-offline-pill">OFFLINE</span>
                  <span>Typical stream: {selectedChannel.schedule}</span>
                </span>
                <a
                  className="news-schedule-link"
                  href={`https://www.youtube.com/channel/${selectedChannel.youtubeChannelId}/streams`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  PAST STREAMS ↗
                </a>
              </div>
            )}
            <div className="news-frame-stage">
              <div className="news-frame-wrap">
                <iframe
                  key={activeEmbedUrl}
                  className={draggingSplit ? "news-iframe dragging" : "news-iframe"}
                  src={activeEmbedUrl}
                  title={`Live news: ${customStream ? customStream.label : selectedChannel.name}`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
            </div>
          </>
        ) : (
          <button
            className="broadcast-cover"
            onClick={() => setWatch(true)}
            aria-label={"Watch " + (customStream?.label ?? selectedChannel.name)}
          >
            <span>Live TV</span>
            <i />
            <strong>{customStream?.label ?? selectedChannel.name}</strong>
          </button>
        )}
      </div>

      <div className="news-channel-rack" role="radiogroup" aria-label="Channels (drag to reorder)">
        {orderedChannels.map((channel, index) => {
          const active = !customStream && selectedChannel.id === channel.id;
          const isDragging = draggedChannelId === channel.id;
          const isDragOver = dragOverChannelId === channel.id && draggedChannelId !== channel.id;
          const slotNum = String(index + 1).padStart(2, "0");
          const classes = [
            "news-channel-btn",
            active ? "active" : "",
            isDragging ? "dragging" : "",
            isDragOver ? "drag-over" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <button
              key={channel.id}
              type="button"
              role="radio"
              aria-checked={active}
              draggable
              title={channel.name + " · Click to tune · Drag to reorder"}
              className={classes}
              style={{ "--ch-color": channel.color } as React.CSSProperties}
              onClick={() => {
                setCustomStream(null);
                setTunerError("");
                setSelectedChannel(channel);
                setWatch(true);
              }}
              onDragStart={(event) => {
                setDraggedChannelId(channel.id);
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", channel.id);
              }}
              onDragOver={(event) => {
                if (!draggedChannelId || draggedChannelId === channel.id) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (dragOverChannelId !== channel.id) {
                  setDragOverChannelId(channel.id);
                }
              }}
              onDragLeave={() => {
                if (dragOverChannelId === channel.id) {
                  setDragOverChannelId(null);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                const sourceId = draggedChannelId || event.dataTransfer.getData("text/plain");
                if (sourceId) moveChannel(sourceId, channel.id);
                setDraggedChannelId(null);
                setDragOverChannelId(null);
              }}
              onDragEnd={() => {
                setDraggedChannelId(null);
                setDragOverChannelId(null);
              }}
            >
              <span className="news-ch-num">{slotNum}</span>
              <strong>{channel.callsign}</strong>
              <small>{channel.name}</small>
            </button>
          );
        })}
      </div>

      <form className="news-tuner" onSubmit={handleTuneCustom}>
        <label htmlFor="news-tuner-input">Custom feed</label>
        <input
          id="news-tuner-input"
          type="text"
          value={tunerInput}
          onChange={(event) => {
            setTunerInput(event.target.value);
            if (tunerError) setTunerError("");
          }}
          placeholder="YouTube URL or channel ID"
          spellCheck={false}
          autoComplete="off"
        />
        <button type="submit">Load</button>
        {customStream && (
          <button
            type="button"
            className="news-tuner-clear"
            onClick={() => {
              setCustomStream(null);
              setTunerInput("");
            }}
          >
            CLEAR
          </button>
        )}
      </form>
      {tunerError && (
        <p className="news-tuner-error" role="alert">
          {tunerError}
        </p>
      )}
    </section>
  );

  const wireAside = !wireMinimized && (
    <aside
      className="news-wire-col"
      aria-label="Headlines"
      style={{ order: effectiveDock === "side" && wireOnLeft ? 1 : 3 }}
    >
      <div className="news-wire-header">
        <div className="news-wire-title">
          <strong>Headlines</strong>
          <div className="news-wire-actions">
            <span>
              {wire.activeFeeds}/{wire.totalFeeds}
            </span>
            {!narrowContainer && (
              <>
                {effectiveDock === "side" && (
                  <button
                    type="button"
                    className="news-mini-btn"
                    title="Swap video and headlines sides"
                    onClick={() => setWireOnLeft((v) => !v)}
                  >
                    ⇄
                  </button>
                )}
                <button
                  type="button"
                  className="news-mini-btn"
                  title={
                    wireDock === "side" ? "Move headlines below video" : "Move headlines beside video"
                  }
                  onClick={() => setWireDock((d) => (d === "side" ? "bottom" : "side"))}
                >
                  {wireDock === "side" ? "⬓" : "◫"}
                </button>
              </>
            )}
            <button
              type="button"
              className="news-mini-btn"
              aria-label="Minimize headlines"
              title="Minimize headlines"
              onClick={() => setWireMinimized(true)}
            >
              _
            </button>
          </div>
        </div>
        <div className="news-wire-tabs" role="tablist" aria-label="Filter headlines">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={category === tab.id}
              className={category === tab.id ? "news-tab active" : "news-tab"}
              onClick={() => setCategory(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="news-wire-list">
        {wire.items.length === 0 ? (
          <div className="news-sources">
            <p>{wire.loading ? "Connecting to feeds…" : "Headlines unavailable · Browse sources"}</p>
            {(
              [
                ["BBC World", "world", "https://www.bbc.com/news/world"],
                ["Al Jazeera", "world", "https://www.aljazeera.com/"],
                ["NPR News", "us", "https://www.npr.org/sections/news/"],
                ["BBC Business", "markets", "https://www.bbc.com/business"],
                ["The Verge", "tech", "https://www.theverge.com/"],
                ["BBC Science", "science", "https://www.bbc.com/innovation/science"],
              ] as const
            )
              .filter(([, cat]) => category === "all" || category === cat)
              .map(([name, cat, url]) => (
                <a key={name} href={url} target="_blank" rel="noopener noreferrer">
                  {name}
                  <span>{cat}　↗</span>
                </a>
              ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="news-wire-status">No headlines in this category.</div>
        ) : (
          filteredItems.map((item) => {
            const region = item.region ?? detectHeadlineRegion(item.title, item.source, item.category);
            const regionMeta = REGION_META[region];
            return (
              <a
                key={item.id}
                className="news-wire-item"
                href={item.link}
                target="_blank"
                rel="noopener noreferrer"
                style={{ "--item-color": regionMeta.color } as React.CSSProperties}
              >
                <div className="news-wire-meta">
                  <span className="news-wire-source">
                    {item.source} · {regionMeta.label}
                  </span>
                  <span className="news-wire-age">{formatRelativeTime(item.publishedAt, nowMs)}</span>
                </div>
                <p>{item.title}</p>
              </a>
            );
          })
        )}
      </div>
    </aside>
  );

  return (
    <div className="news-deck" style={{ "--deck-accent": activeAccent } as React.CSSProperties}>
      <header className="news-topbar">
        {watch && (
          <button className="news-btn" onClick={() => setWatch(false)}>
            Stop
          </button>
        )}
        <div className="news-on-air">
          <span className="news-callsign">{customStream ? "CUSTOM" : selectedChannel.callsign}</span>
          <span className="news-region">{customStream ? "CUSTOM FEED" : selectedChannel.region}</span>
        </div>

        {wire.markets.length > 0 && (
          <div className="news-markets" aria-label="Market indices">
            {wire.markets.map((quote) => {
              const up = quote.change >= 0;
              return (
                <a
                  key={quote.symbol}
                  href={yahooFinanceUrl(quote.symbol)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={up ? "news-quote up" : "news-quote down"}
                >
                  <strong>{quote.label}</strong>
                  <span>{quote.price.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  <small>
                    {up ? "▲" : "▼"} {Math.abs(quote.changePercent).toFixed(2)}%
                  </small>
                </a>
              );
            })}
          </div>
        )}
        <div className="news-telemetry">
          <div className="news-vu" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <span className="news-clock">{utcClock}</span>
          <span className="news-clock news-clock-local">{localClock}</span>
        </div>

        <div className="news-top-actions">
          <button
            type="button"
            className="news-btn"
            onClick={() => setMuted((m) => !m)}
            aria-pressed={!muted}
          >
            {muted ? "Unmute" : "Mute"}
          </button>
          <button
            type="button"
            className="news-btn"
            onClick={() => setWireMinimized((v) => !v)}
            aria-pressed={!wireMinimized}
          >
            {wireMinimized ? "Show feed" : "Hide feed"}
          </button>
          <button
            type="button"
            className="news-btn"
            onClick={() => void loadWire(true)}
            disabled={wire.loading}
          >
            {wire.loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </header>

      <div
        ref={workspaceRef}
        className={effectiveDock === "bottom" ? "news-workspace stacked" : "news-workspace"}
        style={workspaceStyle}
      >
        {monitorSection}
        {!wireMinimized && (
          <div
            role="separator"
            aria-orientation={effectiveDock === "side" ? "vertical" : "horizontal"}
            aria-label="Resize video and headlines panes"
            className={effectiveDock === "side" ? "news-splitter vertical" : "news-splitter horizontal"}
            style={{ order: 2 }}
            onPointerDown={startSplitDrag}
          />
        )}
        {wireAside}
      </div>

      {tickerItems.length > 0 && (
        <footer className="news-ticker" aria-label="News ticker">
          <span className="news-ticker-badge" aria-hidden="true">
            ▶
          </span>
          <div className="news-ticker-track">
            <div className="news-ticker-rail">
              {[...tickerItems, ...tickerItems].map((item, idx) => {
                const region =
                  item.region ?? detectHeadlineRegion(item.title, item.source, item.category);
                const regionMeta = REGION_META[region];
                return (
                  <a
                    key={`${item.id}-${idx}`}
                    href={item.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="news-ticker-entry"
                  >
                    <strong style={{ color: regionMeta.color }}>[{item.source}]</strong> {item.title}
                    <span className="news-ticker-sep" aria-hidden="true">
                      ◆
                    </span>
                  </a>
                );
              })}
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
