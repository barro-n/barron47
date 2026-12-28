"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./lincoln-cam-map.css";

type TrafficCamera = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  liveHdUrl: string | null;
  liveSdUrl: string | null;
  photoUrl: string | null;
};

// Downtown Lincoln, NE
const DEFAULT_CENTER = { lat: 40.8136, lng: -96.7026 };
const DEFAULT_ZOOM = 14;
const MIN_ZOOM = 11;
const MAX_ZOOM = 16;
const TILE_SIZE = 256;

function latLngToWorld(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clamped = Math.max(-0.9999, Math.min(0.9999, sinLat));
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

export default function LincolnCamMap() {
  const [center, setCenter] = useState(DEFAULT_CENTER);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [cameras, setCameras] = useState<TrafficCamera[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [winPos, setWinPos] = useState<{ x: number; y: number } | null>(null);

  const mapRef = useRef<HTMLDivElement | null>(null);
  const wheelAccumRef = useRef<number>(0);
  const wheelResetRef = useRef<number | null>(null);
  const winDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originWorldX: number;
    originWorldY: number;
    zoom: number;
    moved: boolean;
  } | null>(null);

  // Measure viewport
  useEffect(() => {
    const update = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    const frame = window.requestAnimationFrame(update);
    window.addEventListener("resize", update);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
    };
  }, []);

  // Load City of Lincoln NE public traffic cameras
  useEffect(() => {
    let active = true;
    void fetch("/api/lincoln-cams", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        if (!active || !raw) return;
        const data = raw as { cameras?: TrafficCamera[] };
        if (Array.isArray(data.cameras)) setCameras(data.cameras);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const centerWorld = useMemo(
    () => latLngToWorld(center.lat, center.lng, zoom),
    [center.lat, center.lng, zoom],
  );

  // Visible map tiles
  const tiles = useMemo(() => {
    const maxTile = Math.pow(2, zoom);
    const halfW = viewport.width / 2;
    const halfH = viewport.height / 2;
    const left = centerWorld.x - halfW;
    const top = centerWorld.y - halfH;
    const startX = Math.floor(left / TILE_SIZE) - 1;
    const endX = Math.floor((left + viewport.width) / TILE_SIZE) + 1;
    const startY = Math.max(0, Math.floor(top / TILE_SIZE) - 1);
    const endY = Math.min(maxTile - 1, Math.floor((top + viewport.height) / TILE_SIZE) + 1);

    const out: Array<{ key: string; url: string; left: number; top: number }> = [];
    for (let tx = startX; tx <= endX; tx++) {
      const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
      for (let ty = startY; ty <= endY; ty++) {
        out.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${zoom}/${ty}/${wrappedX}`,
          left: Math.round(tx * TILE_SIZE - left),
          top: Math.round(ty * TILE_SIZE - top),
        });
      }
    }
    return out;
  }, [centerWorld, zoom, viewport]);

  // Projected camera markers
  const markers = useMemo(() => {
    const halfW = viewport.width / 2;
    const halfH = viewport.height / 2;
    return cameras
      .map((cam) => {
        const w = latLngToWorld(cam.lat, cam.lng, zoom);
        const x = w.x - centerWorld.x + halfW;
        const y = w.y - centerWorld.y + halfH;
        return { cam, x, y };
      })
      .filter(
        (m) => m.x >= -24 && m.x <= viewport.width + 24 && m.y >= -24 && m.y <= viewport.height + 24,
      );
  }, [cameras, zoom, centerWorld, viewport]);

  const selectedCamera = useMemo(
    () => (selectedId ? (cameras.find((c) => c.id === selectedId) ?? null) : null),
    [cameras, selectedId],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest("button, a")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        originWorldX: centerWorld.x,
        originWorldY: centerWorld.y,
        zoom,
        moved: false,
      };
      setDragging(true);
    },
    [centerWorld, zoom],
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;
    const next = worldToLatLng(d.originWorldX - dx, d.originWorldY - dy, d.zoom);
    // Keep map loosely bounded around Lincoln / Lancaster County
    setCenter({
      lat: Math.max(40.55, Math.min(41.05, next.lat)),
      lng: Math.max(-97.1, Math.min(-96.3, next.lng)),
    });
  }, []);

  const handlePointerUp = useCallback(() => {
    const d = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (d && !d.moved) {
      setSelectedId(null);
    }
  }, []);

  // Native non-passive wheel listener so trackpad pinch-to-zoom (ctrlKey+wheel)
  // zooms the map instead of zooming the entire browser page.
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY === 0) return;
      const step = e.ctrlKey ? e.deltaY * 1.4 : e.deltaY;
      wheelAccumRef.current += step;
      if (wheelResetRef.current !== null) window.clearTimeout(wheelResetRef.current);
      wheelResetRef.current = window.setTimeout(() => {
        wheelAccumRef.current = 0;
        wheelResetRef.current = null;
      }, 140);

      const threshold = 45;
      if (Math.abs(wheelAccumRef.current) >= threshold) {
        const dir = wheelAccumRef.current < 0 ? 1 : -1;
        wheelAccumRef.current = 0;
        setZoom((z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z + dir)));
      }
    };
    el.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onNativeWheel);
      if (wheelResetRef.current !== null) window.clearTimeout(wheelResetRef.current);
    };
  }, []);

  return (
    <>
      <div
        ref={mapRef}
        className={`lcam-map${dragging ? " is-dragging" : ""}`}
        aria-label="Interactive Lincoln, Nebraska traffic camera map"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {tiles.map((t) => (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            key={t.key}
            src={t.url}
            alt=""
            className="lcam-tile"
            style={{ left: `${t.left}px`, top: `${t.top}px` }}
            draggable={false}
          />
        ))}
        <div className="lcam-grid-overlay" aria-hidden="true" />
        <div className="lcam-vignette" aria-hidden="true" />

        {markers.map(({ cam, x, y }) => {
          const isSelected = selectedId === cam.id;
          const isHovered = hoveredId === cam.id;
          return (
            <button
              key={cam.id}
              type="button"
              className={`lcam-marker${isSelected ? " is-selected" : ""}`}
              style={{ left: `${Math.round(x)}px`, top: `${Math.round(y)}px` }}
              aria-label={`Traffic camera: ${cam.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedId(cam.id);
              }}
              onMouseEnter={() => setHoveredId(cam.id)}
              onMouseLeave={() => setHoveredId((prev) => (prev === cam.id ? null : prev))}
            >
              {isHovered && !isSelected ? (
                <span className="lcam-marker-tip">{cam.name}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="lcam-controls" aria-label="Map zoom controls">
        <button
          type="button"
          className="lcam-ctrl-btn"
          title="Zoom in"
          aria-label="Zoom in"
          onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))}
        >
          +
        </button>
        <button
          type="button"
          className="lcam-ctrl-btn"
          title="Zoom out"
          aria-label="Zoom out"
          onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))}
        >
          −
        </button>
        <button
          type="button"
          className="lcam-ctrl-btn is-reset"
          title="Center on Lincoln, NE"
          aria-label="Center on Lincoln, NE"
          onClick={() => {
            setCenter(DEFAULT_CENTER);
            setZoom(DEFAULT_ZOOM);
          }}
        >
          NE
        </button>
      </div>

      {selectedCamera ? (
        <div
          className="lcam-window"
          role="dialog"
          aria-label={`Traffic camera: ${selectedCamera.name}`}
          style={winPos ? { left: `${winPos.x}px`, top: `${winPos.y}px`, bottom: "auto" } : undefined}
        >
          <div
            className="lcam-window-bar"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest("button")) return;
              const rect = e.currentTarget.parentElement?.getBoundingClientRect();
              if (!rect) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              winDragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                origX: rect.left,
                origY: rect.top,
              };
            }}
            onPointerMove={(e) => {
              const d = winDragRef.current;
              if (!d) return;
              const x = Math.max(8, Math.min(window.innerWidth - 200, d.origX + (e.clientX - d.startX)));
              const y = Math.max(48, Math.min(window.innerHeight - 100, d.origY + (e.clientY - d.startY)));
              setWinPos({ x, y });
            }}
            onPointerUp={() => {
              winDragRef.current = null;
            }}
            onPointerCancel={() => {
              winDragRef.current = null;
            }}
          >
            <span className="lcam-window-title">
              LINCOLN CAM · {selectedCamera.id}
            </span>
            <button
              type="button"
              className="lcam-card-close"
              aria-label="Close camera window"
              onClick={() => setSelectedId(null)}
            >
              ×
            </button>
          </div>
          <div className="lcam-window-body">
            <h3 className="lcam-card-title">{selectedCamera.name}</h3>
            <div className="lcam-card-meta">
              {selectedCamera.lat.toFixed(5)}, {selectedCamera.lng.toFixed(5)}
            </div>
            <div className="lcam-window-preview">
              <div className="lcam-window-preview-content">
                <div className="lcam-window-cam-id">{selectedCamera.id}</div>
                {selectedCamera.photoUrl ? (
                  <a
                    href={selectedCamera.photoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lcam-link-btn primary"
                    onClick={(e) => {
                      if (!selectedCamera.photoUrl) return;
                      const w = 720;
                      const h = 520;
                      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
                      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
                      const popup = window.open(
                        selectedCamera.photoUrl,
                        `lincoln_cam_${selectedCamera.id}`,
                        `popup=yes,width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`,
                      );
                      if (popup) {
                        e.preventDefault();
                        popup.focus();
                      }
                    }}
                  >
                    Open Live Snapshot ↗
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

    </>
  );
}
