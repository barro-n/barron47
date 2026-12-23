"use client";

import { useState, type ReactNode } from "react";
import katex from "katex";

// Reveal exact prefixes so line breaks, tabs and code indentation survive.
export function splitReply(reply: string): string[] {
  return reply.match(/\s*\S+\s*/g) ?? [reply];
}

function Formula({ source, display }: { source: string; display: boolean }) {
  const className = display ? "bgpt-math-block" : "bgpt-math-inline";
  let html: string;
  try {
    html = katex.renderToString(source, {
      displayMode: display,
      trust: false,
      throwOnError: true,
      maxExpand: 500,
      maxSize: 20,
    });
  } catch {
    // Invalid or incomplete TeX must remain readable as escaped text.
    return <span className={className}>{source}</span>;
  }
  return <span className={className} title={source} dangerouslySetInnerHTML={{ __html: html }} />;
}

const fence = /^(\s*)(```+|~~~+)[ \t]*([^`~\s]*)[^\n`~]*$/;

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="bgpt-code-block">
      <div className="bgpt-code-head">
        <span>{lang || "code"}</span>
        <button
          type="button"
          className="bgpt-code-copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(code);
            } catch {
              return;
            }
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Match code first so literal TeX in code samples stays untouched.
  const tokenRe =
    /(`[^`\n]+`|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<![\\$])\$(?![\s$])[^$\n]+?(?<![\s\\])\$(?![\d$])|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;

  let last = 0;
  let idx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(text.slice(last, match.index));
    }
    const full = match[0];
    const k = `${keyPrefix}-${idx++}`;

    if (full.startsWith("`")) {
      nodes.push(
        <code key={k} className="bgpt-inline-code">
          {full.slice(1, -1)}
        </code>,
      );
    } else if (full.startsWith("$") || full.startsWith("\\")) {
      const display = full.startsWith("$$") || full.startsWith("\\[");
      const width = !display && full.startsWith("$") ? 1 : 2;
      nodes.push(<Formula key={k} source={full.slice(width, -width).trim()} display={display} />);
    } else if (match[2] !== undefined) {
      nodes.push(<strong key={k}>{renderInline(match[2], k)}</strong>);
    } else if (match[3] !== undefined) {
      nodes.push(<del key={k}>{renderInline(match[3], k)}</del>);
    } else if (match[4] !== undefined) {
      nodes.push(<em key={k}>{renderInline(match[4], k)}</em>);
    } else if (match[5] !== undefined && match[6] !== undefined) {
      nodes.push(
        <a key={k} href={match[6]} target="_blank" rel="noopener noreferrer" className="bgpt-link">
          {match[5]}
        </a>,
      );
    } else {
      nodes.push(full);
    }
    last = tokenRe.lastIndex;
  }

  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
}

export function MarkdownMessage({ content }: { content: string }) {
  const blocks: ReactNode[] = [];
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  let keyIdx = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block (handles unclosed block gracefully while streaming)
    const fenceMatch = line.match(fence);
    if (fenceMatch) {
      const [, indent, marker, lang] = fenceMatch;
      const closing = new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`);
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !closing.test(lines[i])) {
        const raw = lines[i++];
        codeLines.push(raw.startsWith(indent) ? raw.slice(indent.length) : raw);
      }
      if (i < lines.length) i += 1;
      blocks.push(<CodeBlock key={`b-${keyIdx++}`} lang={lang} code={codeLines.join("\n")} />);
      continue;
    }

    const trimmed = line.trim();
    // Blank line
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(trimmed)) {
      blocks.push(<hr key={`b-${keyIdx++}`} className="bgpt-hr" />);
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const contentNodes = renderInline(headingMatch[2], `h-${keyIdx}`);
      if (level === 1) blocks.push(<h1 key={`b-${keyIdx++}`} className="bgpt-h1">{contentNodes}</h1>);
      else if (level === 2) blocks.push(<h2 key={`b-${keyIdx++}`} className="bgpt-h2">{contentNodes}</h2>);
      else blocks.push(<h3 key={`b-${keyIdx++}`} className="bgpt-h3">{contentNodes}</h3>);
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("> ")) {
        quoteLines.push(lines[i].trim().slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote key={`b-${keyIdx++}`} className="bgpt-quote">
          {renderInline(quoteLines.join(" "), `q-${keyIdx}`)}
        </blockquote>,
      );
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`b-${keyIdx++}`} className="bgpt-ul">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ul-${keyIdx}-${idx}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={`b-${keyIdx++}`} className="bgpt-ol">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ol-${keyIdx}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (stop before block-level syntax)
    const paraLines: string[] = [];
    // Always consume the first line, even for partial Markdown while typing.
    paraLines.push(lines[i++]);
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !fence.test(lines[i]) &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^(>\s|[-*]\s+|\d+\.\s+|---+$)/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`b-${keyIdx++}`} className="bgpt-p">
        {renderInline(paraLines.join("\n"), `p-${keyIdx}`)}
      </p>,
    );
  }

  return <div className="bgpt-md">{blocks}</div>;
}
