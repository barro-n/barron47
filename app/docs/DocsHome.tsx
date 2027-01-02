"use client";

/* eslint-disable @next/next/no-img-element, @next/next/no-html-link-for-pages -- Uses local public/docslogos assets and full-page nav for Caddy docs subdomain rewrites. */

import { useEffect, useState } from "react";
import type { DocRecord } from "@/app/lib/docs-store";
import "./docs.css";

export function DocsHome({ initialDocs }: { initialDocs: DocRecord[] }) {
  const [docs, setDocs] = useState<DocRecord[] | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/docs", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        if (!active) return;
        const data = raw as { docs?: DocRecord[] } | null;
        setDocs(Array.isArray(data?.docs) && data.docs.length > 0 ? data.docs : initialDocs);
      })
      .catch(() => {
        if (active) setDocs(initialDocs);
      });
    return () => {
      active = false;
    };
  }, [initialDocs]);

  const publishedDocs = docs ?? initialDocs;

  return (
    <div className="docsite-shell">
      <header className="docsite-header">
        <div className="docsite-header-inner">
          <a href="/docs" className="docsite-brand" aria-label="barron47 docs home">
            <img
              src="/docslogos/barron47-wordmark-white.png"
              alt="barron47"
              width={450}
              height={88}
              decoding="async"
              fetchPriority="high"
              className="docsite-wordmark"
            />
          </a>
          <nav className="docsite-nav" aria-label="Docs navigation">
            <a href="/docs/privacy">Privacy</a>
            <a href="https://barron47.com">barron47.com ↗</a>
          </nav>
        </div>
      </header>

      <main className="docsite-index-wrap">
        <div className="docsite-article">
          <div className="docsite-eyebrow">
            <span className="docsite-pill">Documentation</span>
            <span className="docsite-meta">{publishedDocs.length} published</span>
          </div>

          <img
            src="/docslogos/barron47-stacked-white.png"
            alt="barron47"
            width={780}
            height={347}
            decoding="async"
            fetchPriority="high"
            className="docsite-hero-logo"
          />

          <p className="docsite-lead">
            Documentation detailing how{" "}
            <strong>barron47.com</strong> is built and run.
          </p>

          <h2 className="docsite-index-heading">All documents</h2>
          <div className="docsite-grid">
            {publishedDocs.map((doc) => (
              <a key={doc.slug} href={`/docs/${doc.slug}`} className="docsite-card">
                <strong>{doc.title}</strong>
                <span>{doc.subtitle}</span>
              </a>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
