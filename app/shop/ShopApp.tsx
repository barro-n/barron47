"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AppLoadingBar } from "@/app/components/AppLoadingBar";
import type { ShopListing } from "@/app/lib/shop-store";
import "./shop.css";

function formatPrice(cents: number): string {
  return `$${((Number.isFinite(cents) ? cents : 0) / 100).toFixed(2)}`;
}

export default function ShopApp() {
  const [listings, setListings] = useState<ShopListing[]>([]);
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/shop", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401 || res.status === 403) {
          setBlocked(true);
          return;
        }
        const data = (await res.json()) as { listings?: ShopListing[]; error?: string };
        if (!res.ok) {
          setError(data.error || "Could not load shop.");
          return;
        }
        setListings(Array.isArray(data.listings) ? data.listings : []);
      })
      .catch(() => {
        if (active) setError("Network error loading shop.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of listings) {
      if (item.category) set.add(item.category);
    }
    return ["All", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [listings]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return listings.filter((item) => {
      if (category !== "All" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [listings, category, search]);

  if (loading) {
    return (
      <div className="shop-app">
        <AppLoadingBar name="Shop" />
      </div>
    );
  }

  return (
    <div className="shop-app">
      <header className="shop-header">
        <div className="shop-header-left">
          <span className="shop-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/docslogos/barron47-wordmark-white.png" alt="barron47" width={450} height={88} className="shop-brand-logo" />
            <span>Shop</span>
          </span>
          <span className="shop-brand-badge">Dev</span>
        </div>
        <div className="shop-header-right">
          {!blocked && (
            <Link href="/admin" className="shop-header-link">
              Manage ↗
            </Link>
          )}
        </div>
      </header>

      {blocked ? (
        <div className="shop-state">
          <h1>Dev Preview Only</h1>
          <p>The barron47 shop is currently only viewable in dev mode.</p>
        </div>
      ) : error ? (
        <div className="shop-state">
          <h1>Shop Unavailable</h1>
          <p>{error}</p>
        </div>
      ) : (
        <div className="shop-scroll">
          <div className="shop-toolbar">
            <div className="shop-cats" role="tablist" aria-label="Categories">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={category === cat}
                  className={`shop-cat-btn${category === cat ? " is-active" : ""}`}
                  onClick={() => setCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
            <input
              type="search"
              className="shop-search"
              placeholder="Search listings..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search shop listings"
            />
          </div>

          {visible.length === 0 ? (
            <div className="shop-state">
              <h1>No listings</h1>
              <p>Nothing matches your current filter.</p>
            </div>
          ) : (
            <div className="shop-grid">
              {visible.map((item) => (
                <article key={item.id} className="shop-card">
                  <div className="shop-thumb">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.imageUrl} alt={item.title} />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src="/docslogos/barron47-wordmark-white.png" alt="No product image" className="shop-thumb-placeholder" width={450} height={88} />
                    )}
                    {item.badge && <span className="shop-badge">{item.badge}</span>}
                  </div>
                  <div className="shop-card-body">
                    <div className="shop-card-cat">{item.category}</div>
                    <h2 className="shop-card-title">{item.title}</h2>
                    {item.description && <p className="shop-card-desc">{item.description}</p>}
                    <div className="shop-card-footer">
                      <span className="shop-price">{formatPrice(item.priceCents)}</span>
                      <span className={`shop-stock${item.inStock ? "" : " is-out"}`}>
                        {item.inStock
                          ? item.stockQty !== null
                            ? `${item.stockQty} left`
                            : "In stock"
                          : "Sold out"}
                      </span>
                    </div>
                    <button type="button" className="shop-buy-btn" disabled>
                      {item.inStock ? "Checkout soon" : "Sold out"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
