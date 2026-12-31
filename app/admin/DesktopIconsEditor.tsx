"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_DESKTOP_ICONS,
  type DesktopIconItem,
} from "@/app/lib/desktop-icons-shared";
import { apps, ids as appIds, type AppId } from "@/app/workspace/apps";

const PRESET_LOGOS: { label: string; url: string }[] = [
  { label: "HIGHCARD", url: "/highcard-logo-v2.png" },
  { label: "Constant Strike 2", url: "/constant-strike-2-official.png" },
  { label: "Univision", url: "/univision/univisiontext.png" },
  { label: "Cartesian Intercept", url: "/cartesian-intercept-logo.png" },
];

export function DesktopIconsEditor() {
  const [icons, setIcons] = useState<DesktopIconItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/admin/desktop-icons", { cache: "no-store" })
      .then((res) => res.json() as Promise<{ icons?: DesktopIconItem[]; error?: string }>)
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data.icons)) {
          setIcons(data.icons);
        } else {
          setError(data.error || "Failed to load desktop icons.");
        }
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError("Failed to load desktop icons.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(next: DesktopIconItem[]) {
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch("/api/admin/desktop-icons", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ icons: next }),
      });
      const data = (await res.json()) as { icons?: DesktopIconItem[]; error?: string };
      if (!res.ok || !Array.isArray(data.icons)) {
        setError(data.error || "Failed to save desktop icons.");
        return;
      }
      setIcons(data.icons);
      setStatus("Saved desktop app icons.");
    } catch {
      setError("Network error while saving desktop icons.");
    } finally {
      setSaving(false);
    }
  }

  function updateItem(idx: number, patch: Partial<DesktopIconItem>) {
    setIcons((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  }

  function moveItem(idx: number, dir: -1 | 1) {
    setIcons((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  }

  function addItem() {
    setIcons((prev) => [
      ...prev,
      {
        id: `icon-${Date.now().toString(36)}`,
        appId: "highcard",
        label: "New App",
        logoUrl: "/highcard-logo-v2.png",
        bgColor: "#103022",
        borderColor: "#facc15",
        buttonBg: "#6d1a2c",
        buttonText: "Play Now",
        enabled: true,
      },
    ]);
  }

  function removeItem(idx: number) {
    setIcons((prev) => prev.filter((_, i) => i !== idx));
  }

  if (loading) {
    return <p className="admin-muted">Loading desktop app icons…</p>;
  }

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "18px", color: "#000000" }}>Desktop App Icons</h2>
          <p className="admin-muted" style={{ margin: "4px 0 0" }}>
            Configure the wide-desktop launcher tiles next to the Applications rail (hidden on mobile).
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className="admin-btn" onClick={addItem} disabled={saving || icons.length >= 12}>
            + Add Icon
          </button>
          <button
            type="button"
            className="admin-btn"
            onClick={() => {
              const reset = DEFAULT_DESKTOP_ICONS.map((d) => ({ ...d }));
              setIcons(reset);
            }}
            disabled={saving}
          >
            Reset Defaults
          </button>
          <button
            type="button"
            className="admin-btn is-primary"
            onClick={() => void save(icons)}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>

      {error && <div className="admin-error">{error}</div>}
      {status && <div className="admin-status">{status}</div>}

      <div style={{ display: "grid", gap: "14px" }}>
        {icons.map((item, idx) => (
          <div
            key={item.id}
            style={{
              border: "1px solid #d4d4d8",
              borderRadius: "8px",
              padding: "12px",
              background: "#f8f8fa",
              display: "grid",
              gridTemplateColumns: "200px minmax(0, 1fr)",
              gap: "16px",
              alignItems: "center",
            }}
          >
            {/* Fixed-height Live Preview */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "6px",
                padding: "12px",
                borderRadius: "8px",
                background: "#09090d",
              }}
            >
              <div
                style={{
                  width: "178px",
                  height: "124px",
                  padding: "14px 12px 12px",
                  borderRadius: "10px",
                  border: `1px solid ${item.borderColor}`,
                  background: `linear-gradient(160deg, ${item.bgColor} 0%, #0a0c10 100%)`,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "space-between",
                  boxSizing: "border-box",
                  opacity: item.enabled ? 1 : 0.45,
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.logoUrl}
                  alt={item.label}
                  style={{
                    width: "146px",
                    height: "54px",
                    objectFit: "contain",
                    display: "block",
                  }}
                />
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    padding: "4px 12px",
                    borderRadius: "999px",
                    background: item.buttonBg,
                    border: `1px solid ${item.borderColor}`,
                    color: "#ffffff",
                    lineHeight: 1.2,
                  }}
                >
                  {item.buttonText}
                </span>
              </div>
              <span style={{ fontSize: "11px", color: "#a1a1aa" }}>
                Preview ({item.enabled ? "Visible" : "Hidden"})
              </span>
            </div>

            {/* Editor Fields */}
            <div style={{ display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", justifyContent: "space-between" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 700, fontSize: "13px" }}>
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => updateItem(idx, { enabled: e.target.checked })}
                  />
                  Enabled
                </label>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button type="button" className="admin-btn" disabled={idx === 0} onClick={() => moveItem(idx, -1)}>
                    ↑
                  </button>
                  <button type="button" className="admin-btn" disabled={idx === icons.length - 1} onClick={() => moveItem(idx, 1)}>
                    ↓
                  </button>
                  <button type="button" className="admin-btn" onClick={() => removeItem(idx)}>
                    Delete
                  </button>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px" }}>
                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                  Target App
                  <select
                    className="admin-input"
                    value={item.appId}
                    onChange={(e) => updateItem(idx, { appId: e.target.value as AppId })}
                  >
                    {appIds.map((id) => (
                      <option key={id} value={id}>
                        {apps[id].name} ({id})
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                  Label
                  <input
                    type="text"
                    className="admin-input"
                    value={item.label}
                    onChange={(e) => updateItem(idx, { label: e.target.value })}
                  />
                </label>

                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                  Button Text
                  <input
                    type="text"
                    className="admin-input"
                    value={item.buttonText}
                    onChange={(e) => updateItem(idx, { buttonText: e.target.value })}
                  />
                </label>
              </div>

              <div style={{ display: "grid", gap: "4px" }}>
                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                  Logo Path
                  <input
                    type="text"
                    className="admin-input"
                    value={item.logoUrl}
                    onChange={(e) => updateItem(idx, { logoUrl: e.target.value })}
                    placeholder="/highcard-logo-v2.png"
                  />
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                  {PRESET_LOGOS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      className="admin-btn"
                      style={{ fontSize: "11px", padding: "2px 8px" }}
                      onClick={() => updateItem(idx, { logoUrl: preset.url })}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                  Background Color
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      type="color"
                      value={item.bgColor}
                      onChange={(e) => updateItem(idx, { bgColor: e.target.value })}
                    />
                    <input
                      type="text"
                      className="admin-input"
                      value={item.bgColor}
                      onChange={(e) => updateItem(idx, { bgColor: e.target.value })}
                    />
                  </div>
                </label>

                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                  Accent / Border Color
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      type="color"
                      value={item.borderColor}
                      onChange={(e) => updateItem(idx, { borderColor: e.target.value })}
                    />
                    <input
                      type="text"
                      className="admin-input"
                      value={item.borderColor}
                      onChange={(e) => updateItem(idx, { borderColor: e.target.value })}
                    />
                  </div>
                </label>

                <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                  Button Color
                  <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      type="color"
                      value={item.buttonBg}
                      onChange={(e) => updateItem(idx, { buttonBg: e.target.value })}
                    />
                    <input
                      type="text"
                      className="admin-input"
                      value={item.buttonBg}
                      onChange={(e) => updateItem(idx, { buttonBg: e.target.value })}
                    />
                  </div>
                </label>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
