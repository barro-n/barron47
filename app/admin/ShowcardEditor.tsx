"use client";

import { useEffect, useState } from "react";
import { Showcard } from "@/app/components/Showcard";
import { apps, ids, isDevOnlyApp, type AppId } from "@/app/workspace/apps";
import type { ShowcardSlide } from "@/app/lib/showcard-store";
import { DEFAULT_SHOWCARD_ACCENT, showcardAccentStyle } from "@/app/lib/showcard-theme";

const APP_OPTIONS = [...ids].sort((a, b) => apps[a].name.localeCompare(apps[b].name));

export function ShowcardEditor() {
  const [slides, setSlides] = useState<ShowcardSlide[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/showcard", { cache: "no-store" })
      .then((res) => res.json())
      .then((raw) => {
        const data = raw as { slides?: ShowcardSlide[] };
        if (Array.isArray(data.slides)) setSlides(data.slides);
      })
      .catch(() => setStatus("Failed to load Showcard slides."))
      .finally(() => setLoading(false));
  }, []);

  const updateSlide = (idx: number, patch: Partial<ShowcardSlide>) => {
    setSlides((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const moveSlide = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    setSlides((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = prev.slice();
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const addSlide = () => {
    setSlides((prev) => [
      ...prev,
      {
        id: `slide-${Date.now().toString(36)}`,
        enabled: true,
        badge: "NEW",
        title: "New Showcard",
        body: "Announcement text here.",
        theme: "default",
      },
    ]);
  };

  const removeSlide = (idx: number) => {
    setSlides((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/admin/showcard", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slides }),
      });
      const data = (await res.json().catch(() => ({}))) as { slides?: ShowcardSlide[]; error?: string };
      if (!res.ok) {
        setStatus(data.error || "Failed to save.");
        return;
      }
      if (Array.isArray(data.slides)) setSlides(data.slides);
      setStatus("Saved! Changes are live on the desktop.");
    } catch {
      setStatus("Network error.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div style={{ padding: "16px", fontSize: "13px" }}>Loading Showcard…</div>;
  }

  return (
    <div style={{ display: "grid", gap: "12px", maxWidth: "760px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "16px" }}>Showcard</h2>
          <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#52525b" }}>
            Toggle, reorder, and edit the cards rotating on the home desktop.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button type="button" onClick={addSlide} className="adm-btn">
            + Add Card
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="adm-btn adm-btn-primary"
          >
            {saving ? "Saving…" : "Save Showcard"}
          </button>
        </div>
      </div>

      {status && (
        <div style={{ padding: "8px 10px", background: "#f4f4f6", border: "1px solid #d4d4d8", fontSize: "12px" }}>
          {status}
        </div>
      )}

      {slides.map((slide, idx) => (
        <div
          key={slide.id}
          style={{
            background: "#ffffff",
            border: "1px solid #d4d4d8",
            borderLeft: `4px solid ${slide.enabled ? slide.accentColor ?? DEFAULT_SHOWCARD_ACCENT : "#a1a1aa"}`,
            padding: "12px",
            display: "grid",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontWeight: 700, fontSize: "12px" }}>
              <input
                type="checkbox"
                checked={slide.enabled}
                onChange={(e) => updateSlide(idx, { enabled: e.target.checked })}
              />
              {slide.enabled ? "Showing" : "Hidden"} · {slide.id}
            </label>
            <div style={{ display: "flex", gap: "4px" }}>
              <button type="button" className="adm-btn" onClick={() => moveSlide(idx, -1)} disabled={idx === 0}>
                ↑
              </button>
              <button type="button" className="adm-btn" onClick={() => moveSlide(idx, 1)} disabled={idx === slides.length - 1}>
                ↓
              </button>
              <button type="button" className="adm-btn" onClick={() => removeSlide(idx)}>
                Delete
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            <label style={{ display: "grid", gap: "2px", fontSize: "11px", fontWeight: 700 }}>
              Badge
              <input
                type="text"
                value={slide.badge}
                onChange={(e) => updateSlide(idx, { badge: e.target.value })}
                style={{ padding: "5px 7px", border: "1px solid #d4d4d8" }}
              />
            </label>
            <label style={{ display: "grid", gap: "2px", fontSize: "11px", fontWeight: 700 }}>
              Title
              <input
                type="text"
                value={slide.title}
                onChange={(e) => updateSlide(idx, { title: e.target.value })}
                style={{ padding: "5px 7px", border: "1px solid #d4d4d8" }}
              />
            </label>
          </div>

          <label style={{ display: "grid", gap: "2px", fontSize: "11px", fontWeight: 700 }}>
            Body
            <input
              type="text"
              value={slide.body}
              onChange={(e) => updateSlide(idx, { body: e.target.value })}
              style={{ padding: "5px 7px", border: "1px solid #d4d4d8" }}
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" }}>
            <label style={{ display: "grid", gap: "2px", fontSize: "11px", fontWeight: 700 }}>
              Logo URL (optional)
              <input
                type="text"
                placeholder="/highcard-logo-v2.png"
                value={slide.logoUrl ?? ""}
                onChange={(e) => updateSlide(idx, { logoUrl: e.target.value || undefined })}
                style={{ padding: "5px 7px", border: "1px solid #d4d4d8" }}
              />
            </label>
            <label style={{ display: "grid", gap: "2px", fontSize: "11px", fontWeight: 700 }}>
              Button Label
              <input
                type="text"
                placeholder="Play HIGHCARD →"
                value={slide.ctaLabel ?? ""}
                onChange={(e) => updateSlide(idx, { ctaLabel: e.target.value || undefined })}
                style={{ padding: "5px 7px", border: "1px solid #d4d4d8" }}
              />
            </label>
            <label style={{ display: "grid", gap: "2px", fontSize: "11px", fontWeight: 700 }}>
              Open App
              <select
                value={slide.appId ?? ""}
                onChange={(e) => updateSlide(idx, { appId: (e.target.value || undefined) as AppId | undefined })}
                style={{ padding: "5px 7px", border: "1px solid #d4d4d8", background: "#ffffff" }}
              >
                <option value="">(none)</option>
                {APP_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {apps[opt].name}{isDevOnlyApp(opt) ? " (Dev only)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ display: "flex", alignItems: "flex-end", gap: "8px", flexWrap: "wrap" }}>
            <label style={{ display: "grid", gap: "4px", fontSize: "11px", fontWeight: 700 }}>
              Accent color
              <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <input
                  type="color"
                  value={slide.accentColor ?? DEFAULT_SHOWCARD_ACCENT}
                  onChange={(e) => updateSlide(idx, { accentColor: e.target.value })}
                  style={{ width: "42px", height: "30px", padding: "2px", cursor: "pointer", border: "1px solid #d4d4d8" }}
                />
                <span style={{ fontFamily: "monospace" }}>{slide.accentColor ?? DEFAULT_SHOWCARD_ACCENT}</span>
              </span>
            </label>
            <button type="button" className="adm-btn" onClick={() => updateSlide(idx, { accentColor: undefined })}>
              Reset to maroon
            </button>
          </div>
          {slide.logoUrl && slide.theme !== "xmas" && (
            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              Logo height · {slide.logoHeight ?? (slide.id === "highcard" ? 83 : 24)} px
              <input
                type="range"
                min={12}
                max={144}
                value={slide.logoHeight ?? (slide.id === "highcard" ? 83 : 24)}
                onChange={(e) => updateSlide(idx, { logoHeight: e.target.valueAsNumber })}
              />
            </label>
          )}
          <div style={{ fontSize: 12, fontWeight: 700 }}>Live preview</div>
          <div className="portal-hc-toast portal-showcard-preview" aria-label="Showcard preview" style={showcardAccentStyle(slide.accentColor)}>
            <Showcard slide={slide} />
          </div>
        </div>
      ))}
    </div>
  );
}
