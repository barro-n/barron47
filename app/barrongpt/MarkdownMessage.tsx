"use client";

import { useState, type ReactNode } from "react";

const LATEX_SYMBOLS: Array<[RegExp, string]> = [
  [/\\alpha\b/g, "α"],
  [/\\beta\b/g, "β"],
  [/\\gamma\b/g, "γ"],
  [/\\delta\b/g, "δ"],
  [/\\epsilon\b|\\varepsilon\b/g, "ε"],
  [/\\zeta\b/g, "ζ"],
  [/\\eta\b/g, "η"],
  [/\\theta\b/g, "θ"],
  [/\\lambda\b/g, "λ"],
  [/\\mu\b/g, "μ"],
  [/\\nu\b/g, "ν"],
  [/\\xi\b/g, "ξ"],
  [/\\pi\b/g, "π"],
  [/\\rho\b/g, "ρ"],
  [/\\sigma\b/g, "σ"],
  [/\\tau\b/g, "τ"],
  [/\\phi\b|\\varphi\b/g, "φ"],
  [/\\chi\b/g, "χ"],
  [/\\psi\b/g, "ψ"],
  [/\\omega\b/g, "ω"],
  [/\\Gamma\b/g, "Γ"],
  [/\\Delta\b/g, "Δ"],
  [/\\Theta\b/g, "Θ"],
  [/\\Lambda\b/g, "Λ"],
  [/\\Pi\b/g, "Π"],
  [/\\Sigma\b/g, "Σ"],
  [/\\Phi\b/g, "Φ"],
  [/\\Psi\b/g, "Ψ"],
  [/\\Omega\b/g, "Ω"],
  [/\\infty\b/g, "∞"],
  [/\\sum\b/g, "∑"],
  [/\\prod\b/g, "∏"],
  [/\\int\b/g, "∫"],
  [/\\partial\b/g, "∂"],
  [/\\nabla\b/g, "∇"],
  [/\\pm\b/g, "±"],
  [/\\mp\b/g, "∓"],
  [/\\times\b/g, "×"],
  [/\\div\b/g, "÷"],
  [/\\cdot\b/g, "·"],
  [/\\leq\b|\\le\b/g, "≤"],
  [/\\geq\b|\\ge\b/g, "≥"],
  [/\\neq\b|\\ne\b/g, "≠"],
  [/\\approx\b/g, "≈"],
  [/\\equiv\b/g, "≡"],
  [/\\in\b/g, "∈"],
  [/\\notin\b/g, "∉"],
  [/\\subset\b/g, "⊂"],
  [/\\subseteq\b/g, "⊆"],
  [/\\cup\b/g, "∪"],
  [/\\cap\b/g, "∩"],
  [/\\forall\b/g, "∀"],
  [/\\exists\b/g, "∃"],
  [/\\to\b|\\rightarrow\b/g, "→"],
  [/\\leftarrow\b/g, "←"],
  [/\\Rightarrow\b/g, "⇒"],
  [/\\Leftrightarrow\b/g, "⇔"],
  [/\\ldots\b|\\dots\b/g, "…"],
  [/\\cdots\b/g, "⋯"],
  [/\\degree\b/g, "°"],
  [/\\left|\\right/g, ""],
  [/\\,|\\;|\\:|\\!/g, " "],
  [/\\quad|\\qquad/g, "  "],
];

const SUPERSCRIPTS: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾",
  n: "ⁿ", i: "ⁱ",
};

const SUBSCRIPTS: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
  "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎",
};

function toMappedScript(input: string, map: Record<string, string>, prefix: string): string {
  const chars = Array.from(input);
  if (chars.every((c) => map[c])) {
    return chars.map((c) => map[c]).join("");
  }
  return `${prefix}(${input})`;
}

/** Converts common LaTeX expressions into clean Unicode/typographic text. */
function formatLatex(raw: string): string {
  let out = raw.trim();
  // Fractions: \frac{a}{b} -> (a)/(b)
  for (let i = 0; i < 3; i += 1) {
    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, a: string, b: string) => {
      const top = a.trim();
      const bot = b.trim();
      return `${top.length > 1 ? `(${top})` : top}/${bot.length > 1 ? `(${bot})` : bot}`;
    });
  }
  // Square roots: \sqrt{x} -> √(x)
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, (_, x: string) => `√(${x.trim()})`);
  // \text{...} / \mathrm{...}
  out = out.replace(/\\(?:text|mathrm|mathbf|mathit)\{([^{}]+)\}/g, "$1");
  // Greek letters & operators
  for (const [re, sym] of LATEX_SYMBOLS) {
    out = out.replace(re, sym);
  }
  // Superscripts & subscripts
  out = out.replace(/\^\{([^{}]+)\}/g, (_, s: string) => toMappedScript(s.trim(), SUPERSCRIPTS, "^"));
  out = out.replace(/\^([0-9ni+-])/g, (_, s: string) => SUPERSCRIPTS[s] || `^${s}`);
  out = out.replace(/_\{([^{}]+)\}/g, (_, s: string) => toMappedScript(s.trim(), SUBSCRIPTS, "_"));
  out = out.replace(/_([0-9+-])/g, (_, s: string) => SUBSCRIPTS[s] || `_${s}`);
  return out.replace(/\s{2,}/g, " ").trim();
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="bgpt-code-block">
      <div className="bgpt-code-head">
        <span>{lang || "code"}</span>
        <button
          type="button"
          className="bgpt-code-copy"
          onClick={() => {
            void navigator.clipboard?.writeText(code);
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
  // Order matters: inline code, inline latex \(...\), inline latex $...$, bold, italic, strike, link
  const tokenRe =
    /(`[^`\n]+`|\\\((.+?)\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;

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
    } else if (match[2] !== undefined || match[3] !== undefined) {
      const expr = match[2] ?? match[3] ?? "";
      nodes.push(
        <span key={k} className="bgpt-math-inline" title={expr}>
          {formatLatex(expr)}
        </span>,
      );
    } else if (match[4] !== undefined) {
      nodes.push(<strong key={k}>{renderInline(match[4], k)}</strong>);
    } else if (match[5] !== undefined) {
      nodes.push(<del key={k}>{renderInline(match[5], k)}</del>);
    } else if (match[6] !== undefined) {
      nodes.push(<em key={k}>{renderInline(match[6], k)}</em>);
    } else if (match[7] !== undefined && match[8] !== undefined) {
      nodes.push(
        <a key={k} href={match[8]} target="_blank" rel="noopener noreferrer" className="bgpt-link">
          {match[7]}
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
    const fenceMatch = line.match(/^```([a-zA-Z0-9_+-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && /^```\s*$/.test(lines[i])) i += 1;
      blocks.push(<CodeBlock key={`b-${keyIdx++}`} lang={lang} code={codeLines.join("\n")} />);
      continue;
    }

    // Display LaTeX block: $$...$$ or \[...\]
    const trimmed = line.trim();
    if (trimmed.startsWith("$$")) {
      const single = trimmed.match(/^\$\$(.+)\$\$$/);
      if (single) {
        blocks.push(
          <div key={`b-${keyIdx++}`} className="bgpt-math-block" title={single[1].trim()}>
            {formatLatex(single[1])}
          </div>,
        );
        i += 1;
        continue;
      }
      const mathLines: string[] = [];
      const firstRest = trimmed.slice(2).trim();
      if (firstRest) mathLines.push(firstRest);
      i += 1;
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (cur.endsWith("$$")) {
          const endPart = cur.slice(0, -2).trim();
          if (endPart) mathLines.push(endPart);
          i += 1;
          break;
        }
        mathLines.push(lines[i]);
        i += 1;
      }
      const expr = mathLines.join(" ").trim();
      blocks.push(
        <div key={`b-${keyIdx++}`} className="bgpt-math-block" title={expr}>
          {formatLatex(expr)}
        </div>,
      );
      continue;
    }

    if (trimmed.startsWith("\\[")) {
      const single = trimmed.match(/^\\\[(.+)\\\]$/);
      if (single) {
        blocks.push(
          <div key={`b-${keyIdx++}`} className="bgpt-math-block" title={single[1].trim()}>
            {formatLatex(single[1])}
          </div>,
        );
        i += 1;
        continue;
      }
      const mathLines: string[] = [];
      const firstRest = trimmed.slice(2).trim();
      if (firstRest) mathLines.push(firstRest);
      i += 1;
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (cur.endsWith("\\]")) {
          const endPart = cur.slice(0, -2).trim();
          if (endPart) mathLines.push(endPart);
          i += 1;
          break;
        }
        mathLines.push(lines[i]);
        i += 1;
      }
      const expr = mathLines.join(" ").trim();
      blocks.push(
        <div key={`b-${keyIdx++}`} className="bgpt-math-block" title={expr}>
          {formatLatex(expr)}
        </div>,
      );
      continue;
    }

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
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^```/.test(lines[i]) &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^(\$\$|\\\[|>\s|[-*]\s+|\d+\.\s+|---+$)/.test(lines[i].trim())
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
