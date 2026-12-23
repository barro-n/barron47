"use client";

/* eslint-disable @next/next/no-img-element, @next/next/no-html-link-for-pages -- Uses local public/docslogos assets and full-page nav for Caddy docs subdomain rewrites. */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { DocRecord } from "@/app/lib/docs-store";
import "./docs.css";

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(<code key={key++}>{token.slice(1, -1)}</code>);
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

type ParsedBlock =
  | { type: "h2"; id: string; text: string }
  | { type: "h3"; text: string }
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "quote"; text: string }
  | { type: "hr" };

function parseMarkdown(body: string): { blocks: ParsedBlock[]; toc: Array<{ id: string; label: string }> } {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const blocks: ParsedBlock[] = [];
  const toc: Array<{ id: string; label: string }> = [];
  let listItems: string[] = [];
  let paraLines: string[] = [];

  const flushPara = () => {
    if (paraLines.length > 0) {
      blocks.push({ type: "p", text: paraLines.join(" ") });
      paraLines = [];
    }
  };

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: "ul", items: listItems });
      listItems = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    if (/^---+$/.test(line)) {
      flushPara();
      flushList();
      blocks.push({ type: "hr" });
      continue;
    }
    if (line.startsWith("## ")) {
      flushPara();
      flushList();
      const text = line.slice(3).trim();
      const id = slugifyHeading(text);
      blocks.push({ type: "h2", id, text });
      toc.push({ id, label: text });
      continue;
    }
    if (line.startsWith("### ")) {
      flushPara();
      flushList();
      blocks.push({ type: "h3", text: line.slice(4).trim() });
      continue;
    }
    if (line.startsWith("> ")) {
      flushPara();
      flushList();
      blocks.push({ type: "quote", text: line.slice(2).trim() });
      continue;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      flushPara();
      listItems.push(line.slice(2).trim());
      continue;
    }
    flushList();
    paraLines.push(line);
  }

  flushPara();
  flushList();
  return { blocks, toc };
}

export function DocsViewer({ initialDoc }: { initialDoc: DocRecord }) {
  const [doc, setDoc] = useState<DocRecord | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/docs/${encodeURIComponent(initialDoc.slug)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        if (!active) return;
        const data = raw as { doc?: DocRecord } | null;
        setDoc(data?.doc && data.doc.body ? data.doc : initialDoc);
      })
      .catch(() => {
        if (active) setDoc(initialDoc);
      });
    return () => {
      active = false;
    };
  }, [initialDoc]);

  useEffect(() => {
    if (!doc) return;
    void fetch("/api/activity/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "doc", id: doc.slug, title: doc.title }),
    }).catch(() => {});
  }, [doc]);

  const { blocks, toc } = useMemo(() => (doc ? parseMarkdown(doc.body) : { blocks: [], toc: [] }), [doc]);
  const updatedLabel = useMemo(() => {
    if (!doc) return "";
    const d = new Date(doc.updatedAt);
    if (Number.isNaN(d.getTime())) return "Updated recently";
    return `Updated ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
  }, [doc]);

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
            <a href="/docs">All Docs</a>
            <a href="https://barron47.com/intercept">Intercept</a>
            <a href="https://barron47.com">barron47.com ↗</a>
          </nav>
        </div>
      </header>

      <div className="docsite-layout">
        <aside className="docsite-toc" aria-label="Table of contents">
          {doc && (
            <>
              <p className="docsite-toc-title">On this page</p>
              <ul>
                {toc.map((item) => (
                  <li key={item.id}>
                    <a href={`#${item.id}`}>{item.label}</a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>

        <article className="docsite-article">
          {!doc ? (
            <p className="docsite-meta">Loading…</p>
          ) : (
            <>
              <div className="docsite-eyebrow">
                <span className="docsite-pill">{doc.eyebrow || "Document"}</span>
                <span className="docsite-meta">{updatedLabel}</span>
              </div>

              <h1>{doc.title}</h1>
              {doc.subtitle && <p className="docsite-lead">{doc.subtitle}</p>}

              {blocks.map((block, idx) => {
                if (block.type === "h2") {
                  return (
                    <h2 key={idx} id={block.id}>
                      {block.text}
                    </h2>
                  );
                }
                if (block.type === "h3") {
                  return <h3 key={idx}>{block.text}</h3>;
                }
                if (block.type === "hr") {
                  return <hr key={idx} className="docsite-divider" />;
                }
                if (block.type === "quote") {
                  return (
                    <div key={idx} className="docsite-callout">
                      <p>{renderInline(block.text)}</p>
                    </div>
                  );
                }
                if (block.type === "ul") {
                  return (
                    <ul key={idx}>
                      {block.items.map((item, i) => (
                        <li key={i}>{renderInline(item)}</li>
                      ))}
                    </ul>
                  );
                }
                return <p key={idx}>{renderInline(block.text)}</p>;
              })}

              <footer className="docsite-footer">
                <span>barron47.com Documentation</span>
                <span>
                  <a href="/docs">Docs Home</a> · <a href="https://barron47.com">Return to site</a>
                </span>
              </footer>
            </>
          )}
        </article>
      </div>
    </div>
  );
}
