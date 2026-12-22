import Link from "next/link";
import "./docs.css";

export default function DocsIndexPage() {
  return (
    <div className="docsite-shell">
      <header className="docsite-header">
        <div className="docsite-header-inner">
          <Link href="/docs" className="docsite-brand">
            <span className="docsite-brand-badge">DOCS</span>
            <span>barron47.com</span>
          </Link>
          <nav className="docsite-nav" aria-label="Docs navigation">
            <Link href="/docs/privacy">Privacy Whitepaper</Link>
            <a href="https://barron47.com">Back to site ↗</a>
          </nav>
        </div>
      </header>

      <main className="docsite-index-wrap">
        <div className="docsite-article">
          <div className="docsite-eyebrow">
            <span className="docsite-pill">Documentation</span>
            <span className="docsite-meta">Updated December 2026</span>
          </div>
          <h1>barron47 Docs</h1>
          <p className="docsite-lead">
            Plain-English notes, architecture writeups, and transparency papers on how{" "}
            <strong>barron47.com</strong> is built and run.
          </p>

          <div className="docsite-grid">
            <Link href="/docs/privacy" className="docsite-card">
              <strong>How Your Information Is Handled</strong>
              <span>
                A straightforward, human-readable whitepaper covering password hashing, session
                cookies, self-hosted storage, zero tracking, and what&apos;s on our roadmap.
              </span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
