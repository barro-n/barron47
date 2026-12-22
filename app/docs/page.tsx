/* eslint-disable @next/next/no-img-element -- Renders local public/docs-logo.png directly. */

import Link from "next/link";
import { loadDocs } from "@/app/lib/docs-store";
import "./docs.css";

export default function DocsIndexPage() {
  const docs = loadDocs();

  return (
    <div className="docsite-shell">
      <header className="docsite-header">
        <div className="docsite-header-inner">
          <Link href="/docs" className="docsite-brand">
            <img src="/docs-logo.png" alt="barron47 logo" className="docsite-logo" />
            <span>barron47</span>
            <span className="docsite-brand-badge">DOCS</span>
          </Link>
          <nav className="docsite-nav" aria-label="Docs navigation">
            <Link href="/docs/privacy">Privacy</Link>
            <a href="https://barron47.com">barron47.com ↗</a>
          </nav>
        </div>
      </header>

      <main className="docsite-index-wrap">
        <div className="docsite-article">
          <div className="docsite-eyebrow">
            <span className="docsite-pill">Documentation</span>
            <span className="docsite-meta">{docs.length} published</span>
          </div>
          <h1>barron47 Docs</h1>
          <p className="docsite-lead">
            Plain-English notes, architecture writeups, and transparency papers on how{" "}
            <strong>barron47.com</strong> is built and run.
          </p>

          <div className="docsite-grid">
            {docs.map((doc) => (
              <Link key={doc.slug} href={`/docs/${doc.slug}`} className="docsite-card">
                <strong>{doc.title}</strong>
                <span>{doc.subtitle}</span>
              </Link>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
