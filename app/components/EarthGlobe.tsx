"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./earth-globe.css";

const DEFAULT_CENTER: [number, number] = [-96.7026, 40.8136]; // Lincoln, NE

type LincolnNewsItem = {
  id: string;
  title: string;
  summary: string;
  link: string;
  pubDate: string | null;
  source: string;
};
const DEFAULT_ZOOM = 2.2;
const MAX_VISIBLE_DESKTOP = 3;
const MAX_VISIBLE_MOBILE = 1;
const MANUAL_PIN_MS = 9000;
const AUTO_SWITCH_HYSTERESIS = 0.03;
const FADE_START_DOT = 0.36;
const FADE_FULL_DOT = 0.68;

interface GlobeNewsStory {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: string;
  country: string;
  coords: [number, number]; // [lng, lat]
  pubDate: string;
}

interface LeaderLineRefs {
  group: SVGGElement | null;
  glow: SVGPolylineElement | null;
  line: SVGPolylineElement | null;
  dotStart: SVGCircleElement | null;
  dotEnd: SVGCircleElement | null;
}

interface CardPlacement {
  id: string;
  alpha: number;
  ptX: number;
  ptY: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function formatRelativeTime(iso: string): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.round(diffHr / 24);
  return `${diffDays}d ago`;
}

function hemisphereDot(center: maplibregl.LngLat, coords: [number, number]): number {
  const deg = Math.PI / 180;
  const lat1 = center.lat * deg;
  const lng1 = center.lng * deg;
  const lat2 = coords[1] * deg;
  const lng2 = coords[0] * deg;
  return (
    Math.sin(lat1) * Math.sin(lat2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.cos(lng2 - lng1)
  );
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothOpacity(dot: number): number {
  if (dot <= FADE_START_DOT) return 0;
  if (dot >= FADE_FULL_DOT) return 1;
  const t = (dot - FADE_START_DOT) / (FADE_FULL_DOT - FADE_START_DOT);
  return t * t * (3 - 2 * t);
}

const PORTAL_OBSTACLES = ".portal-header, .portal-rail, .earth-globe-controls, .portal-hc-toast, .win-chat, .portal-footer";

function storySeed(id: string): number {
  let seed = 0;
  for (let i = 0; i < id.length; i++) seed = (Math.imul(seed, 31) + id.charCodeAt(i)) >>> 0;
  return seed;
}

function positionCards(
  cards: CardPlacement[],
  width: number,
  height: number,
  obstacles: DOMRect[],
  mobile: boolean,
): CardPlacement[] {
  const placed: CardPlacement[] = [];
  const padding = mobile ? 12 : 18;
  const gap = mobile ? 8 : 14;
  const bounds = { left: padding, top: padding, right: width - padding, bottom: height - padding };
  // Assign one story to each side first, then give the third a position over the globe.
  // Matching the outward cards to their side of the viewport reduces crossed leader lines.
  const ordered = [...cards].sort((a, b) => a.ptX - b.ptX);
  if (ordered.length === 3) [ordered[1], ordered[2]] = [ordered[2], ordered[1]];
  const lanes = [0.14, 0.86, 0.5];

  for (const [index, card] of ordered.entries()) {
    const seed = storySeed(card.id);
    const jitterX = ((seed & 255) / 255 - 0.5) * 0.09;
    const jitterY = (((seed >>> 8) & 255) / 255 - 0.5) * 0.26;
    const lane = ordered.length === 1 ? lanes[seed % lanes.length] : lanes[index];
    const x = mobile ? card.ptX - card.w * 0.5 : width * (lane + jitterX) - card.w * 0.5;
    const y = mobile ? card.ptY + 22 : height * ((index === 1 ? 0.48 : 0.63) + jitterY) - card.h * 0.5;
    const maxX = bounds.right - card.w;
    const maxY = bounds.bottom - card.h;
    if (maxX < bounds.left || maxY < bounds.top) continue;

    const blocked = [
      ...obstacles,
      ...placed.map((p) => ({ left: p.x, top: p.y, right: p.x + p.w, bottom: p.y + p.h })),
    ];
    const xs = [x, bounds.left, maxX];
    const ys = [y, bounds.top, maxY];
    for (const rect of blocked) {
      xs.push(rect.left - gap - card.w, rect.right + gap);
      ys.push(rect.top - gap - card.h, rect.bottom + gap);
    }

    let nearest: { x: number; y: number } | null = null;
    let bestScore = Infinity;
    for (const rawX of xs) {
      const candidateX = clamp(rawX, bounds.left, maxX);
      for (const rawY of ys) {
        const candidateY = clamp(rawY, bounds.top, maxY);
        const score = Math.abs(candidateX - x) * 2 + Math.abs(candidateY - y);
        if (score >= bestScore || blocked.some((rect) =>
          candidateX < rect.right + gap && candidateX + card.w > rect.left - gap &&
          candidateY < rect.bottom + gap && candidateY + card.h > rect.top - gap
        )) continue;
        nearest = { x: candidateX, y: candidateY };
        bestScore = score;
      }
    }
    if (nearest) placed.push({ ...card, ...nearest });
  }
  return placed;
}

const NEWS_SOURCE_ID = "news-points";
const NEWS_GLOW_LAYER_ID = "news-points-glow";
const NEWS_CORE_LAYER_ID = "news-points-core";
const NEWS_HIT_LAYER_ID = "news-points-hit";

function buildNewsGeoJson(
  stories: GlobeNewsStory[],
  activeIds: Set<string>,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: stories.map((story) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: story.coords,
      },
      properties: {
        id: story.id,
        country: story.country,
        active: activeIds.has(story.id),
      },
    })),
  };
}

// Feature flags: keep news tech intact so it can be re-enabled easily later.
const GLOBE_NEWS_ENABLED = false;
const GLOBE_LABELS_ENABLED = false;

export default function EarthGlobe() {
  const starsRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pauseSpinRef = useRef<() => void>(() => {});
  const manualPinIdRef = useRef<string | null>(null);
  const manualPinUntilRef = useRef<number>(0);

  const overlaySvgRef = useRef<SVGSVGElement | null>(null);
  const leaderRefsMap = useRef<Map<string, LeaderLineRefs>>(new Map());
  const cardRefsMap = useRef<Map<string, HTMLElement>>(new Map());

  const [stories, setStories] = useState<GlobeNewsStory[]>([]);
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [newsEnabled, setNewsEnabled] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const effectiveNewsEnabled = GLOBE_NEWS_ENABLED && newsEnabled && !isMobileViewport;
  const [mapReady, setMapReady] = useState(false);
  const [lincolnStories, setLincolnStories] = useState<LincolnNewsItem[]>([]);
  const [nearLincoln, setNearLincoln] = useState(false);
  const lincolnFetchedRef = useRef(false);
  const nearLincolnRef = useRef(false);

  const storiesRef = useRef<GlobeNewsStory[]>([]);
  const visibleIdsRef = useRef<string[]>([]);
  const newsEnabledRef = useRef(true);

  useEffect(() => {
    const syncViewport = () => {
      const isPortraitMobile = window.innerWidth <= 780;
      const isLandscapeMobile = window.innerHeight <= 540 && window.matchMedia("(pointer: coarse)").matches;
      setIsMobileViewport(isPortraitMobile || isLandscapeMobile);
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  useEffect(() => {
    storiesRef.current = stories;
  }, [stories]);

  useEffect(() => {
    visibleIdsRef.current = visibleIds;
  }, [visibleIds]);

  useEffect(() => {
    newsEnabledRef.current = effectiveNewsEnabled;
  }, [effectiveNewsEnabled]);

  const setLeaderRef = useCallback(
    (id: string, key: keyof LeaderLineRefs, el: SVGElement | null) => {
      const map = leaderRefsMap.current;
      let entry = map.get(id);
      if (!entry) {
        entry = { group: null, glow: null, line: null, dotStart: null, dotEnd: null };
        map.set(id, entry);
      }
      if (key === "group") entry.group = el as SVGGElement | null;
      else if (key === "glow") entry.glow = el as SVGPolylineElement | null;
      else if (key === "line") entry.line = el as SVGPolylineElement | null;
      else if (key === "dotStart") entry.dotStart = el as SVGCircleElement | null;
      else if (key === "dotEnd") entry.dotEnd = el as SVGCircleElement | null;
    },
    [],
  );

  const setCardRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) cardRefsMap.current.set(id, el);
    else cardRefsMap.current.delete(id);
  }, []);

  const updateOverlay = useCallback(() => {
    const map = mapRef.current;
    const svg = overlaySvgRef.current;
    const allStories = storiesRef.current;

    if (!svg) return;

    if (!map || !newsEnabledRef.current || allStories.length === 0) {
      svg.style.opacity = "0";
      for (const el of cardRefsMap.current.values()) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
      }
      for (const lr of leaderRefsMap.current.values()) {
        if (lr.group) lr.group.style.opacity = "0";
      }
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.style.opacity = "1";

    const isMobile = w <= 780;
    const maxCards = isMobile ? MAX_VISIBLE_MOBILE : MAX_VISIBLE_DESKTOP;
    const center = map.getCenter();
    const prevIds = new Set(visibleIdsRef.current);
    const pinnedId = Date.now() < manualPinUntilRef.current ? manualPinIdRef.current : null;

    // Score stories by front-hemisphere proximity (with slight hysteresis so borders never flicker)
    const scored = allStories
      .map((story) => {
        const rawDot = hemisphereDot(center, story.coords);
        const bonus =
          story.id === pinnedId ? 1.5 : prevIds.has(story.id) ? AUTO_SWITCH_HYSTERESIS : 0;
        return { story, rawDot, score: rawDot + bonus };
      })
      .filter((item) => item.rawDot > FADE_START_DOT || item.story.id === pinnedId)
      .sort((a, b) => b.score - a.score);

    const nextIds = scored.slice(0, maxCards).map((item) => item.story.id);
    const nextIdSet = new Set(nextIds);

    // Sync React state and GeoJSON active highlights only when the displayed ID set actually changes
    const prevList = visibleIdsRef.current;
    const changed =
      nextIds.length !== prevList.length || nextIds.some((id, idx) => prevList[idx] !== id);
    if (changed) {
      visibleIdsRef.current = nextIds;
      setVisibleIds(nextIds);
      const src = map.getSource(NEWS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (src) {
        src.setData(buildNewsGeoJson(allStories, nextIdSet));
      }
    }

    const root = svg.closest(".portal-root");
    const obstacles = Array.from(root?.querySelectorAll(PORTAL_OBSTACLES) ?? [], (el) => el.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0 && rect.bottom > 0 &&
        rect.top < h && rect.right > 0 && rect.left < w);
    const cards: CardPlacement[] = [];
    for (const item of scored.slice(0, maxCards)) {
      const card = cardRefsMap.current.get(item.story.id);
      if (!card) continue;

      const alpha = item.story.id === pinnedId ? Math.max(0.18, smoothOpacity(item.rawDot)) : smoothOpacity(item.rawDot);
      if (alpha <= 0.01) continue;

      const pt = map.project(item.story.coords);
      if (pt.x < -30 || pt.x > w + 30 || pt.y < -30 || pt.y > h + 30) continue;

      cards.push({
        id: item.story.id,
        alpha,
        ptX: pt.x,
        ptY: pt.y,
        x: 0,
        y: 0,
        w: card.offsetWidth,
        h: card.offsetHeight,
      });
    }

    const placements = positionCards(cards, w, h, obstacles, isMobile);

    // Hide any card/leader not in this frame's placements
    const placedSet = new Set(placements.map((p) => p.id));
    for (const [id, card] of cardRefsMap.current.entries()) {
      if (!placedSet.has(id)) {
        card.style.opacity = "0";
        card.style.visibility = "hidden";
        card.style.pointerEvents = "none";
      }
    }
    for (const [id, lr] of leaderRefsMap.current.entries()) {
      if (!placedSet.has(id) && lr.group) {
        lr.group.style.opacity = "0";
      }
    }

    // Apply card transforms and route each leader to the nearest facing edge.
    for (const p of placements) {
      const card = cardRefsMap.current.get(p.id);
      if (card) {
        const scale = 0.94 + 0.06 * p.alpha;
        const yDrift = (1 - p.alpha) * 10;
        card.style.transform = `translate3d(${p.x.toFixed(1)}px, ${(p.y + yDrift).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
        card.style.opacity = p.alpha.toFixed(3);
        card.style.visibility = "visible";
        card.style.pointerEvents = p.alpha > 0.14 ? "auto" : "none";
      }

      const lr = leaderRefsMap.current.get(p.id);
      if (!lr?.group || !lr.glow || !lr.line || !lr.dotStart || !lr.dotEnd) continue;

      const cardRight = p.x + p.w;
      const cardBottom = p.y + p.h;
      if (p.ptX >= p.x && p.ptX <= cardRight && p.ptY >= p.y && p.ptY <= cardBottom) {
        lr.group.style.opacity = "0";
        continue;
      }
      let endX: number;
      let endY: number;
      let elbowX: number;
      let elbowY: number;

      if (p.ptX < p.x) {
        endX = p.x;
        endY = p.y + p.h * 0.5;
        const dx = endX - p.ptX;
        elbowX = p.ptX + Math.min(dx * 0.52, 120);
        elbowY = endY;
      } else if (p.ptX > cardRight) {
        endX = cardRight;
        endY = p.y + p.h * 0.5;
        const dx = p.ptX - endX;
        elbowX = p.ptX - Math.min(dx * 0.52, 120);
        elbowY = endY;
      } else if (p.ptY < p.y) {
        endX = clamp(p.ptX, p.x + 22, cardRight - 22);
        endY = p.y;
        elbowX = endX;
        elbowY = p.ptY + (endY - p.ptY) * 0.45;
      } else {
        endX = clamp(p.ptX, p.x + 22, cardRight - 22);
        endY = cardBottom;
        elbowX = endX;
        elbowY = p.ptY + (endY - p.ptY) * 0.45;
      }

      const lineDist = Math.hypot(endX - p.ptX, endY - p.ptY);
      const pts = `${p.ptX.toFixed(1)},${p.ptY.toFixed(1)} ${elbowX.toFixed(1)},${elbowY.toFixed(1)} ${endX.toFixed(1)},${endY.toFixed(1)}`;
      lr.glow.setAttribute("points", pts);
      lr.line.setAttribute("points", pts);
      lr.dotStart.setAttribute("cx", p.ptX.toFixed(1));
      lr.dotStart.setAttribute("cy", p.ptY.toFixed(1));
      lr.dotEnd.setAttribute("cx", endX.toFixed(1));
      lr.dotEnd.setAttribute("cy", endY.toFixed(1));
      lr.group.style.opacity = lineDist > 6 ? p.alpha.toFixed(3) : "0";
    }
  }, []);

  const focusStory = useCallback((story: GlobeNewsStory) => {
    manualPinIdRef.current = story.id;
    manualPinUntilRef.current = Date.now() + MANUAL_PIN_MS;
    pauseSpinRef.current();
    const map = mapRef.current;
    if (!map) return;
    const targetZoom = Math.max(map.getZoom(), 2.2);
    map.flyTo({
      center: story.coords,
      zoom: Math.min(targetZoom, 4.2),
      duration: 950,
      essential: true,
    });
  }, []);

  // Fetch live global news headlines on load
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/globe-news", { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<{ stories?: GlobeNewsStory[] }>) : null))
      .then((data) => {
        if (!data || !Array.isArray(data.stories) || data.stories.length === 0) return;
        setStories(data.stories);
      })
      .catch(() => {
        // Silent fallback: globe keeps working normally without news overlay
      });
    return () => controller.abort();
  }, []);

  // Subtle realistic distant starfield behind the transparent 3D globe
  useEffect(() => {
    const canvas = starsRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const palette = ["#ffffff", "#dce8ff", "#fff4e0", "#c8dcff", "#ffe6c9"];
    let seed = 472026;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    const stars = Array.from({ length: 520 }, () => ({
      x: rand(),
      y: rand(),
      r: rand() < 0.9 ? 0.55 + rand() * 0.7 : 1.2 + rand() * 0.65,
      alpha: 0.22 + rand() * 0.68,
      color: palette[Math.floor(rand() * palette.length)],
      phase: rand() * Math.PI * 2,
      speed: 0.4 + rand() * 1.1,
    }));

    const draw = (t: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);

      let ox = 0;
      let oy = 0;
      const map = mapRef.current;
      if (map) {
        const c = map.getCenter();
        ox = -c.lng / 180;
        oy = c.lat / 180;
      }

      for (const s of stars) {
        const px = (((s.x + ox) % 1) + 1) % 1;
        const py = (((s.y + oy) % 1) + 1) % 1;
        const twinkle = 0.8 + 0.2 * Math.sin(t * 0.001 * s.speed + s.phase);
        ctx.globalAlpha = s.alpha * twinkle;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(px * w, py * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      draw(0);
      const onResize = () => draw(0);
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }

    let raf = 0;
    const loop = (t: number) => {
      draw(t);
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  // Initialize MapLibre 3D globe
  useEffect(() => {
    const container = wrapRef.current;
    if (!container) return;

    const isMobileInit = window.innerWidth <= 780;
    const map = new maplibregl.Map({
      container,
      style: {
        version: 8,
        projection: { type: "globe" },
        sources: {
          "esri-dark-base": {
            type: "raster",
            tiles: [
              "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
            ],
            tileSize: 256,
            maxzoom: 16,
          },
          ...(GLOBE_LABELS_ENABLED
            ? {
                "esri-dark-labels": {
                  type: "raster" as const,
                  tiles: [
                    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
                  ],
                  tileSize: 256,
                  maxzoom: 16,
                },
              }
            : {}),
        },
        layers: [
          {
            id: "dark-base-layer",
            type: "raster",
            source: "esri-dark-base",
            paint: {
              "raster-saturation": -1,
              "raster-contrast": 0.35,
              "raster-brightness-min": 0.02,
              "raster-brightness-max": 0.95,
            },
          },
          ...(GLOBE_LABELS_ENABLED
            ? [
                {
                  id: "dark-labels-layer",
                  type: "raster" as const,
                  source: "esri-dark-labels",
                  paint: {
                    "raster-saturation": -1,
                    "raster-contrast": 0.25,
                    "raster-opacity": 0.95,
                  },
                },
              ]
            : []),
        ],
      },
      center: isMobileInit ? [-40, 46] : DEFAULT_CENTER,
      zoom: isMobileInit ? 0.9 : DEFAULT_ZOOM,
      minZoom: isMobileInit ? 0.6 : 1.2,
      maxZoom: 16,
      attributionControl: false,
    });

    map.on("style.load", () => {
      map.setProjection({ type: "globe" });
      if (typeof map.setSky === "function") {
        map.setSky({
          "atmosphere-blend": [
            "interpolate",
            ["linear"],
            ["zoom"],
            0,
            0.9,
            5,
            0.5,
            7,
            0,
          ],
          "sky-color": "#000000",
          "horizon-color": "#1c1f26",
          "fog-color": "#08090c",
          "horizon-fog-blend": 0.35,
          "sky-horizon-blend": 0.4,
          "fog-ground-blend": 0.5,
        });
      }
      setMapReady(true);
    });

    const onPointClick = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      const id = e.features?.[0]?.properties?.id;
      if (typeof id !== "string") return;
      const story = storiesRef.current.find((s) => s.id === id);
      if (story) focusStory(story);
    };
    const onPointEnter = () => {
      map.getCanvas().style.cursor = "pointer";
    };
    const onPointLeave = () => {
      map.getCanvas().style.cursor = "";
    };

    map.on("click", NEWS_HIT_LAYER_ID, onPointClick);
    map.on("mouseenter", NEWS_HIT_LAYER_ID, onPointEnter);
    map.on("mouseleave", NEWS_HIT_LAYER_ID, onPointLeave);

    mapRef.current = map;

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let userActive = false;
    let resumeTimer: number | null = null;
    let rafId = 0;
    let lastTs = 0;

    const pauseSpin = () => {
      userActive = true;
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      resumeTimer = window.setTimeout(() => {
        userActive = false;
        resumeTimer = null;
      }, 4200);
    };
    pauseSpinRef.current = pauseSpin;

    const onViewportChange = () => {
      updateOverlay();
      const c = map.getCenter();
      const z = map.getZoom();
      const isNear =
        z >= 7.5 &&
        Math.abs(c.lng - DEFAULT_CENTER[0]) < 1.2 &&
        Math.abs(c.lat - DEFAULT_CENTER[1]) < 0.85;
      if (isNear !== nearLincolnRef.current) {
        nearLincolnRef.current = isNear;
        setNearLincoln(isNear);
        if (isNear && !lincolnFetchedRef.current) {
          lincolnFetchedRef.current = true;
          void fetch("/api/lincoln-news", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((raw) => {
              const data = raw as { stories?: LincolnNewsItem[] } | null;
              if (Array.isArray(data?.stories)) setLincolnStories(data.stories);
            })
            .catch(() => {
              lincolnFetchedRef.current = false;
            });
        }
      }
    };

    map.on("mousedown", pauseSpin);
    map.on("touchstart", pauseSpin);
    map.on("wheel", pauseSpin);
    map.on("dragstart", pauseSpin);
    map.on("render", onViewportChange);
    map.on("move", onViewportChange);
    map.on("resize", onViewportChange);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, { passive: true });

    if (!reducedMotion) {
      const spin = (ts: number) => {
        if (lastTs && !userActive && map.getZoom() < 4.5 && !map.isMoving()) {
          const dt = Math.min(0.1, (ts - lastTs) / 1000);
          const center = map.getCenter();
          map.setCenter([center.lng + dt * 1.8, center.lat]);
        }
        lastTs = ts;
        rafId = window.requestAnimationFrame(spin);
      };
      rafId = window.requestAnimationFrame(spin);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange);
      mapRef.current = null;
      setMapReady(false);
      map.remove();
    };
  }, [updateOverlay, focusStory]);

  // Manage native GPU-locked MapLibre GeoJSON circle layers for news story dots
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const activeSet = new Set(visibleIdsRef.current);
    const data = buildNewsGeoJson(stories, activeSet);

    const existing = map.getSource(NEWS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data);
    } else {
      map.addSource(NEWS_SOURCE_ID, {
        type: "geojson",
        data,
      });

      map.addLayer({
        id: NEWS_GLOW_LAYER_ID,
        type: "circle",
        source: NEWS_SOURCE_ID,
        paint: {
          "circle-color": "#c44560",
          "circle-opacity": ["case", ["boolean", ["get", "active"], false], 0.6, 0.3],
          "circle-radius": ["case", ["boolean", ["get", "active"], false], 12, 7],
          "circle-blur": 0.65,
        },
      });

      map.addLayer({
        id: NEWS_CORE_LAYER_ID,
        type: "circle",
        source: NEWS_SOURCE_ID,
        paint: {
          "circle-color": "#ffffff",
          "circle-stroke-color": ["case", ["boolean", ["get", "active"], false], "#c44560", "#6d1a2c"],
          "circle-stroke-width": ["case", ["boolean", ["get", "active"], false], 2.2, 1.8],
          "circle-radius": ["case", ["boolean", ["get", "active"], false], 4.4, 3.2],
        },
      });

      map.addLayer({
        id: NEWS_HIT_LAYER_ID,
        type: "circle",
        source: NEWS_SOURCE_ID,
        paint: {
          "circle-color": "rgba(0,0,0,0)",
          "circle-radius": 14,
        },
      });
    }

    const visibility = effectiveNewsEnabled && stories.length > 0 ? "visible" : "none";
    for (const layerId of [NEWS_GLOW_LAYER_ID, NEWS_CORE_LAYER_ID, NEWS_HIT_LAYER_ID]) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", visibility);
      }
    }
    const labelVisibility = GLOBE_LABELS_ENABLED ? "visible" : "none";
    if (map.getLayer("dark-labels-layer")) {
      map.setLayoutProperty("dark-labels-layer", "visibility", labelVisibility);
    }
    for (const layer of map.getStyle()?.layers ?? []) {
      if (layer.type === "symbol" && !layer.id.startsWith("earth-news")) {
        map.setLayoutProperty(layer.id, "visibility", labelVisibility);
      }
    }

    const raf = window.requestAnimationFrame(() => updateOverlay());
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [mapReady, effectiveNewsEnabled, isMobileViewport, stories, updateOverlay]);

  // Re-position overlays whenever the visible ID list or toggle updates
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => updateOverlay());
    return () => window.cancelAnimationFrame(raf);
  }, [visibleIds, effectiveNewsEnabled, updateOverlay]);

  const storyMap = new Map(stories.map((s) => [s.id, s]));
  const visibleStories = visibleIds
    .map((id) => storyMap.get(id))
    .filter((s): s is GlobeNewsStory => Boolean(s));

  return (
    <>
      <canvas ref={starsRef} className="earth-stars-canvas" aria-hidden="true" />
      <div
        ref={wrapRef}
        className="earth-globe-wrap"
        aria-label="Interactive 3D Earth globe"
      />

      {effectiveNewsEnabled && nearLincoln && lincolnStories.length > 0 ? (
        <aside className="earth-lincoln-news" aria-label="Local Lincoln, Nebraska news">
          <div className="earth-lincoln-head">
            <span className="earth-news-country">LINCOLN, NE</span>
            <span className="earth-news-source">10/11 News · Local</span>
          </div>
          <ul className="earth-lincoln-list">
            {lincolnStories.slice(0, 5).map((item) => (
              <li key={item.id}>
                <a
                  href={item.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="earth-news-link earth-lincoln-item"
                >
                  {item.title}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      ) : null}

      {/* Short SVG Leader Lines connecting visible country dots to their floating callout cards */}
      <svg
        ref={overlaySvgRef}
        className="earth-news-leader-svg"
        aria-hidden="true"
        style={{ opacity: 0 }}
      >
        {visibleStories.map((story) => (
          <g
            key={story.id}
            ref={(el) => setLeaderRef(story.id, "group", el)}
            style={{ opacity: 0 }}
          >
            <polyline
              ref={(el) => setLeaderRef(story.id, "glow", el)}
              className="earth-news-leader-glow"
              fill="none"
              points=""
            />
            <polyline
              ref={(el) => setLeaderRef(story.id, "line", el)}
              className="earth-news-leader-line"
              fill="none"
              points=""
            />
            <circle
              ref={(el) => setLeaderRef(story.id, "dotStart", el)}
              className="earth-news-leader-dot"
              r="3.5"
              cx="0"
              cy="0"
            />
            <circle
              ref={(el) => setLeaderRef(story.id, "dotEnd", el)}
              className="earth-news-leader-dot is-end"
              r="2.2"
              cx="0"
              cy="0"
            />
          </g>
        ))}
      </svg>

      {/* Up to 3 simultaneously visible story callout cards anchored near their subject countries */}
      {effectiveNewsEnabled &&
        visibleStories.map((story) => {
          const relativeTime = formatRelativeTime(story.pubDate);
          return (
            <article
              key={story.id}
              ref={(el) => setCardRef(story.id, el)}
              className="earth-news-card"
              aria-label={`World news dispatch for ${story.country}`}
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
            >
              <div className="earth-news-card-head">
                <span className="earth-news-country">{story.country}</span>
                <span className="earth-news-meta">
                  {story.source}
                  {relativeTime ? ` · ${relativeTime}` : ""}
                </span>
              </div>

              <h3 className="earth-news-title">{story.title}</h3>
              <p className="earth-news-summary">{story.summary}</p>

              <div className="earth-news-card-foot">
                <a
                  href={story.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="earth-news-link"
                >
                  Read story ↗
                </a>
              </div>
            </article>
          );
        })}

      <div className="earth-globe-controls" aria-label="Globe controls">
        <button
          type="button"
          className="earth-globe-btn"
          title="Zoom in"
          aria-label="Zoom in"
          onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
        >
          +
        </button>
        <button
          type="button"
          className="earth-globe-btn"
          title="Zoom out"
          aria-label="Zoom out"
          onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
        >
          −
        </button>
        <button
          type="button"
          className="earth-globe-btn is-reset"
          title="Zoom to Lincoln, NE"
          aria-label="Zoom to Lincoln, NE"
          onClick={() =>
            mapRef.current?.flyTo({
              center: DEFAULT_CENTER,
              zoom: 13,
              duration: 1600,
            })
          }
        >
          NE
        </button>
        {stories.length > 0 && (
          <button
            type="button"
            className={`earth-globe-chip${newsEnabled ? " is-on" : ""}`}
            aria-pressed={newsEnabled}
            title={newsEnabled ? "Hide global news overlay" : "Show global news overlay"}
            onClick={() => setNewsEnabled((prev) => !prev)}
          >
            NEWS: {newsEnabled ? "ON" : "OFF"}
          </button>
        )}
      </div>
    </>
  );
}
