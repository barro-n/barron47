"use client";

import { useEffect, useState } from "react";
import type { ShopListing } from "@/app/lib/shop-store";

function centsToDollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

function dollarsToCents(raw: string): number {
  const parsed = Number.parseFloat(raw.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

export function ShopEditor() {
  const [listings, setListings] = useState<ShopListing[]>([]);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/shop", { cache: "no-store" })
      .then((res) => res.json())
      .then((raw) => {
        const data = raw as { listings?: ShopListing[]; error?: string };
        if (data.error) {
          setStatus(data.error);
          return;
        }
        if (Array.isArray(data.listings)) {
          setListings(data.listings);
          const drafts: Record<string, string> = {};
          for (const item of data.listings) {
            drafts[item.id] = centsToDollars(item.priceCents);
          }
          setPriceDrafts(drafts);
        }
      })
      .catch(() => setStatus("Failed to load shop listings."))
      .finally(() => setLoading(false));
  }, []);

  const updateListing = (idx: number, patch: Partial<ShopListing>) => {
    setListings((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const moveListing = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    setListings((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = prev.slice();
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const addListing = () => {
    const id = `item-${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const nextItem: ShopListing = {
      id,
      title: "New Listing",
      description: "",
      priceCents: 2000,
      currency: "USD",
      category: "General",
      badge: "",
      imageUrl: "",
      inStock: true,
      stockQty: 10,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    setListings((prev) => [nextItem, ...prev]);
    setPriceDrafts((prev) => ({ ...prev, [id]: "20.00" }));
  };

  const removeListing = (idx: number) => {
    const target = listings[idx];
    setListings((prev) => prev.filter((_, i) => i !== idx));
    if (target) {
      setPriceDrafts((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatus(null);
    const payload = listings.map((item) => ({
      ...item,
      priceCents: priceDrafts[item.id] !== undefined ? dollarsToCents(priceDrafts[item.id]) : item.priceCents,
    }));
    try {
      const res = await fetch("/api/admin/shop", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listings: payload }),
      });
      const data = (await res.json().catch(() => ({}))) as { listings?: ShopListing[]; error?: string };
      if (!res.ok) {
        setStatus(data.error || "Failed to save listings.");
        return;
      }
      if (Array.isArray(data.listings)) {
        setListings(data.listings);
        const drafts: Record<string, string> = {};
        for (const item of data.listings) {
          drafts[item.id] = centsToDollars(item.priceCents);
        }
        setPriceDrafts(drafts);
      }
      setStatus("Saved! Shop listings updated.");
    } catch {
      setStatus("Network error.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div style={{ padding: "16px", fontSize: "13px" }}>Loading shop listings…</div>;
  }

  return (
    <div style={{ display: "grid", gap: "14px", maxWidth: "880px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "16px" }}>Shop</h2>
          <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#52525b" }}>
            Draft storefront listings (dev preview only · no payments wired yet).
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <a href="/shop" className="admin-btn-ghost" target="_blank" rel="noopener noreferrer">
            Open Shop ↗
          </a>
          <button type="button" className="admin-btn-ghost" onClick={addListing}>
            + Add Listing
          </button>
          <button type="button" className="admin-btn-primary" disabled={saving} onClick={() => void handleSave()}>
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>

      {status && (
        <div
          style={{
            padding: "8px 12px",
            fontSize: "12px",
            fontWeight: 600,
            border: "1px solid #d4d4d8",
            background: status.startsWith("Saved") ? "#f0fdf4" : "#fef2f2",
            color: status.startsWith("Saved") ? "#166534" : "#991b1b",
          }}
        >
          {status}
        </div>
      )}

      {listings.length === 0 ? (
        <div style={{ padding: "24px", border: "1px solid #e8e8ec", background: "#f8f8fa", fontSize: "13px", color: "#52525b" }}>
          No listings yet. Click <strong>+ Add Listing</strong> to create one.
        </div>
      ) : (
        <div style={{ display: "grid", gap: "10px" }}>
          {listings.map((item, idx) => (
            <div
              key={item.id}
              style={{
                border: "1px solid #d4d4d8",
                background: item.active ? "#ffffff" : "#f4f4f6",
                padding: "12px",
                display: "grid",
                gap: "10px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: 700 }}>
                  <span style={{ fontFamily: "Menlo, monospace", color: "#52525b" }}>#{idx + 1}</span>
                  <span>{item.title || "Untitled"}</span>
                  {!item.active && (
                    <span style={{ padding: "1px 6px", fontSize: "10px", background: "#e8e8ec", color: "#3f3f46" }}>
                      HIDDEN
                    </span>
                  )}
                  {!item.inStock && (
                    <span style={{ padding: "1px 6px", fontSize: "10px", background: "#6d1a2c", color: "#ffffff" }}>
                      SOLD OUT
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button type="button" className="admin-btn-ghost" disabled={idx === 0} onClick={() => moveListing(idx, -1)}>
                    ↑
                  </button>
                  <button
                    type="button"
                    className="admin-btn-ghost"
                    disabled={idx === listings.length - 1}
                    onClick={() => moveListing(idx, 1)}
                  >
                    ↓
                  </button>
                  <button type="button" className="admin-btn-ghost" onClick={() => removeListing(idx)}>
                    Delete
                  </button>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr", gap: "8px" }}>
                <label style={{ display: "grid", gap: "3px", fontSize: "11px", fontWeight: 700 }}>
                  Title
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => updateListing(idx, { title: e.target.value })}
                    style={{ padding: "6px 8px", border: "1px solid #d4d4d8", fontSize: "13px" }}
                  />
                </label>
                <label style={{ display: "grid", gap: "3px", fontSize: "11px", fontWeight: 700 }}>
                  Price (USD)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={priceDrafts[item.id] ?? centsToDollars(item.priceCents)}
                    onChange={(e) =>
                      setPriceDrafts((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    style={{ padding: "6px 8px", border: "1px solid #d4d4d8", fontSize: "13px", fontFamily: "Menlo, monospace" }}
                  />
                </label>
                <label style={{ display: "grid", gap: "3px", fontSize: "11px", fontWeight: 700 }}>
                  Category
                  <input
                    type="text"
                    value={item.category}
                    onChange={(e) => updateListing(idx, { category: e.target.value })}
                    style={{ padding: "6px 8px", border: "1px solid #d4d4d8", fontSize: "13px" }}
                  />
                </label>
                <label style={{ display: "grid", gap: "3px", fontSize: "11px", fontWeight: 700 }}>
                  Badge
                  <input
                    type="text"
                    placeholder="NEW, DROP..."
                    value={item.badge}
                    onChange={(e) => updateListing(idx, { badge: e.target.value.toUpperCase() })}
                    style={{ padding: "6px 8px", border: "1px solid #d4d4d8", fontSize: "13px" }}
                  />
                </label>
              </div>

              <label style={{ display: "grid", gap: "3px", fontSize: "11px", fontWeight: 700 }}>
                Description
                <textarea
                  rows={2}
                  value={item.description}
                  onChange={(e) => updateListing(idx, { description: e.target.value })}
                  style={{ padding: "6px 8px", border: "1px solid #d4d4d8", fontSize: "13px", resize: "vertical" }}
                />
              </label>

              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr auto auto", gap: "10px", alignItems: "end" }}>
                <label style={{ display: "grid", gap: "3px", fontSize: "11px", fontWeight: 700 }}>
                  Image URL (optional)
                  <input
                    type="text"
                    placeholder="/images/... or https://..."
                    value={item.imageUrl}
                    onChange={(e) => updateListing(idx, { imageUrl: e.target.value })}
                    style={{ padding: "6px 8px", border: "1px solid #d4d4d8", fontSize: "13px" }}
                  />
                </label>
                <label style={{ display: "grid", gap: "3px", fontSize: "11px", fontWeight: 700 }}>
                  Stock Qty
                  <input
                    type="number"
                    min="0"
                    placeholder="Unlimited"
                    value={item.stockQty ?? ""}
                    onChange={(e) =>
                      updateListing(idx, {
                        stockQty: e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value) || 0)),
                      })
                    }
                    style={{ padding: "6px 8px", border: "1px solid #d4d4d8", fontSize: "13px", fontFamily: "Menlo, monospace" }}
                  />
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 600, paddingBottom: "6px" }}>
                  <input
                    type="checkbox"
                    checked={item.inStock}
                    onChange={(e) => updateListing(idx, { inStock: e.target.checked })}
                  />
                  In stock
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 600, paddingBottom: "6px" }}>
                  <input
                    type="checkbox"
                    checked={item.active}
                    onChange={(e) => updateListing(idx, { active: e.target.checked })}
                  />
                  Visible
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
